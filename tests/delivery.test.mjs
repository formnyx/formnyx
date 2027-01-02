import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { deliver, wakeDeliveries } from "../worker/runner.ts";
import { recordMail } from "../worker/mail-events.ts";
import { seal } from "../worker/provider.ts";

test("notification jobs are atomic, scoped, fenced and recoverable", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const f of readdirSync("migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    db.exec(readFileSync("migrations/" + f, "utf8"));
  db.exec(`UPDATE installation SET instance='i';
 INSERT INTO orgs VALUES('org','Workspace');
 INSERT INTO projects VALUES('p','org','P'),('other','org','Other');
 INSERT INTO forms(id,project,public,name,draft,created) VALUES ('f','p','test','Form','{}',0);
 INSERT INTO versions VALUES('v','f','{}',0);`);
  let calls = 0;
  const sent = [];
  const env = {
    APP_MASTER_KEY: randomBytes(32).toString("base64url"),
    EMAIL_FROM: "form@example.org",
    EMAIL_TO: "test@example.org",
    EMAIL: {
      send: async () => {
        calls++;
        return { messageId: "ok" };
      },
    },
    JOBS: { sendBatch: async (rows) => sent.push(...rows) },
    DB: {
      prepare(q) {
        return {
          bind(...args) {
            const stmt = db.prepare(q);
            return {
              first: async () => stmt.get(...args),
              run: async () => ({ meta: stmt.run(...args) }),
              all: () => ({ results: stmt.all(...args) }),
            };
          },
        };
      },
      batch: async (stmts) => stmts.map((stmt) => stmt.all()),
    },
  };
  const key = await seal(
    env.APP_MASTER_KEY,
    "i",
    { id: "x", project: "p", channel: "email" },
    JSON.stringify([env.EMAIL_FROM, env.EMAIL_TO]),
  );
  db.prepare(
    "INSERT INTO destinations(id,project,channel,secret,state,created,tested) VALUES ('x','p','email',?,'active',0,0),('y','other','email','other','active',0,0)",
  ).run(key);
  const submit = (id, test = 0) =>
    db
      .prepare(
        "INSERT INTO submissions(id,project,form,version,test,payload,created) VALUES(?,'p','f','v',?,'{}',0)",
      )
      .run(id, test);
  const job = (id) =>
    db.prepare("SELECT * FROM deliveries WHERE submission=?").get(id);
  submit("test", 1);
  assert.equal(job("test"), undefined);
  db.exec("BEGIN");
  submit("rollback");
  db.exec("ROLLBACK");
  assert.equal(job("rollback"), undefined);
  submit("live");
  await wakeDeliveries(env, Date.now());
  assert.equal(sent.length, 1);
  assert.equal(job("live").destination, "x");
  const id = sent[0].body.deliveryId;
  await Promise.all([deliver(env, id), deliver(env, id)]);
  assert.equal(calls, 1);
  assert.equal(job("live").state, "accepted");
  const mail = {
    ...env,
    MAIL_EVENTS_ZONE: "zone",
    MAIL_EVENTS_DOMAIN: "example.org",
  };
  const event = (status, messageId = "ok") => ({
    type: "cf.email.sending.message." + status,
    source: { type: "email.sending", zoneId: "zone", domain: "example.org" },
    payload: {
      eventId: "event-" + status,
      messageId,
      terminal: status !== "deferred",
      delivery: { status },
    },
  });
  assert.equal(await recordMail(mail, event("delivered", "early"), 1), "retry");
  assert.equal(
    await recordMail(mail, event("delivered", "early"), 3),
    undefined,
  );
  await recordMail({ ...mail, MAIL_EVENTS_ZONE: "wrong" }, event("bounced"), 1);
  assert.equal(job("live").mail_status, null);
  await recordMail(mail, event("deferred"), 1);
  assert.equal(job("live").mail_status, "deferred");
  await recordMail(mail, event("delivered"), 1);
  const delivered = job("live");
  assert.equal(delivered.mail_status, "delivered");
  for (const status of ["delivered", "deferred", "bounced"])
    await recordMail(mail, event(status), 1);
  assert.deepEqual(job("live"), delivered);
  assert.equal(calls, 1);
  submit("trash");
  db.exec("UPDATE submissions SET deleted=1 WHERE id='trash'");
  await deliver(env, job("trash").id);
  assert.equal(job("trash").state, "cancelled");
  submit("stale");
  db.exec(
    "UPDATE deliveries SET state='sending',lease=0 WHERE submission='stale'",
  );
  await wakeDeliveries(env, Date.now());
  assert.equal(job("stale").state, "unknown");
  await deliver(env, job("stale").id);
  assert.equal(calls, 1);
  // A queue outage must not discard the durable outbox. Recovery is bounded
  // to 50 wake-ups per scheduled run, even with a backlog.
  for (let i = 0; i < 117; i++) submit("burst-" + i);
  const enqueue = env.JOBS.sendBatch;
  env.JOBS.sendBatch = async () => {
    throw Error("queue unavailable");
  };
  await assert.rejects(wakeDeliveries(env, Date.now()), /queue unavailable/);
  env.JOBS.sendBatch = enqueue;
  db.exec("UPDATE installation SET maintenance=1");
  sent.length = 0;
  await wakeDeliveries(env, Date.now());
  assert.equal(sent.length, 0);
  db.exec("UPDATE installation SET maintenance=0");
  for (const expected of [50, 50, 17, 0]) {
    sent.length = 0;
    await wakeDeliveries(env, Date.now());
    assert.equal(sent.length, expected);
    for (const { body } of sent) {
      await Promise.all([
        deliver(env, body.deliveryId),
        deliver(env, body.deliveryId),
      ]);
    }
  }
  assert.equal(calls, 118);
  assert.equal(
    db.prepare("SELECT count(*) n FROM deliveries WHERE state='accepted'").get()
      .n,
    118,
  );

  submit("limited");
  const limited = job("limited").id;
  env.EMAIL.send = async () => {
    throw Object.assign(new Error("throttled"), {
      code: "E_RATE_LIMIT_EXCEEDED",
    });
  };
  for (let attempt = 1; attempt <= 5; attempt++) {
    db.exec("UPDATE deliveries SET due=0 WHERE submission='limited'");
    await deliver(env, limited);
    const row = job("limited");
    assert.equal(row.attempts, attempt);
    assert.equal(row.state, attempt === 5 ? "failed" : "pending");
    if (attempt < 5) {
      assert.ok(row.due > Date.now());
      await deliver(env, limited);
      assert.equal(job("limited").attempts, attempt);
    }
  }
  submit("replaced");
  env.EMAIL.send = async () => {
    db.exec(
      "UPDATE deliveries SET fence='different' WHERE submission='replaced'",
    );
    return { messageId: "ok" };
  };
  await deliver(env, job("replaced").id);
  assert.equal(job("replaced").state, "sending");
  // Provider accepted, but the worker stopped before persisting the receipt.
  // Recreate the runner with the same durable storage and no in-process state.
  let accepted = 0;
  env.EMAIL.send = async () => {
    accepted++;
    return { messageId: "accepted" };
  };
  submit("restart");
  const restartId = job("restart").id;
  const prepare = env.DB.prepare;
  env.DB.prepare = (q) => {
    if (q.includes("UPDATE deliveries SET state=CASE WHEN ?='pending'")) {
      throw Error("stopped before receipt");
    }
    return prepare(q);
  };
  await assert.rejects(deliver(env, restartId), /stopped before receipt/);
  env.DB.prepare = prepare;
  assert.equal(accepted, 1);
  db.exec("UPDATE deliveries SET lease=0 WHERE submission='restart'");
  const restarted = await import("../worker/runner.ts?restart");
  await restarted.wakeDeliveries(env, Date.now());
  assert.equal(job("restart").state, "unknown");
  await Promise.all([
    restarted.deliver(env, restartId),
    deliver(env, restartId),
  ]);
  assert.equal(accepted, 1);
  const { weekly } = await import("../worker/digest.ts");
  const monday = Date.UTC(2026, 11, 28);
  let reports = 0;
  env.EMAIL.send = async (mail) => {
    assert.match(mail.subject, /Weekly/);
    reports++;
    return { messageId: "weekly" };
  };
  await weekly(env, monday);
  assert.equal(reports, 0);
  env.WEEKLY_PROJECTS = "p";
  await Promise.all([weekly(env, monday), weekly(env, monday)]);
  assert.equal(reports, 1);
  assert.equal(
    db.prepare("SELECT outcome FROM digests").get().outcome,
    "accepted",
  );
  await weekly(env, monday + 86400000);
  assert.equal(reports, 1);
  submit("disabled");
  db.exec("UPDATE destinations SET state='disabled' WHERE id='x'");
  assert.equal(job("disabled").state, "cancelled");
  await weekly(env, monday + 7 * 86400000);
  assert.equal(reports, 1);
});
