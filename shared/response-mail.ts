import { z } from "zod";
const short = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\x00-\x1f\x7f-\x9f\u2028\u2029]+$/);
export const mailTemplate = z
  .object({
    subject: short,
    intro: z.string().trim().max(600),
    button: short.max(48),
    showProject: z.boolean(),
    showTime: z.boolean(),
    keys: z.array(z.string().trim().min(1).max(128)).min(1).max(50).nullable(),
  })
  .strict();
export type MailTemplate = z.infer<typeof mailTemplate>;
export const defaultTemplate: MailTemplate = {
  subject: "New response · {form} · #{id}",
  intro: "",
  button: "Open response",
  showProject: true,
  showTime: true,
  keys: null,
};

export type ResponseMail = {
  origin: string | null;
  project: string;
  projectName: string;
  submission: string;
  created: number;
  config: string;
  payload: string;
};

const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const line = (s: string) =>
  s
    .replace(
      /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
      " ",
    )
    .trim();

export function responseMail(
  row: ResponseMail,
  include: boolean,
  template: MailTemplate = defaultTemplate,
) {
  const config = JSON.parse(row.config);
  const name = line(config.name || "Form").slice(0, 100);
  const ref = line(row.submission).slice(0, 8).toUpperCase();

  const time = new Date(row.created).toUTCString().replace("GMT", "UTC");
  const project = line(row.projectName);
  const expand = (s: string) =>
    s.replace(/\{(form|project|id)\}/g, (_, key: string) =>
      key === "form" ? name : key === "project" ? project : ref,
    );
  const subject =
    Array.from(line(expand(template.subject)))
      .slice(0, 200)
      .join("") || "New response";
  const intro = expand(template.intro).slice(0, 2400);
  const meta = [
    template.showProject ? project : "",
    template.showTime ? time : "",
  ].filter(Boolean);
  const url =
    row.origin && /^https?:\/\//.test(row.origin)
      ? new URL("/app/inbox", row.origin)
      : null;
  url?.searchParams.set("project", row.project);
  url?.searchParams.set("response", row.submission);
  const text = ["Formnyx", subject, name, ...meta, intro].filter(Boolean);
  let rows = "",
    clipped = false;
  if (include) {
    const labels = new Map<string, string>(
      (config.fields || []).map((f: { key: string; label: string }) => [
        f.key,
        f.label,
      ]),
    );
    for (const [key, value] of Object.entries(JSON.parse(row.payload))) {
      if (key.startsWith("_form_") || key === "cf-turnstile-response") continue;
      if (template.keys && !template.keys.includes(key)) continue;
      const label = line(labels.get(key) || key);
      const raw =
        typeof value === "string"
          ? value
          : typeof value === "boolean"
            ? value
              ? "Yes"
              : "No"
            : Array.isArray(value) && value.every((v) => typeof v === "string")
              ? value.join(", ")
              : JSON.stringify(value, null, 2);
      const answer =
        raw.length > 4000 ? raw.slice(0, 4000) + "…" : raw.trim() ? raw : "—";
      if (raw.length > 4000) clipped = true;
      const block =
        '<tr><td style="padding:16px 0;border-bottom:1px solid #e4eaf3;overflow-wrap:anywhere;word-break:break-word"><div style="font-size:13px;font-weight:600;color:#53647a;margin-bottom:5px">' +
        esc(label) +
        '</div><div dir="auto" style="white-space:pre-wrap;font-size:16px;line-height:24px">' +
        esc(answer) +
        "</div></td></tr>";
      if (rows.length + block.length > 18000) {
        clipped = true;
        break;
      }
      rows += block;
      text.push(label + "\n" + answer);
    }
  }
  const note = clipped
    ? "Some answers were shortened. Open the response for full details."
    : rows
      ? ""
      : include
        ? template.keys
          ? "No selected fields were submitted."
          : "No answers were submitted."
        : "Open the response to view submitted answers.";
  if (note) text.push(note);
  if (url) text.push(template.button + ": " + url.href);
  text.push("Manage email alerts in Formnyx · Alerts.");
  const html =
    mailLayout(`<div style="color:#035ec9;font-size:12px;letter-spacing:1px;font-weight:bold">NEW RESPONSE · #${esc(ref)}</div>
<h1 style="margin:6px 0;font-size:24px;line-height:30px">${esc(name)}</h1>
<div style="color:#52657e;font-size:14px">${meta.map(esc).join("<br>")}</div>
${intro ? '<p style="white-space:pre-wrap">' + esc(intro) + "</p>" : ""}
${rows ? '<table role="presentation" width="100%" cellspacing="0" style="margin-top:18px;border-top:1px solid #e4eaf3;table-layout:fixed">' + rows + "</table>" : ""}
${note ? "<p>" + note + "</p>" : ""}
${url ? '<a style="display:inline-block;background:#075ac4;color:white;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold;margin-top:22px" href="' + esc(url.href) + '">' + esc(template.button) + " →</a>" : ""}
<p style="font-size:12px;color:#52657e;margin:20px 0 0">Manage email alerts in Formnyx · Alerts.</p>`);
  return { subject, text: text.join("\n\n"), html };
}

function mailLayout(content: string) {
  return `<!doctype html><html><body style="margin:0;background:#f2f5fa;color:#112849;font:15px/1.5 Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:white;border:1px solid #dce4ef;border-radius:14px;overflow:hidden;table-layout:fixed;text-align:left">
<tr><td style="background:#112849;padding:20px 26px;color:white;font-size:19px;font-weight:bold"><span style="color:#ff8734">◢</span> Formnyx</td></tr>
<tr><td style="padding:26px;overflow-wrap:anywhere">
${content}</td></tr></table></td></tr></table></body></html>`;
}

export function verificationMail(code: string) {
  return mailLayout(`<div style="color:#035ec9;font-size:12px;letter-spacing:1px;font-weight:bold">EMAIL SETUP</div>
<h1 style="margin:6px 0;font-size:24px;line-height:30px">Verify your email alerts</h1>
<p>Open Alerts in Formnyx, enter this code and select <strong>Verify and enable</strong>.</p>
<div style="background:#eef5ff;border-radius:8px;text-align:center;padding:16px;font:bold 26px monospace;letter-spacing:3px">${esc(code)}</div>
<p>Expires in 15 minutes. After verification, new live submissions will use your response template.</p>
<p style="color:#52657e;font-size:13px">If you didn’t request this code, ignore this email.</p>`);
}
