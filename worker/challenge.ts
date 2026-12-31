type Settings = {
  TURNSTILE_FORMS?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_HOSTS?: string;
};
const list = (value?: string) => value?.split(",").map((v) => v.trim()) ?? [];
export function policy(env: Env & Settings, id: string, host: string) {
  if (!list(env.TURNSTILE_FORMS).includes(id)) return null;
  const { TURNSTILE_SITE_KEY: site, TURNSTILE_SECRET: secret } = env;
  if (!site || !/^[A-Za-z0-9_-]+$/.test(site) || !secret)
    return { invalid: true as const };
  return {
    site,
    secret,
    action: "form_" + id,
    hosts: [host, ...list(env.TURNSTILE_HOSTS).filter(Boolean)],
  };
}
export async function challenge(
  config: NonNullable<ReturnType<typeof policy>>,
  token: string | undefined,
  send = fetch,
) {
  if (config.invalid) return "unavailable";
  if (!token || token.length > 2048) return "invalid";
  try {
    const res = await send(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        body: new URLSearchParams({ secret: config.secret, response: token }),
      },
    );
    if (!res.ok) return "unavailable";
    const data = (await res.json()) as {
      success?: boolean;
      hostname?: string;
      action?: string;
    };
    return data.success === true &&
      data.action === config.action &&
      !!data.hostname &&
      config.hosts.includes(data.hostname)
      ? "ok"
      : "invalid";
  } catch {
    return "unavailable";
  }
}
