# DragonGym-DeviceCheck.ps1
# Device bridge health check + open production site in Chrome.
# Requires Windows PowerShell 5.1+ (UTF-8 with BOM).
# Error codes: ZK-E01..ZK-E08, SM-E01..SM-E07, CHR-E01, ALL-OK

$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
try { [System.Windows.Forms.Application]::EnableVisualStyles() } catch {}

$SiteUrl = 'https://dragongym.kepsap.com/'
$ZkHealthUrl = 'http://127.0.0.1:18787/api/health'
$ZkPort = 18787
$SunmiHwId = 'VID_20D1&PID_7008'
$ZkUsbId = 'VID_1B55&PID_0124'

function Find-Chrome {
  $candidates = @(
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
  )
  foreach ($p in $candidates) {
    if ($p -and (Test-Path -LiteralPath $p)) { return $p }
  }
  try {
    $reg = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe' -ErrorAction SilentlyContinue
    $def = $reg.'(default)'
    if ($def -and (Test-Path -LiteralPath $def)) { return $def }
  } catch {}
  return $null
}

function Find-ZkBridgeRoot {
  $roots = New-Object System.Collections.Generic.List[string]
  foreach ($scope in @('Machine', 'User')) {
    $envPoc = [Environment]::GetEnvironmentVariable('ZK9500_POC_EXE', $scope)
    if ($envPoc) {
      $dir = Split-Path -Parent $envPoc
      if ($dir -and ((Split-Path -Leaf $dir) -eq 'poc')) {
        [void]$roots.Add((Split-Path -Parent $dir))
      }
    }
  }
  $extra = @(
    'C:\Zk9500Bridge',
    'C:\Zk9500Bridge\zk9500-bridge',
    (Join-Path $env:USERPROFILE 'Downloads\zk9500-bridge-win-x64-v2-dragongym\zk9500-bridge'),
    (Join-Path $env:USERPROFILE 'Downloads\zk9500-bridge-win-x64-v2-dragongym\zk9500-bridge-win-x64'),
    (Join-Path $env:USERPROFILE 'Downloads\zk9500-bridge-win-x64-v1-dragongym\zk9500-bridge'),
    (Join-Path $env:USERPROFILE 'Desktop\zk9500-bridge-win-x64-v2-dragongym\zk9500-bridge'),
    (Join-Path $env:USERPROFILE 'Desktop\zk9500-bridge'),
    (Join-Path $PSScriptRoot '..\zk9500-bridge')
  )
  foreach ($e in $extra) { if ($e) { [void]$roots.Add($e) } }

  foreach ($r in $roots) {
    try {
      $full = [IO.Path]::GetFullPath($r)
      $server = Join-Path $full 'server.mjs'
      $start = Join-Path $full 'start-bridge.ps1'
      if ((Test-Path -LiteralPath $server) -and (Test-Path -LiteralPath $start)) {
        return $full
      }
    } catch {}
  }
  return $null
}

function Find-SunmiBridgeRoot {
  $extra = @(
    'C:\SunmiScannerBridge',
    'C:\SunmiScannerBridge\sunmi-scanner-bridge-win-x64',
    (Join-Path $env:USERPROFILE 'Downloads\sunmi-scanner-bridge-win-x64-v8-dragongym\sunmi-scanner-bridge-win-x64'),
    (Join-Path $env:USERPROFILE 'Downloads\sunmi-scanner-bridge-win-x64-v7-dragongym\sunmi-scanner-bridge-win-x64'),
    (Join-Path $env:USERPROFILE 'Downloads\sunmi-scanner-bridge-win-x64-v6-auto-repair\sunmi-scanner-bridge-win-x64'),
    (Join-Path $env:USERPROFILE 'Downloads\sunmi-scanner-bridge-win-x64'),
    (Join-Path $env:USERPROFILE 'Desktop\sunmi-scanner-bridge-win-x64-v8-dragongym\sunmi-scanner-bridge-win-x64'),
    (Join-Path $env:USERPROFILE 'Desktop\sunmi-scanner-bridge-win-x64')
  )
  foreach ($r in $extra) {
    if (-not $r) { continue }
    try {
      $full = [IO.Path]::GetFullPath($r)
      $exe = Join-Path $full 'bridge\SunmiInterception.exe'
      $start = Join-Path $full 'start-bridge.ps1'
      if ((Test-Path -LiteralPath $exe) -and (Test-Path -LiteralPath $start)) {
        return $full
      }
    } catch {}
  }
  return $null
}

