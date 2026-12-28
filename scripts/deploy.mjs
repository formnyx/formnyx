import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

// All operations use the same built configuration, including the name selected
// in Deploy to Cloudflare. Never fall back to the original template's Worker.
function builtConfig() {
  const file = ".wrangler/deploy/config.json";
  const { configPath } = JSON.parse(readFileSync(file, "utf8"));
  return resolve(dirname(file), configPath);
}

function wrangler(config) {
  return (args, capture = false) => {
    const result = spawnSync(
      process.execPath,
      ["node_modules/wrangler/bin/wrangler.js", ...args, "--config", config],
      {
        encoding: "utf8",
        stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
        env: { ...process.env, NO_COLOR: "1", WRANGLER_HIDE_BANNER: "true" },
      },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) {
      // Wrangler 4.176.2 returns a distinct error for a Worker not yet created.
      // Authorization, configuration and network failures must never rotate keys.
      if (
        args[0] === "secret" &&
        /Worker "[a-zA-Z0-9_-]+" not found\./.test(result.stderr) &&
        result.stderr.includes("If this is a new Worker")
      )
        return [];
      if (capture) console.error(result.stderr);
      throw Error(
        "Wrangler " +
          args[0] +
          " failed. Check the deployment target and permissions.",
      );
    }
    if (capture) return JSON.parse(result.stdout);
  };
}

const markerPrefix = "FORMNYX_RESOURCES_";

// Remember generated bindings across clean Workers Builds checkouts. Only public
// resource identifiers appear in the marker name. Never read a secret value.
export function isolate(run, config, save, marker) {
  let suffix, id;
  if (marker) {
    const match = /^FORMNYX_RESOURCES_([a-f0-9]{12})_([a-f0-9]{32})$/.exec(
      marker,
    );
    if (!match)
      throw Error("Invalid Formnyx resource marker. Check Worker secrets.");
    suffix = match[1];
    id = match[2].replace(
      /^(.{8})(.{4})(.{4})(.{4})(.{12})$/,
      "$1-$2-$3-$4-$5",
    );
  } else suffix = randomBytes(6).toString("hex");
  const base = config.name.slice(0, 40) + "-" + suffix;
  const name = base + "-db",
    queue = base + "-jobs";
  const db = config.d1_databases.find((d) => d.binding === "DB");
  const jobs = config.queues.producers.find((p) => p.binding === "JOBS");
  const consumer = config.queues.consumers.find((c) => c.queue === jobs.queue);
  if (!db || !consumer) throw Error("Missing DB or JOBS configuration");
  if (!marker) {
    run(["d1", "create", name, "--no-update-config"]);
    id = run(["d1", "list", "--json"], true).find(
      (row) => row.name === name,
    )?.uuid;
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))
      throw Error("Cannot verify new D1 database " + name);
    run(["queues", "create", queue]);
    marker = markerPrefix + suffix + "_" + id.replaceAll("-", "");
  }
  db.database_id = id;
  db.database_name = name;
  jobs.queue = consumer.queue = queue;
  save(config);
  console.log("Using dedicated D1 " + name + " and queue " + queue);
  return { id, marker };
}

