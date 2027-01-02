import { createHmac, timingSafeEqual } from "node:crypto";
import { betterAuth } from "better-auth";
import { z } from "zod";
import {
  fresh,
  randomId,
  changed,
  body,
  hash,
  sql,
  Problem,
  uuid,
  ready,
  type C,
  type Runtime,
} from "./core";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { Hono } from "hono";
import { utf8 } from "../shared/form";

declare global {
  interface Env {
    BOOTSTRAP_SECRET: string;
    APP_MASTER_KEY: string;
    FORMNYX_SETUP_KEY?: string;
    OWNER_SETUP_PASSWORD?: string;
    FORMNYX_D1_ID?: string;
    STAGING?: string;
  }
}
const valid = (s: string) =>
  typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);
const equal = (a: string, b: string) =>
  valid(a) && valid(b) && timingSafeEqual(utf8.encode(a), utf8.encode(b));
// A configured password takes precedence over every legacy claim path.
function passwordMatches(c: C, input: string) {
  const expected = c.env.OWNER_SETUP_PASSWORD;
  if (!expected || expected.trim().length < 12 || expected.length > 128)
    return false;
  const digest = (value: string) =>
    createHmac("sha256", c.env.APP_MASTER_KEY).update(value).digest();
  return timingSafeEqual(digest(expected), digest(input));
}
const setupKey = (env: Env) =>
  env.FORMNYX_SETUP_KEY ?? env.BOOTSTRAP_SECRET ?? "";

// Only the D1 operator can read this short-lived code. Sign it so replacing a
// row in the database cannot choose an arbitrary owner proof.
function ownerCode(c: C, expiresAt: number) {
  return createHmac("sha256", c.env.FORMNYX_SETUP_KEY!)
    .update(
      JSON.stringify([
        "formnyx/owner/v2",
        c.get("instance"),
        new URL(c.req.url).origin,
        expiresAt,
      ]),
    )
    .digest("hex")
    .slice(0, 24)
    .toUpperCase();
}
async function expiry(c: C) {
  const row = await sql(
    c,
    "SELECT expires_at FROM formnyx_setup WHERE id=1",
  ).first<{ expires_at: number }>();
  return row?.expires_at ?? 0;
}
async function issueOwnerCode(c: C) {
  const now = Date.now();
  if ((await expiry(c)) > now) return;
  const until = now + 15 * 60 * 1000;
  const proof = ownerCode(c, until);
  const origin = new URL(c.req.url).origin;
  await sql(
    c,
    `INSERT INTO formnyx_setup(id,code,expires_at,setup_link)
    SELECT 1,?,?,? FROM installation WHERE id=1 AND owner IS NULL AND maintenance=0
    ON CONFLICT(id) DO UPDATE SET code=excluded.code, expires_at=excluded.expires_at, setup_link=excluded.setup_link
    WHERE formnyx_setup.expires_at<=?`,
    proof,
    until,
    origin + "/setup#verify=" + proof,
    now,
  ).run();
}
async function validOwnerProof(c: C, proof: string) {
  if (!c.env.FORMNYX_SETUP_KEY)
    return equal(proof, c.env.BOOTSTRAP_SECRET || "");
  const code = proof.trim();
  if (!/^[a-fA-F0-9]{24}$/.test(code)) return false;
  const until = await expiry(c);
  return (
    until > Date.now() &&
    timingSafeEqual(
      utf8.encode(code.toUpperCase()),
      utf8.encode(ownerCode(c, until)),
    )
  );
}
const localOwner = "owner@formnyx.invalid";
const login = z
  .object({
    email: z.email().max(254),
    password: z.string().min(12).max(128),
    name: z.string().trim().min(1).max(80).optional(),
    proof: z.string().max(128).optional(),
  })
  .strict();

