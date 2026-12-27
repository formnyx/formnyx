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
  }
  release("0.1.0");
  const first = git("rev-parse", "HEAD");
  write("src/fixture", "new");
  release("0.2.0");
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
        pathToFileURL(script).href +
        "';applyRelease('" +
        revision +
        "','0.2.0')",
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
  assert.throws(apply, /Local changes detected/);
  assert.equal(git("show", "HEAD:src/fixture"), "my changes");
});
