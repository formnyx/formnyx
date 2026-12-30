import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "vite";

test("readiness agrees with setup, migrations and the claimed origin and key", async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { app } = await server.ssrLoadModule("/worker/index.ts");
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const key = () => randomBytes(32).toString("base64url");
  const env = {
    APP_MASTER_KEY: key(),
    AUTH_RATE: { limit: async () => ({ success: true }) },
    DB: {
      prepare(text) {
        const sql = db.prepare(text);
        return {
          bind: (...params) => ({
            first: () => sql.get(...params),
            run: () => sql.run(...params),
          }),
          run: () => sql.all(),
        };
      },
    },
  };
  const origin = "https://forms.example.org";
  const logs = [];
  const logger = t.mock.method(console, "error", (line) =>
    logs.push(JSON.parse(line)),
  );
  try {
    const unavailable = await app.request(
      origin + "/api/v1/setup/status?private=fixture",
      {},
      {
        ...env,
        DB: {
          prepare() {
            throw new Error("D1_ERROR: no such table: private_fixture");
          },
        },
      },
    );
    const { error } = await unavailable.json();
    assert.equal(unavailable.status, 503);
    assert.equal(error.code, "SCHEMA_UNAVAILABLE");
    assert.equal(error.requestId, unavailable.headers.get("X-Request-Id"));
    assert.deepEqual(logs, [
      {
        requestId: error.requestId,
        operation: "api",
        status: 503,
        category: "runtime",
        code: "SCHEMA_UNAVAILABLE",
      },
    ]);
  } finally {
    logger.mock.restore();
  }
  async function check(ready, host = origin) {
    const health = await app.request(host + "/healthz", {}, env);
    assert.equal(health.status, ready ? 200 : 503);
    assert.deepEqual(await health.json(), { ready });
    const setup = await app.request(host + "/api/v1/setup/status", {}, env);
    assert.equal(setup.status, ready ? 200 : 503);
  }
  const apply = (name) => db.exec(readFileSync("migrations/" + name, "utf8"));
  const files = readdirSync("migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const latest = files.pop();
  files.forEach(apply);
  env.BOOTSTRAP_SECRET = key();
  await check(false);
  apply(latest);
  await check(true);
  delete env.BOOTSTRAP_SECRET;
  await check(false);
  env.BOOTSTRAP_SECRET = env.APP_MASTER_KEY;
  await check(false);
  env.BOOTSTRAP_SECRET = "invalid";
  await check(false);
  env.BOOTSTRAP_SECRET = key();
  const master = env.APP_MASTER_KEY;
  env.APP_MASTER_KEY = "invalid";
  await check(false);
  env.APP_MASTER_KEY = master;
  const code = () => db.prepare("SELECT code FROM formnyx_setup").get()?.code;
  const throttled = await app.request(
    origin + "/api/v1/auth/login",
    {
      method: "POST",
      headers: { origin },
    },
    { ...env, AUTH_RATE: { limit: async () => ({ success: false }) } },
  );
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers.get("retry-after"), "60");
  const failure = (await throttled.json()).error;
  assert.equal(failure.code, "RATE_LIMITED");
  assert.match(failure.message, /Wait one minute/);
  const status = async () => {
    const response = await app.request(
      origin + "/api/v1/setup/status",
      {},
      env,
    );
    assert.equal(response.headers.get("cache-control"), "no-store");
    return await response.json();
  };
  const denied = async (proof) => {
    const response = await app.request(
      origin + "/api/v1/setup/claim",
      {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({
          proof,
          email: "example@example.org",
          password: key(),
        }),
      },
      env,
    );
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, "INVALID_PROOF");
  };
  assert.equal((await status()).ownerCode, false);
  assert.equal(code(), undefined);
  delete env.BOOTSTRAP_SECRET;
  env.FORMNYX_SETUP_KEY = env.APP_MASTER_KEY;
  await check(false);
  env.FORMNYX_SETUP_KEY = key();
  const unclaimed = {
    claimed: false,
    staging: false,
    ownerCode: true,
    verified: false,
  };
  assert.deepEqual(await status(), unclaimed);
  const first = code();
  assert.match(first, /^[A-F0-9]{24}$/);
  assert.deepEqual(await status(), unclaimed);
  assert.equal(code(), first);
  const verify = (proof, host = origin) =>
    app.request(
      host + "/api/v1/setup/verify",
      {
        method: "POST",
        headers: { origin: host, "content-type": "application/json" },
        body: JSON.stringify({ proof }),
      },
      env,
    );
  env.OWNER_SETUP_PASSWORD = "short";
  assert.equal((await status()).invalidPasswordConfig, true);
  await denied(first);
  env.OWNER_SETUP_PASSWORD = key();
  assert.deepEqual(await status(), {
    claimed: false,
    staging: false,
    ownerCode: false,
    passwordSetup: true,
    invalidPasswordConfig: false,
  });
  await denied(first);
  assert.equal((await verify(first)).status, 403);
  delete env.OWNER_SETUP_PASSWORD;
  await denied(undefined);
  assert.equal((await verify("incorrect")).status, 403);
  assert.equal((await verify(first, "https://alias.example.org")).status, 403);
  const verified = await verify(first);
  assert.equal(verified.status, 200);
  const cookie = verified.headers.get("set-cookie");
  for (const attribute of [
    "__Host-formnyx-setup=",
    "HttpOnly",
    "Secure",
    "SameSite=Strict",
    "Path=/",
  ])
    assert.ok(cookie.includes(attribute));
  const checkCookie = async () =>
    (
      await app.request(
        origin + "/api/v1/setup/status",
        { headers: { Cookie: cookie.split(";")[0] } },
        env,
      )
    ).json();
  assert.deepEqual(await checkCookie(), { ...unclaimed, verified: true });
  env.FORMNYX_D1_ID = "12345678-1234-1234-1234-123456789abc";
  assert.equal(
    (await status()).studio,
    "https://dash.cloudflare.com/?to=/:account/workers/d1/databases/" +
      env.FORMNYX_D1_ID +
      "/studio",
  );
  delete env.FORMNYX_D1_ID;
  await denied(env.FORMNYX_SETUP_KEY);
  await denied(env.APP_MASTER_KEY);
  await denied("0".repeat(24));
  db.exec("UPDATE formnyx_setup SET expires_at=0");
  await denied(first);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(await status(), unclaimed);
  assert.notEqual(code(), first);
  assert.deepEqual(await checkCookie(), unclaimed);
  assert.equal((await verify(first)).status, 403);
  await denied(first);
  const { hash } = await server.ssrLoadModule("/worker/core.ts");
  const { instance } = db.prepare("SELECT instance FROM installation").get();
  db.prepare("UPDATE installation SET owner='owner',origin=?,key_check=?").run(
    origin,
    await hash("key/" + instance + "/" + master),
  );
  assert.equal(code(), undefined);
  assert.deepEqual(await status(), {
    claimed: true,
    staging: false,
    ownerCode: false,
  });
  assert.equal(code(), undefined);
  await denied(first);
  assert.equal((await verify(first)).status, 403);
  delete env.FORMNYX_SETUP_KEY;
  await check(true);
  env.APP_MASTER_KEY = key();
  await check(false);
  env.APP_MASTER_KEY = master;
  const { seal, unseal } = await server.ssrLoadModule("/worker/provider.ts");
  const destination = { id: "fixture", project: "test", channel: "email" };
  const target = {
    ...destination,
    secret: await seal(master, instance, destination, "fixture mailbox"),
  };
  const next = "https://other.example.org";
  db.prepare("UPDATE installation SET origin=?").run(next);
  await check(false);
  await check(true, next);
  assert.equal(await unseal(env, instance, target), "fixture mailbox");
  db.prepare("UPDATE installation SET origin=?").run(origin);
  await check(false, next);
  await check(true);
  assert.equal(await unseal(env, instance, target), "fixture mailbox");
});
