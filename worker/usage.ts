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
