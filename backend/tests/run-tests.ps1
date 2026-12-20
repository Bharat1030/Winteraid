# WinterAid API test suite v2: authentication, authorization, privacy, claims, concurrency
param(
    [Parameter(Mandatory = $true)][string]$PoolId,
    [Parameter(Mandatory = $true)][string]$ClientId,
    [string]$Base = "https://toyfgabmqi.execute-api.ap-south-1.amazonaws.com",
    [string]$Region = "ap-south-1"
)

$script:pass = 0
$script:fail = 0
$script:emails = @()
$run = [guid]::NewGuid().ToString("N").Substring(0, 8)

function Call-Api($Method, $Path, $Body = $null, $Token = $null, $Headers = @{}) {
    $h = @{}
    foreach ($k in $Headers.Keys) { $h[$k] = $Headers[$k] }
    if ($Token) { $h["Authorization"] = "Bearer $Token" }
    $params = @{ Uri = "$Base$Path"; Method = $Method; UseBasicParsing = $true; Headers = $h; ContentType = "application/json" }
    if ($null -ne $Body) { $params.Body = ($Body | ConvertTo-Json -Depth 6 -Compress) }
    try {
        $r = Invoke-WebRequest @params
        $status = [int]$r.StatusCode
        $text = $r.Content
    } catch {
        $resp = $_.Exception.Response
        if ($null -eq $resp) { throw }
        $status = [int]$resp.StatusCode
        if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $text = $_.ErrorDetails.Message }
        else { $text = (New-Object System.IO.StreamReader($resp.GetResponseStream())).ReadToEnd() }
    }
    $json = $null
    if ($text) { try { $json = $text | ConvertFrom-Json } catch { } }
    [pscustomobject]@{ Status = $status; Json = $json; Raw = "$text" }
}

function Check($name, $condition, $detail = "") {
    if ($condition) { Write-Host "  PASS  $name" -ForegroundColor Green; $script:pass++ }
    else { Write-Host "  FAIL  $name  $detail" -ForegroundColor Red; $script:fail++ }
}

function Stock($pointId, $item) {
    $r = Call-Api GET "/collection-points/$pointId"
    (@($r.Json.data.inventory) | Where-Object { $_.itemType -eq $item }).quantityAvailable
}

function Claim($pointId, $requestId, $qty, $token, $key, $item = "blanket") {
    Call-Api POST "/pickups/claim" @{ pointId = $pointId; requestId = $requestId; itemType = $item; quantity = $qty } $token @{ "Idempotency-Key" = $key }
}

function New-TestUser($label, $group) {
    $email = "wa-$run-$label@example.com"
    $pw = "Aa1" + [guid]::NewGuid().ToString("N").Substring(0, 14)
    aws cognito-idp admin-create-user --user-pool-id $PoolId --username $email --user-attributes "Name=email,Value=$email" "Name=email_verified,Value=true" "Name=name,Value=Tester-$label" --message-action SUPPRESS --region $Region --no-cli-pager | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not create test user $label" }
    $script:emails += $email
    aws cognito-idp admin-set-user-password --user-pool-id $PoolId --username $email --password $pw --permanent --region $Region --no-cli-pager | Out-Null
    if ($group) {
        aws cognito-idp admin-add-user-to-group --user-pool-id $PoolId --username $email --group-name $group --region $Region --no-cli-pager | Out-Null
    }
    $auth = aws cognito-idp admin-initiate-auth --user-pool-id $PoolId --auth-flow ADMIN_USER_PASSWORD_AUTH --client-id $ClientId --auth-parameters "USERNAME=$email,PASSWORD=$pw" --region $Region --no-cli-pager | ConvertFrom-Json
    if (-not $auth.AuthenticationResult) { throw "Could not sign in test user $label" }
    $auth.AuthenticationResult.IdToken
}

