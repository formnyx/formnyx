import { z } from "zod";
export const hook = z
  .string()
  .regex(
    /^https:\/\/hooks\.slack\.com\/services\/[A-Z0-9]{8,32}\/[A-Z0-9]{8,32}\/[A-Za-z0-9_-]{20,96}$/,
  );
export const mailbox = z.email().max(254);
declare global {
  interface Env {
    EMAIL?: SendEmail;
    EMAIL_FROM?: string;
    EMAIL_TO?: string;
    ENABLE_SLACK?: string;
  }
}
export type Destination = {
  id: string;
  project: string;
  channel: "slack" | "email";
  secret: string;
};
export const available = (env: Env) => ({
  slack: env.ENABLE_SLACK === "true",
  email:
    !!env.EMAIL &&
    mailbox.safeParse(env.EMAIL_FROM).success &&
    mailbox.safeParse(env.EMAIL_TO).success,
});
const utf8 = new TextEncoder();
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (str: string) =>
  Uint8Array.from(atob(str), (ch) => ch.charCodeAt(0));
async function key(master: string, instance: string) {
  const material = await crypto.subtle.importKey(
    "raw",
    utf8.encode(master),
    "HKDF",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: utf8.encode(instance),
      info: utf8.encode("formnyx/destination/v1"),
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
function aad(d: Omit<Destination, "secret">) {
  return utf8.encode(JSON.stringify([d.project, d.id, d.channel]));
}
export async function seal(
  master: string,
  instance: string,
  d: Omit<Destination, "secret">,
  plain: string,
) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(d) },
    await key(master, instance),
    utf8.encode(plain),
  );
  return encode(iv) + "." + encode(new Uint8Array(bytes));
}
export type Outcome = "accepted" | "failed" | "unknown" | "limited";
export async function notify(
  env: Env,
  instance: string,
  d: Destination,
  test: boolean,
): Promise<Outcome> {
  if (!available(env)[d.channel]) return "failed";
  const text = test
    ? "Formnyx notification test. No response data was sent."
    : "A new response is available in your Formnyx inbox.";
  let target: string;
  try {
    const [iv, encrypted] = d.secret.split(".");
    target = new TextDecoder().decode(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: decode(iv), additionalData: aad(d) },
        await key(env.APP_MASTER_KEY, instance),
        decode(encrypted),
      ),
    );
  } catch {
    return "failed";
  }
  try {
    if (d.channel === "email") {
      if (target !== JSON.stringify([env.EMAIL_FROM, env.EMAIL_TO]))
        return "failed";
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const res = await Promise.race([
          env.EMAIL!.send({
            from: env.EMAIL_FROM!,
            to: env.EMAIL_TO!,
            subject: test ? "Formnyx test" : "New Formnyx response",
            text,
          }),
          new Promise<null>((r) => {
            timer = setTimeout(() => r(null), 8000);
          }),
        ]);
        return res?.messageId ? "accepted" : "unknown";
      } finally {
        clearTimeout(timer);
      }
    }
    if (!hook.safeParse(target).success) return "failed";
    const response = await fetch(target, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ text }),
    });
    if (response.status === 200 && (await response.text()).trim() === "ok")
      return "accepted";
    if (
      response.status === 429 &&
      Number(response.headers.get("retry-after") || 0) <= 60
    )
      return "limited";
    return response.status >= 300 &&
      response.status < 500 &&
      response.status !== 408
      ? "failed"
      : "unknown";
  } catch {
    return "unknown";
  }
}
