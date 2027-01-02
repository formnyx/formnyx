import { audit } from "./accessibility.mjs";
import { createServer as createClientSite } from "node:http";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, readdirSync, mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chromium, expect } from "@playwright/test";
import { createServer } from "vite";

import { tmpdir } from "node:os";
// Use a short per-run root so the local mail and SQLite paths also work on Windows.
const dir = mkdtempSync(resolve(tmpdir(), "formnyx-"));
process.env.FORMNYX_TEST_STATE = dir;
const mailDir = resolve(dir, "mail");
mkdirSync(mailDir);
process.env.TEMP = process.env.TMP = process.env.TMPDIR = mailDir;
// Miniflare finishes writing captured mail in waitUntil, after HTTP acceptance.
async function simulatedMessages(count) {
  const read = () =>
    readdirSync(mailDir, { recursive: true })
      .filter((name) => name.endsWith(".txt") && name.includes("email-text"))
      .map((name) => readFileSync(resolve(mailDir, name), "utf8"))
      .filter((text) => text.endsWith("."));
  await expect.poll(() => read().length, { timeout: 8000 }).toBe(count);
  return read();
}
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
const password = randomBytes(24).toString("hex");
const passwordSetup = process.argv.includes("--password-setup");
if (passwordSetup) process.env.FORMNYX_TEST_PASSWORD = password;
const port = passwordSetup ? 5273 : 5274,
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
  const localDb = readdirSync(dir, { recursive: true }).find((name) => {
    if (!name.endsWith(".sqlite")) return false;
    const db = new DatabaseSync(resolve(dir, name), { readOnly: true });
    try {
      return !!db
        .prepare("SELECT name FROM sqlite_master WHERE name='recovery'")
        .get();
    } finally {
      db.close();
    }
  });
  assert.ok(localDb);
  function privateSetupLink() {
    for (const name of readdirSync(dir, { recursive: true })) {
      if (!name.endsWith(".sqlite")) continue;
      const db = new DatabaseSync(resolve(dir, name), { readOnly: true });
      try {
        if (
          db
            .prepare(
              "SELECT name FROM sqlite_master WHERE name='formnyx_setup'",
            )
            .get()
        )
          return db.prepare("SELECT setup_link FROM formnyx_setup").get()
            ?.setup_link;
      } finally {
        db.close();
      }
    }
    throw Error("Missing local D1 setup table");
  }

  const email = passwordSetup ? "owner@formnyx.invalid" : "owner@example.org";
  const click = async (name) =>
    page.getByRole("button", { name, exact: true }).click();
  async function readiness(ready) {
    const response = await fetch(base + "/healthz");
    assert.equal(response.status, ready ? 200 : 503);
    assert.deepEqual(await response.json(), { ready });
  }
  await readiness(true);
  async function capture(name, mobile = false) {
    await audit(page, name);
    await page.screenshot({ path: dir + "/" + name + ".png" });
    if (!mobile) return;
    for (const width of [320, 390, 768, 1024]) {
      await page.setViewportSize({ width, height: 844 });
      if (width === 390) {
        await audit(page, name + " mobile");
        await page.screenshot({ path: dir + "/" + name + "-mobile.png" });
      }
      if (name === "inbox") {
        const toggle = page.locator(".filter-toggle");
        if (width <= 640) {
          await expect(page.locator(".entry").first()).toBeInViewport();
          await expect(page.getByLabel("Search period")).toBeHidden();
          await toggle.click();
        }
        await expect(page.getByLabel("Search period")).toBeVisible();
        await expect(page.locator(".export-actions button")).toBeVisible();
        const clipped = await page
          .locator(".export-actions button")
          .evaluate((button) => button.scrollWidth - button.clientWidth);
        assert.ok(clipped <= 1, "Export button text clipped at " + width);
      }
      if (name === "inbox" && width <= 640)
        await page.locator(".filter-toggle").click();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      assert.ok(
        overflow <= 0,
        name + " overflows by " + overflow + "px at " + width,
      );
    }
    await page.setViewportSize({ width: 1366, height: 880 });
  }
  if (passwordSetup) {
    const interrupted = await browser.newPage();
    await interrupted.route("**/src/main.tsx*", (route) => route.abort());
    await interrupted.goto(base);
    await expect(interrupted.getByText(/refresh this tab/)).toBeVisible();
    await interrupted.close();
    await page.route(
      "**/api/v1/setup/status",
      (route) => route.fulfill({ status: 404 }),
      { times: 1 },
    );
  }
  await page.goto(base);
  console.log(
    "Status",
    await (await fetch(base + "/api/v1/setup/status")).text(),
  );
  if (passwordSetup) {
    await page.getByLabel("Owner setup password").waitFor();
    assert.equal(await page.locator("input[name=proof]").count(), 0);
    assert.equal(privateSetupLink(), undefined);
    await capture("password-setup", true);
    await expect(page.getByLabel("Email address")).toHaveCount(0);
    await page.getByLabel("Owner setup password").fill("incorrect-password");
    await page.route(
      "**/api/v1/setup/claim",
      (route) => route.fulfill({ status: 404 }),
      { times: 1 },
    );
    await click("Create workspace");
    await page.getByText(/Setup is unavailable/).waitFor();
    await expect(page.getByLabel("Owner setup password")).toHaveValue(
      "incorrect-password",
    );
    await click("Create workspace");
    await page.getByText(/Enter the owner setup password/).waitFor();
  } else {
    await page
      .getByRole("heading", { name: "Connect your workspace" })
      .waitFor();
    const studio = page.getByRole("link", { name: "Open Cloudflare Studio" });
    await expect(studio).toHaveAttribute(
      "href",
      "https://dash.cloudflare.com/?to=/:account/workers/d1/databases/12345678-1234-1234-1234-123456789abc/studio",
    );
    await capture("setup", true);
    const link = privateSetupLink();
    assert.ok(link?.startsWith(base + "/setup#verify="));
    const proof = link.split("=")[1];
    assert.ok(!(await page.content()).includes(proof));
    assert.equal(await page.getByLabel("Password").count(), 0);
    // Simulate clipboard permission outcomes without touching the system clipboard.
    const quick = await browser.newPage();
    await quick.goto(base);
    await quick.evaluate((value) => {
      Object.defineProperty(navigator, "clipboard", {
        value: { readText: async () => value },
      });
    }, link);
    await quick.getByRole("button", { name: "Paste and verify" }).click();
    await quick.getByText("Cloudflare ownership verified").waitFor();
    assert.equal(quick.url(), base + "/setup");
    assert.ok(!(await quick.content()).includes(proof));
    await quick.close();
    const fallback = await browser.newPage();
    await fallback.goto(base);
    await fallback.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { value: undefined });
    });
    await fallback.getByRole("button", { name: "Paste and verify" }).click();
    await fallback.getByText(/Clipboard access is unavailable/).waitFor();
    await fallback
      .getByLabel("Private link or backup code")
      .fill("https://fallback.example/setup#verify=" + proof);
    await fallback.getByRole("button", { name: "Continue" }).click();
    await fallback.getByRole("alert").waitFor();
    await fallback.getByLabel("Private link or backup code").fill(proof);
    await fallback.getByRole("button", { name: "Continue" }).click();
    await fallback.getByText("Cloudflare ownership verified").waitFor();
    await fallback.close();
    await page.reload();
    await page
      .getByRole("heading", { name: "Connect your workspace" })
      .waitFor();
    await page.goto(link);
    await page.getByText("Cloudflare ownership verified").waitFor();
    assert.equal(page.url(), base + "/setup");
    assert.equal(await page.locator("input[name=proof]").count(), 0);
    assert.ok(!(await page.content()).includes(proof));
    await capture("verified", true);
  }
  if (!passwordSetup) {
    await page.getByLabel("Your name").fill("Test Owner");
    await page.getByLabel("Email address").fill(email);
  }
  await page.getByLabel("Password").fill(password);
  await click("Create workspace");
  await page.getByText("No forms yet").waitFor();
  await readiness(true);
  assert.equal(privateSetupLink(), undefined);
  assert.ok(
    !(await page.context().cookies()).some((c) =>
      c.name.endsWith("formnyx-setup"),
    ),
  );
  if (passwordSetup) {
    const claim = await page.request.post(base + "/api/v1/setup/claim", {
      headers: { origin: base },
      data: { password, email },
    });
    assert.equal(claim.status(), 403);
    const other = await browser.newPage();
    await other.goto(base);
    await other.getByText("Welcome back").waitFor();
    await expect(other.getByLabel("Email address")).toHaveCount(0);
    await other.getByText("Sign in with a team email").click();
    await expect(other.getByLabel("Email address")).toBeVisible();
    await other.getByText("Sign in as owner").click();
    await expect(other.getByLabel("Email address")).toHaveCount(0);
    await other.getByLabel("Password").fill(password);
    await other.getByRole("button", { name: "Sign in", exact: true }).click();
    await other.getByText("No forms yet").waitFor();
    await other.close();
    console.log(
      "Password setup, rejection, claim lock and subsequent login passed",
    );
  } else
    console.log(
      "Private link, backup, verified signup, cleanup and login passed",
    );
  await capture("dashboard", true);
  await click("New project");
  await page.getByLabel("Project name").waitFor();
  await click("Cancel");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search workspace").fill("analytic");
  await page.getByLabel("Search workspace").press("Enter");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.getByRole("heading", { name: "Analytics", exact: true }).waitFor();
  await click("Forms");
  await click("Build with AI");
  const builder = page.getByRole("dialog");
  await builder.getByText("Event RSVP", { exact: true }).click();
  await expect(builder.getByLabel("Describe your form")).toHaveValue(/dietary/);
  await builder.getByLabel("Close", { exact: true }).click();
  await click("New form");
  await capture("templates", true);
  const gallery = page.getByRole("dialog");
  await expect(gallery.locator(".template-list button")).toHaveCount(18);
  await gallery.getByText("Build with AI").click();
  const picker = gallery.getByLabel("AI model", { exact: true });
  await expect(picker).toHaveValue("granite");
  await picker.selectOption("mistral");
  await gallery.getByLabel("Describe your form").fill("Workshop RSVP");
  await gallery.getByLabel("Add reference image").setInputFiles({
    name: "sample.png",
    mimeType: "image/png",
    buffer: await gallery.locator("summary").screenshot(),
  });
  await expect(gallery.getByAltText("Form reference")).toBeVisible();
  await expect(picker).toHaveValue("vision");
  await expect(picker).toBeDisabled();
  await page.route(
    "**/generate-form",
    (route) => {
      const data = route.request().postDataJSON();
      assert.ok(
        data.model === "vision" &&
          data.image.startsWith("/9j/") &&
          data.consent &&
          data.prompt === "Workshop RSVP",
      );
      return route.fulfill({
        json: {
          name: "Workshop RSVP",
          description: "Register",
          hosted: true,
          strict: true,
          embed: false,
          theme: "dark",
          submit: "Register",
          success: "Saved",
          autoAssign: null,
          origins: [],
          fields: [
            { key: "name", label: "Name", required: true, type: "text" },
          ],
        },
      });
    },
    { times: 1 },
  );
  await gallery.getByText("Generate preview").click();
  await expect(gallery.getByText("Open draft in Studio")).toBeVisible();
  await expect(
    gallery.getByLabel("Name", { exact: false }).first(),
  ).toBeVisible();
  await expect(
    gallery.getByRole("button", { name: "Register" }),
  ).toBeDisabled();
  await gallery.getByText("Back", { exact: true }).click();
  await gallery.getByText("Reopen preview").click();
  await gallery.getByText("Back", { exact: true }).click();
  await gallery.getByText("Remove image").click();
  await expect(picker).toHaveValue("mistral");
  await expect(gallery.getByText("Generate preview")).toBeVisible();
  await gallery.getByText("Build with AI").click();
  await gallery.getByLabel("Search templates").fill("ticket");
  await expect(gallery.locator(".template-list button")).toHaveCount(1);
  await gallery.getByLabel("Search templates").fill("");
  await gallery.getByRole("button", { name: /Contact/ }).click();
  await click("Mobile preview");
  await expect(page.locator(".paper")).toHaveCSS("max-width", "375px");
  await click("Desktop preview");
  await click("Publish");
  await page.getByLabel("Hosted link", { exact: true }).waitFor();
  const hosted = await page
    .getByLabel("Hosted link", { exact: true })
    .inputValue();
  const endpoint = await page
    .getByLabel("POST endpoint", { exact: true })
    .inputValue();
  await page.getByText("Published field keys", { exact: true }).click();
  const publishedFields = JSON.parse(
    await page
      .getByLabel("Published fields JSON", { exact: true })
      .inputValue(),
  );
  assert.deepEqual(
    publishedFields.map((f) => f.key),
    ["name", "email", "message"],
  );
  assert.equal(publishedFields[1].type, "email");
  await page.getByText("Published field keys", { exact: true }).click();
  await capture("studio", true);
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
  // A separate page origin exercises the browser's actual CORS enforcement.
  const external = await browser.newPage();
  const site = createClientSite((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end('<link rel="icon" href="data:,"><title>External form</title>');
  });
  await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
  try {
    await external.goto("http://127.0.0.1:" + site.address().port + "/");
  } finally {
    site.close();
  }
  const submitExternal = (format, payload, nonce) =>
    external.evaluate(
      async ({ endpoint, format, payload, nonce }) => {
        const json = format === "json";
        const body = json
          ? JSON.stringify(payload)
          : format === "multipart"
            ? new FormData()
            : new URLSearchParams();
        if (!json) {
          for (const [key, value] of Object.entries(payload))
            body.append(key, value);
          if (nonce) body.append("_form_nonce", nonce);
        }
        const res = await fetch(endpoint, {
          method: "POST",
          body,
          headers: json
            ? { "Content-Type": "application/json", "Idempotency-Key": nonce }
            : {},
        });
        return {
          status: res.status,
          redirected: res.redirected,
          receipt: await res.json(),
        };
      },
      { endpoint, format, payload, nonce },
    );
  for (const format of ["multipart", "urlencoded", "json"]) {
    const replay = await submitExternal(format, data, key);
    assert.equal(replay.redirected, false);
    assert.equal(replay.status, 200);
    assert.ok(ids.has(replay.receipt.id));
  }
  for (const format of ["multipart", "urlencoded", "json"]) {
    const challenge = await submitExternal(
      format,
      { ...data, "cf-turnstile-response": "synthetic" },
      "challenge-smoke-0001",
    );
    assert.equal(challenge.status, 422);
    assert.equal(challenge.receipt.error.code, "UNVERIFIED_CHALLENGE");
  }
  const rejected = await submitExternal("multipart", { email: "bad" });
  assert.equal(rejected.status, 422);
  assert.equal(rejected.receipt.error.code, "VALIDATION_FAILED");
  console.log(
    "External multipart, URL-encoded, JSON preflight and validation passed",
  );
  await click("Forms");
  await page.getByLabel("Find a form").fill("no matches");
  await click("Clear filters");
  await page.getByRole("button", { name: "Open studio" }).waitFor();
  await capture("forms", true);
  await click("Inbox");
  await page.locator(".entry").first().waitFor();
  await capture("inbox", true);
  // Expire freshness on the locally seeded session without changing its lifetime.
  const sessionDB = new DatabaseSync(resolve(dir, localDb));
  try {
    const oldState = await page.context().storageState();
    const oldSession = sessionDB
      .prepare(
        "SELECT id,createdAt FROM session ORDER BY createdAt ASC LIMIT 1",
      )
      .get();
    const stale = new Date(Date.now() - 12 * 60 * 1000);
    sessionDB
      .prepare("UPDATE session SET createdAt=? WHERE id=?")
      .run(
        typeof oldSession.createdAt === "number"
          ? stale.getTime()
          : stale.toISOString(),
        oldSession.id,
      );
    const confirmDialog = page.getByRole("dialog", {
      name: "Confirm your identity",
    });
    const exportButton = page.locator(".export-actions button");
    const search = page.getByLabel(/^Search last/);
    await search.fill("Retry");
    await expect(page.locator(".entry").first()).toBeVisible();
    await exportButton.click();
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(search).toHaveValue("Retry");
    await exportButton.click();
    await confirmDialog
      .getByLabel("Workspace password")
      .fill("wrong-test-password");
    await confirmDialog
      .getByRole("button", { name: "Confirm identity" })
      .click();
    await expect(confirmDialog.getByRole("alert")).toBeVisible();
    assert.equal(
      sessionDB.prepare("SELECT id FROM session WHERE id=?").get(oldSession.id)
        ?.id,
      oldSession.id,
    );
    await confirmDialog.getByLabel("Workspace password").fill(password);
    await confirmDialog
      .getByRole("button", { name: "Confirm identity" })
      .click();
    await expect(confirmDialog).toBeHidden({ timeout: 20000 });
    await expect(search).toHaveValue("Retry");
    const revoked = await browser.newContext({ storageState: oldState });
    try {
      assert.equal(
        (await revoked.request.get(base + "/api/v1/me")).status(),
        401,
      );
      assert.equal(
        (
          await revoked.request.post(base + "/api/v1/account/confirm", {
            headers: { Origin: base },
            data: { password },
          })
        ).status(),
        401,
      );
    } finally {
      await revoked.close();
    }
    const download = page.waitForEvent("download");
    await exportButton.click();
    await download;
    await search.fill("");
    console.log(
      "Fresh confirmation, cancellation, password retry and retired session passed",
    );
  } finally {
    sessionDB.close();
  }
  await page.locator(".saved-filters summary").click();
  const period = page.getByLabel("Search period");
  await period.selectOption("90");
  await page.getByLabel("View name").fill("Team follow-up");
  await click("Save filters");
  await period.selectOption("30");
  await click("Team follow-up");
  await expect(period).toHaveValue("90");
  await click("Remove view Team follow-up");
  await period.selectOption("30");
  await page.locator(".saved-filters summary").click();
  await expect(
    page.getByRole("group", { name: "Export responses" }).getByRole("button"),
  ).toBeEnabled();
  await page.keyboard.press("j");
  await page.getByRole("button", { name: "Close", exact: true }).waitFor();
  const tagInput = page.locator('.drawer input[name="tags"]');
  const noteDraft = page.getByLabel("Private note", { exact: true });
  await tagInput.fill("first-draft");
  await noteDraft.fill("private draft");
  await page.getByRole("button", { name: "Close", exact: true }).focus();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.keyboard.press("j");
  await expect(tagInput).toHaveValue("first-draft");

  page.once("dialog", (dialog) => dialog.accept());
  await page.keyboard.press("j");
  await expect(tagInput).toHaveValue("");
  await expect(noteDraft).toHaveValue("");
  await page.keyboard.press("k");
  await expect(tagInput).toHaveValue("");
  // Hold the first response's saved revision until the second drawer is open.
  const held = Promise.withResolvers();
  const committed = Promise.withResolvers();
  await page.route(
    "**/submissions/*",
    async (route) => {
      const result = await route.fetch();
      committed.resolve(result.status());
      await held.promise;
      await route.fulfill({ response: result });
    },
    { times: 1 },
  );
  await tagInput.fill("saved-a");
  await click("Save tags");
  assert.equal(await committed.promise, 200);
  page.once("dialog", (dialog) => dialog.accept());
  await page.keyboard.press("j");
  await expect(tagInput).toHaveValue("");
  const inboxReload = page.waitForResponse((r) =>
    r.url().includes("/submissions?"),
  );
  held.resolve();
  await inboxReload;
  await expect(tagInput).toHaveValue("");
  await expect(page.getByLabel("Assign to", { exact: true })).toHaveValue("");
  await page.keyboard.press("k");
  await expect(tagInput).toHaveValue("saved-a");
  for (const status of [200, 503]) {
    const answer = Promise.withResolvers();
    const requested = Promise.withResolvers();
    await page.route(
      "**/submissions/*/notes",
      async (route) => {
        requested.resolve();
        await answer.promise;
        await route.fulfill({
          status,
          json:
            status === 200
              ? {
                  items: [
                    {
                      id: "late",
                      name: "Other",
                      body: "Late private text",
                      created: 1,
                    },
                  ],
                }
              : { error: { message: "Late private error" } },
        });
      },
      { times: 1 },
    );
    await page.keyboard.press("j");
    await requested.promise;
    await page.keyboard.press("k");
    await expect(tagInput).toHaveValue("saved-a");
    const arrived = page.waitForResponse(
      (r) => r.url().endsWith("/notes") && r.status() === status,
    );
    answer.resolve();
    await arrived;
    await expect(page.locator(".drawer")).not.toContainText("Late private");
  }
  await page.route(
    "**/submissions/*",
    (route) =>
      route.fulfill({
        status: 409,
        json: { error: { code: "CONFLICT", message: "Record changed" } },
      }),
    { times: 1 },
  );
  await tagInput.fill("keep-on-conflict");
  await click("Save tags");
  await expect(page.locator(".drawer [role=alert]")).toContainText(
    "Record changed",
  );
  await expect(tagInput).toHaveValue("keep-on-conflict");
  await tagInput.fill("saved-a");
  console.log(
    "Drawer draft isolation, delayed notes, conflict and delayed save passed",
  );
  await page.keyboard.press("Escape");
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
  const invites = "/projects/" + project + "/invitations";
  const cancelled = await (
    await request("/projects/" + project + "/members", { role: "manager" })
  ).json();
  const issued = (await (await ctx.get(path + invites)).json()).items[0];
  assert.equal(
    (
      await ctx.delete(path + invites + "/" + issued.id, {
        headers: { Origin: base },
      })
    ).status(),
    200,
  );
  assert.equal(
    (
      await request("/auth/join", {
        email: "cancelled@example.org",
        password,
        proof: cancelled.link.split("#")[1],
      })
    ).status(),
    403,
  );
  console.log("Invitation revocation before account creation passed");
  await click("Members");
  await page.getByText("Invite a teammate").waitFor();
  await capture("members", true);
  await page.getByLabel("Invitation role").selectOption("operator");
  await page.getByText(/Operators can/).waitFor();
  await page.getByLabel("Invitation role").selectOption("viewer");
  await click("Create invite link");
  const inviteField = page.getByLabel("Private viewer link", { exact: true });
  await inviteField.waitFor();
  const invitationUrl = await inviteField.inputValue();
  const token = invitationUrl.split("#")[1];
  assert.ok(token.length === 44);
  const other = await browser.newContext();
  const post = (uri, data) =>
    other.request.post(path + uri, { headers: { Origin: base }, data });
  const guest = await other.newPage();
  guest.setDefaultTimeout(15000);
  await guest.goto(cancelled.link);
  await guest.getByText("Invitation unavailable").waitFor();
  const joinData = {
    name: "QA Viewer",
    email: "viewer@example.org",
    password,
    proof: token,
  };
  const inviteDb = new DatabaseSync(resolve(dir, localDb));
  try {
    // Interrupt immediately after reservation, then after account creation.
    inviteDb
      .prepare(
        "UPDATE invites SET pending_email=? WHERE used_by IS NULL AND role='viewer'",
      )
      .run(joinData.email);
    assert.equal(
      (
        await post("/auth/join", {
          ...joinData,
          email: "different@example.org",
        })
      ).status(),
      403,
    );
    assert.equal((await post("/auth/join", joinData)).status(), 201);
    assert.equal(
      inviteDb
        .prepare("SELECT count(*) AS n FROM user WHERE email=?")
        .get(joinData.email).n,
      1,
    );
  } finally {
    inviteDb.close();
  }
  await guest.goto(invitationUrl);
  await guest.getByRole("heading", { name: "Join your team" }).waitFor();
  assert.ok(!guest.url().includes(token));
  await guest.getByLabel("Your name").fill("QA Viewer");
  await guest.getByLabel("Email address").fill("viewer@example.org");
  await guest.getByLabel("Password").fill(password);
  await guest.getByRole("button", { name: "Create account and join" }).click();
  await guest.waitForURL(base + "/app?project=" + project);
  await guest.getByRole("heading", { name: "Forms", exact: true }).waitFor();
  await click("Refresh team");
  await page.getByText("QA Viewer", { exact: true }).first().waitFor();
  await expect(inviteField).toHaveCount(0);
  assert.equal((await post("/invitations/accept", { token })).status(), 409);
  const viewer = await (await other.request.get(path + "/me")).json();
  const joinFinished = Date.now();
  const projectPath = "/projects/" + project;
  const readViewer = async () =>
    (await other.request.get(path + projectPath + "/submissions")).json();
  const sample = (await readViewer()).items[0];
  const notesURL = path + "/submissions/" + sample.id + "/notes";
  assert.equal((await other.request.get(notesURL)).status(), 403);
  assert.equal(
    (
      await post("/submissions/" + sample.id + "/notes", { body: "restricted" })
    ).status(),
    403,
  );
  const changeEntry = (client, data) =>
    client.patch(path + "/submissions/" + sample.id, {
      headers: { Origin: base, "If-Match": '"' + sample.rev + '"' },
      data,
    });
  assert.equal(
    (await changeEntry(other.request, { unread: true })).status(),
    403,
  );
  assert.equal(
    (await changeEntry(ctx, { assigneeId: viewer.user })).status(),
    422,
  );
  assert.equal(
    (await other.request.get(path + projectPath + "/audit")).status(),
    200,
  );
  assert.deepEqual(
    (await (await other.request.get(path + projectPath + "/audit")).json())
      .items,
    [],
  );
  assert.equal(
    (await other.request.get(path + "/settings/version")).status(),
    403,
  );
  const capPath = path + projectPath + "/capabilities";
  assert.equal((await other.request.get(capPath)).status(), 404);
  const capabilities = async () => {
    const r = await ctx.get(capPath);
    assert.equal(r.status(), 200);
    const data = await r.json();
    assert.equal(data.checks.length, 9);
    assert.ok(Object.hasOwn(data.activity, "due"));
    assert.ok(!JSON.stringify(data).includes("@"));
    return data.checks.find((c) => c.id === "email");
  };
  assert.equal((await capabilities()).state, "needs_action");
  assert.equal(
    (await other.request.get(path + projectPath + "/export")).status(),
    403,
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
  assert.equal((await readViewer()).accessLost, true);
  assert.equal(
    (await changeEntry(other.request, { unread: true })).status(),
    404,
  );
  assert.equal((await other.request.get(notesURL)).status(), 404);
  assert.equal(
    (await other.request.get(path + projectPath + "/export")).status(),
    404,
  );
  console.log("Viewer export denial and immediate revocation passed");
  const again = await (
    await request(projectPath + "/members", { role: "operator" })
  ).json();
  await guest.goto(again.link);
  // Lose the response only after the server has committed membership.
  await guest.route(
    "**/invitations/accept",
    async (route) => {
      const accepted = await route.fetch();
      assert.equal(accepted.status(), 200);
      await route.abort("failed");
    },
    { times: 1 },
  );
  await guest.getByRole("button", { name: "Accept invitation" }).click();
  await guest.getByRole("alert").waitFor();
  assert.equal(
    (
      await post("/invitations/accept", { token: again.link.split("#")[1] })
    ).status(),
    409,
  );
  const restoredProjects = (
    await (await other.request.get(path + "/me")).json()
  ).projects;
  assert.equal(restoredProjects.length, 1);
  assert.equal(restoredProjects[0].role, "operator");
  assert.equal((await other.request.get(notesURL)).status(), 200);
  assert.equal(
    (await other.request.get(path + projectPath + "/export")).status(),
    403,
  );
  await click("Refresh team");
  await page
    .getByText("operator", { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor();
  await click("Remove");
  await expect(
    page.getByRole("button", { name: "Remove", exact: true }),
  ).toHaveCount(0);
  assert.equal(
    (await (await other.request.get(path + "/me")).json()).projects.length,
    0,
  );
  console.log(
    "Owner UI, new member, reuse denial, signed-in acceptance and removal passed",
  );
  const org = (await (await ctx.get(path + "/me")).json()).projects[0].org;
  const orgVault = "/organizations/" + org + "/vault";
  const headers = { Origin: base };
  assert.equal(
    (
      await ctx.patch(path + orgVault, { data: { enabled: true }, headers })
    ).status(),
    200,
  );
  const device = await (
    await request(orgVault + "/devices", { label: "Browser test" })
  ).json();
  const bearer = { Authorization: "Bearer " + device.token };
  const vault = async (route, data) =>
    fetch(path + "/vault/" + route, {
      headers: { ...bearer, "Content-Type": "application/json" },
      method: data ? "POST" : "GET",
      body: data ? JSON.stringify(data) : undefined,
    });
  const state = await (await vault("state")).json();
  assert.equal(state.orgId, org);
  const original = await (
    await vault("baseline?epoch=" + state.epoch + "&startHead=0")
  ).json();
  assert.equal(original.items.length, 2);
  const form = (await (await ctx.get(path + projectPath + "/forms")).json())
    .items[0];
  assert.equal(
    (await request("/forms/" + form.id + "/test-submissions", data)).status(),
    201,
  );
  const sendNew = () =>
    fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": "vault-test-retry-0001",
      },
      body: JSON.stringify(data),
    });
  assert.equal((await sendNew()).status, 201);
  assert.equal((await sendNew()).status, 200);
  assert.equal((await (await vault("state")).json()).head, "1");
  const changes = await (
    await vault("changes?epoch=" + state.epoch + "&after=0&through=1")
  ).json();
  assert.equal(changes.items[0].response.fields.name, "Retry");
  assert.equal(
    (
      await vault("ack", {
        epoch: state.epoch,
        seq: "1",
        baselineComplete: true,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await vault("ack", {
        epoch: state.epoch,
        seq: "0",
        baselineComplete: true,
      })
    ).status,
    409,
  );
  assert.equal(
    (await vault("changes?epoch=invalid&after=0&through=1")).status,
    409,
  );
  assert.equal(
    (
      await ctx.delete(path + orgVault + "/devices/" + device.id, { headers })
    ).status(),
    200,
  );
  assert.equal((await vault("state")).status, 401);
  console.log(
    "Vault baseline, delta, test exclusion, duplicate, acknowledgement and revocation passed",
  );
  const retryPage = await browser.newPage();
  await retryPage.goto(hosted);
  await audit(retryPage, "hosted");
  await retryPage.emulateMedia({ colorScheme: "dark" });
  await audit(retryPage, "hosted dark");
  const nonces = [];
  await retryPage.route(endpoint, async (route) => {
    nonces.push(
      new URLSearchParams(route.request().postData()).get("_form_nonce"),
    );
    const r = await route.fetch();
    if (nonces.length === 1) {
      assert.equal(r.status(), 201);
      await route.abort("failed");
    } else {
      assert.equal(r.status(), 200);
      await route.fulfill({ response: r });
    }
  });
  await retryPage.getByLabel("Full name").fill("Lost receipt");
  await retryPage.getByLabel("Email address").fill("retry@example.org");
  await retryPage.getByLabel("Message").fill("Retry this response");
  await retryPage.getByRole("button", { name: "Send message" }).click();
  await retryPage
    .getByText("Thanks for reaching out.")
    .waitFor({ timeout: 10000 });
  assert.equal(nonces.length, 2);
  assert.ok(nonces[0] && nonces[0] === nonces[1]);
  console.log("Dropped successful response retried with same nonce");
  const current = await (await ctx.get(path + "/forms/" + form.id)).json();
  const repeatPublish = async (rev) => {
    const result = await ctx.post(path + "/forms/" + form.id + "/publish", {
      headers: { ...headers, "If-Match": '"' + rev + '"' },
      data: {},
    });
    assert.equal(result.status(), 200);
    return result.json();
  };
  assert.deepEqual(await repeatPublish(current.rev), {
    version: current.version,
    rev: current.rev,
  });
  const rules = [
    {
      field: "message",
      op: "contains",
      value: "Hello",
      action: "tag",
      target: "Follow up",
    },
    {
      field: "name",
      op: "equals",
      value: "Retry",
      action: "status",
      target: "in_progress",
    },
  ];
  const patch = await ctx.patch(path + "/forms/" + form.id, {
    headers: { ...headers, "If-Match": '"' + current.rev + '"' },
    data: { ...current.draft, rules },
  });
  assert.equal(patch.status(), 200);
  const published = await ctx.post(path + "/forms/" + form.id + "/publish", {
    headers: { ...headers, "If-Match": '"' + (current.rev + 1) + '"' },
    data: {},
  });
  assert.equal(published.status(), 200);
  const live = await published.json();
  assert.notEqual(live.version, current.version);
  assert.deepEqual(await repeatPublish(live.rev), live);
  const staleSubmission = await submitExternal("multipart", {
    ...data,
    _form_version: current.version,
  });
  assert.equal(staleSubmission.status, 409);
  assert.equal(staleSubmission.receipt.error.code, "FORM_VERSION_CHANGED");
  assert.equal((await send()).status, 200);
  const fromRule = await sendFresh();
  async function sendFresh() {
    return fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  }
  assert.equal(fromRule.status, 201);
  const filtered = await (
    await ctx.get(
      path + projectPath + "/submissions?tag=Follow%20up&status=in_progress",
    )
  ).json();
  assert.equal(filtered.items.length, 1);
  assert.equal(filtered.items[0].id, (await fromRule.json()).id);
  const latest = async () =>
    (await (await ctx.get(path + projectPath + "/submissions")).json()).items;
  const firstTwo = (await latest())
    .slice(0, 2)
    .map(({ id, rev }) => ({ id, rev }));
  const bulk = (items) =>
    request(projectPath + "/bulk", { items, status: "resolved" });
  const stale = structuredClone(firstTwo);
  stale[0].rev++;
  assert.equal((await bulk(stale)).status(), 409);
  assert.equal((await latest())[1].rev, firstTwo[1].rev);
  assert.equal((await bulk(firstTwo)).status(), 200);
  assert.ok((await latest()).slice(0, 2).every((x) => x.status === "resolved"));
  await click("Usage");
  await page.getByText("Today in Formnyx").waitFor();
  await capture("usage", true);
  assert.equal(
    (await other.request.get(path + "/settings/usage")).status(),
    403,
  );
  const alerts = await (
    await ctx.get(path + projectPath + "/notifications")
  ).json();
  assert.equal(alerts.history.length, 0);
  assert.equal(alerts.available.email, true);
  assert.equal(alerts.available.native, true);
  assert.deepEqual(alerts.targets, []);
  const notifications = projectPath + "/notifications";
  const settings = async () =>
    await (await ctx.get(path + notifications)).json();
  const fake = "re_" + randomBytes(24).toString("hex");
  const recipient = "team@example.org";
  const config = {
    provider: "cloudflare",
    accountId: "a".repeat(32),
    from: "sender@example.org",
    to: recipient,
    token: fake,
  };
  assert.equal(
    (await post(notifications, { channel: "email", config })).status(),
    409,
  );
  assert.equal(
    (
      await request(notifications, {
        channel: "email",
        config: { ...config, to: "x@example.org\r\nCc: somebody@example.org" },
      })
    ).status(),
    422,
  );
  assert.equal(
    (
      await request(notifications, {
        channel: "email",
        config: { ...config, endpoint: "https://example.org" },
      })
    ).status(),
    422,
  );
  const draft = await request(notifications, { channel: "email", config });
  assert.equal(draft.status(), 201);
  const target = notifications + "/" + (await draft.json()).id;
  const masked = await settings();
  assert.equal(masked.targets[0].provider, "cloudflare");
  assert.ok(
    !JSON.stringify(masked).includes(fake) &&
      !JSON.stringify(masked).includes(recipient),
  );
  assert.equal(
    (await request(target + "/enable", { code: "WRONG" })).status(),
    409,
  );
  assert.equal((await request(target + "/disable", {})).status(), 200);
  // Never contact a remote provider. Exercise throttling and lockout on the local binding.
  const locked = await request(notifications, {
    channel: "email",
    config: { provider: "native", from: "alerts@example.org", to: recipient },
  });
  assert.equal(locked.status(), 201);
  const lockedPath = notifications + "/" + (await locked.json()).id;
  assert.equal((await request(lockedPath + "/test", {})).status(), 200);
  const first = await simulatedMessages(1);
  const firstCode = first[0].match(/code is ([A-F0-9]{8})/i)?.[1];
  assert.ok(firstCode);
  assert.equal((await request(lockedPath + "/test", {})).status(), 409);
  for (let i = 0; i < 5; i++)
    assert.equal(
      (await request(lockedPath + "/enable", { code: "incorrect" })).status(),
      409,
    );
  assert.equal(
    (await request(lockedPath + "/enable", { code: firstCode })).status(),
    409,
  );
  assert.equal((await settings()).targets[0].attempts, 5);
  assert.ok((await settings()).targets[0].expires > Date.now());
  assert.equal((await request(lockedPath + "/disable", {})).status(), 200);
  assert.deepEqual((await settings()).targets, []);
  assert.equal((await request("/settings/updates", {})).status(), 409);
  const updateURL = "**/api/v1/settings/updates";
  let dispatched = 0;
  await page.route(updateURL, (route) => {
    if (route.request().method() === "POST") {
      dispatched++;
      assert.deepEqual(route.request().postDataJSON(), {
        version: "9.8.7",
        revision: "a".repeat(40),
      });
      return route.fulfill({ status: 202, json: { queued: true } });
    }
    return route.fulfill({
      json: {
        current: "0.1.0",
        latest: "9.8.7",
        revision: "a".repeat(40),
        repo: "example/installation",
        available: true,
      },
    });
  });
  await page.route("**/api/v1/settings/version", (route) =>
    route.fulfill({ json: { version: "9.8.7" } }),
  );
  await page.route(
    updateURL,
    (route) =>
      route.fulfill({
        json: {
          current: "0.1.0",
          latest: null,
          available: false,
          revision: null,
          repo: null,
        },
      }),
    { times: 1 },
  );
  await click("Updates");
  await page.getByText("No stable release published yet").waitFor();
  await expect(page.getByText("Manual upgrade guide")).toBeVisible();
  await click("Check again");
  await click("Update now");
  await click("Cancel");
  assert.equal(dispatched, 0);
  await click("Update now");
  await capture("updates", true);
  await click("Confirm update");
  await page
    .getByText("Update installed", { exact: true })
    .waitFor({ timeout: 20000 });
  assert.equal(dispatched, 1);
  console.log(
    "Owner update review, cancellation, dispatch and version acknowledgment passed",
  );
  await click("Setup Center");
  await page.waitForURL((url) => url.pathname === "/app/setup");
  await page.reload();
  await page.getByText("Response list query succeeded").waitFor();
  assert.equal(await page.locator(".setup-center details").count(), 9);
  await page.getByText("Email alerts", { exact: true }).first().click();
  await page.getByText(/Re-check reads activity/).waitFor();
  await click("Hide checklist");
  await page.reload();
  await page.getByRole("button", { name: /Show setup checklist/ }).click();
  await expect(page.getByLabel("Setup progress")).toHaveAttribute("value", "4");
  await click("Re-check");
  await page.getByRole("region", { name: "Project activity" }).waitFor();
  await capture("setup-center", true);
  await click("Analytics");
  await page.goBack();
  await page.getByText("Response list query succeeded").waitFor();
  await click("Alerts");
  await page.getByText(/Cloudflare Email binding detected/).waitFor();
  assert.equal(await page.getByLabel("Cloudflare API token").count(), 0);
  await capture("providers", true);
  await page.getByLabel("Sender address").fill("alerts@example.org");
  await page.getByLabel("Recipient address").fill(recipient);
  await capture("alerts");
  await click("Save and send verification email");
  await page.getByLabel("Verification code").waitFor({ timeout: 6000 });
  const previousSize = page.viewportSize();
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 840 });
    const box = await page.getByLabel("Verification code").boundingBox();
    assert.ok(box && box.width >= 180 && box.x + box.width <= width);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await page.setViewportSize(previousSize);
  const code = (await simulatedMessages(2))
    .filter((text) => !first.includes(text))
    .join("")
    .match(/code is ([A-F0-9]{8})/i)?.[1];
  if (!code)
    throw new Error(
      "No simulated message captured in the disposable mail directory.",
    );
  const mail = notifications + "/" + (await settings()).targets[0].id;
  assert.equal(
    (await request(mail + "/enable", { code: "invalid" })).status(),
    409,
  );
  assert.ok(
    await page
      .getByRole("button", { name: /Request another code in/ })
      .isDisabled(),
  );
  await page
    .getByLabel("Verification code")
    .fill(code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA");
  await click("Verify and enable");
  await page.getByText(/Attempts remaining: 3/).waitFor();
  await page.getByLabel("Verification code").fill(code);
  assert.equal((await capabilities()).state, "needs_action");
  await click("Verify and enable");
  await page.getByText("Active", { exact: true }).waitFor();
  assert.equal((await capabilities()).state, "ready");
  await click("+ Add recipient");
  await expect(
    page.locator(".email-setup").getByLabel("Send alerts for"),
  ).toHaveValue("paused");
  await expect(
    page
      .locator(".email-setup")
      .getByRole("checkbox", { name: /Include submitted/ }),
  ).not.toBeChecked();
  await click("Cancel new recipient");
  await click("Forms");
  await page.getByRole("button", { name: "Open studio" }).first().click();
  await click("Settings");
  const mailbox = page.locator(".scope-list input[type=checkbox]");
  await expect(mailbox).toBeChecked();
  await mailbox.click();
  await expect(mailbox).not.toBeChecked();
  await expect(mailbox).toBeEnabled();
  assert.equal((await capabilities()).state, "needs_action");
  await mailbox.click();
  await expect(mailbox).toBeEnabled();
  await expect
    .poll(async () => (await settings()).targets[0].forms)
    .toEqual([form.id]);
  assert.equal((await capabilities()).state, "ready");
  await click("Forms");
  await click("Alerts");
  await page.getByText(/Edit routing/).click();
  await page.getByLabel("Send alerts for").selectOption("all");
  await click("Save routing");
  await page.getByText("Recipient routing saved.").waitFor();
  assert.equal((await settings()).targets[0].forms, null);
  console.log("Studio mailbox pause, reactivation and project routing passed");
  const scopedMailbox = {
    channel: "email",
    nickname: "Client",
    config: {
      provider: "native",
      from: "alerts@example.org",
      to: "client@example.org",
    },
    forms: [form.id],
  };
  assert.equal(
    (
      await request(notifications, {
        ...scopedMailbox,
        forms: ["not-in-project"],
      })
    ).status(),
    422,
  );
  const clientResult = await request(notifications, scopedMailbox);
  assert.equal(clientResult.status(), 201);
  const routeId = (await clientResult.json()).id;
  assert.equal((await request(notifications, scopedMailbox)).status(), 409);
  const routing = notifications + "/" + routeId + "/routing";
  assert.equal(
    (await request(routing, { forms: [], revision: 0 })).status(),
    200,
  );
  assert.equal(
    (await request(routing, { forms: null, revision: 0 })).status(),
    409,
  );
  assert.deepEqual(
    (await settings()).targets.find((t) => t.id === routeId).forms,
    [],
  );
  assert.equal(
    (await request(notifications + "/" + routeId + "/disable", {})).status(),
    200,
  );
  await page.getByText("Edit email content", { exact: true }).click();
  const editor = page.locator(".mail-editor");
  const subject = editor.getByLabel("Email subject");
  await expect(subject).toHaveValue("New response · {form} · #{id}");
  await subject.fill("Inquiry for {form}");
  await editor.getByLabel("Opening message").fill("Please review {form}");
  await editor.getByLabel("Submitted answers").selectOption("some");
  await expect(editor.getByText("Save email content")).toBeDisabled();
  await editor.getByLabel(/Field keys/).fill("email");
  const preview = editor.frameLocator("iframe");
  await expect(
    preview.getByText("Please review Project inquiry"),
  ).toBeVisible();
  await expect(preview.getByText("sam@example.org")).toBeVisible();
  await expect(preview.getByText("Sam Rivera")).toHaveCount(0);
  await editor.getByText("Save email content").click();
  await page.getByText("Email content saved.").waitFor();
  await expect
    .poll(async () => (await settings()).targets[0].template?.keys)
    .toEqual(["email"]);
  await page.reload();
  await page.getByText("Edit email content", { exact: true }).click();
  await expect(subject).toHaveValue("Inquiry for {form}");
  await editor.getByText("Restore defaults").click();
  await expect(subject).toHaveValue("New response · {form} · #{id}");
  await editor.getByText("Cancel", { exact: true }).click();
  console.log("Setup Center permissions, deep link and email evidence passed");
  assert.equal((await request(mail + "/enable", { code })).status(), 409);
  assert.equal(
    (await request("/forms/" + form.id + "/test-submissions", data)).status(),
    201,
  );
  assert.equal((await settings()).history.length, 0);
  assert.equal((await sendFresh()).status, 201);
  for (let tries = 0; tries < 30; tries++) {
    if ((await settings()).history[0]?.state === "accepted") break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const history = (await settings()).history;
  assert.equal(history.length, 1);
  assert.equal(history[0].state, "accepted");
  const messages = await simulatedMessages(3);
  assert.equal(messages.length, 3);
  const alert = messages.find((m) => m.includes(data.email));
  assert.ok(alert?.includes("Please review Contact us"));
  assert.ok(!alert.includes(data.message));
  assert.ok(alert.includes("response=" + history[0].submission));
  const linked = await browser.newPage({
    storageState: await page.context().storageState(),
  });
  await linked.goto(alert.match(/Open response: (\S+)/)[1]);
  await expect(
    linked
      .locator("dialog[open]")
      .getByText(data.email, { exact: true })
      .first(),
  ).toBeVisible();
  await linked.close();
  assert.equal(
    (await request(mail + "/answers", { answers: false })).status(),
    200,
  );
  assert.equal((await settings()).targets[0].answers, false);
  const deliveryDb = new DatabaseSync(resolve(dir, localDb));
  try {
    deliveryDb
      .prepare("UPDATE deliveries SET state='unknown' WHERE id=?")
      .run(history[0].id);
  } finally {
    deliveryDb.close();
  }
  const retryUrl = notifications + "/" + history[0].id + "/retry-unknown";
  const review = { updated: history[0].updated, acceptDuplicate: true };
  assert.equal((await request(retryUrl, {})).status(), 422);
  assert.equal(
    (await request(retryUrl, { ...review, updated: 0 })).status(),
    409,
  );
  const replies = await Promise.all([
    request(retryUrl, review),
    request(retryUrl, review),
  ]);
  assert.deepEqual(replies.map((r) => r.status()).sort(), [200, 409]);
  assert.equal(
    (await simulatedMessages(4)).filter((m) => m.includes(data.email)).length,
    1,
  );
  const auditDb = new DatabaseSync(resolve(dir, localDb), { readOnly: true });
  try {
    assert.equal(
      auditDb
        .prepare(
          "SELECT count(*) n FROM audit WHERE action='notification_retry-unknown' AND target=?",
        )
        .get(history[0].id).n,
      1,
    );
  } finally {
    auditDb.close();
  }
  console.log("Explicit unknown delivery retry fenced and woken");
  await click("Disconnect email");
  await page
    .getByRole("button", { name: "Save and send verification email" })
    .waitFor();
  assert.equal((await sendFresh()).status, 201);
  assert.equal((await settings()).history.length, 1);
  console.log(
    "Email setup, mailbox verification, immediate queue delivery and disconnection passed",
  );
  console.log(
    "Rule revision, tag filter, atomic bulk update and disabled alerts passed",
  );
  const estimate = await (
    await ctx.get(path + "/settings/kit/estimate")
  ).json();
  assert.equal(estimate.durationMs, 1800000);
  assert.ok(estimate.pages > 0);
  await readiness(true);
  const freeze = await request("/settings/kit/start", {
    confirm: "Pause intake for backup",
  });
  assert.equal(freeze.status(), 201);
  await readiness(false);
  const permit = await freeze.json();
  const kitHeaders = { Authorization: "Bearer " + permit.token };
  const kitUrl = path + "/kit/";
  const metadata = await (
    await fetch(kitUrl + "manifest", { headers: kitHeaders })
  ).json();
  assert.equal(metadata.exportId, permit.exportId);
  assert.equal(metadata.counts.user, 2);
  assert.equal(metadata.schemaVersion, 14);
  assert.equal(
    (await fetch(kitUrl + "page/email_confirmations", { headers: kitHeaders }))
      .status,
    404,
  );
  const savedTargets = await (
    await fetch(kitUrl + "page/destinations", { headers: kitHeaders })
  ).json();
  assert.ok(
    savedTargets.items.length > 0 &&
      savedTargets.items.every((x) => !("secret" in x)),
  );
  const paused = await sendFresh();
  assert.equal(paused.status, 503);
  const problem = (await paused.json()).error;
  assert.equal(problem.code, "MAINTENANCE");
  assert.equal(problem.requestId, paused.headers.get("X-Request-Id"));
  assert.equal(paused.headers.get("Retry-After"), "30");
  const pausedPage = await fetch(hosted, { headers: { Accept: "text/html" } });
  assert.equal(pausedPage.status, 503);
  assert.ok(
    (await pausedPage.text()).includes(
      "Reference " + pausedPage.headers.get("X-Request-Id"),
    ),
  );
  assert.equal(
    (await fetch(kitUrl + "page/account", { headers: kitHeaders })).status,
    404,
  );
  const users = await (
    await fetch(kitUrl + "page/user", { headers: kitHeaders })
  ).json();
  assert.equal(users.items.length, 2);
  assert.deepEqual(Object.keys(users.items[0]).sort(), [
    "cursor",
    "email",
    "id",
    "name",
  ]);
  assert.equal(
    (await fetch(kitUrl + "end", { method: "POST", headers: kitHeaders }))
      .status,
    200,
  );
  assert.equal(
    (await fetch(kitUrl + "manifest", { headers: kitHeaders })).status,
    401,
  );
  await readiness(true);
  assert.equal((await send()).status, 200);
  console.log(
    "Owner export freeze, secret exclusion, release and token retirement passed",
  );
  const { submissionExample } = await import("../shared/integration.ts");
  const snippetReceipts = await external.evaluate(
    async ({ script, data }) => {
      const form = document.createElement("form");
      for (const [key, value] of Object.entries(data)) {
        const input = document.createElement("input");
        input.name = key;
        input.value = String(value);
        form.append(input);
      }
      // Execute the same locally generated example copied by Studio.
      const send = Function(
        "form",
        script + "\nreturn prepareSubmission(form);",
      )(form);
      return [await send(), await send()];
    },
    {
      script: submissionExample(endpoint),
      data: { ...data, name: "Snippet retry" },
    },
  );
  assert.equal(snippetReceipts[0].status, "accepted");
  assert.equal(snippetReceipts[0].id, snippetReceipts[1].id);
  const freshReceipt = await submitExternal("multipart", {
    ...data,
    name: "External sender",
  });
  assert.equal(freshReceipt.status, 201);
  assert.equal(freshReceipt.receipt.status, "accepted");
  assert.equal(freshReceipt.redirected, false);
  const persisted = await (
    await ctx.get(path + projectPath + "/submissions")
  ).json();
  assert.equal(
    persisted.items.filter((r) => r.id === freshReceipt.receipt.id).length,
    1,
  );
  assert.equal(
    persisted.items.filter((r) => r.id === snippetReceipts[0].id).length,
    1,
  );
  await external.close();
  console.log("Studio snippet retry from another origin returned one receipt");
  console.log("Cross-origin receipt matched exactly one stored entry");
  {
    const restricted = await (
      await request(projectPath + "/forms", {
        ...current.live,
        name: "Restricted test",
        origins: ["https://allowed.example"],
      })
    ).json();
    const draft = await (
      await ctx.get(path + "/forms/" + restricted.id)
    ).json();
    assert.equal(
      (
        await ctx.post(path + "/forms/" + restricted.id + "/publish", {
          headers: { ...headers, "If-Match": '"' + draft.rev + '"' },
          data: {},
        })
      ).status(),
      200,
    );
    const restrictedURL = base + "/f/" + draft.public;
    const deny = await fetch(restrictedURL, {
      method: "POST",
      headers: {
        origin: "https://blocked.example",
        "content-type": "application/json",
      },
      body: JSON.stringify(data),
    });
    assert.equal(deny.status, 403);
    assert.equal(deny.headers.get("access-control-allow-origin"), null);
    const allowed = await fetch(restrictedURL, {
      method: "OPTIONS",
      headers: {
        origin: "https://allowed.example",
        "access-control-request-method": "POST",
      },
    });
    assert.equal(allowed.status, 204);
    assert.equal(
      allowed.headers.get("access-control-allow-origin"),
      "https://allowed.example",
    );
    assert.equal((await latest()).length, persisted.items.length);
    console.log("Restricted origins and denied-write check passed");
  }
  {
    for (let i = 0; i < 21; i++)
      assert.equal(
        (
          await request("/forms/" + form.id + "/test-submissions", data)
        ).status(),
        201,
      );
    await click("Inbox");
    await page.getByLabel("View", { exact: true }).selectOption("test");
    await page.getByLabel("Filter by form").selectOption(form.id);
    await click("Next page");
    await page.getByText("Page 2", { exact: true }).waitFor();
    await page.getByLabel("Export scope").selectOption("all");
    for (const format of ["json", "csv"]) {
      await page.getByLabel("Export format").selectOption(format);
      const download = page.waitForEvent("download");
      await click("Export " + format.toUpperCase());
      const contents = readFileSync(await (await download).path(), "utf8");
      const ids =
        format === "json"
          ? JSON.parse(contents).items.map((r) => r.id)
          : contents
              .split("\r\n")
              .slice(1)
              .map((r) => r.split(",")[0]);
      assert.equal(ids.length, 23);
      assert.equal(new Set(ids).size, 23);
    }
    await click("Previous page");
    await page.getByText("Page 1", { exact: true }).waitFor();
    const oldest = (
      await (await request(projectPath + "/members", { role: "viewer" })).json()
    ).id;
    for (let i = 0; i < 50; i++) {
      assert.equal(
        (
          await request(projectPath + "/forms", {
            ...current.live,
            name: "More forms " + i,
          })
        ).status(),
        201,
      );
      assert.equal(
        (await request(projectPath + "/members", { role: "viewer" })).status(),
        201,
      );
    }
    for (const [route, id] of [
      ["forms", form.id],
      ["invitations", oldest],
    ]) {
      const url = path + projectPath + "/" + route;
      const first = await (await ctx.get(url)).json();
      assert.equal(first.items.length, 50);
      assert.ok(first.nextCursor);
      const rest = await (
        await ctx.get(url + "?cursor=" + encodeURIComponent(first.nextCursor))
      ).json();
      assert.ok(rest.items.some((r) => r.id === id));
      assert.equal(rest.nextCursor, null);
      assert.ok(
        !rest.items.some((r) => first.items.some((x) => x.id === r.id)),
      );
    }
    await click("Forms");
    await page.getByLabel("Find a form").fill("More forms 49");
    await page
      .getByRole("heading", { name: "More forms 49", exact: true })
      .waitFor();
    await page.getByLabel("Find a form").fill(current.live.name);
    await page
      .getByRole("heading", { name: current.live.name, exact: true })
      .first()
      .waitFor();
    await click("Members");
    await page.getByText("Recent project activity", { exact: true }).click();
    const activityDownload = page.waitForEvent("download");
    await click("Export activity JSON");
    const activity = JSON.parse(
      readFileSync(await (await activityDownload).path(), "utf8"),
    );
    assert.equal(activity.project, project);
    assert.ok(activity.events.length > 30);
    assert.equal(
      new Set(activity.events.map((a) => a.id)).size,
      activity.events.length,
    );
    console.log("Owner activity export across pages passed");

    await page
      .getByText("Link " + oldest.slice(0, 8), { exact: false })
      .first()
      .waitFor();
    assert.equal(
      (
        await ctx.delete(path + projectPath + "/invitations/" + oldest, {
          headers: { Origin: base },
        })
      ).status(),
      200,
    );
    console.log(
      "23-row filtered CSV and JSON, previous page, older forms and invitation revocation passed",
    );
  }
  await click("Forms");
  await click("New form");
  await gallery.getByRole("button", { name: /Bug report/ }).click();
  await click("Settings");
  let interrupted = false;
  await page.route("**/api/v1/forms/*", async (route) => {
    if (!interrupted && route.request().method() === "PATCH") {
      interrupted = true;
      return route.abort("failed");
    }
    return route.continue();
  });
  await page.getByLabel("Form title").fill("QA bug intake");
  await page.getByText(/Retrying draft save/).waitFor();
  assert.ok(interrupted);
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await click("Publish");
  const bugLink = await page
    .getByLabel("Hosted link", { exact: true })
    .inputValue();
  const visitor = await browser.newPage();
  await visitor.goto(bugLink);
  const summary = visitor.getByLabel("What went wrong?");
  await summary.fill("   ");
  await visitor.getByLabel("Steps to reproduce").fill("Synthetic steps");
  await visitor.getByLabel("What did you expect?").fill("Synthetic result");
  await visitor.getByRole("button", { name: "Report bug" }).click();
  await expect(summary).toHaveAttribute("aria-invalid", "true");
  await expect(summary).toBeFocused();
  await expect(summary).toHaveAccessibleDescription("Check What went wrong?");
  await expect(visitor.getByLabel("Steps to reproduce")).toHaveValue(
    "Synthetic steps",
  );
  await summary.fill("QA");
  await visitor.getByRole("button", { name: "Report bug" }).click();
  await visitor.getByText("Thank you", { exact: false }).first().waitFor();
  await expect(visitor.locator(".field-error")).toHaveCount(0);
  await visitor.close();
  const exported = page.waitForEvent("download");
  await click("Download template");
  const file = await (await exported).path();
  await click("Forms");
  await click("New form");
  await gallery.getByLabel("Import template").setInputFiles({
    name: "blueprint.json",
    mimeType: "application/json",
    buffer: readFileSync(file),
  });
  await gallery.getByText("QA bug intake", { exact: true }).waitFor();
  await click("Import as draft");
  await click("Settings");
  await expect(page.getByLabel("Form title")).toHaveValue("QA bug intake");
  console.log(
    "Template gallery, publishing, visitor submission and portable import passed",
  );
  {
    const {
      discoverable: _indexing,
      frameParents: _parents,
      ...legacyConfig
    } = current.live;
    const result = await request(projectPath + "/forms", {
      ...legacyConfig,
      embed: true,
      frameParents: ["https://parent.example"],
    });
    assert.equal(result.status(), 201);
    const url = path + "/forms/" + (await result.json()).id;
    const getForm = async () => (await ctx.get(url)).json();
    const push = async (rev) => {
      const res = await ctx.post(url + "/publish", {
        headers: { ...headers, "If-Match": '"' + rev + '"' },
        data: {},
      });
      assert.equal(res.status(), 200);
      return res.json();
    };
    await push((await getForm()).rev);
    const before = await getForm();
    const open = await browser.newPage();
    const html = await open.goto(base + "/s/" + before.public);
    assert.match(html.headers()["x-robots-tag"], /noindex/);
    const fill = async (frame) => {
      await frame.getByLabel("Full name").fill("Open tab");
      await frame.getByLabel("Email address").fill("old@example.org");
      await frame.getByLabel("Message").fill("Keep these answers");
    };
    await fill(open);
    const unchanged = await browser.newPage();
    await unchanged.goto(base + "/s/" + before.public);
    await fill(unchanged);
    assert.equal((await push(before.rev)).version, before.version);
    const sent = unchanged.waitForResponse(
      (r) => r.url() === base + "/f/" + before.public,
    );
    await unchanged.getByRole("button", { name: "Send message" }).click();
    assert.equal((await sent).status(), 201);
    await unchanged.close();
    let embeddedId = before.public;
    const framePage = await browser.newPage();
    // Virtual HTTPS hosts keep all traffic in the local fixture.
    await framePage.route("https://*.example/**", async (route) => {
      const u = new URL(route.request().url());
      if (u.hostname === "forms.example") {
        const response = await route.fetch({
          url: base + u.pathname,
          headers: { ...route.request().headers(), origin: base },
        });
        return route.fulfill({ response });
      }
      const src =
        u.pathname === "/nested"
          ? "https://parent.example/"
          : "https://forms.example/embed/" + embeddedId;
      await route.fulfill({
        contentType: "text/html",
        body: '<iframe src="' + src + '"></iframe>',
      });
    });
    await framePage.goto("https://parent.example/");
    const embedded = framePage.frameLocator("iframe");
    await fill(embedded);
    await embedded.getByRole("button", { name: "Send message" }).click();
    await embedded
      .getByText("Thanks for reaching out.")
      .waitFor({ timeout: 10000 });
    for (const dest of [
      "https://other.example/",
      "https://other.example/nested",
    ]) {
      // Wait for Chrome's policy violation. The error document can commit
      // after the outer load event, especially for nested cross-site frames.
      const denied = framePage.waitForEvent("console", {
        predicate: (event) =>
          event.type() === "error" && event.text().includes("frame-ancestors"),
        timeout: 10000,
      });
      await Promise.all([denied, framePage.goto(dest)]);
      assert.equal(
        framePage
          .frames()
          .some((f) => f.url().startsWith("https://forms.example/embed/")),
        false,
      );
    }
    // Seed an installation-era published version without either new key.
    const legacyDb = new DatabaseSync(resolve(dir, localDb));
    embeddedId = randomBytes(16).toString("base64url");
    const legacyId = crypto.randomUUID();
    const legacyVersion = crypto.randomUUID();
    const legacyText = JSON.stringify({ ...legacyConfig, embed: true });
    try {
      legacyDb
        .prepare(
          "INSERT INTO forms(id,project,public,name,draft,created) VALUES(?,?,?,?,?,?)",
        )
        .run(legacyId, project, embeddedId, "Legacy", legacyText, Date.now());
      legacyDb
        .prepare("INSERT INTO versions VALUES(?,?,?,?)")
        .run(legacyVersion, legacyId, legacyText, Date.now());
      legacyDb
        .prepare("UPDATE forms SET status='active',version=? WHERE id=?")
        .run(legacyVersion, legacyId);
    } finally {
      legacyDb.close();
    }
    await framePage.goto("https://other.example/");
    await fill(embedded);
    await embedded.getByRole("button", { name: "Send message" }).click();
    await embedded
      .getByText("Thanks for reaching out.")
      .waitFor({ timeout: 10000 });
    assert.equal(
      (await latest()).filter((row) => row.form === legacyId).length,
      1,
    );
    console.log("Legacy iframe submission stored exactly once");
    await framePage.close();
    const legacyDraft = { ...before.draft };
    delete legacyDraft.frameParents;
    delete legacyDraft.discoverable;
    const updated = await ctx.patch(url, {
      headers: { ...headers, "If-Match": '"' + before.rev + '"' },
      data: {
        ...legacyDraft,
        fields: [
          ...before.draft.fields,
          { key: "extra", label: "Required now", type: "text", required: true },
        ],
      },
    });
    assert.equal(updated.status(), 200);
    await push((await updated.json()).rev);
    const policy = (await getForm()).live;
    assert.deepEqual(policy.frameParents, ["https://parent.example"]);
    assert.equal(policy.discoverable, false);
    const ids = async () => (await latest()).map((row) => row.id);
    const stored = await ids();
    const blocked = open.waitForResponse(
      (r) => r.url() === base + "/f/" + before.public,
    );
    await open.getByRole("button", { name: "Send message" }).click();
    assert.equal((await blocked).status(), 409);
    await expect(open.getByLabel("Message")).toHaveValue("Keep these answers");
    assert.deepEqual(await ids(), stored);
    await open.close();
    const liveForm = await getForm();
    const paused = await ctx.post(url + "/pause", {
      headers: { ...headers, "If-Match": '"' + liveForm.rev + '"' },
      data: {},
    });
    assert.equal(paused.status(), 200);
    assert.equal((await ctx.get(base + "/s/" + before.public)).status(), 404);
    const closed = await ctx.post(base + "/f/" + before.public, {
      data: { ...data, extra: "closed" },
    });
    assert.equal(closed.status(), 404);
    assert.deepEqual(await ids(), stored);
    console.log(
      "Chrome iframe ancestors, unchanged publish and changed required field passed",
    );
  }
  {
    const created = await request("/organizations/" + org + "/projects", {
      name: "Isolated project",
    });
    assert.equal(created.status(), 201);
    const isolated = (await created.json()).id;
    const inboxURL = base + "/app/inbox?project=" + project;
    const home = await page.goto(inboxURL);
    assert.match(
      home.headers()["content-security-policy"],
      /frame-ancestors 'none'/,
    );
    const workspace = page.getByRole("combobox", {
      name: "Workspace",
      exact: true,
    });
    const entry = page.locator("button.entry").first();
    await entry.click();
    const tag = page.locator('.drawer input[name="tags"]');
    await tag.fill("workspace-check");
    const saving = page.waitForResponse(
      (r) =>
        r.request().method() === "PATCH" && r.url().includes("/submissions/"),
    );
    await click("Save tags");
    const saved = await saving;
    assert.equal(saved.status(), 200);
    const savedId = saved.url().split("/").pop();
    await expect(page.locator("button.entry").first()).toContainText(
      "workspace-check",
    );
    await click("Close");
    await workspace.selectOption(isolated);
    await click("Inbox");
    await page.getByText("No responses here", { exact: true }).waitFor();
    await expect(page.locator(".drawer")).toHaveCount(0);
    await expect(page.locator("button.entry")).toHaveCount(0);
    await workspace.selectOption(project);
    await click("Inbox");
    await entry.waitFor();
    await page.reload();
    await entry.click();
    await expect(tag).toHaveValue("workspace-check");
    assert.deepEqual(
      (await latest())
        .filter((x) => x.tags.includes("workspace-check"))
        .map((x) => x.id),
      [savedId],
    );
    await click("Close");
    const roleDb = new DatabaseSync(resolve(dir, localDb));
    const setRole = (role) =>
      roleDb
        .prepare("UPDATE members SET role=? WHERE project=? AND user=?")
        .run(role, project, viewer.user);
    try {
      roleDb
        .prepare(
          "INSERT INTO members(project,user,role) VALUES(?,?,'operator')",
        )
        .run(project, viewer.user);
      const notes = path + "/submissions/" + savedId + "/notes";
      assert.equal(
        (
          await ctx.post(notes, {
            headers,
            data: { body: "Operator-only fixture" },
          })
        ).status(),
        201,
      );
      const search = async (id) =>
        await (
          await other.request.get(
            path + "/projects/" + id + "/submissions?q=Open%20tab",
          )
        ).json();
      assert.ok(
        (await search(project)).items.some((row) => row.id === savedId),
      );
      assert.equal((await search(isolated)).accessLost, true);
      await guest.clock.install();
      await guest.goto(inboxURL);
      await guest.bringToFront();
      await guest.locator("button.entry").first().click();
      await guest.getByText("Operator-only fixture").waitFor();
      await guest.locator('.drawer input[name="tags"]').fill("must-not-save");
      await guest.route(
        "**/submissions/" + savedId,
        async (route) => {
          assert.equal(setRole("viewer").changes, 1);
          await route.continue();
        },
        { times: 1 },
      );
      const denied = guest.waitForResponse(
        (r) =>
          r.url().endsWith("/submissions/" + savedId) &&
          r.request().method() === "PATCH",
      );
      await guest.getByRole("button", { name: "Save tags" }).click();
      assert.equal((await denied).status(), 403);
      await guest.clock.fastForward(31000);
      await guest.getByText(/Your project role changed/).waitFor();
      await expect(guest.locator(".drawer")).toHaveCount(0);
      await expect(guest.getByText("Operator-only fixture")).toHaveCount(0);
      assert.deepEqual(
        (await search(project)).items.find((row) => row.id === savedId).tags,
        [],
      );
      assert.deepEqual(
        (await latest()).find((row) => row.id === savedId).tags,
        ["workspace-check"],
      );
      assert.equal((await other.request.get(notes)).status(), 403);
      assert.equal(setRole("manager").changes, 1);
      assert.equal(
        (await other.request.get(path + projectPath + "/export")).status(),
        200,
      );
      assert.equal(
        (
          await other.request.get(path + "/projects/" + isolated + "/export")
        ).status(),
        404,
      );
      roleDb
        .prepare("DELETE FROM members WHERE project=? AND user=?")
        .run(project, viewer.user);
      assert.equal((await search(project)).accessLost, true);
      assert.equal((await other.request.get(notes)).status(), 404);
      console.log(
        "Role change during save, search and cross-project scope passed",
      );
    } finally {
      roleDb.close();
      await page.bringToFront();
    }
    console.log("Project switch, drawer reload and saved response ID passed");
  }
  // Setup, invitations and recovery share the 12/minute AUTH_RATE bucket on localhost.
  // Let earlier auth attempts expire even on fast runners. Keep production limits intact.
  const remaining = joinFinished + 61000 - Date.now();
  if (remaining > 0)
    await new Promise((resolve) => setTimeout(resolve, remaining));
  const recoveryStarted = Date.now();
  const second = await browser.newContext();
  const accountCall = (uri, data) =>
    second.request.post(path + uri, { headers, data });
  assert.equal(
    (await accountCall("/auth/login", { email, password })).status(),
    200,
  );
  assert.equal((await request("/account/revoke-others", {})).status(), 200);
  assert.equal((await second.request.get(path + "/me")).status(), 401);
  const replacement = randomBytes(24).toString("hex");
  assert.equal(
    (await accountCall("/auth/login", { email, password })).status(),
    200,
  );
  await page.goto(base + "/app");
  await click("Account");
  const currentField = page.getByLabel("Current password", { exact: true });
  await currentField.fill("incorrect-password");
  await page.getByLabel("New password", { exact: true }).fill(replacement);
  await page.getByLabel("Confirm new password", { exact: true }).fill(password);
  await click("Change password");
  await page.getByText("New passwords don’t match.").waitFor();
  await page
    .getByLabel("Confirm new password", { exact: true })
    .fill(replacement);
  await click("Change password");
  await page.getByText("Check your current password and try again.").waitFor();
  await currentField.fill(password);
  await click("Change password");
  await page.getByText(/Password changed\./).waitFor();
  assert.equal((await second.request.get(path + "/me")).status(), 401);
  assert.equal((await ctx.get(path + "/me")).status(), 200);
  assert.equal(
    (await accountCall("/auth/login", { email, password })).status(),
    401,
  );
  assert.equal(
    (
      await accountCall("/auth/login", { email, password: replacement })
    ).status(),
    200,
  );
  await second.clearCookies();
  const recovery = await request("/account/recovery", {});
  assert.equal(recovery.status(), 201);
  const reset = {
    email,
    password: randomBytes(24).toString("hex"),
    proof: (await recovery.json()).proof,
  };
  // Force a token creation failure only in the disposable local D1 database.
  const db = new DatabaseSync(resolve(dir, localDb));
  try {
    db.exec(
      "CREATE TRIGGER fail_token BEFORE INSERT ON verification BEGIN SELECT RAISE(ABORT, 'synthetic outage'); END",
    );
    const failed = await accountCall("/auth/recover", reset);
    assert.equal(failed.status(), 503);
    db.exec("DROP TRIGGER fail_token");
    assert.equal(db.prepare("SELECT count(*) AS n FROM recovery").get().n, 1);
  } finally {
    db.close();
  }
  const forgot = await second.newPage();
  await forgot.goto(base);
  await forgot.getByRole("button", { name: "Forgot password?" }).click();
  await forgot.getByLabel("Recovery code", { exact: true }).fill(reset.proof);
  if (!passwordSetup) await forgot.getByLabel("Email address").fill(email);
  await forgot.getByLabel("New password", { exact: true }).fill(reset.password);
  await forgot
    .getByLabel("Confirm new password", { exact: true })
    .fill(replacement);
  await forgot.getByRole("button", { name: "Reset and sign in" }).click();
  await forgot.getByText("New passwords don’t match.").waitFor();
  await forgot
    .getByLabel("Confirm new password", { exact: true })
    .fill(reset.password);
  const recovered = forgot.waitForResponse(path + "/auth/recover");
  const signedIn = forgot.waitForResponse(path + "/auth/login");
  await forgot.getByRole("button", { name: "Reset and sign in" }).click();
  assert.equal((await recovered).status(), 200, "Password recovery failed");
  assert.equal((await signedIn).status(), 200, "Post-recovery login failed");
  await forgot.getByRole("button", { name: "Account", exact: true }).waitFor();
  assert.equal((await second.request.get(path + "/me")).status(), 200);
  assert.equal((await ctx.get(path + "/me")).status(), 401);
  assert.equal((await accountCall("/auth/recover", reset)).status(), 403);
  assert.equal(
    (
      await accountCall("/auth/login", { email, password: replacement })
    ).status(),
    401,
  );
  const proofAgain = await accountCall("/account/recovery", {});
  assert.equal(proofAgain.status(), 201);
  const race = {
    ...reset,
    proof: (await proofAgain.json()).proof,
    password: randomBytes(24).toString("hex"),
  };
  // Lose the successful response after the Worker commits. Neither the
  // competing request nor a subsequent retry may use the proof again.
  const outcomes = [];
  await forgot.route("**/auth/recover", async (route) => {
    const response = await route.fetch();
    outcomes.push(response.status());
    if (response.ok()) await route.abort();
    else await route.fulfill({ response });
  });
  const attempts = await forgot.evaluate(async (data) => {
    const attempt = () =>
      fetch("/api/v1/auth/recover", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      })
        .then((r) => r.status)
        .catch(() => 0);
    return Promise.all([attempt(), attempt()]);
  }, race);
  assert.deepEqual(outcomes.sort(), [200, 403]);
  assert.deepEqual(attempts.sort(), [0, 403]);
  assert.equal((await accountCall("/auth/recover", race)).status(), 403);
  assert.equal((await second.request.get(path + "/me")).status(), 401);
  console.log(
    "Second device sign-out, one-time recovery and password change passed",
  );
  // Both hostnames resolve to this disposable loopback Worker. Never copy a
  // production key, database or browser session into this fixture.
  // The recovery race uses eleven of the twelve login attempts per minute.
  // Give the two host logins a fresh window on fast runners.
  const untilNextWindow = recoveryStarted + 61000 - Date.now();
  if (untilNextWindow > 0)
    await new Promise((resolve) => setTimeout(resolve, untilNextWindow));
  const alternate = "http://localhost:" + port;
  const migrated = await browser.newContext();
  const pinDb = new DatabaseSync(resolve(dir, localDb));
  const changePin = (from, to) => {
    pinDb.exec("BEGIN IMMEDIATE");
    try {
      const gate = pinDb
        .prepare(
          "UPDATE installation SET maintenance=1 WHERE id=1 AND origin=? AND maintenance=0",
        )
        .run(from);
      assert.equal(gate.changes, 1);
      pinDb.exec("DELETE FROM session");
      assert.equal(
        pinDb
          .prepare(
            "UPDATE installation SET origin=?,maintenance=0 WHERE id=1 AND origin=? AND maintenance=1",
          )
          .run(to, from).changes,
        1,
      );
      pinDb.exec("COMMIT");
    } catch (e) {
      pinDb.exec("ROLLBACK");
      throw e;
    }
  };
  const loginAt = async (origin) =>
    migrated.request.post(origin + "/api/v1/auth/login", {
      headers: { Origin: origin },
      data: { email, password: race.password },
    });
  try {
    assert.equal((await loginAt(base)).status(), 200);
    assert.equal((await migrated.request.get(path + "/me")).status(), 200);
    changePin(base, alternate);
    assert.equal((await migrated.request.get(path + "/me")).status(), 503);
    assert.equal((await migrated.request.get(hosted)).status(), 404);
    assert.equal((await loginAt(alternate)).status(), 200);
    assert.equal(
      (await migrated.request.get(alternate + "/api/v1/me")).status(),
      200,
    );
    assert.equal(
      (await migrated.request.get(hosted.replace(base, alternate))).status(),
      200,
    );
    const receipt = await migrated.request.post(
      endpoint.replace(base, alternate),
      { headers: { origin: alternate }, data },
    );
    assert.equal(receipt.status(), 201);
    assert.equal(receipt.headers()["access-control-allow-origin"], "*");
    const receiptId = (await receipt.json()).id;
    changePin(alternate, base);
    assert.equal((await migrated.request.get(path + "/me")).status(), 401);
    assert.equal((await migrated.request.get(hosted)).status(), 200);
    assert.equal(
      (await migrated.request.get(hosted.replace(base, alternate))).status(),
      404,
    );
    assert.equal(
      pinDb
        .prepare("SELECT count(*) n FROM submissions WHERE id=?")
        .get(receiptId).n,
      1,
    );
    console.log(
      "Host change, sign-in, new receipt, rollback and retired session passed",
    );
  } finally {
    pinDb.close();
    await migrated.close();
  }
} finally {
  await browser?.close();
  await server.close();
  console.log("Disposable state and screenshots:", dir);
}
