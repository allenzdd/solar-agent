"""Local-only tests of file selection, Drive receipts and deletion guards."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

import archive_media as archive


class ArchiveTests(unittest.TestCase):
    def test_guarded_archive(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(archive, 'ROOT', tmp):
            def make(days, suffix='jpg', fresh=False):
                created = time.time() - days * 86400
                name = f'{int(created*1000)}-12345678-abcd-1234-0123-123456789abc.{suffix}'
                file = Path(tmp, name)
                file.write_bytes(b'original')
                if not fresh:
                    os.utime(file, (created, created))
                return file

            def run(item=None):
                return subprocess.run(['sh', '-c', archive.command(item)], capture_output=True, text=True)

            old = make(31)
            recent = make(29)
            make(40,'part')
            make(41,'wav')
            make(42,'mp4',fresh=True)
            link = make(50)
            link.unlink()
            link.symlink_to(old)
            items = json.loads(run().stdout)['items']
            self.assertEqual(len(items), 1)
            item = items[0]
            self.assertEqual(item['name'], old.name)
            receipt = dict(id='file', title=old.name, shared=False, parent_ids=['private'],
                           size=str(item['size']), sha256_checksum=hashlib.sha256(old.read_bytes()).hexdigest())
            self.assertTrue(archive.verified(item, receipt, 'private'))
            for k,v in dict(id='', title='different', shared=True, parent_ids=['other'],
                            size='1', sha256_checksum='wrong').items():
                self.assertFalse(archive.verified(item, {**receipt,k:v}, 'private'))
            self.assertNotEqual(run({**item,'sha256':'wrong'}).returncode, 0)
            self.assertTrue(old.exists())
            self.assertEqual(run(item).returncode, 0)
            self.assertFalse(old.exists())
            self.assertTrue(recent.exists())
            self.assertTrue(link.is_symlink())


if __name__ == '__main__':
    unittest.main()