function Test-UsbPresent {
  param([string]$VidPidPattern)
  try {
    $devs = @(Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -match $VidPidPattern })
    if ($devs.Count -gt 0) {
      $d = $devs[0]
      return @{ Present = $true; Status = [string]$d.Status; Name = [string]$d.FriendlyName; InstanceId = [string]$d.InstanceId }
    }
  } catch {}
  try {
    $wmi = @(Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue | Where-Object {
      ($_.DeviceID -and ($_.DeviceID -match $VidPidPattern)) -or ($_.PNPDeviceID -and ($_.PNPDeviceID -match $VidPidPattern))
    })
    if ($wmi.Count -gt 0) {
      $d = $wmi[0]
      return @{ Present = $true; Status = [string]$d.Status; Name = [string]$d.Name; InstanceId = [string]$d.PNPDeviceID }
    }
  } catch {}
  return @{ Present = $false; Status = ''; Name = ''; InstanceId = '' }
}

function Test-PortListening {
  param([int]$Port)
  try {
    $c = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($c) { return $true }
  } catch {}
  try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $iar = $tcp.BeginConnect('127.0.0.1', $Port, $null, $null)
    $ok = $iar.AsyncWaitHandle.WaitOne(400)
    if ($ok -and $tcp.Connected) { $tcp.Close(); return $true }
    $tcp.Close()
  } catch {}
  return $false
}

function Get-ZkHealth {
  try {
    $req = [System.Net.HttpWebRequest]::Create($ZkHealthUrl)
    $req.Method = 'GET'
    $req.Timeout = 1500
    $req.ReadWriteTimeout = 1500
    $resp = $req.GetResponse()
    $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
    $body = $reader.ReadToEnd()
    $reader.Close()
    $resp.Close()
    $obj = $body | ConvertFrom-Json
    return @{ Ok = $true; Body = $obj; Raw = $body; Error = '' }
  } catch {
    return @{ Ok = $false; Body = $null; Raw = ''; Error = $_.Exception.Message }
  }
}

