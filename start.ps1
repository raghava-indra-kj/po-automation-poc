#Requires -Version 5.1
# Starts the frontend, API and background worker on one local web port.
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$backendPath = Join-Path $projectRoot 'backend'
$frontendPath = Join-Path $projectRoot 'frontend'
$frontendDist = Join-Path $frontendPath 'dist'
$originalLocation = Get-Location
$environmentNames = @('VITE_API_BASE_URL', 'APP_FRONTEND_DIST', 'APP_GMAIL_REDIRECT_URI')
$originalEnvironment = @{}
foreach ($name in $environmentNames) {
    $originalEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

function Invoke-Step {
    param([string]$Label, [string]$Command, [string[]]$Arguments)
    Write-Host "`n$Label" -ForegroundColor Cyan
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Label failed (exit code $LASTEXITCODE). Application startup stopped."
    }
}

try {
    $uvCommand = Get-Command uv -ErrorAction SilentlyContinue
    $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
    # Prefer the CMD shim on Windows so pnpm does not need a separate script-policy exception.
    $pnpmCommand = Get-Command pnpm.cmd -ErrorAction SilentlyContinue
    if (-not $pnpmCommand) { $pnpmCommand = Get-Command pnpm -ErrorAction SilentlyContinue }
    if (-not $uvCommand -or -not $nodeCommand -or -not $pnpmCommand) {
        throw 'Install uv, Node.js 24.21.x and pnpm 10, then run .\start.ps1 again. See README.md.'
    }
    $nodeVersionText = & $nodeCommand.Source --version
    if ($LASTEXITCODE -ne 0) { throw 'Could not check the Node.js version.' }
    $nodeVersion = [version]($nodeVersionText.Trim().TrimStart('v'))
    if ($nodeVersion -lt [version]'24.21.0' -or $nodeVersion -ge [version]'25.0.0') {
        throw 'This frontend requires Node.js >=24.21.0 and <25. Install a supported version and retry.'
    }

    $portProbe = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 5003)
    try {
        $portProbe.Start()
    } catch {
        throw 'Port 5003 is already in use. Stop the existing server before running .\start.ps1.'
    } finally {
        $portProbe.Stop()
    }

    $appMode = if ($env:APP_ENV) { $env:APP_ENV } else { 'development' }
    $envPath = Join-Path $backendPath 'env'
    $configuredFiles = @('.env', ".env.$appMode", '.env.local', ".env.$appMode.local") |
        Where-Object { Test-Path -LiteralPath (Join-Path $envPath $_) -PathType Leaf }
    if (-not $configuredFiles -and -not $env:APP_DATABASE_URL) {
        Copy-Item -LiteralPath (Join-Path $envPath '.env.example') -Destination (Join-Path $envPath '.env')
        throw 'Created backend\env\.env. Configure its MySQL connection and AI credentials, then rerun .\start.ps1.'
    }

    Set-Location -LiteralPath $backendPath
    Invoke-Step 'Installing Python dependencies' $uvCommand.Source @('sync', '--locked')

    Set-Location -LiteralPath $frontendPath
    Invoke-Step 'Installing frontend dependencies' $pnpmCommand.Source @('install', '--frozen-lockfile')
    $env:VITE_API_BASE_URL = '/api/v1'
    Invoke-Step 'Building the frontend' $pnpmCommand.Source @('run', 'build')
    if (-not (Test-Path -LiteralPath (Join-Path $frontendDist 'index.html') -PathType Leaf)) {
        throw 'The frontend build did not produce dist\index.html. Application startup stopped.'
    }

    Set-Location -LiteralPath $backendPath
    $env:APP_FRONTEND_DIST = $frontendDist
    $env:APP_GMAIL_REDIRECT_URI = 'http://localhost:5003/api/v1/gmail/callback'
    Invoke-Step 'Applying database migrations' $uvCommand.Source @('run', '--locked', 'alembic', '-c', 'alembic.ini', 'upgrade', 'head')

    Write-Host "`nApplication: http://localhost:5003" -ForegroundColor Green
    Write-Host 'API: http://localhost:5003/api/v1 | Docs: http://localhost:5003/docs'
    Write-Host 'Press Ctrl+C to stop. Frontend changes take effect after restarting this command.'
    Invoke-Step 'Starting the application' $uvCommand.Source @('run', '--locked', 'uvicorn', 'po_automation.main:app', '--host', '127.0.0.1', '--port', '5003')
} catch {
    Write-Host "`n$($_.Exception.Message)" -ForegroundColor Red
    exit 1
} finally {
    Set-Location -LiteralPath $originalLocation.Path
    foreach ($name in $environmentNames) {
        [Environment]::SetEnvironmentVariable($name, $originalEnvironment[$name], 'Process')
    }
}
