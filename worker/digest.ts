import { decodeEmail, sendEmail } from "./email.ts";
import { unseal, type Destination } from "./provider.ts";
type Digest = { WEEKLY_PROJECTS?: string };
export const optedIn = (env: Env & Digest, p: string) =>
  !!env.WEEKLY_PROJECTS?.split(",")
    .map((s) => s.trim())
    .includes(p);
// Monday UTC. Reserve a single send before any provider call. A timeout stays unknown.
export async function weekly(env: Env & Digest, now: number) {
  if (!env.WEEKLY_PROJECTS || new Date(now).getUTCDay() !== 1) return;
  const end = Math.floor(now / 86400000) * 86400000;
  const target = await env.DB.prepare(
    `SELECT t.id,t.project,t.channel,t.secret,i.instance FROM destinations t CROSS JOIN installation i
 WHERE i.maintenance=0 AND t.forms_json IS NULL AND t.digest_owner=1 AND t.channel='email' AND t.state='active' AND t.project IN (SELECT value FROM json_each(?))
 AND NOT EXISTS(SELECT 1 FROM digests WHERE project=t.project AND week>=?) ORDER BY t.project LIMIT 1`,
  )
    .bind(
      JSON.stringify(
        env.WEEKLY_PROJECTS.split(",")
          .map((s) => s.trim())
          .slice(0, 100),
      ),
      end,
    )
    .first<Destination & { instance: string }>();
  if (!target) return;
  const t = target;
  const claim = await env.DB.prepare(
    `INSERT INTO digests(project,week,outcome) SELECT project,?,'unknown' FROM destinations WHERE id=? AND forms_json IS NULL AND digest_owner=1 AND state='active' AND (SELECT maintenance FROM installation WHERE id=1)=0
 ON CONFLICT(project) DO UPDATE SET week=excluded.week,outcome='unknown' WHERE digests.week<excluded.week`,
  )
    .bind(end, t.id)
    .run();
  if (!claim.meta.changes) return;
  const count = await env.DB.prepare(
    `SELECT count(*) total,sum(state IN ('failed','unknown') OR coalesce(mail_status IN ('bounced','rejected','failed'),0)) issues FROM deliveries WHERE project=? AND updated>=? AND updated<?`,
  )
    .bind(t.project, end - 604800000, end)
    .first<{ total: number; issues: number | null }>();
  if (!count) return;
  const config = decodeEmail(env, await unseal(env, t.instance, t));
  if (
    !(await env.DB.prepare(
      "SELECT 1 FROM destinations WHERE id=? AND forms_json IS NULL AND digest_owner=1 AND state='active' AND (SELECT maintenance FROM installation WHERE id=1)=0",
    )
      .bind(t.id)
      .first())
  )
    return;
  const result = await sendEmail(
    env,
    config,
    "Alerts updated last week (UTC) in project " +
      t.project.slice(0, 8) +
      ": " +
      count.total +
      ". Needing review: " +
      (count.issues ?? 0) +
      ". Open Alerts to review the latest outcomes.",
    false,
    crypto.randomUUID(),
    undefined,
    undefined,
    true,
  );
  await env.DB.prepare(
    "UPDATE digests SET outcome=? WHERE project=? AND week=?",
  )
    .bind(result, t.project, end)
    .run();
}
