import { api } from "./identity";
import { body, fresh, Problem, type C } from "./core";
import {
  destination,
  installed,
  newer,
  upstream,
  validVersion,
  type UpdateStatus,
} from "../shared/update";
declare global {
  interface Env {
    FORMNYX_UPDATER?: string;
  }
}
const headers = {
  "User-Agent": "Formnyx-updater",
  Accept: "application/vnd.github+json",
};
function owner(c: C) {
  if (c.get("owner") !== c.get("user")) throw new Problem(403, "FORBIDDEN");
  return destination(c.env.FORMNYX_UPDATER);
}
const unavailable = () =>
  new Problem(
    502,
    "UPDATE_CHECK_FAILED",
    "GitHub could not confirm the stable release. Review releases on GitHub or check again later. Your installation is unchanged.",
  );
export async function check(
  repo: string | null,
  request: typeof fetch = fetch,
): Promise<UpdateStatus> {
  const base = "https://api.github.com/repos/" + upstream;
  const get = (url: string) =>
    request(base + url, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
  const result: UpdateStatus = {
    current: installed,
    latest: null,
    available: false,
    repo,
    revision: null,
  };
  try {
    const res = await get("/releases/latest").catch(() => null);
    if (!res || res.status === 403 || res.status === 429 || res.status >= 500) {
      // GitHub API limits may be shared across Workers. Only use the public
      // redirect for display. Never dispatch without an API-verified revision.
      const page = "https://github.com/" + upstream + "/releases";
      const fallback = await request(page + "/latest", {
        method: "HEAD",
        headers: { "User-Agent": headers["User-Agent"] },
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
      });
      const location = fallback.headers.get("location");
      if (fallback.status !== 302 || !location) throw unavailable();
      const target = new URL(location, page).href;
      if (target === page) return result;
      const prefix = page + "/tag/v";
      const version = target.slice(prefix.length);
      if (!target.startsWith(prefix) || !validVersion(version))
        throw unavailable();
      return { ...result, latest: version, listingOnly: true };
    }
    if (res.status === 404) return result;
    if (!res.ok) throw unavailable();
    const release = await res.json<{
      tag_name: string;
      draft: boolean;
      prerelease: boolean;
    }>();
    if (
      release.draft !== false ||
      release.prerelease !== false ||
      !release.tag_name.startsWith("v") ||
      !validVersion(release.tag_name.slice(1))
    )
      throw unavailable();
    result.latest = release.tag_name.slice(1);
    if (newer(result.latest)) {
      const ref = await get("/commits/" + release.tag_name);
      if (!ref.ok) throw unavailable();
      const { sha } = await ref.json<{ sha: string }>();
      if (!/^[a-f0-9]{40}$/.test(sha)) throw unavailable();
      result.revision = sha;
      result.available = true;
    }
    return result;
  } catch {
    throw unavailable();
  }
}
export async function dispatch(
  target: { repo: string; token: string },
  status: UpdateStatus,
  input: Record<string, unknown>,
  request: typeof fetch = fetch,
) {
  if (
    !status.available ||
    !status.latest ||
    !status.revision ||
    status.latest !== input.version ||
    status.revision !== input.revision
  )
    throw new Problem(
      409,
      "UPDATE_CHANGED",
      "Release changed. Check for updates again.",
    );
  const url =
    "https://api.github.com/repos/" +
    target.repo +
    "/actions/workflows/formnyx-update.yml/dispatches";
  const response = await request(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      ...headers,
      Authorization: "Bearer " + target.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ref: "main",
      inputs: { version: status.latest, revision: status.revision },
    }),
  }).catch(() => null);
  if (!response)
    throw new Problem(
      502,
      "UPDATE_UNCONFIRMED",
      "Check GitHub Actions before retrying. The request may have arrived.",
    );
  if (!response.ok)
    throw new Problem(
      502,
      "UPDATE_REJECTED",
      "GitHub declined the request. Check the repository, workflow and token permissions.",
    );
}
api.get("/settings/updates", async (c) => {
  const target = owner(c);
  return c.json(await check(target?.repo ?? null));
});
api.post("/settings/updates", async (c) => {
  const target = owner(c);
  fresh(c);
  if (!target)
    throw new Problem(
      409,
      "UPDATER_DISABLED",
      "Connect the installation repository first.",
    );
  const input = await body(c);
  await dispatch(
    target,
    await check(target.repo),
    input as Record<string, unknown>,
  );
  return c.json({ queued: true }, 202);
});
api.get("/settings/version", (c) => {
  owner(c);
  return c.json({ version: installed });
});
