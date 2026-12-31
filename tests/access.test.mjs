import test from "node:test";
import assert from "node:assert/strict";
import { linkedUser } from "../worker/access.ts";
test("Access requires native context, explicit account, audience and unique binding", async () => {
  const now = 1000000,
    users = [{ user: "owner", uuid: "abc" }],
    cfg = JSON.stringify({ audience: "app", account: "team", users });
  const context = (props = {}) => ({
    aud: "app",
    getIdentity: async () => ({
      user_uuid: "abc",
      account_id: "team",
      email: "owner@example.org",
      iat: 999,
      ...props,
    }),
  });
  for (const ctx of [
    undefined,
    { ...context(), aud: "other" },
    context({ user_uuid: "xyz" }),
    context({ account_id: "different" }),
    context({ iat: 1100 }),
  ])
    assert.equal(await linkedUser(cfg, ctx, now), undefined);
  assert.deepEqual(await linkedUser(cfg, context(), now), {
    id: "owner",
    fresh: true,
  });
  assert.deepEqual(await linkedUser(cfg, context({ iat: 400 }), now), {
    id: "owner",
    fresh: false,
  });
  assert.equal(
    await linkedUser(
      JSON.stringify({
        audience: "app",
        account: "team",
        users: users.concat(users),
      }),
      context(),
      now,
    ),
    undefined,
  );
});
