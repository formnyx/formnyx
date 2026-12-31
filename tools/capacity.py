"""Local synthetic receipt and delivery model. No network, mail or customer data."""
import json
import sqlite3
from pathlib import Path
from uuid import UUID

ROOT = Path(__file__).resolve().parents[1]


def simulate(destinations, daily=100, days=180):
    db = sqlite3.connect(":memory:")
    db.execute("PRAGMA foreign_keys=ON")
    for migration in sorted((ROOT / "migrations").glob("*.sql")):
        db.executescript(migration.read_text(encoding="utf8"))
    db.executescript("""
        INSERT INTO orgs VALUES ('o','Synthetic');
        INSERT INTO projects VALUES ('p','o','Test');
        INSERT INTO forms(id,project,public,name,draft,created)
            VALUES ('f','p','public','Contact','{}',0);
        INSERT INTO versions VALUES ('v','f','{}',0);
        UPDATE forms SET version='v',status='active';
    """)
    db.executemany("INSERT INTO destinations(id,project,channel,secret,state,created) VALUES (?,'p',?,'mock','active',0)",
                   [(channel, channel) for channel in ('email', 'slack')[:destinations]])
    payload = json.dumps({"message": "x" * 1024})
    pages = db.execute("PRAGMA page_count").fetchone()[0]
    changes = db.total_changes
    ticks = 0
    for day in range(days):
        now = day * 86400000
        ids = [str(UUID(int=1 + day * daily + n)) for n in range(daily)]
        db.executemany("""INSERT INTO submissions(id,project,form,version,test,payload,created)
                          VALUES (?,'p','f','v',0,?,?)""", [(i, payload, now) for i in ids])
        # Migration 0006 creates delivery rows automatically.
        # Last day models missed direct wakes and cron for 24 hours. No new traffic during drain.
        if day == days - 1:
            now += 86400000
        while True:
            batch = db.execute("SELECT id FROM deliveries WHERE state='pending' AND due<=? ORDER BY due LIMIT 50", (now,)).fetchall()
            if not batch:
                break
            if day == days - 1:
                ticks += 1
            db.executemany("UPDATE deliveries SET state='sending',attempts=1 WHERE id=?", batch)
            db.executemany("UPDATE deliveries SET state='accepted',updated=? WHERE id=?", [(now, i) for i, in batch])
            now += 300000
    assert not db.execute("PRAGMA foreign_key_check").fetchall()
    messages = db.execute("SELECT count(*) FROM deliveries WHERE state='accepted'").fetchone()[0]
    assert messages == daily * days * destinations
    growth = (db.execute("PRAGMA page_count").fetchone()[0] - pages) * db.execute("PRAGMA page_size").fetchone()[0]
    result = dict(destinations=destinations, receipts=daily * days, sqlite_bytes_growth=growth,
                  sqlite_row_changes=db.total_changes - changes, simulated_messages=messages,
                  estimated_queue_operations_without_retries=messages * 3, recovery_ticks=ticks)
    db.close()
    return result


if __name__ == "__main__":
    for count in (0, 1, 2):
        print(json.dumps(simulate(count)))
