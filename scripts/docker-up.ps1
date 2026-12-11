<#
  3iLens in Docker: everything start.bat needs, in the order that gets the app up fastest.

  1. Docker: install Docker Desktop with winget if it is missing; start it if the engine is not running.
  2. .env: create a minimal one if missing. The two container secrets (INTERNAL_API_TOKEN,
     SESSION_SECRET) go to .env.docker once, as random values.
  4. Build the two images only when their sources changed since the last build (fingerprint of file
     names, sizes and times). Otherwise skip the build. The images build in parallel. First, export the
     question bank seed (artifacts/question_bank/bank.db) from backend/3ilens.db if it is missing.
  5. Start both containers in parallel (docker compose up -d), wait until both answer, open the browser.

  Exit codes: 0 ready, 1 failed, 3 Docker Desktop was just installed (start it once, then run again).
#>
param(
  [string]$Root = (Split-Path -Parent $PSScriptRoot),
  [switch]$NoBrowser,
  [switch]$Rebuild
)

# Continue, not Stop: Windows PowerShell 5.1 turns a native command's stderr (docker progress, "No such
# image") into a terminating error under Stop. Every docker step checks $LASTEXITCODE instead.
$ErrorActionPreference = "Continue"
Set-Location $Root

function Say([string]$tag, [string]$text) { Write-Host (" [{0,-5}] {1}" -f $tag, $text) }
function Test-Engine { & docker info --format "{{.ServerVersion}}" *> $null; return ($LASTEXITCODE -eq 0) }

# 1. Docker -------------------------------------------------------------------------------------------
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Say "....." "Docker is not installed. Installing Docker Desktop (winget; Windows may ask for permission)..."
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Say "error" "winget is not available. Install Docker Desktop from https://www.docker.com/products/docker-desktop/ and run start.bat again."
    exit 1
  }
  & winget install -e --id Docker.DockerDesktop --accept-package-agreements --accept-source-agreements
  if ($LASTEXITCODE -ne 0) { Say "error" "Docker Desktop could not be installed (winget exit $LASTEXITCODE)."; exit 1 }
  Say "ok" "Docker Desktop is installed. Open it once (accept its terms; Windows may ask to restart), then run start.bat again."
  exit 3
}

if (-not (Test-Engine)) {
  $desktop = Join-Path $env:ProgramFiles "Docker\Docker\Docker Desktop.exe"
  if (-not (Test-Path $desktop)) { Say "error" "The Docker engine is not running and Docker Desktop was not found. Start Docker, then run start.bat again."; exit 1 }
  Say "....." "Starting Docker Desktop..."
  Start-Process -FilePath $desktop | Out-Null
  $deadline = (Get-Date).AddSeconds(180)
  while (-not (Test-Engine)) {
    if ((Get-Date) -gt $deadline) { Say "error" "Docker Desktop did not start within 3 minutes. Open it, wait for 'Engine running', then run start.bat again."; exit 1 }
    Start-Sleep -Milliseconds 1500
  }
}
Say "ok" "Docker engine is running."

# 2. .env and the two container secrets ------------------------------------------------------------------
$envFile = Join-Path $Root ".env"
if (-not (Test-Path $envFile)) {
  # Minimal settings file. Every setting and its default is listed in API_CONTRACT.md ("Settings").
  Set-Content -Path $envFile -Encoding UTF8 -Value @(
    "# 3iLens settings. Add your Anthropic key for live grading; see API_CONTRACT.md (Settings) for the rest.",
    "ANTHROPIC_API_KEY=",
    "OPENAI_API_KEY="
  )
  Say "warn" ".env was missing, so a minimal one was created. Add your ANTHROPIC_API_KEY there for live grading."
}
$secretFile = Join-Path $Root ".env.docker"   # container-only secrets (INTERNAL_API_TOKEN, SESSION_SECRET)
$envText = Get-Content $secretFile -Raw -ErrorAction SilentlyContinue
if ($null -eq $envText) { $envText = "" }
function New-Secret { $b = New-Object byte[] 32; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); return ([Convert]::ToBase64String($b) -replace '[+/=]', '') }
$added = @()
foreach ($key in "INTERNAL_API_TOKEN", "SESSION_SECRET") {
  if ($envText -notmatch "(?m)^\s*$key\s*=\s*\S") {
    $line = "$key=$(New-Secret)"
    if ($envText.Length -gt 0 -and -not $envText.EndsWith("`n")) { $line = "`r`n" + $line }
    Add-Content -Path $secretFile -Value $line -Encoding UTF8
    $envText = Get-Content $secretFile -Raw
    $added += $key
  }
}
if ($added.Count) { Say "ok" ("Added to .env.docker: " + ($added -join ", ") + " (random values, not shown).") }

