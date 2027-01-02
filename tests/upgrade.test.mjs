import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
test("A pinned update preserves the installation config and rejects custom source", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "formnyx-upgrade-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (cmd, ...args) =>
    execFileSync(cmd, args, {
      cwd: dir,
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  const git = (...args) => run("git", ...args);
  const write = (file, s) => writeFileSync(join(dir, file), s);
  const stage = () => git("add", "-A");
  const commit = (msg) => {
    stage();
    git("commit", "-m", msg);
  };
  git("init", "-b", "main");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "test@example.org");
  git("config", "core.autocrlf", "false");
  for (const folder of [
    "src",
    "shared",
    "public",
    "worker",
    "scripts",
    "migrations",
    "tools",
    "tests",
    "site",
    "docs",
  ]) {
    mkdirSync(join(dir, folder));
    write(folder + "/fixture", "data");
  }
  for (const file of [
    "index.html",
    "package-lock.json",
    "vite.config.ts",
    "tsconfig.json",
    ".node-version",
  ])
    write(file, "data");
  write("package.json", '{"name":"formnyx","type":"module"}');
  write("wrangler.jsonc", "template");
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  write(".github/workflows/formnyx-update.yml", "workflow");
  const shared = readFileSync("shared/update.ts", "utf8");
  const script = resolve("scripts/update.mjs");
  write("scripts/update.mjs", readFileSync(script));
  function release(version) {
    write(
      "shared/update.ts",
      shared.replace(/installed = "[^"]+"/, 'installed = "' + version + '"'),
    );
    stage();
    run(process.execPath, "scripts/update.mjs", "--prepare-release");
    commit(version);
    run(process.execPath, "scripts/update.mjs", "--check-release");
  }
  release("0.1.0");
  const first = git("rev-parse", "HEAD");
  write("src/fixture", "new");
  release("1.0.0");
  const revision = git("rev-parse", "HEAD");
  git("switch", "-c", "installation", first);
  write("package.json", '{"name":"example-installation","type":"module"}');
  write("wrangler.jsonc", "installation");
  commit("custom config");
  const apply = () =>
    run(
      process.execPath,
      "--input-type=module",
      "-e",
      "import {applyRelease} from '" +
        pathToFileURL(join(dir, "scripts/update.mjs")).href +
        "';applyRelease('" +
        revision +
        "','1.0.0')",
    );
  apply();
  assert.equal(
    JSON.parse(git("show", "HEAD:package.json")).name,
    "example-installation",
  );
  assert.equal(git("show", "HEAD:wrangler.jsonc"), "installation");
  assert.equal(git("show", "HEAD:src/fixture"), "new");
  git("switch", "-c", "custom", first);
  write("src/fixture", "my changes");
  commit("custom");
  assert.throws(
    () => run(process.execPath, "scripts/update.mjs", "--check-release"),
    /Stale formnyx.lock/,
  );
  assert.throws(apply, /Local changes detected/);
  assert.equal(git("show", "HEAD:src/fixture"), "my changes");

  // Rehearse the reviewed upgrade from a different installation repository.
  const installer = resolve("scripts/install-updates.mjs");
  for (const email of [
    undefined,
    [{ name: "OTHER" }],
    [{ name: "EMAIL", destination_address: "owner@example.org" }],
  ]) {
    const copy = mkdtempSync(join(tmpdir(), "formnyx-install-"));
    t.after(() => rmSync(copy, { recursive: true, force: true }));
    git("clone", "--quiet", "-b", "main", dir, copy);
    const local = (...args) => git("-C", copy, ...args);
    local("switch", "-C", "main", first);
    local("config", "user.name", "Fixture");
    local("config", "user.email", "test@example.org");
    const settings = {
      name: "personal",
      assets: { run_worker_first: ["/app", "/invite"] },
      d1_databases: [{ binding: "DB", database_id: "original" }],
      queues: { producers: [{ binding: "JOBS", queue: "original" }] },
      send_email: email,
    };
    writeFileSync(join(copy, "wrangler.jsonc"), JSON.stringify(settings));
    local("commit", "-am", "Install");
    local("fetch", "origin", "main");
    execFileSync(process.execPath, [installer], { cwd: copy, stdio: "pipe" });
    assert.equal(
      local("branch", "--show-current"),
      "install-formnyx-updates-" + revision.slice(0, 8),
    );
    const updated = JSON.parse(
      local("show", ":wrangler.jsonc").replace(/,(\s*[}\]])/g, "$1"),
    );
    assert.deepEqual(updated, {
      ...settings,
      assets: { run_worker_first: ["/app", "/app/*", "/invite"] },
      send_email:
        email?.[0].name === "EMAIL"
          ? email
          : [{ name: "EMAIL" }, ...(email ?? [])],
    });
    assert.equal(local("show", ":src/fixture"), "new");
  }
});
