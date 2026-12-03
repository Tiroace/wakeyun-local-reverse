param([string]$Action = "status", [string]$Out = "C:\Users\Administrator\Desktop\新建文件夹 (3)\wakelab\gui-test\probe.png")

$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class U {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, int e);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  public struct RECT { public int Left, Top, Right, Bottom; }
  public static IntPtr Find(string needle) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h,l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(512); GetWindowTextW(h, sb, 512);
      if (sb.ToString().IndexOf(needle) >= 0) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static string TitleOf(IntPtr h) { var sb = new StringBuilder(512); GetWindowTextW(h, sb, 512); return sb.ToString(); }
  public static void Click(int x, int y) {
    SetCursorPos(x, y); System.Threading.Thread.Sleep(150);
    mouse_event(0x0002, 0, 0, 0, 0); System.Threading.Thread.Sleep(70); mouse_event(0x0004, 0, 0, 0, 0);
  }
  public static string Shot(IntPtr h, string path) {
    RECT r; GetWindowRect(h, out r);
    int w = r.Right - r.Left, ht = r.Bottom - r.Top;
    if (w < 200 || ht < 200) return "SMALL " + w + "x" + ht;
    var bmp = new System.Drawing.Bitmap(w, ht);
    var g = System.Drawing.Graphics.FromImage(bmp);
    IntPtr hdc = g.GetHdc();
    bool ok = PrintWindow(h, hdc, 2);
    g.ReleaseHdc(hdc);
    bmp.Save(path, System.Drawing.Imaging.ImageFormat.Png);
    g.Dispose(); bmp.Dispose();
    return "OK " + w + "x" + ht + " printed=" + ok;
  }
}
"@

[U]::SetProcessDPIAware() | Out-Null
$h = [U]::Find("抖音工具面板")
if ($h -eq [IntPtr]::Zero) { Write-Output "NOWINDOW"; exit 1 }

if ([U]::IsIconic($h)) { [U]::ShowWindow($h, 9) | Out-Null; Start-Sleep -Milliseconds 800 }
# 移到左上并置顶，避免被别的窗口盖住（提权进程才做得到）
[U]::SetWindowPos($h, [IntPtr](-1), 0, 0, 1520, 940, 0x0040) | Out-Null
Start-Sleep -Milliseconds 500
[U]::BringWindowToTop($h) | Out-Null
[U]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 600

$r = New-Object U+RECT; [U]::GetWindowRect($h, [ref]$r) | Out-Null
$fg = [U]::GetForegroundWindow()
Write-Output ("hwnd=" + $h + " fg_match=" + ($fg -eq $h) + " rect=" + $r.Left + "," + $r.Top + "-" + $r.Right + "," + $r.Bottom + " title=" + [U]::TitleOf($h))

if ($Action -ne "status") {
    # 动作格式：click:x,y   （坐标相对于窗口左上）
    if ($Action -like "click:*") {
        $xy = $Action.Substring(6).Split(',')
        $cx = $r.Left + [int]$xy[0]
        $cy = $r.Top + [int]$xy[1]
        [U]::Click($cx, $cy)
        Write-Output ("clicked " + $cx + "," + $cy)
        Start-Sleep -Milliseconds 1500
    }
}

Write-Output ([U]::Shot($h, $Out))
