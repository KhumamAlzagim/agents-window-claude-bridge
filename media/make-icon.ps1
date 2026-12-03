# Draws the extension icon (media/icon.png, 256x256). Original artwork: a stylized agents window
# (sidebar + chat pane) joined by a four-point spark. Run: powershell -ExecutionPolicy Bypass -File make-icon.ps1
Add-Type -AssemblyName System.Drawing
$size = 256
$bmp = New-Object System.Drawing.Bitmap $size, $size
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.InterpolationMode = 'HighQualityBicubic'
$g.Clear([System.Drawing.Color]::Transparent)

function New-RoundRect([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = 2 * $r
    $p.AddArc($x, $y, $d, $d, 180, 90)
    $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $p.CloseFigure()
    return $p
}
function C([string]$hex, [int]$a = 255) {
    $c = [System.Drawing.ColorTranslator]::FromHtml($hex)
    return [System.Drawing.Color]::FromArgb($a, $c.R, $c.G, $c.B)
}

# Tile: deep violet gradient
$tile = New-RoundRect 8 8 240 240 52
$bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.PointF 0, 0), (New-Object System.Drawing.PointF 256, 256), (C '#33284f'), (C '#15131f')
$g.FillPath($bg, $tile)
$g.DrawPath((New-Object System.Drawing.Pen (C '#ffffff' 28), 3), $tile)

# Window frame
$win = New-RoundRect 44 64 168 128 18
$g.FillPath((New-Object System.Drawing.SolidBrush (C '#0f0d17' 170)), $win)
$g.DrawPath((New-Object System.Drawing.Pen (C '#cfc6ff' 210), 7), $win)
# Sidebar divider + session rows
$g.DrawLine((New-Object System.Drawing.Pen (C '#cfc6ff' 210), 6), 92, 70, 92, 186)
$rowPen = New-Object System.Drawing.Pen (C '#cfc6ff' 150), 6
$rowPen.StartCap = 'Round'; $rowPen.EndCap = 'Round'
foreach ($y in 92, 112, 132) { $g.DrawLine($rowPen, 60, $y, 78, $y) }
# Chat lines in the main pane
$chatPen = New-Object System.Drawing.Pen (C '#ffffff' 120), 7
$chatPen.StartCap = 'Round'; $chatPen.EndCap = 'Round'
$g.DrawLine($chatPen, 110, 160, 170, 160)
$g.DrawLine($chatPen, 110, 176, 146, 176)

# Four-point spark (warm gradient) breaking out of the top-right corner
function Spark([float]$cx, [float]$cy, [float]$r, [float]$w) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $pts = @(
        (New-Object System.Drawing.PointF $cx, ($cy - $r)),
        (New-Object System.Drawing.PointF ($cx + $w), ($cy - $w)),
        (New-Object System.Drawing.PointF ($cx + $r), $cy),
        (New-Object System.Drawing.PointF ($cx + $w), ($cy + $w)),
        (New-Object System.Drawing.PointF $cx, ($cy + $r)),
        (New-Object System.Drawing.PointF ($cx - $w), ($cy + $w)),
        (New-Object System.Drawing.PointF ($cx - $r), $cy),
        (New-Object System.Drawing.PointF ($cx - $w), ($cy - $w))
    )
    $p.AddClosedCurve($pts, 0.08)
    return $p
}
$glow = Spark 182 70 62 14
$g.FillPath((New-Object System.Drawing.SolidBrush (C '#ff8a5c' 60)), $glow)
$spark = Spark 182 70 50 10
$sb = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.PointF 140, 25), (New-Object System.Drawing.PointF 225, 115), (C '#ffd27a'), (C '#ff6a4d')
$g.FillPath($sb, $spark)
$small = Spark 222 118 16 4
$g.FillPath((New-Object System.Drawing.SolidBrush (C '#ffd27a' 230)), $small)

$out = Join-Path $PSScriptRoot 'icon.png'
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Write-Host "Saved $out"