async function auth(c: C, reset?: (user: string, token: string) => void) {
  const material = await crypto.subtle.importKey(
    "raw",
    utf8.encode(c.env.APP_MASTER_KEY),
    "HKDF",
    false,
    ["deriveBits"],
  );
  const secret = btoa(
    String.fromCharCode(
      ...new Uint8Array(
        await crypto.subtle.deriveBits(
          {
            name: "HKDF",
            hash: "SHA-256",
            salt: utf8.encode(c.get("instance")),
            info: utf8.encode("formnyx/session/v1"),
          },
          material,
          256,
        ),
      ),
    ),
  );
  return betterAuth({
    database: c.env.DB,
    secret,
    baseURL: new URL(c.req.url).origin,
    basePath: "/api/v1/auth",
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      autoSignIn: false,
      resetPasswordTokenExpiresIn: 300,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: reset
        ? async ({ user, token }) => reset(user.id, token)
        : undefined,
    },
    session: { expiresIn: 604800, updateAge: 86400 },
    advanced: {
      ipAddress: { disableIpTracking: true },
      useSecureCookies: c.req.url.startsWith("https:"),
    },
  });
}
export async function checkInstallation(c: C) {
  const origin = new URL(c.req.url).origin;
  const row = await sql(
    c,
    "SELECT instance, owner, maintenance, origin, key_check FROM installation WHERE id=1",
  ).first<{
    owner: string | null;
    maintenance: number;
    instance: string;
    key_check: string;
    origin: string;
  }>();
  if (row?.maintenance) throw new Problem(503, "MAINTENANCE");
  if (!row || !valid(c.env.APP_MASTER_KEY))
    throw new Problem(503, "INSTALLATION_UNAVAILABLE");
  if (row.owner) {
    if (
      row.origin !== origin ||
      (await hash("key/" + row.instance + "/" + c.env.APP_MASTER_KEY)) !==
        row.key_check
    )
      throw new Problem(503, "INSTALLATION_MISMATCH");
  } else if (
    accessConfig(c.env) === undefined &&
    (!valid(setupKey(c.env)) || equal(setupKey(c.env), c.env.APP_MASTER_KEY))
  )
    throw new Problem(503, "SETUP_REQUIRED");
  // Verify the current schema before the first claim and during readiness probes.
  if (!row.owner || c.req.path === "/healthz")
    await c.env.DB.prepare(
      "SELECT setup_link FROM formnyx_setup UNION ALL SELECT id FROM versions INDEXED BY version_history UNION ALL SELECT mail_status FROM deliveries UNION ALL SELECT routing_rev FROM destinations LIMIT 0",
    ).run();
  return row;
}
import { linkedUser, accessConfig } from "./access";
export const api = new Hono<Runtime>();
api.use("*", async (c, next) => {
  const origin = new URL(c.req.url).origin;
  if (c.req.method !== "GET" && c.req.header("origin") !== origin)
    throw new Problem(403, "ORIGIN_DENIED");
  const row = await checkInstallation(c);
  c.set("instance", row.instance);
  c.set("owner", row.owner);
  const config = accessConfig(c.env);
  if (config !== undefined) {
    if (c.req.path === "/api/v1/auth/logout" && c.req.method === "POST")
      return c.json({ access: true });
    if (
      /^\/api\/v1\/(auth|account|setup)(\/|$)/.test(c.req.path) &&
      c.req.path !== "/api/v1/setup/status"
    )
      throw new Problem(
        403,
        "ACCESS_MANAGED",
        "Use Cloudflare Access to manage sign-in.",
      );
    const linked = await linkedUser(config, c.executionCtx.access);
    if (
      linked?.email &&
      !(await sql(
        c,
        "SELECT 1 FROM user WHERE id=? AND lower(email)=?",
        linked.id,
        linked.email,
      ).first())
    ) {
      const claim = !row.owner;
      if (
        claim &&
        (linked.claimOrigin !== origin || !origin.startsWith("https://"))
      )
        throw new Problem(403, "OWNER_ONLY");
      if (c.req.path === "/api/v1/setup/status" && c.req.method === "GET")
        return c.json({
          accessSetup: claim ? "owner" : "member",
          claimed: !!row.owner,
          staging: c.env.STAGING === "true",
        });
      if (
        c.req.path !== "/api/v1/access/register" ||
        c.req.method !== "POST" ||
        !linked.fresh
      )
        throw new Problem(403, "SIGN_IN_AGAIN");
      const now = Date.now(),
        org = uuid(),
        project = uuid();
      const statements = [
        sql(
          c,
          `INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) SELECT ?,?,?,1,?,? WHERE ${ready} AND (SELECT owner FROM installation WHERE id=1) IS ? ${claim ? "AND NOT EXISTS(SELECT 1 FROM user)" : ""}`,
          linked.id,
          linked.email.split("@")[0],
          linked.email,
          now,
          now,
          row.owner,
        ),
      ];
      if (claim)
        statements.push(
          sql(
            c,
            "UPDATE installation SET owner=?,origin=?,key_check=? WHERE id=1 AND owner IS NULL AND changes()=1",
            linked.id,
            origin,
            await hash("key/" + row.instance + "/" + c.env.APP_MASTER_KEY),
          ),
          sql(
            c,
            "INSERT INTO orgs SELECT ?,'My organization' WHERE changes()=1",
            org,
          ),
          sql(
            c,
            "INSERT INTO projects SELECT ?,?,'My project' WHERE changes()=1",
            project,
            org,
          ),
          sql(
            c,
            "INSERT INTO members SELECT ?,?,'owner' WHERE changes()=1",
            project,
            linked.id,
          ),
          sql(
            c,
            "INSERT INTO audit(project,actor,action,target,created) SELECT ?,?,'claim',?,? WHERE changes()=1",
            project,
            linked.id,
            org,
            now,
          ),
        );
      const result = await c.env.DB.batch(statements);
      if (!result[0].meta.changes) throw new Problem(409, "ALREADY_CLAIMED");
      return c.json({ registered: true }, 201);
    }
    if (!row.owner) throw new Problem(403, "OWNER_ONLY");
    if (
      !linked ||
      !(await sql(c, "SELECT 1 FROM user WHERE id=?", linked.id).first())
    )
      throw new Problem(
        403,
        "ACCESS_REQUIRED",
        "Ask your administrator to check Cloudflare Access and your Formnyx account mapping.",
      );
    c.set("user", linked.id);
    c.set("sessionId", "access");
    c.set("fresh", linked.fresh);
  }
  if (
    c.req.path.includes("/auth/") ||
    c.req.path.endsWith("/account/confirm") ||
    c.req.path.endsWith("/account/password") ||
    c.req.path.endsWith("/setup/claim") ||
    c.req.path.endsWith("/setup/verify") ||
    c.req.path.endsWith("/invitations/preview")
  ) {
    const { success } = await c.env.AUTH_RATE.limit({
      key:
        (c.req.path.endsWith("/invitations/preview")
          ? "invite-preview:"
          : c.req.path.endsWith("/account/confirm")
            ? "confirm:"
            : c.req.path.endsWith("/account/password")
              ? "password-change:"
              : "") +
        row.instance +
        ":" +
        (c.req.header("cf-connecting-ip") || "local"),
    });
    if (!success) throw new Problem(429, "RATE_LIMITED");
  }
  await next();
});
const cookieName = (c: C) =>
  c.req.url.startsWith("https:") ? "__Host-formnyx-setup" : "formnyx-setup";
