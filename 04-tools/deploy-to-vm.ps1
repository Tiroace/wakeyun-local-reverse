# deploy-to-vm.ps1 -- deploy one build-X.asar into the unpacked Electron runtime (%TEMP%\wkrt)
#
# This script ONLY touches the runtime folder (-Wkrt, default %TEMP%\wkrt).
# It never touches D:\VM\* and never touches the guest.
#
# Usage (run inside the VM, PowerShell 5.1 is enough):
#   powershell -NoProfile -ExecutionPolicy Bypass -File deploy-to-vm.ps1 -Asar .\build\build-A.asar
#   ... -Asar .\build\build-B.asar -Launch
#   ... -Asar .\build\build-A.asar -DryRun
#
# What it does:
#   1. stop running instances that live under -Wkrt (they lock app.asar)
#   2. back up resources\app.asar  ->  resources\app.asar.orig.<timestamp>   (first run also keeps app.asar.orig)
#   3. copy <Asar>                 ->  resources\app.asar
#   4. copy <Asar-base>.unpacked\* ->  resources\app.asar.unpacked\        (core-fetch-worker.js, guard.node)
#   5. run verify-asar.ps1 against the deployed file + unpacked dir
#   6. print the launch command (or launch it with -Launch)

param(
    [Parameter(Mandatory = $true)][string]$Asar,
    [string]$Wkrt = (Join-Path $env:TEMP 'wkrt'),
    [switch]$Launch,
    [switch]$DryRun,
    [switch]$KeepRuntimeApp
)

$ErrorActionPreference = 'Stop'

function Say([string]$m, [string]$color = 'Gray') { Write-Host $m -ForegroundColor $color }
function Run([string]$desc, [scriptblock]$action) {
    if ($DryRun) { Say "[dry-run] $desc" 'Yellow'; return }
    Say "[do] $desc" 'Cyan'
    & $action
}

if (-not (Test-Path -LiteralPath $Asar)) { Say "ERROR: asar not found: $Asar" 'Red'; exit 2 }
$Asar = (Resolve-Path -LiteralPath $Asar).Path
$asarDir = Split-Path -Parent $Asar
$asarBase = [System.IO.Path]::GetFileNameWithoutExtension($Asar)          # build-A
$asarName = [System.IO.Path]::GetFileName($Asar)                          # build-A.asar
$unpackedSrc = Join-Path $asarDir ($asarBase + '.unpacked')

$res = Join-Path $Wkrt 'resources'
$dstAsar = Join-Path $res 'app.asar'
$dstUnpacked = Join-Path $res 'app.asar.unpacked'

Say "================================================================"
Say " asar        : $Asar"
Say " asar size   : $((Get-Item -LiteralPath $Asar).Length)"
Say " unpacked src: $unpackedSrc  (exists=$(Test-Path -LiteralPath $unpackedSrc))"
Say " runtime     : $Wkrt"
Say " target      : $dstAsar"
Say "================================================================"

if (-not (Test-Path -LiteralPath $res)) { Say "ERROR: runtime resources folder not found: $res" 'Red'; exit 2 }
if (-not (Test-Path -LiteralPath $unpackedSrc)) {
    Say "WARN: sibling unpacked folder missing. If the asar declares unpacked entries, guard.node / core-fetch-worker.js stay old." 'Yellow'
}

# ---- 1. stop instances under Wkrt ----
if (-not $DryRun) {
    $procs = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
            try { $_.Path -and ($_.Path.ToLower().StartsWith($Wkrt.ToLower())) } catch { $false }
        })
    if ($procs.Count -gt 0) {
        $procs | ForEach-Object { Say ("  stop pid=" + $_.Id + " " + $_.ProcessName + " " + $_.Path) 'Yellow' }
        $procs | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
    }
    else { Say "  no running process under $Wkrt" }
}

# ---- 2. backup ----
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
if (Test-Path -LiteralPath $dstAsar) {
    $orig = Join-Path $res 'app.asar.orig'
    if (-not (Test-Path -LiteralPath $orig)) {
        Run "keep first-run backup -> $orig" { Copy-Item -LiteralPath $dstAsar -Destination $orig -Force }
    }
    Run "backup current -> app.asar.bak.$stamp" { Copy-Item -LiteralPath $dstAsar -Destination (Join-Path $res "app.asar.bak.$stamp") -Force }
}
elseif (-not $KeepRuntimeApp) {
    Say "  WARN: $dstAsar does not exist yet (fresh runtime, nothing to back up)" 'Yellow'
}

# ---- 3. copy asar ----
Run "copy $asarName -> $dstAsar" { Copy-Item -LiteralPath $Asar -Destination $dstAsar -Force }

# ---- 4. copy unpacked ----
if (Test-Path -LiteralPath $unpackedSrc) {
    Get-ChildItem -LiteralPath $unpackedSrc -Recurse -File | ForEach-Object {
        $rel = $_.FullName.Substring($unpackedSrc.Length).TrimStart('\', '/')
        $dst = Join-Path $dstUnpacked $rel
        $dir = Split-Path -Parent $dst
        Run ("unpacked " + $rel + " -> " + $dst) {
            if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
            Copy-Item -LiteralPath $_.FullName -Destination $dst -Force
        }
    }
}

# ---- 5. verify ----
if (-not $DryRun) {
    Say ""
    Say "---- verify deployed asar ----" 'Cyan'
    $vps = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'verify-asar.ps1'
    if (Test-Path -LiteralPath $vps) {
        & powershell -NoProfile -ExecutionPolicy Bypass -File $vps -Path $dstAsar -UnpackedDir $dstUnpacked
        $code = $LASTEXITCODE
        if ($code -ne 0) { Say "VERIFY FAILED (exit $code) -- do not launch" 'Red'; exit $code }
    }
    else {
        Say "WARN: verify-asar.ps1 not next to this script, skipped verification" 'Yellow'
    }
}

# ---- 6. launch ----
$exe = Get-ChildItem -LiteralPath $Wkrt -Filter *.exe -File -ErrorAction SilentlyContinue |
Where-Object { $_.Name -ne 'elevate.exe' } | Sort-Object Length -Descending | Select-Object -First 1
if ($null -eq $exe) { Say "WARN: no launcher exe found under $Wkrt" 'Yellow'; exit 0 }

Say ""
Say "launcher    : $($exe.FullName)  ($([math]::Round($exe.Length / 1MB, 1)) MB)"
Say "launch with : Start-Process -FilePath `"$($exe.FullName)`" -ArgumentList '--wk-elevated=1'"
if ($Launch -and -not $DryRun) {
    Say "[do] launching" 'Cyan'
    Start-Process -FilePath $exe.FullName -ArgumentList '--wk-elevated=1'
}
Say ""
Say "Rollback    : copy resources\app.asar.orig back over app.asar (and restore app.asar.unpacked)." 'Gray'
Say "Logs to watch: C:\wk\corecall.log (local router), C:\wk\contract.log (instrumented worker in build-C)" 'Gray'
exit 0
