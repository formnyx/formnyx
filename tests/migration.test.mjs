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
