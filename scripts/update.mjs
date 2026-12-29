import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { installed, newer, upstream } from "../shared/update.ts";
const paths = [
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
  "package.json",
  "package-lock.json",
  "vite.config.ts",
  "tsconfig.json",
  ".node-version",
];
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const lock = "formnyx.lock";
function digest(tree) {
  return createHash("sha256")
    .update(
      git(
        "ls-tree",
        "-r",
        tree,
        "--",
        ...paths.filter((p) => p !== "package.json"),
      ),
    )
    .update(
      JSON.stringify({
        ...JSON.parse(git("show", tree + ":package.json")),
        name: "formnyx",
      }),
    )
    .digest("hex");
}
function guard(ok, reason) {
  if (!ok) throw Error(reason);
}
export function verifyTree(tree, version) {
  const before = JSON.parse(readFileSync(lock, "utf8"));
  guard(
    before.version === installed && digest("HEAD") === before.digest,
    "Local changes detected. Review manually.",
  );
  const next = JSON.parse(git("show", tree + ":" + lock));
  guard(
    next.version === version && newer(version) && next.digest === digest(tree),
    "Invalid or outdated release",
  );
  guard(
    before.config === next.config &&
      git("rev-parse", tree + ":wrangler.jsonc") === next.config,
    "Worker configuration changed. Review manually.",
  );
  guard(
    git("show", tree + ":shared/update.ts").includes(
      'export const installed = "' + version + '";',
    ),
    "Missing version marker",
  );
  guard(
    !git(
      "diff",
      "--name-only",
      "--no-renames",
      "--diff-filter=MD",
      "HEAD",
      tree,
      "--",
      "migrations",
    ),
    "Historical migration changed",
  );
}
if (import.meta.main) {
  if (process.argv[2] === "--check-release") {
    const manifest = JSON.parse(readFileSync(lock, "utf8"));
    guard(
      manifest.version === installed &&
        manifest.digest === digest("HEAD") &&
        manifest.config === git("rev-parse", "HEAD:wrangler.jsonc"),
      "Stale formnyx.lock. Stage managed changes and run node scripts/update.mjs --prepare-release.",
    );
  } else if (process.argv[2] === "--prepare-release") {
    const tree = git("write-tree");
    writeFileSync(
      lock,
      JSON.stringify(
        {
          version: installed,
          digest: digest(tree),
          config: git("rev-parse", tree + ":wrangler.jsonc"),
        },
        null,
        2,
      ) + "\n",
    );
  } else {
    const { VERSION, REVISION, GITHUB_REPOSITORY, GITHUB_REF } = process.env;
    guard(
      GITHUB_REPOSITORY &&
        GITHUB_REPOSITORY.toLowerCase() !== upstream &&
        GITHUB_REF === "refs/heads/main",
      "Installation main only",
    );
    guard(
      newer(VERSION) && /^[a-f0-9]{40}$/.test(REVISION),
      "Expected a newer stable release",
    );
    guard(!git("status", "--porcelain"), "Clean checkout required");
    const latest = await fetch(
      "https://api.github.com/repos/" + upstream + "/releases/latest",
      { redirect: "error", signal: AbortSignal.timeout(15000) },
    );
    guard(
      latest.ok && (await latest.json()).tag_name === "v" + VERSION,
      "Release changed",
    );
    git(
      "fetch",
      "--no-tags",
      "--depth=1",
      "https://github.com/" + upstream + ".git",
      "refs/tags/v" + VERSION,
    );
    guard(
      git("rev-parse", "FETCH_HEAD^{commit}") === REVISION,
      "Release tag changed",
    );
    applyRelease(REVISION, VERSION);
  }
}
export function applyRelease(REVISION, VERSION) {
  verifyTree(REVISION, VERSION);
  const localName = JSON.parse(readFileSync("package.json", "utf8")).name;
  git(
    "restore",
    "--source=" + REVISION,
    "--staged",
    "--worktree",
    "--",
    ...paths,
    lock,
  );
  if (localName && localName !== "formnyx") {
    const next = JSON.parse(readFileSync("package.json", "utf8"));
    next.name = localName;
    writeFileSync("package.json", JSON.stringify(next, null, 2) + "\n");
    git("add", "package.json");
  }
  guard(
    digest(git("write-tree")) === JSON.parse(readFileSync(lock, "utf8")).digest,
    "Incomplete update",
  );
  git(
    "-c",
    "user.name=github-actions[bot]",
    "-c",
    "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "commit",
    "-m",
    "Update Formnyx to v" + VERSION,
  );
}
