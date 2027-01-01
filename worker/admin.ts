import { assistEnabled } from "./assist";
import { responseCsv } from "../shared/export";
import { tags } from "../shared/rules";
import { z } from "zod";
import { api } from "./identity";
import {
  sql,
  allowed,
  all,
  staff,
  body,
  changed,
  revision,
  fresh,
  Problem,
  uuid,
  randomId,
  hash,
  ready,
  type C,
} from "./core";
import { schema, normalize, type Config } from "../shared/form";

const name = z.string().trim().min(1).max(80);
const roles = "'owner'";
const who = (c: C) => c.get("user");
const items = async (c: C, q: string, ...args: unknown[]) =>
  c.json({ items: (await sql(c, q, ...args).all()).results });
const manager = (column: string) => allowed(column);
async function workspace(c: C, newOrg: boolean) {
  if (c.get("owner") !== who(c)) throw new Problem(403, "FORBIDDEN");
  const label = name.parse((await body(c)).name);
  const org = newOrg ? uuid() : c.req.param("org"),
    id = uuid(),
    user = who(c);
  const statements = newOrg
    ? [
        sql(
          c,
          `INSERT INTO orgs SELECT ?,? WHERE ${ready} AND (SELECT owner FROM installation)=?`,
          org,
          label,
          user,
        ),
      ]
    : [];
  const r = await c.env.DB.batch([
    ...statements,
    sql(
      c,
      `INSERT INTO projects SELECT ?,id,? FROM orgs WHERE id=? AND ${ready} AND (SELECT owner FROM installation)=?`,
      id,
      newOrg ? "Main project" : label,
      org,
      user,
    ),
    sql(
      c,
      "INSERT INTO members SELECT ?,?,'owner' WHERE changes()=1",
      id,
      user,
    ),
  ]);
  changed(r[r.length - 1]);
  return c.json({ id, org }, 201);
}
api.post("/organizations", (c) => workspace(c, true));
api.post("/organizations/:org/projects", (c) => workspace(c, false));
api.get("/projects/:p/members", (c) =>
  items(
    c,
    `SELECT u.id,u.name,mbr.role FROM members mbr JOIN user u ON u.id=mbr.user WHERE mbr.project=? AND ${allowed("mbr.project", staff)}`,
    c.req.param("p"),
    who(c),
  ),
);
api.post("/projects/:p/members", async (c) => {
  fresh(c);
  const role = z
    .enum(["operator", "manager", "viewer"])
    .parse((await body(c)).role);
  const token = randomId() + randomId();
  const digest = await hash(token);
  changed(
    await sql(
      c,
      `INSERT INTO invites(digest,project,role,issuer,expires,used_by) SELECT ?,id,?,?,?,NULL FROM projects WHERE id=? AND ${allowed("projects.id", roles)}`,
      digest,
      role,
      who(c),
      Date.now() + 86400000,
      c.req.param("p"),
      who(c),
    ).run(),
  );
  return c.json(
    {
      id: digest.slice(0, 24),
      role,
      link: new URL("/invite#" + token, c.req.url).href,
    },
    201,
  );
});
// The public invite ID is a digest prefix. Never expose a full digest in a cursor.
async function projectList(c: C, kind: "forms" | "invitations") {
  const forms = kind === "forms";
  const query = c.req.query("cursor");
  const cursor =
    query === undefined
      ? null
      : z
          .tuple([
            z.coerce.number().int().nonnegative().safe(),
            forms ? z.uuid() : z.string().regex(/^[a-f0-9]{24}$/),
          ])
          .parse(query.split("."));
  const order = forms ? "created" : "expires";
  const key = forms ? "id" : "substr(digest,1,24)";
  const base = forms
    ? `SELECT id,name,status,public,rev,version,created FROM forms WHERE project=? AND ${allowed("forms.project", all)}`
    : `SELECT substr(digest,1,24) AS id,role,expires FROM invites WHERE project=? AND ${allowed("invites.project", roles)} AND used_by IS NULL AND expires>?`;
  const after = cursor ? ` AND (${order},${key}) < (?,?)` : "";
  const { results } = await sql(
    c,
    `${base}${after} ORDER BY ${order} DESC,${key} DESC LIMIT 51`,
    c.req.param("p"),
    who(c),
    ...(forms ? [] : [Date.now()]),
    ...(cursor ?? []),
  ).all<{ id: string; created?: number; expires?: number }>();
  const last = results[49];
  return c.json({
    items: results.slice(0, 50),
    nextCursor: results.length > 50 ? last[order] + "." + last.id : null,
  });
}
api.get("/projects/:p/invitations", (c) => projectList(c, "invitations"));
api.delete("/projects/:p/invitations/:id", async (c) => {
  fresh(c);
  const id = z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .parse(c.req.param("id"));
  const [r] = await c.env.DB.batch([
    sql(
      c,
      `DELETE FROM invites WHERE project=? AND ${allowed("invites.project", roles)} AND substr(digest,1,24)=? AND used_by IS NULL`,
      c.req.param("p"),
      who(c),
      id,
    ),
    sql(
      c,
      "INSERT INTO audit(project,actor,action,target,created) SELECT ?,?,'invitation_revoked',?,? WHERE changes()=1",
      c.req.param("p"),
      who(c),
      id,
      Date.now(),
    ),
  ]);
  changed(r);
  return c.json({ ok: true });
});
api.get("/projects/:p/audit", async (c) => {
  const before = z.coerce
    .number()
    .int()
    .positive()
    .safe()
    .optional()
    .parse(c.req.query("cursor"));
  const { results } = await sql(
    c,
    `SELECT a.id,a.action,a.actor,a.target,a.created,u.name FROM audit a LEFT JOIN user u ON a.actor=u.id WHERE a.project=? AND ${allowed("a.project", roles)} AND a.id<? ORDER BY a.id DESC LIMIT 31`,
    c.req.param("p"),
    who(c),
    before ?? Number.MAX_SAFE_INTEGER,
  ).all<{ id: number }>();
  return c.json({
    items: results.slice(0, 30),
    nextCursor: results.length > 30 ? String(results[29].id) : null,
  });
});
api.delete("/projects/:p/members/:id", async (c) => {
  fresh(c);
  changed(
    await sql(
      c,
      `DELETE FROM members WHERE project=? AND user=? AND role!='owner' AND ${allowed("members.project", roles)}`,
      c.req.param("p"),
      c.req.param("id"),
      who(c),
    ).run(),
  );
  return c.json({ ok: true });
});
api.get("/projects/:p/forms", (c) => projectList(c, "forms"));
api.post("/projects/:p/forms", async (c) => {
  const config = schema.parse(await body(c)),
    id = uuid();
  changed(
    await sql(
      c,
      `INSERT INTO forms(id,project,public,name,draft,created) SELECT ?,id,?,?,?,? FROM projects WHERE id=? AND ${manager("projects.id")}`,
      id,
      randomId(),
      config.name,
      JSON.stringify(
        schema.parse({
          ...config,
          discoverable: config.discoverable ?? false,
          frameParents: config.frameParents ?? [],
        }),
      ),
      Date.now(),
      c.req.param("p"),
      who(c),
    ).run(),
  );
  return c.json({ id }, 201);
});
api.get("/forms/:id", async (c) => {
  const row = await sql(
    c,
    `SELECT f.*,v.config FROM forms f LEFT JOIN versions v ON f.version=v.id WHERE f.id=? AND ${manager("f.project")}`,
    c.req.param("id"),
    who(c),
  ).first<{ rev: number; draft: string; config: string | null }>();
  if (!row) throw new Problem(404, "NOT_FOUND");
  c.header("ETag", '"' + row.rev + '"');
  return c.json({
    ...row,
    draft: JSON.parse(row.draft),
    live: row.config ? JSON.parse(row.config) : null,
  });
});
api.patch("/forms/:id", async (c) => {
  const v = schema.parse(await body(c)),
    rev = revision(c);
  // Older editors omit policy keys. Preserve the saved values at the same revision.
  if (v.discoverable === undefined || v.frameParents === undefined) {
    const prev = await sql(
      c,
      `SELECT draft FROM forms WHERE id=? AND rev=? AND ${manager("forms.project")}`,
      c.req.param("id"),
      rev,
      who(c),
    ).first<{ draft: string }>();
    if (prev) {
      const old = JSON.parse(prev.draft) as Config;
      v.discoverable ??= old.discoverable;
      v.frameParents ??= old.frameParents;
    }
  }
  changed(
    await sql(
      c,
      `UPDATE forms SET name=?,draft=?,rev=rev+1 WHERE id=? AND rev=? AND ${manager("forms.project")}`,
      v.name,
      JSON.stringify(schema.parse(v)),
      c.req.param("id"),
      rev,
      who(c),
    ).run(),
  );
  return c.json({ rev: rev + 1 });
});
api.get("/forms/:id/versions", async (c) => {
  const value = c.req.query("cursor");
  const cursor = value
    ? z
        .tuple([z.coerce.number().int().nonnegative().safe(), z.uuid()])
        .parse(value.split("."))
    : null;
  const { results } = await sql(
    c,
    `SELECT v.* FROM versions v JOIN forms f ON v.form=f.id WHERE f.id=? AND ${manager("f.project")} ${cursor ? "AND (v.created,v.id)<(?,?)" : ""} ORDER BY v.created DESC,v.id DESC LIMIT 11`,
    c.req.param("id"),
    who(c),
    ...(cursor ?? []),
  ).all<{ id: string; created: number }>();
  return c.json({
    items: results.slice(0, 10),
    nextCursor:
      results.length > 10 ? results[9].created + "." + results[9].id : null,
  });
});
api.post("/forms/:id/publish", async (c) => {
  const id = c.req.param("id"),
    version = uuid(),
    rev = revision(c);
  // Both draft and live config use the schema serializer, including rules.
  // Check the same permissions and revision inside the publication transaction.
  const eligible = `id=? AND rev=? AND status!='archived' AND ${manager("forms.project")}
  AND (json_extract(draft,'$.hosted')=0 OR json_array_length(draft,'$.fields')>0)
  AND (json_extract(draft,'$.autoAssign') IS NULL OR EXISTS(SELECT 1 FROM members a WHERE a.project=forms.project AND a.user=json_extract(draft,'$.autoAssign') AND a.role!='viewer'))`;
  const unchanged =
    "EXISTS (SELECT 1 FROM versions v WHERE v.id=forms.version AND v.form=forms.id AND v.config=forms.draft)";
  const [current, r] = await c.env.DB.batch([
    sql(
      c,
      `SELECT version FROM forms WHERE ${eligible} AND ${unchanged}`,
      id,
      rev,
      who(c),
    ),
    sql(
      c,
      `INSERT INTO versions SELECT ?,id,draft,? FROM forms WHERE ${eligible} AND NOT ${unchanged}`,
      version,
      Date.now(),
      id,
      rev,
      who(c),
    ),
    sql(
      c,
      "UPDATE forms SET version=?,status=CASE WHEN status='paused' THEN 'paused' ELSE 'active' END,rev=rev+1 WHERE id=? AND changes()=1",
      version,
      id,
    ),
  ]);
  if (current.results.length)
    return c.json({
      version: (current.results[0] as { version: string }).version,
      rev,
    });
  changed(r);
  return c.json({ version, rev: rev + 1 });
});
api.post("/forms/:id/test-submissions", async (c) => {
  const r = await sql(
    c,
    `SELECT v.config,f.version FROM forms f JOIN versions v ON v.id=f.version WHERE f.id=? AND ${allowed("f.project", staff)}`,
    c.req.param("id"),
    who(c),
  ).first<{ config: string; version: string }>();
  if (!r) throw new Problem(404, "NOT_FOUND");
  const { payload, errors } = normalize(
    JSON.parse(r.config) as Config,
    await body(c),
    true,
  );
  if (!payload)
    throw new Problem(422, "VALIDATION_FAILED", "Check the fields", errors);
  const id = uuid();
  changed(
    await sql(
      c,
      `INSERT INTO submissions(id,project,form,version,test,payload,created) SELECT ?,project,id,version,1,?,? FROM forms WHERE id=? AND version=? AND ${allowed("forms.project", staff)}`,
      id,
      payload,
      Date.now(),
      c.req.param("id"),
      r.version,
      who(c),
    ).run(),
  );
  return c.json({ id }, 201);
});
api.post("/forms/:id/:action", async (c) => {
  const action = c.req.param("action"),
    rev = revision(c);
  const transitions: Record<string, string[]> = {
    pause: ["active", "paused"],
    resume: ["paused", "active"],
    archive: ["active", "archived"],
    unarchive: ["archived", "paused"],
  };
  if (!Object.hasOwn(transitions, action)) throw new Problem(404, "NOT_FOUND");
  const [from, to] = transitions[action];
  changed(
    await sql(
      c,
      `UPDATE forms SET status=CASE WHEN ?='paused' AND version IS NULL THEN 'draft' ELSE ? END,rev=rev+1 WHERE id=? AND (status=? OR (?='archive' AND status IN ('draft','paused'))) AND rev=? AND ${manager("forms.project")}`,
      to,
      to,
      c.req.param("id"),
      from,
      action,
      rev,
      who(c),
    ).run(),
  );
  return c.json({ rev: rev + 1 });
});
const status = z.enum(["new", "in_progress", "resolved", "archived", "spam"]);
async function inbox(c: C, download = false) {
  const q = c.req.query(),
    project = c.req.param("p"),
    trash = q.view === "trash";
  if (download) fresh(c);
  const scope = download
    ? "'owner','manager'"
    : trash
      ? "'owner','manager'"
      : q.view === "test"
        ? staff
        : all;
  const clauses = [
    "s.project=?",
    allowed("s.project", scope),
    "s.test=?",
    trash ? "s.deleted IS NOT NULL AND s.purge_after>?" : "s.deleted IS NULL",
  ];
  const values: unknown[] = [project, who(c), Number(q.view === "test")];
  if (trash) values.push(Date.now());
  if (q.status) {
    clauses.push("s.status=?");
    values.push(status.parse(q.status));
  }
  if (q.tag) {
    clauses.push(allowed("s.project", staff));
    values.push(who(c));
    clauses.push("EXISTS(SELECT 1 FROM json_each(s.tags) WHERE value=?)");
    values.push(q.tag);
  }
  if (q.response) {
    clauses.push("s.id=?");
    values.push(q.response);
  }
  if (q.form) {
    clauses.push("s.form=?");
    values.push(q.form);
  }
  if (q.view === "unread") clauses.push("s.unread=1");
  if (q.assignee) {
    clauses.push(allowed("s.project", staff));
    values.push(who(c));
    if (q.assignee === "none") clauses.push("s.assignee IS NULL");
    else {
      clauses.push("s.assignee=?");
      values.push(z.string().max(128).parse(q.assignee));
    }
  }
  if (q.q) {
    clauses.push(
      "s.created>=? AND EXISTS(SELECT 1 FROM json_tree(s.payload) j WHERE j.atom IS NOT NULL AND instr(lower(CASE j.type WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' ELSE CAST(j.atom AS TEXT) END),lower(?))>0)",
    );
    const days = z.enum(["30", "90", "365"]).parse(q.days || "30");
    values.push(
      Date.now() - Number(days) * 86400000,
      z.string().max(80).parse(q.q),
    );
  }
  if (q.cursor) {
    const [stamp, id] = q.cursor.split(".");
    clauses.push("(s.created,s.id)<(?,?)");
    values.push(
      z.coerce.number().int().positive().parse(stamp),
      z.uuid().parse(id),
    );
  }
  const entries = sql(
    c,
    `SELECT s.id,s.form,f.name,s.created,EXISTS(SELECT 1 FROM attachments a WHERE a.submission=s.id) AS attachment,s.payload,s.status,s.unread,s.rev,s.version,s.deleted,s.test,
 CASE WHEN ${allowed("s.project", staff)} THEN s.tags ELSE '[]' END tags,
 CASE WHEN ${allowed("s.project", staff)} THEN s.assignee END assignee
 FROM submissions s JOIN forms f ON s.form=f.id WHERE ${clauses.join(" AND ")} ORDER BY s.created DESC,s.id DESC LIMIT 11`,
    who(c),
    who(c),
    ...values,
  );
  // Read role and rows in one D1 transaction, including empty filtered pages.
  const [membership, page] = await c.env.DB.batch([
    sql(
      c,
      "SELECT role FROM members WHERE project=? AND user=? AND " + ready,
      project,
      who(c),
    ),
    entries,
  ]);
  const member = membership.results[0] as { role: string } | undefined;
  const results = page.results as {
    id: string;
    created: number;
    payload: string;
    tags: string;
  }[];
  const rows = results.slice(0, 10).map((r) => ({
    ...r,
    tags: JSON.parse(r.tags),
    payload: JSON.parse(r.payload),
  }));
  const nextCursor =
    results.length > 10 ? rows[9].created + "." + rows[9].id : null;
  if (!download) {
    if (!member)
      return c.json({ items: [], nextCursor: null, accessLost: true });
    return c.json({
      items: rows,
      nextCursor,
      role: member.role,
      assist: member.role !== "viewer" && assistEnabled(c.env),
    });
  }
  if (!member) throw new Problem(404, "NOT_FOUND");
  if (member.role !== "owner" && member.role !== "manager")
    throw new Problem(403, "FORBIDDEN");
  c.header("X-Next-Cursor", nextCursor || "");
  if (q.format === "csv") {
    c.header("Content-Type", "text/csv; charset=utf-8");
    c.header("Content-Disposition", 'attachment; filename="formnyx.csv"');
    return c.body(responseCsv(rows));
  }
  return c.json({
    schema: 1,
    project,
    exportedAt: new Date().toISOString(),
    snapshot: false,
    items: rows,
    nextCursor,
  });
}
api.get("/projects/:p/submissions", (c) => inbox(c));
api.post("/projects/:p/bulk", async (c) => {
  const data = z
    .object({
      items: z
        .array(z.object({ id: z.uuid(), rev: z.number().int().positive() }))
        .min(1)
        .max(10),
      status,
    })
    .strict()
    .parse(await body(c));
  const ids = JSON.stringify(data.items);
  // One D1 statement. A stale row or mismatched scope prevents the whole update.
  const r = await sql(
    c,
    `WITH requested AS (SELECT json_extract(value,'$.id') id,json_extract(value,'$.rev') rev FROM json_each(?)),
 eligible AS MATERIALIZED (SELECT s.id FROM submissions s WHERE s.project=? AND s.deleted IS NULL AND s.test=0 AND (s.id,s.rev) IN (SELECT id,rev FROM requested) AND ${allowed("s.project", staff)})
 UPDATE submissions SET status=?,rev=rev+1 WHERE id IN(SELECT id FROM eligible) AND (SELECT count(*) FROM eligible)=?`,
    ids,
    c.req.param("p"),
    who(c),
    data.status,
    data.items.length,
  ).run();
  if (!r.meta.changes) {
    const membership = await sql(
      c,
      "SELECT role FROM members WHERE project=? AND user=?",
      c.req.param("p"),
      who(c),
    ).first<{ role: string }>();
    if (!membership) throw new Problem(404, "NOT_FOUND");
    if (membership.role === "viewer") throw new Problem(403, "FORBIDDEN");
    changed(r);
  }
  return c.json({ updated: r.meta.changes });
});
api.get("/projects/:p/export", (c) => inbox(c, true));
// Diagnose only failed writes. Authorization stays in the mutation itself.
async function checkWrite(
  c: C,
  result: D1Result,
  assignee?: string | null,
  restore = false,
) {
  if (result.meta.changes) return;
  const row = await sql(
    c,
    `SELECT m.role,s.rev,s.deleted,s.purge_after,
 EXISTS(SELECT 1 FROM members a WHERE a.project=s.project AND a.user=? AND a.role!='viewer') assignable
 FROM submissions s JOIN members m ON m.project=s.project AND m.user=? WHERE s.id=? AND ${ready}`,
    assignee ?? null,
    who(c),
    c.req.param("id"),
  ).first<{
    role: string;
    rev: number;
    deleted: number | null;
    purge_after: number | null;
    assignable: number;
  }>();
  if (!row) throw new Problem(404, "NOT_FOUND");
  if (row.role === "viewer" || (restore && row.role === "operator"))
    throw new Problem(403, "FORBIDDEN");
  if (
    restore
      ? !row.purge_after || row.purge_after <= Date.now()
      : row.deleted !== null
  )
    throw new Problem(404, "NOT_FOUND");
  if (c.req.header("If-Match") && revision(c) !== row.rev) changed(result);
  if (assignee != null && !row.assignable)
    throw new Problem(
      422,
      "INVALID_ASSIGNEE",
      "Choose a current owner, manager or operator.",
    );
  changed(result);
}
// Project only answered field labels. Never expose rules or the manager-only form config.
api.get("/submissions/:id/labels", async (c) => {
  const row = await sql(
    c,
    `SELECT v.config,s.payload FROM submissions s JOIN versions v ON v.form=s.form AND v.id=s.version
    WHERE s.id=? AND ((s.deleted IS NULL AND s.test=0 AND ${allowed("s.project", all)})
    OR (s.deleted IS NULL AND s.test=1 AND ${allowed("s.project", staff)})
    OR (s.deleted IS NOT NULL AND s.purge_after>? AND ${manager("s.project")}))`,
    c.req.param("id"),
    who(c),
    who(c),
    Date.now(),
    who(c),
  ).first<{ config: string; payload: string }>();
  if (!row) throw new Problem(404, "NOT_FOUND");
  const { fields } = JSON.parse(row.config) as Config;
  const answers = JSON.parse(row.payload);
  return c.json({
    labels: Object.fromEntries(
      (fields ?? [])
        .filter((f) => Object.hasOwn(answers, f.key))
        .map((f) => [f.key, f.label]),
    ),
  });
});
api.get("/submissions/:id/notes", async (c) => {
  const membership = await sql(
    c,
    `SELECT m.role FROM submissions s JOIN members m ON m.project=s.project AND m.user=? WHERE s.id=? AND s.deleted IS NULL AND ${ready}`,
    who(c),
    c.req.param("id"),
  ).first<{ role: string }>();
  if (!membership) throw new Problem(404, "NOT_FOUND");
  if (membership.role === "viewer") throw new Problem(403, "FORBIDDEN");
  return items(
    c,
    `SELECT n.id,n.body,n.created,u.name FROM notes n JOIN user u ON u.id=n.user JOIN submissions s ON s.id=n.submission WHERE s.id=? AND s.deleted IS NULL AND ${allowed("s.project", staff)} ORDER BY n.created DESC LIMIT 50`,
    c.req.param("id"),
    who(c),
  );
});
api.post("/submissions/:id/notes", async (c) => {
  const note = z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .parse((await body(c)).body);
  await checkWrite(
    c,
    await sql(
      c,
      `INSERT INTO notes SELECT ?,id,?,?,? FROM submissions WHERE id=? AND deleted IS NULL AND ${allowed("submissions.project", staff)}`,
      uuid(),
      who(c),
      note,
      Date.now(),
      c.req.param("id"),
      who(c),
    ).run(),
  );
  return c.json({ ok: true }, 201);
});
api.patch("/submissions/:id", async (c) => {
  const patch = z
    .object({
      status: status.optional(),
      unread: z.boolean().optional(),
      assigneeId: z.string().nullable().optional(),
      tags: tags.optional(),
    })
    .strict()
    .parse(await body(c));
  await checkWrite(
    c,
    await sql(
      c,
      `UPDATE submissions SET tags=coalesce(?,tags),status=coalesce(?,status),unread=coalesce(?,unread),assignee=CASE WHEN ? THEN ? ELSE assignee END,rev=rev+1 WHERE id=? AND rev=? AND deleted IS NULL AND ${allowed("submissions.project", staff)} AND (? IS NULL OR EXISTS(SELECT 1 FROM members m WHERE m.user=? AND m.project=submissions.project AND m.role!='viewer'))`,
      patch.tags ? JSON.stringify(patch.tags) : null,
      patch.status ?? null,
      patch.unread === undefined ? null : Number(patch.unread),
      Number("assigneeId" in patch),
      patch.assigneeId ?? null,
      c.req.param("id"),
      revision(c),
      who(c),
      patch.assigneeId ?? null,
      patch.assigneeId ?? null,
    ).run(),
    patch.assigneeId,
  );
  return c.json({ ok: true });
});
api.delete("/submissions/:id", async (c) => {
  const now = Date.now();
  await checkWrite(
    c,
    await sql(
      c,
      `UPDATE submissions SET deleted=?,purge_after=?,rev=rev+1 WHERE id=? AND rev=? AND deleted IS NULL AND ${allowed("submissions.project", staff)}`,
      now,
      now + 30 * 86400000,
      c.req.param("id"),
      revision(c),
      who(c),
    ).run(),
  );
  return c.json({ ok: true });
});
api.post("/trash/submission/:id/restore", async (c) => {
  await checkWrite(
    c,
    await sql(
      c,
      `UPDATE submissions SET deleted=NULL,purge_after=NULL,rev=rev+1 WHERE id=? AND rev=? AND purge_after>? AND ${manager("submissions.project")}`,
      c.req.param("id"),
      revision(c),
      Date.now(),
      who(c),
    ).run(),
    null,
    true,
  );
  return c.json({ ok: true });
});
api.get("/projects/:p/analytics", (c) =>
  items(
    c,
    `SELECT status,count(*) AS total FROM submissions s WHERE s.project=? AND ${allowed("s.project", all)} AND s.test=0 AND s.deleted IS NULL AND s.created>=? GROUP BY status`,
    c.req.param("p"),
    who(c),
    Date.now() - 30 * 86400000,
  ),
);
api.get("/projects/:p/trends", (c) => {
  const now = Date.now(),
    period = 30 * 86400000;
  return items(
    c,
    `SELECT f.name,s.form,sum(s.created>=?) AS current,sum(s.created<?) AS previous FROM submissions s JOIN forms f ON f.id=s.form WHERE s.project=? AND ${allowed("s.project", all)} AND s.test=0 AND s.deleted IS NULL AND s.status!='spam' AND s.created>=? GROUP BY s.form ORDER BY current DESC,s.form`,
    now - period,
    now - period,
    c.req.param("p"),
    who(c),
    now - 2 * period,
  );
});
api.get("/settings/health", async (c) => {
  if (c.get("owner") !== who(c)) throw new Problem(403, "FORBIDDEN");
  return c.json(
    await sql(
      c,
      "SELECT last_cron,probe_received,(SELECT min(due) FROM deliveries WHERE state='pending') AS oldest_due,(SELECT min(purge_after) FROM submissions WHERE purge_after<=unixepoch()*1000) AS oldest_purge,(SELECT count(*) FROM events WHERE state='pending') AS pending,(SELECT count(*) FROM deliveries WHERE state='unknown') AS ambiguous,(SELECT count(*) FROM deliveries WHERE state='failed' OR mail_status IN ('failed','bounced','rejected')) AS failed,(SELECT count(*) FROM submissions WHERE purge_after>unixepoch()*1000) AS trash,(SELECT count(*) FROM submissions WHERE purge_after<=unixepoch()*1000) AS expired,(SELECT created FROM audit WHERE action='kit_end' ORDER BY id DESC LIMIT 1) AS last_kit FROM installation",
    ).first(),
  );
});
export { api };
