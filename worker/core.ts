import type { Context } from "hono";
import { utf8 } from "../shared/form";
export type Runtime = {
  Bindings: Env;
  Variables: {
    user: string;
    sessionId: string;
    fresh: boolean;
    instance: string;
    owner: string | null;
  };
};
export type C = Context<Runtime>;
export const uuid = () => crypto.randomUUID();
export const randomId = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .slice(0, 22);
export const hash = async (s: string) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(s))),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
export const sql = (c: C, q: string, ...values: unknown[]) =>
  c.env.DB.prepare(q).bind(...values);
// Keep machine-readable codes stable while giving browser users a next step.
const guidance: Record<string, string> = {
  INVALID_CREDENTIALS:
    "Check your email and password, or choose Forgot password to use a recovery code.",
  INVALID_INVITATION:
    "This invitation has expired or is no longer available. Ask the project owner for a new link.",
  INVALID_PROOF:
    "Check your setup credentials and try again. If your private link expired, refresh setup and Cloudflare Studio.",
  SIGN_IN_REQUIRED: "Your session ended. Sign in again to continue.",
  FORBIDDEN:
    "You don’t have access to this action. Check your project and role with the owner.",
  ORIGIN_DENIED:
    "Use the original site address or check the allowed origins in form settings.",
  SPAM_CHECK_FAILED:
    "The spam check failed. Review your entries and try again.",
  FORM_UNAVAILABLE:
    "This form is unavailable. Ask the owner for the current link.",
  FORM_VERSION_CHANGED:
    "The form changed. Copy your answers before reloading the latest version.",
  INVALID_IDEMPOTENCY_KEY:
    "Use one matching submission key of 16 to 128 letters, numbers, dots, underscores, tildes or hyphens.",
  IDEMPOTENCY_CONFLICT:
    "This submission key was already used for different answers. Check the previous response before sending another.",
  SUBMISSION_REMOVED:
    "This response was removed. Contact the form owner before resubmitting.",
  MALFORMED_REQUEST:
    "The request could not be read. Check the form encoding or JSON syntax.",
  BODY_TOO_LARGE:
    "This request exceeds 64 KiB. Shorten your answers and try again.",
  FILES_DISABLED:
    "File uploads are unavailable. Share a link in a text field instead.",
  UNSUPPORTED_MEDIA_TYPE:
    "Send JSON, URL-encoded fields or multipart form data.",
  METHOD_NOT_ALLOWED:
    "Submit the form with POST. To fill it out, use the hosted form link.",
  NOT_FOUND:
    "This item is unavailable. Check the link or refresh your workspace.",
  VALIDATION_FAILED: "Check the required fields and try again.",
  REVISION_REQUIRED:
    "Refresh the item to load its latest revision before editing.",
  RATE_LIMITED: "Too many requests. Wait one minute before trying again.",
  ALREADY_CLAIMED: "An owner account already exists. Sign in to continue.",
  CLAIM_IN_PROGRESS: "Setup is already in progress. Wait a moment and reload.",
  EXPIRED_EXPORT: "The export expired. Start a new export from Safety Net.",
  ESTIMATE_UNAVAILABLE:
    "Could not estimate backup size. Check Safety Net before trying again.",
  MAINTENANCE: "Maintenance is in progress. Please try again shortly.",
  INSTALLATION_UNAVAILABLE:
    "Workspace unavailable. Check for maintenance and verify the Worker configuration.",
  INSTALLATION_MISMATCH:
    "Open the original workspace URL. The owner should check the database and original Worker secrets.",
  SETUP_REQUIRED:
    "The owner needs to finish Worker setup. Check the deployment logs.",
  RESET_UNAVAILABLE:
    "Password recovery could not finish. Contact your installation owner before retrying.",
  TEMPORARILY_UNAVAILABLE:
    "Service temporarily unavailable. Please try again shortly.",
  VAULT_GAP: "The backup history is incomplete. Start a new baseline sync.",
  UNAUTHORIZED: "Check your credentials or request a new access token.",
  SCOPE_DENIED: "Check which organization this device is authorized to sync.",
};
export class Problem extends Error {
  constructor(
    public status: number,
    public code: string,
    message = guidance[code] ?? code.replaceAll("_", " ").toLowerCase(),
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}
export async function read(req: Request, limit = 65536) {
  if (Number(req.headers.get("content-length")) > limit)
    throw new Problem(413, "BODY_TOO_LARGE");
  const stream = req.body?.getReader();
  const bytes = new Uint8Array(limit);
  let n = 0;
  if (stream)
    while (true) {
      const { done, value } = await stream.read();
      if (done) break;
      if (n + value.length > limit) {
        await stream.cancel();
        throw new Problem(413, "BODY_TOO_LARGE");
      }
      bytes.set(value, n);
      n += value.length;
    }
  return bytes.slice(0, n);
}
export function parse(b: Uint8Array) {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b));
  } catch {
    throw new Problem(400, "MALFORMED_REQUEST");
  }
}
export async function body(c: C, limit = 65536) {
  if (c.req.header("content-type")?.split(";")[0] !== "application/json")
    throw new Problem(415, "UNSUPPORTED_MEDIA_TYPE");
  const v = parse(await read(c.req.raw, limit));
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new Problem(422, "VALIDATION_FAILED");
  return v;
}
export function revision(c: C) {
  const r = c.req.header("If-Match");
  if (!r || !/^"\d+"$/.test(r)) throw new Problem(428, "REVISION_REQUIRED");
  return Number(r.slice(1, -1));
}
export function changed(r: D1Result) {
  if (!r.meta.changes)
    throw new Problem(
      409,
      "CONFLICT",
      "Record changed or no longer available. Refresh before retrying.",
    );
}
export function fresh(c: C) {
  if (!c.get("fresh"))
    throw new Problem(
      403,
      "SIGN_IN_AGAIN",
      "Sign out and sign back in to confirm this action.",
    );
}
export const ready = "(SELECT maintenance FROM installation WHERE id=1)=0";
export const allowed = (project: string, roles = "\'owner\',\'manager\'") =>
  `EXISTS(SELECT 1 FROM members m WHERE m.project=${project} AND m.user=? AND m.role IN (${roles})) AND ${ready}`;
export const staff = "'owner','manager','operator'";
export const all = staff + ",'viewer'";
