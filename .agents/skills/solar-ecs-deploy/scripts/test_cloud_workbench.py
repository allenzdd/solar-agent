"""Offline regression tests. No cloud credentials, network or production paths."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import cloud_workbench as wb


class SessionTests(unittest.TestCase):
    def test_session_limit_then_cleanup_on_exception(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            cli = folder / 'workbench'
            cli.write_text("""#!/bin/sh
case "$1" in
version) exit 0 ;;
exec)
    if ! test -e "$HOME/attempt"; then
        touch "$HOME/attempt"
        echo 'Forbidden.ResourceSessionLimit private-diagnostic' >&2
        exit 4
    fi
    echo solar-monitor-ready ;;
session)
    if test "$2" = list; then
        echo '[{"instance_id":"i-test","session_id":"s-test"}]'
    else
        echo "$@" >> "$HOME/log"
    fi ;;
daemon) echo "$@" >> "$HOME/log" ;;
*) exit 1 ;;
esac
""")
            cli.chmod(0o700)
            env = dict(HOME=tmp, PATH=os.environ['PATH'], SOLAR_WORKBENCH_BIN=str(cli),
                       SOLAR_ECS_INSTANCE_ID='i-test')
            with patch.object(wb, 'configure', return_value=env) as configure, \
                    patch.object(wb.time, 'sleep') as sleep:
                with self.assertRaisesRegex(RuntimeError, 'cancel'):
                    with wb.workbench(wait_seconds=300) as session:
                        self.assertEqual(session.target[-1], 's-test')
                        raise RuntimeError('cancel')
                configure.assert_called_once()
                sleep.assert_called_once_with(60)
            self.assertEqual((folder/'log').read_text().splitlines(),
                             ['session close s-test', 'daemon stop'])

    def test_foreign_session_is_rejected(self):
        foreign = json.dumps([dict(instance_id='i-other', session_id='s-other')])
        with patch.object(wb, 'checked', return_value=foreign):
            with self.assertRaises(SystemExit):
                wb.sessions({'SOLAR_ECS_INSTANCE_ID': 'i-test'})


class TransferTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(tmp.name)
        self.root = Path.cwd()
        (self.root / '.solar-monitor-managed').touch()
        Path('.deploy').mkdir()
        self.package = Path('.deploy/solar-test.tar.gz')
        self.package.write_bytes(bytes(range(256)) * 100)
        self.remote = self.root / 'staging/solar-test' / self.package.name
        self.part = self.remote.with_name('part')
        self.session = wb.Workbench({'SOLAR_ECS_INSTANCE_ID': 'i-test'}, 's-test')
        self.session.exec = self.local_shell
        self.refused = subprocess.CompletedProcess([], 1, '', 'upload to OSS: connection refused')

    def local_shell(self, script):
        # Run the actual sh commands against a disposable substitute for the remote root.
        result = subprocess.run(['sh', '-c', script.replace('/opt/solar-monitor', str(self.root))],
                                env={'PATH': os.environ['PATH']}, capture_output=True, text=True)
        if result.returncode:
            raise SystemExit('remote command failed')
        return result.stdout

    def test_regular_upload_and_idempotent_verification(self):
        def upload(*args):
            shutil.copyfile(self.package, self.remote)
            return subprocess.CompletedProcess([], 0, '', '')
        with patch.object(wb, 'invoke', side_effect=upload) as send:
            self.session.stage(self.package)
            self.session.stage(self.package)
            send.assert_called_once()
            self.remote.write_bytes(b'wrong digest')
            with self.assertRaises(SystemExit):
                self.session.stage(self.package)

    def test_oss_refusal_and_interrupted_transfer(self):
        def interrupt(script):
            if 'base64 -d' in script and self.part.exists():
                raise TimeoutError
            return self.local_shell(script)
        with patch.object(wb, 'invoke', return_value=self.refused) as send:
            self.session.exec = interrupt
            with self.assertRaises(TimeoutError):
                self.session.stage(self.package)
            self.assertEqual(self.part.read_bytes(), self.package.read_bytes()[:9000])
            self.session.exec = self.local_shell
            self.session.stage(self.package)
            send.assert_called_once()
        self.assertEqual(self.remote.read_bytes(), self.package.read_bytes())
        self.assertFalse(self.part.exists())

    def test_wrong_prefix_and_symlink(self):
        self.part.parent.mkdir(parents=True)
        self.part.write_bytes(b'wrong')
        with self.assertRaises(SystemExit):
            self.session.stage(self.package)
        self.assertEqual(self.part.read_bytes(), b'wrong')
        self.part.unlink()
        self.part.symlink_to(self.package.resolve())
        with self.assertRaises(SystemExit):
            self.session.stage(self.package)
        self.assertFalse(self.remote.exists())

    def test_denial_never_falls_back(self):
        result = subprocess.CompletedProcess([], 1, '', 'upload to OSS: Forbidden connection refused')
        with patch.object(wb, 'invoke', return_value=result):
            with self.assertRaises(SystemExit):
                self.session.stage(self.package)
        self.assertFalse(self.remote.exists())
        self.assertFalse(self.part.exists())


if __name__ == '__main__':
    unittest.main()
