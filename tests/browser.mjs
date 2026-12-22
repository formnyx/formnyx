import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const dir = mkdtempSync(resolve(".wrangler/test-"));
process.env.FORMNYX_TEST_STATE = dir;
execFileSync(
  process.execPath,
  [
    "node_modules/wrangler/bin/wrangler.js",
    "d1",
    "migrations",
    "apply",
    "DB",
    "--local",
    "--persist-to",
    dir,
  ],
  { stdio: "pipe" },
);
const port = 5273,
  base = "http://127.0.0.1:" + port;
const server = await createServer({
  server: { host: "127.0.0.1", port, strictPort: true },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || undefined,
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1366, height: 880 },
  });
  page.setDefaultTimeout(18000);
  page.on("pageerror", (e) => console.log("Page error", e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname);
  });
  const proof = readFileSync(".dev.vars", "utf8").match(
    /^BOOTSTRAP_SECRET=(.+)$/m,
  )[1];
  const password = randomBytes(24).toString("hex");
  const email = "owner@example.org";
  const click = async (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto(base);
  console.log(
    "Status",
    await (await fetch(base + "/api/v1/setup/status")).text(),
  );
  await page.getByLabel("Bootstrap secret").waitFor();
  await page.screenshot({ path: dir + "/setup.png" });
  await page.getByLabel("Bootstrap secret").fill(proof);
  await page.getByLabel("Your name").fill("Test Owner");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await click("Create workspace");
  await page.getByText("No forms yet").waitFor();
  console.log("Claim and login passed");
  await click("New form");
  await page.getByRole("button", { name: /Contact/ }).click();
  await click("Publish");
  await page.getByLabel("Hosted link", { exact: true }).waitFor();
  const hosted = await page
    .getByLabel("Hosted link", { exact: true })
    .inputValue();
  const endpoint = await page
    .getByLabel("POST endpoint", { exact: true })
    .inputValue();
  await page.screenshot({ path: dir + "/studio.png" });
  const publicPage = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  await publicPage.goto(hosted);
  await publicPage.getByLabel("Full name").fill("Test sender");
  await publicPage.getByLabel("Email address").fill("sender@example.org");
  await publicPage.getByLabel("Message").fill("Hello from the browser");
  await publicPage.getByRole("button").click();
  await publicPage.getByText("Thank you").waitFor();
  console.log("No-JS mobile submission passed");
  const data = { name: "Retry", email: "retry@example.org", message: "Hello" };
  const key = crypto.randomUUID();
  const send = (payload = data) =>
    fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": key },
      body: JSON.stringify(payload),
    });
  const results = await Promise.all(Array.from({ length: 20 }, () => send()));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status === 200).length, 19);
  const ids = new Set(
    await Promise.all(results.map(async (r) => (await r.json()).id)),
  );
  assert.equal(ids.size, 1);
  assert.equal((await send({ ...data, name: "Conflict" })).status, 409);
  console.log("20 concurrent retries and conflict passed");
  await click("Forms");
  await click("Inbox");
  await page.locator(".entry").getByText("Retry", { exact: true }).click();
  page.on("dialog", (d) => d.accept());
  await click("Move to trash");
  await page
    .locator(".entry")
    .getByText("Retry", { exact: true })
    .waitFor({ state: "hidden" });
  assert.equal((await send()).status, 410);
  await page.getByLabel("View", { exact: true }).selectOption("trash");
  await page.locator(".entry").getByText("Retry", { exact: true }).click();
  await click("Restore response");
  await page
    .locator(".entry")
    .getByText("Retry", { exact: true })
    .waitFor({ state: "hidden" });
  assert.equal((await send()).status, 200);
  console.log("Trash, tombstone and restore passed");
  const ctx = page.context().request;
  const path = base + "/api/v1";
  const request = (uri, data) =>
    ctx.post(path + uri, { headers: { Origin: base }, data });
  const project = (await (await ctx.get(path + "/me")).json()).projects[0].id;
  const invite = await (
    await request("/projects/" + project + "/members", { role: "viewer" })
  ).json();
  const token = invite.link.split("#")[1];
  const other = await browser.newContext();
  const post = (uri, data) =>
    other.request.post(path + uri, { headers: { Origin: base }, data });
  const member = { email: "viewer@example.org", password };
  assert.equal(
    (await post("/auth/join", { ...member, proof: token })).status(),
    201,
  );
  assert.equal((await post("/auth/login", member)).status(), 200);
  assert.equal((await post("/invitations/accept", { token })).status(), 200);
  const viewer = await (await other.request.get(path + "/me")).json();
  const projectPath = "/projects/" + project;
  assert.equal(
    (await other.request.get(path + projectPath + "/export")).status(),
    404,
  );
  assert.equal(
    (
      await (
        await other.request.get(path + projectPath + "/submissions")
      ).json()
    ).items.length,
    2,
  );
  assert.equal(
    (
      await ctx.delete(path + projectPath + "/members/" + viewer.user, {
        headers: { Origin: base },
      })
    ).status(),
    200,
  );
  assert.equal(
    (
      await (
        await other.request.get(path + projectPath + "/submissions")
      ).json()
    ).items.length,
    0,
  );
  console.log("Viewer export denial and immediate revocation passed");
} finally {
  await browser?.close();
  await server.close();
  console.log("Disposable state and screenshots:", dir);
}
