<#
  YouTube 이중 자막 - 패키징 스크립트

  dist\youtube-dual-subtitles-<버전>.xpi 를 만든다.

  Compress-Archive 는 환경에 따라 항목 경로에 역슬래시를 쓰는 경우가 있어
  Firefox 가 읽지 못할 수 있으므로, ZipArchive 로 직접 슬래시 경로를 써서 만든다.
#>

$ErrorActionPreference = 'Stop'
Set-Location -Path $PSScriptRoot

# 패키지에 넣을 항목 (manifest.json 은 반드시 압축 파일 최상위에 있어야 한다)
$include = @(
    'manifest.json',
    '_locales\ko\messages.json',
    '_locales\en\messages.json',
    '_locales\ja\messages.json',
    '_locales\zh_CN\messages.json',
    'shared\i18n.js',
    'content\page-bridge.js',
    'content\dual-subs.js',
    'content\dual-subs.css',
    'popup\popup.html',
    'popup\popup.css',
    'popup\popup.js',
    'icons\icon-48.png',
    'icons\icon-96.png',
    'icons\icon-128.png'
)
# icons\icon.svg 는 도안 원본이라 패키지에 넣지 않는다.
# (AMO 목록 이미지는 래스터만 처리해서 SVG 는 기본 아이콘으로 표시된다 —
#  tools\make-icons.ps1 로 PNG 를 다시 뽑을 수 있다)

foreach ($f in $include) {
    if (-not (Test-Path -LiteralPath $f -PathType Leaf)) {
        throw "필요한 파일이 없습니다: $f"
    }
}

$version = (Get-Content 'manifest.json' -Raw | ConvertFrom-Json).version
$outDir  = Join-Path $PSScriptRoot 'dist'
$xpi     = Join-Path $outDir "youtube-dual-subtitles-$version.xpi"

if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir | Out-Null }
if (Test-Path -LiteralPath $xpi) { Remove-Item -LiteralPath $xpi -Force }

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$stream  = [System.IO.File]::Open($xpi, [System.IO.FileMode]::CreateNew)
$archive = New-Object System.IO.Compression.ZipArchive($stream, [System.IO.Compression.ZipArchiveMode]::Create)

try {
    foreach ($f in $include) {
        $entryName = $f -replace '\\', '/'
        $entry  = $archive.CreateEntry($entryName, [System.IO.Compression.CompressionLevel]::Optimal)
        $src    = [System.IO.File]::OpenRead((Join-Path $PSScriptRoot $f))
        $dst    = $entry.Open()
        try   { $src.CopyTo($dst) }
        finally { $dst.Dispose(); $src.Dispose() }
        "  + $entryName"
    }
}
finally {
    $archive.Dispose()
    $stream.Dispose()
}

$size = [math]::Round((Get-Item -LiteralPath $xpi).Length / 1KB, 1)
""
"완성: $xpi  ($size KB)"
