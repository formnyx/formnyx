import { useCallback, useEffect, useState, useRef } from "react";
import { RefreshCw, ExternalLink } from "lucide-react";
import { api, message } from "./client";
import type { accountUsage } from "../worker/account-usage";
import "./usage.css";
type Report = {
  now: number;
  summary: Record<string, number>;
  cloud: Awaited<ReturnType<typeof accountUsage>>;
  views: boolean;
  uploads: boolean;
  aiLimit: number;
};
const fmt = (n: number) => n.toLocaleString();
function Metric({
  name,
  value,
  limit,
}: {
  name: string;
  value: number | null;
  limit?: number | null;
}) {
  const ratio = limit && value !== null ? value / limit : null;
  return (
    <div className="usage-metric">
      <span>{name}</span>
      <strong>{value === null ? "Unavailable" : fmt(value)}</strong>
      {!!limit && (
        <>
          <small>{fmt(limit)} included</small>
          {ratio !== null && value !== null && (
            <>
              <progress
                className={ratio >= 0.8 ? "warning" : ""}
                max={limit}
                value={Math.min(value, limit)}
                aria-label={name}
              />
              <small>
                {value > limit
                  ? fmt(value - limit) + " above allowance"
                  : fmt(limit - value) + " remaining"}
              </small>
            </>
          )}
        </>
      )}
    </div>
  );
}
export function Usage() {
  const [report, set] = useState<Report>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const running = useRef(false);
  const refresh = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    wait(true);
    try {
      set(await api<Report>("/settings/usage"));
      fail("");
    } catch (e) {
      set(undefined);
      fail(message(e));
    } finally {
      running.current = false;
      wait(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const tick = () => {
      if (!document.hidden) void refresh();
    };
    const id = setInterval(tick, 300000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);
  const c = report?.cloud,
    s = report?.summary;
  const paid = c?.paid;
  const cycle = paid && !c?.billingDay;
  return (
    <div className="stack usage">
      <div className="row">
        <small className="grow" role="status">
          {busy
            ? "Checking usage…"
            : report
              ? "Updated " +
                new Date(report.now).toLocaleTimeString() +
                " · Refreshes every 5 minutes"
              : "Usage unavailable"}
        </small>
        <button onClick={refresh} disabled={busy}>
          <RefreshCw size={15} /> Refresh usage
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {report && c && s && (
        <>
          <section className="panel stack">
            <div>
              <h3>Today in Formnyx</h3>
              <p>All projects · Since midnight UTC</p>
            </div>
            <div className="usage-grid">
              <Metric name="Live responses retained" value={s.receipts} />
              <Metric name="Email alerts accepted" value={s.emails} />
              <Metric
                name="Alerts accepted · all channels"
                value={s.accepted}
              />
              <Metric name="Awaiting delivery · all dates" value={s.pending} />
              <Metric name="Failed or uncertain" value={s.issues} />
              <Metric name="Active email routes" value={s.recipients} />
              {report.views && (
                <Metric name="Hosted page views" value={s.views} />
              )}
              {!!report.aiLimit && (
                <Metric
                  name="AI requests · local budget"
                  value={s.ai ?? 0}
                  limit={report.aiLimit}
                />
              )}
              {report.uploads && (
                <Metric
                  name="Upload budget · bytes"
                  value={s.uploads ?? 0}
                  limit={67108864}
                />
              )}
            </div>
            <small>
              Alerts use the latest recorded status. Acceptance does not confirm
              delivery. Verification messages and digests are excluded. Last
              scheduled check{" "}
              {s.cron ? new Date(s.cron).toLocaleString() : "not recorded"}.
            </small>
          </section>
          <section className="panel stack">
            <div className="row">
              <h3 className="grow">Cloudflare account</h3>
              <span className="badge">
                {paid ? "Paid · configured" : "Free · reference"}
              </span>
            </div>
            <p>
              {c.connected
                ? "Account estimates include other Workers and databases. Analytics can lag, use sampling or omit data."
                : "Connect read-only analytics below to see usage across Workers. Local counts alone cannot tell you the account balance."}
            </p>
            <h4>
              {cycle
                ? "Today · set your billing day to see monthly allowances"
                : paid
                  ? "Billing period from " +
                    new Date(c.period).toISOString().slice(0, 10) +
                    " UTC"
                  : "Today · UTC"}
            </h4>
            <div className="usage-grid">
              <Metric
                name="Worker requests"
                value={c.requests}
                limit={cycle ? null : paid ? 10000000 : 100000}
              />
              <Metric
                name="D1 rows read"
                value={c.reads}
                limit={cycle ? null : paid ? 25000000000 : 5000000}
              />
              <Metric
                name="D1 rows written"
                value={c.writes}
                limit={cycle ? null : paid ? 50000000 : 100000}
              />
              <Metric
                name="Queue operations · estimated"
                value={c.operations}
                limit={cycle ? null : paid ? 1000000 : 10000}
              />
              {paid && !cycle && (
                <Metric
                  name="Non-verified email events"
                  value={c.cycleMail}
                  limit={3000}
                />
              )}
            </div>
            <h4>Email allowance today</h4>
            <p>
              Cloudflare-verified destinations are exempt from the daily sending
              quota. Rate limits still apply. Formnyx verification is separate.
            </p>
            {paid && (
              <>
                <Metric
                  name="Non-verified email events · UTC estimate"
                  value={c.dailyMail}
                  limit={c.dailyLimit}
                />
                <small>
                  {c.dailyLimit
                    ? "Based on your configured daily limit. Check Cloudflare for quota changes."
                    : "Cloudflare sets a variable daily limit. Add the current limit below to estimate remaining sends."}
                </small>
              </>
            )}
            <small>
              Missing metrics can mean missing permissions or an unsupported
              reporting interval. Paid usage can accrue charges beyond included
              amounts. Queue totals use billable operations. Check Cloudflare
              for billing, D1 storage, R2, CPU and the shared Workers AI
              allocation of 10,000 neurons per day.
            </small>
            <details>
              <summary>Connect analytics and configure limits</summary>
              <p>
                In your Worker’s Settings → Variables and Secrets, add
                USAGE_ACCOUNT_ID and save USAGE_ANALYTICS_TOKEN as a secret with
                Account Analytics Read for that account only. Never use a global
                key.
              </p>
              <p>
                Set USAGE_PLAN to paid for Workers Paid and USAGE_BILLING_DAY to
                the UTC day your cycle starts (1–31). Optionally set
                USAGE_EMAIL_DAILY_LIMIT for non-verified recipients. Update
                these values when your plan changes. Deploy and refresh.
              </p>
            </details>
            <a
              href="https://dash.cloudflare.com/"
              target="_blank"
              rel="noreferrer"
            >
              Open Cloudflare dashboard <ExternalLink size={14} />
            </a>
          </section>
        </>
      )}
    </div>
  );
}
