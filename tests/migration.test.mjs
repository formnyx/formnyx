import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

test("a populated schema 11 upgrade preserves 10,000 responses, job history and inbox pagination", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const files = readdirSync("migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const apply = (file) => db.exec(readFileSync("migrations/" + file, "utf8"));
  files.slice(0, 11).forEach(apply);
  db.exec(`INSERT INTO orgs VALUES('o','Workspace');
    INSERT INTO projects VALUES('p','o','Project');
    INSERT INTO forms(id,project,public,name,draft,created) VALUES('f','p','test','Form','{}',0);
    INSERT INTO versions VALUES('v','f','{}',0);
    INSERT INTO destinations VALUES('d','p','email','fixture','active',0,0);
    WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<10000)
    INSERT INTO submissions(id,project,form,version,test,payload,created)
      SELECT printf('%05d',i),'p','f','v',0,json_object('response',i),i/10 FROM n;
    UPDATE deliveries SET state='accepted' WHERE submission<'10000';`);
  const snapshot = () =>
    db
      .prepare(
        `SELECT count(*) n,sum(json_extract(s.payload,'$.response')) checksum,
    sum(d.state='pending') pending FROM submissions s JOIN deliveries d ON s.id=d.submission`,
      )
      .get();
  const before = snapshot();
  assert.equal(before.n, 10000);
  assert.equal(before.pending, 1);
  files.slice(11).forEach(apply);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(
    db.prepare("PRAGMA integrity_check").get().integrity_check,
    "ok",
  );
  const query = db.prepare(
    `SELECT id,created FROM submissions WHERE project='p' AND test=0 AND deleted IS NULL AND (created,id)<(?,?) ORDER BY created DESC,id DESC LIMIT 11`,
  );
  let cursor = { created: 1001, id: "" },
    expected = 10000;
  for (;;) {
    const rows = query.all(cursor.created, cursor.id);
    if (!rows.length) break;
    for (const row of rows) assert.equal(Number(row.id), expected--);
    cursor = rows.at(-1);
  }
  assert.equal(expected, 0);
});

test("schema 12 interrupted upgrade and retry preserve links, roles, pending jobs and later receipts", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const files = readdirSync("migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const sql = (i) => readFileSync("migrations/" + files[i], "utf8");
  for (let i = 0; i < 12; i++) db.exec(sql(i));
  db.exec(`INSERT INTO user VALUES ('u','Operator','operator@example.org',1,NULL,0,0);
 INSERT INTO orgs VALUES ('o','Org');
 INSERT INTO projects VALUES ('p','o','Project');
 INSERT INTO members VALUES ('p','u','operator');
 INSERT INTO forms(id,project,public,name,draft,created) VALUES ('f','p','unchanged-url','Form','{}',0);
 INSERT INTO versions VALUES ('v','f','{}',0);
 UPDATE forms SET version='v',status='active';
 INSERT INTO destinations VALUES('d','p','email','fixture','active',0,0);`);
  const submit = (id) =>
    db
      .prepare(
        "INSERT INTO submissions(id,project,form,version,test,payload,created) VALUES (?,'p','f','v',0,'{}',1)",
      )
      .run(id);
  submit("original");
  const snapshot = () =>
    db
      .prepare(
        "SELECT s.id,f.public,f.version,m.role,d.id job,d.state FROM submissions s JOIN forms f ON s.form=f.id JOIN members m ON s.project=m.project JOIN deliveries d ON d.submission=s.id ORDER BY s.id",
      )
      .all();
  const before = snapshot();
  assert.equal(before.length, 1);
  assert.equal(before[0].state, "pending");
  db.exec("BEGIN");
  assert.throws(
    () => db.exec(sql(12) + "; SELECT * FROM simulated_interrupt"),
    /simulated_interrupt/,
  );
  db.exec("ROLLBACK");
  assert.deepEqual(snapshot(), before);
  submit("recovered");
  const preRetry = snapshot();
  db.exec("BEGIN;" + sql(12) + ";COMMIT");
  assert.deepEqual(snapshot(), preRetry);
  submit("third");
  assert.deepEqual(
    snapshot().map((r) => r.id),
    ["original", "recovered", "third"],
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(
    db
      .prepare(
        "SELECT count(*) n FROM deliveries WHERE mail_status IS NOT NULL",
      )
      .get().n,
    0,
  );
});
