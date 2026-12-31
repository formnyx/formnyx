import { recordMail, type MailSettings } from "./mail-events";
import { kit, finishKit } from "./kit";
import { deliver, wakeDeliveries } from "./delivery";
import { machine } from "./vault";
import { receive, type RouteSettings } from "./incoming";
import "./assist";
import { cleanFiles } from "./files";
import { weekly } from "./digest";
import { Hono } from "hono";
import { ZodError } from "zod";
import { api } from "./admin";
import "./capabilities";
import "./updates";
import { checkInstallation } from "./identity";
import { publicApp } from "./public";
import { Problem, uuid, ready, type Runtime } from "./core";

export const app = new Hono<Runtime>();
app.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (c.env.STAGING === "true" || !c.req.path.startsWith("/s/"))
    c.header("X-Robots-Tag", "noindex, nofollow");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
  );
  await next();
  // A raw ASSETS response can replace Hono's prepared headers. Keep the
  // asset's own policy when present, including the embed route's allowlist.
  if (!c.res.headers.has("Content-Security-Policy")) {
    c.header("Content-Security-Policy", "frame-ancestors 'none'");
  }
});
app.onError((err, c) => {
  const e =
    err instanceof Problem
      ? err
      : err instanceof ZodError
        ? new Problem(422, "VALIDATION_FAILED", err.issues[0]?.message)
        : err instanceof Error &&
            /D1_ERROR:.*no such (table|column):/i.test(err.message)
          ? new Problem(
              503,
              "SCHEMA_UNAVAILABLE",
              "Storage is unavailable. Ask the operator to check database migrations.",
            )
          : new Problem(
              503,
              "TEMPORARILY_UNAVAILABLE",
              "Could not complete the request. Try again.",
            );
  if (e.status === 503) c.header("Retry-After", "30");
  if (e.status === 429) c.header("Retry-After", "60");
  const requestId = uuid();
  c.header("X-Request-Id", requestId);
  if (e.status >= 500) {
    const operation = c.req.path.startsWith("/f/")
      ? "submission"
      : c.req.path.startsWith("/api/")
        ? "api"
        : "page";
    console.error(
      JSON.stringify({
        requestId,
        operation,
        status: e.status,
        category: err instanceof Problem ? "application" : "runtime",
        code: e.code,
      }),
    );
  }
  const error = {
    code: e.code,
    message: e.message,
    fields: e.fields,
    requestId,
  };
  if (
    c.req.header("accept")?.includes("text/html") &&
    !c.req.path.startsWith("/api/") &&
    !c.req.header("content-type")?.startsWith("application/json")
  ) {
    const message = [e.message, ...Object.values(e.fields ?? {})]
      .join(" ")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;");
    return c.html(
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Formnyx</title><style>body{font:1rem/1.6 system-ui;color:#162845;margin:10vh auto;padding:1.25rem;max-width:32rem;overflow-wrap:anywhere}</style><main><h1>${c.req.method === "POST" ? "Unable to submit" : "Page unavailable"}</h1><p>${message}</p><small>Reference ${requestId}</small></main></html>`,
      e.status as 400,
    );
  }
  return c.json({ error }, e.status as 400);
});
app.get("/healthz", async (c) => {
  try {
    await checkInstallation(c);
    return c.json({ ready: true });
  } catch {
    return c.json({ ready: false }, 503);
  }
});
app.route("/api/v1/kit", kit);
app.route("/api/v1/vault", machine);
app.route("/api/v1", api);
app.route("/", publicApp);
for (const path of [
  "/app",
  "/app/:page",
  "/setup",
  "/login",
  "/invite",
  "/recover",
])
  app.get(path, (c) => c.env.ASSETS.fetch(new URL("/", c.req.url)));
app.notFound((c) =>
  c.json(
    { error: { code: "NOT_FOUND", message: "Not found", requestId: uuid() } },
    404,
  ),
);

async function processEvent(env: Env, id: string) {
  // Internal assignment and completion commit together. Only the first consumer can change a pending event.
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE submissions SET assignee=(SELECT json_extract(config,'$.autoAssign') FROM versions WHERE id=submissions.version),rev=rev+1
    WHERE id=? AND rev=1 AND deleted IS NULL AND test=0 AND assignee IS NULL AND ${ready}
    AND EXISTS(SELECT 1 FROM events WHERE id=? AND state='pending')
    AND EXISTS(SELECT 1 FROM members m JOIN versions v ON v.id=submissions.version WHERE m.project=submissions.project AND m.user=json_extract(v.config,'$.autoAssign') AND m.role!='viewer')`,
    ).bind(id, id),
    env.DB.prepare(
      `UPDATE events SET state=CASE WHEN changes()=1 THEN 'complete' ELSE 'cancelled' END WHERE id=? AND state='pending' AND ${ready}`,
    ).bind(id),
  ]);
}
export default {
  fetch: app.fetch,
  async email(message, env, ctx) {
    const routes = (env as Env & RouteSettings).INBOUND_ROUTES;
    await receive(message, routes, async (form, key, data) => {
      const installed = await env.DB.prepare(
        "SELECT origin FROM installation WHERE id=1 AND owner IS NOT NULL AND maintenance=0",
      ).first<{ origin: string }>();
      if (!installed?.origin) throw Error("Intake unavailable");
      const origin = installed.origin;
      return app.fetch(
        new Request(origin + "/f/" + form, {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            "Idempotency-Key": key,
          },
          body: JSON.stringify(data),
        }),
        env,
        ctx,
      );
    });
  },
  async queue(batch, env) {
    for (const message of batch.messages) {
      if (
        batch.queue &&
        batch.queue === (env as MailSettings).MAIL_EVENTS_QUEUE
      ) {
        if ((await recordMail(env, message.body, message.attempts)) === "retry")
          message.retry({ delaySeconds: 30 });
        else message.ack();
        continue;
      }
      const data = message.body as {
        v: number;
        eventId: string;
        deliveryId?: string;
      };
      if (data?.v === 1 && typeof data.deliveryId === "string")
        await deliver(env, data.deliveryId);
      else if (data?.v === 1 && typeof data.eventId === "string") {
        if (data.eventId === "probe")
          await env.DB.prepare(
            "UPDATE installation SET probe_received=? WHERE maintenance=0",
          )
            .bind(Date.now())
            .run();
        else await processEvent(env, data.eventId);
      }
      message.ack();
    }
  },
  async scheduled(_, env) {
    await finishKit(env);
    const now = Date.now();
    if (
      !(await env.DB.prepare(
        "SELECT 1 FROM installation WHERE maintenance=0",
      ).first())
    )
      return;
    await env.DB.batch([
      env.DB.prepare(
        "DELETE FROM daily_views WHERE rowid IN (SELECT rowid FROM daily_views WHERE day<? LIMIT 100) AND " +
          ready,
      ).bind(Math.floor(now / 86400000) - 29),
      env.DB.prepare("DELETE FROM formnyx_setup WHERE expires_at<=?").bind(now),
      env.DB.prepare(
        `DELETE FROM dedupe WHERE rowid IN (SELECT rowid FROM dedupe WHERE expires<=? ORDER BY expires LIMIT 250) AND ${ready}`,
      ).bind(now),
      env.DB.prepare(
        `DELETE FROM submissions WHERE id IN (SELECT id FROM submissions WHERE purge_after<=? ORDER BY purge_after LIMIT 100) AND ${ready}`,
      ).bind(now),
    ]);

    await env.DB.prepare(
      `UPDATE destinations SET state='draft' WHERE id IN(SELECT id FROM destinations WHERE state='testing' AND coalesce(tested,created)<? LIMIT 10) AND ${ready}`,
    )
      .bind(now - 120000)
      .run();
    // Prune only a contiguous expired prefix and commit its new floor atomically.
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE vault_state SET floor=(SELECT max(seq) FROM (SELECT seq FROM vault_changes WHERE org=vault_state.org AND epoch=vault_state.epoch AND created<=? ORDER BY seq LIMIT 25)) WHERE org=(SELECT c.org FROM vault_changes c JOIN vault_state v USING(org,epoch) WHERE c.seq=v.floor+1 AND c.created<=? ORDER BY c.created LIMIT 1) AND ${ready}`,
      ).bind(now - 2592000000, now - 2592000000),
      env.DB.prepare(
        `DELETE FROM vault_changes WHERE rowid IN (SELECT c.rowid FROM vault_changes c JOIN vault_state v USING(org) WHERE v.epoch!=c.epoch OR c.seq<=v.floor ORDER BY c.created LIMIT 25) AND ${ready}`,
      ),
    ]);
    const due = await env.DB.prepare(
      "SELECT id FROM events WHERE state='pending' AND due<=? ORDER BY due LIMIT 50",
    )
      .bind(now)
      .all<{ id: string }>();
    if (due.results.length)
      await env.JOBS.sendBatch(
        due.results.map((e) => ({ body: { v: 1, eventId: e.id } })),
      );
    await wakeDeliveries(env, now);
    await cleanFiles(env, now).catch(() => console.warn("FILE_CLEANUP_FAILED"));
    await weekly(env, now).catch(() => console.warn("DIGEST_UNAVAILABLE"));
    const probe = await env.DB.prepare(
      "UPDATE installation SET probe_sent=? WHERE (probe_sent IS NULL OR probe_sent<?) AND maintenance=0",
    )
      .bind(now, now - 900000)
      .run();
    if (probe.meta.changes) await env.JOBS.send({ v: 1, eventId: "probe" });
    await env.DB.prepare(
      "UPDATE installation SET last_cron=? WHERE maintenance=0",
    )
      .bind(Date.now())
      .run();
  },
} satisfies ExportedHandler<Env>;
