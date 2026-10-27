# Auto-start fitness-management-platform: MySQL (3306) -> backend (4000) -> frontend (5173)
# Called at Windows logon by: Startup\fitness-platform-dev.vbs
# Keep this file ASCII-only so PowerShell 5.1 parses it safely.

$root    = 'C:\Users\Asus\Documents\Programming\Doing\Dev\fitness-management-platform'
$scripts = Join-Path $root 'scripts'
$logDir  = Join-Path $scripts 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir 'start-dev.log'

function Test-Port([int]$port) {
    $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    return [bool]$conn
}

function Write-Log([string]$msg) {
    $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $msg
    Add-Content -Path $logFile -Value $line -Encoding UTF8
}

Write-Log '--- start ---'

# 1) MySQL
if (-not (Test-Port 3306)) {
    Write-Log 'mysql: not listening -> starting mysqld'
    $mysqld = 'C:\wamp64\bin\mysql\mysql5.7.36\bin\mysqld.exe'
    $myini  = 'C:/wamp64/bin/mysql/mysql5.7.36/my.ini'
    if (Test-Path $mysqld) {
        Start-Process -FilePath $mysqld -ArgumentList ('--defaults-file=' + $myini) -WindowStyle Hidden
    } else {
        Write-Log ('mysql: binary not found at ' + $mysqld)
    }
    for ($i = 0; $i -lt 60; $i++) {
        if (Test-Port 3306) { break }
        Start-Sleep -Seconds 1
    }
}
Write-Log ('mysql: ' + $(if (Test-Port 3306) { 'OK' } else { 'FAILED' }))

# 2) Backend API
if (-not (Test-Port 4000)) {
    Write-Log 'backend: not listening -> starting'
    Start-Process -FilePath 'cmd.exe' -ArgumentList ('/c "' + (Join-Path $scripts 'run-backend.cmd') + '"') -WindowStyle Hidden
} else {
    Write-Log 'backend: already running'
}

# 3) Frontend (Vite)
if (-not (Test-Port 5173)) {
    Write-Log 'frontend: not listening -> starting'
    Start-Process -FilePath 'cmd.exe' -ArgumentList ('/c "' + (Join-Path $scripts 'run-frontend.cmd') + '"') -WindowStyle Hidden
} else {
    Write-Log 'frontend: already running'
}

# Wait until both are up (max 90s)
for ($i = 0; $i -lt 90; $i++) {
    if ((Test-Port 4000) -and (Test-Port 5173)) { break }
    Start-Sleep -Seconds 1
}
$b = $(if (Test-Port 4000) { 'OK' } else { 'FAILED' })
$f = $(if (Test-Port 5173) { 'OK' } else { 'FAILED' })
Write-Log ('done -> backend: ' + $b + ' | frontend: ' + $f)
