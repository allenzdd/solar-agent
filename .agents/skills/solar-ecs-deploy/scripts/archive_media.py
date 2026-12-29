"""Move expired chat originals via the private Drive connector. Default mode only lists."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import tempfile

from cloud_workbench import workbench, checked

ROOT = '/opt/solar-monitor/data/chat-media'
NAME = r'[0-9]{13}-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:jpg|png|bmp|gif|webp|avif|heic|heif|mp4|mov|webm|3gp)'
# Executed only on the verified ECS instance. Recheck age and digest at removal time.
REMOTE = """
import os, json, time, re, hashlib
from pathlib import Path
root = Path(root)
assert root.resolve() == root and not root.is_symlink()
cutoff = int(time.time()*1000) - 30*86400000
def eligible(p):
 return (re.fullmatch(pattern,p.name) and int(p.name[:13]) <= cutoff and
         not p.is_symlink() and p.is_file() and p.stat().st_mtime * 1000 <= cutoff and
         p.stat().st_nlink == 1 and 0 < p.stat().st_size <= 80*1024**2)
def record(p):
 return dict(name=p.name, size=p.stat().st_size, sha256=hashlib.sha256(p.read_bytes()).hexdigest())
if confirmed:
 p = root / confirmed['name']
 assert p.parent == root and eligible(p) and record(p) == confirmed
 p.unlink()
 print('media-removed')
else:
 names = sorted(p for p in root.iterdir() if eligible(p)) if root.is_dir() else []
 print(json.dumps(dict(total=len(names),items=[record(p) for p in names[:20]])))
"""


def command(confirmed=None):
    if confirmed and not re.fullmatch(NAME, confirmed['name']):
        raise ValueError('Invalid file')
    return "python3 - <<'PYREMOTE'\n" + (
        f'root={ROOT!r}\npattern={NAME!r}\nconfirmed={confirmed!r}\n'
        + REMOTE + '\nPYREMOTE'
    )


def verified(item, receipt, folder):
    return (isinstance(receipt, dict) and receipt.get('shared') is False
            and receipt.get('parent_ids') == [folder] and bool(receipt.get('id'))
            and receipt.get('title') == item['name']
            and str(receipt.get('size')) == str(item['size'])
            and receipt.get('sha256_checksum') == item['sha256'])


def process(wb, item, folder, temp):
    name = item['name']
    if not re.fullmatch(NAME, name):
        raise SystemExit('Invalid file name')
    local = temp / name
    checked(wb.env, 'download', ROOT + '/' + name, str(local), *wb.target)
    if (not local.is_file() or local.is_symlink() or local.stat().st_size != item['size']
            or sha256(local.read_bytes()).hexdigest() != item['sha256']):
        raise SystemExit('Local copy mismatch, original retained')
    print(json.dumps(dict(local=str(local), **item)), flush=True)
    # Supply only Drive metadata from a fresh authenticated readback, never an upload response.
    receipt = json.loads(input('Drive receipt JSON or {} to keep original: '))
    if verified(item, receipt, folder):
        if wb.exec(command(item)).strip() != 'media-removed':
            raise SystemExit('Removal status unknown. Recheck before continuing.')
        print('Archived and verified', name)
    else:
        raise SystemExit('Not verified, original retained: ' + name)
    local.unlink()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--drive-folder', help='Enable transfer to a verified private folder ID')
    args = parser.parse_args()
    os.umask(0o077)
    Path('.deploy').mkdir(mode=0o700, exist_ok=True)
    with workbench(wait_seconds=1800) as wb:
        while True:
            batch = json.loads(wb.exec(command()))
            print('Eligible originals:', batch['total'], flush=True)
            if not args.drive_folder or not batch['items']:
                break
            with tempfile.TemporaryDirectory(dir='.deploy', prefix='media-') as tmp:
                for item in batch['items']:
                    process(wb, item, args.drive_folder, Path(tmp).resolve())
            if batch['total'] <= len(batch['items']):
                break


if __name__ == '__main__':
    main()
