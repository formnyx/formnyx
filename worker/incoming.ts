import PostalMime from "postal-mime";
import { z } from "zod";
export type RouteSettings = { INBOUND_ROUTES?: string };
const alias = z.record(z.email(), z.string().regex(/^[\w-]{22}$/));
export async function receive(
  message: ForwardableEmailMessage,
  raw: string | undefined,
  submit: (
    form: string,
    key: string,
    data: Record<string, string>,
  ) => Promise<Response>,
) {
  const reject = () =>
    message.setReject(
      "This address accepts only plain text form inquiries without attachments.",
    );
  if (
    !raw ||
    message.rawSize > 65536 ||
    !message.from ||
    message.from.toLowerCase() === message.to.toLowerCase()
  )
    return reject();
  const routes = alias.parse(JSON.parse(raw));
  const to = message.to.toLowerCase();
  if (
    !Object.hasOwn(routes, to) ||
    Object.hasOwn(routes, message.from.toLowerCase())
  )
    return reject();
  const auto = message.headers.get("auto-submitted");
  if (
    (auto && auto.toLowerCase() !== "no") ||
    message.headers.has("list-id") ||
    message.headers.has("x-autoreply") ||
    message.headers.has("precedence")
  )
    return reject();
  const bytes = await new Response(message.raw).arrayBuffer();
  if (bytes.byteLength > 65536) return reject();
  const mail = await PostalMime.parse(bytes);
  if (mail.attachments.length || !mail.text?.trim() || !mail.messageId)
    return reject();
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify([to, message.from, mail.messageId]),
    ),
  );
  const key = Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  const result = await submit(routes[to], key, {
    email: message.from,
    subject: mail.subject ?? "(no subject)",
    message: mail.text.trim(),
  });
  if (!result.ok) {
    if (result.status >= 500 || result.status === 429)
      throw Error("Inbound form unavailable");
    return reject();
  }
}
