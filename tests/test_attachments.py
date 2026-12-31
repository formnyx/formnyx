import hashlib
import json
from pathlib import Path
import shutil
import sqlite3
import subprocess
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4

from tools.attachment_backup import backup, restore


@unittest.skipUnless(shutil.which("age") and shutil.which("age-keygen"), "Requires age")
class Attachments(unittest.TestCase):
    def test_restore_only_matching_snapshot(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            identity, archive = root / "key", root / "files.age"
            subprocess.run(["age-keygen", "-o", str(identity)], check=True, capture_output=True)
            snapshot = root / "test.sqlite"
            key, data = str(uuid4()), b"%PDF-synthetic"
            db = sqlite3.connect(snapshot)
            db.executescript("""
                CREATE TABLE installation(id,instance);
                INSERT INTO installation VALUES(1,'local');
                CREATE TABLE submissions(id);
                CREATE TABLE attachments(submission,kind,sha);
            """)
            db.execute("INSERT INTO submissions VALUES(?)", (key,))
            db.execute("INSERT INTO attachments VALUES(?,'pdf',?)", (key, hashlib.sha256(data).hexdigest()))
            db.commit()
            db.close()
            (root / key).write_bytes(data)
            backup(snapshot, root, identity, archive)
            result = root / "recovered"
            restore(snapshot, archive, identity, result)
            self.assertEqual((result / key).read_bytes(), data)
            self.assertEqual(json.loads((result / "manifest.json").read_bytes())["instance"], "local")
            with self.assertRaises(FileExistsError):
                restore(snapshot, archive, identity, result)
            (root / key).write_bytes(b"bad")
            with self.assertRaises(ValueError):
                backup(snapshot, root, identity, root / "bad.age")
            self.assertFalse((root / "bad.age").exists())
            db = sqlite3.connect(snapshot)
            db.execute("UPDATE installation SET instance='other'")
            db.commit()
            db.close()
            with self.assertRaises(ValueError):
                restore(snapshot, archive, identity, root / "wrong")
            self.assertFalse((root / "wrong").exists())
