$ErrorActionPreference = "Stop"

# Ensure portable Node.js and MongoDB binaries are on PATH if installed in user space
$portableNode = Join-Path $env:LOCALAPPDATA "Programs\nodejs"
$portableMongo = Join-Path $env:LOCALAPPDATA "Programs\mongodb\bin"
if (Test-Path $portableNode) { $env:Path = "$portableNode;$env:Path" }
if (Test-Path $portableMongo) { $env:Path = "$portableMongo;$env:Path" }

$repoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $repoRoot

Write-Host ""
Write-Host "========================================================================" -ForegroundColor Cyan
Write-Host "  IRONFORGE GYM — LOCAL PRESENTATION DEMO LAUNCHER (OFFLINE-SAFE)" -ForegroundColor Cyan
Write-Host "========================================================================" -ForegroundColor Cyan

# 1. Verify Node.js
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "[ERROR] Node.js was not found on PATH or in $portableNode." -ForegroundColor Red
  exit 1
}

# 2. Ensure Local MongoDB is listening on 127.0.0.1:27017
$mongoListening = Get-NetTCPConnection -LocalPort 27017 -State Listen -ErrorAction SilentlyContinue
$startedMongoProcess = $null

if (-not $mongoListening) {
  $mongodCmd = Get-Command mongod -ErrorAction SilentlyContinue
  if (-not $mongodCmd) {
    Write-Host "[ERROR] MongoDB (mongod.exe) is not running on port 27017 and was not found on PATH." -ForegroundColor Red
    exit 1
  }
  $demoDbPath = Join-Path $repoRoot "server\data\demo_db"
  New-Item -ItemType Directory -Force -Path $demoDbPath | Out-Null
  Write-Host "[1/3] Starting local MongoDB server on 127.0.0.1:27017..." -ForegroundColor Yellow
  $startedMongoProcess = Start-Process -FilePath $mongodCmd.Source -ArgumentList "--dbpath `"$demoDbPath`" --port 27017 --bind_ip 127.0.0.1" -PassThru -WindowStyle Hidden
  Start-Sleep -Seconds 3
} else {
  Write-Host "[1/3] Local MongoDB already running on 127.0.0.1:27017." -ForegroundColor Green
}

# 3. Stop any stale node listener on 5000 or 5173 if requested cleanly
Write-Host "[2/3] Launching isolated Demo Backend (http://localhost:5000)..." -ForegroundColor Yellow
$backendProc = Start-Process -FilePath "node" -ArgumentList "src/scripts/startDemoServer.js" -WorkingDirectory (Join-Path $repoRoot "server") -PassThru -NoNewWindow

# Wait for backend health check
$backendReady = $false
for ($i = 0; $i -lt 30; $i++) {
  try {
    $resp = Invoke-WebRequest -Uri "http://127.0.0.1:5000/api/health" -UseBasicParsing -TimeoutSec 2
    if ($resp.StatusCode -eq 200) {
      $backendReady = $true
      break
    }
  } catch {}
  Start-Sleep -Milliseconds 500
}

if (-not $backendReady) {
  Write-Host "[ERROR] Demo Backend did not become healthy on port 5000." -ForegroundColor Red
  if ($backendProc -and -not $backendProc.HasExited) { Stop-Process -Id $backendProc.Id -Force }
  exit 1
}

Write-Host "[3/3] Launching Frontend Vite Server (http://localhost:5173)..." -ForegroundColor Yellow
$npmCmd = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
if (-not $npmCmd) { $npmCmd = "npm" }
$frontendProc = Start-Process -FilePath $npmCmd -ArgumentList "run dev" -WorkingDirectory (Join-Path $repoRoot "client") -PassThru -NoNewWindow

Start-Sleep -Seconds 3

Write-Host ""
Write-Host "========================================================================" -ForegroundColor Green
Write-Host "  PRESENTATION DEMO IS LIVE!" -ForegroundColor Green
Write-Host "------------------------------------------------------------------------" -ForegroundColor Green
Write-Host "  Open Browser URL : http://localhost:5173" -ForegroundColor White
Write-Host "  Member Login     : member@ironforge.test   |  Password: Member@123" -ForegroundColor White
Write-Host "  Admin Login      : admin@ironforge.test    |  Password: Admin@123" -ForegroundColor White
Write-Host "  Trainer Login    : trainer@ironforge.test  |  Password: Trainer@123" -ForegroundColor White
Write-Host "  Payment Mode     : DEMONSTRATION MODE (Mocked Gateway · 0 External Calls)" -ForegroundColor Yellow
Write-Host "------------------------------------------------------------------------" -ForegroundColor Green
Write-Host "  Press Ctrl+C in this window when finished to stop Demo servers." -ForegroundColor Gray
Write-Host "========================================================================" -ForegroundColor Green

try {
  Wait-Process -Id $backendProc.Id
} finally {
  if ($frontendProc -and -not $frontendProc.HasExited) { Stop-Process -Id $frontendProc.Id -Force -ErrorAction SilentlyContinue }
  if ($backendProc -and -not $backendProc.HasExited) { Stop-Process -Id $backendProc.Id -Force -ErrorAction SilentlyContinue }
  if ($startedMongoProcess -and -not $startedMongoProcess.HasExited) { Stop-Process -Id $startedMongoProcess.Id -Force -ErrorAction SilentlyContinue }
}
