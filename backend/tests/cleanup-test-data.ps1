# Removes TEST* collection points, TEST* shelter requests and their pickups.
# Dry run by default. Add -Apply to actually delete.
param([switch]$Apply, [string]$Region = "ap-south-1", [string]$Prefix = "TEST")

$pointsTable = "WinterAidCollectionPoints"
$requestsTable = "WinterAidShelterRequests"
$pickupsTable = "WinterAidPickups"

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

$testPointIds = @($points | Where-Object { $_.itemType.S -eq "#PROFILE" -and $_.name.S -like "TEST*" } | ForEach-Object { $_.pointId.S })
$testRequestIds = @($requests | Where-Object { $_.shelterName.S -like "TEST*" } | ForEach-Object { $_.requestId.S })
$pointRows = @($points | Where-Object { $testPointIds -contains $_.pointId.S })
$requestRows = @($requests | Where-Object { $testRequestIds -contains $_.requestId.S })
$pickupRows = @($pickups | Where-Object { $testPointIds -contains $_.pointId.S -or $testRequestIds -contains $_.requestId.S })

Write-Host "Collection point rows (profile + inventory): $($pointRows.Count)  ($($testPointIds.Count) points)"
Write-Host "Shelter requests:                             $($requestRows.Count)"
Write-Host "Pickups:                                      $($pickupRows.Count)"

if (-not $Apply) {
    Write-Host "`nDry run only. Re-run with -Apply to delete these records." -ForegroundColor Yellow
    return
}

foreach ($r in $pickupRows) { Remove-DdbItem $pickupsTable @{ pickupId = @{ S = $r.pickupId.S } } }
foreach ($r in $requestRows) { Remove-DdbItem $requestsTable @{ requestId = @{ S = $r.requestId.S } } }
foreach ($r in $pointRows) { Remove-DdbItem $pointsTable @{ pointId = @{ S = $r.pointId.S }; itemType = @{ S = $r.itemType.S } } }
Write-Host "`nDeleted." -ForegroundColor Green