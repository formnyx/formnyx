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
        run: async () =>
          /^\s*SELECT/i.test(text)
            ? { results: q.all(...args) }
            : { meta: q.run(...args) },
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
  assert.equal((await req("/account/confirm", {})).status, 403);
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
  const labels = "/submissions/" + id + "/labels";
  db.prepare("INSERT INTO versions VALUES ('v2','f',?,1)").run(
    JSON.stringify({
      ...cfg,
      fields: [{ ...cfg.fields[0], label: "Renamed" }],
    }),
  );
  db.exec("UPDATE forms SET version='v2'");
  assert.deepEqual(await (await req(labels)).json(), {
    labels: { name: "Name" },
  });
  const lookup = async (q) =>
    (
      await (
        await req("/projects/" + p + "/submissions?q=" + encodeURIComponent(q))
      ).json()
    ).items;
  assert.equal((await lookup("name")).length, 0);
  assert.equal((await lookup("EXAMPLE")).length, 1);
  const extra = crypto.randomUUID();
  db.prepare(
    "INSERT INTO submissions(id,project,form,version,test,payload,created) VALUES (?,?,'f','v',0,?,?)",
  ).run(
    extra,
    p,
    JSON.stringify({
      custom: { hiddenKey: ['Café "yes"', "世界", "हैलो", "<img>"], ok: true },
    }),
    Date.now(),
  );
  for (const term of ['Café "yes"', "世界", "हैलो", "<img>", "true"])
    assert.equal((await lookup(term))[0].id, extra);
  assert.equal((await lookup("hiddenKey")).length, 0);
  db.prepare("UPDATE submissions SET deleted=?,purge_after=? WHERE id=?").run(
    Date.now(),
    Date.now() + 10000,
    extra,
  );
  assert.equal((await lookup("世界")).length, 0);
  db.prepare("DELETE FROM submissions WHERE id=?").run(extra);
  const transition = async (action, rev, f = "f") =>
    app.request(
      origin + "/api/v1/forms/" + f + "/" + action,
      { method: "POST", headers: { origin, "If-Match": '"' + rev + '"' } },
      env,
      ctx,
    );
  assert.equal((await transition("pause", 1)).status, 200);
  assert.equal((await transition("archive", 1)).status, 409);
  assert.equal((await transition("archive", 2)).status, 200);
  assert.equal(
    (await app.request(origin + "/s/" + form, {}, env, ctx)).status,
    404,
  );
  assert.equal((await transition("resume", 3)).status, 409);
  assert.equal((await transition("unarchive", 3)).status, 200);
  assert.equal(
    db.prepare("SELECT status FROM forms WHERE id='f'").get().status,
    "paused",
  );
  assert.equal((await transition("resume", 4)).status, 200);
  assert.equal((await transition("archive", 5)).status, 200);
  assert.equal(
    db.prepare("SELECT public FROM forms WHERE id='f'").get().public,
    form,
  );
  db.prepare(
    "INSERT INTO forms(id,project,public,name,draft,created) VALUES ('draft',?,'draftKey','Draft','{}',0)",
  ).run(p);
  assert.equal((await transition("archive", 1, "draft")).status, 200);
  assert.equal((await transition("unarchive", 2, "draft")).status, 200);
  assert.equal(
    db.prepare("SELECT status FROM forms WHERE id='draft'").get().status,
    "draft",
  );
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
  const generate = "/projects/" + p + "/generate-form",
    input = { prompt: "Make a contact page", consent: true };
  assert.equal((await req(generate, input)).status, 429);
  delete env.AI_DAILY_REQUESTS;
  assert.equal((await req(ai, params)).status, 404);
  assert.equal((await req(generate, input)).status, 429);
  env.AI_DAILY_REQUESTS = "0";
  assert.equal((await req(generate, input)).status, 409);
  env.AI_DAILY_REQUESTS = "10";
  assert.equal(
    (await req(generate, { ...input, image: "abcdefgh" })).status,
    422,
  );
  assert.equal((await req(generate, { ...input, consent: false })).status, 422);
  assert.equal((await req(generate, input)).status, 422);
  let modelInput, usedModel;
  env.AI.run = async (model, options) => {
    usedModel = model;
    modelInput = options;
    const content = JSON.stringify({
      ...cfg,
      fields: [
        ...cfg.fields,
        { label: "E-mail", type: "Email", required: "true" },
        { label: "Session", type: "dropdown", options: ["AM", "PM"] },
        { label: "Days", type: "checkboxes", options: ["Sat", "Sun"] },
        { label: "姓名", type: "text" },
      ],
      origins: ["https://example.org"],
      rules: [{}],
      autoAssign: "other",
    });
    return model.includes("granite")
      ? { choices: [{ message: { content }, finish_reason: "stop" }] }
      : { response: content };
  };
  // A new UTC day on the standard build enables drafts without enabling inbox AI.
  delete env.AI_DAILY_REQUESTS;
  db.prepare("UPDATE ai_budget SET day=day-1").run();
  for (const model of ["unknown", "vision"])
    assert.equal((await req(generate, { ...input, model })).status, 422);
  const generated = await (await req(generate, input)).json();
  assert.equal(db.prepare("SELECT uses FROM ai_budget").get().uses, 1);
  assert.equal((await req(ai, params)).status, 404);
  assert.equal(usedModel, "@cf/ibm-granite/granite-4.0-h-micro");
  assert.equal(modelInput.response_format.type, "json_schema");
  assert.equal(
    modelInput.response_format.json_schema.properties.fields.maxItems,
    15,
  );
  assert.ok(modelInput.messages);
  assert.equal(modelInput.max_tokens, 768);
  const alternate = await req(generate, { ...input, model: "mistral" });
  assert.deepEqual(await alternate.json(), generated);
  assert.equal(usedModel, "@cf/mistralai/mistral-small-3.1-24b-instruct");
  assert.equal(modelInput.max_tokens, 768);
  assert.equal(modelInput.guided_json.properties.fields.maxItems, 15);
  assert.equal(generated.embed, false);
  assert.deepEqual(generated.origins, []);
  assert.equal(generated.autoAssign, null);
  assert.equal(generated.rules, undefined);
  const bytes = [255, 216, 255, 0, 255, 217];
  assert.equal(
    (
      await req(generate, {
        ...input,
        image: Buffer.from(bytes).toString("base64"),
      })
    ).status,
    200,
  );
  assert.equal(usedModel, "@cf/meta/llama-3.2-11b-vision-instruct");
  assert.deepEqual(modelInput.image, bytes);
  assert.equal(modelInput.max_tokens, 1024);
  const count = () => db.prepare("SELECT COUNT(*) n FROM forms").get().n;
  const prior = count();
  env.AI.run = async () => ({
    choices: [
      {
        message: { content: JSON.stringify(generated) },
        finish_reason: "length",
      },
    ],
  });
  assert.equal((await req(generate, input)).status, 422);
  assert.equal(count(), prior);
  let calls = 0;
  env.AI.run = async () => {
    calls++;
    return {
      response: { ...cfg, fields: [{ label: "Password", type: "text" }] },
    };
  };
  assert.equal((await req(generate, input)).status, 422);
  assert.equal(calls, 1);
  assert.equal(count(), prior);
  const created = await req("/projects/" + p + "/forms", generated);
  assert.equal(created.status, 201);
  const draft = db
    .prepare("SELECT * FROM forms WHERE id=?")
    .get((await created.json()).id);
  assert.equal(draft.version, null);
  const publish = await app.request(
    origin + "/api/v1/forms/" + draft.id + "/publish",
    {
      method: "POST",
      headers: { origin, "If-Match": JSON.stringify(String(draft.rev)) },
    },
    env,
    ctx,
  );
  assert.equal(publish.status, 200);
  assert.equal(
    (await app.request(origin + "/s/" + draft.public, {}, env, ctx)).status,
    200,
  );
  const answers = {
    name: "Synthetic",
    e_mail: "test@example.org",
    session: "PM",
    days: ["Sat", "Sun"],
    field_5: "Test",
  };
  const send = async (target) =>
    app.request(
      origin + "/f/" + target,
      {
        method: "POST",
        headers: {
          origin: "https://external.example",
          "content-type": "application/json",
        },
        body: JSON.stringify(answers),
      },
      env,
      ctx,
    );
  const saved = await send(draft.public);
  assert.ok(saved.ok, await saved.text());
  const row = db
    .prepare("SELECT payload FROM submissions WHERE form=?")
    .get(draft.id);
  assert.deepEqual(JSON.parse(row.payload), answers);
  const missing = await send("missing");
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("Access-Control-Allow-Origin"), "*");
  const cleanScan = scanner.fetch;
  scanner.fetch = async (...args) => {
    db.exec("UPDATE members SET role='viewer'");
    return cleanScan(...args);
  };
  assert.equal((await req(file)).status, 404);
  assert.equal((await req(file)).status, 404);
  assert.equal((await req(ai, params)).status, 404);
  assert.equal((await req(generate, input)).status, 404);
  assert.equal(prompts, 7);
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
