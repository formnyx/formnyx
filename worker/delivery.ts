import { createHmac } from "node:crypto";
import { mailTemplate } from "../shared/response-mail.ts";
import { z } from "zod";
import { api } from "./identity";
import {
  sql,
  allowed,
  fresh,
  hash,
  changed,
  body,
  Problem,
  uuid,
  type C,
} from "./core";
import { emailConfig, decodeEmail, nativeAllowed } from "./email";
import {
  hook,
  available,
  notify,
  seal,
  unseal,
  type Destination,
} from "./provider";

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
  const cursor = c.req.query("cursor");
  const after = cursor
    ? z
        .tuple([
          z.coerce.number().int().nonnegative().safe(),
          z.string().regex(/^[0-9a-f]{32}$/),
        ])
        .parse(cursor.split("."))
    : null;
  const issues = c.req.query("issues") === "1";
  const [check, targets, history, unresolved] = await c.env.DB.batch([
    sql(
      c,
      `SELECT id FROM projects WHERE id=? AND ${allowed("projects.id")}`,
      ...scope(c),
    ),
    sql(
      c,
      `SELECT id,channel,state,created,tested,project,secret,nickname,forms_json,routing_rev,
        (SELECT attempts FROM email_confirmations WHERE destination=destinations.id) AS attempts,
        (SELECT expires FROM email_confirmations WHERE destination=destinations.id) AS expires
        FROM destinations WHERE project=? AND ${allowed("destinations.project")} AND state!='disabled'`,
      ...scope(c),
    ),
    sql(
      c,
      `SELECT d.id,t.channel,t.nickname,d.state,d.submission,d.diagnostic,d.mail_status,d.mail_at,d.due,d.updated,d.attempts,t.state='active' AS active FROM deliveries d JOIN destinations t ON t.id=d.destination WHERE d.project=? AND ${allowed("d.project")} ${issues ? "AND (d.state IN ('failed','unknown') OR d.mail_status IN ('failed','bounced','rejected'))" : ""} ${after ? "AND (d.updated,d.id)<(?,?)" : ""} ORDER BY d.updated DESC,d.id DESC LIMIT 26`,
      ...scope(c),
      ...(after ?? []),
    ),
    sql(
      c,
      `SELECT count(*) AS total FROM deliveries d WHERE d.project=? AND ${allowed("d.project")} AND (d.state IN ('failed','unknown') OR d.mail_status IN ('failed','bounced','rejected'))`,
      ...scope(c),
    ),
  ]);
  if (!check.results.length) throw new Problem(404, "NOT_FOUND");
  return c.json({
    available: available(c.env),
    targets: await Promise.all(
      (
        targets.results as (Destination & {
          nickname: string | null;
          forms_json: string | null;
          routing_rev: number;
          created: number;
          tested: number;
          attempts: number | null;
          expires: number | null;
          state: string;
        })[]
      ).map(async (row) => {
        const { id, channel, state, created, tested } = row;
        const item = { id, channel, state, created, tested };
        if (channel !== "email") return item;
        try {
          const config = decodeEmail(
            c.env,
            await unseal(c.env, c.get("instance"), row),
          );
          const [name, domain] = config.to.split("@");
          return {
            ...item,
            nickname: row.nickname,
            forms: row.forms_json === null ? null : JSON.parse(row.forms_json),
            revision: row.routing_rev,
            provider: config.provider,
            answers: config.answers === true,
            template: config.template,
            ...(config.provider === "native" && !nativeAllowed(c.env, config)
              ? { unavailable: true }
              : {}),
            ...(state === "tested"
              ? { expires: row.expires, attempts: row.attempts }
              : {}),
            recipient: name[0] + "•••@" + domain,
          };
        } catch {
          return { ...item, unavailable: true };
        }
      }),
    ),
    history: history.results.slice(0, 25),
    unresolved: (unresolved.results[0] as { total: number }).total,
    nextCursor:
      history.results.length > 25
        ? (history.results[24] as { updated: number }).updated +
          "." +
          (history.results[24] as { id: string }).id
        : null,
  });
});
const selection = z.array(z.string().min(1).max(80)).max(250).nullable();
async function validateForms(c: C, forms: string[] | null) {
  if (!forms?.length) return;
  const row = await sql(
    c,
    `SELECT count(*) n FROM forms WHERE project=? AND id IN (SELECT value FROM json_each(?)) AND ${owner("forms.project")}`,
    c.req.param("p"),
    JSON.stringify(forms),
    c.get("user"),
  ).first<{ n: number }>();
  if (row?.n !== forms.length)
    throw new Problem(
      422,
      "INVALID_SCOPE",
      "Select distinct forms in this project.",
    );
}
api.get(base + "/forms", async (c) => {
  const rows = await sql(
    c,
    `SELECT id,name,status FROM forms WHERE project=? AND ${owner("forms.project")} ORDER BY name,id`,
    ...scope(c),
  ).all();
  return c.json({ items: rows.results });
});
api.post(base + "/:id/routing", async (c) => {
  fresh(c);
  const { forms, revision } = z
    .object({ forms: selection, revision: z.number().int().nonnegative() })
    .strict()
    .parse(await body(c));
  await validateForms(c, forms);
  const id = z.string().min(1).parse(c.req.param("id"));
  const [r] = await c.env.DB.batch([
    sql(
      c,
      `UPDATE destinations SET forms_json=?,routing_rev=routing_rev+1 WHERE id=? AND project=? AND channel='email' AND state!='disabled' AND routing_rev=? AND ${owner("destinations.project")}`,
      forms === null ? null : JSON.stringify(forms),
      id,
      c.req.param("p"),
      revision,
      c.get("user"),
    ),
    log(c, "notification_routed", id),
  ]);
  if (!r.meta.changes)
    throw new Problem(
      409,
      "ROUTE_CHANGED",
      "Refresh Alerts and check the latest selection.",
    );
  return c.json({ ok: true });
});
api.post(base, async (c) => {
  fresh(c);
  const parsed = z
    .discriminatedUnion("channel", [
      z
        .object({
          channel: z.literal("email"),
          nickname: z.string().trim().max(60).optional(),
          forms: selection.optional(),
          answers: z.boolean().optional(),
          config: emailConfig.optional(),
        })
        .strict(),
      z.object({ channel: z.literal("slack"), url: hook }).strict(),
    ])
    .safeParse(await body(c));
  if (!parsed.success)
    throw new Problem(
      422,
      "INVALID_DESTINATION",
      "Check the sender and recipient addresses or the Slack webhook URL.",
    );
  const data = parsed.data;
  const channels = available(c.env);
  if (
    !channels[data.channel] ||
    (data.channel === "email" &&
      ((!data.config && !channels.configured) ||
        (data.config?.provider === "native" &&
          !nativeAllowed(c.env, data.config))))
  )
    throw new Problem(
      409,
      "CHANNEL_UNCONFIGURED",
      "Check the EMAIL binding and any EMAIL_FROM or EMAIL_TO restrictions.",
    );
  const d = { id: uuid(), project: c.req.param("p"), channel: data.channel };
  let fingerprint: string | null = null;
  if (data.channel === "email") {
    await validateForms(c, data.forms ?? null);
    const to = (data.config?.to ?? c.env.EMAIL_TO!).toLowerCase();
    fingerprint = createHmac("sha256", c.env.APP_MASTER_KEY)
      .update(d.project + "/" + to)
      .digest("hex");
    const prior = await sql(
      c,
      `SELECT id,channel,project,secret FROM destinations WHERE project=? AND state!='disabled' AND channel='email' AND recipient_key IS NULL AND ${owner("destinations.project")}`,
      ...scope(c),
    ).first<Destination>();
    if (
      prior &&
      decodeEmail(
        c.env,
        await unseal(c.env, c.get("instance"), prior),
      ).to.toLowerCase() === to
    )
      throw new Problem(
        409,
        "DUPLICATE_MAILBOX",
        "Edit the existing recipient’s form selection.",
      );
  }
  const secret = await seal(
    c.env.APP_MASTER_KEY,
    c.get("instance"),
    d,
    data.channel === "slack"
      ? data.url
      : JSON.stringify(
          data.config
            ? {
                ...data.config,
                answers: data.answers ?? data.config.answers ?? true,
              }
            : [
                c.env.EMAIL_FROM,
                c.env.EMAIL_TO,
                ...(data.answers === false ? [] : [true]),
              ],
        ),
  );
  const [r] = await c.env.DB.batch([
    sql(
      c,
      `INSERT OR IGNORE INTO destinations(id,project,channel,secret,state,created,forms_json,nickname,recipient_key,digest_owner) SELECT ?,id,?,?,'draft',?,?,?,?,NOT EXISTS(SELECT 1 FROM destinations t WHERE t.project=projects.id AND t.channel='email' AND t.state!='disabled') FROM projects WHERE id=? AND ${owner("projects.id")}`,
      d.id,
      d.channel,
      secret,
      Date.now(),
      data.channel === "email" && data.forms
        ? JSON.stringify(data.forms)
        : null,
      data.channel === "email" ? data.nickname || null : null,
      fingerprint,
      ...scope(c),
    ),
    log(c, "destination_created", d.id),
  ]);
  if (!r.meta.changes && data.channel === "email")
    throw new Problem(
      409,
      "DUPLICATE_MAILBOX",
      "Check your project permissions or edit the existing mailbox.",
    );
  changed(r);
  return c.json({ id: d.id }, 201);
});
api.post(base + "/:id/answers", async (c) => {
  fresh(c);
  const { answers, template } = z
    .object({
      answers: z.boolean(),
      template: mailTemplate.nullable().optional(),
    })
    .strict()
    .parse(await body(c));
  const id = z.string().min(1).parse(c.req.param("id"));
  const target = await sql(
    c,
    `SELECT id,project,channel,secret FROM destinations WHERE id=? AND project=? AND channel='email' AND state='active' AND ${owner("destinations.project")}`,
    id,
    ...scope(c),
  ).first<Destination>();
  if (!target) throw new Problem(404, "NOT_FOUND");
  const instance = c.get("instance");
  const plain = await unseal(c.env, instance, target);
  const config = decodeEmail(c.env, plain);
  const next =
    template === undefined ? config.template : (template ?? undefined);
  const secret = await seal(
    c.env.APP_MASTER_KEY,
    instance,
    target,
    JSON.stringify(
      Array.isArray(JSON.parse(plain))
        ? next
          ? [config.from, config.to, answers, next]
          : [config.from, config.to, ...(answers ? [true] : [])]
        : { ...config, answers, template: next },
    ),
  );
  const [result] = await c.env.DB.batch([
    sql(
      c,
      `UPDATE destinations SET secret=? WHERE id=? AND project=? AND ${owner("destinations.project")} AND secret=? AND state='active'`,
      secret,
      id,
      ...scope(c),
      target.secret,
    ),
    log(
      c,
      template !== undefined
        ? "email_template_updated"
        : answers
          ? "email_answers_enabled"
          : "email_answers_disabled",
      id,
    ),
  ]);
  changed(result);
  return c.json({ answers });
});
api.post(base + "/:id/test", async (c) => {
  fresh(c);
  const id = z.string().min(1).parse(c.req.param("id"));
  const now = Date.now();
  if (!(await c.env.AUTH_RATE.limit({ key: "test/" + c.get("user") })).success)
    throw new Problem(429, "RATE_LIMITED");
  const target = await sql(
    c,
    `UPDATE destinations SET state='testing',tested=? WHERE id=? AND project=? AND ${owner("destinations.project")} AND state IN ('draft','tested') AND (tested IS NULL OR tested<=?) RETURNING id,project,channel,secret`,
    now,
    id,
    ...scope(c),
    now - 30000,
  ).first<Destination>();
  if (!target)
    throw new Problem(
      409,
      "DESTINATION_UNAVAILABLE",
      "Wait 30 seconds between tests, then refresh and try again.",
    );
  const code =
    target.channel === "email"
      ? crypto.randomUUID().slice(0, 8).toUpperCase()
      : undefined;
  let reason: string | undefined;
  const outcome = await notify(
    c.env,
    c.get("instance"),
    target,
    true,
    uuid(),
    code,
    (value) => {
      reason = value;
    },
  );
  const proof =
    code && outcome === "accepted" ? await hash(id + "/" + code) : null;
  const [r] = await c.env.DB.batch([
    sql(
      c,
      `UPDATE destinations SET state=?,tested=? WHERE id=? AND project=? AND ${owner("destinations.project")} AND state='testing' AND tested=?`,
      outcome === "accepted" ? "tested" : "draft",
      Date.now(),
      id,
      ...scope(c),
      now,
    ),
    log(c, "test_" + outcome, id),
    ...(proof
      ? [
          sql(
            c,
            "INSERT INTO email_confirmations(destination,digest,expires) SELECT ?,?,? WHERE changes()=1",
            id,
            proof,
            Date.now() + 900000,
          ),
        ]
      : []),
  ]);
  changed(r);
  return c.json({ outcome, reason });
});
api.post(base + "/:id/:action", async (c) => {
  fresh(c);
  const action = z
    .enum(["enable", "disable", "replay", "retry-unknown"])
    .parse(c.req.param("action"));
  const id = z.string().min(1).parse(c.req.param("id"));
  if (action === "enable") {
    const input = z
      .object({ code: z.string().max(32).optional() })
      .strict()
      .parse(await body(c));
    const digest = await hash(
      id + "/" + (input.code || "").trim().toUpperCase(),
    );
    const [r] = await c.env.DB.batch([
      sql(
        c,
        `UPDATE destinations SET state='active' WHERE id=? AND project=? AND ${owner("destinations.project")} AND state='tested' AND (channel='slack' OR EXISTS(SELECT 1 FROM email_confirmations WHERE destination=destinations.id AND digest=? AND expires>? AND attempts<5))`,
        id,
        ...scope(c),
        digest,
        Date.now(),
      ),
      log(c, "notification_enable", id),
      sql(
        c,
        `UPDATE email_confirmations SET attempts=attempts+1 WHERE destination=? AND attempts<5 AND EXISTS(SELECT 1 FROM destinations WHERE id=email_confirmations.destination AND project=? AND ${owner("destinations.project")} AND state='tested')`,
        id,
        ...scope(c),
      ),
    ]);
    if (!r.meta.changes)
      throw new Problem(
        409,
        "CONFIRMATION_REQUIRED",
        "Check the code or request a new test email.",
      );
    return c.json({ ok: true });
  }
  const review =
    action === "retry-unknown"
      ? z
          .object({
            updated: z.number().int().safe(),
            acceptDuplicate: z.literal(true),
          })
          .strict()
          .parse(await body(c))
      : null;
  const replay = action === "replay" || !!review;
  const now = Date.now();
  const q = replay
    ? sql(
        c,
        `UPDATE deliveries SET state='pending',due=?,updated=?,attempts=0,diagnostic=NULL,provider_key=NULL,mail_status=NULL,mail_at=NULL WHERE id=? AND project=? AND ${review ? owner("deliveries.project") : allowed("deliveries.project")} AND ${review ? "state='unknown' AND updated=?" : "state='failed'"} AND EXISTS(SELECT 1 FROM destinations WHERE id=deliveries.destination AND state='active' AND (forms_json IS NULL OR (SELECT form FROM submissions WHERE id=deliveries.submission) IN (SELECT value FROM json_each(forms_json)))) AND EXISTS(SELECT 1 FROM submissions WHERE id=deliveries.submission AND deleted IS NULL AND status!='spam')`,
        now,
        now,
        id,
        ...scope(c),
        ...(review ? [review.updated] : []),
      )
    : sql(
        c,
        `UPDATE destinations SET state='disabled',secret='',nickname=NULL,recipient_key=NULL,forms_json=NULL WHERE id=? AND project=? AND ${owner("destinations.project")} AND state!='disabled'`,
        id,
        ...scope(c),
      );
  const [r] = await c.env.DB.batch([q, log(c, "notification_" + action, id)]);
  changed(r);
  if (replay)
    c.executionCtx.waitUntil(
      c.env.JOBS.send({ v: 1, deliveryId: id }).catch(() =>
        console.warn("DELIVERY_WAKE_FAILED"),
      ),
    );

  return c.json({ ok: true });
});

export { deliver, wakeDeliveries } from "./runner";
