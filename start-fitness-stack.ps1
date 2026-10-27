$ErrorActionPreference = 'SilentlyContinue'
$project = 'C:\Users\Asus\Documents\Programming\Doing\Dev\fitness-management-platform'
$backend = Join-Path $project 'backend'
$frontend = Join-Path $project 'frontend'

# WAMP services are configured as Automatic separately; start them if needed.
foreach ($service in @('wampapache64','wampmariadb64','wampmysqld64')) {
    $svc = Get-Service -Name $service -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status -ne 'Running') { Start-Service -Name $service -ErrorAction SilentlyContinue }
}

Start-Sleep -Seconds 3

function Test-Http($url) {
    try { Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2 | Out-Null; return $true } catch { return $false }
}

if (-not (Test-Http 'http://127.0.0.1:4000/api/health')) {
    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-Command',"Set-Location '$backend'; npm run dev")
}
if (-not (Test-Http 'http://127.0.0.1:5173/')) {
    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-Command',"Set-Location '$frontend'; npm run dev -- --host 127.0.0.1")
}

# Production build served over Tailscale Funnel (public URL for phones).
# The dev server is too heavy over mobile data, so the funnel points at 4173.
$dist = Join-Path $frontend 'dist\index.html'
if (-not (Test-Path $dist)) {
    Start-Process powershell.exe -WindowStyle Hidden -Wait -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-Command',"Set-Location '$frontend'; npm run build")
}
if (-not (Test-Http 'http://127.0.0.1:4173/')) {
    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-Command',"Set-Location '$frontend'; npx vite preview --port 4173 --host 127.0.0.1")
}
Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-Command','tailscale funnel --bg 4173')

Start-Sleep -Seconds 5
Start-Process 'http://127.0.0.1:5173/'
