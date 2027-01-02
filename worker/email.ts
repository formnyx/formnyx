import { verificationMail } from "../shared/response-mail.ts";
import { mailTemplate } from "../shared/response-mail.ts";
import { emailGuides } from "../shared/email-guides.ts";
import { z } from "zod";
import type { Outcome } from "./provider.ts";

export const mailbox = z.email().max(254);
const address = {
  from: mailbox,
  to: mailbox,
  answers: z.boolean().optional(),
  template: mailTemplate.optional(),
};
const token = z
  .string()
  .min(16)
  .max(256)
  .regex(/^[A-Za-z0-9._-]+$/);
export const emailConfig = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("native"), ...address }).strict(),
  z
    .object({
      provider: z.literal("cloudflare"),
      ...address,
      accountId: z.string().regex(/^[a-f0-9]{32}$/),
      token,
    })
    .strict(),
]);
export type EmailConfig = z.infer<typeof emailConfig>;
export function configured(env: Env) {
  return (
    !!env.EMAIL &&
    mailbox.safeParse(env.EMAIL_FROM).success &&
    mailbox.safeParse(env.EMAIL_TO).success
  );
}
export function nativeAllowed(env: Env, c: EmailConfig) {
  return (
    !!env.EMAIL &&
    (!env.EMAIL_FROM || env.EMAIL_FROM === c.from) &&
    (!env.EMAIL_TO || env.EMAIL_TO === c.to)
  );
}
export function decodeEmail(env: Env, plain: string): EmailConfig {
  const c = JSON.parse(plain);
  // Existing installations pinned the sender and recipient as an encrypted pair.
  if (Array.isArray(c)) {
    if (
      !configured(env) ||
      c[0] !== env.EMAIL_FROM ||
      c[1] !== env.EMAIL_TO ||
      c.length < 2 ||
      c.length > 4 ||
      (c.length >= 3 && typeof c[2] !== "boolean")
    )
      throw Error("Configuration changed");
    return {
      provider: "native",
      from: env.EMAIL_FROM!,
      to: env.EMAIL_TO!,
      answers: c[2] === true,
      template: mailTemplate.optional().parse(c[3]),
    };
  }
  return emailConfig.parse(c);
}
const nonempty = (s: unknown) => typeof s === "string" && s.trim().length > 0;
function result(r: Response): Outcome {
  if (r.status === 429 && Number(r.headers.get("retry-after") || 0) <= 60)
    return "limited";
  return r.status >= 300 && r.status < 500 && ![408, 409].includes(r.status)
    ? "failed"
    : "unknown";
}

export async function sendEmail(
  env: Env,
  c: EmailConfig,
  text: string,
  test: boolean,
  deliveryId: string,
  report?: (code: string) => void,
  receipt?: (messageId: string) => void,
  weekly = false,
  response?: { subject: string; text: string; html: string },
  verificationCode?: string,
): Promise<Outcome> {
  const { from, to } = c;
  let subject = weekly
    ? "Weekly Formnyx alert summary"
    : test
      ? "Verify your Formnyx email alerts"
      : "New Formnyx response";
  let html =
    "<p>" +
    text
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;") +
    "</p>";
  if (test && verificationCode) html = verificationMail(verificationCode);
  if (response && !test && !weekly) ({ subject, text, html } = response);
  if (c.provider === "native") {
    if (!nativeAllowed(env, c)) return "failed";
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        env.EMAIL!.send({ from, to, subject, text, html }),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), 8000);
        }),
      ]);
      if (!nonempty(response?.messageId)) return "unknown";
      receipt?.(response!.messageId!);
      return "accepted";
    } catch (e) {
      const code = (e as { code?: string })?.code || "";
      if (typeof code === "string" && Object.hasOwn(emailGuides, code))
        report?.(code);
      if (code === "E_DAILY_LIMIT_EXCEEDED" || code === "E_RATE_LIMIT_EXCEEDED")
        return "limited";
      if (code === "E_EMAIL_SENDING_NOT_READY") return "limited";
      return /^E_(VALIDATION_ERROR|ACCOUNT_SUSPENDED|SENDER_|RECIPIENT_|FIELD_|EMAIL_SENDING_NOT_READY)/.test(
        code,
      )
        ? "failed"
        : "unknown";
    } finally {
      clearTimeout(timer);
    }
  }
  const init: RequestInit = {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  };
  const headers = new Headers({ "Content-Type": "application/json" });
  if (c.provider !== "cloudflare") return "failed";
  headers.set("Authorization", "Bearer " + c.token);
  const r = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${c.accountId}/email/sending/send`,
    {
      ...init,
      headers,
      body: JSON.stringify({ from, to, subject, text, html }),
    },
  );
  if (!r.ok) {
    const detail = (await r
      .clone()
      .json()
      .catch(() => null)) as { errors?: { code?: number }[] } | null;
    if (detail?.errors?.[0]?.code === 10204)
      report?.("E_SENDER_DOMAIN_NOT_CONFIGURED");
    return result(r);
  }
  const data = (await r.json()) as {
    success?: boolean;
    result?: {
      message_id?: string;
      permanent_bounces?: string[];
      suppressed_recipients?: string[];
      delivered?: string[];
      queued?: string[];
    };
  };
  const info = data?.result;
  if (
    info?.permanent_bounces?.length ||
    info?.suppressed_recipients?.length ||
    data?.success === false
  )
    return "failed";
  if (!data?.success || !nonempty(info?.message_id)) return "unknown";
  receipt?.(info!.message_id!);
  return [...(info?.delivered ?? []), ...(info?.queued ?? [])].some(
    (x) => x.toLowerCase() === to.toLowerCase(),
  )
    ? "accepted"
    : "unknown";
}
