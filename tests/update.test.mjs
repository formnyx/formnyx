import test from "node:test";
import assert from "node:assert/strict";
import { newer, destination } from "../shared/update.ts";
import { createServer } from "vite";
test("Updates only accept newer stable versions and installation credentials", () => {
  assert.ok(newer("1.10.0", "1.9.9"));
  for (const v of ["0.1.0", "0.0.9", "0.2.0-beta", "1.00.0", "bad"])
    assert.equal(newer(v), false);
  const secret = "github_pat_" + "x".repeat(30);
  assert.equal(destination("example/site:" + secret).repo, "example/site");
  for (const name of [
    "formnyx/formnyx",
    "Formnyx/Formnyx",
    "a/..",
    "a/b/c",
    "https://example.org",
  ])
    assert.equal(destination(name + ":" + secret), null);
});
test("Only a verified release can dispatch, without sending credentials to upstream", async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { check, dispatch } = await server.ssrLoadModule("/worker/updates.ts");
  const target = { repo: "example/site", token: "dummy" };
  const status = await check(target.repo, async (url, opts) => {
    assert.equal(opts.headers.Authorization, undefined);
    return Response.json(
      url.endsWith("/latest")
        ? { tag_name: "v9.0.0", draft: false, prerelease: false }
        : { sha: "a".repeat(40) },
    );
  });
  const blocked = (location) => async (url, opts) => {
    assert.equal(opts.headers.Authorization, undefined);
    if (url.includes("api.github.com"))
      return new Response(null, { status: 429 });
    assert.equal(url, "https://github.com/formnyx/formnyx/releases/latest");
    assert.equal(opts.redirect, "manual");
    return new Response(null, { status: 302, headers: { location } });
  };
  const releases = "https://github.com/formnyx/formnyx/releases";
  const empty = await check(target.repo, blocked(releases));
  assert.equal(empty.latest, null);
  assert.equal(empty.repo, target.repo);
  const listed = await check(target.repo, blocked(releases + "/tag/v9.0.0"));
  assert.equal(listed.latest, "9.0.0");
  assert.equal(listed.available, false);
  await assert.rejects(
    dispatch(target, listed, { version: "9.0.0", revision: null }, async () => {
      throw Error("Unexpected dispatch");
    }),
  );
  for (const url of [
    "https://example.org/releases",
    "/login",
    releases + "/tag/v9.0.0-beta",
    releases + "/tag/v09.0.0",
  ])
    await assert.rejects(check(null, blocked(url)));
  let calls = 0;
  const post = async (url, opts) => {
    calls++;
    assert.equal(
      url,
      "https://api.github.com/repos/example/site/actions/workflows/formnyx-update.yml/dispatches",
    );
    assert.equal(opts.headers.Authorization, "Bearer dummy");
    assert.equal(opts.redirect, "error");
    return new Response(null, { status: 204 });
  };
  await assert.rejects(
    dispatch(
      target,
      status,
      { version: "9.0.0", revision: "b".repeat(40) },
      post,
    ),
  );
  assert.equal(calls, 0);
  await dispatch(
    target,
    status,
    { version: "9.0.0", revision: status.revision },
    post,
  );
  assert.equal(calls, 1);
  assert.equal(
    (await check(null, async () => new Response(null, { status: 404 })))
      .available,
    false,
  );
  await assert.rejects(
    check(null, async () => new Response(null, { status: 403 })),
  );
});
