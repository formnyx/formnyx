import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "vite";
import { responseCsv } from "../shared/export.ts";

test("intake rejects unsupported tokens and reconciles storage failures by key", async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { app } = await server.ssrLoadModule("/worker/index.ts");
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const f of readdirSync("migrations")
    .filter((x) => x.endsWith(".sql"))
    .sort())
    db.exec(readFileSync("migrations/" + f, "utf8"));
  const origin = "https://forms.example.org";
  const id = "abcdefghijklmnopqrstuv";
  const config = {
    origins: ["https://site.example.org"],
    strict: true,
    fields: [
      { key: "date", type: "date", required: true },
      { key: "message", type: "text", required: true },
    ],
  };
  db.exec(
    "UPDATE installation SET origin='https://forms.example.org'; INSERT INTO orgs VALUES('o','Test'); INSERT INTO projects VALUES('p','o','Test');",
  );
  db.prepare(
    "INSERT INTO forms(id,project,public,name,draft,created) VALUES('f','p',?,'Test','{}',0)",
  ).run(id);
  db.prepare("INSERT INTO versions VALUES('v','f',?,0)").run(
    JSON.stringify(config),
  );
  db.exec("UPDATE forms SET version='v', status='active'");
  let fault = "";
  const env = {
    INGEST_RATE: { limit: async () => ({ success: true }) },
    DB: {
      prepare(text) {
        const sql = db.prepare(text);
        return {
          run: () => ({ meta: sql.run() }),
          bind: (...args) => ({
            first: () => sql.get(...args),
            run: () => ({ meta: sql.run(...args) }),
            all: async () => ({ results: sql.all(...args) }),
          }),
        };
      },
      batch(statements) {
        if (fault === "before") throw Error("fixture before write");
        db.exec("BEGIN");
        const results = statements.map((s) => s.run());
        db.exec("COMMIT");
        if (fault === "after") throw Error("fixture lost acknowledgement");
        return results;
      },
    },
  };
  const endpoint = origin + "/f/" + id;
  const seen = new Set();
  env.INGEST_RATE.limit = async ({ key }) => {
    const success = !seen.has(key);
    seen.add(key);
    return { success };
  };
  const preflight = () =>
    app.request(
      endpoint,
      { method: "OPTIONS", headers: { Origin: config.origins[0] } },
      env,
    );
  const pre = await preflight();
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("vary"), "Origin");
  assert.equal(pre.headers.get("access-control-max-age"), "600");
  assert.equal((await preflight()).status, 429);
  const view = () => app.request(origin + "/s/" + id, {}, env);
  assert.equal((await view()).status, 404); // hosting disabled
  assert.equal((await view()).status, 429);
  const body = { date: "2026-02-28", message: "2026-02-31\u0000tail" };
  const submit = (fields) =>
    app.request(
      endpoint,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: config.origins[0],
          "idempotency-key": "synthetic-key-0001",
        },
        body: JSON.stringify(fields),
      },
      env,
      { waitUntil() {} },
    );
  const rows = () => db.prepare("SELECT id,payload FROM submissions").all();
  const denied = await app.request(
    endpoint,
    { method: "POST", headers: { Origin: "https://other.example.org" } },
    env,
  );
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("vary"), "Origin");
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
  assert.equal((await submit(body)).status, 429);
  seen.clear();
  await preflight();
  await view();
  const challenge = await submit({ ...body, "cf-turnstile-response": "test" });
  assert.equal(challenge.status, 422);
  const limited = env.INGEST_RATE.limit;
  env.INGEST_RATE.limit = async () => ({ success: true });
  assert.equal(
    challenge.headers.get("access-control-allow-origin"),
    config.origins[0],
  );
  assert.equal((await submit({ ...body, date: "2026-02-31" })).status, 422);
  fault = "before";
  assert.equal((await submit(body)).status, 503);
  assert.equal(rows().length, 0);
  env.INGEST_RATE.limit = limited;
  seen.clear();
  await preflight();
  await view();
  assert.equal((await preflight()).status, 429);
  assert.equal((await view()).status, 429);
  fault = "after";
  const lost = await submit(body);
  assert.equal(lost.status, 200);
  fault = "";
  env.INGEST_RATE.limit = async () => ({ success: true });
  const replay = await submit(body);
  assert.equal(replay.status, 200);
  assert.equal(rows().length, 1);
  const [saved] = rows();
  assert.equal((await lost.json()).id, saved.id);
  assert.equal((await replay.json()).id, saved.id);
  const payload = JSON.parse(saved.payload);
  assert.deepEqual(payload, body);
  assert.ok(
    responseCsv([{ id: saved.id, created: 0, payload }]).includes(body.message),
  );
  const hosted = {
    ...config,
    hosted: true,
    embed: true,
    name: "Test",
    description: "",
    submit: "Send",
    success: "Thanks",
    theme: "light",
    fields: [],
  };
  const setConfig = (value) =>
    db
      .prepare("UPDATE versions SET config=? WHERE id='v'")
      .run(JSON.stringify(value));
  const page = async (path) => {
    const res = await app.request(origin + path + id, {}, env);
    assert.equal(res.status, 200);
    return res.headers;
  };
  setConfig(hosted);
  assert.match(
    (await page("/embed/")).get("content-security-policy"),
    /frame-ancestors https:$/,
  );
  assert.equal((await page("/s/")).get("x-robots-tag"), null);
  const { schema } = await server.ssrLoadModule("/shared/form.ts");
  const restricted = {
    ...hosted,
    autoAssign: null,
    discoverable: false,
    frameParents: ["https://Parent.example.org/"],
  };
  for (const bad of [
    "https://*.example.org",
    "https://example.org/path",
    "http://example.org",
    "https://example.org;",
  ])
    assert.equal(
      schema.safeParse({ ...restricted, frameParents: [bad] }).success,
      false,
    );
  setConfig(schema.parse(restricted));
  assert.ok(
    (await page("/embed/"))
      .get("content-security-policy")
      .endsWith("frame-ancestors https://parent.example.org"),
  );
  const standalone = await page("/s/");
  assert.match(standalone.get("x-robots-tag"), /noindex/);
  assert.match(
    standalone.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
  // The Vite development HTML fallback does not apply the built asset headers.
  const dashboard = await app.request(
    origin + "/app/inbox?project=p",
    {},
    {
      ...env,
      ASSETS: { fetch: async () => new Response("<html></html>") },
    },
  );
  assert.equal(dashboard.status, 200);
  assert.match(
    dashboard.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );

  // The scheduled recovery path must not clear an unrelated maintenance lock.
  const { finishKit } = await server.ssrLoadModule("/worker/kit.ts");
  const frozen = () =>
    db.prepare("SELECT maintenance FROM installation").get().maintenance;
  db.exec("UPDATE installation SET maintenance=1,owner='owner'");
  assert.equal(await finishKit(env), 0);
  assert.equal(frozen(), 1);
  db.prepare(
    "INSERT INTO kit_freeze VALUES ('fixture','digest',?,?, 'owner')",
  ).run(Date.now(), Date.now() + 60000);
  assert.equal(await finishKit(env), 0);
  assert.equal(frozen(), 1);
  db.exec("UPDATE kit_freeze SET expires=0");
  assert.equal(await finishKit(env), 1);
  assert.equal(frozen(), 0);
  assert.equal(await finishKit(env), 0);
  assert.equal(
    db
      .prepare("SELECT count(*) AS n FROM audit WHERE action='kit_expired'")
      .get().n,
    1,
  );
  assert.equal(rows().length, 1);
});
