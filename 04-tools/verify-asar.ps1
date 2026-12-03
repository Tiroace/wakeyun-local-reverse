# verify-asar.ps1 -- pure PowerShell asar inspector (no node required on the VM)
#
# Layout implemented (measured on orig-app.asar):
#   [@0 ] u32le = 4
#   [@4 ] u32le = pickleSize  = 4 + payloadSize
#   [@8 ] u32le = payloadSize = 4 + align4(jsonLen)
#   [@12] u32le = jsonLen
#   [@16..]     header JSON (utf8), zero padded to 4-byte boundary
#   dataStart   = 16 + align4(jsonLen) = 8 + pickleSize
#   file offsets in the header are relative to dataStart (vendor writes them as strings)
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File verify-asar.ps1 -Path <app.asar> [-UnpackedDir <app.asar.unpacked>]
# Exit code: 0 = structurally valid, 1 = invalid.

param(
    [Parameter(Mandatory = $true)][string]$Path,
    [string]$UnpackedDir = ''
)

$ErrorActionPreference = 'Stop'
$fail = New-Object System.Collections.Generic.List[string]
function Add-Fail([string]$m) { $script:fail.Add($m) | Out-Null }

if (-not (Test-Path -LiteralPath $Path)) {
    Write-Host "FAIL  asar not found: $Path"
    exit 1
}
$Path = (Resolve-Path -LiteralPath $Path).Path

