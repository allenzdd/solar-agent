# 生成预览二维码（约25分钟有效）：powershell -File tools/preview.ps1
param([string]$OutFile = '')
$cli = 'C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat'
$proj = Split-Path $PSScriptRoot -Parent
$outDir = Join-Path $PSScriptRoot 'out'
New-Item -ItemType Directory -Force $outDir | Out-Null
if (-not $OutFile) {
  $OutFile = Join-Path $outDir ('preview-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.png')
}
& $cli preview --project $proj --qr-format image --qr-output $OutFile --info-output (Join-Path $outDir 'preview-info.json')
Write-Output "QR: $OutFile"
exit $LASTEXITCODE