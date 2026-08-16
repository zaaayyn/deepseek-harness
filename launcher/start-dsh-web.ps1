#Requires -Version 5.1
<#
start-dsh-web.ps1 — one-click DeepSeek Harness web UI launcher.

Checks dependencies (pnpm install when stale), rebuilds workspace artifacts
(pnpm run build when sources are newer than the last build), starts
`pnpm dsh web`, and opens the browser once the server is ready.

Keep this script at <repo>/launcher/ so the repo root resolves automatically
(override with -RepoRoot if you move it).

Flags:
  -SkipInstall  skip the dependency-install check
  -SkipBuild    skip the rebuild check
  -ForceBuild   rebuild even when artifacts look fresh
  -NoBrowser    do not open the browser
  -Port <n>     web server port (default 3080)
#>
[CmdletBinding()]
param(
  [switch]$SkipInstall,
  [switch]$SkipBuild,
  [switch]$ForceBuild,
  [switch]$NoBrowser,
  [int]$Port = 3080,
  [string]$RepoRoot = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
try { $Host.UI.RawUI.WindowTitle = "DeepSeek Harness Web (port $Port)" } catch { }

function Write-Step([string]$message) {
  Write-Host ''
  Write-Host "==== $message ====" -ForegroundColor Cyan
}

function Test-ServerReady([int]$port) {
  try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:$port" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    return $response.StatusCode -eq 200
  } catch {
    return $false
  }
}

function Invoke-Pause() {
  # Keep the window open for interactive runs so errors stay visible; in
  # non-interactive sessions (scheduled tasks, CI) fall back to a short sleep.
  try {
    Read-Host 'Press Enter to close'
  } catch {
    Start-Sleep -Seconds 5
  }
}

function Get-NewestSourceTime([string]$repo) {
  $roots = New-Object System.Collections.Generic.List[string]
  foreach ($group in Get-ChildItem (Join-Path $repo 'packages') -Directory) {
    foreach ($pkg in Get-ChildItem $group.FullName -Directory) {
      $src = Join-Path $pkg.FullName 'src'
      if (Test-Path $src) { $roots.Add($src) }
    }
  }
  foreach ($app in Get-ChildItem (Join-Path $repo 'apps') -Directory) {
    $src = Join-Path $app.FullName 'src'
    if (Test-Path $src) { $roots.Add($src) }
  }
  foreach ($vendor in Get-ChildItem (Join-Path $repo 'vendor') -Directory) {
    $src = Join-Path $vendor.FullName 'src'
    if (Test-Path $src) { $roots.Add($src) }
  }
  $newest = [datetime]::MinValue
  foreach ($root in $roots) {
    foreach ($file in Get-ChildItem $root -Recurse -File -Include *.ts,*.tsx,*.mts,*.cts,*.js,*.mjs,*.cjs,*.css,*.vue,*.json -ErrorAction SilentlyContinue) {
      if ($file.LastWriteTime -gt $newest) { $newest = $file.LastWriteTime }
    }
  }
  return $newest
}

function Get-NewestArtifactTime([string]$repo) {
  $newest = [datetime]::MinValue
  $dirs = New-Object System.Collections.Generic.List[string]
  foreach ($group in Get-ChildItem (Join-Path $repo 'packages') -Directory) {
    foreach ($pkg in Get-ChildItem $group.FullName -Directory) {
      $lib = Join-Path $pkg.FullName 'lib'
      if (Test-Path $lib) { $dirs.Add($lib) }
    }
  }
  foreach ($app in Get-ChildItem (Join-Path $repo 'apps') -Directory) {
    foreach ($name in @('lib', 'dist')) {
      $dir = Join-Path $app.FullName $name
      if (Test-Path $dir) { $dirs.Add($dir) }
    }
  }
  foreach ($vendor in Get-ChildItem (Join-Path $repo 'vendor') -Directory) {
    $lib = Join-Path $vendor.FullName 'lib'
    if (Test-Path $lib) { $dirs.Add($lib) }
  }
  foreach ($dir in $dirs) {
    $item = Get-Item $dir
    if ($item.LastWriteTime -gt $newest) { $newest = $item.LastWriteTime }
  }
  return $newest
}

