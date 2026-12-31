from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from archive_r2 import transfer


class Archive(unittest.TestCase):
    def test_round_trip(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "archive.age"
            source.write_bytes(b"synthetic ciphertext")
            def run(cmd, **kwargs):
                self.assertIn("--local", cmd)
                self.assertNotIn("--remote", cmd)
                self.assertNotIn("identity.key", str(cmd))
                if "get" in cmd:
                    shutil.copyfile(source, cmd[cmd.index("--file") + 1])
            with patch("archive_r2.verify") as verify:
                self.assertTrue(transfer(source, Path("identity.key"), "vault", run=run).endswith(".age"))
                verify.assert_called_once()
                def corrupt(cmd, **kwargs):
                    if "get" in cmd:
                        Path(cmd[cmd.index("--file") + 1]).write_bytes(b"corrupt")
                with self.assertRaises(ValueError):
                    transfer(source, Path("identity.key"), "vault", run=corrupt)
                verify.side_effect = ValueError("bad archive")
                with self.assertRaises(ValueError):
                    transfer(source, Path("identity.key"), "vault", run=lambda *a, **k: self.fail("unexpected write"))
