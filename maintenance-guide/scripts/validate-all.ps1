[CmdletBinding()]
param(
    [switch]$RegenerateCatalog
)

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..\..")).Path
Set-Location -LiteralPath $ProjectRoot

function Invoke-NativeStep {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][scriptblock]$Command
    )

    Write-Host ""
    Write-Host "== $Name =="
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "$Name failed with exit code $LASTEXITCODE."
    }
}

if ($RegenerateCatalog) {
    Invoke-NativeStep "Generate catalog" { python scripts/generate_catalog.py }
}

Invoke-NativeStep "Check catalog" { python scripts/check_catalog.py }
Invoke-NativeStep "Python SDK tests" { python -m pytest python/tests -q }
Invoke-NativeStep "Website lint" { npm run lint }
Invoke-NativeStep "Website build and rendered tests" { npm test }

Write-Host ""
Write-Host "All ERA5-EX validation steps passed."
