import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createServer } from "vite";
test("optional owner, scoped inbox, files, request counts and AI run on isolated bindings", async (t) => {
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
    .filter((f) => f.endsWith(".sql"))
    .sort())
    db.exec(readFileSync("migrations/" + f, "utf8"));
  const dbapi = {
    prepare(text) {
      const q = db.prepare(text);
      const bind = (...args) => ({
        bind,
        first: async () => q.get(...args),
        all: async () => ({ results: q.all(...args) }),
        run: async () => ({ meta: q.run(...args) }),
      });
      return bind();
    },
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = [];
        for (const s of statements) results.push(await s.run());
        db.exec("COMMIT");
        return results;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
  const origin = "https://forms.example.org",
    owner = {
      user: "operator-id",
      uuid: "uuid1",
      createEmail: "owner@example.org",
    };
  const form = "a".repeat(22),
    files = new Map(),
    waiting = [];
  let prompts = 0;
  const env = {
    DB: dbapi,
    APP_MASTER_KEY: randomBytes(32).toString("base64url"),
    FORMNYX_ACCESS: JSON.stringify({
      account: "acct",
      audience: "aud",
      users: [owner],
      bootstrap: { owner: owner.user, origin },
    }),
    INGEST_RATE: { limit: async () => ({ success: true }) },
    COUNT_VIEWS: "true",
    JOBS: { sendBatch: async () => {} },
    AI_DAILY_REQUESTS: "1",
    AI: {
      run: async () => {
        prompts++;
        return { response: "Review this suggestion" };
      },
    },
    FILE_SCANNER: { fetch: async () => new Response(null, { status: 503 }) },
    ATTACHMENTS: {
      put: async (k, body, opts) =>
        files.set(k, {
          size: body.byteLength,
          arrayBuffer: async () => body,
          ...opts,
        }),
      get: async (k) => files.get(k),
    },
    UPLOAD_FORMS: form,
    TURNSTILE_FORMS: form,
    TURNSTILE_SITE_KEY: "test",
    TURNSTILE_SECRET: "fixture",
  };
  const identity = {
    account_id: "acct",
    user_uuid: owner.uuid,
    email: owner.createEmail,
    iat: Math.floor(Date.now() / 1000),
  };
  const ctx = {
    access: { aud: "aud", getIdentity: async () => identity },
    waitUntil: (p) => waiting.push(p),
  };
  const req = (url, body, context = ctx) =>
    app.request(
      origin + "/api/v1" + url,
      body
        ? {
            method: "POST",
            headers: { origin, "content-type": "application/json" },
            body: JSON.stringify(body),
          }
        : {},
      env,
      context,
    );
  assert.equal((await req("/setup/status", null, {})).status, 403);
  assert.equal(
    (await (await req("/setup/status")).json()).accessSetup,
    "owner",
  );
  assert.equal((await req("/access/register", {})).status, 201);
  const me = await (await req("/me")).json();
  assert.equal(me.owner, true);
  assert.equal(me.projects.length, 1);
  const originalPolicy = env.FORMNYX_ACCESS;
  identity.user_uuid = "replacement";
  assert.equal((await req("/me")).status, 403);
  env.FORMNYX_ACCESS = JSON.stringify({
    account: "acct",
    audience: "aud",
    users: [{ user: owner.user, uuid: identity.user_uuid }],
  });
  assert.deepEqual((await (await req("/me")).json()).projects, me.projects);
  identity.user_uuid = owner.uuid;
  assert.equal((await req("/me")).status, 403);
  env.FORMNYX_ACCESS = originalPolicy;
  const p = me.projects[0].id;
  assert.equal((await req("/auth/login", {})).status, 403);
  assert.equal((await req("/me", null, {})).status, 403);
  const cfg = {
    name: "Contact",
    hosted: true,
    embed: true,
    origins: [],
    fields: [{ key: "name", type: "text", label: "Name", required: true }],
    theme: "light",
    submit: "Submit",
    description: "",
    success: "Saved",
    strict: true,
  };
  db.prepare(
    "INSERT INTO forms(id,project,public,name,draft,created) VALUES ('f',?,?,'Contact','{}',0)",
  ).run(p, form);
  db.prepare("INSERT INTO versions VALUES ('v','f',?,0)").run(
    JSON.stringify(cfg),
  );
  db.exec("UPDATE forms SET version='v',status='active'");
  const html = await app.request(origin + "/s/" + form, {}, env, ctx);
  assert.equal(html.status, 200);
  assert.match(await html.text(), /cf-turnstile/);
  await Promise.all(waiting);
  assert.equal(
    (await (await req("/projects/" + p + "/views")).json()).items[0].views,
    1,
  );
  const post = (token, bytes) => {
    const body = new FormData();
    body.set("name", "Example");
    body.set("_form_nonce", "abcdefghijklmnop");
    if (token) body.set("cf-turnstile-response", token);
    body.set("_form_file", new File([bytes], "a.pdf"));
    return app.request(
      origin + "/f/" + form,
      { method: "POST", body, headers: { accept: "application/json" } },
      env,
      ctx,
    );
  };
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.match(String(url), /siteverify$/);
    return Response.json({
      success: true,
      hostname: "forms.example.org",
      action: "form_" + form,
    });
  });
  assert.equal((await post("", "%PDF-hello")).status, 422);
  assert.equal((await post("token", "invalid")).status, 422);
  assert.equal(
    (await post("token", "%PDF-" + "a".repeat(1048576))).status,
    422,
  );
  const response = await post("token", "%PDF-hello");
  assert.equal(response.status, 201);
  const { id } = await response.json();
  assert.equal((await post("token", "%PDF-hello")).status, 200);
  assert.equal((await post("token", "%PDF-other")).status, 409);
  assert.equal(files.size, 1);
  const file = "/submissions/" + id + "/file";
  assert.equal((await req(file)).status, 423);
  const scanner = env.FILE_SCANNER;
  delete env.FILE_SCANNER;
  assert.equal((await req(file)).status, 423);
  env.FILE_SCANNER = scanner;
  scanner.fetch = async () =>
    new Response(null, { headers: { "X-Clean-SHA256": "wrong" } });
  assert.equal((await req(file)).status, 423);
  scanner.fetch = async (_, init) =>
    new Response(null, {
      headers: {
        "X-Clean-SHA256": (await import("node:crypto"))
          .createHash("sha256")
          .update(new Uint8Array(init.body))
          .digest("hex"),
      },
    });
  assert.equal(await (await req(file)).text(), "%PDF-hello");
  const ai = "/submissions/" + id + "/assist",
    params = { task: "summary", text: "Example", consent: true };
  assert.equal((await req(ai, { ...params, consent: false })).status, 422);
  assert.equal(prompts, 0);
  assert.equal((await req(ai, params)).status, 200);
  assert.equal((await req(ai, params)).status, 429);
  const stored = () =>
    db.prepare("SELECT * FROM submissions WHERE id=?").get(id);
  const before = stored();
  env.AI_DAILY_REQUESTS = "6";
  for (const task of ["tags", "translate", "reply", "classify"]) {
    const result = await req(ai, { ...params, task });
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), {
      suggestion: "Review this suggestion",
    });
  }
  assert.deepEqual(stored(), before);
  env.AI.run = async () => {
    prompts++;
    return {};
  };
  assert.equal((await req(ai, params)).status, 503);
  assert.deepEqual(stored(), before);
  assert.equal((await req(ai, params)).status, 429);
  const cleanScan = scanner.fetch;
  scanner.fetch = async (...args) => {
    db.exec("UPDATE members SET role='viewer'");
    return cleanScan(...args);
  };
  assert.equal((await req(file)).status, 404);
  assert.equal((await req(file)).status, 404);
  assert.equal((await req(ai, params)).status, 404);
  assert.equal(prompts, 6);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM file_cleanup").get().n, 0);
  db.prepare("DELETE FROM submissions WHERE id=?").run(id);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM file_cleanup").get().n, 1);
  env.ATTACHMENTS.delete = async (keys) => keys.forEach((k) => files.delete(k));
  const { cleanFiles } = await server.ssrLoadModule("/worker/files.ts");
  await cleanFiles(env, Date.now() + 1000);
  assert.equal(files.size, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM file_cleanup").get().n, 0);
  await Promise.all(waiting);
});
