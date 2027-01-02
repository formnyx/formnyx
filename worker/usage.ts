import { api } from "./identity";
import { allowed, all, sql, Problem } from "./core";
export const viewsEnabled = (env: Env & { COUNT_VIEWS?: string }) =>
  env.COUNT_VIEWS === "true";
export async function recordView(env: Env, form: string) {
  const day = Math.floor(Date.now() / 86400000);
  await env.DB.prepare(
    "INSERT INTO daily_views(form,day,views) SELECT ?,?,1 WHERE (SELECT maintenance FROM installation WHERE id=1)=0 ON CONFLICT(form,day) DO UPDATE SET views=views+1",
  )
    .bind(form, day)
    .run();
}
api.get("/projects/:p/views", async (c) => {
  const project = c.req.param("p"),
    user = c.get("user");
  if (
    !(await sql(
      c,
      `SELECT 1 FROM projects WHERE id=? AND ${allowed("projects.id", all)}`,
      project,
      user,
    ).first())
  )
    throw new Problem(404, "NOT_FOUND");
  if (!viewsEnabled(c.env)) return c.json({ enabled: false });
  const day = Math.floor(Date.now() / 86400000);
  const data = await sql(
    c,
    `SELECT f.name,sum(v.views) AS views FROM daily_views v JOIN forms f ON v.form=f.id WHERE f.project=? AND v.day>=? AND ${allowed("f.project", all)} GROUP BY f.id ORDER BY views DESC LIMIT 25`,
    project,
    day - 29,
    user,
  ).all();
  return c.json({ enabled: true, items: data.results });
});

import { accountUsage, type UsageConfig } from "./account-usage";
import { files } from "./files";
import { formAIEnabled } from "./assist";
api.get("/settings/usage", async (c) => {
  if (!c.get("owner") || c.get("user") !== c.get("owner"))
    throw new Problem(403, "FORBIDDEN");
  c.header("Cache-Control", "private, no-store");
  const env = c.env as Env & UsageConfig & { AI_DAILY_REQUESTS?: string };
  const now = Date.now(),
    day = Math.floor(now / 86400000),
    start = day * 86400000;
  const [summary, cloud] = await Promise.all([
    sql(
      c,
      `SELECT
 (SELECT count(*) FROM submissions WHERE created>=? AND test=0 AND deleted IS NULL) AS receipts,
 (SELECT count(*) FROM deliveries WHERE updated>=? AND state='accepted' AND destination IN (SELECT id FROM destinations WHERE channel='email')) AS emails,
 (SELECT count(*) FROM deliveries WHERE updated>=? AND state='accepted') AS accepted,
 (SELECT count(*) FROM deliveries WHERE state='pending') AS pending,
 (SELECT count(*) FROM deliveries WHERE updated>=? AND (state IN ('unknown','failed') OR mail_status IN ('failed','bounced','rejected'))) AS issues,
 (SELECT coalesce(sum(views),0) FROM daily_views WHERE day=?) AS views,
 (SELECT count(*) FROM destinations WHERE channel='email' AND state='active' AND forms_json IS NOT '[]') AS recipients,
 (SELECT uses FROM ai_budget WHERE day=?) AS ai,
 (SELECT bytes FROM file_budget WHERE day=?) AS uploads,
 (SELECT last_cron FROM installation WHERE id=1) AS cron`,
      start,
      start,
      start,
      start,
      day,
      day,
      day,
    ).first(),
    accountUsage(env, now),
  ]);
  return c.json({
    now,
    summary,
    cloud,
    views: viewsEnabled(env),
    aiLimit: formAIEnabled(env) ? Number(env.AI_DAILY_REQUESTS ?? 5) : 0,
    uploads: !!files(env),
  });
});
