param(
    [string]$Action = "status",
    [int]$TargetPid = 0,
    [string]$Out = ""
)

$ErrorActionPreference = 'Continue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
Add-Type -AssemblyName System.Drawing
Add-Type -Path (Join-Path $here 'W32.cs') -ReferencedAssemblies System.Drawing -ErrorAction Stop

if (-not $Out) { $Out = Join-Path $here 'probe.png' }

function Say($m) { Write-Output $m }

[W32]::SetProcessDPIAware() | Out-Null

$h = [IntPtr]::Zero
if ($TargetPid -gt 0) { $h = [W32]::FindByPid([uint32]$TargetPid) }
if ($h -eq [IntPtr]::Zero) {
    foreach ($t in @('醒云', '抖音')) {
        $h = [W32]::Find($t)
        if ($h -ne [IntPtr]::Zero) { break }
    }
}
if ($h -eq [IntPtr]::Zero) { Say 'NOWINDOW'; exit 1 }

if ([W32]::IsIconic($h)) { [W32]::ShowWindow($h, 9) | Out-Null; Start-Sleep -Milliseconds 800 }
[W32]::SetWindowPos($h, [IntPtr](-1), 0, 0, 1500, 930, 0x0040) | Out-Null
Start-Sleep -Milliseconds 500
[W32]::BringWindowToTop($h) | Out-Null
[W32]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 500

$r = New-Object W32+RECT
[W32]::GetWindowRect($h, [ref]$r) | Out-Null
$owner = [uint32]0
[W32]::GetWindowThreadProcessId($h, [ref]$owner) | Out-Null
Say ("hwnd=" + $h + " ownerPid=" + $owner + " fg=" + ([W32]::GetForegroundWindow() -eq $h) + " rect=" + $r.Left + "," + $r.Top + "-" + $r.Right + "," + $r.Bottom)

if ($Action -like 'click:*') {
    $parts = $Action.Substring(6).Split(',')
    $cx = $r.Left + [int]$parts[0]
    $cy = $r.Top + [int]$parts[1]
    [W32]::Click($cx, $cy)
    Say ("clicked " + $cx + "," + $cy)
    Start-Sleep -Milliseconds 1800
}

if ($Action -like 'type:*') {
    $text = $Action.Substring(5)
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.SendKeys]::SendWait($text)
    Say ("typed " + $text.Length + " chars")
    Start-Sleep -Milliseconds 800
}

if ($Action -like 'paste:*') {
    $text = $Action.Substring(6)
    Set-Clipboard -Value $text
    Start-Sleep -Milliseconds 300
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.SendKeys]::SendWait("^v")
    Say ("pasted " + $text.Length + " chars")
    Start-Sleep -Milliseconds 900
}

if ($Action -like 'key:*') {
    $k = $Action.Substring(4)
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.SendKeys]::SendWait("{$k}")
    Say ("key " + $k)
    Start-Sleep -Milliseconds 600
}

Say ([W32]::Shot($h, $Out))
