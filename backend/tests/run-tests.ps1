# WinterAid API test suite (Windows PowerShell 5.1 or PowerShell 7)
$base = "https://toyfgabmqi.execute-api.ap-south-1.amazonaws.com"
$script:pass = 0
$script:fail = 0
$run = [guid]::NewGuid().ToString("N").Substring(0, 8)

function Call-Api($Method, $Path, $Body = $null, $Headers = @{}) {
    $params = @{
        Uri = "$base$Path"; Method = $Method; UseBasicParsing = $true
        Headers = $Headers; ContentType = "application/json"
    }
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
    [pscustomobject]@{ Status = $status; Json = ($text | ConvertFrom-Json) }
}

function Check($name, $condition, $detail = "") {
    if ($condition) { Write-Host "  PASS  $name" -ForegroundColor Green; $script:pass++ }
    else { Write-Host "  FAIL  $name  $detail" -ForegroundColor Red; $script:fail++ }
}

function Stock($pointId, $item) {
    $r = Call-Api GET "/collection-points/$pointId"
    ($r.Json.data.inventory | Where-Object { $_.itemType -eq $item }).quantityAvailable
}

function Claim($pointId, $requestId, $qty, $vol, $key, $item = "blanket") {
    Call-Api POST "/pickups/claim" @{
        pointId = $pointId; requestId = $requestId; itemType = $item
        quantity = $qty; volunteerId = $vol
    } @{ "Idempotency-Key" = $key }
}

Write-Host "`n== 1. Setup: collection point and shelter request ==" -ForegroundColor Cyan
$p = Call-Api POST "/collection-points" @{
    name = "TEST Point $run"; address = "1 Test Road"
    inventory = @(@{ itemType = "blanket"; quantity = 20 }, @{ itemType = "jacket"; quantity = 10 })
}
Check "Create collection point returns 201" ($p.Status -eq 201) "got $($p.Status)"
$pointId = $p.Json.data.pointId
Check "Point has total stock of 30" ($p.Json.data.totalAvailable -eq 30)

$s = Call-Api POST "/shelter-requests" @{
    shelterName = "TEST Shelter $run"; address = "2 Test Lane"
    itemType = "blanket"; quantityNeeded = 15; urgency = "high"
}
Check "Create shelter request returns 201" ($s.Status -eq 201) "got $($s.Status)"
$reqId = $s.Json.data.requestId
Check "Request starts OPEN with 15 outstanding" ($s.Json.data.fulfillment -eq "OPEN" -and $s.Json.data.quantityOutstanding -eq 15)

Write-Host "`n== 2. Input validation ==" -ForegroundColor Cyan
$v1 = Call-Api POST "/shelter-requests" @{ shelterName = "X"; address = "Y"; itemType = "blanket"; quantityNeeded = -5 }
Check "Negative quantity rejected (400)" ($v1.Status -eq 400) "got $($v1.Status)"
$v2 = Call-Api POST "/shelter-requests" @{ shelterName = "X"; address = "Y"; itemType = "blanket"; quantityNeeded = 2.5 }
Check "Decimal quantity rejected (400)" ($v2.Status -eq 400) "got $($v2.Status)"
$v3 = Call-Api POST "/shelter-requests" @{ shelterName = "X"; address = "Y"; itemType = "Bad Type!"; quantityNeeded = 5 }
Check "Invalid item type rejected (400)" ($v3.Status -eq 400) "got $($v3.Status)"

Write-Host "`n== 3. Claim, idempotency, rejections ==" -ForegroundColor Cyan
$key1 = "test-$run-claim1"
$c1 = Claim $pointId $reqId 12 "vol-alice" $key1
Check "Claim 12 returns 201" ($c1.Status -eq 201) "got $($c1.Status)"
$pickup1 = $c1.Json.data.pickupId
Check "Stock dropped from 20 to 8" ((Stock $pointId "blanket") -eq 8)
$rq = Call-Api GET "/shelter-requests/$reqId"
Check "Shelter outstanding is now 3, allocated 12" ($rq.Json.data.quantityOutstanding -eq 3 -and $rq.Json.data.quantityAllocated -eq 12)

$c1b = Claim $pointId $reqId 12 "vol-alice" $key1
Check "Same key replay returns 200 with idempotentReplay" ($c1b.Status -eq 200 -and $c1b.Json.idempotentReplay -eq $true) "got $($c1b.Status)"
Check "Replay returned the same pickup" ($c1b.Json.data.pickupId -eq $pickup1)
Check "Replay did not change stock (still 8)" ((Stock $pointId "blanket") -eq 8)