function Get-ZkStatus {
  $root = Find-ZkBridgeRoot
  $usb = Test-UsbPresent -VidPidPattern $ZkUsbId
  $listening = Test-PortListening -Port $ZkPort
  $health = Get-ZkHealth
  $pocFound = $false
  if ($health.Ok -and $health.Body -and ($null -ne $health.Body.pocFound)) {
    $pocFound = [bool]$health.Body.pocFound
  } elseif ($root) {
    $pocPath = Join-Path $root 'poc\Zk9500Poc.exe'
    $pocFound = Test-Path -LiteralPath $pocPath
  }

  $code = 'ZK-OK'
  $ok = $false
  $lines = New-Object System.Collections.Generic.List[string]

  if (-not $root) {
    $code = 'ZK-E01'
    [void]$lines.Add('NOT INSTALLED: ZK9500 bridge package not found')
    [void]$lines.Add('Fix: copy zk9500-bridge folder, run install.cmd (needs Node.js LTS)')
  } elseif (-not $pocFound) {
    $code = 'ZK-E02'
    [void]$lines.Add('INSTALLED but Zk9500Poc.exe missing under poc\')
    [void]$lines.Add('Fix: re-copy package with poc\Zk9500Poc.exe')
  } elseif (-not $usb.Present) {
    $code = 'ZK-E03'
    [void]$lines.Add('USB ZK9500 not detected (VID_1B55&PID_0124)')
    [void]$lines.Add('Fix: plug scanner USB cable')
  } elseif ($usb.Status -and ($usb.Status -ne 'OK')) {
    $code = 'ZK-E04'
    [void]$lines.Add(('USB present but status={0}' -f $usb.Status))
    [void]$lines.Add('Fix: Device Manager / replug / install ZKFinger SDK 5.3')
  } elseif (-not $listening -and -not $health.Ok) {
    $code = 'ZK-E07'
    [void]$lines.Add(('Bridge not running on port {0}' -f $ZkPort))
    [void]$lines.Add('Fix: run start-bridge.ps1 or click Start Bridges')
  } elseif ($health.Ok -and -not $pocFound) {
    $code = 'ZK-E05'
    [void]$lines.Add('Bridge up but health.pocFound=false')
  } elseif (-not $health.Ok) {
    $code = 'ZK-E08'
    [void]$lines.Add('Port open but /api/health failed')
    if ($health.Error) { [void]$lines.Add(('Detail: {0}' -f $health.Error)) }
  } else {
    $code = 'ZK-OK'
    $ok = $true
    [void]$lines.Add('ZK9500 bridge OK')
    if ($health.Body -and $health.Body.service) {
      [void]$lines.Add(('service={0} pocFound={1}' -f $health.Body.service, $pocFound))
    }
  }

  if ($root) { [void]$lines.Add(('path={0}' -f $root)) }
  if ($usb.Present) { [void]$lines.Add(('usb={0}' -f $usb.Name)) }

  return @{
    Ok = $ok
    Code = $code
    Lines = $lines
    Root = $root
    Usb = $usb
    Health = $health
  }
}

function Get-SunmiStatus {
  $root = Find-SunmiBridgeRoot
  $usb = Test-UsbPresent -VidPidPattern $SunmiHwId
  $driver = Test-Path -LiteralPath 'C:\Windows\System32\drivers\interception.sys'
  $proc = @(Get-Process -Name 'SunmiInterception' -ErrorAction SilentlyContinue)
  $procOk = $proc.Count -gt 0
  $exeFound = $false
  if ($root) {
    $exeFound = Test-Path -LiteralPath (Join-Path $root 'bridge\SunmiInterception.exe')
  }

  $code = 'SM-OK'
  $ok = $false
  $lines = New-Object System.Collections.Generic.List[string]

  if (-not $root) {
    $code = 'SM-E01'
    [void]$lines.Add('NOT INSTALLED: Sunmi scanner bridge package not found')
    [void]$lines.Add('Fix: extract sunmi-scanner-bridge-win-x64-v8 and run install.cmd as Admin')
  } elseif (-not $exeFound) {
    $code = 'SM-E02'
    [void]$lines.Add('Package found but bridge\SunmiInterception.exe missing')
  } elseif (-not $driver) {
    $code = 'SM-E03'
    [void]$lines.Add('Interception driver missing (interception.sys)')
    [void]$lines.Add('Fix: Run install.cmd as Administrator, then REBOOT')
    [void]$lines.Add('Without driver, scanner acts as keyboard only')
  } elseif (-not $usb.Present) {
    $code = 'SM-E04'
    [void]$lines.Add('USB Sunmi scanner not detected (VID_20D1&PID_7008)')
    [void]$lines.Add('Fix: plug scanner USB')
  } elseif (-not $procOk) {
    $code = 'SM-E05'
    [void]$lines.Add('SunmiInterception.exe is not running')
    [void]$lines.Add('Fix: run start-bridge.ps1 or click Start Bridges')
  } else {
    $code = 'SM-OK'
    $ok = $true
    [void]$lines.Add('Sunmi scanner bridge OK')
    [void]$lines.Add(('pid={0}' -f $proc[0].Id))
  }

  if ($root) { [void]$lines.Add(('path={0}' -f $root)) }
  if ($usb.Present) { [void]$lines.Add(('usb={0}' -f $usb.Name)) }
  [void]$lines.Add(('driver={0}' -f $(if ($driver) { 'yes' } else { 'NO' })))

  # Soft note: no vendor SDK required
  [void]$lines.Add('Note: Sunmi does NOT need vendor SDK (Interception driver only)')

  return @{
    Ok = $ok
    Code = $code
    Lines = $lines
    Root = $root
    Usb = $usb
    Driver = $driver
    ProcOk = $procOk
  }
}

function Start-Bridges {
  param($Zk, $Sm)
  $msgs = New-Object System.Collections.Generic.List[string]
  if ($Zk.Root) {
    $start = Join-Path $Zk.Root 'start-bridge.ps1'
    if (Test-Path -LiteralPath $start) {
      try {
        Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $start) -WindowStyle Minimized
        [void]$msgs.Add('Started ZK bridge')
      } catch {
        [void]$msgs.Add(('ZK start failed: {0}' -f $_.Exception.Message))
      }
    }
  } else {
    [void]$msgs.Add('ZK package not found - cannot start')
  }
  if ($Sm.Root) {
    $start = Join-Path $Sm.Root 'start-bridge.ps1'
    if (Test-Path -LiteralPath $start) {
      try {
        Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $start) -WindowStyle Minimized
        [void]$msgs.Add('Started Sunmi bridge')
      } catch {
        [void]$msgs.Add(('Sunmi start failed: {0}' -f $_.Exception.Message))
      }
    }
  } else {
    [void]$msgs.Add('Sunmi package not found - cannot start')
  }
  Start-Sleep -Seconds 2
  return ($msgs -join "`r`n")
}

