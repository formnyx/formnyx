import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { notify, seal } from "../worker/provider.ts";
import { suggestedSender } from "../shared/email.ts";
import { emailConfig } from "../worker/email.ts";

const env = { APP_MASTER_KEY: randomBytes(32).toString("base64url") };
const address = { from: "forms@example.org", to: "alerts@example.org" };
const token = "re_" + randomBytes(24).toString("hex");
const resend = { ...address, provider: "resend", token };
const cloudflare = {
  ...address,
  provider: "cloudflare",
  accountId: "a".repeat(32),
  token: randomBytes(20).toString("hex"),
};
const ses = {
  ...address,
  provider: "ses",
  region: "eu-west-1",
  accessKeyId: "AKIA" + "X".repeat(16),
  secretAccessKey: randomBytes(30).toString("base64"),
};
const d = { id: "mailbox", project: "p", channel: "email" };
async function send(config, test = false) {
  const secret = await seal(env.APP_MASTER_KEY, "i", d, JSON.stringify(config));
  return notify(
    env,
    "i",
    { ...d, secret },
    test,
    "delivery-001",
    test ? "1234ABCD" : undefined,
  );
}
function captures(t) {
  const calls = [];
  let response;
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const req = new Request(input, init);
    calls.push({
      url: req.url,
      method: req.method,
      headers: req.headers,
      redirect: req.redirect,
      body: await req.json(),
    });
    if (response instanceof Error) throw response;
    return response.clone();
  });
  return {
    calls,
    reply(value) {
      response = value;
    },
  };
}
test("reject retired providers, injected headers and API overrides", () => {
  for (const c of [
    ses,
    resend,
    { ...cloudflare, accountId: "../other" },
    { ...cloudflare, to: "abc@example.com\r\nBcc:x@example.org" },
    { ...cloudflare, apiUrl: "https://example.org" },
  ])
    assert.equal(emailConfig.safeParse(c).success, false);
});
test("uses the account subdomain for a Worker sender", () => {
  assert.equal(
    suggestedSender("formnyx7.formnyx.workers.dev"),
    "alerts@formnyx.workers.dev",
  );
  for (const host of ["example.org", "my.workers.dev.invalid", "localhost"])
    assert.equal(suggestedSender(host), "");
});
test("Cloudflare handles queued, delivered, bounced, suppressed and unrelated recipients", async (t) => {
  const { calls, reply } = captures(t);
  for (const [key, expect] of [
    ["queued", "accepted"],
    ["delivered", "accepted"],
    ["permanent_bounces", "failed"],
    ["suppressed_recipients", "failed"],
  ]) {
    reply(
      Response.json({
        success: true,
        result: { message_id: "ok", [key]: [address.to] },
      }),
    );
    assert.equal(await send(cloudflare), expect);
  }
  reply(
    Response.json({
      success: true,
      result: { message_id: "ok", delivered: ["other@example.org"] },
    }),
  );
  assert.equal(await send(cloudflare), "unknown");
  assert.equal(
    calls[0].url,
    "https://api.cloudflare.com/client/v4/accounts/" +
      cloudflare.accountId +
      "/email/sending/send",
  );
  assert.equal(
    calls[0].headers.get("authorization"),
    "Bearer " + cloudflare.token,
  );
  assert.equal(calls[0].body.to, address.to);
});
test("provider rejection, lost response, throttling and redirects have bounded outcomes", async (t) => {
  const { calls, reply } = captures(t);
  for (const provider of [cloudflare]) {
    for (const [res, expected] of [
      [Response.redirect("https://example.org"), "failed"],
      [new Response("", { status: 403 }), "failed"],
      [
        new Response("", { status: 429, headers: { "retry-after": "32" } }),
        "limited",
      ],
      [new Error("unconfirmed"), "unknown"],
      [new Response("invalid"), "unknown"],
    ]) {
      reply(res);
      assert.equal(await send(provider), expected);
    }
  }
  assert.equal(calls.length, 5);
  assert.ok(calls.every((c) => c.redirect === "manual"));
});

