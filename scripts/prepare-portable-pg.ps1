<#
.SYNOPSIS
  Downloads and extracts official Windows PostgreSQL portable binaries into resources/postgres
  for self-contained CyclePro ERP (.exe) packaging via electron-builder.

.USAGE
  powershell -ExecutionPolicy Bypass -File scripts/prepare-portable-pg.ps1
#>

param(
  [string]$PgVersion = "16.6-1",
  [string]$TargetDir = "$PSScriptRoot\..\resources\postgres"
)

$ErrorActionPreference = "Stop"

$ZipUrl = "https://get.enterprisedb.com/postgresql/postgresql-$PgVersion-windows-x64-binaries.zip"
$TempZip = Join-Path $env:TEMP "cyclepro-pgsql-$PgVersion.zip"
$TempExtract = Join-Path $env:TEMP "cyclepro-pgsql-extract"

Write-Host "[CyclePro] Downloading PostgreSQL $PgVersion portable binaries..." -ForegroundColor Cyan
Invoke-WebRequest -Uri $ZipUrl -OutFile $TempZip -UseBasicParsing

if (Test-Path $TempExtract) {
  Remove-Item $TempExtract -Recurse -Force
}

Write-Host "[CyclePro] Extracting archive..." -ForegroundColor Cyan
Expand-Archive -Path $TempZip -DestinationPath $TempExtract -Force

$PgsqlSrc = Join-Path $TempExtract "pgsql"
if (-not (Test-Path (Join-Path $PgsqlSrc "bin\pg_ctl.exe"))) {
  throw "Expected pgsql/bin/pg_ctl.exe was not found in extracted archive."
}

New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
foreach ($sub in @("bin", "lib", "share")) {
  $srcSub = Join-Path $PgsqlSrc $sub
  $dstSub = Join-Path $TargetDir $sub
  if (Test-Path $dstSub) {
    Remove-Item $dstSub -Recurse -Force
  }
  if (Test-Path $srcSub) {
    Copy-Item $srcSub -Destination $dstSub -Recurse -Force
  }
}

# Remove heavy optional GUI/debug files if present (keep lean CLI + server runtime)
foreach ($trimDir in @("pgAdmin 4", "doc", "include", "symbols")) {
  $p = Join-Path $TargetDir $trimDir
  if (Test-Path $p) {
    Remove-Item $p -Recurse -Force
  }
}

Remove-Item $TempZip -Force -ErrorAction SilentlyContinue
Remove-Item $TempExtract -Recurse -Force -ErrorAction SilentlyContinue

Write-Host "[CyclePro] Portable PostgreSQL prepared at $TargetDir" -ForegroundColor Green
