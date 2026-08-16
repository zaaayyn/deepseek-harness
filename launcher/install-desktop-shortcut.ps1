#Requires -Version 5.1
<#
install-desktop-shortcut.ps1 — generate launcher\dsh-web.ico (if missing) and
create/update the desktop shortcut "DeepSeek Harness Web".

Run:  pwsh -File launcher\install-desktop-shortcut.ps1
Flags:
  -ForceIcon  regenerate the icon even if it already exists
#>
[CmdletBinding()]
param(
  [switch]$ForceIcon,
  [string]$RepoRoot = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'

$launcherDir = $PSScriptRoot
$launcherScript = Join-Path $launcherDir 'start-dsh-web.ps1'
$iconPath = Join-Path $launcherDir 'dsh-web.ico'

if (-not (Test-Path $launcherScript)) { throw "Missing launcher script: $launcherScript" }

# ---- icon ------------------------------------------------------------------
# Classic 32bpp ARGB BMP entries (with AND mask) instead of PNG-compressed
# entries: every icon consumer, including GDI+ and Explorer, decodes them.
function New-IcoImageBytes([int]$size) {
  Add-Type -AssemblyName System.Drawing
  $bitmap = [System.Drawing.Bitmap]::new($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

  $rect = [System.Drawing.RectangleF]::new(0.0, 0.0, [float]$size, [float]$size)
  $corner = [float]($size * 0.22)
  $diameter = $corner * 2
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $path.AddArc($rect.X, $rect.Y, $diameter, $diameter, 180, 90)
  $path.AddArc($rect.Right - $diameter, $rect.Y, $diameter, $diameter, 270, 90)
  $path.AddArc($rect.Right - $diameter, $rect.Bottom - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($rect.X, $rect.Bottom - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()

  $brush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    $rect,
    [System.Drawing.Color]::FromArgb(255, 30, 62, 116),
    [System.Drawing.Color]::FromArgb(255, 8, 16, 36),
    45.0)
  $graphics.FillPath($brush, $path)
  $graphics.DrawPath(
    [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(90, 130, 190, 255), [float]($size * 0.015)),
    $path)

  $font = [System.Drawing.Font]::new('Segoe UI', [float]($size * 0.36), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $format = [System.Drawing.StringFormat]::new()
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $textBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 244, 248, 255))
  $graphics.DrawString('DSH', $font, $textBrush, $rect, $format)

  # Read pixels (top-down rows, BGRA, straight alpha).
  $area = [System.Drawing.Rectangle]::new(0, 0, $size, $size)
  $data = $bitmap.LockBits($area, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $stride = $data.Stride
  $pixels = New-Object byte[] ($stride * $size)
  [System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $pixels, 0, $pixels.Length)
  $bitmap.UnlockBits($data)

  # BITMAPINFOHEADER: 32bpp, height doubled (XOR + AND planes).
  $header = New-Object byte[] 40
  [BitConverter]::GetBytes([int32]40).CopyTo($header, 0)
  [BitConverter]::GetBytes([int32]$size).CopyTo($header, 4)
  [BitConverter]::GetBytes([int32]($size * 2)).CopyTo($header, 8)
  [BitConverter]::GetBytes([int16]1).CopyTo($header, 12)
  [BitConverter]::GetBytes([int16]32).CopyTo($header, 14)
  [BitConverter]::GetBytes([int32]0).CopyTo($header, 16)  # BI_RGB

  # XOR plane: bottom-up rows.
  $xor = New-Object byte[] ($size * $size * 4)
  for ($y = 0; $y -lt $size; $y++) {
    $sourceRow = ($size - 1 - $y) * $stride
    [Array]::Copy($pixels, $sourceRow, $xor, $y * $size * 4, $size * 4)
  }
  # AND plane: 1bpp, zero (use alpha); each row padded to a 4-byte boundary.
  $andRowBytes = [int](([math]::Ceiling($size / 8.0) + 3) -band -bnot 3)
  $and = New-Object byte[] ($andRowBytes * $size)

  $bytes = New-Object byte[] ($header.Length + $xor.Length + $and.Length)
  [Array]::Copy($header, $bytes, $header.Length)
  [Array]::Copy($xor, 0, $bytes, $header.Length, $xor.Length)
  [Array]::Copy($and, 0, $bytes, $header.Length + $xor.Length, $and.Length)

  $textBrush.Dispose(); $format.Dispose(); $font.Dispose()
  $path.Dispose(); $brush.Dispose(); $graphics.Dispose(); $bitmap.Dispose()
  return , $bytes
}

function New-IconFile([string]$outputPath) {
  $sizes = @(256, 128, 64, 48, 32, 24, 16)
  $images = New-Object System.Collections.Generic.List[byte[]]
  foreach ($size in $sizes) { $images.Add((New-IcoImageBytes $size)) }
  $count = $images.Count
  $headerSize = 6 + 16 * $count
  $total = $headerSize
  foreach ($image in $images) { $total += $image.Length }
  $ico = New-Object byte[] $total
  [BitConverter]::GetBytes([uint16]0).CopyTo($ico, 0)     # reserved
  [BitConverter]::GetBytes([uint16]1).CopyTo($ico, 2)     # type: icon
  [BitConverter]::GetBytes([uint16]$count).CopyTo($ico, 4)
  $offset = $headerSize
  for ($i = 0; $i -lt $count; $i++) {
    $entry = 6 + 16 * $i
    $dim = if ($sizes[$i] -ge 256) { 0 } else { $sizes[$i] }
    $ico[$entry] = [byte]$dim
    $ico[$entry + 1] = [byte]$dim
    $ico[$entry + 2] = 0                                   # palette
    $ico[$entry + 3] = 0                                   # reserved
    [BitConverter]::GetBytes([uint16]1).CopyTo($ico, $entry + 4)   # planes
    [BitConverter]::GetBytes([uint16]32).CopyTo($ico, $entry + 6)  # bpp
    [BitConverter]::GetBytes([uint32]$images[$i].Length).CopyTo($ico, $entry + 8)
    [BitConverter]::GetBytes([uint32]$offset).CopyTo($ico, $entry + 12)
    [Array]::Copy($images[$i], 0, $ico, $offset, $images[$i].Length)
    $offset += $images[$i].Length
  }
  [System.IO.File]::WriteAllBytes($outputPath, $ico)
}

if (-not (Test-Path $iconPath) -or $ForceIcon) {
  Write-Host 'Generating dsh-web.ico ...'
  New-IconFile $iconPath
  Write-Host "Icon written: $iconPath" -ForegroundColor Green
} else {
  Write-Host "Icon already exists: $iconPath (use -ForceIcon to regenerate)"
}

# ---- desktop shortcut --------------------------------------------------------
$shell = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktop 'DeepSeek Harness Web.lnk'
$shortcut = $shell.CreateShortcut($shortcutPath)

$pwshExe = Get-Command pwsh -ErrorAction SilentlyContinue
if (-not $pwshExe) { $pwshExe = Get-Command powershell -ErrorAction Stop }
$shortcut.TargetPath = $pwshExe.Source
$shortcut.Arguments = "-NoLogo -ExecutionPolicy Bypass -File `"$launcherScript`""
$shortcut.WorkingDirectory = $RepoRoot
$shortcut.IconLocation = "$iconPath"
$shortcut.Description = 'One-click start of the DeepSeek Harness web UI'
$shortcut.WindowStyle = 1
$shortcut.Save()

Write-Host ''
Write-Host "Shortcut created: $shortcutPath" -ForegroundColor Green
Write-Host "Target : $($shortcut.TargetPath) $($shortcut.Arguments)"
Write-Host "Icon   : $iconPath"
Write-Host ''
Write-Host 'Double-click "DeepSeek Harness Web" on your desktop to start the UI.'