try {
  if (-not (Test-Path (Join-Path $RepoRoot 'package.json'))) {
    Write-Host "Cannot find the repository at: $RepoRoot" -ForegroundColor Red
    Write-Host 'Keep start-dsh-web.ps1 inside <repo>/launcher/, or pass -RepoRoot <path>.'
    Invoke-Pause
    exit 1
  }
  Set-Location $RepoRoot

  # ---- 1. dependencies -----------------------------------------------------
  $needInstall = $false
  $modulesRoot = Join-Path $RepoRoot 'node_modules\.pnpm'
  if (-not (Test-Path $modulesRoot)) {
    $needInstall = $true
  } else {
    $lockFile = Get-Item (Join-Path $RepoRoot 'pnpm-lock.yaml') -ErrorAction SilentlyContinue
    $modules = Get-Item $modulesRoot
    if ($lockFile -and $lockFile.LastWriteTime -gt $modules.LastWriteTime) { $needInstall = $true }
  }
  if ($needInstall -and -not $SkipInstall) {
    Write-Step 'Step 1/3: pnpm install'
    & pnpm install
    if ($LASTEXITCODE -ne 0) { throw "pnpm install failed (exit code $LASTEXITCODE)" }
  }

  # ---- 2. build ------------------------------------------------------------
  $stampPath = Join-Path $env:LOCALAPPDATA 'dsh-launcher\build.stamp'
  $buildNeeded = $ForceBuild
  if (-not $buildNeeded) {
    foreach ($group in Get-ChildItem (Join-Path $RepoRoot 'packages') -Directory) {
      foreach ($pkg in Get-ChildItem $group.FullName -Directory) {
        if (-not (Test-Path (Join-Path $pkg.FullName 'lib'))) { $buildNeeded = $true; break }
      }
      if ($buildNeeded) { break }
    }
  }
  if (-not $buildNeeded -and -not (Test-Path (Join-Path $RepoRoot 'apps\web\dist\index.html'))) { $buildNeeded = $true }
  if (-not $buildNeeded) {
    $newestSource = Get-NewestSourceTime $RepoRoot
    if (Test-Path $stampPath) {
      $stampTime = [datetime]::Parse((Get-Content $stampPath -Raw).Trim())
      if ($newestSource -gt $stampTime) { $buildNeeded = $true }
    } elseif ($newestSource -gt (Get-NewestArtifactTime $RepoRoot)) {
      $buildNeeded = $true
    }
  }
  if ($buildNeeded -and -not $SkipBuild) {
    Write-Step 'Step 2/3: pnpm run build (first run may take a few minutes)'
    & pnpm run build
    if ($LASTEXITCODE -ne 0) { throw "pnpm run build failed (exit code $LASTEXITCODE)" }
    $stampDir = Split-Path $stampPath -Parent
    if (-not (Test-Path $stampDir)) { New-Item -ItemType Directory -Path $stampDir -Force | Out-Null }
    Set-Content -Path $stampPath -Value (Get-Date).ToString('o')
  } elseif (-not $SkipBuild) {
    Write-Host 'Build artifacts are up to date - skipping pnpm run build.' -ForegroundColor DarkGray
  }

  # ---- 3. server -----------------------------------------------------------
  Write-Step "Step 3/3: starting dsh web on port $Port"
  if (Test-ServerReady $Port) {
    Write-Host "The web UI is already running at http://127.0.0.1:$Port" -ForegroundColor Green
    if (-not $NoBrowser) { Start-Process "http://127.0.0.1:$Port" }
    Start-Sleep -Seconds 3
    exit 0
  }

  if (-not $NoBrowser) {
    # Detached poller: opens the browser when the server answers, then exits on its own.
    $pollerCode = "try { `$d = (Get-Date).AddSeconds(180); while ((Get-Date) -lt `$d) { try { `$r = Invoke-WebRequest -Uri 'http://127.0.0.1:$Port' -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop; if (`$r.StatusCode -eq 200) { Start-Process 'http://127.0.0.1:$Port'; exit 0 } } catch {}; Start-Sleep -Seconds 2 }; exit 1 } catch { exit 1 }"
    $shellExe = Get-Command pwsh -ErrorAction SilentlyContinue
    if (-not $shellExe) { $shellExe = Get-Command powershell -ErrorAction SilentlyContinue }
    if ($shellExe) {
      Start-Process -FilePath $shellExe.Source -ArgumentList @('-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', $pollerCode) -WindowStyle Hidden | Out-Null
    }
  }

  Write-Host 'Server starting... keep this window open (Ctrl+C stops the server).'
  $serverArgs = @('dsh', 'web')
  if ($Port -ne 3080) { $serverArgs += @('--port', "$Port") }
  & pnpm @serverArgs
  $exitCode = $LASTEXITCODE

  if ($exitCode -ne 0 -and $exitCode -ne 130) {
    Write-Host "dsh web exited with code $exitCode — check the logs above." -ForegroundColor Yellow
    Invoke-Pause
  }
  exit $exitCode
} catch {
  Write-Host ''
  Write-Host "Launcher failed: $($_.Exception.Message)" -ForegroundColor Red
  Invoke-Pause
  exit 1
}
