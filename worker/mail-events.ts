import { z } from "zod";
const event = z.object({
  type: z.string(),
  source: z.object({
    type: z.literal("email.sending"),
    domain: z.string(),
    zoneId: z.string(),
  }),
  payload: z.object({
    messageId: z.string().min(1).max(512),
    eventId: z.string().min(1),
    terminal: z.boolean(),
    delivery: z.object({
      status: z.enum([
        "delivered",
        "deferred",
        "bounced",
        "failed",
        "rejected",
      ]),
    }),
  }),
});
export type MailSettings = {
  MAIL_EVENTS_QUEUE?: string;
  MAIL_EVENTS_DOMAIN?: string;
  MAIL_EVENTS_ZONE?: string;
};
export async function providerKey(id: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(id),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
// Only called from the configured, separate queue. Do not log unrelated account messages.
export async function recordMail(
  env: Env & MailSettings,
  body: unknown,
  attempts: number,
) {
  const e = event.safeParse(body);
  if (!e.success) return;
  const { source, payload, type } = e.data,
    status = payload.delivery.status;
  if (
    !env.MAIL_EVENTS_ZONE ||
    !env.MAIL_EVENTS_DOMAIN ||
    source.zoneId !== env.MAIL_EVENTS_ZONE ||
    source.domain.toLowerCase() !== env.MAIL_EVENTS_DOMAIN.toLowerCase() ||
    type !== "cf.email.sending.message." + status ||
    payload.terminal !== (status !== "deferred")
  )
    return;
  const key = await providerKey(payload.messageId);
  const row = await env.DB.prepare(
    "SELECT id,mail_status FROM deliveries WHERE provider_key=? AND state='accepted' LIMIT 2",
  )
    .bind(key)
    .all<{ id: string; mail_status: string | null }>();
  // Events may beat the worker's acknowledgement. Never trigger another send.
  if (!row.results.length) return attempts < 3 ? "retry" : undefined;
  if (row.results.length !== 1) return;
  const current = row.results[0];
  if (
    current.mail_status &&
    (current.mail_status !== "deferred" || status === "deferred")
  )
    return;
  const result = await env.DB.prepare(
    `UPDATE deliveries SET mail_status=?,mail_at=?,updated=? WHERE id=? AND provider_key=? AND state='accepted' AND (mail_status IS NULL OR mail_status='deferred' AND ?!='deferred') AND (SELECT maintenance FROM installation WHERE id=1)=0`,
  )
    .bind(status, Date.now(), Date.now(), current.id, key, status)
    .run();
  if (!result.meta.changes && attempts < 3) return "retry";
}
