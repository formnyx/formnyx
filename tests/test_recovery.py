import contextlib
import json
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import unittest
from uuid import uuid4

from tools.recovery import Source, FIELDS, create, verify, encrypt


class Fixture(Source):
    """A deliberately small source, including an old auto-assignment and deleted response."""
    def __init__(self):
        super().__init__("https://trial.example.org")
        self.closed = False
        self.started = False
        self.pages = 10
        self.schema_version = 14
        self.grant = dict(exportId=str(uuid4()), installationId=uuid4().hex, token="local")
        self.rows = {table: [] for table in FIELDS}
        org, project, form, version, response = [str(uuid4()) for _ in range(5)]
        self.rows["orgs"] = [dict(id=org, name="Workspace")]
        self.rows["projects"] = [dict(id=project,org=org,name="Team")]
        config = json.dumps({"autoAssign": "owner"})
        self.rows["forms"] = [dict(id=form, project=project, public="public", name="Form",
                                  draft=config, rev=2, status="active", version=version, created=1)]
        self.rows["versions"] = [dict(id=version, form=form, config=config, created=1)]
        self.rows["submissions"] = [dict(id=response, project=project, form=form, version=version,
            test=0, payload='{"message":"Hello"}',created=2,status="new",unread=1,assignee="owner",
            rev=1,deleted=3,purge_after=8640000000000,tags="[]")]
        self.rows["user"] = [dict(id="owner", name="Example", email="test@example.org")]
        self.rows["members"] = [dict(user="owner", project=project, role="owner")]

    def call(self, path, body=None):
        if path == "kit/end":
            self.closed = True
        if path == "settings/kit/estimate":
            return dict(pages=self.pages, durationMs=1800000)
        if path == "settings/kit/start":
            self.started = True
            return self.grant
        if path == "kit/manifest":
            return dict(schemaVersion=self.schema_version,applicationVersion=getattr(self, "application_version", "0.1.0"),started=1000,
                        exportId=self.grant["exportId"],installationId=self.grant["installationId"],counts={k:len(v) for k,v in self.rows.items()})
        if path.startswith("kit/page"):
            rows = self.rows[path.split("/")[2].split("?")[0]]
            return dict(exportId=self.grant["exportId"],items=[dict(r,cursor=1) for r in rows])
        return {}


