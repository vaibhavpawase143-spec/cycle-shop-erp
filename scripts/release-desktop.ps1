<#
.SYNOPSIS
  One-Click Release Script for CyclePro ERP Windows Desktop Installer.
  1. Verifies syntax, UI build, and QA suite.
  2. Builds CyclePro-ERP-Setup-<version>.exe, *.blockmap, and latest.yml.
  3. Uploads installer & blockmap via scp, then atomically uploads latest.yml.
  4. Prints verified HTTPS latest.yml URL and Marathi/English WhatsApp announcement.

.ENV VARS REQUIRED FOR VPS UPLOAD:
  VPS_HOST           (e.g. updates.yourdomain.com or IP)
  VPS_SSH_USER       (e.g. deploy)
  VPS_SSH_KEY        (optional path to SSH private key)
  VPS_BASE_DIR       (default: /srv/cyclepro)
  UPDATE_DOMAIN      (default: $VPS_HOST)
#>

param(
  [switch]$SkipUpload
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path | Split-Path -Parent
Set-Location $RootDir

$Pkg = Get-Content (Join-Path $RootDir "package.json") -Raw | ConvertFrom-Json
$Version = $Pkg.version

Write-Host "[1/4] Running syntax check, UI build, and QA test suite..." -ForegroundColor Cyan
node -c electron/main.js
if ($LASTEXITCODE -ne 0) { throw "electron/main.js syntax check failed" }

node -c electron/backupManager.js
if ($LASTEXITCODE -ne 0) { throw "electron/backupManager.js syntax check failed" }

npm --prefix apps/desktop-ui run build
if ($LASTEXITCODE -ne 0) { throw "desktop-ui production build failed" }

node apps/local-api/tests/qa_all_18_modules_and_e2e.test.js
if ($LASTEXITCODE -ne 0) { throw "QA test suite failed" }

Write-Host "[2/4] Building CyclePro-ERP-Setup-$Version.exe via electron-builder..." -ForegroundColor Cyan
npm run build:win
if ($LASTEXITCODE -ne 0) { throw "electron-builder failed" }

$SetupExe = Join-Path $RootDir "dist-electron\CyclePro-ERP-Setup-$Version.exe"
$Blockmap = "$SetupExe.blockmap"
$LatestYml = Join-Path $RootDir "dist-electron\latest.yml"

foreach ($f in @($SetupExe, $Blockmap, $LatestYml)) {
  if (-not (Test-Path $f)) { throw "Expected build artifact missing: $f" }
}

$UpdateDomain = if ($env:UPDATE_DOMAIN) { $env:UPDATE_DOMAIN } elseif ($env:VPS_HOST) { $env:VPS_HOST } else { "<UPDATE_DOMAIN>" }
$RemoteUrl = "https://$UpdateDomain/desktop/latest.yml"

if (-not $SkipUpload) {
  $VpsHost = $env:VPS_HOST
  $VpsUser = $env:VPS_SSH_USER
  $VpsBase = if ($env:VPS_BASE_DIR) { $env:VPS_BASE_DIR } else { "/srv/cyclepro" }
  $RemoteDesktopDir = "$VpsBase/releases/desktop"

  if (-not $VpsHost -or -not $VpsUser) {
    Write-Host "[3/4] Skipping upload: set VPS_HOST and VPS_SSH_USER env vars to enable SCP upload." -ForegroundColor Yellow
  } else {
    Write-Host "[3/4] Uploading installer & blockmap to ${VpsUser}@${VpsHost}:$RemoteDesktopDir..." -ForegroundColor Cyan
    $SshArgs = @()
    if ($env:VPS_SSH_KEY) { $SshArgs += @("-i", $env:VPS_SSH_KEY) }

    & ssh @SshArgs "${VpsUser}@${VpsHost}" "mkdir -p '$RemoteDesktopDir'"
    if ($LASTEXITCODE -ne 0) { throw "Failed to ensure remote release directory" }

    & scp @SshArgs $SetupExe $Blockmap "${VpsUser}@${VpsHost}:$RemoteDesktopDir/"
    if ($LASTEXITCODE -ne 0) { throw "Failed to upload setup exe / blockmap" }

    # Atomic manifest swap so shopkeepers never fetch a partial latest.yml
    & scp @SshArgs $LatestYml "${VpsUser}@${VpsHost}:$RemoteDesktopDir/latest.yml.tmp"
    if ($LASTEXITCODE -ne 0) { throw "Failed to upload latest.yml.tmp" }

    & ssh @SshArgs "${VpsUser}@${VpsHost}" "mv -f '$RemoteDesktopDir/latest.yml.tmp' '$RemoteDesktopDir/latest.yml'"
    if ($LASTEXITCODE -ne 0) { throw "Failed to atomically move latest.yml" }
  }
}

Write-Host "[4/4] Release Ready!" -ForegroundColor Green
Write-Host "Latest Manifest URL: $RemoteUrl" -ForegroundColor White
Write-Host ""
Write-Host "=== WhatsApp Group Announcement (EN / MR) ===" -ForegroundColor Yellow
Write-Host @"
CyclePro ERP v$Version Update Available!
Open CyclePro ERP on your shop PC -> click 'Update Now' on the top banner (or Settings -> Offline Sync & Cloud Backup -> Check for Updates).
नवीन व्हर्जन CyclePro ERP v$Version उपलब्ध आहे! सॉफ्टवेअर उघडून वरच्या 'Update Now' बटणावर क्लिक करा. तुमचा सर्व डेटा व बिले सुरक्षित राहतील.
"@ -ForegroundColor White
