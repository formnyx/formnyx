import { decodeEmail, nativeAllowed } from "./email";
import { unseal } from "./provider";
import { api } from "./identity";
import { allowed, sql, Problem } from "./core";
import type { Check } from "../shared/guides";
api.get("/projects/:p/capabilities", async (c) => {
  const p = c.req.param("p"),
    user = c.get("user");
  const row = await sql(
    c,
    `SELECT i.last_cron,i.probe_received,t.id,t.project,t.secret,t.state,t.tested,
EXISTS(SELECT 1 FROM forms WHERE project=p.id) AS createdForm,
EXISTS(SELECT 1 FROM forms WHERE project=p.id AND status='active' AND version IS NOT NULL) AS published,
EXISTS(SELECT 1 FROM submissions WHERE project=p.id AND test=0 AND deleted IS NULL AND status!='spam') AS received,
(SELECT state FROM deliveries WHERE destination=t.id AND state IN ('accepted','unknown','failed') ORDER BY updated DESC,id DESC LIMIT 1) AS outcome,
(SELECT max(updated) FROM deliveries WHERE destination=t.id AND state IN ('accepted','unknown','failed')) AS sent
FROM projects p CROSS JOIN installation i LEFT JOIN destinations t ON t.project=p.id AND t.channel='email' AND t.state!='disabled'
WHERE p.id=? AND ${allowed("p.id")}`,
    p,
    user,
  ).first<{
    id: string | null;
    project: string;
    secret: string;
    createdForm: number;
    published: number;
    received: number;
    last_cron: number | null;
    probe_received: number | null;
    state: string | null;
    tested: number | null;
    outcome: string | null;
    sent: number | null;
  }>();
  if (!row) throw new Problem(404, "NOT_FOUND");
  const now = Date.now(),
    checks: Check[] = [];
  function heartbeat(
    id: "installation" | "automation",
    at: number | null,
    minutes: number,
    detail: string,
  ) {
    checks.push({
      id,
      at,
      state: !at ? "verifying" : now - at > minutes * 60000 ? "error" : "ready",
      detail: !at
        ? "Waiting for first check"
        : now - at > minutes * 60000
          ? "Heartbeat overdue"
          : detail,
    });
  }
  heartbeat("installation", row.last_cron, 15, "Scheduler completed");
  heartbeat("automation", row.probe_received, 30, "Queue received a test job");
  checks.push({
    id: "live",
    state: "ready",
    at: now,
    detail: "Response list query succeeded",
  });
  const at = row.sent ?? row.tested;
  const failure = row.outcome === "failed" || row.outcome === "unknown";
  let unavailable = false;
  if (row.id) {
    try {
      const config = decodeEmail(
        c.env,
        await unseal(c.env, c.get("instance"), {
          id: row.id,
          channel: "email",
          project: row.project,
          secret: row.secret,
        }),
      );
      unavailable =
        config.provider === "native" && !nativeAllowed(c.env, config);
    } catch {
      unavailable = true;
    }
  }
  const state = unavailable
    ? "error"
    : row.state !== "active"
      ? row.state === "testing"
        ? "verifying"
        : "needs_action"
      : failure
        ? "error"
        : !at || now - at > 7 * 86400000
          ? "degraded"
          : "ready";
  checks.push({
    id: "email",
    at,
    state,
    detail: unavailable
      ? "Restore the email binding or reconnect in Alerts"
      : state === "error"
        ? row.outcome === "failed"
          ? "Last delivery failed"
          : "Delivery unconfirmed"
        : state === "degraded"
          ? "No recent delivery evidence"
          : state === "ready"
            ? row.sent
              ? "Provider accepted last delivery"
              : "Recipient verified"
            : row.state === "tested"
              ? "Enter the verification code"
              : row.state === "testing"
                ? "Sending verification"
                : "Connect and verify an inbox",
  });
  checks.push({
    id: "spam",
    at: null,
    state: "degraded",
    detail: "Basic filters only",
  });
  for (const id of ["backups", "files", "ai", "push"] as const)
    checks.push({
      id,
      at: null,
      state: "unavailable",
      detail: "Optional · unavailable in this build",
    });
  c.header("Cache-Control", "no-store");
  return c.json({
    progress: {
      created: !!row.createdForm,
      published: !!row.published,
      received: !!row.received,
      email: state === "ready",
    },
    checks,
    checkedAt: now,
    native: !!c.env.EMAIL,
  });
});
