"""Offline only. Rehearse on an in-memory copy of a restored SQLite backup."""
import argparse
import contextlib
import getpass
import hashlib
import hmac
from pathlib import Path
import re
import sqlite3


def rehearse(backup, old, new, master):
    for origin in (old, new):
        if not re.fullmatch(r"https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", origin) or len(origin) > 261:
            raise ValueError("Use a canonical HTTPS DNS origin without a port or path")
    if old == new:
        raise ValueError("Expected different origins")
    with contextlib.closing(sqlite3.connect(":memory:")) as db:
        with contextlib.closing(sqlite3.connect(Path(backup).resolve().as_uri() + "?mode=ro", uri=True)) as src:
            src.backup(db)
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        row = db.execute("SELECT instance,key_check FROM installation WHERE id=1 AND owner IS NOT NULL AND origin=? AND maintenance=0", (old,)).fetchone()
        if not row or not hmac.compare_digest(hashlib.sha256(f"key/{row[0]}/{master}".encode()).hexdigest(), row[1] or ""):
            raise ValueError("Installation, original host, maintenance or key mismatch")
        if db.execute("""SELECT EXISTS(SELECT 1 FROM kit_freeze)
                       OR EXISTS(SELECT 1 FROM deliveries WHERE state='sending')
                       OR EXISTS(SELECT 1 FROM destinations WHERE state='testing')""").fetchone()[0]:
            raise ValueError("Resolve active backup or in-flight work first")
        with db:
            db.execute("UPDATE installation SET maintenance=1 WHERE id=1")
            count = db.execute("DELETE FROM session").rowcount
            for before, after in [(old, new), (new, old)]:
                if db.execute("UPDATE installation SET origin=? WHERE id=1 AND maintenance=1 AND origin=?", (after, before)).rowcount != 1:
                    raise ValueError("Origin changed unexpectedly")
                if db.execute("SELECT origin FROM installation WHERE id=1").fetchone() != (after,):
                    raise ValueError("Origin verification failed")
            db.execute("UPDATE installation SET maintenance=0 WHERE id=1")
            if db.execute("PRAGMA foreign_key_check").fetchone() or db.execute("SELECT 1 FROM session").fetchone():
                raise ValueError("Integrity or session check failed")
        return count


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backup")
    parser.add_argument("old")
    parser.add_argument("new")
    args = parser.parse_args()
    try:
        sessions = rehearse(args.backup, args.old, args.new, getpass.getpass("Original APP_MASTER_KEY: "))
    except (ValueError, sqlite3.Error) as error:
        parser.error(str(error))
    print(f"Dry run only. Forward and reverse pins checked. Would invalidate {sessions} sessions. Verify DNS and application separately.")
