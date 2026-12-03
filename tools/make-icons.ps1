Add-Type -AssemblyName System.Drawing

function New-AppIcon {
    param([int]$Size, [string]$OutPath, [double]$Scale = 1.0)

    $bmp = New-Object System.Drawing.Bitmap($Size, $Size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

    $rect = New-Object System.Drawing.Rectangle(0, 0, $Size, $Size)
    $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $rect,
        [System.Drawing.Color]::FromArgb(255, 16, 116, 102),
        [System.Drawing.Color]::FromArgb(255, 6, 54, 48),
        55.0)
    $g.FillRectangle($bg, $rect)

    # soft light circle in the lower area
    $halo = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(22, 255, 255, 255))
    $g.FillEllipse($halo, [int](-0.18 * $Size), [int](0.54 * $Size), [int](0.85 * $Size), [int](0.85 * $Size))

    $u = ($Size / 512.0) * $Scale
    $off = ($Size - (512.0 * $u)) / 2.0

    $white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 249, 246, 238))
    $gold = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 224, 176, 80))

    # microphone capsule
    $capW = 96 * $u
    $capH = 180 * $u
    $capX = $off + (256 * $u) - ($capW / 2)
    $capY = $off + 92 * $u
    $r = 48 * $u
    $gp = New-Object System.Drawing.Drawing2D.GraphicsPath
    $gp.AddArc($capX, $capY, 2 * $r, 2 * $r, 180, 90)
    $gp.AddArc($capX + $capW - 2 * $r, $capY, 2 * $r, 2 * $r, 270, 90)
    $gp.AddArc($capX + $capW - 2 * $r, $capY + $capH - 2 * $r, 2 * $r, 2 * $r, 0, 90)
    $gp.AddArc($capX, $capY + $capH - 2 * $r, 2 * $r, 2 * $r, 90, 90)
    $gp.CloseFigure()
    $g.FillPath($white, $gp)

    # stand arc
    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 249, 246, 238), (17 * $u))
    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $arcX = $off + 154 * $u
    $arcY = $off + 178 * $u
    $arcW = 204 * $u
    $arcH = 186 * $u
    $g.DrawArc($pen, $arcX, $arcY, $arcW, $arcH, 0, 180)

    # stem and base
    $g.DrawLine($pen, $off + 256 * $u, $off + 356 * $u, $off + 256 * $u, $off + 402 * $u)
    $g.DrawLine($pen, $off + 208 * $u, $off + 402 * $u, $off + 304 * $u, $off + 402 * $u)

    # gold spark
    $g.FillEllipse($gold, [int]($off + 350 * $u), [int]($off + 108 * $u), [int](48 * $u), [int](48 * $u))

    $g.Dispose()
    $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}

New-AppIcon -Size 512 -OutPath "assets/icon-512.png"
New-AppIcon -Size 192 -OutPath "assets/icon-192.png"
New-AppIcon -Size 180 -OutPath "assets/apple-touch-icon.png"
New-AppIcon -Size 512 -OutPath "assets/icon-maskable-512.png" -Scale 0.74

Get-ChildItem assets\*.png | Select-Object Name, Length



