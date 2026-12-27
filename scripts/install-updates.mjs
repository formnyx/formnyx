// Run from a clean installation clone after fetching the official main branch.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const managed = [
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
  "index.html",

  "package-lock.json",
  "vite.config.ts",
  "tsconfig.json",
  ".node-version",
];
if (git("status", "--porcelain") || git("branch", "--show-current") !== "main")
  throw Error("Start on a clean main branch.");
const source = git("rev-parse", "FETCH_HEAD^{commit}");
const config = readFileSync("wrangler.jsonc", "utf8");
const settings = JSON.parse(config.replace(/,(\s*[}\]])/g, "$1"));
if (
  !settings.d1_databases?.find((x) => x.binding === "DB" && x.database_id) ||
  !settings.queues?.producers?.find((x) => x.binding === "JOBS")
)
  throw Error("Check the installation D1 and queue bindings before upgrading.");
const snapshot = (tree) => git("ls-tree", "-r", tree, "--", ...managed);
const current = snapshot("HEAD");
const pkg = git("show", "HEAD:package.json");
const localName = JSON.parse(pkg).name;
if (localName !== "formnyx" && localName !== settings.name)
  throw Error("Custom package name. Review manually.");
const seed = git("rev-list", "--max-count=250", source)
  .split("\n")
  .find(
    (id) =>
      snapshot(id) === current &&
      git("show", id + ":package.json") ===
        pkg.replace(JSON.stringify(localName), JSON.stringify("formnyx")),
  );
if (!seed)
  throw Error(
    "Your code differs from the official template. No changes made. Merge manually.",
  );
for (const file of ["formnyx.lock", ".github/workflows/formnyx-update.yml"]) {
  if (git("ls-files", file))
    throw Error("Updater already present. Use Updates or review manually.");
}
const updated = config.includes('"/app/*"')
  ? config
  : config.replace('"/app",', '"/app", "/app/*",');
if (!updated.includes('"/app/*"'))
  throw Error("Review the Worker asset routing manually.");
git("switch", "-c", "install-formnyx-updates");
git(
  "restore",
  "--source=" + source,
  "--worktree",
  "--staged",
  "--",
  ...managed,
  "formnyx.lock",
  ".github/workflows/formnyx-update.yml",
);
const pkgNext = git("show", source + ":package.json").replace(
  '"formnyx"',
  JSON.stringify(localName),
);
writeFileSync("package.json", pkgNext + "\n");
git("add", "package.json");
writeFileSync("wrangler.jsonc", updated);
git("add", "wrangler.jsonc");
console.log(
  "Upgrade staged on install-formnyx-updates. Review git diff --cached before committing. Nothing was pushed.",
);
