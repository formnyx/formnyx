import { useEffect, useState } from "react";
import { RefreshCw, Download } from "lucide-react";
import { api, message } from "./client";
import { installed, upstream, type UpdateStatus } from "../shared/update";
const path = "/settings/updates",
  github = "https://github.com/";
export function Updates() {
  const [data, set] = useState<UpdateStatus>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [confirm, review] = useState(false),
    [pending, track] = useState(""),
    [done, finish] = useState(false);
  async function check() {
    wait(true);
    fail("");
    review(false);
    try {
      set(await api<UpdateStatus>(path));
    } catch (e) {
      set(undefined);
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void check();
  }, []);
  useEffect(() => {
    if (!pending) return;
    let attempts = 0,
      active = true;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const { version } = await api<{ version: string }>("/settings/version");
        if (active && version === pending) {
          const health = await fetch("/healthz", { cache: "no-store" });
          if (
            !health.ok ||
            ((await health.json()) as { ready?: boolean }).ready !== true ||
            !active
          )
            throw Error("Readiness pending");
          finish(true);
          track("");
          return;
        }
      } catch {
        /* Deployment or session transition. */
      }
      if (active && ++attempts >= 30) {
        track("");
        fail(
          "Update not confirmed. Check GitHub Actions and Cloudflare Builds before retrying.",
        );
      }
    }, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [pending]);
  async function install() {
    if (!data?.latest || busy) return;
    wait(true);
    fail("");
    try {
      await api(path, "POST", {
        version: data.latest,
        revision: data.revision,
      });
      track(data.latest);
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
      review(false);
    }
  }
  return (
    <div className="stack">
      <section className="panel stack">
        <details>
          <summary>Update and rollback checklist</summary>
          <ol>
            <li>
              Verify a recent encrypted backup and record the D1 bookmark.
            </li>
            <li>
              Record your current Worker version and review migration
              compatibility.
            </li>
            <li>
              Watch GitHub Actions and Cloudflare Deployments separately. A
              queued request can still fail.
            </li>
            <li>
              After deployment check sign-in, a hosted form and a test response.
              Roll back code only if the database remains compatible.
            </li>
          </ol>
          <a href="/healthz" target="_blank" rel="noreferrer">
            Check installation readiness ↗
          </a>
        </details>
        <small>Installed version · v{data?.current ?? installed}</small>
        <h2 role="status">
          {done
            ? "Update installed"
            : pending
              ? "Updating to v" + pending + "…"
              : busy
                ? "Contacting GitHub…"
                : !data
                  ? "Release check unavailable"
                  : data.listingOnly
                    ? "Latest GitHub release · v" + data.latest
                    : data.available
                      ? "Version " + data.latest + " available"
                      : data.latest
                        ? "No newer stable version"
                        : "No stable release published yet"}
        </h2>
        {data?.listingOnly && (
          <p>
            GitHub showed a release but its revision could not be verified.
            Check again later to enable installation.
          </p>
        )}
        {data && !data.latest && (
          <p>
            Updates appear here when Formnyx publishes a stable version. Changes
            on the main branch require a separate manual upgrade.
          </p>
        )}
        {!data?.latest && !busy && (
          <div className="row">
            <a
              href={github + upstream + "/releases"}
              target="_blank"
              rel="noreferrer"
            >
              View GitHub releases
            </a>
            <a
              href={
                github +
                upstream +
                "/blob/main/docs/updates.md#older-installations"
              }
              target="_blank"
              rel="noreferrer"
            >
              Manual upgrade guide
            </a>
          </div>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {done ? (
          <button className="primary" onClick={() => location.reload()}>
            Reload Formnyx
          </button>
        ) : pending ? (
          <p>
            GitHub accepted the request. Waiting for this Worker to report the
            new version. You can leave this page.
          </p>
        ) : (
          <>
            {data?.latest && (
              <a
                href={github + upstream + "/releases/tag/v" + data.latest}
                target="_blank"
                rel="noreferrer"
              >
                Read release notes
              </a>
            )}
            {confirm ? (
              <>
                <p>
                  This updates main in {data?.repo} and can trigger a live
                  deployment and database migrations. Verify your backup before
                  continuing.
                </p>
                <div className="row">
                  <button disabled={busy} onClick={() => review(false)}>
                    Cancel
                  </button>
                  <button className="primary" disabled={busy} onClick={install}>
                    Confirm update
                  </button>
                </div>
              </>
            ) : (
              <div className="toolbar">
                <button disabled={busy} onClick={check}>
                  <RefreshCw />
                  Check again
                </button>
                {data?.available && data.repo && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => review(true)}
                  >
                    <Download />
                    Update now
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </section>
      <section className="panel stack">
        <h3>Installation repository</h3>
        {!data ? (
          <p>Connection status unavailable until the release check succeeds.</p>
        ) : data.repo ? (
          <a
            href={github + data.repo + "/actions/workflows/formnyx-update.yml"}
            target="_blank"
            rel="noreferrer"
          >
            View update runs · {data.repo}
          </a>
        ) : (
          <p>
            Connect your installation copy once to enable updates. Keep the
            GitHub token in Cloudflare Worker secrets.
          </p>
        )}
        <a
          href={github + upstream + "/blob/main/docs/updates.md"}
          target="_blank"
          rel="noreferrer"
        >
          Setup and troubleshooting
        </a>
      </section>
    </div>
  );
}