const invalidLink =
  "This private link is invalid or expired. Reopen setup and use the latest link in Cloudflare.";
api.post("/setup/verify", async (c) => {
  const { proof } = z
    .object({ proof: z.string().max(128) })
    .strict()
    .parse(await body(c));
  if (
    c.get("owner") ||
    c.env.OWNER_SETUP_PASSWORD !== undefined ||
    !c.env.FORMNYX_SETUP_KEY ||
    !(await validOwnerProof(c, proof))
  )
    throw new Problem(403, "INVALID_PROOF", invalidLink);
  setCookie(c, cookieName(c), proof.trim(), {
    httpOnly: true,
    secure: c.req.url.startsWith("https:"),
    sameSite: "Strict",
    path: "/",
    maxAge: 900,
  });
  return c.json({ verified: true });
});
api.get("/setup/status", async (c) => {
  const claimed = !!c.get("owner");
  const ownerCode = !claimed && !!c.env.FORMNYX_SETUP_KEY;
  const status = { claimed, staging: c.env.STAGING === "true", ownerCode };
  if (!claimed && c.env.OWNER_SETUP_PASSWORD !== undefined) {
    const password = c.env.OWNER_SETUP_PASSWORD;
    return c.json({
      ...status,
      ownerCode: false,
      passwordSetup: true,
      invalidPasswordConfig:
        password.trim().length < 12 || password.length > 128,
    });
  }
  if (
    claimed &&
    (await sql(
      c,
      "SELECT 1 FROM user WHERE id=? AND email=?",
      c.get("owner"),
      localOwner,
    ).first())
  )
    return c.json({ ...status, passwordOnly: true });
  if (!ownerCode) return c.json(status);
  await issueOwnerCode(c);
  const verified = await validOwnerProof(c, getCookie(c, cookieName(c)) || "");
  const id = c.env.FORMNYX_D1_ID || "";
  const studio = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
    ? "https://dash.cloudflare.com/?to=/:account/workers/d1/databases/" +
      id +
      "/studio"
    : undefined;
  return c.json({ ...status, verified, studio });
});
api.post("/setup/claim", async (c) => {
  const input = await body(c);
  const data = login.parse(
    c.env.OWNER_SETUP_PASSWORD !== undefined
      ? { email: localOwner, ...input }
      : input,
  );
  const proof =
    data.proof ??
    (c.env.FORMNYX_SETUP_KEY ? getCookie(c, cookieName(c)) : undefined);
  if (c.get("owner"))
    throw new Problem(
      403,
      "INVALID_PROOF",
      "This workspace already has an owner. Sign in instead.",
    );
  if (c.env.OWNER_SETUP_PASSWORD !== undefined) {
    if (!passwordMatches(c, data.password))
      throw new Problem(
        403,
        "INVALID_PROOF",
        "Enter the owner setup password you chose when deploying Formnyx.",
      );
  } else if (!(await validOwnerProof(c, proof || "")))
    throw new Problem(
      403,
      "INVALID_PROOF",
      c.env.FORMNYX_SETUP_KEY
        ? invalidLink
        : "Check your bootstrap secret and try again.",
    );
  const now = Date.now();
  const reserved = await sql(
    c,
    `UPDATE installation SET claim_email=?,claim_until=? WHERE owner IS NULL AND ${ready} AND (claim_email IS NULL OR claim_until<=? OR claim_email=?)`,
    data.email.toLowerCase(),
    now + 900000,
    now,
    data.email.toLowerCase(),
  ).run();
  if (!reserved.meta.changes) throw new Problem(409, "CLAIM_IN_PROGRESS");
  const a = await auth(c);
  // A retry after account creation must still authenticate with the same password.
  if (
    !(await sql(
      c,
      "SELECT id FROM user WHERE email=?",
      data.email.toLowerCase(),
    ).first())
  )
    await a.api.signUpEmail({
      body: {
        name: data.name || "Owner",
        email: data.email,
        password: data.password,
      },
    });
  const { response: result, headers } = await a.api.signInEmail({
    body: { email: data.email, password: data.password },
    headers: c.req.raw.headers,
    returnHeaders: true,
  });
  const id = result.user.id,
    org = uuid(),
    project = uuid();
  const out = await c.env.DB.batch([
    sql(
      c,
      `UPDATE installation SET owner=?,origin=?,key_check=?,claim_email=NULL,claim_until=NULL WHERE id=1 AND owner IS NULL AND claim_email=? AND claim_until>? AND ${ready}`,
      id,
      new URL(c.req.url).origin,
      await hash("key/" + c.get("instance") + "/" + c.env.APP_MASTER_KEY),
      data.email.toLowerCase(),
      Date.now(),
    ),
    sql(
      c,
      "INSERT INTO orgs SELECT ?,'My organization' WHERE changes()=1",
      org,
    ),
    sql(
      c,
      "INSERT INTO projects SELECT ?,?,'My project' WHERE changes()=1",
      project,
      org,
    ),
    sql(
      c,
      "INSERT INTO members SELECT ?,?,'owner' WHERE changes()=1",
      project,
      id,
    ),
    sql(
      c,
      "INSERT INTO audit(project,actor,action,target,created) SELECT ?,?,'claim',?,? WHERE changes()=1",
      project,
      id,
      org,
      Date.now(),
    ),
  ]);
  if (!out[0].meta.changes) throw new Problem(409, "ALREADY_CLAIMED");
  for (const cookie of headers.getSetCookie())
    c.header("Set-Cookie", cookie, { append: true });
  if (c.env.FORMNYX_SETUP_KEY)
    deleteCookie(c, cookieName(c), {
      path: "/",
      secure: c.req.url.startsWith("https:"),
    });
  return c.json({ claimed: true }, 201);
});
api.post("/auth/login", async (c) => {
  const data = login.parse({ email: localOwner, ...(await body(c)) });
  const res = await (
    await auth(c)
  ).api.signInEmail({
    body: { email: data.email, password: data.password },
    asResponse: true,
    headers: c.req.raw.headers,
  });
  if (!res.ok)
    throw new Problem(
      401,
      "INVALID_CREDENTIALS",
      data.email === localOwner
        ? "Check your owner password or use Forgot password with your recovery code."
        : undefined,
    );
  for (const cookie of res.headers.getSetCookie())
    c.header("Set-Cookie", cookie, { append: true });
  return c.json({ ok: true });
});
api.post("/auth/logout", async (c) =>
  (await auth(c)).api.signOut({ headers: c.req.raw.headers, asResponse: true }),
);
const inviteToken = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{44}$/),
});
const unavailable =
  "This invitation has expired, was revoked or has already been used. Ask the project owner for a new link.";
