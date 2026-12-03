param(
    [string]$Action = "list",
    [int]$TargetPid = 0,
    [int]$Limit = 80
)

# uia.ps1 v2 —— 用 UI Automation 读写客户端界面（按名称精确查找，避免全树遍历卡死）
#   list            列出可交互元素（按名称条件筛选，快）
#   click:<name>    按名称点击（InvokePattern 优先，回退鼠标点击中心）
#   text:<name>     读取某控件名称匹配的所有文本

$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$AE = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]

if ($TargetPid -eq 0) {
    $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | Sort-Object Id -Descending | Select-Object -First 1
    if ($p) { $TargetPid = $p.Id }
}
if ($TargetPid -eq 0) { Write-Output 'NOWINDOW'; exit 1 }

$root = $AE::RootElement
$cond = New-Object System.Windows.Automation.PropertyCondition($AE::ProcessIdProperty, $TargetPid)
$wins = $root.FindAll($scope::Children, $cond)
if ($wins.Count -eq 0) { Write-Output 'NOUIA'; exit 1 }
$win = $wins[$wins.Count - 1]

function Find-ByName([string]$name) {
    if ([string]::IsNullOrWhiteSpace($name)) { return @() }
    $c = New-Object System.Windows.Automation.PropertyCondition($AE::NameProperty, $name)
    $res = $win.FindAll($scope::Descendants, $c)
    if ($res.Count -eq 0) {
        # 退化为包含匹配：只在按钮/文本类里找，避免全树
        $bt = New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
        $btns = $win.FindAll($scope::Descendants, $bt)
        $out = @()
        foreach ($b in $btns) { if ($b.Current.Name -like "*$name*") { $out += $b } }
        return $out
    }
    return @($res)
}

function Rect-Of($e) { try { return $e.Current.BoundingRectangle } catch { return [System.Windows.Rect]::Empty } }

switch -Regex ($Action) {
    '^list' {
        # 只列 Button / Edit / ListItem / TabItem / Text，限制数量
        $types = @('Button', 'Edit', 'ListItem', 'TabItem', 'MenuItem', 'Hyperlink')
        $rows = @()
        foreach ($t in $types) {
            $c = New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::$t)
            $found = $win.FindAll($scope::Descendants, $c)
            foreach ($e in $found) {
                $r = Rect-Of $e
                if ($r.Width -lt 4 -or $r.Height -lt 4) { continue }
                $n = $e.Current.Name
                if ([string]::IsNullOrWhiteSpace($n)) { continue }
                $rows += [pscustomobject]@{ Name = $n; Type = $t; X = [int]$r.X; Y = [int]$r.Y; W = [int]$r.Width; H = [int]$r.Height }
            }
        }
        $rows | Sort-Object Y, X -Unique | Select-Object -First $Limit | Format-Table -AutoSize | Out-String -Width 160
        Write-Output ("TOTAL " + $rows.Count)
    }
    '^click:(.+)$' {
        $want = $matches[1]
        $hits = Find-ByName $want
        if ($hits.Count -eq 0) { Write-Output ("NOTFOUND " + $want); exit 2 }
        $hit = $hits[0]
        $r = Rect-Of $hit
        $invoked = $false
        try {
            $pat = $null
            if ($hit.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pat)) { $pat.Invoke(); $invoked = $true }
        } catch { }
        if (-not $invoked) {
            try {
                $pat2 = $null
                if ($hit.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pat2)) { $pat2.Select(); $invoked = $true }
            } catch { }
        }
        if (-not $invoked) {
            Add-Type -AssemblyName System.Windows.Forms
            Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class M2{[DllImport("user32.dll")]public static extern void mouse_event(uint f,uint x,uint y,uint d,int e);[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);}'
            $cx = [int]($r.X + $r.Width / 2); $cy = [int]($r.Y + $r.Height / 2)
            [M2]::SetCursorPos($cx, $cy) | Out-Null
            Start-Sleep -Milliseconds 150
            [M2]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 60; [M2]::mouse_event(4, 0, 0, 0, 0)
        }
        Write-Output ("CLICKED " + $hit.Current.Name + " at " + [int]$r.X + "," + [int]$r.Y + " invoke=" + $invoked)
    }
    '^text:(.+)$' {
        $want = $matches[1]
        $hits = Find-ByName $want
        foreach ($h in $hits) { Write-Output ("[" + $h.Current.ControlType.ProgrammaticName + "] " + $h.Current.Name) }
        Write-Output ("COUNT " + $hits.Count)
    }
    default { Write-Output 'ACTIONS: list | click:<name> | text:<name>' }
}
