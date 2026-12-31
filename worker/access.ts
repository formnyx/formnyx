import { z } from "zod";
const config = z.object({
  bootstrap: z.object({ origin: z.url(), owner: z.string().min(1) }).optional(),
  audience: z.string().min(1),
  account: z.string().min(1),
  users: z
    .array(
      z.object({
        uuid: z.string().min(1),
        user: z.string().min(1),
        createEmail: z.email().optional(),
      }),
    )
    .min(1),
});
export function accessConfig(env: Env) {
  return (env as Env & { FORMNYX_ACCESS?: string }).FORMNYX_ACCESS;
}
export async function linkedUser(
  raw: string,
  ctx: CloudflareAccessContext | undefined,
  now = Date.now(),
) {
  if (!ctx) return;
  const policy = config.parse(JSON.parse(raw));
  if (ctx.aud !== policy.audience) return;
  const identity = await ctx.getIdentity();
  if (
    !identity?.user_uuid ||
    identity.account_id !== policy.account ||
    !identity.iat ||
    identity.iat * 1000 > now
  )
    return;
  const rows = policy.users.filter((x) => x.uuid === identity.user_uuid);
  if (
    rows.length !== 1 ||
    policy.users.filter((x) => x.user === rows[0].user).length !== 1
  )
    return;
  const row = rows[0],
    fresh = now - identity.iat * 1000 < 600000;
  if (row.createEmail) {
    if (identity.email?.toLowerCase() !== row.createEmail.toLowerCase()) return;
    return {
      id: row.user,
      fresh,
      email: row.createEmail.toLowerCase(),
      claimOrigin:
        policy.bootstrap?.owner === row.user
          ? policy.bootstrap.origin
          : undefined,
    };
  }
  return { id: row.user, fresh };
}
