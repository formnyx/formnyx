import { useEffect, useState } from "react";
import { api, date, message } from "./client";
type Channel = "slack" | "email";
type Status = {
  available: Record<Channel, boolean>;
  targets: { id: string; channel: Channel; state: string }[];
  history: {
    id: string;
    channel: Channel;
    state: string;
    attempts: number;
    updated: number;
    active: number;
  }[];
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
  const [info, say] = useState("");
  const [busy, wait] = useState(false);
  const load = () =>
    api<Status>(path)
      .then(show)
      .catch((e) => say(message(e)));
  useEffect(() => {
    void load();
  }, [path]);
  async function act(route: string, check: string, input: unknown = {}) {
    if (!confirm(check)) return;
    wait(true);
    say("");
    try {
      const result = await api<{ outcome?: string }>(
        path + route,
        "POST",
        input,
      );
      if (result.outcome) say("Test result · " + result.outcome);
      await load();
    } catch (e) {
      say(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="stack">
      <section className="panel stack">
        <h3>Project alerts</h3>
        <p>
          Every response appears in Inbox. Optional alerts tell your team to
          check it. The message contains no answers, notes or links.
        </p>
        {data &&
          (["email", "slack"] as const).map((channel) => {
            const t = data.targets.find((x) => x.channel === channel);
            return (
              <div className="stack" key={channel}>
                <div className="row">
                  <b>{channel === "email" ? "Cloudflare Email" : "Slack"}</b>
                  <span className="badge">
                    {t?.state ||
                      (!data.available[channel] ? "Unconfigured" : "Off")}
                  </span>
                </div>
                {owner &&
                  (t ? (
                    <div className="row">
                      {t.state === "draft" && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            act(
                              "/" + t.id + "/test",
                              "Send a test to this destination now?",
                            )
                          }
                        >
                          Send test
                        </button>
                      )}
                      {t.state === "tested" && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            act(
                              "/" + t.id + "/enable",
                              "Notify this destination of every new live response in this project?",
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
                            "/" + t.id + "/disable",
                            "Remove this destination and cancel pending alerts? In-flight messages may still arrive.",
                          )
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ) : !data.available[channel] ? (
                    <small>
                      {channel === "email"
                        ? "Configure the EMAIL binding, sender and verified recipient before adding email."
                        : "An installation operator can enable Slack in Worker settings."}
                    </small>
                  ) : (
                    <form
                      className="row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = e.currentTarget;
                        void act(
                          "",
                          "Save this destination for a separate test?",
                          {
                            channel,
                            ...Object.fromEntries(new FormData(form)),
                          },
                        );
                        form.reset();
                      }}
                    >
                      {channel === "slack" && (
                        <label>
                          Slack incoming webhook
                          <input
                            type="password"
                            required
                            autoComplete="off"
                            name="url"
                          />
                        </label>
                      )}
                      <button disabled={busy}>Add destination</button>
                    </form>
                  ))}
              </div>
            );
          })}
        <p role="status">{info}</p>
      </section>
      <section className="panel stack">
        <div className="row">
          <h3 className="grow">Recent deliveries</h3>
          <button disabled={busy} onClick={load}>
            Refresh
          </button>
        </div>
        <p>
          Alerts are processed on a five-minute schedule. Accepted means the
          provider accepted the request. Verify unknown outcomes with the
          provider.
        </p>
        {data?.history.length === 0 && <small>No alerts yet.</small>}
        {data?.history.map((d) => (
          <div className="row" key={d.id}>
            <b>{d.channel}</b>
            <span className="badge">{d.state}</span>
            <small className="grow">
              {date(d.updated)} · Attempts {d.attempts}
            </small>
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
