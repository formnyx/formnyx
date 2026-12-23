import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "vite";

test("readiness agrees with setup, migrations and the claimed origin and key", async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { app } = await server.ssrLoadModule("/worker/index.ts");
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const key = () => randomBytes(32).toString("base64url");
  const env = {
    APP_MASTER_KEY: key(),
    DB: {
      prepare(text) {
        const sql = db.prepare(text);
        return {
          bind: () => ({ first: () => sql.get() }),
          run: () => sql.all(),
        };
      },
    },
  };
  const origin = "https://forms.example.org";
  async function check(ready) {
    const health = await app.request(origin + "/healthz", {}, env);
    assert.equal(health.status, ready ? 200 : 503);
    assert.deepEqual(await health.json(), { ready });
    const setup = await app.request(origin + "/api/v1/setup/status", {}, env);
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
  const { hash } = await server.ssrLoadModule("/worker/core.ts");
  const { instance } = db.prepare("SELECT instance FROM installation").get();
  db.prepare("UPDATE installation SET owner='owner',origin=?,key_check=?").run(
    origin,
    await hash("key/" + instance + "/" + master),
  );
  delete env.BOOTSTRAP_SECRET;
  await check(true);
  env.APP_MASTER_KEY = key();
  await check(false);
  env.APP_MASTER_KEY = master;
  db.exec("UPDATE installation SET origin='https://other.example.org'");
  await check(false);
});
