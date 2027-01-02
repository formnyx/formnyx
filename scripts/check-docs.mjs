import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";

const read = (file) => readFileSync(file, "utf8");
const base = "https://github.com/formnyx/formnyx";
const button = "https://deploy.workers.cloudflare.com/?url=" + base;
for (const file of ["README.md", "docs/deploy.md", "site/index.html"])
  assert.ok(read(file).includes(button), "Missing deploy target in " + file);
const pkg = JSON.parse(read("package.json"));
const lock = JSON.parse(read("package-lock.json"));
assert.equal(lock.version, pkg.version);
assert.equal(lock.packages[""].version, pkg.version);
assert.ok(
  read("shared/update.ts").includes(
    `export const installed = "${pkg.version}";`,
  ),
);
const wrangler = JSON.parse(
  read("wrangler.jsonc").replace(/,(\s*[}\]])/g, "$1"),
);
assert.equal(wrangler.preview_urls, false);
// Installation copies can customize their Worker configuration.
if (
  process.env.GITHUB_REPOSITORY === "formnyx/formnyx" &&
  process.env.GITHUB_ACTIONS === "true"
) {
  assert.ok(
    wrangler.send_email?.some((entry) => entry.name === "EMAIL"),
    "Missing native email binding",
  );
  execFileSync(process.execPath, ["scripts/update.mjs", "--check-release"], {
    stdio: "inherit",
  });
}
assert.equal(wrangler.d1_databases[0].binding, "DB");
assert.equal(
  wrangler.queues.producers[0].queue,
  wrangler.queues.consumers[0].queue,
);
assert.ok(
  !wrangler.d1_databases[0].database_id ||
    wrangler.d1_databases[0].database_id !== "replace-me",
  "Set a real generated binding in your copy",
);
assert.equal(pkg.scripts.deploy, "node scripts/deploy.mjs");
assert.equal(
  pkg.scripts["db:migrate"],
  "wrangler d1 migrations apply DB --remote",
);
if (!wrangler.d1_databases[0].database_id || existsSync(".dev.vars.example"))
  assert.equal(read(".dev.vars.example").trim(), "OWNER_SETUP_PASSWORD=");
assert.ok(pkg.cloudflare.bindings.OWNER_SETUP_PASSWORD.description);
assert.equal(wrangler.vars?.OWNER_SETUP_PASSWORD, undefined);
assert.ok(!existsSync(".env.example"));
for (const name of [
  "APP_MASTER_KEY",
  "BOOTSTRAP_SECRET",
  "FORMNYX_SETUP_KEY",
]) {
  assert.equal(pkg.cloudflare.bindings[name], undefined);
  assert.equal(wrangler.vars?.[name], undefined);
}
for (const folder of [".", "docs", "verification"]) {
  for (const name of readdirSync(folder).filter((x) => x.endsWith(".md"))) {
    const path = resolve(folder, name);
    for (const match of read(path).matchAll(/\]\(([^\s)]+)\)/g)) {
      const link = match[1].split("#")[0];
      if (!link || link.startsWith("http")) continue;
      assert.ok(
        existsSync(resolve(dirname(path), link)),
        name + " links to missing " + link,
      );
    }
  }
}
const html = read("site/index.html");
const schema = JSON.parse(
  html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1],
);
assert.equal(schema.codeRepository, base);
for (const [, asset] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
  if (!asset.startsWith("https:"))
    assert.ok(
      existsSync(resolve("site", asset)),
      "Missing site asset " + asset,
    );
}
const card = readFileSync("site/assets/social.png");
assert.deepEqual([card.readUInt32BE(16), card.readUInt32BE(20)], [1280, 640]);
assert.ok(card.length < 1000000);
for (const path of ["README.md", "docs/compare.md", "site/index.html"]) {
  const doc = read(path);
  for (const source of [
    "https://help.formspree.io/articles/account-management/account-limits",
    "https://web3forms.com/pricing",
    "https://formspark.io/pricing",
  ])
    assert.ok(
      doc.includes(source),
      path + " needs a comparison source for " + source,
    );
  assert.doesNotMatch(doc, /\bunlimited (?:form )?submissions\b/i);
}
assert.match(read("index.html"), /noindex/);
console.log(
  "Deploy links, automatic key setup, queue mapping, local docs and project metadata verified.",
);
