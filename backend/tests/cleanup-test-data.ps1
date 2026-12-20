# Removes collection points, shelter requests and pickups whose NAME starts with a prefix.
# Dry run by default. Add -Apply to delete.  Example: -Prefix DEMO
param([switch]$Apply, [string]$Region = "ap-south-1", [string]$Prefix = "TEST")

$pointsTable = "WinterAidCollectionPoints"
$requestsTable = "WinterAidShelterRequests"
$pickupsTable = "WinterAidPickups"
$pattern = "$Prefix*"

function Get-All($table) {
    $out = aws dynamodb scan --table-name $table --region $Region --no-cli-pager --output json | ConvertFrom-Json
    @($out.Items)
}

function Remove-DdbItem($table, $key) {
    $file = Join-Path $env:TEMP "wa-delete.json"
    @{ TableName = $table; Key = $key } | ConvertTo-Json -Depth 5 -Compress | Set-Content -Path $file -Encoding ascii
    aws dynamodb delete-item --cli-input-json "file://$file" --region $Region --no-cli-pager | Out-Null
}

$points = Get-All $pointsTable
$requests = Get-All $requestsTable
$pickups = Get-All $pickupsTable

$matchPointIds = @($points | Where-Object { $_.itemType.S -eq "#PROFILE" -and $_.name.S -like $pattern } | ForEach-Object { $_.pointId.S })
$matchRequestIds = @($requests | Where-Object { $_.shelterName.S -like $pattern } | ForEach-Object { $_.requestId.S })
$pointRows = @($points | Where-Object { $matchPointIds -contains $_.pointId.S })
$requestRows = @($requests | Where-Object { $matchRequestIds -contains $_.requestId.S })
$pickupRows = @($pickups | Where-Object { $matchPointIds -contains $_.pointId.S -or $matchRequestIds -contains $_.requestId.S })

Write-Host "Prefix: '$Prefix'   (tables hold: $($points.Count) point rows, $($requests.Count) requests, $($pickups.Count) pickups)"
Write-Host "Matching collection point rows (profile + inventory): $($pointRows.Count)  ($($matchPointIds.Count) points)"
Write-Host "Matching shelter requests:                            $($requestRows.Count)"
Write-Host "Matching pickups:                                     $($pickupRows.Count)"

if (-not $Apply) {
    Write-Host "`nDry run only. Re-run with -Apply to delete these records." -ForegroundColor Yellow
    return
}

foreach ($r in $pickupRows) { Remove-DdbItem $pickupsTable @{ pickupId = @{ S = $r.pickupId.S } } }
foreach ($r in $requestRows) { Remove-DdbItem $requestsTable @{ requestId = @{ S = $r.requestId.S } } }
foreach ($r in $pointRows) { Remove-DdbItem $pointsTable @{ pointId = @{ S = $r.pointId.S }; itemType = @{ S = $r.itemType.S } } }
Write-Host "`nDeleted." -ForegroundColor Green