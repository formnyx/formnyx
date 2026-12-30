import hashlib
from pathlib import Path
import sqlite3
import tempfile
import unittest

from tools.rehearse_origin import rehearse


class Origin(unittest.TestCase):
    def test_roundtrip(self):
        old, new = "https://forms.example.org", "https://forms.example.net"
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "copy.db"
            db = sqlite3.connect(path)
            for migration in sorted(Path("migrations").glob("*.sql")):
                db.executescript(migration.read_text())
            instance = db.execute("SELECT instance FROM installation").fetchone()[0]
            check = hashlib.sha256(f"key/{instance}/fixture".encode()).hexdigest()
            db.execute("INSERT INTO user VALUES ('u','User','user@example.org',1,NULL,0,0)")
            db.execute("INSERT INTO session VALUES ('s',1,'token',0,0,NULL,NULL,'u')")
            db.execute("UPDATE installation SET owner='u',origin=?,key_check=?", (old, check))
            db.commit()
            db.close()
            original = path.read_bytes()
            self.assertEqual(rehearse(path, old, new, "fixture"), 1)
            for args in [(new, old, "fixture"), (old, new, "wrong"), (old, old, "fixture"), (old, new+"/path", "fixture")]:
                with self.assertRaises(ValueError):
                    rehearse(path, *args)
            self.assertEqual(path.read_bytes(), original)
            db = sqlite3.connect(path)
            db.execute("UPDATE installation SET maintenance=1")
            db.commit()
            db.close()
            with self.assertRaises(ValueError):
                rehearse(path, old, new, "fixture")
