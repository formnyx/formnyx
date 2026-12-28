import { useEffect, useState } from "react";
import { api, date, message } from "./client";
import { CopyRow } from "./components";
export function Account() {
  const [created, set] = useState<number | null>();
  const [code, show] = useState("");
  const [result, say] = useState("");
  const [passwordError, fail] = useState("");
  const [changed, done] = useState(false);
  const [busy, wait] = useState(false);
  useEffect(() => {
    api<{ created: number | null }>("/account")
      .then((r) => set(r.created))
      .catch((e) => say(message(e)));
  }, []);
  async function run(action: string) {
    if (
      !confirm(
        action === "recovery"
          ? "Replace any previous recovery code? Save the new code offline."
          : "Sign out on all other devices?",
      )
    )
      return;
    say("");
    wait(true);
    try {
      const r = await api<{ proof: string; revoked: number }>(
        "/account/" + action,
        "POST",
        {},
      );
      if (action === "recovery") {
        done(false);
        show(r.proof);
        set(Date.now());
      } else say("Sessions revoked · " + r.revoked);
    } catch (e) {
      say(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="panel stack">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const { currentPassword, newPassword, confirmPassword } =
            Object.fromEntries(new FormData(form));
          done(false);
          fail("");
          if (newPassword !== confirmPassword)
            return fail("New passwords don’t match.");
          wait(true);
          try {
            await api("/account/password", "POST", {
              currentPassword,
              newPassword,
            });
            form.reset();
            set(null);
            show("");
            say("");
            done(true);
          } catch (e) {
            fail(message(e));
          } finally {
            wait(false);
          }
        }}
      >
        <h3>Change password</h3>
        <p>
          Changing your password signs out other devices, invalidates your
          recovery code and disconnects backup devices.
        </p>
        <label>
          Current password
          <input
            type="password"
            autoComplete="current-password"
            name="currentPassword"
            required
            maxLength={128}
          />
        </label>
        <label>
          New password
          <input
            type="password"
            autoComplete="new-password"
            name="newPassword"
            placeholder="At least 12 characters"
            required
            minLength={12}
            maxLength={128}
          />
        </label>
        <label>
          Confirm new password
          <input
            type="password"
            autoComplete="new-password"
            name="confirmPassword"
            required
            minLength={12}
            maxLength={128}
          />
        </label>
        {passwordError && (
          <div role="alert" className="error">
            {passwordError}
          </div>
        )}
        <button className="primary" disabled={busy}>
          Change password
        </button>
        {changed && (
          <p role="status">
            Password changed. Create a new recovery code below and reconnect any
            backup devices.
          </p>
        )}
      </form>
      <hr />
      <h3>Account recovery</h3>
      <p>
        Use a single-use code to reset your password without email. Keep it
        offline. A reset signs you out everywhere and revokes your backup
        devices.
      </p>
      <small>
        {created === undefined
          ? "Checking…"
          : created
            ? "Code issued " + date(created)
            : "No recovery code"}
      </small>
      <button disabled={busy} onClick={() => run("recovery")}>
        {created ? "Replace" : "Create"} recovery code
      </button>
      {code && (
        <>
          <CopyRow
            label="Save this code now. It will only be shown once."
            value={code}
          />
          <button onClick={() => show("")}>I saved my code</button>
        </>
      )}
      <hr />
      <h3>Sessions</h3>
      <button disabled={busy} onClick={() => run("revoke-others")}>
        Sign out other devices
      </button>
      <p role="status">{result}</p>
    </section>
  );
}