$block = {
    param($uri, $body, $key, $token, $go)
    while ((Get-Date) -lt $go) { Start-Sleep -Milliseconds 5 }
    try {
        $r = Invoke-WebRequest -Uri $uri -Method POST -Body $body -ContentType "application/json" `
            -Headers @{ "Idempotency-Key" = $key; Authorization = "Bearer $token" } -UseBasicParsing
        "$([int]$r.StatusCode)|$($r.Content)"
    } catch {
        $resp = $_.Exception.Response
        $t = $_.ErrorDetails.Message
        if (-not $t) { $t = (New-Object System.IO.StreamReader($resp.GetResponseStream())).ReadToEnd() }
        "$([int]$resp.StatusCode)|$t"
    }
}

function Run-Race($specs) {
    $go = (Get-Date).AddSeconds(8)
    $jobs = @()
    foreach ($s in $specs) {
        $jobs += Start-Job -ScriptBlock $block -ArgumentList "$Base/pickups/claim", $s.Body, $s.Key, $s.Token, $go
    }
    $results = $jobs | Wait-Job | Receive-Job
    $jobs | Remove-Job
    $results | ForEach-Object { ($_ -split "\|")[0] }
}

function New-RacePair($qtyStock, $qtyNeed) {
    $p = Call-Api POST "/collection-points" @{ name = "TEST Race Point $run"; area = "Haridwar, Uttarakhand"; address = "3 Race St"; inventory = @(@{ itemType = "blanket"; quantity = $qtyStock }) } $T.mgr1
    $s = Call-Api POST "/shelter-requests" @{ shelterName = "TEST Race Shelter $run"; area = "Haridwar, Uttarakhand"; address = "4 Race St"; itemType = "blanket"; quantityNeeded = $qtyNeed } $T.shelter1
    @{ Point = $p.Json.data.pointId; Request = $s.Json.data.requestId }
}

try {
    # ------------------------------------------------------------------
    Write-Host "`n== 0. Creating temporary test users (about a minute) ==" -ForegroundColor Cyan
    $roles = [ordered]@{ admin = "admin"; mgr1 = "collection-manager"; mgr2 = "collection-manager"
                         shelter1 = "shelter-rep"; shelter2 = "shelter-rep"; vol1 = $null; vol2 = $null }
    $T = @{}
    foreach ($label in $roles.Keys) {
        $T[$label] = New-TestUser $label $roles[$label]
        Write-Host "  created $label"
    }
    $sub = @{}
    foreach ($label in $roles.Keys) { $sub[$label] = (Call-Api GET "/me" $null $T[$label]).Json.data.userId }

    # ------------------------------------------------------------------
    Write-Host "`n== 1. Authentication: anonymous and invalid tokens ==" -ForegroundColor Cyan
    $anon = @(
        @("POST", "/collection-points", @{}), @("POST", "/shelter-requests", @{}),
        @("POST", "/pickups/claim", @{}), @("GET", "/pickups", $null), @("GET", "/me", $null),
        @("PUT", "/collection-points/cp_x/inventory", @{}), @("PUT", "/shelter-requests/sr_x", @{}),
        @("PUT", "/pickups/pu_x/status", @{}), @("POST", "/admin/pickups/pu_x/resolve", @{})
    )
    foreach ($a in $anon) {
        $r = Call-Api $a[0] $a[1] $a[2]
        Check "Anonymous $($a[0]) $($a[1]) rejected (401)" ($r.Status -eq 401) "got $($r.Status)"
    }
    $bad = Call-Api GET "/me" $null "not-a-real-token"
    Check "Invalid token rejected (401)" ($bad.Status -eq 401) "got $($bad.Status)"

    # ------------------------------------------------------------------
    Write-Host "`n== 2. Roles ==" -ForegroundColor Cyan
    $meV = Call-Api GET "/me" $null $T.vol1
    Check "Self-signup style user is only a volunteer" ((@($meV.Json.data.roles) -join ",") -eq "volunteer") "roles=$(@($meV.Json.data.roles) -join ',')"
    $meM = Call-Api GET "/me" $null $T.mgr1
    Check "Manager /me includes collection-manager" (@($meM.Json.data.roles) -contains "collection-manager")
    $meA = Call-Api GET "/me" $null $T.admin
    Check "Admin /me includes admin" (@($meA.Json.data.roles) -contains "admin")

    $r = Call-Api POST "/collection-points" @{ name = "X"; area = "Rishikesh, Uttarakhand"; address = "Y Street" } $T.vol1
    Check "Volunteer cannot create a collection point (403)" ($r.Status -eq 403) "got $($r.Status)"
    $r = Call-Api POST "/shelter-requests" @{ shelterName = "X"; area = "Rishikesh, Uttarakhand"; address = "Y Street"; itemType = "blanket"; quantityNeeded = 5 } $T.vol1
    Check "Volunteer cannot create a shelter request (403)" ($r.Status -eq 403) "got $($r.Status)"
    $r = Call-Api POST "/shelter-requests" @{ shelterName = "X"; area = "Rishikesh, Uttarakhand"; address = "Y Street"; itemType = "blanket"; quantityNeeded = 5 } $T.mgr1
    Check "Collection manager cannot create a shelter request (403)" ($r.Status -eq 403) "got $($r.Status)"
    $r = Call-Api POST "/collection-points" @{ name = "X"; area = "Rishikesh, Uttarakhand"; address = "Y Street" } $T.shelter1
    Check "Shelter rep cannot create a collection point (403)" ($r.Status -eq 403) "got $($r.Status)"
    $r = Call-Api POST "/admin/pickups/pu_00000000000000000000000000000000/resolve" @{ resolution = "RETURNED" } $T.vol1
    Check "Volunteer cannot use admin endpoint (403)" ($r.Status -eq 403) "got $($r.Status)"
    $r = Call-Api POST "/admin/pickups/pu_00000000000000000000000000000000/resolve" @{ resolution = "RETURNED" } $T.mgr1
    Check "Manager cannot use admin endpoint (403)" ($r.Status -eq 403) "got $($r.Status)"

    # ------------------------------------------------------------------
    Write-Host "`n== 3. Creating records and validating 'area' ==" -ForegroundColor Cyan
    $secretAddr = "ZZADDR-$run Secret Street"
    $secretPhone = "PHONE-$run-777"
    $secretContact = "ContactName-$run"
    $secretNotes = "NOTES-$run"

    $p = Call-Api POST "/collection-points" @{
        name = "TEST Point $run"; area = "Rishikesh, Uttarakhand"; address = $secretAddr
        contactName = $secretContact; contactPhone = $secretPhone
        inventory = @(@{ itemType = "blanket"; quantity = 20 }, @{ itemType = "jacket"; quantity = 10 })
    } $T.mgr1
    Check "Manager creates collection point (201)" ($p.Status -eq 201) "got $($p.Status) $($p.Raw)"
    $pointId = $p.Json.data.pointId
    Check "Owner response includes the address and isOwner" ($p.Json.data.address -eq $secretAddr -and $p.Json.data.isOwner -eq $true)

    $s = Call-Api POST "/shelter-requests" @{
        shelterName = "TEST Shelter $run"; area = "Rishikesh, Uttarakhand"; address = "Secret Lane $run"
        contactName = $secretContact; contactPhone = $secretPhone; notes = $secretNotes
        itemType = "blanket"; quantityNeeded = 15; urgency = "high"
    } $T.shelter1
    Check "Shelter rep creates request (201)" ($s.Status -eq 201) "got $($s.Status) $($s.Raw)"
    $reqId = $s.Json.data.requestId

    $badAreas = @(
        @{ label = "missing"; body = @{} }, @{ label = "N/A placeholder"; body = @{ area = "N/A" } },
        @{ label = "too short"; body = @{ area = "ab" } }, @{ label = "phone number"; body = @{ area = "9876543210" } },
        @{ label = "email address"; body = @{ area = "someone@example.com" } },
        @{ label = "same as address"; body = @{ area = "5 Same Road" } }
    )
    foreach ($b in $badAreas) {
        $body = @{ name = "X"; address = "5 Same Road" } + $b.body
        $r = Call-Api POST "/collection-points" $body $T.mgr1
        Check "Point with $($b.label) area rejected (400)" ($r.Status -eq 400) "got $($r.Status)"
    }
    $r = Call-Api POST "/shelter-requests" @{ shelterName = "X"; address = "Y Street"; itemType = "blanket"; quantityNeeded = 5 } $T.shelter1
    Check "Shelter request without area rejected (400)" ($r.Status -eq 400) "got $($r.Status)"

    # ------------------------------------------------------------------
    Write-Host "`n== 4. PRIVACY: anonymous users see no private data ==" -ForegroundColor Cyan
    $markers = @($secretAddr, $secretPhone, $secretContact, $secretNotes, $sub.mgr1, $sub.shelter1, $sub.admin)
    $publicPaths = @("/collection-points", "/collection-points/$pointId", "/shelter-requests", "/shelter-requests/$reqId", "/opportunities", "/stats")
    foreach ($path in $publicPaths) {
        $r = Call-Api GET $path
        $found = @($markers | Where-Object { $r.Raw.Contains($_) })
        $keys = [regex]::Matches($r.Raw, '"(address|contactName|contactPhone|notes|ownerId|pointOwnerId|requestOwnerId|volunteerId)"\s*:').Count
        Check "Anonymous GET $path leaks nothing private" ($r.Status -eq 200 -and $found.Count -eq 0 -and $keys -eq 0) "status=$($r.Status) leaked=$($found -join ',') privateKeys=$keys"
    }
    $pub = Call-Api GET "/collection-points/$pointId"
    Check "Public point view shows the general area" ($pub.Json.data.area -eq "Rishikesh, Uttarakhand")
    $pubR = Call-Api GET "/shelter-requests/$reqId"
    Check "Public request view shows area and fulfillment" ($pubR.Json.data.area -eq "Rishikesh, Uttarakhand" -and $pubR.Json.data.fulfillment -eq "OPEN")
    $opp = Call-Api GET "/opportunities"
    Check "Public opportunities include the open request" (@($opp.Json.data | Where-Object { $_.requestId -eq $reqId }).Count -eq 1)

    # ------------------------------------------------------------------
    Write-Host "`n== 5. PRIVACY: private details are restricted ==" -ForegroundColor Cyan
    $r = Call-Api GET "/collection-points/$pointId/private"
    Check "Anonymous point /private rejected (401)" ($r.Status -eq 401) "got $($r.Status)"
    $r = Call-Api GET "/shelter-requests/$reqId/private"
    Check "Anonymous request /private rejected (401)" ($r.Status -eq 401) "got $($r.Status)"

    $r = Call-Api GET "/collection-points/$pointId/private" $null $T.mgr1
    Check "Owner sees point address and phone" ($r.Status -eq 200 -and $r.Json.data.address -eq $secretAddr -and $r.Json.data.contactPhone -eq $secretPhone) "got $($r.Status)"
    $r = Call-Api GET "/collection-points/$pointId/private" $null $T.admin
    Check "Admin sees point address" ($r.Status -eq 200 -and $r.Json.data.address -eq $secretAddr) "got $($r.Status)"
    $r = Call-Api GET "/collection-points/$pointId/private" $null $T.mgr2
    Check "Another manager gets 403 on someone else's point" ($r.Status -eq 403 -and -not $r.Raw.Contains($secretAddr)) "got $($r.Status)"
    $r = Call-Api GET "/collection-points/$pointId/private" $null $T.vol2
    Check "Volunteer without a claim gets 403 on point" ($r.Status -eq 403 -and -not $r.Raw.Contains($secretAddr)) "got $($r.Status)"

    $r = Call-Api GET "/shelter-requests/$reqId/private" $null $T.shelter1
    Check "Owner sees shelter address, phone and notes" ($r.Status -eq 200 -and $r.Json.data.address -eq "Secret Lane $run" -and $r.Json.data.notes -eq $secretNotes) "got $($r.Status)"
    $r = Call-Api GET "/shelter-requests/$reqId/private" $null $T.admin
    Check "Admin sees shelter details" ($r.Status -eq 200) "got $($r.Status)"
    $r = Call-Api GET "/shelter-requests/$reqId/private" $null $T.shelter2
    Check "Another shelter rep gets 403 on someone else's request" ($r.Status -eq 403 -and -not $r.Raw.Contains($secretPhone)) "got $($r.Status)"
    $r = Call-Api GET "/shelter-requests/$reqId/private" $null $T.vol2
    Check "Volunteer without a claim gets 403 on request" ($r.Status -eq 403 -and -not $r.Raw.Contains($secretNotes)) "got $($r.Status)"

    # ------------------------------------------------------------------
    Write-Host "`n== 6. Ownership of writes ==" -ForegroundColor Cyan
    $r = Call-Api PUT "/collection-points/$pointId/inventory" @{ itemType = "jacket"; delta = 5 } $T.mgr2
    Check "Non-owner manager cannot change inventory (403)" ($r.Status -eq 403) "got $($r.Status)"
    $r = Call-Api PUT "/collection-points/$pointId/inventory" @{ itemType = "jacket"; delta = 5 } $T.vol1
    Check "Volunteer cannot change inventory (403)" ($r.Status -eq 403) "got $($r.Status)"
    $r = Call-Api PUT "/collection-points/$pointId/inventory" @{ itemType = "jacket"; delta = 5 } $T.mgr1
    Check "Owner adds 5 jackets (10 to 15)" ($r.Status -eq 200 -and $r.Json.data.quantityAvailable -eq 15) "got $($r.Status) $($r.Raw)"
    $r = Call-Api PUT "/collection-points/$pointId/inventory" @{ itemType = "jacket"; delta = -999 } $T.mgr1
    Check "Removing more than available rejected (409)" ($r.Status -eq 409 -and $r.Json.error.code -eq "INSUFFICIENT_STOCK") "got $($r.Status)"
    $r = Call-Api PUT "/collection-points/$pointId" @{ name = "Hijacked" } $T.mgr2
    Check "Non-owner cannot edit the point profile (403)" ($r.Status -eq 403) "got $($r.Status)"
    $r = Call-Api PUT "/collection-points/$pointId" @{ area = "9876543210" } $T.mgr1
    Check "Owner cannot set an invalid area (400)" ($r.Status -eq 400) "got $($r.Status)"
    $r = Call-Api PUT "/collection-points/$pointId" @{ area = "Haridwar, Uttarakhand" } $T.mgr1
    Check "Owner updates area (200)" ($r.Status -eq 200 -and $r.Json.data.area -eq "Haridwar, Uttarakhand") "got $($r.Status)"
    $r = Call-Api PUT "/shelter-requests/$reqId" @{ urgency = "LOW" } $T.shelter2
    Check "Non-owner shelter rep cannot edit the request (403)" ($r.Status -eq 403) "got $($r.Status)"
    $r = Call-Api PUT "/shelter-requests/$reqId" @{ urgency = "MEDIUM" } $T.shelter1
    Check "Owner edits the request (200)" ($r.Status -eq 200 -and $r.Json.data.urgency -eq "MEDIUM") "got $($r.Status)"

    # ------------------------------------------------------------------
    Write-Host "`n== 7. Claims, idempotency, rejections ==" -ForegroundColor Cyan
    $key1 = "test-$run-claim1"
    $c1 = Claim $pointId $reqId 12 $T.vol1 $key1
    Check "Volunteer claims 12 (201)" ($c1.Status -eq 201) "got $($c1.Status) $($c1.Raw)"
    $pu1 = $c1.Json.data.pickupId
    Check "Claim response hides owner IDs" (-not $c1.Raw.Contains("OwnerId"))
    Check "Stock dropped from 20 to 8" ((Stock $pointId "blanket") -eq 8)
    $rq = Call-Api GET "/shelter-requests/$reqId"
    Check "Shelter outstanding 3, allocated 12" ($rq.Json.data.quantityOutstanding -eq 3 -and $rq.Json.data.quantityAllocated -eq 12)

    $c1b = Claim $pointId $reqId 12 $T.vol1 $key1
    Check "Same key replay returns 200 with the same pickup" ($c1b.Status -eq 200 -and $c1b.Json.idempotentReplay -eq $true -and $c1b.Json.data.pickupId -eq $pu1) "got $($c1b.Status)"
    Check "Replay did not change stock" ((Stock $pointId "blanket") -eq 8)
    $c1c = Claim $pointId $reqId 5 $T.vol1 $key1
    Check "Same key with different quantity rejected (422)" ($c1c.Status -eq 422) "got $($c1c.Status)"
    $nokey = Call-Api POST "/pickups/claim" @{ pointId = $pointId; requestId = $reqId; itemType = "blanket"; quantity = 1 } $T.vol1
    Check "Claim without Idempotency-Key rejected (400)" ($nokey.Status -eq 400) "got $($nokey.Status)"
    $over1 = Claim $pointId $reqId 9 $T.vol2 "test-$run-over1"
    Check "Claim above stock rejected (409 INSUFFICIENT_STOCK)" ($over1.Status -eq 409 -and $over1.Json.error.code -eq "INSUFFICIENT_STOCK") "got $($over1.Status) $($over1.Json.error.code)"
    $over2 = Claim $pointId $reqId 5 $T.vol2 "test-$run-over2"
    Check "Claim above shelter need rejected (409 REQUEST_QUANTITY_EXCEEDED)" ($over2.Status -eq 409 -and $over2.Json.error.code -eq "REQUEST_QUANTITY_EXCEEDED") "got $($over2.Status) $($over2.Json.error.code)"
    $red = Call-Api PUT "/shelter-requests/$reqId" @{ quantityNeeded = 10 } $T.shelter1
    Check "Cannot reduce request below committed 12 (409)" ($red.Status -eq 409 -and $red.Json.error.code -eq "QUANTITY_BELOW_ALLOCATED") "got $($red.Status)"
    $ghost = Claim "cp_doesnotexist" $reqId 1 $T.vol2 "test-$run-ghost"
    Check "Claim on a missing point rejected (404)" ($ghost.Status -eq 404) "got $($ghost.Status)"

    # ------------------------------------------------------------------
    Write-Host "`n== 8. PRIVACY: access follows the active claim ==" -ForegroundColor Cyan
    $r = Call-Api GET "/collection-points/$pointId/private" $null $T.vol1
    Check "Volunteer with an active claim sees the point address" ($r.Status -eq 200 -and $r.Json.data.address -eq $secretAddr) "got $($r.Status)"
    $r = Call-Api GET "/shelter-requests/$reqId/private" $null $T.vol1
    Check "Volunteer with an active claim sees the delivery address" ($r.Status -eq 200 -and $r.Json.data.address -eq "Secret Lane $run") "got $($r.Status)"
    $r = Call-Api GET "/collection-points/$pointId/private" $null $T.vol2
    Check "Other volunteer still gets 403" ($r.Status -eq 403) "got $($r.Status)"

    Write-Host "`n== 9. Pickup visibility ==" -ForegroundColor Cyan
    $r = Call-Api GET "/pickups/$pu1" $null $T.vol2
    Check "Unrelated user gets 404 for someone else's pickup" ($r.Status -eq 404) "got $($r.Status)"
    $r = Call-Api GET "/pickups" $null $T.vol2
    Check "Unrelated user's pickup list excludes it" ($r.Status -eq 200 -and @($r.Json.data | Where-Object { $_.pickupId -eq $pu1 }).Count -eq 0)
    $r = Call-Api GET "/pickups/$pu1" $null $T.mgr1
    Check "Point owner can view the pickup without volunteer ID" ($r.Status -eq 200 -and -not $r.Raw.Contains($sub.vol1)) "got $($r.Status)"
    $r = Call-Api GET "/pickups/$pu1" $null $T.admin
    Check "Admin sees the volunteer ID" ($r.Status -eq 200 -and $r.Json.data.volunteerId -eq $sub.vol1) "got $($r.Status)"
    $r = Call-Api PUT "/pickups/$pu1/status" @{ status = "CANCELLED" } $T.vol2
    Check "Unrelated user cannot change the pickup (404)" ($r.Status -eq 404) "got $($r.Status)"
    $r = Call-Api PUT "/pickups/$pu1/status" @{ status = "CANCELLED" } $T.mgr1
    Check "Point owner can view but not change the pickup (403)" ($r.Status -eq 403) "got $($r.Status)"

    # ------------------------------------------------------------------
    Write-Host "`n== 10. Cancellation restores stock and revokes access ==" -ForegroundColor Cyan
    $cx = Call-Api PUT "/pickups/$pu1/status" @{ status = "CANCELLED" } $T.vol1
    Check "Volunteer cancels a CLAIMED pickup" ($cx.Status -eq 200 -and $cx.Json.data.status -eq "CANCELLED") "got $($cx.Status)"
    Check "Stock restored to 20" ((Stock $pointId "blanket") -eq 20)
    $rq = Call-Api GET "/shelter-requests/$reqId"
    Check "Shelter outstanding restored to 15" ($rq.Json.data.quantityOutstanding -eq 15 -and $rq.Json.data.quantityAllocated -eq 0)
    $r = Call-Api GET "/collection-points/$pointId/private" $null $T.vol1
    Check "Access to the address ends after cancellation (403)" ($r.Status -eq 403) "got $($r.Status)"
    $cx2 = Call-Api PUT "/pickups/$pu1/status" @{ status = "CANCELLED" } $T.vol1
    Check "Cancelling twice rejected (409)" ($cx2.Status -eq 409) "got $($cx2.Status)"

    Write-Host "`n== 11. Full lifecycle ==" -ForegroundColor Cyan
    $c2 = Claim $pointId $reqId 5 $T.vol1 "test-$run-claim2"
    $pu2 = $c2.Json.data.pickupId
    $x = Call-Api PUT "/pickups/$pu2/status" @{ status = "PICKED_UP" } $T.vol1
    Check "CLAIMED to PICKED_UP" ($x.Status -eq 200 -and $x.Json.data.status -eq "PICKED_UP") "got $($x.Status)"
    $x = Call-Api PUT "/pickups/$pu2/status" @{ status = "CANCELLED" } $T.vol1
    Check "Cancel after pickup blocked (409 CANCELLATION_NOT_ALLOWED)" ($x.Status -eq 409 -and $x.Json.error.code -eq "CANCELLATION_NOT_ALLOWED") "got $($x.Status) $($x.Json.error.code)"
    $x = Call-Api PUT "/pickups/$pu2/status" @{ status = "DELIVERED" } $T.vol1
    Check "PICKED_UP to DELIVERED" ($x.Status -eq 200 -and $x.Json.data.status -eq "DELIVERED") "got $($x.Status)"
    $rq = Call-Api GET "/shelter-requests/$reqId"
    Check "Shelter shows 5 delivered" ($rq.Json.data.quantityDelivered -eq 5)
    Check "Stock is 15 (5 left with the shelter)" ((Stock $pointId "blanket") -eq 15)
    $r = Call-Api GET "/shelter-requests/$reqId/private" $null $T.vol1
    Check "Access to the shelter address ends after delivery (403)" ($r.Status -eq 403) "got $($r.Status)"

    Write-Host "`n== 12. Admin resolution ==" -ForegroundColor Cyan
    $c3 = Claim $pointId $reqId 2 $T.vol2 "test-$run-claim3"
    $pu3 = $c3.Json.data.pickupId
    Call-Api PUT "/pickups/$pu3/status" @{ status = "PICKED_UP" } $T.vol2 | Out-Null
    $iss = Call-Api PUT "/pickups/$pu3/status" @{ status = "ISSUE_REPORTED"; note = "Car broke down" } $T.vol2
    Check "Volunteer reports an issue" ($iss.Status -eq 200 -and $iss.Json.data.status -eq "ISSUE_REPORTED") "got $($iss.Status)"
    $before = Stock $pointId "blanket"
    $res = Call-Api POST "/admin/pickups/$pu3/resolve" @{ resolution = "RETURNED"; note = "Goods returned" } $T.vol2
    Check "Volunteer cannot resolve their own issue (403)" ($res.Status -eq 403) "got $($res.Status)"
    $res = Call-Api POST "/admin/pickups/$pu3/resolve" @{ resolution = "RETURNED"; note = "Goods returned" } $T.admin
    Check "Admin resolves as RETURNED" ($res.Status -eq 200 -and $res.Json.data.status -eq "RETURNED") "got $($res.Status)"
    Check "Returned stock added back (+2)" ((Stock $pointId "blanket") -eq ($before + 2))

    # ------------------------------------------------------------------
    Write-Host "`n== 13. RACE: two volunteers claim 12 each (stock 20, need 15) ==" -ForegroundColor Cyan
    $race = New-RacePair 20 15
    $specs = @()
    foreach ($v in @("vol1", "vol2")) {
        $body = @{ pointId = $race.Point; requestId = $race.Request; itemType = "blanket"; quantity = 12 } | ConvertTo-Json -Compress
        $specs += @{ Body = $body; Key = "test-$run-race-$v"; Token = $T[$v] }
    }
    Write-Host "  Both claims fire at the same instant. Waiting..."
    $codes = Run-Race $specs
    Write-Host "    codes: $($codes -join ', ')"
    Check "Exactly one claim succeeded (201)" (@($codes | Where-Object { $_ -eq "201" }).Count -eq 1)
    Check "The other was rejected (409)" (@($codes | Where-Object { $_ -eq "409" }).Count -eq 1)
    Check "Stock is exactly 8 (never negative)" ((Stock $race.Point "blanket") -eq 8)
    $rq = Call-Api GET "/shelter-requests/$($race.Request)"
    Check "Shelter allocated exactly 12" ($rq.Json.data.quantityAllocated -eq 12 -and $rq.Json.data.quantityOutstanding -eq 3)

    Write-Host "`n== 14. RACE: same volunteer, same Idempotency-Key, sent twice at once ==" -ForegroundColor Cyan
    $race2 = New-RacePair 20 15
    $body = @{ pointId = $race2.Point; requestId = $race2.Request; itemType = "blanket"; quantity = 5 } | ConvertTo-Json -Compress
    $specs = @(@{ Body = $body; Key = "test-$run-dup"; Token = $T.vol1 }, @{ Body = $body; Key = "test-$run-dup"; Token = $T.vol1 })
    $codes = Run-Race $specs
    Write-Host "    codes: $($codes -join ', ')"
    Check "At most one new pickup was created (one 201)" (@($codes | Where-Object { $_ -eq "201" }).Count -eq 1)
    Check "Stock dropped by 5 only once (15)" ((Stock $race2.Point "blanket") -eq 15)
    $list = Call-Api GET "/pickups?pointId=$($race2.Point)" $null $T.vol1
    Check "Exactly one pickup record exists" ($list.Json.count -eq 1) "count=$($list.Json.count)"

    Write-Host "`n== 15. Stats ==" -ForegroundColor Cyan
    $st = Call-Api GET "/stats"
    Check "Public stats respond (200)" ($st.Status -eq 200 -and $null -ne $st.Json.data.totals)
}
finally {
    Write-Host "`n== Cleaning up temporary Cognito users ==" -ForegroundColor Cyan
    foreach ($e in $script:emails) {
        aws cognito-idp admin-delete-user --user-pool-id $PoolId --username $e --region $Region --no-cli-pager | Out-Null
    }
    Write-Host "  removed $($script:emails.Count) users"
}

Write-Host "`n=============================================="
Write-Host "RESULT: $script:pass passed, $script:fail failed" -ForegroundColor $(if ($script:fail -eq 0) { "Green" } else { "Red" })