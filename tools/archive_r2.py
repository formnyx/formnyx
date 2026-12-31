"""Verify an encrypted Formnyx archive, store it under its content hash and verify the downloaded bytes."""
import argparse
import hashlib
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from recovery import verify


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def transfer(archive, identity, bucket, remote=False, run=subprocess.run):
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,61}[a-z0-9]", bucket):
        raise ValueError("Invalid bucket name")
    cli = Path(__file__).resolve().parents[1] / "node_modules/wrangler/bin/wrangler.js"
    with TemporaryDirectory(dir=archive.parent) as temp:
        root = Path(temp).resolve()
        source, downloaded = root / "verified.age", root / "download.age"
        shutil.copyfile(archive, source)
        verify(source, identity.resolve(), root)
        checksum = digest(source)
        key = f"{bucket}/formnyx/{checksum}.age"
        for action, path in [("put", source), ("get", downloaded)]:
            run(["node", str(cli), "r2", "object", action, key, "--file", str(path),
                 "--remote" if remote else "--local"], check=True, timeout=240)
        if digest(downloaded) != checksum:
            raise ValueError("Stored copy failed verification. Keep the local archive.")
        return key


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("identity", type=Path)
    parser.add_argument("bucket")
    parser.add_argument("--remote", action="store_true", help="Use a private, billable R2 bucket instead of local emulation")
    args = parser.parse_args()
    print("Verified", transfer(args.archive, args.identity, args.bucket, args.remote))
