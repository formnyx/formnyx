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
const workflow = ".github/workflows/formnyx-update.yml";
for (const file of ["formnyx.lock", workflow]) {
  if (git("diff", "--name-only", seed, "HEAD", "--", file))
    throw Error("Custom update files. Review manually.");
}
if (
  git(
    "diff",
    "--name-only",
    "--no-renames",
    "--diff-filter=MD",
    seed,
    source,
    "--",
    "migrations",
  )
)
  throw Error("Historical migration changed. Review manually.");
const routes = settings.assets?.run_worker_first;
if (!Array.isArray(routes) || !routes.includes("/app"))
  throw Error("Review the Worker asset routing manually.");
let updated = config;
if (!routes.includes("/app/*"))
  updated = updated.replace('"/app"', '"/app", "/app/*"');
// Preserve restricted sender and recipient lists on existing bindings.
const mail = settings.send_email ?? [];
if (!Array.isArray(mail) || mail.filter((x) => x.name === "EMAIL").length > 1)
  throw Error("Review the Worker email bindings manually.");
if (!mail.some((x) => x.name === "EMAIL")) {
  updated = settings.send_email
    ? updated.replace(
        /"send_email"\s*:\s*\[/,
        '"send_email": [{ "name": "EMAIL" },',
      )
    : updated.replace(
        /"d1_databases"\s*:/,
        '"send_email": [{ "name": "EMAIL" }],\n  "d1_databases":',
      );
}
const checked = JSON.parse(updated.replace(/,(\s*[}\]])/g, "$1"));
if (
  !checked.assets.run_worker_first.includes("/app/*") ||
  !checked.send_email?.some((x) => x.name === "EMAIL")
)
  throw Error("Review dashboard routing and email bindings manually.");
const branch = "install-formnyx-updates-" + source.slice(0, 8);
git("switch", "-c", branch);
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
  `Upgrade staged on ${branch}. Review git diff --cached before committing. Nothing was pushed.`,
);
