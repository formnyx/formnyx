import { useEffect, useState } from "react";
import {
  Activity,
  RefreshCw,
  CheckCircle2,
  CircleAlert,
  Clock3,
} from "lucide-react";
import { api, date, message } from "./client";
import { guides, type Check } from "../shared/guides";
import "./setup.css";
const labels = {
  ready: "Ready",
  verifying: "Waiting",
  error: "Needs attention",
  needs_action: "Set up",
  degraded: "Limited",
  unavailable: "Unavailable",
};
type Report = {
  weekly?: boolean;
  activity?: {
    receipt: number | null;
    due: number | null;
    sent: number | null;
    outcome: string | null;
  };
  progress: {
    created: boolean;
    published: boolean;
    received: boolean;
    email: boolean;
  };
  checks: Check[];
  checkedAt: number;
  native: boolean;
};
export function Setup({
  root,
  open,
  owner,
}: {
  root: string;
  open: (page: string) => void;
  owner: boolean;
}) {
  const [data, set] = useState<Report>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(true),
    [tick, recheck] = useState(0);
  useEffect(() => {
    let active = true,
      running = false,
      last = 0;
    async function load() {
      if (running || document.hidden || Date.now() - last < 5000) return;
      last = Date.now();
      running = true;
      wait(true);
      try {
        const r = await api<Report>(root + "/capabilities");
        if (active) {
          set(r);
          fail("");
        }
      } catch (e) {
        if (active) {
          fail(message(e));
          set(undefined);
        }
      } finally {
        running = false;
        if (active) wait(false);
      }
    }
    void load();
    const timer = setInterval(load, 60000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("focus", load);
    };
  }, [root, tick]);
  const issues = data?.checks.filter((x) => x.state === "error").length;
  return (
    <div className="stack setup-center">
      <section className="panel row">
        <Activity />
        <div className="grow" role="status">
          <h2>
            {error
              ? "Check unavailable"
              : !data
                ? "Checking services…"
                : issues
                  ? issues + " needing attention"
                  : data.checks.slice(0, 3).every((x) => x.state === "ready")
                    ? "Core checks passed"
                    : "Waiting for core checks"}
          </h2>
          <small>
            {error ||
              (data
                ? "Checked " +
                  date(data.checkedAt) +
                  " · Refreshes every minute while visible"
                : "Reading deployment activity")}
          </small>
        </div>
        <button disabled={busy} onClick={() => recheck(tick + 1)}>
          <RefreshCw />
          Re-check
        </button>
      </section>
      {data?.activity && (
        <section className="panel stack" aria-label="Project activity">
          <h3>Project activity</h3>
          <div className="activity-grid">
            <div>
              <small>Last live response</small>
              <strong>
                {data.activity.receipt
                  ? date(data.activity.receipt)
                  : "None recorded"}
              </strong>
            </div>
            <div>
              <small>Oldest scheduled alert</small>
              <strong>
                {data.activity.due === null
                  ? "No pending alerts"
                  : data.activity.due > data.checkedAt
                    ? "Due " + date(data.activity.due)
                    : Math.floor((data.checkedAt - data.activity.due) / 60000) +
                      " min past due"}
              </strong>
            </div>
            <div>
              <small>Latest email outcome</small>
              <strong>{data.activity.outcome ?? "No email history"}</strong>
              {data.activity.sent && <small>{date(data.activity.sent)}</small>}
            </div>
            <div>
              <small>EMAIL binding</small>
              <strong>{data.native ? "Present" : "Absent"}</strong>
              <small>Shared installation setting</small>
            </div>
          </div>
          <small>
            {data.weekly && "Weekly email summary enabled for Monday UTC. "}
            Cloudflare quotas are shared across your account. These project
            checks cannot measure remaining capacity.
          </small>
          <div className="row">
            <a
              href="https://dash.cloudflare.com/?to=/:account/workers"
              target="_blank"
              rel="noreferrer"
            >
              Worker metrics ↗
            </a>
            <a
              href="https://dash.cloudflare.com/?to=/:account/workers/d1"
              target="_blank"
              rel="noreferrer"
            >
              D1 usage ↗
            </a>
            <a
              href="https://dash.cloudflare.com/?to=/:account/workers/queues"
              target="_blank"
              rel="noreferrer"
            >
              Queue metrics ↗
            </a>
          </div>
        </section>
      )}
      {data && <Checklist progress={data.progress} open={open} root={root} />}
      {data &&
        ["Core services", "Optional features"].map((label, i) => (
          <section className="panel" key={label}>
            <h3>{label}</h3>
            {(i ? data.checks.slice(3) : data.checks.slice(0, 3)).map((c) => {
              const [title, guide] = guides[c.id],
                action =
                  c.id === "email"
                    ? "Alerts"
                    : c.id === "spam" || c.id === "live"
                      ? "Inbox"
                      : c.id === "ai"
                        ? "Forms"
                        : owner &&
                            ["installation", "automation", "backups"].includes(
                              c.id,
                            )
                          ? "Safety Net"
                          : null;
              const Icon =
                c.state === "ready"
                  ? CheckCircle2
                  : c.state === "error"
                    ? CircleAlert
                    : Clock3;
              return (
                <details key={c.id}>
                  <summary>
                    <span>
                      <strong>{title}</strong>
                      <small>{c.detail}</small>
                    </span>
                    <span className={"signal " + c.state}>
                      <Icon />
                      {labels[c.state]}
                    </span>
                  </summary>
                  <div className="stack">
                    <p>{guide}</p>
                    {c.id === "email" && (
                      <p>
                        {data.native
                          ? "Cloudflare email binding detected. No API key needed."
                          : "Missing EMAIL binding. Update this Worker or use Cloudflare Email credentials in Alerts."}{" "}
                        Re-check reads activity without sending mail.
                      </p>
                    )}
                    {c.at && <small>Last evidence · {date(c.at)}</small>}
                    {action && (
                      <button onClick={() => open(action)}>
                        Open {action}
                      </button>
                    )}
                  </div>
                </details>
              );
            })}
          </section>
        ))}
    </div>
  );
}

