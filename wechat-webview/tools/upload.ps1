# 上传小程序开发版：powershell -File tools/upload.ps1 -Version 1.1.0 -Desc "备注"
param(
  [Parameter(Mandatory = $true)][string]$Version,
  [string]$Desc = 'web-view 整合版'
)
$cli = 'C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat'
$proj = Split-Path $PSScriptRoot -Parent
$outDir = Join-Path $PSScriptRoot 'out'
New-Item -ItemType Directory -Force $outDir | Out-Null
& $cli upload --project $proj -v $Version -d $Desc --info-output (Join-Path $outDir 'upload-info.json')
exit $LASTEXITCODE