class Recovery(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.source = Fixture()

    def test_schema_projection(self):
        # Require an explicit recovery decision for every new table and field.
        excluded = {
            "installation", "kit_freeze", "formnyx_setup",  # new installation
            "session", "account", "verification", "invites", "recovery", "email_confirmations",
            "vault_devices", "vault_changes", "vault_state",  # pair again, rebuild mirror
            "dedupe", "events", "ai_budget", "attachments", "daily_views", "digests", "file_budget", "file_cleanup",  # never resume stale side effects
        }
        omitted = {
            "user": {"image", "updatedAt", "createdAt", "emailVerified"},
            "destinations": {"secret","recipient_key","routing_rev","digest_owner","forms_json","nickname"},
            "deliveries": {"lease", "due", "fence", "diagnostic", "provider_key", "mail_status", "mail_at"},
        }
        root = Path(__file__).resolve().parents[1]
        with contextlib.closing(sqlite3.connect(":memory:")) as db:
            for migration in sorted((root / "migrations").glob("*.sql")):
                db.executescript(migration.read_text(encoding="utf8"))
            tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            self.assertEqual(tables, set(FIELDS) | excluded)
            for name, projection in FIELDS.items():
                actual = {row[1] for row in db.execute(f'PRAGMA table_info("{name}")')}
                self.assertEqual(set(projection.split(",")), actual - omitted.get(name, set()), name)

    @unittest.skipUnless(shutil.which("age") and shutil.which("age-keygen"), "Requires age v1.4.0")
    def test_previous_archive_still_restores(self):
        key = self.folder / "old-key"
        subprocess.run(["age-keygen", "-o", str(key)], check=True, capture_output=True)
        for version in range(8, 14):
            with self.subTest(version=version):
                self.source = Fixture()
                self.source.schema_version = version
                archive = self.folder / f"v{version}.age"
                target = self.folder / f"restored-{version}.sqlite"
                create(self.source, "test", "", archive, key)
                verify(archive, key, self.folder, target)
                with contextlib.closing(sqlite3.connect(target)) as db:
                    for table in ("versions", "submissions", "forms"):
                        self.assertEqual(db.execute(f"SELECT id FROM {table}").fetchall(),
                                         [(item["id"],) for item in self.source.rows[table]])
                    self.assertEqual(db.execute("SELECT public,status FROM forms").fetchone(), ("public","paused"))
                    self.assertEqual(json.loads(db.execute("SELECT data FROM historical WHERE kind='members'").fetchone()[0]),
                                     self.source.rows["members"][0])
                    for table in ("session","members","events","deliveries","destinations","account"):
                        self.assertEqual(db.execute(f"SELECT count(*) FROM {table}").fetchone(), (0,))
                    self.assertEqual(db.execute("PRAGMA integrity_check").fetchone(), ("ok",))

    @unittest.skipUnless(shutil.which("age") and shutil.which("age-keygen"), "Requires age")
    def test_populated_v12_export_before_upgrade(self):
        migrations = sorted((Path(__file__).resolve().parents[1] / "migrations").glob("*.sql"))
        key, archive, target = [self.folder / name for name in ("owner.key", "before.age", "restore.sqlite")]
        subprocess.run(["age-keygen", "-o", str(key)], check=True, capture_output=True)
        org, project, form, version, destination, receipt = [str(uuid4()) for _ in range(6)]
        with contextlib.closing(sqlite3.connect(":memory:")) as db:
            db.row_factory = sqlite3.Row
            for migration in migrations[:12]:
                db.executescript(migration.read_text(encoding="utf8"))
            db.execute("INSERT INTO orgs VALUES(?,'Org')", (org,))
            db.execute("INSERT INTO projects VALUES(?,?,'Project')", (project, org))
            db.execute("INSERT INTO user VALUES ('owner','Test','owner@example.org',1,NULL,0,0)")
            db.execute("INSERT INTO members VALUES (?,'owner','owner')", (project,))
            db.execute("INSERT INTO forms(id,project,public,name,draft,created) VALUES (?,?,'same-link','Contact','{}',0)", (form, project))
            db.execute("INSERT INTO versions VALUES (?,?,'{}',0)", (version, form))
            db.execute("UPDATE forms SET status='active',version=?", (version,))
            db.execute("INSERT INTO destinations VALUES (?,?,'email','fixture','active',0,0)", (destination, project))
            db.execute("INSERT INTO submissions(id,project,form,version,test,payload,created) VALUES (?,?,?,?,0,'{}',1)",
                       (receipt, project, form, version))
            def capture():
                return {name: [dict(r) for r in db.execute(f"SELECT {fields} FROM {name}")] for name, fields in FIELDS.items()}
            self.source.rows = capture()
            self.source.schema_version = 12
            self.assertEqual(self.source.rows["deliveries"][0]["state"], "pending")
            create(self.source, "test", "", archive, key)
            verify(archive, key, self.folder, target)
            db.executescript(migrations[12].read_text(encoding="utf8"))
            self.assertEqual(capture(), self.source.rows)
        with contextlib.closing(sqlite3.connect(target)) as restored:
            self.assertEqual(restored.execute("SELECT public,status FROM forms").fetchone(), ("same-link", "paused"))
            self.assertEqual(restored.execute("SELECT id FROM submissions").fetchone(), (receipt,))
            self.assertEqual(restored.execute("SELECT count(*) FROM deliveries").fetchone(), (0,))
            for kind in ("members", "deliveries"):
                data, = restored.execute("SELECT data FROM historical WHERE kind=?", (kind,)).fetchone()
                self.assertEqual(json.loads(data), self.source.rows[kind][0])

    def test_unknown_schema_releases_freeze(self):
        self.source.schema_version = 15
        with self.assertRaises(ValueError):
            self.source.snapshot(self.folder, "test", "")
        self.assertTrue(self.source.closed)

    def test_large_capture_never_freezes(self):
        self.source.pages = 20000
        with self.assertRaisesRegex(ValueError, "Intake remains open"):
            self.source.snapshot(self.folder, "test", "")
        self.assertFalse(self.source.started)

    def test_reject_extra_secret_and_unfreeze(self):
        self.source.rows["user"][0]["password"] = "forbidden"
        with self.assertRaises(ValueError):
            self.source.snapshot(self.folder, "test", "")
        self.assertTrue(self.source.closed)

    @unittest.skipUnless(shutil.which("age") and shutil.which("age-keygen"), "Requires age v1.4.0")
    def test_encrypted_round_trip(self):
        f = self.folder
        key, wrong, kit, db = [f / name for name in ("key", "wrong", "backup.age", "restored.sqlite")]
        for identity in (key, wrong):
            subprocess.run(["age-keygen", "-o", str(identity)], check=True, capture_output=True)
        self.source.application_version = "9.9.9"
        with self.assertRaises(ValueError):
            create(self.source, "test", "", kit, key)
        self.assertFalse(kit.exists())
        self.source.application_version = "1.0.0"
        manifest = create(self.source, "test", "", kit, key)
        self.assertEqual(manifest["applicationVersion"], "1.0.0")
        self.assertTrue(self.source.closed)
        verify(kit, key, f, db)
        with contextlib.closing(sqlite3.connect(db)) as con:
            self.assertEqual(con.execute("SELECT status FROM forms").fetchone(), ("paused",))
            self.assertEqual(con.execute("SELECT deleted,test FROM submissions").fetchone(), (3,0))
            self.assertEqual(con.execute("SELECT count(*) FROM events").fetchone(), (0,))
            self.assertEqual(con.execute("SELECT count(*) FROM user").fetchone(), (0,))
            self.assertEqual(con.execute("SELECT maintenance FROM installation").fetchone(), (1,))
        with self.assertRaises(FileExistsError):
            verify(kit, key, f, db)
        with self.assertRaises(ValueError):
            verify(kit, wrong, f)
        self.source.snapshot(f, "test", "")
        (f/"orgs.jsonl").write_text("{}\n", encoding="utf8")
        encrypt(f, key, f/"corrupt.age")
        with self.assertRaises(ValueError):
            verify(f/"corrupt.age", key, f)
