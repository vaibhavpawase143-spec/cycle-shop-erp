<#
.SYNOPSIS
  CyclePro ERP — 1-Click Installer & Updater (Windows)
  Installs or updates Node.js, PostgreSQL, Git, all npm packages,
  database schema migrations, user manual PDF, and UI production build.
#>

$ErrorActionPreference = 'Continue'
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

function Write-Step($msg) {
  Write-Host "`n============================================================" -ForegroundColor Cyan
  Write-Host "  $msg" -ForegroundColor Cyan
  Write-Host "============================================================" -ForegroundColor Cyan
}

function Refresh-SessionPath {
  $machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = "$machinePath;$userPath"
}

function Has-Winget {
  return [bool](Get-Command winget -ErrorAction SilentlyContinue)
}

Write-Host "`nCyclePro ERP — All-in-One Setup & Updater" -ForegroundColor Green
Write-Host "Workspace: $RootDir`n" -ForegroundColor Gray

# 1. Node.js LTS
Write-Step "1/6 Checking Node.js (Install / Update)"
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  if (Has-Winget) {
    Write-Host "Node.js not found. Installing OpenJS.NodeJS.LTS..." -ForegroundColor Yellow
    winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
    Refresh-SessionPath
  } else {
    Write-Host "ERROR: Node.js is not installed and winget is unavailable. Install Node.js 20 LTS from https://nodejs.org/" -ForegroundColor Red
    exit 1
  }
} else {
  Write-Host "Node.js found: $(node -v) | npm: $(npm -v)" -ForegroundColor Green
  if (Has-Winget) {
    Write-Host "Checking for Node.js LTS updates..." -ForegroundColor Gray
    winget upgrade --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements 2>$null | Out-Null
    Refresh-SessionPath
  }
}

# 2. PostgreSQL
Write-Step "2/6 Checking PostgreSQL (Install / Update / Service)"
$pgService = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $pgService) {
  if (Has-Winget) {
    Write-Host "PostgreSQL service not found. Installing PostgreSQL 16..." -ForegroundColor Yellow
    winget install --id PostgreSQL.PostgreSQL.16 -e --accept-source-agreements --accept-package-agreements
    Refresh-SessionPath
    $pgService = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue | Select-Object -First 1
  } else {
    Write-Host "WARNING: PostgreSQL service not found and winget is unavailable." -ForegroundColor Yellow
  }
}

if ($pgService) {
  Write-Host "PostgreSQL service: $($pgService.Name) ($($pgService.Status))" -ForegroundColor Green
  if ($pgService.Status -ne 'Running') {
    Write-Host "Starting $($pgService.Name)..." -ForegroundColor Yellow
    Start-Service -Name $pgService.Name -ErrorAction SilentlyContinue
  }
}

# 3. Git Pull (if clean repo)
Write-Step "3/6 Checking Git & Repository Updates"
if (Get-Command git -ErrorAction SilentlyContinue) {
  if (Test-Path (Join-Path $RootDir ".git")) {
    $branch = (git rev-parse --abbrev-ref HEAD 2>$null).Trim()
    $dirty = git status --porcelain 2>$null
    if (-not $dirty -and $branch) {
      Write-Host "Pulling latest updates on branch '$branch'..." -ForegroundColor Yellow
      git pull origin $branch
    } else {
      Write-Host "Repository has local changes on '$branch' — skipping git pull to keep your changes safe." -ForegroundColor Gray
    }
  }
} else {
  Write-Host "Git not installed — skipping git pull." -ForegroundColor Gray
}

# 4. Install / Update All NPM Packages
Write-Step "4/6 Installing & Updating NPM Packages (Root, Local API, Desktop UI)"
Write-Host "[Root] npm install..." -ForegroundColor Yellow
npm install
if ($LASTEXITCODE -ne 0) { Write-Host "Root npm install failed!" -ForegroundColor Red; exit $LASTEXITCODE }

Write-Host "[apps/local-api] npm install..." -ForegroundColor Yellow
npm --prefix apps/local-api install
if ($LASTEXITCODE -ne 0) { Write-Host "local-api npm install failed!" -ForegroundColor Red; exit $LASTEXITCODE }

Write-Host "[apps/desktop-ui] npm install..." -ForegroundColor Yellow
npm --prefix apps/desktop-ui install
if ($LASTEXITCODE -ne 0) { Write-Host "desktop-ui npm install failed!" -ForegroundColor Red; exit $LASTEXITCODE }

# 5. Environment (.env) & Database Migrations
Write-Step "5/6 Configuring .env & Running Database Migrations"
$apiEnvPath = Join-Path $RootDir "apps\local-api\.env"
$apiExamplePath = Join-Path $RootDir "apps\local-api\.env.example"
if (-not (Test-Path $apiEnvPath) -and (Test-Path $apiExamplePath)) {
  Copy-Item $apiExamplePath $apiEnvPath
  Write-Host "Created apps/local-api/.env from .env.example (please verify DB_PASSWORD / SMTP / Google OAuth)." -ForegroundColor Yellow
} else {
  Write-Host "Existing apps/local-api/.env preserved." -ForegroundColor Green
}

Write-Host "Running automatic PostgreSQL schema migrations..." -ForegroundColor Yellow
Push-Location (Join-Path $RootDir "apps\local-api")
node -e "require('./src/config/env').loadAppEnv(); const { runAutoMigrations } = require('./src/db/autoMigrate'); const pool = require('./src/db/pool'); runAutoMigrations().then((r) => { console.log('Migrations OK:', JSON.stringify(r)); return pool.end(); }).catch((e) => { console.error('Migration warning:', e.message); process.exit(0); });"
Pop-Location

# 6. Build User Manual & Frontend UI
Write-Step "6/6 Building User Manual PDF & Desktop UI"
npm run build:manual
if ($LASTEXITCODE -ne 0) { Write-Host "build:manual failed!" -ForegroundColor Red; exit $LASTEXITCODE }

npm run build:ui
if ($LASTEXITCODE -ne 0) { Write-Host "build:ui failed!" -ForegroundColor Red; exit $LASTEXITCODE }

Write-Host "`n============================================================" -ForegroundColor Green
Write-Host "  CyclePro ERP Setup & Update Complete!" -ForegroundColor Green
Write-Host "  Run Dev Servers : npm run dev:api   &   npm run dev:ui" -ForegroundColor White
Write-Host "  Build .exe      : npm run build:win" -ForegroundColor White
Write-Host "============================================================`n" -ForegroundColor Green
