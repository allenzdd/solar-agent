"""Linux x86-64 build. No key generation, uploads or version changes."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / 'dependencies'
BUILD = ROOT / 'build'
SRC = ROOT / 'src/main'
PASSWORD = 'SOLAR_ANDROID_SIGNING_PASSWORD'
SDK_URL = 'https://dl.google.com/android/repository/'
SDK = {
    'platform-36_r02.zip': ('platforms/android-36', '37607369a28c5b640b3a7998868d45898ebcb777565a0e85f9acf36f29631d2e'),
    'build-tools_r36_linux.zip': ('build-tools/36.0.0', '5d9ac77fb6ff43d9da518a337b4fcf8f9097113df531d99ccefe80ef7ce8250b'),
}


def run(*args, signing=False):
    env = {k: os.environ[k] for k in ('PATH', 'HOME', 'JAVA_HOME', 'LANG') if k in os.environ}
    if args[0] == 'curl':
        for name in ('HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy', 'SSL_CERT_FILE'):
            if name in os.environ:
                env[name] = os.environ[name]
    if signing:
        env[PASSWORD] = os.environ[PASSWORD]
    subprocess.run(args, check=True, env=env)


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def download(path, url, expected):
    if path.is_file() and digest(path) == expected:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as temp:
        part = Path(temp) / 'download'
        run('curl', '-q', '-fsSL', '--proto', '=https', '--retry', '2',
            '--max-time', '300', '-o', part, url)
        if digest(part) != expected.lower():
            raise SystemExit(f'Checksum failed: {path.name}')
        part.replace(path)


def prepare(work):
    # Share the Windows build's pinned speech packages.
    manifest = (ROOT / 'speech-dependencies.psd1').read_text(encoding='utf-8-sig')
    packages = re.findall(r"'([\w.-]+)'\s*=\s*@\{\s*Url\s*=\s*'(https://[^']+)'\s*SHA256\s*=\s*'([\da-fA-F]{64})'", manifest)
    if len(packages) != 4:
        raise SystemExit('Unexpected speech manifest')
    for name, url, sha in packages:
        download(CACHE / name, url, sha)
    sdk = os.getenv('ANDROID_SDK_ROOT') or os.getenv('ANDROID_HOME')
    if sdk:
        return Path(sdk).resolve()
    for name, (target, sha) in SDK.items():
        archive = CACHE / 'sdk' / name
        download(archive, SDK_URL + name, sha)
        destination = work / target
        destination.parent.mkdir(parents=True, exist_ok=True)
        run('unzip', '-q', archive, '-d', destination.parent)
        if target.startswith('build-tools'):
            (destination.parent / 'android-16').rename(destination)
    return work


def build(work, key):
    sdk = prepare(work)
    tools = sdk / 'build-tools/36.0.0'
    platform = sdk / 'platforms/android-36/android.jar'
    assets = work / 'assets'
    shutil.copytree(SRC / 'assets', assets)
    shutil.copyfile(CACHE / 'vosk-model-small-cn-0.22.zip', assets / 'voice-model.zip')
    shutil.copyfile(CACHE / 'Apache-2.0.txt', assets / 'legal/Apache-2.0.txt')
    jars = []
    abis = ('arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86')
    for name in ('vosk-android-0.3.75', 'jna-5.18.1'):
        with zipfile.ZipFile(CACHE / (name + '.aar')) as aar:
            jars.append(aar.extract('classes.jar', work / name))
            for abi in abis:
                libs = [p for p in aar.namelist() if p.startswith(f'jni/{abi}/') and p.endswith('.so')]
                if not libs:
                    raise SystemExit(f'Missing {abi} in {name}')
                for lib in libs:
                    dest = work / 'lib' / abi / Path(lib).name
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(aar.read(lib))

    generated, classes = work / 'generated', work / 'classes'
    generated.mkdir()
    classes.mkdir()
    resources, unsigned = work / 'resources.zip', work / 'unsigned.apk'
    run(tools / 'aapt2', 'compile', '--dir', SRC / 'res', '-o', resources)
    run(tools / 'aapt2', 'link', '-I', platform, '--manifest', SRC / 'AndroidManifest.xml',
        '--java', generated, '-A', assets, '--no-compress-regex', r'voice-model\.zip$',
        '-o', unsigned, resources)
    run('java', '-m', 'jdk.compiler/com.sun.tools.javac.Main', '-source', '8', '-target', '8', '-bootclasspath', os.pathsep.join([str(platform), str(tools / 'core-lambda-stubs.jar')]), '-proc:none', '-encoding', 'UTF-8', '-classpath',
        os.pathsep.join(jars), '-d', classes,
        *(SRC / 'java').rglob('*.java'), *generated.rglob('*.java'))
    run(tools / 'd8', '--min-api', '26', '--lib', platform, '--output', work,
        *classes.rglob('*.class'), *jars)
    with zipfile.ZipFile(unsigned, 'a', compression=zipfile.ZIP_DEFLATED) as apk:
        for item in [work / 'classes.dex', *(work / 'lib').rglob('*.so')]:
            apk.write(item, item.relative_to(work))
    aligned = work / 'aligned.apk'
    run(tools / 'zipalign', '-f', '-P', '16', '4', unsigned, aligned)
    result = BUILD / 'solar-agent-unsigned.apk'
    if key:
        result = BUILD / 'solar-agent.apk'
        signed = work / result.name
        run(tools / 'apksigner', 'sign', '--ks', key, '--ks-key-alias', 'solar-agent',
            '--ks-pass', 'env:' + PASSWORD, '--out', signed, aligned, signing=True)
        run(tools / 'apksigner', 'verify', '--verbose', signed)
        aligned = signed
    run(tools / 'zipalign', '-c', '-P', '16', '4', aligned)
    aligned.replace(result)
    print(result, digest(result))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--keystore', type=Path)
    group.add_argument('--unsigned', action='store_true')
    args = parser.parse_args()
    if args.keystore and (not args.keystore.is_file() or not os.getenv(PASSWORD)):
        parser.error('Existing PKCS12 and signing password required')
    BUILD.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=BUILD) as directory:
        build(Path(directory), args.keystore)
