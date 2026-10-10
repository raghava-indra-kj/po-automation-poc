$ErrorActionPreference = "Stop"
Set-Location (Resolve-Path (Join-Path $PSScriptRoot ".."))

function Invoke-Checked {
    param([Parameter(Mandatory = $true)][string[]]$Arguments)
    Write-Host ("Running: uv run " + ($Arguments -join " "))
    & uv run @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw ("Command failed (exit code " + $LASTEXITCODE + "): uv run " + ($Arguments -join " "))
    }
}

# Ruff safely performs formatting and import-order corrections, then checks both.
Invoke-Checked -Arguments @("ruff", "check", "--fix", ".")
Invoke-Checked -Arguments @("ruff", "format", ".")
Invoke-Checked -Arguments @("ruff", "check", ".")
Invoke-Checked -Arguments @("ruff", "format", "--check", ".")
Invoke-Checked -Arguments @("ty", "check")
Invoke-Checked -Arguments @("pytest", "-q")
Write-Host "Code-quality and test verification completed successfully."