import {
  defaultTemplate,
  mailTemplate,
  responseMail,
} from "../shared/response-mail.ts";
const row = {
  origin: "https://forms.example.org",
  project: "p",
  projectName: "Studio & Co",
  submission: "db102837-0001",
  created: 0,
  config: JSON.stringify({
    name: "Contact\r\nForm",
    fields: [{ key: "note", label: "Message <detail>" }],
  }),
  payload: JSON.stringify({
    note: "Hello <img src=x> & friends",
    email: "visitor@example.org",
    agreed: true,
    count: 0,
    _form_nonce: "hidden",
  }),
};
test("response emails use the published labels, plain text and a single trusted link", () => {
  const mail = responseMail(row, true);
  assert.doesNotMatch(mail.subject, /[\r\n]/);
  assert.match(mail.subject, /DB102837/);
  assert.match(mail.html, /Message &lt;detail&gt;/);
  assert.match(mail.html, /Hello &lt;img src=x&gt; &amp; friends/);
  assert.doesNotMatch(mail.html, /<img|_form_nonce/);
  assert.match(mail.text, /agreed\nYes/);
  assert.match(mail.text, /count\n0/);
  assert.match(mail.text, /visitor@example.org/);
  assert.ok(
    mail.html.includes(
      'href="https://forms.example.org/app/inbox?project=p&amp;response=db102837-0001"',
    ),
  );
  assert.doesNotMatch(
    JSON.stringify(responseMail(row, false)),
    /visitor@example|Hello|detail/,
  );
  assert.match(
    responseMail(
      { ...row, payload: JSON.stringify({ body: "x".repeat(50000) }) },
      true,
    ).text,
    /shortened/,
  );
});

test("existing connections stay summary-only until enabled and verification never includes answers", async (t) => {
  const { calls, reply } = captures(t);
  reply(
    Response.json({
      success: true,
      result: { message_id: "ok", queued: [address.to] },
    }),
  );
  for (const [answers, verify] of [
    [undefined, false],
    [true, false],
    [true, true],
    [false, false],
  ]) {
    const secret = await seal(
      env.APP_MASTER_KEY,
      "i",
      d,
      JSON.stringify({ ...cloudflare, answers }),
    );
    assert.equal(
      await notify(
        env,
        "i",
        { ...d, secret },
        verify,
        "delivery",
        verify ? "ABCD1234" : undefined,
        undefined,
        undefined,
        row,
      ),
      "accepted",
    );
    const { to, html, text, subject } = calls.at(-1).body;
    assert.equal(to, address.to);
    assert.equal(html.includes("visitor@example.org"), !!answers && !verify);
    assert.equal(text.includes("visitor@example.org"), !!answers && !verify);
    assert.equal(text.includes("ABCD1234"), verify);
    assert.ok(!subject.includes("visitor@example.org"));
  }
});

test("custom alerts filter answers, escape copy and restore the default", () => {
  const template = mailTemplate.parse({
    ...defaultTemplate,
    subject: "{form} | {id}",
    intro: "Review <b>{form}</b>",
    button: "Review & assign",
    keys: ["email"],
    showProject: false,
    showTime: false,
  });
  const mail = responseMail(row, true, template);
  assert.equal(mail.subject, "Contact  Form | DB102837");
  assert.match(mail.html, /Review &lt;b&gt;Contact  Form&lt;\/b&gt;/);
  assert.match(mail.html, /Review &amp; assign/);
  assert.match(mail.text, /visitor@example.org/);
  assert.doesNotMatch(mail.html + mail.text, /Studio|1970|Hello|agreed/);
  assert.deepEqual(
    responseMail(row, true),
    responseMail(row, true, defaultTemplate),
  );
  assert.equal(
    mailTemplate.safeParse({ ...template, subject: "Hello\r\nBcc: someone" })
      .success,
    false,
  );
  assert.equal(
    mailTemplate.safeParse({ ...template, keys: [] }).success,
    false,
  );
  assert.equal(
    mailTemplate.safeParse({ ...template, to: "other@example.org" }).success,
    false,
  );
});
