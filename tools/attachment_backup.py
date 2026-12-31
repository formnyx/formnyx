"""Offline attachment backup from a trusted SQLite snapshot and matching private R2 export."""
import argparse
import contextlib
import hashlib
import io
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import tarfile
import tempfile

try:
    from .recovery import age, executable, publish
except ImportError:
    from recovery import age, executable, publish


def manifest(snapshot):
    with contextlib.closing(sqlite3.connect(snapshot.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        instance, = db.execute("SELECT instance FROM installation WHERE id=1").fetchone()
        rows = db.execute("SELECT submission,kind,sha FROM attachments ORDER BY submission").fetchall()
        if not re.fullmatch("[a-zA-Z0-9_-]{1,128}", instance):
            raise ValueError("Invalid installation")
        for key, kind, digest in rows:
            if (not re.fullmatch("[a-f0-9-]{32,36}", key) or kind not in ("pdf", "png", "jpg")
                    or not re.fullmatch("[a-f0-9]{64}", digest)
                    or not db.execute("SELECT 1 FROM submissions WHERE id=?", (key,)).fetchone()):
                raise ValueError("Invalid attachment reference")
        return {"version": 1, "instance": instance, "files": rows}


def entries(info):
    yield "manifest.json", json.dumps(info, separators=(",", ":")).encode()
    for key, _, digest in info["files"]:
        yield key, digest


def check(name, data, expected):
    if name == "manifest.json":
        valid = data == expected
    else:
        valid = 0 < len(data) <= 1048576 and hashlib.sha256(data).hexdigest() == expected
    if not valid:
        raise ValueError("Attachment or installation manifest mismatch")


def unpack(source, identity, info, destination=None):
    with subprocess.Popen([age(), "-d", "-i", str(identity), str(source)],
                          stdout=subprocess.PIPE) as process:
        with process.stdout as pipe:
            with tarfile.open(fileobj=pipe, mode="r|") as archive:
                for name, expected in entries(info):
                    item = archive.next()
                    limit = len(expected) if name == "manifest.json" else 1048576
                    if not item or not item.isfile() or item.name != name or not 0 < item.size <= limit:
                        raise ValueError("Unexpected archive entry")
                    data = archive.extractfile(item).read()
                    check(name, data, expected)
                    if destination:
                        with (destination / name).open("xb") as out:
                            out.write(data)
                if archive.next() is not None:
                    raise ValueError("Unexpected extra entry")
            while pipe.read(65536):
                pass
        if process.wait():
            raise ValueError("Decryption failed")


def backup(snapshot, directory, identity, output):
    info = manifest(snapshot)
    recipient = subprocess.check_output([executable("age-keygen"), "-y", str(identity)]).decode().strip()
    if not re.fullmatch("age1[a-z0-9]+", recipient):
        raise ValueError("Expected one age identity")
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        target = Path(tmp) / "verified.age"
        with subprocess.Popen([age(), "-r", recipient, "-o", str(target)], stdin=subprocess.PIPE) as process:
            with process.stdin as pipe, tarfile.open(fileobj=pipe, mode="w|") as archive:
                for name, expected in entries(info):
                    if name == "manifest.json":
                        data = expected
                    else:
                        path = directory / name
                        if path.is_symlink() or not path.is_file():
                            raise ValueError("Missing or unsafe attachment")
                        with path.open("rb") as f:
                            data = f.read(1048577)
                        check(name, data, expected)
                    item = tarfile.TarInfo(name)
                    item.size = len(data)
                    item.mode = 0o600
                    archive.addfile(item, io.BytesIO(data))
            if process.wait():
                raise ValueError("Encryption failed")
        unpack(target, identity, info)
        publish(target, output)


def restore(snapshot, source, identity, output):
    info = manifest(snapshot)
    if output.exists():
        raise FileExistsError(output)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        staging = Path(tmp) / "verified"
        staging.mkdir(mode=0o700)
        unpack(source, identity, info, staging)
        staging.rename(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["backup", "restore"])
    for arg in ("snapshot", "source", "identity", "output"):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    (backup if args.action == "backup" else restore)(args.snapshot, args.source, args.identity, args.output)
    print("Verified offline", args.action)