function Open-Site {
  $chrome = Find-Chrome
  if (-not $chrome) {
    [System.Windows.Forms.MessageBox]::Show(
      "Chrome not found (CHR-E01)`r`nInstall Google Chrome, or open manually:`r`n$SiteUrl",
      'Dragon Gym',
      'OK',
      'Warning'
    ) | Out-Null
    try { Start-Process $SiteUrl } catch {}
    return $false
  }
  Start-Process -FilePath $chrome -ArgumentList @($SiteUrl)
  return $true
}

function Show-Ui {
  $form = New-Object System.Windows.Forms.Form
  $form.Text = 'Dragon Gym - Device Check'
  $form.Size = New-Object System.Drawing.Size(720, 560)
  $form.StartPosition = 'CenterScreen'
  $form.MinimizeBox = $false
  $form.MaximizeBox = $false
  $form.FormBorderStyle = 'FixedDialog'
  $form.Font = New-Object System.Drawing.Font('Consolas', 10)

  $lbl = New-Object System.Windows.Forms.Label
  $lbl.Location = New-Object System.Drawing.Point(12, 10)
  $lbl.Size = New-Object System.Drawing.Size(680, 24)
  $lbl.Text = 'Checking ZK9500 + Sunmi bridges...'
  $form.Controls.Add($lbl)

  $box = New-Object System.Windows.Forms.TextBox
  $box.Location = New-Object System.Drawing.Point(12, 40)
  $box.Size = New-Object System.Drawing.Size(680, 400)
  $box.Multiline = $true
  $box.ScrollBars = 'Vertical'
  $box.ReadOnly = $true
  $box.Font = New-Object System.Drawing.Font('Consolas', 10)
  $form.Controls.Add($box)

  $btnRefresh = New-Object System.Windows.Forms.Button
  $btnRefresh.Text = 'Refresh'
  $btnRefresh.Location = New-Object System.Drawing.Point(12, 455)
  $btnRefresh.Size = New-Object System.Drawing.Size(100, 36)

  $btnStart = New-Object System.Windows.Forms.Button
  $btnStart.Text = 'Start Bridges'
  $btnStart.Location = New-Object System.Drawing.Point(122, 455)
  $btnStart.Size = New-Object System.Drawing.Size(130, 36)

  $btnCopy = New-Object System.Windows.Forms.Button
  $btnCopy.Text = 'Copy Codes'
  $btnCopy.Location = New-Object System.Drawing.Point(262, 455)
  $btnCopy.Size = New-Object System.Drawing.Size(110, 36)

  $btnOk = New-Object System.Windows.Forms.Button
  $btnOk.Text = 'OK - Open Web'
  $btnOk.Location = New-Object System.Drawing.Point(480, 455)
  $btnOk.Size = New-Object System.Drawing.Size(212, 36)
  $btnOk.BackColor = [System.Drawing.Color]::FromArgb(0, 120, 215)
  $btnOk.ForeColor = [System.Drawing.Color]::White
  $btnOk.FlatStyle = 'Flat'

  $script:LastZk = $null
  $script:LastSm = $null
  $script:LastReport = ''

  $refresh = {
    $zk = Get-ZkStatus
    $sm = Get-SunmiStatus
    $script:LastZk = $zk
    $script:LastSm = $sm
    $chrome = Find-Chrome
    $chromeLine = if ($chrome) { "Chrome: OK ($chrome)" } else { 'Chrome: MISSING (CHR-E01)' }

    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine('=== Dragon Gym Device Check ===')
    [void]$sb.AppendLine(('Time: {0}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')))
    [void]$sb.AppendLine(('PC: {0}' -f $env:COMPUTERNAME))
    [void]$sb.AppendLine('')
    [void]$sb.AppendLine(('ZK9500  CODE = {0}' -f $zk.Code))
    foreach ($line in $zk.Lines) { [void]$sb.AppendLine(('  - {0}' -f $line)) }
    [void]$sb.AppendLine('')
    [void]$sb.AppendLine(('SUNMI   CODE = {0}' -f $sm.Code))
    foreach ($line in $sm.Lines) { [void]$sb.AppendLine(('  - {0}' -f $line)) }
    [void]$sb.AppendLine('')
    [void]$sb.AppendLine($chromeLine)
    [void]$sb.AppendLine(('Site: {0}' -f $SiteUrl))
    [void]$sb.AppendLine('')

    if ($zk.Ok -and $sm.Ok) {
      [void]$sb.AppendLine('RESULT: ALL-OK')
      $lbl.Text = 'ALL-OK — press OK to open website'
      $lbl.ForeColor = [System.Drawing.Color]::DarkGreen
    } else {
      [void]$sb.AppendLine(('RESULT: FAIL  ZK={0}  SM={1}' -f $zk.Code, $sm.Code))
      [void]$sb.AppendLine('You can still open the website; devices may not work until fixed.')
      $lbl.Text = ('FAIL  {0} / {1}  (see codes below)' -f $zk.Code, $sm.Code)
      $lbl.ForeColor = [System.Drawing.Color]::DarkRed
    }

    [void]$sb.AppendLine('')
    [void]$sb.AppendLine('--- Code reference ---')
    [void]$sb.AppendLine('ZK-E01 not installed | ZK-E02 missing PoC | ZK-E03 USB unplugged')
    [void]$sb.AppendLine('ZK-E04 USB bad status | ZK-E05 pocFound=false | ZK-E07 bridge not running | ZK-E08 health fail')
    [void]$sb.AppendLine('SM-E01 not installed | SM-E02 missing exe | SM-E03 no interception driver (admin+reboot)')
    [void]$sb.AppendLine('SM-E04 USB unplugged | SM-E05 process not running | CHR-E01 Chrome missing')
    [void]$sb.AppendLine('ZK needs: Node.js LTS + ZKFinger SDK 5.3 + .NET 8 x86 + bridge')
    [void]$sb.AppendLine('Sunmi needs: bridge package + Interception driver (NO vendor SDK)')

    $script:LastReport = $sb.ToString()
    $box.Text = $script:LastReport
  }

  $btnRefresh.Add_Click({ & $refresh })
  $btnStart.Add_Click({
    $msg = Start-Bridges -Zk $script:LastZk -Sm $script:LastSm
    [System.Windows.Forms.MessageBox]::Show($msg, 'Start Bridges', 'OK', 'Information') | Out-Null
    & $refresh
  })
  $btnCopy.Add_Click({
    if ($script:LastReport) {
      [System.Windows.Forms.Clipboard]::SetText($script:LastReport)
      [System.Windows.Forms.MessageBox]::Show('Copied report to clipboard', 'Copy', 'OK', 'Information') | Out-Null
    }
  })
  $btnOk.Add_Click({
    Open-Site | Out-Null
    $form.Close()
  })

  $form.Controls.Add($btnRefresh)
  $form.Controls.Add($btnStart)
  $form.Controls.Add($btnCopy)
  $form.Controls.Add($btnOk)
  $form.AcceptButton = $btnOk

  & $refresh
  [void]$form.ShowDialog()
}

try {
  Show-Ui
} catch {
  $err = $_.Exception.Message
  try {
    [System.Windows.Forms.MessageBox]::Show(
      ("Launcher failed:`r`n{0}" -f $err),
      'Dragon Gym Error',
      'OK',
      'Error'
    ) | Out-Null
  } catch {
    Write-Host ("Launcher failed: {0}" -f $err)
    Read-Host 'Press Enter'
  }
  exit 1
}
