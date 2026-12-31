import { receive } from "../worker/incoming.ts";
import test from "node:test";
import assert from "node:assert/strict";
test("inbound aliases isolate unverified text, reject loops and keep delivery keys stable", async () => {
  const routes = JSON.stringify({ "lead@example.org": "a".repeat(22) });
  let rejects = 0;
  const seen = [];
  const run = (overrides = {}) =>
    receive(
      {
        to: "lead@example.org",
        from: "a@example.net",
        headers: new Headers(),
        rawSize: 140,
        raw: new Response(
          "Message-ID: <a@test.example>\r\nSubject: Question\r\nContent-Type: text/plain\r\n\r\nHi",
        ).body,
        setReject: () => rejects++,
        ...overrides,
      },
      routes,
      async (form, key, body) => {
        seen.push({ form, key, body });
        return new Response(null, { status: 201 });
      },
    );
  await run();
  await run();
  await run({ to: "else@example.org" });
  await run({ rawSize: 70000 });
  await run({ headers: new Headers({ "Auto-Submitted": "auto-replied" }) });
  await run({ from: "lead@example.org" });
  assert.equal(rejects, 4);
  assert.equal(seen.length, 2);
  assert.deepEqual(seen[0], seen[1]);
  assert.equal(seen[0].body.message, "Hi");
});