export function deploy(run, databaseId, resources) {
  let marker;
  function hasMaster() {
    const bindings = run(["secret", "list", "--format", "json"], true);
    if (
      !Array.isArray(bindings) ||
      !bindings.every((b) => typeof b?.name === "string")
    )
      throw Error(
        "Cannot verify Worker secrets. Stopping without changes to keys.",
      );
    const markers = bindings.filter((b) => b.name.startsWith(markerPrefix));
    if (markers.length > 1) throw Error("Ambiguous Formnyx resource markers");
    if (bindings.some((b) => b.name === "APP_MASTER_KEY")) {
      if (markers.length) databaseId = resources.select(markers[0].name).id;
      return true;
    }
    if (bindings.some((b) => b.name !== "OWNER_SETUP_PASSWORD"))
      throw Error(
        "Existing Worker has secrets but no APP_MASTER_KEY. Check the target and restore the original key.",
      );
    return false;
  }
  function publish() {
    const args = ["deploy", "--keep-vars"];
    if (databaseId) args.push("--var", "FORMNYX_D1_ID:" + databaseId);
    return args;
  }
  function inspect(sql) {
    const [response] = run(
      ["d1", "execute", "DB", "--remote", "--json", "--command", sql],
      true,
    );
    if (response?.success !== true || response.results?.length !== 1)
      throw Error("Cannot verify D1. Check the DB binding and permissions.");
    return response.results[0];
  }
  const existing = hasMaster();
  if (!existing) {
    const schema = inspect(
      "SELECT count(*) AS tables_found, count(CASE WHEN name='installation' THEN 1 END) AS installed FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name!='d1_migrations'",
    );
    const conflict =
      "D1 already in use. Choose Create new for DB and JOBS or restore the original master key for an existing installation.";
    if (schema.tables_found !== 0) {
      if (schema.installed !== 1) throw Error(conflict);
      const state = inspect(
        "SELECT owner IS NOT NULL AS claimed, origin, key_check IS NOT NULL AS keyed, maintenance FROM installation WHERE id=1",
      );
      if (state.claimed || state.keyed || state.maintenance) {
        // Only split when the recorded Cloudflare hostname proves this is a
        // different Worker. A lost master key must never silently reset a site.
        const owner =
          /^https:\/\/([a-z0-9-]+)\.[a-z0-9-]+\.workers\.dev$/i.exec(
            state.origin,
          );
        if (
          !resources ||
          !state.claimed ||
          !owner ||
          owner[1].toLowerCase() === resources.name.toLowerCase()
        )
          throw Error(conflict);
        console.log(
          "D1 belongs to a different Worker. Creating separate resources.",
        );
        const selected = resources.select();
        databaseId = selected.id;
        marker = selected.marker;
      }
    }
  }
  run(["d1", "migrations", "apply", "DB", "--remote"]);
  if (existing) return run(publish());

  // A claimed database must never be given a replacement key. On failure the
  // lease expires so another build can recover without manual database edits.
  const lease = run(
    [
      "d1",
      "execute",
      "DB",
      "--remote",
      "--json",
      "--command",
      "UPDATE installation SET provision_until=unixepoch()+900 WHERE id=1 AND owner IS NULL AND key_check IS NULL AND maintenance=0 AND coalesce(provision_until,0)<=unixepoch() RETURNING id",
    ],
    true,
  );
  if (lease?.[0]?.success !== true || lease[0].results?.[0]?.id !== 1)
    throw Error(
      "Cannot initialize keys. Check for a deployment in progress or an existing installation missing its original master key.",
    );
  if (hasMaster()) return run(publish());

  const dir = mkdtempSync(join(tmpdir(), "formnyx-deploy-"));
  const file = join(dir, "secrets.json");
  try {
    const key = () => randomBytes(32).toString("base64url");
    writeFileSync(
      file,
      JSON.stringify({
        APP_MASTER_KEY: key(),
        FORMNYX_SETUP_KEY: key(),
        ...(marker ? { [marker]: "1" } : {}),
      }),
      { flag: "wx", mode: 0o600 },
    );
    run([...publish(), "--secrets-file", file]);
    console.log(
      "Open your deployed site to create your account. Use the owner password you chose during deployment if prompted.",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--config"))
    throw Error("Expected --config <built Worker configuration>");
  const config = args[1] || builtConfig();
  const built = JSON.parse(readFileSync(config, "utf8"));
  const run = wrangler(config);
  deploy(run, built.d1_databases.find((d) => d.binding === "DB")?.database_id, {
    name: built.name,
    select: (marker) =>
      isolate(
        run,
        built,
        (value) => writeFileSync(config, JSON.stringify(value)),
        marker,
      ),
  });
}
