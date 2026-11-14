<#
  icons/icon.svg 와 같은 도안을 PNG 로 뽑는다.

  왜 PNG 가 필요한가:
  Firefox 본체는 매니페스트의 SVG 아이콘을 잘 그리지만,
  addons.mozilla.org 의 목록/상세 이미지는 래스터만 처리한다.
  SVG 만 넣어 두면 AMO 에서 기본 퍼즐 조각 아이콘으로 표시된다.
  목록에는 128px 이 쓰이므로 128 까지 만들어 둔다.
#>

$ErrorActionPreference = 'Stop'
Set-Location -Path (Join-Path $PSScriptRoot '..')

Add-Type -AssemblyName System.Drawing

$outDir = Join-Path (Get-Location) 'icons'
if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir | Out-Null }

# 96x96 기준 도안 (icon.svg 와 동일)
#   x, y, w, h, 모서리반경, 색, 투명도
$shapes = @(
    @{ x =  4; y = 16; w = 88; h = 64; r = 10; color = '#1B1B1B'; alpha = 255 },  # 배경 판
    @{ x = 16; y = 28; w = 26; h =  6; r =  3; color = '#FF4D4D'; alpha = 204 },  # 빨간 강조
    @{ x = 16; y = 46; w = 64; h =  8; r =  4; color = '#FFFFFF'; alpha = 255 },  # 자막 1
    @{ x = 28; y = 62; w = 40; h =  8; r =  4; color = '#FFFFFF'; alpha = 140 }   # 자막 2
)

function New-RoundedPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    if ($d -gt [Math]::Min($w, $h)) { $d = [Math]::Min($w, $h) }
    if ($d -le 0) {
        $path.AddRectangle((New-Object System.Drawing.RectangleF($x, $y, $w, $h)))
        return $path
    }
    $path.AddArc($x,           $y,           $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $y,           $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d,   0, 90)
    $path.AddArc($x,           $y + $h - $d, $d, $d,  90, 90)
    $path.CloseFigure()
    return $path
}

function New-Icon([int]$size) {
    $scale = $size / 96.0
    $bmp = New-Object System.Drawing.Bitmap($size, $size,
        [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.Clear([System.Drawing.Color]::Transparent)

        foreach ($s in $shapes) {
            $c = [System.Drawing.ColorTranslator]::FromHtml($s.color)
            $c = [System.Drawing.Color]::FromArgb($s.alpha, $c.R, $c.G, $c.B)
            $brush = New-Object System.Drawing.SolidBrush($c)
            $path = New-RoundedPath ($s.x * $scale) ($s.y * $scale) `
                                    ($s.w * $scale) ($s.h * $scale) ($s.r * $scale)
            try   { $g.FillPath($brush, $path) }
            finally { $path.Dispose(); $brush.Dispose() }
        }

        $file = Join-Path $outDir ("icon-{0}.png" -f $size)
        $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
        "  icon-{0}.png  ({1:N1} KB)" -f $size, ((Get-Item $file).Length / 1KB)
    }
    finally {
        $g.Dispose(); $bmp.Dispose()
    }
}

"아이콘 생성:"
foreach ($n in 48, 96, 128) { New-Icon $n }
