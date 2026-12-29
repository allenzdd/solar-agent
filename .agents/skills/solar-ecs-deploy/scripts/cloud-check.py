"""Read-only Beijing ECS preflight using a temporary Workbench CredentialsCmd profile."""
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile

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


def check(home):
    env = {k: os.environ[k] for k in ('PATH', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY') if k in os.environ}
    env['HOME'] = str(home)
    cli = prepare_cli(home, env)
    for name in ('ALIBABA_CLOUD_ACCESS_KEY_ID', 'ALIBABA_CLOUD_ACCESS_KEY_SECRET'):
        if not os.getenv(name):
            raise SystemExit('Missing ' + name)
        env[name] = os.environ[name]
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
    return subprocess.run(['node', HERE / 'check-target.mjs'], env=env).returncode


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as directory:
        raise SystemExit(check(Path(directory)))
