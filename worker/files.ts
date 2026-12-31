import { api } from "./identity";
import { allowed, Problem, sql, staff } from "./core";
type Files = {
  FILE_SCANNER?: Fetcher;
  ATTACHMENTS?: R2Bucket;
  UPLOAD_FORMS?: string;
};
export const files = (env: Env & Files) => env.ATTACHMENTS;
export function acceptsFiles(env: Env & Files, id: string) {
  return (
    !!env.ATTACHMENTS &&
    !!env.FILE_SCANNER &&
    !!env.UPLOAD_FORMS?.split(",")
      .map((x) => x.trim())
      .includes(id)
  );
}
export const objectKey = (instance: string, id: string) =>
  "formnyx-files/" + instance + "/" + id;
export async function inspectFile(file: File) {
  if (!file.size || file.size > 1048576)
    throw new Problem(
      422,
      "INVALID_FILE",
      "Choose a PNG, JPEG or PDF up to 1 MiB.",
    );
  const bytes = await file.arrayBuffer();
  const magic = Array.from(
    new Uint8Array(bytes, 0, Math.min(8, file.size)),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  const kind = magic.startsWith("89504e470d0a1a0a")
    ? "png"
    : magic.startsWith("ffd8ff")
      ? "jpg"
      : magic.startsWith("255044462d")
        ? "pdf"
        : null;
  if (!kind)
    throw new Problem(
      422,
      "INVALID_FILE",
      "Choose a PNG, JPEG or PDF up to 1 MiB.",
    );
  const sha = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  return { sha, kind, bytes };
}
export async function cleanFiles(env: Env, now: number) {
  const bucket = files(env);
  if (!bucket) return;
  const pending = await env.DB.prepare(
    "SELECT submission,instance FROM file_cleanup CROSS JOIN installation WHERE maintenance=0 AND due<=? AND NOT EXISTS(SELECT 1 FROM attachments WHERE submission=file_cleanup.submission) ORDER BY due LIMIT 50",
  )
    .bind(now)
    .all<{ instance: string; submission: string }>();
  if (!pending.results.length) return;
  await bucket.delete(
    pending.results.map((r) => objectKey(r.instance, r.submission)),
  );
  await env.DB.prepare(
    "DELETE FROM file_cleanup WHERE submission IN(SELECT value FROM json_each(?))",
  )
    .bind(JSON.stringify(pending.results.map((r) => r.submission)))
    .run();
}
api.get("/submissions/:id/file", async (c) => {
  const bucket = files(c.env),
    id = c.req.param("id");
  const auth = () =>
    sql(
      c,
      `SELECT a.kind,a.sha FROM attachments a JOIN submissions s ON a.submission=s.id WHERE s.id=? AND s.deleted IS NULL AND ${allowed("s.project", staff)}`,
      id,
      c.get("user"),
    ).first<{ kind: string; sha: string }>();
  const row = await auth();
  if (!bucket || !row) throw new Problem(404, "NOT_FOUND");
  const obj = await bucket.get(objectKey(c.get("instance"), id));
  if (!obj || obj.customMetadata?.sha !== row.sha)
    throw new Problem(410, "FILE_UNAVAILABLE", "File expired or unavailable.");
  const scanner = (c.env as Env & Files).FILE_SCANNER;
  const blocked = () =>
    new Problem(
      423,
      "FILE_QUARANTINED",
      "Attachment held until a clean scan is available.",
    );
  if (!scanner || obj.size > 1048576) throw blocked();
  const bytes = await obj.arrayBuffer();
  const inspected = await inspectFile(new File([bytes], "attachment"));
  if (inspected.sha !== row.sha || inspected.kind !== row.kind) throw blocked();
  try {
    const result = await scanner.fetch("https://scanner.internal/scan", {
      method: "POST",
      body: bytes,
      redirect: "error",
      headers: { "Content-Type": "application/octet-stream" },
      signal: AbortSignal.timeout(10000),
    });
    if (
      result.status !== 200 ||
      result.headers.get("X-Clean-SHA256") !== row.sha
    )
      throw blocked();
  } catch {
    throw blocked();
  }
  const current = await auth();
  if (current?.sha !== row.sha) throw new Problem(404, "NOT_FOUND");
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition":
        'attachment; filename="attachment.' + row.kind + '"',
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
});