$c1c = Claim $pointId $reqId 5 "vol-alice" $key1
Check "Same key with different quantity rejected (422)" ($c1c.Status -eq 422) "got $($c1c.Status)"

$nokey = Call-Api POST "/pickups/claim" @{ pointId = $pointId; requestId = $reqId; itemType = "blanket"; quantity = 1; volunteerId = "vol-alice" }
Check "Claim without Idempotency-Key rejected (400)" ($nokey.Status -eq 400) "got $($nokey.Status)"

$over1 = Claim $pointId $reqId 9 "vol-bob" "test-$run-over1"
Check "Claim above stock rejected (409 INSUFFICIENT_STOCK)" ($over1.Status -eq 409 -and $over1.Json.error.code -eq "INSUFFICIENT_STOCK") "got $($over1.Status) $($over1.Json.error.code)"

$over2 = Claim $pointId $reqId 5 "vol-bob" "test-$run-over2"
Check "Claim above shelter need rejected (409 REQUEST_QUANTITY_EXCEEDED)" ($over2.Status -eq 409 -and $over2.Json.error.code -eq "REQUEST_QUANTITY_EXCEEDED") "got $($over2.Status) $($over2.Json.error.code)"

$red = Call-Api PUT "/shelter-requests/$reqId" @{ quantityNeeded = 10 }
Check "Cannot reduce request below committed 12 (409)" ($red.Status -eq 409 -and $red.Json.error.code -eq "QUANTITY_BELOW_ALLOCATED") "got $($red.Status)"

Write-Host "`n== 4. Cancellation restores stock ==" -ForegroundColor Cyan
$wrong = Call-Api PUT "/pickups/$pickup1/status" @{ status = "CANCELLED"; volunteerId = "vol-mallory" }
Check "Another volunteer cannot change the pickup (403)" ($wrong.Status -eq 403) "got $($wrong.Status)"
$cx = Call-Api PUT "/pickups/$pickup1/status" @{ status = "CANCELLED"; volunteerId = "vol-alice" }
Check "Cancel CLAIMED pickup succeeds" ($cx.Status -eq 200 -and $cx.Json.data.status -eq "CANCELLED") "got $($cx.Status)"
Check "Stock restored to 20" ((Stock $pointId "blanket") -eq 20)
$rq = Call-Api GET "/shelter-requests/$reqId"
Check "Shelter outstanding restored to 15" ($rq.Json.data.quantityOutstanding -eq 15 -and $rq.Json.data.quantityAllocated -eq 0)
$cx2 = Call-Api PUT "/pickups/$pickup1/status" @{ status = "CANCELLED"; volunteerId = "vol-alice" }
Check "Cancelling twice rejected (409)" ($cx2.Status -eq 409) "got $($cx2.Status)"

Write-Host "`n== 5. Full lifecycle: claim, pick up, cancel blocked, deliver ==" -ForegroundColor Cyan
$c2 = Claim $pointId $reqId 5 "vol-carol" "test-$run-claim2"
$pickup2 = $c2.Json.data.pickupId
$pu = Call-Api PUT "/pickups/$pickup2/status" @{ status = "PICKED_UP"; volunteerId = "vol-carol" }
Check "CLAIMED to PICKED_UP succeeds" ($pu.Status -eq 200 -and $pu.Json.data.status -eq "PICKED_UP") "got $($pu.Status)"
$cxp = Call-Api PUT "/pickups/$pickup2/status" @{ status = "CANCELLED"; volunteerId = "vol-carol" }
Check "Cancel after pickup blocked (409 CANCELLATION_NOT_ALLOWED)" ($cxp.Status -eq 409 -and $cxp.Json.error.code -eq "CANCELLATION_NOT_ALLOWED") "got $($cxp.Status) $($cxp.Json.error.code)"
$dl = Call-Api PUT "/pickups/$pickup2/status" @{ status = "DELIVERED"; volunteerId = "vol-carol" }
Check "PICKED_UP to DELIVERED succeeds" ($dl.Status -eq 200 -and $dl.Json.data.status -eq "DELIVERED") "got $($dl.Status)"
$rq = Call-Api GET "/shelter-requests/$reqId"
Check "Shelter shows 5 delivered" ($rq.Json.data.quantityDelivered -eq 5)
Check "Stock is 15 (5 left with the shelter)" ((Stock $pointId "blanket") -eq 15)

