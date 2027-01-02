import { emailGuides } from "../shared/email-guides";
import { Button } from "@astryxdesign/core/Button";
import { Cloud } from "lucide-react";
import { useEffect, useState } from "react";
import {
  BellRing,
  CheckCircle2,
  Mail,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { api, ApiError, date, message } from "./client";
import { providers, suggestedSender, type Provider } from "../shared/email";
import "./notifications.css";
import { MailEditor } from "./mail-editor";
import type { MailTemplate } from "../shared/response-mail";
type Choice = { id: string; name: string; status: string };
type Target = {
  nickname?: string;
  forms: string[] | null;
  revision: number;
  id: string;
  channel: "email" | "slack";
  state: string;
  provider?: Provider;
  recipient?: string;
  answers?: boolean;
  template?: MailTemplate;
  unavailable?: boolean;
  tested?: number;
  attempts?: number | null;
  expires?: number | null;
};
type Status = {
  unresolved: number;
  nextCursor: string | null;
  available: { configured: boolean; native: boolean; slack: boolean };
  targets: Target[];
  history: {
    nickname?: string;
    id: string;
    channel: string;
    state: string;
    submission?: string;
    diagnostic?: string;
    mail_status?: string;
    mail_at?: number;
    due?: number;
    attempts: number;
    updated: number;
    active: number;
  }[];
};
const advice: Record<string, string> = {
  pending: "Queued. Formnyx will pick up this alert automatically.",
  sending: "Sending now. Wait for an outcome before retrying.",
  accepted: "Cloudflare accepted the request. Inbox delivery is unconfirmed.",
  unknown:
    "The alert may have arrived. Check the provider activity log before retrying.",
  failed: "Check the sender and verified recipient before retrying.",
  cancelled: "Delivery stopped. Check the response and destination.",
  delivered:
    "The recipient’s mail server accepted the message. Check spam if it is missing.",
  deferred: "The receiving server delayed delivery. Wait for another event.",
  bounced:
    "The recipient’s server returned the message. Check the address in Alerts.",
  rejected:
    "The provider rejected this message. Check the sending domain and recipient.",
};
const labels = {
  draft: "Awaiting test",
  tested: "Awaiting confirmation",
  testing: "Testing",
  active: "Active",
};
const outcomes = {
  accepted: "The test was accepted. Check your inbox and spam folder.",
  unknown:
    "The provider did not confirm the request. Check its activity log before retrying.",
  failed:
    "The provider rejected the test. Check the sender domain and destination verification. Remove and reconnect to change credentials.",
  limited: "Your provider is limiting requests. Try again later.",
};
export function Notifications({
  root,
  owner,
}: {
  root: string;
  owner: boolean;
}) {
  const path = root + "/notifications";
  const [data, show] = useState<Status>();
  const sender = suggestedSender(location.hostname);
  const [busy, wait] = useState(false);
  const [info, say] = useState("");
  const [error, fail] = useState("");
  const emails = data?.targets.filter((x) => x.channel === "email") ?? [];
  const email = emails[0];
  const [adding, add] = useState(false);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [selected, select] = useState<string[] | null>(null);
  useEffect(() => {
    if (owner)
      api<{ items: Choice[] }>(path + "/forms")
        .then((r) => setChoices(r.items))
        .catch((e) => fail(message(e)));
  }, [path, owner]);
  const slack = data?.targets.find((x) => x.channel === "slack");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!data?.targets.some((t) => t.state === "tested" || t.state === "draft"))
      return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [data]);
  const [issues, filter] = useState(false);
  async function load(only = issues, cursor = "") {
    const next = await api<Status>(
      path +
        "?issues=" +
        Number(only) +
        "&cursor=" +
        encodeURIComponent(cursor),
    );
    setNow(Date.now());
    filter(only);
    show(next);
  }
  async function browse(only: boolean, cursor = "") {
    wait(true);
    fail("");
    try {
      await load(only, cursor);
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    load().catch((e) => fail(message(e)));
  }, [path]);
  async function act(
    route: string,
    question?: string,
    input: unknown = {},
    verifyEmail = false,
  ) {
    if (busy || (question && !confirm(question))) return;
    wait(true);
    say("");
    fail("");
    try {
      type Result = {
        id?: string;
        reason?: keyof typeof emailGuides;
        outcome?: keyof typeof outcomes;
      };
      let result = await api<Result>(path + route, "POST", input);
      if (route.endsWith("/routing")) say("Recipient routing saved.");
      if (verifyEmail && result.id) {
        add(false);
        select(null);
        try {
          result = await api<Result>(
            path + "/" + result.id + "/test",
            "POST",
            {},
          );
        } catch (e) {
          await load();
          throw e;
        }
      }
      if (route.endsWith("/answers")) say("Email content saved.");
      if (result.outcome)
        say(
          result.reason ? emailGuides[result.reason] : outcomes[result.outcome],
        );
      await load();
    } catch (e) {
      if (e instanceof ApiError && e.code === "CONFIRMATION_REQUIRED")
        await load().catch(() => undefined);
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  function controls(t: Target) {
    const route = "/" + t.id;
    const isMail = t.channel === "email";
    const expires = t.expires || 0,
      retryAt = (t.tested || 0) + 30000;
    const locked = (t.attempts ?? 0) >= 5;
    const needsCode =
      isMail && t.state === "tested" && (locked || expires <= now);
    const cooldown = isMail ? Math.ceil((retryAt - now) / 1000) : 0;
    return (
      <>
        <div className="row">
          <strong className="grow">
            {isMail ? (t.provider ? providers[t.provider] : "Email") : "Slack"}{" "}
            {t.nickname && " · " + t.nickname}
            {t.recipient && " · " + t.recipient}
          </strong>
          <span className={"badge " + (t.unavailable ? "draft" : t.state)}>
            {t.unavailable
              ? "Reconnect required"
              : isMail && t.state === "active" && t.forms?.length === 0
                ? "Verified · paused"
                : labels[t.state as keyof typeof labels] || t.state}
          </span>
        </div>
        {owner && isMail && !t.unavailable && (
          <Routing
            key={t.id + t.revision}
            t={t}
            choices={choices}
            busy={busy}
            save={(forms) =>
              act(
                route + "/routing",
                "Update this mailbox? Pending alerts outside the new selection will be cancelled. In-flight messages can still arrive.",
                { forms, revision: t.revision },
              )
            }
          />
        )}
        {isMail &&
          !t.unavailable &&
          t.state === "active" &&
          (owner ? (
            <MailEditor
              key={JSON.stringify([t.id, t.answers, t.template])}
              template={t.template}
              answers={!!t.answers}
              busy={busy}
              save={(answers, template) =>
                void act(
                  route + "/answers",
                  answers &&
                    (!t.answers ||
                      (t.template?.keys &&
                        JSON.stringify(t.template.keys) !==
                          JSON.stringify(template?.keys)))
                    ? "Send the selected answers to this verified mailbox, including queued alerts and retries?"
                    : undefined,
                  { answers, template },
                )
              }
            />
          ) : (
            <small>{t.answers ? "Answers included" : "Answers hidden"}</small>
          ))}
        {t.unavailable && (
          <p role="alert">
            Restore the EMAIL binding and address restrictions, or disconnect
            and reconnect using Cloudflare Email.
          </p>
        )}
        {owner && !t.unavailable && needsCode && (
          <p role="status">
            {locked ? "Too many incorrect attempts." : "This code has expired."}{" "}
            Request a new code to continue.
          </p>
        )}
        {owner &&
          !t.unavailable &&
          t.state === "tested" &&
          isMail &&
          !needsCode && (
            <form
              key={t.tested}
              className="email-confirm"
              onSubmit={(e) => {
                e.preventDefault();
                void act(route + "/enable", undefined, {
                  code: new FormData(e.currentTarget).get("code"),
                });
              }}
            >
              <label>
                Verification code
                <input
                  name="code"
                  autoComplete="one-time-code"
                  required
                  minLength={8}
                  maxLength={8}
                  pattern="[a-fA-F0-9]{8}"
                  placeholder="8 characters"
                />
              </label>
              <small>
                Activates the saved selection above. Only live submissions send
                alerts.
              </small>
              <button disabled={busy} className="primary">
                Verify and enable
              </button>
              <small>
                Use the latest code before {date(expires)}. Attempts remaining:{" "}
                {5 - (t.attempts ?? 0)}. Requesting a new code invalidates the
                previous one.
              </small>
            </form>
          )}
        {owner && (
          <div className="row alert-actions">
            {(t.state === "draft" || (isMail && t.state === "tested")) &&
              !t.unavailable && (
                <button
                  className={t.state === "draft" ? "primary" : ""}
                  disabled={busy || cooldown > 0}
                  onClick={() =>
                    act(
                      route + "/test",
                      isMail ? undefined : "Send a test to this Slack channel?",
                    )
                  }
                >
                  {cooldown > 0
                    ? "Request another code in " + cooldown + "s"
                    : isMail
                      ? t.state === "draft"
                        ? "Send verification email"
                        : "Send another code"
                      : "Send test"}
                </button>
              )}
            {!isMail && t.state === "tested" && (
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  act(
                    route + "/enable",
                    "Enable automatic Slack alerts for this project?",
                  )
                }
              >
                Enable
              </button>
            )}
            <button
              disabled={busy}
              onClick={() =>
                act(
                  route + "/disable",
                  "Remove the saved configuration and cancel pending alerts? In-flight alerts may still arrive.",
                )
              }
            >
              Disconnect {isMail ? "email" : "Slack"}
            </button>
          </div>
        )}
      </>
    );
  }
  return (
    <div className="stack notifications">
      <section className="panel stack">
        <div className="row">
          <span className="tile">
            <Mail />
          </span>
          <div className="grow">
            <h3>Email notifications</h3>
            <p>
              Send each client only the responses they need. Verification grants
              no dashboard access.
            </p>
          </div>
        </div>
        {emails.map((t) => (
          <div className="stack recipient" key={t.id}>
            {controls(t)}
          </div>
        ))}
        {owner && email && !data?.available.configured && (
          <button
            className="add-recipient"
            onClick={() => {
              select([]);
              add(!adding);
            }}
          >
            {adding ? "Cancel new recipient" : "+ Add recipient"}
          </button>
        )}
        {owner && email && data?.available.configured && (
          <small>
            This installation restricts delivery to EMAIL_TO. Ask the operator
            to review the restriction before adding clients.
          </small>
        )}
        {owner && data && emails.length < 2 && (
          <ol className="steps" aria-label="Email setup progress">
            {["Cloudflare Email", "Verify mailbox", "Active alerts"].map(
              (title, i) => {
                const stage = email?.unavailable
                  ? 0
                  : email?.state === "active"
                    ? 2
                    : email?.state === "tested"
                      ? 1
                      : 0;
                return (
                  <li
                    key={title}
                    aria-current={stage === i ? "step" : undefined}
                    className={i < stage ? "complete" : ""}
                  >
                    {i < stage ? <CheckCircle2 /> : <b>{i + 1}</b>}
                    {title}
                  </li>
                );
              },
            )}
          </ol>
        )}
        {data &&
          (!email || adding ? (
            owner ? (
              <>
                <form
                  className="stack email-setup"
                  autoComplete="off"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const formData = new FormData(form);
                    const answers = formData.has("answers");
                    formData.delete("answers");
                    const nickname = String(formData.get("nickname") || "");
                    formData.delete("nickname");
                    const fields = Object.fromEntries(formData);
                    const native = data.available.native;
                    void act(
                      "",
                      undefined,
                      {
                        channel: "email",
                        nickname,
                        forms: selected,
                        answers,
                        config:
                          native && data.available.configured
                            ? undefined
                            : {
                                provider: native ? "native" : "cloudflare",
                                ...fields,
                              },
                      },
                      true,
                    );
                  }}
                >
                  <p>
                    <b>
                      {data.available.native
                        ? "Cloudflare Email binding detected. No API key needed."
                        : "Missing EMAIL binding. Update this Worker or use a Cloudflare Email Sending token and onboarded domain."}
                    </b>
                  </p>
                  <p>
                    On Workers Free, first verify the recipient in{" "}
                    <a
                      href="https://dash.cloudflare.com/"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Cloudflare
                    </a>{" "}
                    under Compute → Email Service → Email Routing → Destination
                    Addresses. Then verify the separate Formnyx code here.
                  </p>
                  {data.available.native && !data.available.configured && (
                    <small>
                      Use alerts@your-account.workers.dev or a sender on your
                      configured Cloudflare domain. Gmail can receive alerts but
                      cannot be the sender.
                    </small>
                  )}
                  {data.available.configured ? (
                    <p>
                      Formnyx detected a configured sender and recipient on this
                      Worker. Saving sends a verification email.
                    </p>
                  ) : (
                    <div className="mail-fields">
                      <label>
                        Sender address
                        <input
                          type="email"
                          required
                          name="from"
                          defaultValue={data.available.native ? sender : ""}
                          placeholder="forms@example.com"
                          maxLength={254}
                        />
                      </label>
                      <label>
                        Recipient address
                        <input
                          type="email"
                          required
                          name="to"
                          placeholder="team@example.com"
                          maxLength={254}
                        />
                      </label>
                      {!data.available.native && (
                        <>
                          <label>
                            Cloudflare account ID
                            <input
                              required
                              name="accountId"
                              minLength={32}
                              maxLength={32}
                              pattern="[a-f0-9]{32}"
                              placeholder="32 lowercase hexadecimal characters"
                            />
                          </label>
                          <label>
                            Cloudflare API token
                            <input
                              required
                              name="token"
                              type="password"
                              minLength={16}
                              maxLength={256}
                              autoComplete="new-password"
                            />
                          </label>
                        </>
                      )}
                    </div>
                  )}
                  <label className="check">
                    <input
                      type="checkbox"
                      name="answers"
                      defaultChecked={!email}
                    />
                    Include submitted answers in emails
                  </label>
                  <small className="privacy">
                    <ShieldCheck />
                    Check your inbox for an eight-character code. Alerts start
                    only after you verify the code.
                  </small>
                  <label>
                    Recipient label
                    <input
                      name="nickname"
                      placeholder="e.g. Acme support"
                      maxLength={60}
                      required={!!email}
                    />
                  </label>
                  <Selection
                    choices={choices}
                    value={selected}
                    change={select}
                  />
                  <div className="row">
                    <Button
                      className="cta"
                      variant="primary"
                      icon={<Cloud />}
                      type="submit"
                      label="Save and send verification email"
                      isLoading={busy}
                    />
                  </div>
                </form>
              </>
            ) : (
              <small>The project owner can set up email alerts.</small>
            )
          ) : null)}
        <small>
          Email copies can include personal information and remain in the
          mailbox after deletion from Formnyx. Private notes and files stay in
          Inbox.
        </small>
      </section>
      {info && (
        <div className="panel" role="status">
          {info}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {data && (slack || data.available.slack) && (
        <section className="panel stack">
          {slack
            ? controls(slack)
            : owner && (
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act("", undefined, {
                      channel: "slack",
                      url: new FormData(e.currentTarget).get("url"),
                    });
                  }}
                >
                  <label>
                    Slack incoming webhook
                    <input
                      type="password"
                      name="url"
                      autoComplete="new-password"
                      required
                    />
                  </label>
                  <button disabled={busy}>Save Slack settings</button>
                </form>
              )}
        </section>
      )}
      <section className="panel stack">
        <div className="row">
          <BellRing />
          <h3 className="grow">Recent deliveries</h3>
          <button disabled={busy} onClick={() => browse(issues)}>
            <RefreshCw />
            Refresh
          </button>
        </div>
        <p>
          Alerts queue when a response arrives. A five-minute check picks up
          missed jobs. Accepted means the provider took the request. Check
          unknown outcomes with the provider.
        </p>
        {data && (
          <div className="row">
            <button
              disabled={busy}
              aria-pressed={issues}
              onClick={() => browse(!issues)}
            >
              {issues
                ? "Show all deliveries"
                : "Needs review (" + data.unresolved + ")"}
            </button>
            {data.nextCursor && (
              <button
                disabled={busy}
                onClick={() => browse(issues, data.nextCursor!)}
              >
                Older deliveries
              </button>
            )}
          </div>
        )}
        {data?.history.length === 0 && <small>No alerts yet.</small>}
        {data?.history.map((d) => (
          <div className="row alert-actions" key={d.id}>
            <b>{d.nickname || d.channel}</b>
            <span className="badge">{d.mail_status || d.state}</span>
            <small className="grow">
              {date(d.updated)} · Attempts {d.attempts}
              <br />
              {d.channel === "email"
                ? advice[d.mail_status || d.state]
                : "Check the connected service for confirmation."}
              {d.diagnostic && Object.hasOwn(emailGuides, d.diagnostic) && (
                <>
                  <br />
                  {emailGuides[d.diagnostic as keyof typeof emailGuides]}
                </>
              )}
              {d.state === "pending" && d.due && d.due > Date.now() ? (
                <>
                  <br />
                  Next attempt after {date(d.due)}
                </>
              ) : null}
              <br />
              Response {d.submission?.slice(0, 8)} · Alert {d.id.slice(0, 10)}
            </small>
            {owner && d.state === "unknown" && !!d.active && (
              <button
                disabled={busy}
                onClick={() =>
                  act(
                    "/" + d.id + "/retry-unknown",
                    "Check your provider first. The original alert may have arrived. Send again and accept the risk of a duplicate?",
                    { updated: d.updated, acceptDuplicate: true },
                  )
                }
              >
                Review and retry
              </button>
            )}
            {d.state === "failed" && !!d.active && (
              <button
                disabled={busy}
                onClick={() =>
                  act("/" + d.id + "/replay", "Retry this failed notification?")
                }
              >
                Retry
              </button>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}

function Selection({
  choices,
  value,
  change,
}: {
  choices: Choice[];
  value: string[] | null;
  change: (v: string[] | null) => void;
}) {
  const [mode, setMode] = useState(
    value === null ? "all" : value.length ? "selected" : "paused",
  );
  return (
    <div className="stack">
      <label>
        Send alerts for
        <select
          value={mode}
          onChange={(e) => {
            setMode(e.target.value);
            change(e.target.value === "all" ? null : []);
          }}
        >
          <option value="all">All project forms, including future forms</option>
          <option value="selected">Selected forms only</option>
          <option value="paused">Paused · no responses</option>
        </select>
      </label>
      {mode === "selected" && (
        <div className="scope-list">
          {choices.map((c) => (
            <label key={c.id}>
              <input
                type="checkbox"
                checked={value?.includes(c.id) ?? false}
                onChange={(e) =>
                  change(
                    e.target.checked
                      ? [...(value ?? []), c.id]
                      : (value ?? []).filter((id) => id !== c.id),
                  )
                }
              />
              {c.name} · {c.status}
            </label>
          ))}
          {!value?.length && (
            <small>Without selected forms this recipient stays paused.</small>
          )}
        </div>
      )}
    </div>
  );
}
function Routing({
  t,
  choices,
  busy,
  save,
}: {
  t: Target;
  choices: Choice[];
  busy: boolean;
  save: (v: string[] | null) => void;
}) {
  const [value, change] = useState(t.forms);
  return (
    <details>
      <summary>
        {t.forms === null
          ? "All project forms"
          : t.forms.length
            ? t.forms.length + " selected forms"
            : "Paused"}{" "}
        · Edit routing
      </summary>
      <div className="stack">
        <Selection choices={choices} value={value} change={change} />
        <button
          disabled={busy || JSON.stringify(t.forms) === JSON.stringify(value)}
          onClick={() => save(value)}
        >
          Save routing
        </button>
      </div>
    </details>
  );
}
export function FormRecipients({ root, id }: { root: string; id: string }) {
  const path = root + "/notifications";
  const [targets, set] = useState<Target[]>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  async function load() {
    set(
      (await api<Status>(path)).targets.filter(
        (t) => t.channel === "email" && t.state === "active" && !t.unavailable,
      ),
    );
  }
  useEffect(() => {
    load().catch((e) => fail(message(e)));
  }, [path]);
  async function toggle(t: Target) {
    wait(true);
    fail("");
    try {
      let forms = t.forms;
      if (forms === null) {
        if (
          !confirm(
            "Switch this mailbox from all project forms to a fixed list of other current forms? Future forms will need to be selected manually.",
          )
        )
          return;
        forms = (await api<{ items: Choice[] }>(path + "/forms")).items.map(
          (f) => f.id,
        );
      }
      forms = forms.includes(id)
        ? forms.filter((f) => f !== id)
        : [...forms, id];
      await api(path + "/" + t.id + "/routing", "POST", {
        forms,
        revision: t.revision,
      });
      await load();
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="stack">
      <h4>Email recipients</h4>
      <small>
        Changes apply immediately. Unchecking cancels pending alerts for this
        form. Manage verification and templates in Alerts.
      </small>
      {targets === undefined && !error && <small>Loading recipients…</small>}
      {targets?.length === 0 && (
        <small>Add and verify a mailbox in Alerts to get started.</small>
      )}
      <div className="scope-list">
        {targets?.map((t) => (
          <label key={t.id}>
            <input
              type="checkbox"
              disabled={busy}
              checked={t.forms === null || t.forms.includes(id)}
              onChange={() => toggle(t)}
            />
            {t.nickname} {t.recipient} {t.forms === null ? "· All forms" : ""}
          </label>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
