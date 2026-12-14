[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$AndroidSdk,
    [Parameter(Mandatory)][string]$JavaHome,
    [string]$BuildToolsVersion = '36.0.0'
)

$ErrorActionPreference = 'Stop'
$sdk = (Resolve-Path -LiteralPath $AndroidSdk).Path
$jdk = (Resolve-Path -LiteralPath $JavaHome).Path
$env:JAVA_HOME = $jdk
$env:Path = "$(Join-Path $jdk 'bin');$env:Path"
$platform = Join-Path $sdk 'platforms/android-36/android.jar'
$buildTools = Join-Path $sdk "build-tools/$BuildToolsVersion"

function Invoke-AndroidTool([string]$Tool, [string[]]$ToolArgs) {
    & $Tool @ToolArgs
    if ($LASTEXITCODE -ne 0) {
        throw "$(Split-Path -Leaf $Tool) exited with code $LASTEXITCODE"
    }
}

Push-Location -LiteralPath $PSScriptRoot
try {
    foreach ($path in @($platform, "$buildTools/aapt2.exe",
            "$buildTools/d8.bat", "$buildTools/zipalign.exe", "$buildTools/apksigner.bat",
            "$jdk/bin/javac.exe", "$jdk/bin/jar.exe", "$jdk/bin/keytool.exe")) {
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            throw "Missing Android build dependency: $path"
        }
    }
    New-Item -ItemType Directory -Force -Path build, signing | Out-Null
    $work = Join-Path 'build' ([Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $work, "$work/generated", "$work/classes", "$work/lib" | Out-Null
    $speechPackages = Import-PowerShellDataFile -LiteralPath 'speech-dependencies.psd1'
    foreach ($name in $speechPackages.Keys) {
        $file = Join-Path 'dependencies' $name
        if (!(Test-Path -LiteralPath $file -PathType Leaf) -or (Get-FileHash -LiteralPath $file).Hash -ne $speechPackages[$name].SHA256) {
            throw "Missing or invalid $name. Run android/prepare-speech.ps1 first."
        }
    }
    Copy-Item -LiteralPath 'src/main/assets' -Destination $work -Recurse
    Copy-Item -LiteralPath 'dependencies/vosk-model-small-cn-0.22.zip' -Destination "$work/assets/voice-model.zip"
    Copy-Item -LiteralPath 'dependencies/Apache-2.0.txt' -Destination "$work/assets/legal/Apache-2.0.txt"
    $jars = foreach ($aar in @('vosk-android-0.3.75', 'jna-5.18.1')) {
        $unpacked = "$work/$aar"
        New-Item -ItemType Directory -Path $unpacked | Out-Null
        Invoke-AndroidTool 'tar.exe' @('-xf', "dependencies/$aar.aar", '-C', $unpacked)
        foreach ($abi in @('arm64-v8a','armeabi-v7a','x86_64','x86')) {
            $abiDirectory = New-Item -ItemType Directory -Force -Path "$work/lib/$abi"
            Copy-Item -Path "$unpacked/jni/$abi/*.so" -Destination $abiDirectory.FullName
        }
        "$unpacked/classes.jar"
    }

    Invoke-AndroidTool "$buildTools/aapt2.exe" @('compile', '--dir', 'src/main/res', '-o', "$work/resources.zip")
    Invoke-AndroidTool "$buildTools/aapt2.exe" @('link', '-I', $platform,
        '--manifest', 'src/main/AndroidManifest.xml', '--java', "$work/generated", '-A', "$work/assets",
        '--no-compress-regex', 'voice-model\.zip$',
        '-o', "$work/unsigned.apk", "$work/resources.zip")

    $sources = @(Get-ChildItem -Path src/main/java, "$work/generated" -Recurse -Filter '*.java' |
        Resolve-Path -Relative)
    Invoke-AndroidTool "$jdk/bin/javac.exe" (@('--release', '8', '-encoding', 'UTF-8',
        '-classpath', (@($platform) + $jars -join ';'), '-d', "$work/classes") + $sources)
    $classes = @(Get-ChildItem -LiteralPath "$work/classes" -Recurse -Filter '*.class' |
        Resolve-Path -Relative)
    Invoke-AndroidTool "$buildTools/d8.bat" (@('--min-api', '26', '--lib', $platform,
        '--output', $work) + $classes + $jars)

    Push-Location -LiteralPath $work
    try {
        Invoke-AndroidTool "$jdk/bin/jar.exe" @('--update', '--no-manifest',
            '--file', 'unsigned.apk', 'classes.dex', 'lib')
        Invoke-AndroidTool "$buildTools/zipalign.exe" @('-f', '-P', '16', '4', 'unsigned.apk', 'aligned.apk')
    } finally {
        Pop-Location
    }

    $keystore = 'signing/solar-agent.p12'
    $passwordFile = 'signing/password.xml'
    if ((Test-Path -LiteralPath $keystore) -ne (Test-Path -LiteralPath $passwordFile)) {
        throw 'Both existing signing files are required for an in-place app update.'
    }
    if (Test-Path -LiteralPath $passwordFile) {
        $password = Import-Clixml -LiteralPath $passwordFile
    } else {
        $random = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($random) } finally { $rng.Dispose() }
        $password = ConvertTo-SecureString ([Convert]::ToBase64String($random)) -AsPlainText -Force
    }
    $env:SOLAR_ANDROID_SIGNING_PASSWORD = [Net.NetworkCredential]::new('', $password).Password
    try {
        if (-not (Test-Path -LiteralPath $keystore)) {
            Invoke-AndroidTool "$jdk/bin/keytool.exe" @('-genkeypair', '-storetype', 'PKCS12',
                '-keystore', $keystore, '-storepass:env', 'SOLAR_ANDROID_SIGNING_PASSWORD',
                '-alias', 'solar-agent', '-keyalg', 'RSA', '-keysize', '3072',
                '-validity', '12000', '-dname', 'CN=Solar Agent Android')
            $password | Export-Clixml -LiteralPath $passwordFile
        }
        Invoke-AndroidTool "$buildTools/apksigner.bat" @('sign', '--ks', $keystore,
            '--ks-key-alias', 'solar-agent', '--ks-pass', 'env:SOLAR_ANDROID_SIGNING_PASSWORD',
            '--out', "$work/solar-agent.apk", "$work/aligned.apk")
    } finally {
        Remove-Item Env:SOLAR_ANDROID_SIGNING_PASSWORD -ErrorAction SilentlyContinue
    }
    Invoke-AndroidTool "$buildTools/apksigner.bat" @('verify', '--verbose', '--print-certs', "$work/solar-agent.apk")
    Invoke-AndroidTool "$buildTools/zipalign.exe" @('-c', '-P', '16', '4', "$work/solar-agent.apk")
    Copy-Item -LiteralPath "$work/solar-agent.apk" -Destination 'build/solar-agent.apk' -Force
    Get-FileHash -LiteralPath 'build/solar-agent.apk' -Algorithm SHA256
} finally {
    Pop-Location
}
