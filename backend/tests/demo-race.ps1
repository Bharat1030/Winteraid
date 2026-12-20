# Live demo: two claims race for the same stock. Creates DEMO Race records.
param(
    [Parameter(Mandatory = $true)][string]$PoolId,
    [Parameter(Mandatory = $true)][string]$ClientId,
    [Parameter(Mandatory = $true)][string]$Email,
    [string]$Base = "https://toyfgabmqi.execute-api.ap-south-1.amazonaws.com",
    [string]$Region = "ap-south-1"
)

$sec = Read-Host "Password for $Email" -AsSecureString
$pw = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
$auth = aws cognito-idp admin-initiate-auth --user-pool-id $PoolId --auth-flow ADMIN_USER_PASSWORD_AUTH --client-id $ClientId --auth-parameters "USERNAME=$Email,PASSWORD=$pw" --region $Region --no-cli-pager | ConvertFrom-Json
if (-not $auth.AuthenticationResult) { throw "Sign-in failed." }
$token = $auth.AuthenticationResult.IdToken
$h = @{ Authorization = "Bearer $token" }
$run = [guid]::NewGuid().ToString("N").Substring(0, 6)

$p = Invoke-RestMethod -Method Post "$Base/collection-points" -Headers $h -ContentType "application/json" -Body (@{
    name = "DEMO Race Depot $run"; area = "Haridwar, Uttarakhand"; address = "Demo address, not a real location"
    inventory = @(@{ itemType = "blanket"; quantity = 20 }) } | ConvertTo-Json -Depth 5)
$s = Invoke-RestMethod -Method Post "$Base/shelter-requests" -Headers $h -ContentType "application/json" -Body (@{
    shelterName = "DEMO Race Shelter $run"; area = "Haridwar, Uttarakhand"; address = "Demo address, not a real location"
    itemType = "blanket"; quantityNeeded = 15; urgency = "high" } | ConvertTo-Json)
$pointId = $p.data.pointId
$reqId = $s.data.requestId

Write-Host "`nCollection point stock: 20 blankets.  Shelter needs: 15 blankets."
Write-Host "Two volunteers each try to claim 12 at the same instant...`n"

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

$body = @{ pointId = $pointId; requestId = $reqId; itemType = "blanket"; quantity = 12 } | ConvertTo-Json -Compress
$go = (Get-Date).AddSeconds(5)
$jobs = foreach ($v in @("A", "B")) {
    Start-Job -ScriptBlock $block -ArgumentList "$Base/pickups/claim", $body, "race-$run-$v", $token, $go
}
$results = $jobs | Wait-Job | Receive-Job
$jobs | Remove-Job

$i = 0
foreach ($r in $results) {
    $i++
    $code, $text = $r -split "\|", 2
    $json = $text | ConvertFrom-Json
    if ($code -eq "201") { Write-Host "  Volunteer $i -> $code  CLAIMED 12 blankets" -ForegroundColor Green }
    else { Write-Host "  Volunteer $i -> $code  $($json.error.code): $($json.error.message)" -ForegroundColor Yellow }
}

$stock = (Invoke-RestMethod "$Base/collection-points/$pointId").data.inventory[0].quantityAvailable
$req = (Invoke-RestMethod "$Base/shelter-requests/$reqId").data
Write-Host "`nFinal stock: $stock (never negative).  Shelter allocated: $($req.quantityAllocated), still needed: $($req.quantityOutstanding)." -ForegroundColor Cyan