"""One private Workbench profile per operation. Never log raw CLI output."""
import base64
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import time

HERE = Path(__file__).resolve().parent
ARCHIVE = 'workbench-linux-amd64.tar.gz'
URL = 'https://workbench-cli.oss-cn-hangzhou.aliyuncs.com/releases/v1.0.6/' + ARCHIVE
SHA256 = '211e63f9c29e7183b77c35f8ebbefdf2074cc2da3e71e073b24ae0ad0ee8339a'
# Fingerprint of the instance confirmed by the owner, not a credential.
TARGET_SHA256 = '899ac87591a5fcda13702b2f54c5be85da6e1d034144f3a14260c5882d0c3265'


def prepare_cli(home, env):
    cli = home / 'workbench'
    archive = home / ARCHIVE
    subprocess.run(['curl', '-q', '-fsSL', '--proto', '=https', '--retry', '2',
                    '--max-time', '120', URL, '-o', archive], env=env, check=True)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA256:
        raise SystemExit('Workbench archive checksum failed')
    with tarfile.open(archive) as tar, cli.open('wb') as out:
        shutil.copyfileobj(tar.extractfile('workbench-linux-amd64/workbench'), out)
    cli.chmod(0o700)
    return cli


def configure(home):
    env = {k: os.environ[k] for k in ('PATH', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY') if k in os.environ}
    env['HOME'] = str(home)
    credentials = ('ALIBABA_CLOUD_ACCESS_KEY_ID', 'ALIBABA_CLOUD_ACCESS_KEY_SECRET')
    for name in credentials:
        if not os.getenv(name):
            raise SystemExit('Missing ' + name)
    cli = prepare_cli(home, env)
    env.update({name: os.environ[name] for name in credentials})
    # Only Workbench reads this pipe. Never write the AK pair into a profile.
    provider = home / 'provider'
    provider.write_text("""#!/usr/bin/env python3
import json, os, sys
if sys.stdout.isatty():
    sys.exit(1)
json.dump(dict(mode="AK", access_key_id=os.environ["ALIBABA_CLOUD_ACCESS_KEY_ID"],
               access_key_secret=os.environ["ALIBABA_CLOUD_ACCESS_KEY_SECRET"]), sys.stdout)
""")
    provider.chmod(0o700)
    config = subprocess.run([cli, 'config', '--mode', 'CredentialsCmd', '--yes'], env=env,
                            input=f'{provider}\nen\n', text=True, capture_output=True, timeout=15)
    if config.returncode:
        raise SystemExit('Workbench temporary configuration failed')
    instance = os.getenv('SOLAR_ECS_INSTANCE_ID')
    if not instance:
        result = subprocess.run([cli, 'list', 'ecs', '-r', 'cn-beijing', '-o', 'json'],
                                env=env, capture_output=True, text=True, timeout=45)
        ids = set(re.findall(r'\bi-[a-z0-9]{10,}\b', result.stdout))
        matches = [i for i in ids if hashlib.sha256(i.encode()).hexdigest() == TARGET_SHA256]
        if result.returncode or len(matches) != 1:
            raise SystemExit('Confirmed instance unavailable. Check Beijing ECS access.')
        instance = matches[0]
    if hashlib.sha256(instance.encode()).hexdigest() != TARGET_SHA256:
        raise SystemExit('Instance differs from the confirmed server')
    env.update(SOLAR_WORKBENCH_BIN=str(cli), SOLAR_ECS_INSTANCE_ID=instance)
    return env


def invoke(env, *args):
    try:
        result = subprocess.run([env['SOLAR_WORKBENCH_BIN'], *args], env=env,
                                capture_output=True, text=True, errors='replace', timeout=160)
    except subprocess.TimeoutExpired:
        raise SystemExit('Workbench 超时，先核对远端状态，勿盲目重放命令。') from None
    return result


def checked(env, *args):
    result = invoke(env, *args)
    if result.returncode:
        raise SystemExit('Workbench ' + args[0] + ' 失败，请核实会话、远端状态及权限。')
    return result.stdout


def sessions(env):
    try:
        items = json.loads(checked(env, 'session', 'list', '-o', 'json'))
        if isinstance(items, list) and all(
            isinstance(item, dict) and item.get('instance_id') == env['SOLAR_ECS_INSTANCE_ID']
            and re.fullmatch(r'[a-zA-Z0-9_-]+', item.get('session_id', '')) for item in items
        ):
            return [item['session_id'] for item in items]
    except (ValueError, TypeError):
        pass
    raise SystemExit('无法确认本次 Workbench 会话归属，停止操作。')


@contextmanager
def workbench(wait_seconds=0):
    """Run one preflight. Only the read-only session-limit failure may be retried."""
    with tempfile.TemporaryDirectory(prefix='solar-wb-') as directory:
        env = configure(Path(directory))
        try:
            deadline = time.monotonic() + wait_seconds
            delay = 60
            while True:
                result = subprocess.run(['node', HERE / 'check-target.mjs'], env=env)
                if not result.returncode:
                    break
                remaining = deadline - time.monotonic()
                if result.returncode != 75 or remaining <= 0:
                    raise SystemExit(result.returncode)
                time.sleep(min(remaining, delay))
                delay = min(240, delay * 2)
            ids = sessions(env)
            if len(ids) != 1:
                raise SystemExit('未找到唯一的预检会话。')
            yield Workbench(env, ids[0])
        finally:
            # This HOME was created empty, exclusively for the current operation.
            try:
                for sid in sessions(env):
                    checked(env, 'session', 'close', sid)
            finally:
                checked(env, 'daemon', 'stop')


class Workbench:
    def __init__(self, env, sid):
        self.env = env
        self.target = ('-i', env['SOLAR_ECS_INSTANCE_ID'], '-r', 'cn-beijing', '--session-id', sid)

    def exec(self, command):
        """Return captured stdout for parsing. Never print it unfiltered."""
        return checked(self.env, 'exec', *self.target, '--timeout', '120', '-c', command)

    def stage(self, package):
        """Transfer a reviewed archive to staging only. Return the verified remote path."""
        package = Path(package)
        if package.is_symlink():
            raise ValueError('拒绝发布包符号链接。')
        package = package.resolve(strict=True)
        if (package.parent != Path.cwd() / '.deploy' or not package.is_file()
                or not re.fullmatch(r'solar-[A-Za-z0-9_-]{1,96}\.tar\.gz', package.name)):
            raise ValueError('请在仓库根目录使用 .deploy/solar-<唯一版本>.tar.gz。')
        data = package.read_bytes()
        if not data:
            raise ValueError('空发布包。')
        digest = hashlib.sha256(data).hexdigest()
        folder = '/opt/solar-monitor/staging/' + package.name[:-7]
        remote = folder + '/' + package.name
        # Restrict all remote paths. Refuse symlinks and never overwrite an existing archive.
        guard = f"""set -eu
umask 077
cd /opt/solar-monitor
test -f .solar-monitor-managed
test "$(readlink -f staging)" = /opt/solar-monitor/staging
mkdir -p staging
test ! -L {folder}
mkdir -p {folder}
cd {folder}
test "$(pwd -P)" = {folder}
test ! -L {package.name}
test ! -L part
"""
        state = self.exec(guard + f"""
if test -e {package.name}; then echo archive
elif test -e part; then test -f part; echo prefix "$(stat -c%s part)" "$(sha256sum part | cut -d' ' -f1)"
else echo empty; fi
""").strip()
        if state == 'empty':
            result = invoke(self.env, 'upload', str(package), remote, *self.target)
            if result.returncode:
                error = (result.stderr + result.stdout).lower()
                if not ('upload to oss' in error and 'connection refused' in error
                        and not any(x in error for x in ('forbidden', 'accessdenied', 'unauthorized'))):
                    raise SystemExit('上传失败，请核实授权及远端文件，不自动切换传输方式。')
                print('OSS 连接被拒绝，改用本次 Workbench 会话分段传输。')
                state = 'prefix 0 ' + hashlib.sha256(b'').hexdigest()
        elif state != 'archive' and not state.startswith('prefix '):
            raise SystemExit('无法确认暂存文件状态。')
        if state.startswith('prefix '):
            match = re.fullmatch(r'prefix (\d+) ([0-9a-f]{64})', state)
            if not match:
                raise SystemExit('暂存片段信息无效。')
            start = int(match[1])
            if start > len(data) or hashlib.sha256(data[:start]).hexdigest() != match[2]:
                raise SystemExit('暂存片段与本地包不匹配，请核对后换用唯一版本路径。')
            for offset in range(start, len(data), 9000):
                block = data[offset:offset + 9000]
                encoded = base64.b64encode(block).decode('ascii')
                self.exec(guard + f"""
test ! -e {package.name}
touch part
test -f part
test "$(stat -c%s part)" = {offset}
printf %s '{encoded}' | base64 -d >> part
test "$(stat -c%s part)" = {offset + len(block)}
""")
            self.exec(guard + f"""
echo '{digest}  part' | sha256sum --check --status
ln part {package.name}
unlink part
""")
        verified = self.exec(guard + f"""
test -f {package.name}
echo '{digest}  {package.name}' | sha256sum --check --status
echo solar-package-verified
""")
        if verified.strip() != 'solar-package-verified':
            raise SystemExit('未收到整包校验通过标记。')
        return remote
