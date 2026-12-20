# Seeds clearly labelled DEMO data using your admin account. Run once.
param(
    [Parameter(Mandatory = $true)][string]$PoolId,
    [Parameter(Mandatory = $true)][string]$ClientId,
    [Parameter(Mandatory = $true)][string]$Email,
    [string]$Base = "https://toyfgabmqi.execute-api.ap-south-1.amazonaws.com",
    [string]$Region = "ap-south-1",
    [switch]$Force
)

$sec = Read-Host "Password for $Email" -AsSecureString
$pw = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
$auth = aws cognito-idp admin-initiate-auth --user-pool-id $PoolId --auth-flow ADMIN_USER_PASSWORD_AUTH --client-id $ClientId --auth-parameters "USERNAME=$Email,PASSWORD=$pw" --region $Region --no-cli-pager | ConvertFrom-Json
if (-not $auth.AuthenticationResult) { throw "Sign-in failed. Check the email, password and client ID." }
$h = @{ Authorization = "Bearer $($auth.AuthenticationResult.IdToken)" }

$existing = @((Invoke-RestMethod "$Base/collection-points").data | Where-Object { $_.name -like "DEMO*" })
if ($existing.Count -gt 0 -and -not $Force) {
    Write-Host "DEMO data already exists ($($existing.Count) points). Use -Force to add another set." -ForegroundColor Yellow
    return
}

function Post($path, $body) {
    try {
        Invoke-RestMethod -Method Post -Uri "$Base$path" -Headers $h -ContentType "application/json" -Body ($body | ConvertTo-Json -Depth 6) | Out-Null
        Write-Host "  created $($body.name)$($body.shelterName)"
    } catch {
        Write-Host "  FAILED $($body.name)$($body.shelterName): $($_.ErrorDetails.Message)" -ForegroundColor Red
    }
}

$fakeAddr = "Demo address, not a real location"
$fakePhone = "+91 00000 00000"

Write-Host "Collection points"
Post "/collection-points" @{ name = "DEMO Haridwar Relief Depot"; area = "Haridwar, Uttarakhand"; address = "1 $fakeAddr"; contactName = "Demo Coordinator"; contactPhone = $fakePhone
    inventory = @(@{ itemType = "blanket"; quantity = 120 }, @{ itemType = "jacket"; quantity = 40 }, @{ itemType = "socks"; quantity = 80 }) }
Post "/collection-points" @{ name = "DEMO Rishikesh Community Hall"; area = "Rishikesh, Uttarakhand"; address = "2 $fakeAddr"; contactName = "Demo Coordinator"; contactPhone = $fakePhone
    inventory = @(@{ itemType = "blanket"; quantity = 60 }, @{ itemType = "sweater"; quantity = 35 }, @{ itemType = "woolen-cap"; quantity = 50 }) }
Post "/collection-points" @{ name = "DEMO Dehradun Youth Club"; area = "Dehradun, Uttarakhand"; address = "3 $fakeAddr"; contactName = "Demo Coordinator"; contactPhone = $fakePhone
    inventory = @(@{ itemType = "blanket"; quantity = 30 }, @{ itemType = "shawl"; quantity = 25 }, @{ itemType = "gloves"; quantity = 40 }) }

Write-Host "Shelter requests"
Post "/shelter-requests" @{ shelterName = "DEMO Night Shelter Haridwar"; area = "Haridwar, Uttarakhand"; address = "4 $fakeAddr"; contactName = "Demo Warden"; contactPhone = $fakePhone; notes = "Demo note: gate opens after 6 pm."; itemType = "blanket"; quantityNeeded = 80; urgency = "high" }
Post "/shelter-requests" @{ shelterName = "DEMO Mountain Care Home"; area = "Rishikesh, Uttarakhand"; address = "5 $fakeAddr"; contactName = "Demo Warden"; contactPhone = $fakePhone; itemType = "blanket"; quantityNeeded = 45; urgency = "high" }
Post "/shelter-requests" @{ shelterName = "DEMO Street Children Shelter"; area = "Dehradun, Uttarakhand"; address = "6 $fakeAddr"; contactName = "Demo Warden"; contactPhone = $fakePhone; itemType = "jacket"; quantityNeeded = 30; urgency = "medium" }
Post "/shelter-requests" @{ shelterName = "DEMO Elderly Care Centre"; area = "Roorkee, Uttarakhand"; address = "7 $fakeAddr"; contactName = "Demo Warden"; contactPhone = $fakePhone; itemType = "sweater"; quantityNeeded = 25; urgency = "low" }
Post "/shelter-requests" @{ shelterName = "DEMO Riverside Shelter"; area = "Haridwar, Uttarakhand"; address = "8 $fakeAddr"; contactName = "Demo Warden"; contactPhone = $fakePhone; itemType = "socks"; quantityNeeded = 60; urgency = "medium" }

Write-Host "`nDone. Refresh the website."