api.post("/invitations/preview", async (c) => {
  const input = inviteToken.safeParse(await body(c));
  if (!input.success) throw new Problem(403, "INVALID_INVITATION", unavailable);
  const invitation = await sql(
    c,
    `SELECT p.name AS project, i.role, i.expires FROM invites i
    JOIN projects p ON p.id=i.project JOIN members m ON m.project=i.project AND m.user=i.issuer AND m.role='owner'
    WHERE i.digest=? AND i.used_by IS NULL AND i.expires>?`,
    await hash(input.data.token),
    Date.now(),
  ).first();
  if (!invitation) throw new Problem(403, "INVALID_INVITATION", unavailable);
  return c.json(invitation);
});
api.post("/auth/join", async (c) => {
  const data = login.parse(await body(c));
  if (data.email.toLowerCase() === localOwner)
    throw new Problem(422, "VALIDATION_FAILED", "Use your own email address.");
  const d = await hash(data.proof || "");
  const inv = await sql(
    c,
    `UPDATE invites SET pending_email=? WHERE digest=? AND expires>? AND used_by IS NULL AND (pending_email IS NULL OR pending_email=?)
    AND EXISTS(SELECT 1 FROM members m WHERE m.project=invites.project AND m.user=invites.issuer AND m.role='owner')
    AND ${ready} RETURNING digest`,
    data.email.toLowerCase(),
    d,
    Date.now(),
    data.email.toLowerCase(),
  ).first();
  if (!inv)
    throw new Problem(
      403,
      "INVALID_INVITATION",
      "Use the email you registered with and sign in, or ask the project owner for a new link.",
    );
  // An interrupted signup may already have created the account. The client
  // must still authenticate and accept the unexpired link as that identity.
  if (
    await sql(
      c,
      "SELECT id FROM user WHERE email=?",
      data.email.toLowerCase(),
    ).first()
  )
    return c.json({ ok: true }, 201);
  await (
    await auth(c)
  ).api.signUpEmail({
    body: {
      email: data.email,
      name: data.name || "Member",
      password: data.password,
    },
  });
  return c.json({ ok: true }, 201);
});
api.post("/auth/recover", async (c) => {
  const { email, password, proof } = login
    .required({ proof: true })
    .parse({ email: localOwner, ...(await body(c)) });
  const digest = await hash(proof);
  const invalid = new Problem(
    403,
    "INVALID_RECOVERY_CODE",
    email === localOwner
      ? "Check your recovery code. Each code can be used only once."
      : "Check your email and recovery code. Each code can be used only once.",
  );
  const person = await sql(
    c,
    `SELECT user FROM recovery WHERE digest=? AND user=(SELECT id FROM user WHERE email=?) AND ${ready}`,
    digest,
    email.toLowerCase(),
  ).first<{ user: string }>();
  if (!person) throw invalid;
  // Token preparation is retryable. Only the winner of the conditional delete
  // may use its server-side token, even if multiple preparations overlapped.
  let token = "";
  const a = await auth(c, (user, value) => {
    if (user === person.user) token = value;
  });
  const unavailable = new Problem(
    503,
    "RESET_UNAVAILABLE",
    "Reset could not start. Wait a minute and try the same code again.",
  );
  try {
    await a.api.requestPasswordReset({ body: { email } });
  } catch {
    throw unavailable;
  }
  if (!token) throw unavailable;
  const consumed = await sql(
    c,
    `DELETE FROM recovery WHERE digest=? AND user=? AND ${ready} RETURNING user`,
    digest,
    person.user,
  ).first();
  if (!consumed) throw invalid;
  try {
    await a.api.resetPassword({ body: { token, newPassword: password } });
  } catch {
    // The password write may already have committed. Never re-arm this code.
    throw new Problem(
      503,
      "RESET_UNCONFIRMED",
      "This code was used. Try signing in with the new password. If needed, use an existing signed-in device to create a new recovery code.",
    );
  }
  return c.json({ ok: true });
});
api.use("*", async (c, next) => {
  if (accessConfig(c.env) !== undefined) {
    await next();
    return;
  }
  const session = await (
    await auth(c)
  ).api.getSession({ headers: c.req.raw.headers });
  if (
    !session ||
    Date.now() - session.session.createdAt.getTime() > 30 * 86400000
  )
    throw new Problem(401, "SIGN_IN_REQUIRED");
  c.set("sessionId", session.session.id);
  c.set("user", session.user.id);
  c.set("fresh", Date.now() - session.session.createdAt.getTime() < 600000);
  await next();
});
api.post("/account/confirm", async (c) => {
  const { password } = z
    .object({ password: z.string().min(1).max(128) })
    .strict()
    .parse(await body(c));
  const user = c.get("user"),
    previous = c.get("sessionId");
  const owner = await sql(c, "SELECT email FROM user WHERE id=?", user).first<{
    email: string;
  }>();
  if (!owner) throw new Problem(401, "SIGN_IN_REQUIRED");
  // Always resolve the identity from the current session. A new login alone
  // cannot authorize continuation if the original session was revoked meanwhile.
  const result = await (
    await auth(c)
  ).api.signInEmail({
    body: { email: owner.email, password },
    headers: c.req.raw.headers,
    asResponse: true,
  });
  if (!result.ok)
    throw new Problem(
      401,
      "INVALID_CREDENTIALS",
      "Check your password and try again.",
    );
  const issued = z
    .object({ token: z.string().min(1), user: z.object({ id: z.string() }) })
    .parse(await result.json());
  const rotated = await sql(
    c,
    `DELETE FROM session WHERE id=? AND userId=? AND userId=?
     AND EXISTS(SELECT 1 FROM session AS replacement WHERE replacement.token=? AND replacement.userId=? AND replacement.id!=?)`,
    previous,
    user,
    issued.user.id,
    issued.token,
    user,
    previous,
  ).run();
  if (rotated.meta.changes !== 1) {
    await sql(c, "DELETE FROM session WHERE token=?", issued.token).run();
    throw new Problem(
      401,
      "SIGN_IN_REQUIRED",
      "Your session ended. Sign in again.",
    );
  }
  for (const cookie of result.headers.getSetCookie())
    c.header("Set-Cookie", cookie, { append: true });
  return c.json({ ok: true });
});
api.get("/account", async (c) => {
  const row = await sql(
    c,
    "SELECT (SELECT created FROM recovery WHERE user=?) AS created",
    c.get("user"),
  ).first();
  return c.json(row);
});
api.post("/account/password", async (c) => {
  const input = z
    .object({
      currentPassword: z.string().min(1).max(128),
      newPassword: z.string().min(12).max(128),
    })
    .strict()
    .parse(await body(c));
  if (input.currentPassword === input.newPassword)
    throw new Problem(422, "SAME_PASSWORD", "Choose a different password.");
  // The password_replaced trigger invalidates all old sessions and recovery
  // credentials. Better Auth issues a replacement cookie for this browser.
  const result = await (
    await auth(c)
  ).api.changePassword({
    headers: c.req.raw.headers,
    body: { ...input, revokeOtherSessions: true },
    asResponse: true,
  });
  if (!result.ok) {
    if (result.status === 400)
      throw new Problem(
        400,
        "INVALID_PASSWORD",
        "Check your current password and try again.",
      );
    throw new Problem(
      503,
      "PASSWORD_CHANGE_FAILED",
      "Could not change your password. Sign in again and retry.",
    );
  }
  for (const cookie of result.headers.getSetCookie())
    c.header("Set-Cookie", cookie, { append: true });
  return c.json({ ok: true });
});
api.post("/account/recovery", async (c) => {
  fresh(c);
  const proof = randomId() + randomId(),
    user = c.get("user"),
    now = Date.now();
  const [r] = await c.env.DB.batch([
    sql(
      c,
      `INSERT INTO recovery SELECT userId,?,? FROM session WHERE id=? AND userId=? AND ${ready} ON CONFLICT(user) DO UPDATE SET digest=excluded.digest,created=excluded.created`,
      await hash(proof),
      now,
      c.get("sessionId"),
      user,
    ),
    sql(
      c,
      "INSERT INTO audit(actor,action,target,created) SELECT ?,'recovery_created',?,? WHERE changes()=1",
      user,
      user,
      now,
    ),
  ]);
  changed(r);
  return c.json({ proof }, 201);
});
api.post("/account/revoke-others", async (c) => {
  fresh(c);
  const r = await sql(
    c,
    `DELETE FROM session WHERE userId=? AND id!=? AND ${ready}`,
    c.get("user"),
    c.get("sessionId"),
  ).run();
  return c.json({ revoked: r.meta.changes });
});
api.get("/me", async (c) => {
  const user = c.get("user");
  const projects = await sql(
    c,
    "SELECT p.id,p.name,o.name AS organization,o.id AS org,m.role FROM projects p JOIN members m ON p.id=m.project JOIN orgs o ON p.org=o.id WHERE m.user=? ORDER BY p.rowid",
    user,
  ).all();
  const profile = await sql(
    c,
    "SELECT name,email FROM user WHERE id=?",
    user,
  ).first();
  return c.json({
    user,
    ...profile,
    owner: c.get("owner") === user,
    ...(accessConfig(c.env) !== undefined ? { access: true } : {}),
    projects: projects.results,
  });
});
api.post("/invitations/accept", async (c) => {
  const { token } = inviteToken.parse(await body(c));
  const digest = await hash(token),
    user = c.get("user");
  const [r] = await c.env.DB.batch([
    sql(
      c,
      `UPDATE invites SET used_by=? WHERE digest=? AND used_by IS NULL AND expires>? AND ${ready} AND EXISTS (SELECT 1 FROM members m WHERE m.project=invites.project AND m.user=invites.issuer AND role='owner') AND NOT EXISTS(SELECT 1 FROM members WHERE project=invites.project AND user=?) AND (pending_email IS NULL OR pending_email=(SELECT email FROM user WHERE id=?)) RETURNING project`,
      user,
      digest,
      Date.now(),
      user,
      user,
    ),
    sql(
      c,
      "INSERT INTO members SELECT project,used_by,role FROM invites WHERE digest=? AND changes()=1",
      digest,
    ),
  ]);
  if (!r.meta.changes)
    throw new Problem(
      409,
      "INVITATION_UNAVAILABLE",
      "Check whether you already belong to this project or ask the owner for a fresh invitation.",
    );
  return c.json({
    ok: true,
    project: (r.results[0] as { project: string }).project,
  });
});