function Checklist({
  progress,
  open,
  root,
}: {
  progress: Report["progress"];
  open: (page: string) => void;
  root: string;
}) {
  const key = "formnyx.checklist." + root;
  const [hidden, hide] = useState(() => {
    try {
      return localStorage.getItem(key) === "hidden";
    } catch {
      return false;
    }
  });
  function toggle() {
    try {
      localStorage.setItem(key, hidden ? "shown" : "hidden");
    } catch {
      /* Private browsing may disable storage. */
    }
    hide(!hidden);
  }
  const steps = [
    { title: "Claim installation", done: true, page: "Account" },
    { title: "Create a form", done: progress.created, page: "Forms" },
    {
      title: "Publish and open Share",
      done: progress.published,
      page: "Forms",
    },
    {
      title: "Receive a live response",
      done: progress.received,
      page: "Inbox",
    },
    {
      title: "Verify email alerts (optional)",
      done: progress.email,
      page: "Alerts",
    },
  ];
  const count = steps.filter((s) => s.done).length;
  if (hidden)
    return <button onClick={toggle}>Show setup checklist ({count}/5)</button>;
  return (
    <section className="panel stack setup-steps" aria-label="Setup checklist">
      <div className="row">
        <h3 className="grow">Getting started · {count}/5</h3>
        <button onClick={toggle}>Hide checklist</button>
      </div>
      <progress max={5} value={count} aria-label="Setup progress" />
      {steps.map((s) => (
        <div key={s.title} className="row">
          {s.done ? (
            <CheckCircle2 aria-label="Complete" />
          ) : (
            <Clock3 aria-label="Pending" />
          )}
          <span className="grow">{s.title}</span>
          {!s.done && (
            <button onClick={() => open(s.page)}>Go to {s.page}</button>
          )}
        </div>
      ))}
    </section>
  );
}
