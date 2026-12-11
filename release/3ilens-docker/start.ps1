# 3iLens (bundled images): load the images once, create the settings files, start both containers.
$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot
function Say([string]$tag, [string]$text) { Write-Host (" [{0,-5}] {1}" -f $tag, $text) }
function Test-Engine { & docker info --format "{{.ServerVersion}}" *> $null; return ($LASTEXITCODE -eq 0) }

$desktop = Join-Path $env:ProgramFiles "Docker\Docker\Docker Desktop.exe"
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  if (-not (Test-Path $desktop)) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
      Say "error" "Docker Desktop is missing. Install it from https://www.docker.com/products/docker-desktop/ and run start.bat again."
      exit 1
    }
    Say "....." "Docker is not installed. Installing Docker Desktop (winget; Windows may ask for permission)..."
    & winget install -e --id Docker.DockerDesktop --accept-package-agreements --accept-source-agreements
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $desktop)) {
      Say "error" "Docker Desktop did not install. Install it from https://www.docker.com/products/docker-desktop/ and run start.bat again."
      exit 1
    }
    Say "ok" "Docker Desktop is installed."
  }
  $env:Path = (Join-Path $env:ProgramFiles "Docker\Docker\resources\bin") + ";" + $env:Path
}
if (-not (Test-Engine)) {
  if (Test-Path $desktop) { Say "....." "Starting Docker Desktop (accept its terms if it asks)..."; Start-Process -FilePath $desktop | Out-Null }
  $deadline = (Get-Date).AddSeconds(240)
  while (-not (Test-Engine)) {
    if ((Get-Date) -gt $deadline) {
      Say "error" "Docker did not start. Open Docker Desktop, accept its terms, let it update WSL and restart Windows if it asks. When it shows 'Engine running', run start.bat again."
      exit 3
    }
    Start-Sleep -Milliseconds 1500
  }
}
Say "ok" "Docker engine is running."

# Load the images when they are missing or this package's tarball differs from the one last loaded
# (a newer package over an older install); compose then recreates the containers on the new images.
$tarball = Get-Item (Join-Path $PSScriptRoot "3ilens-images.tar.gz")
$tarStamp = "$($tarball.Length)|$($tarball.LastWriteTimeUtc.Ticks)"
$loadedFile = Join-Path $PSScriptRoot ".images-loaded"
$loaded = if (Test-Path $loadedFile) { (Get-Content $loadedFile -Raw).Trim() } else { "" }
& docker image inspect 3ilens-backend:latest 3ilens-frontend:latest *> $null
if ($LASTEXITCODE -ne 0 -or $loaded -ne $tarStamp) {
  Say "....." "Loading the 3iLens images (first run or a new package, about a minute)..."
  & docker load -i $tarball.FullName
  if ($LASTEXITCODE -ne 0) { Say "error" "Could not load 3ilens-images.tar.gz."; exit 1 }
  Set-Content -Path $loadedFile -Value $tarStamp -Encoding ascii
}

if (-not (Test-Path ".env")) {
  Set-Content -Path ".env" -Encoding UTF8 -Value @(
    "# 3iLens settings. ANTHROPIC_API_KEY grades uploaded answer sheets; OPENAI_API_KEY transcribes voice answers.",
    "ANTHROPIC_API_KEY=",
    "OPENAI_API_KEY="
  )
  Say "warn" "Created .env. Add your ANTHROPIC_API_KEY there to grade uploaded sheets (the app runs without it)."
}
# First run: offer to save the Anthropic key (question papers and new uploads need it; the demo does not).
$settings = @(Get-Content ".env")
if (($settings -contains "ANTHROPIC_API_KEY=") -and -not ($settings -match '^# key prompt skipped')) {
  Write-Host ""
  Write-Host "  Optional: paste your Anthropic API key to read question papers and grade new answer sheets."
  $key = (Read-Host "  Key (or press Enter to skip; the demo works without it)").Trim()
  if ($key) {
    $settings = $settings | ForEach-Object { if ($_ -eq "ANTHROPIC_API_KEY=") { "ANTHROPIC_API_KEY=$key" } else { $_ } }
    Say "ok" "Saved the key in .env."
  } else {
    $settings += "# key prompt skipped: paste the key after ANTHROPIC_API_KEY= above whenever you have one"
  }
  Set-Content -Path ".env" -Value $settings -Encoding ASCII
}
if (-not (Test-Path ".env.docker")) {
  function New-Secret { $b = New-Object byte[] 32; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ([Convert]::ToBase64String($b) -replace '[+/=]', '') }
  Set-Content -Path ".env.docker" -Encoding UTF8 -Value @("INTERNAL_API_TOKEN=$(New-Secret)", "SESSION_SECRET=$(New-Secret)")
}

Say "....." "Starting the backend and frontend..."
& docker compose up -d
if ($LASTEXITCODE -ne 0) { Say "error" "Could not start. If port 3000 or 8000 is in use, close that program and try again."; exit 1 }
function Test-Url([string]$url) { try { (Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 } catch { $false } }
$deadline = (Get-Date).AddSeconds(180)
while (-not ((Test-Url "http://localhost:8000/api/health") -and (Test-Url "http://localhost:3000/login"))) {
  if ((Get-Date) -gt $deadline) { Say "error" "The app did not answer in 3 minutes. Logs: docker compose logs"; exit 1 }
  Start-Sleep -Milliseconds 800
}
Start-Process "http://localhost:3000/" | Out-Null
Write-Host ""
Write-Host "  3iLens is running:  http://localhost:3000   (stop it with stop.bat)"
exit 0