$fs = [System.IO.File]::Open($Path, 'Open', 'Read', 'ReadWrite')
try {
    $fileSize = $fs.Length
    if ($fileSize -lt 16) { Write-Host "FAIL  file smaller than 16 bytes"; exit 1 }
    $h = New-Object byte[] 16
    $null = $fs.Read($h, 0, 16)
    $magic = [BitConverter]::ToUInt32($h, 0)
    $pickleSize = [BitConverter]::ToUInt32($h, 4)
    $payloadSize = [BitConverter]::ToUInt32($h, 8)
    $jsonLen = [BitConverter]::ToUInt32($h, 12)
    $align4 = { param($n) ($n + 3) -band -bnot 3 }

    Write-Host "file        = $Path"
    Write-Host "fileSize    = $fileSize"
    Write-Host "magic@0     = $magic"
    Write-Host "pickleSize@4= $pickleSize"
    Write-Host "payloadSize@8=$payloadSize"
    Write-Host "jsonLen@12  = $jsonLen"

    if ($magic -ne 4) { Add-Fail "magic@0 = $magic (expected 4)" }
    if ($pickleSize -ne (4 + $payloadSize)) { Add-Fail "pickleSize($pickleSize) != 4+payloadSize($(4 + $payloadSize))" }
    if ($payloadSize -ne (4 + (& $align4 $jsonLen))) { Add-Fail "payloadSize($payloadSize) != 4+align4(jsonLen)($(4 + (& $align4 $jsonLen)))" }
    if ($jsonLen -lt 2 -or $jsonLen -gt 64MB) { Add-Fail "jsonLen out of range: $jsonLen" }

    $dataStart = 16 + (& $align4 $jsonLen)
    if ((8 + $pickleSize) -ne $dataStart) { Add-Fail "dataStart mismatch: 16+align4(jsonLen)=$dataStart vs 8+pickleSize=$(8 + $pickleSize)" }
    $dataLen = $fileSize - $dataStart
    Write-Host "dataStart   = $dataStart"
    Write-Host "dataLen     = $dataLen"

    if ($fail.Count -eq 0) {
        $jb = New-Object byte[] $jsonLen
        $fs.Position = 16
        $read = 0
        while ($read -lt $jsonLen) {
            $n = $fs.Read($jb, $read, $jsonLen - $read)
            if ($n -le 0) { break }
            $read += $n
        }
        if ($read -ne $jsonLen) { Add-Fail "header JSON short read ($read/$jsonLen)" }
        $jsonText = [System.Text.Encoding]::UTF8.GetString($jb)
        $header = $jsonText | ConvertFrom-Json

        # walk
        $files = New-Object System.Collections.Generic.List[object]
        $stack = New-Object System.Collections.Stack
        $stack.Push(@{ node = $header; prefix = '' })
        $dirCount = 0
        while ($stack.Count -gt 0) {
            $cur = $stack.Pop()
            $node = $cur.node
            $prefix = $cur.prefix
            if ($null -eq $node.files) { continue }
            foreach ($p in $node.files.PSObject.Properties) {
                $child = $p.Value
                $name = $p.Name
                if ($prefix -eq '') { $rel = $name } else { $rel = "$prefix/$name" }
                if ($null -ne $child.files) {
                    $dirCount++
                    $stack.Push(@{ node = $child; prefix = $rel })
                }
                else {
                    $files.Add([pscustomobject]@{
                            path     = $rel
                            size     = [int64]$child.size
                            offset   = $child.offset
                            unpacked = [bool]$child.unpacked
                            link     = $child.link
                        }) | Out-Null
                }
            }
        }

        $packed = @($files | Where-Object { -not $_.unpacked -and $null -eq $_.link })
        $unpacked = @($files | Where-Object { $_.unpacked })

        # offset sanity: no gap, no overflow, coverage must fill [0,dataLen)
        $sorted = $packed | Sort-Object { [int64]$_.offset }
        $covered = [int64]0
        $gaps = 0; $overflow = 0; $nullOff = 0; $shared = [int64]0; $notString = 0
        foreach ($f in $sorted) {
            if ($null -eq $f.offset) { $nullOff++; continue }
            if ($f.offset -isnot [string]) { $notString++ }
            $off = [int64]$f.offset
            if ($off -gt $covered) { $gaps++ }
            if (($off + $f.size) -gt $dataLen) { $overflow++ }
            if ($off -lt $covered) { $shared += [Math]::Min($covered - $off, $f.size) }
            if (($off + $f.size) -gt $covered) { $covered = $off + $f.size }
        }
        if ($gaps -ne 0) { Add-Fail "offset gaps: $gaps entries start beyond the covered region (data region would contain holes)" }
        if ($overflow -ne 0) { Add-Fail "offset overflow: $overflow entries end past dataLen" }
        if ($nullOff -ne 0) { Add-Fail "entries without offset: $nullOff" }
        if ($covered -ne $dataLen) { Add-Fail "coverage $covered != dataLen $dataLen" }
        foreach ($u in $unpacked) { if ($null -ne $u.offset) { Add-Fail "unpacked entry carries offset: $($u.path)" } }

        # read a member from the data region
        function Read-Member([string]$rel, [int]$maxBytes) {
            $hit = $files | Where-Object { $_.path -eq $rel } | Select-Object -First 1
            if ($null -eq $hit) { return $null }
            if ($hit.unpacked) { return $null }
            $size = [int64]$hit.size
            $take = [int]([Math]::Min($size, $maxBytes))
            $buf = New-Object byte[] $take
            $fs.Position = $dataStart + [int64]$hit.offset
            $got = 0
            while ($got -lt $take) {
                $n = $fs.Read($buf, $got, $take - $got)
                if ($n -le 0) { break }
                $got += $n
            }
            return , $buf
        }

        $pkgBuf = Read-Member 'package.json' 65536
        $mainName = '(package.json unreadable)'
        if ($null -ne $pkgBuf) {
            try {
                $pkg = [System.Text.Encoding]::UTF8.GetString($pkgBuf) | ConvertFrom-Json
                $mainName = $pkg.main
            }
            catch { Add-Fail "package.json inside asar is not valid JSON" }
        }
        else { Add-Fail "package.json not found in asar" }

        function Get-Size([string]$rel) {
            $hit = $files | Where-Object { $_.path -eq $rel } | Select-Object -First 1
            if ($null -eq $hit) { return '-' }
            return $hit.size
        }

        Write-Host ""
        Write-Host "entries     = $($files.Count)  (packed $($packed.Count) / unpacked $($unpacked.Count) / dirNodes $dirCount)"
        Write-Host "main        = $mainName"
        Write-Host "rev-guard   = $(Get-Size 'rev-guard.js')"
        Write-Host "core-remote = $(Get-Size 'core-remote.js')"
        Write-Host "guard-keys  = $(Get-Size 'guard-keys.js')"
        Write-Host "integrity   = $(Get-Size 'integrity.json')"
        Write-Host "main.js     = $(Get-Size 'main.js')"
        Write-Host "offset gaps = $gaps  overflow = $overflow  missing offset = $nullOff  shared(dedup)bytes = $shared  offsetTypeString = $($notString -eq 0)"
        Write-Host "coverage    = $covered / $dataLen"
        Write-Host "unpacked    = $(($unpacked | ForEach-Object { $_.path + '(' + $_.size + 'B)' }) -join ', ')"

        # unpacked directory cross-check (the #1 reason a packed app fails to boot)
        if ($UnpackedDir -ne '') {
            Write-Host ""
            Write-Host "unpackedDir = $UnpackedDir"
            if (-not (Test-Path -LiteralPath $UnpackedDir)) {
                Add-Fail "unpacked directory does not exist: $UnpackedDir"
            }
            else {
                foreach ($u in $unpacked) {
                    $fp = Join-Path $UnpackedDir ($u.path -replace '/', '\')
                    if (-not (Test-Path -LiteralPath $fp)) { Add-Fail "unpacked file missing on disk: $($u.path)" }
                    else {
                        $sz = (Get-Item -LiteralPath $fp).Length
                        if ($sz -ne $u.size) { Add-Fail "unpacked size mismatch $($u.path): disk=$sz header=$($u.size)" }
                        else { Write-Host "  OK  $($u.path)  $sz B" }
                    }
                }
            }
        }
        elseif ($unpacked.Count -gt 0) {
            Write-Host ""
            Write-Host "NOTE: $($unpacked.Count) unpacked entries declared; pass -UnpackedDir <app.asar.unpacked> to cross-check them on disk."
        }
    }
}
finally {
    $fs.Close()
}

Write-Host ""
if ($fail.Count -eq 0) {
    Write-Host "RESULT: PASS  (structurally valid asar)"
    exit 0
}
else {
    Write-Host "RESULT: FAIL"
    foreach ($f in $fail) { Write-Host "  - $f" }
    exit 1
}
