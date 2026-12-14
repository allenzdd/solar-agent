$ErrorActionPreference = 'Stop'
$packages = Import-PowerShellDataFile -LiteralPath (Join-Path $PSScriptRoot 'speech-dependencies.psd1')
$folder = Join-Path $PSScriptRoot 'dependencies'
New-Item -ItemType Directory -Path $folder -Force | Out-Null
foreach ($name in $packages.Keys) {
    $file = Join-Path $folder $name
    $expected = $packages[$name].SHA256
    if ((Test-Path -LiteralPath $file -PathType Leaf) -and (Get-FileHash -LiteralPath $file).Hash -eq $expected) {
        continue
    }
    $temporary = "$file.download"
    & curl.exe -fSL --retry 2 --max-time 180 $packages[$name].Url -o $temporary
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $temporary).Hash -ne $expected) {
        throw "Could not download and verify $name"
    }
    Move-Item -LiteralPath $temporary -Destination $file -Force
}