# 4. Build only when sources changed ----------------------------------------------------------------------
function Get-Fingerprint {
  $skip = @("node_modules", ".next", ".venv", "__pycache__", ".pytest_cache", ".test-runs", "tests")
  $roots = @("frontend", "backend", "docker", "scripts")
  $sb = New-Object System.Text.StringBuilder
  foreach ($r in $roots) {
    $stack = New-Object System.Collections.Stack
    $stack.Push((Join-Path $Root $r))
    while ($stack.Count) {
      $dir = $stack.Pop()
      foreach ($item in [System.IO.Directory]::EnumerateFileSystemEntries($dir)) {
        $name = [System.IO.Path]::GetFileName($item)
        if ([System.IO.Directory]::Exists($item)) { if ($skip -notcontains $name) { $stack.Push($item) }; continue }
        if ($name -like "*.db" -or $name -like "*.db-*" -or $name -like "*.tsbuildinfo") { continue }
        $fi = New-Object System.IO.FileInfo $item
        [void]$sb.Append($item).Append('|').Append($fi.Length).Append('|').Append($fi.LastWriteTimeUtc.Ticks).Append("`n")
      }
    }
  }
  foreach ($f in "docker-compose.yml", "artifacts\question_bank\bank.db") { $fi = New-Object System.IO.FileInfo (Join-Path $Root $f); [void]$sb.Append($f).Append('|').Append($fi.LastWriteTimeUtc.Ticks) }
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($sb.ToString())
  return ([BitConverter]::ToString([System.Security.Cryptography.SHA256]::Create().ComputeHash($bytes)) -replace '-', '')
}

# The question bank seed baked into the backend image. The folder is a build context, so it must exist
# (empty on a fresh clone); bank.db is exported once from backend/3ilens.db when that exists.
$bankDir = Join-Path $Root "artifacts\question_bank"
New-Item -ItemType Directory -Force $bankDir | Out-Null
$venvPython = Join-Path $Root "backend\.venv\Scripts\python.exe"
if (-not (Test-Path (Join-Path $bankDir "bank.db")) -and (Test-Path (Join-Path $Root "backend\3ilens.db")) -and (Test-Path $venvPython)) {
  & $venvPython (Join-Path $Root "scripts\export_bank_seed.py")
  if ($LASTEXITCODE -ne 0) { Say "warn" "Could not export the question bank; the containers start without it." }
}

$env:HOST_REPO_ROOT = $Root
$env:COMPOSE_BAKE = "true"   # build both images together with BuildKit bake (parallel)
$stampFile = Join-Path $Root ".docker-build.stamp"
$fingerprint = Get-Fingerprint
& docker image inspect 3ilens-backend:latest 3ilens-frontend:latest *> $null
$haveImages = ($LASTEXITCODE -eq 0)
$stamp = if (Test-Path $stampFile) { (Get-Content $stampFile -Raw).Trim() } else { "" }
if ($Rebuild -or -not $haveImages -or $stamp -ne $fingerprint) {
  if ($haveImages) { Say "....." "Code changed since the last build: rebuilding the images (only changed layers)..." }
  else { Say "....." "First run: building the two images. This takes a few minutes once; later starts take seconds." }
  & docker compose build
  if ($LASTEXITCODE -ne 0) { Say "error" "The image build failed (see the output above)."; exit 1 }
  Set-Content -Path $stampFile -Value $fingerprint -Encoding ASCII
  Say "ok" "Images are built."
} else {
  Say "ok" "Images are up to date (no code changes): skipping the build."
}

# 5. Start both containers in parallel and wait ---------------------------------------------------------------
Say "....." "Starting the backend and frontend containers..."
& docker compose up -d --no-build
if ($LASTEXITCODE -ne 0) { Say "error" "The containers could not start. If port 3000 or 8000 is used by another program, close it and try again."; exit 1 }

function Test-Url([string]$url) {
  try { return (Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3 -MaximumRedirection 0 -ErrorAction Stop).StatusCode -eq 200 }
  catch { return $false }
}
$deadline = (Get-Date).AddSeconds(180)
$apiUp = $false; $webUp = $false
while (-not ($apiUp -and $webUp)) {
  if (-not $apiUp) { $apiUp = Test-Url "http://localhost:8000/api/health"; if ($apiUp) { Say "ok" "Backend is up   http://localhost:8000" } }
  if (-not $webUp) { $webUp = Test-Url "http://localhost:3000/login"; if ($webUp) { Say "ok" "Frontend is up  http://localhost:3000" } }
  if ($apiUp -and $webUp) { break }
  if ((Get-Date) -gt $deadline) {
    Say "error" "The app did not answer within 3 minutes. Recent logs:"
    & docker compose logs --tail 30
    exit 1
  }
  Start-Sleep -Milliseconds 700
}

if (-not $NoBrowser) { Start-Process "http://localhost:3000/" | Out-Null }
Write-Host ""
Write-Host "  3iLens is running in Docker:"
Write-Host "    App   http://localhost:3000"
Write-Host "    API   http://localhost:8000   (docs: /docs)"
Write-Host "  Stop it with stop.bat. Logs: docker compose logs -f"
exit 0
