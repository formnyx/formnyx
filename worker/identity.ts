import { timingSafeEqual } from "node:crypto";
import { betterAuth } from "better-auth";
import { z } from "zod";
import {
  body,
  hash,
  sql,
  Problem,
  uuid,
  ready,
  type C,
  type Runtime,
} from "./core";
import { Hono } from "hono";
import { utf8 } from "../shared/form";

declare global {
  interface Env {
    BOOTSTRAP_SECRET: string;
    APP_MASTER_KEY: string;
    STAGING?: string;
  }
}
const valid = (s: string) =>
  typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);
const equal = (a: string, b: string) =>
  valid(a) && valid(b) && timingSafeEqual(utf8.encode(a), utf8.encode(b));
const login = z
  .object({
    email: z.email().max(254),
    password: z.string().min(12).max(128),
    name: z.string().trim().min(1).max(80).optional(),
    proof: z.string().max(128).optional(),
  })
  .strict();

async function auth(c: C) {
  const secret = await hash("formnyx/session/v1/" + c.env.APP_MASTER_KEY);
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
    },
    session: { expiresIn: 604800, updateAge: 86400 },
    advanced: {
      ipAddress: { disableIpTracking: true },
      useSecureCookies: c.req.url.startsWith("https:"),
    },
  });
}
export const api = new Hono<Runtime>();
api.use("*", async (c, next) => {
  const origin = new URL(c.req.url).origin;
  if (c.req.method !== "GET" && c.req.header("origin") !== origin)
    throw new Problem(403, "ORIGIN_DENIED");
  const row = await sql(c, "SELECT * FROM installation WHERE id=1").first<{
    owner: string | null;
    maintenance: number;
    instance: string;
    key_check: string;
    origin: string;
  }>();
  if (!row || row.maintenance || !valid(c.env.APP_MASTER_KEY))
    throw new Problem(503, "INSTALLATION_UNAVAILABLE");
  if (row.owner) {
    if (
      row.origin !== origin ||
      (await hash("key/" + row.instance + "/" + c.env.APP_MASTER_KEY)) !==
        row.key_check
    )
      throw new Problem(503, "INSTALLATION_MISMATCH");
  } else if (
    !valid(c.env.BOOTSTRAP_SECRET || "") ||
    equal(c.env.BOOTSTRAP_SECRET || "", c.env.APP_MASTER_KEY)
  )
    throw new Problem(503, "SETUP_REQUIRED");
  c.set("instance", row.instance);
  c.set("owner", row.owner);
  if (c.req.path.includes("/auth/") || c.req.path.endsWith("/setup/claim")) {
    const { success } = await c.env.AUTH_RATE.limit({
      key: row.instance + ":" + (c.req.header("cf-connecting-ip") || "local"),
    });
    if (!success) throw new Problem(429, "RATE_LIMITED");
  }
  await next();
});
api.get("/setup/status", (c) =>
  c.json({ claimed: !!c.get("owner"), staging: c.env.STAGING === "true" }),
);
api.post("/setup/claim", async (c) => {
  const data = login.parse(await body(c));
  if (c.get("owner") || !equal(data.proof || "", c.env.BOOTSTRAP_SECRET || ""))
    throw new Problem(403, "INVALID_PROOF");
  const a = await auth(c);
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
      `UPDATE installation SET owner=?,origin=?,key_check=? WHERE id=1 AND owner IS NULL AND ${ready}`,
      id,
      new URL(c.req.url).origin,
      await hash("key/" + c.get("instance") + "/" + c.env.APP_MASTER_KEY),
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
  return c.json({ claimed: true }, 201);
});
api.post("/auth/login", async (c) => {
  const data = login.parse(await body(c));
  const res = await (
    await auth(c)
  ).api.signInEmail({
    body: { email: data.email, password: data.password },
    asResponse: true,
    headers: c.req.raw.headers,
  });
  if (!res.ok) throw new Problem(401, "INVALID_CREDENTIALS");
  for (const cookie of res.headers.getSetCookie())
    c.header("Set-Cookie", cookie, { append: true });
  return c.json({ ok: true });
});
api.post("/auth/logout", async (c) =>
  (await auth(c)).api.signOut({ headers: c.req.raw.headers, asResponse: true }),
);
api.post("/auth/join", async (c) => {
  const data = login.parse(await body(c));
  const d = await hash(data.proof || "");
  const inv = await sql(
    c,
    "SELECT digest FROM invites WHERE digest=? AND expires>? AND used_by IS NULL",
    d,
    Date.now(),
  ).first();
  if (!inv) throw new Problem(403, "INVALID_INVITATION");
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
api.use("*", async (c, next) => {
  const session = await (
    await auth(c)
  ).api.getSession({ headers: c.req.raw.headers });
  if (
    !session ||
    Date.now() - session.session.createdAt.getTime() > 30 * 86400000
  )
    throw new Problem(401, "SIGN_IN_REQUIRED");
  c.set("user", session.user.id);
  c.set("fresh", Date.now() - session.session.createdAt.getTime() < 600000);
  await next();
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
    projects: projects.results,
  });
});
api.post("/invitations/accept", async (c) => {
  const { token } = z
    .object({ token: z.string().min(32) })
    .parse(await body(c));
  const digest = await hash(token),
    user = c.get("user");
  const [r] = await c.env.DB.batch([
    sql(
      c,
      `UPDATE invites SET used_by=? WHERE digest=? AND used_by IS NULL AND expires>? AND ${ready} AND EXISTS (SELECT 1 FROM members m WHERE m.project=invites.project AND m.user=invites.issuer AND role='owner') AND NOT EXISTS(SELECT 1 FROM members WHERE project=invites.project AND user=?)`,
      user,
      digest,
      Date.now(),
      user,
    ),
    sql(
      c,
      "INSERT INTO members SELECT project,used_by,role FROM invites WHERE digest=? AND changes()=1",
      digest,
    ),
  ]);
  if (!r.meta.changes) throw new Problem(409, "INVITATION_UNAVAILABLE");
  return c.json({ ok: true });
});
