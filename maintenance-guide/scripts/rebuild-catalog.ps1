[CmdletBinding()]
param(
    [string]$AnnualDir,
    [string]$MonthlyDir,
    [string]$ConfigPath
)

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..\..")).Path
Set-Location -LiteralPath $ProjectRoot

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    throw "python was not found. Python 3.10 or newer is required."
}

$GeneratorArgs = @("scripts/generate_catalog.py")
if ($AnnualDir) { $GeneratorArgs += @("--annual-dir", $AnnualDir) }
if ($MonthlyDir) { $GeneratorArgs += @("--monthly-dir", $MonthlyDir) }
if ($ConfigPath) { $GeneratorArgs += @("--config", $ConfigPath) }

Write-Host "Generating ERA5-EX catalog..."
& python @GeneratorArgs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Checking ERA5-EX catalog..."
& python scripts/check_catalog.py
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Catalog generation and validation completed."
