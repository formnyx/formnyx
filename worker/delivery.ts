import { z } from "zod";
import { api } from "./identity";
import {
  sql,
  allowed,
  fresh,
  changed,
  body,
  Problem,
  uuid,
  type C,
} from "./core";
import { hook, available, notify, seal, type Destination } from "./provider";

const base = "/projects/:p/notifications";
const owner = (project: string) => allowed(project, "'owner'");
const scope = (c: C) => [c.req.param("p"), c.get("user")];
function log(c: C, action: string, id: string) {
  return sql(
    c,
    "INSERT INTO audit(project,actor,action,target,created) SELECT ?,?,?,?,? WHERE changes()=1",
    ...scope(c),
    action,
    id,
    Date.now(),
  );
}
api.get(base, async (c) => {
  const [check, targets, history] = await c.env.DB.batch([
    sql(
      c,
      `SELECT id FROM projects WHERE id=? AND ${allowed("projects.id")}`,
      ...scope(c),
    ),
    sql(
      c,
      `SELECT id,channel,state,created FROM destinations WHERE project=? AND ${allowed("destinations.project")} AND state!='disabled'`,
      ...scope(c),
    ),
    sql(
      c,
      `SELECT d.id,t.channel,d.state,d.updated,d.attempts,t.state='active' AS active FROM deliveries d JOIN destinations t ON t.id=d.destination WHERE d.project=? AND ${allowed("d.project")} ORDER BY updated DESC LIMIT 25`,
      ...scope(c),
    ),
  ]);
  if (!check.results.length) throw new Problem(404, "NOT_FOUND");
  return c.json({
    available: available(c.env),
    targets: targets.results,
    history: history.results,
  });
});
api.post(base, async (c) => {
  fresh(c);
  const data = z
    .discriminatedUnion("channel", [
      z.object({ channel: z.literal("email") }).strict(),
      z.object({ channel: z.literal("slack"), url: hook }).strict(),
    ])
    .parse(await body(c));
  if (!available(c.env)[data.channel])
    throw new Problem(409, "CHANNEL_UNCONFIGURED");
  const d = { id: uuid(), project: c.req.param("p"), channel: data.channel };
  const secret = await seal(
    c.env.APP_MASTER_KEY,
    c.get("instance"),
    d,
    data.channel === "slack"
      ? data.url
      : JSON.stringify([c.env.EMAIL_FROM, c.env.EMAIL_TO]),
  );
  const [r] = await c.env.DB.batch([
    sql(
      c,
      `INSERT OR IGNORE INTO destinations(id,project,channel,secret,state,created) SELECT ?,id,?,?,'draft',? FROM projects WHERE id=? AND ${owner("projects.id")}`,
      d.id,
      d.channel,
      secret,
      Date.now(),
      ...scope(c),
    ),
    log(c, "destination_created", d.id),
  ]);
  changed(r);
  return c.json({ id: d.id }, 201);
});
api.post(base + "/:id/test", async (c) => {
  fresh(c);
  const id = z.string().min(1).parse(c.req.param("id"));
  const target = await sql(
    c,
    `UPDATE destinations SET state='testing' WHERE id=? AND project=? AND ${owner("destinations.project")} AND state IN ('draft','tested') RETURNING id,project,channel,secret`,
    id,
    ...scope(c),
  ).first<Destination>();
  if (!target) throw new Problem(409, "DESTINATION_UNAVAILABLE");
  const outcome = await notify(c.env, c.get("instance"), target, true);
  const [r] = await c.env.DB.batch([
    sql(
      c,
      `UPDATE destinations SET state=?,tested=? WHERE id=? AND project=? AND ${owner("destinations.project")} AND state='testing'`,
      outcome === "accepted" ? "tested" : "draft",
      Date.now(),
      id,
      ...scope(c),
    ),
    log(c, "test_" + outcome, id),
  ]);
  changed(r);
  return c.json({ outcome });
});
api.post(base + "/:id/:action", async (c) => {
  fresh(c);
  const action = z
    .enum(["enable", "disable", "replay"])
    .parse(c.req.param("action"));
  const id = z.string().min(1).parse(c.req.param("id"));
  const q =
    action === "replay"
      ? sql(
          c,
          `UPDATE deliveries SET state='pending',due=?,updated=?,attempts=0 WHERE id=? AND project=? AND ${allowed("deliveries.project")} AND state='failed' AND EXISTS(SELECT 1 FROM destinations WHERE id=deliveries.destination AND state='active') AND EXISTS(SELECT 1 FROM submissions WHERE id=deliveries.submission AND deleted IS NULL AND status!='spam')`,
          Date.now(),
          Date.now(),
          id,
          ...scope(c),
        )
      : sql(
          c,
          `UPDATE destinations SET ${action === "enable" ? "state='active'" : "state='disabled',secret=''"} WHERE id=? AND project=? AND ${owner("destinations.project")} AND ${action === "enable" ? "state='tested'" : "state!='disabled'"}`,
          id,
          ...scope(c),
        );
  const [r] = await c.env.DB.batch([q, log(c, "notification_" + action, id)]);
  changed(r);
  return c.json({ ok: true });
});

export { deliver, wakeDeliveries } from "./runner";