Write-Host "`n== 6. Admin resolution after an issue ==" -ForegroundColor Cyan
$c3 = Claim $pointId $reqId 2 "vol-dave" "test-$run-claim3"
$pickup3 = $c3.Json.data.pickupId
Call-Api PUT "/pickups/$pickup3/status" @{ status = "PICKED_UP"; volunteerId = "vol-dave" } | Out-Null
$iss = Call-Api PUT "/pickups/$pickup3/status" @{ status = "ISSUE_REPORTED"; volunteerId = "vol-dave"; note = "Car broke down" }
Check "Volunteer can report an issue" ($iss.Status -eq 200 -and $iss.Json.data.status -eq "ISSUE_REPORTED") "got $($iss.Status)"
$stockBefore = Stock $pointId "blanket"
$res = Call-Api POST "/admin/pickups/$pickup3/resolve" @{ resolution = "RETURNED"; adminId = "admin-1"; note = "Goods returned" }
Check "Admin resolves as RETURNED" ($res.Status -eq 200 -and $res.Json.data.status -eq "RETURNED") "got $($res.Status)"
Check "Returned stock added back (+2)" ((Stock $pointId "blanket") -eq ($stockBefore + 2))

Write-Host "`n== 7. CONCURRENCY RACE: two volunteers claim 12 each (stock 20, need 15) ==" -ForegroundColor Cyan
$p2 = Call-Api POST "/collection-points" @{ name = "TEST Race Point $run"; address = "3 Race St"; inventory = @(@{ itemType = "blanket"; quantity = 20 }) }
$race_point = $p2.Json.data.pointId
$s2 = Call-Api POST "/shelter-requests" @{ shelterName = "TEST Race Shelter $run"; address = "4 Race St"; itemType = "blanket"; quantityNeeded = 15 }
$race_req = $s2.Json.data.requestId

$block = {
    param($uri, $body, $key, $go)
    while ((Get-Date) -lt $go) { Start-Sleep -Milliseconds 5 }
    try {
        $r = Invoke-WebRequest -Uri $uri -Method POST -Body $body -ContentType "application/json" `
            -Headers @{ "Idempotency-Key" = $key } -UseBasicParsing
        "$([int]$r.StatusCode)|$($r.Content)"
    } catch {
        $resp = $_.Exception.Response
        $t = $_.ErrorDetails.Message
        if (-not $t) { $t = (New-Object System.IO.StreamReader($resp.GetResponseStream())).ReadToEnd() }
        "$([int]$resp.StatusCode)|$t"
    }
}
$go = (Get-Date).AddSeconds(8)
$jobs = @()
foreach ($vol in @("vol-racer-A", "vol-racer-B")) {
    $body = @{ pointId = $race_point; requestId = $race_req; itemType = "blanket"; quantity = 12; volunteerId = $vol } | ConvertTo-Json -Compress
    $jobs += Start-Job -ScriptBlock $block -ArgumentList "$base/pickups/claim", $body, "test-$run-$vol", $go
}
Write-Host "  Both claims fire at the same instant. Waiting..."
$results = $jobs | Wait-Job | Receive-Job
$jobs | Remove-Job
$codes = $results | ForEach-Object { ($_ -split "\|")[0] }
$results | ForEach-Object { Write-Host "    -> $(($_ -split '\|')[0])  $(($_ -split '\|', 2)[1].Substring(0, [Math]::Min(110, ($_ -split '\|', 2)[1].Length)))" }
Check "Exactly one claim succeeded (201)" (($codes | Where-Object { $_ -eq "201" }).Count -eq 1)
Check "The other was rejected (409)" (($codes | Where-Object { $_ -eq "409" }).Count -eq 1)
Check "Stock is exactly 8 (never negative)" ((Stock $race_point "blanket") -eq 8)
$rq = Call-Api GET "/shelter-requests/$race_req"
Check "Shelter allocated exactly 12" ($rq.Json.data.quantityAllocated -eq 12 -and $rq.Json.data.quantityOutstanding -eq 3)

Write-Host "`n== 8. Stats ==" -ForegroundColor Cyan
$st = Call-Api GET "/stats"
Check "Stats endpoint responds" ($st.Status -eq 200)
$st.Json.data | ConvertTo-Json -Depth 6

Write-Host "`n=============================================="
Write-Host "RESULT: $script:pass passed, $script:fail failed" -ForegroundColor $(if ($script:fail -eq 0) { "Green" } else { "Red" })