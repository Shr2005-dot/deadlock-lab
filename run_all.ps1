<#
.SYNOPSIS
  Start both DeadlockLab servers (backend :8000 + frontend :5173).
.DESCRIPTION
  Prerequisites: Python deps installed (backend\requirements.txt) and
  frontend node_modules installed (`npm --prefix frontend install`).
  Uses $env:PYTHON if set, otherwise `python`. Ctrl+C stops both.
#>
$ErrorActionPreference = "Stop"

$Root = $PSScriptRoot
$PythonBin = if ($env:PYTHON) { $env:PYTHON } else { "python" }

if (-not (Get-Command $PythonBin -ErrorAction SilentlyContinue)) {
    throw "Python not found ('$PythonBin'). Install Python 3.11+ or set `$env:PYTHON."
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw "npm not found. Install Node 18+."
}

$backend = $null
$frontend = $null
try {
    Write-Host "Starting backend  -> http://localhost:8000  (uvicorn, reload)"
    $backend = Start-Process -FilePath $PythonBin `
        -ArgumentList "-m", "uvicorn", "app.main:app", "--reload", "--port", "8000" `
        -WorkingDirectory (Join-Path $Root "backend") -NoNewWindow -PassThru

    Write-Host "Starting frontend -> http://localhost:5173  (vite dev)"
    $frontend = Start-Process -FilePath "cmd.exe" `
        -ArgumentList "/c", "npm run dev" `
        -WorkingDirectory (Join-Path $Root "frontend") -NoNewWindow -PassThru

    Write-Host "Both servers starting. Press Ctrl+C to stop."
    while (-not $backend.HasExited -and -not $frontend.HasExited) {
        Start-Sleep -Seconds 1
        $backend.Refresh(); $frontend.Refresh()
    }
}
finally {
    Write-Host "`nStopping servers..."
    foreach ($proc in @($backend, $frontend)) {
        if ($proc -and -not $proc.HasExited) {
            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        }
    }
}
