import test from "node:test";
import assert from "node:assert/strict";
import { policy, challenge } from "../worker/challenge.ts";
test("challenges are form-specific, fail closed and verify both host and action", async () => {
  const env = {
    TURNSTILE_FORMS: "abc, def",
    TURNSTILE_SITE_KEY: "site",
    TURNSTILE_SECRET: "test",
  };
  assert.equal(policy(env, "other", "example.org"), null);
  assert.equal(
    await challenge(
      policy({ ...env, TURNSTILE_SECRET: "" }, "abc", "example.org"),
      "x",
    ),
    "unavailable",
  );
  const p = policy(env, "abc", "example.org");
  const response = (overrides) => async () =>
    Response.json({
      action: "form_abc",
      hostname: "example.org",
      success: true,
      ...overrides,
    });
  for (const token of ["", "x".repeat(2049)])
    assert.equal(await challenge(p, token, response({})), "invalid");
  for (const data of [
    { action: "form_def" },
    { hostname: "elsewhere.org" },
    { success: false },
  ])
    assert.equal(await challenge(p, "token", response(data)), "invalid");
  assert.equal(
    await challenge(p, "token", async () => {
      throw Error();
    }),
    "unavailable",
  );
  assert.equal(await challenge(p, "token", response({})), "ok");
});
