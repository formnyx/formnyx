import { useEffect, useRef, useState } from "react";
import { api, message } from "./client";

export function ConfirmSession({ email }: { email: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, wait] = useState(false),
    [err, fail] = useState(""),
    [status, say] = useState("");
  useEffect(() => {
    const prompt = () => {
      const dialog = ref.current;
      if (!dialog || dialog.open) return;
      say("");
      fail("");
      dialog.showModal();
      dialog.querySelector<HTMLInputElement>('input[type="password"]')?.focus();
    };
    window.addEventListener("formnyx-confirm-session", prompt);
    return () => window.removeEventListener("formnyx-confirm-session", prompt);
  }, []);
  return (
    <>
      <dialog
        ref={ref}
        aria-labelledby="confirm-title"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => ref.current?.querySelector("form")?.reset()}
      >
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const form = event.currentTarget;
            const password = new FormData(form).get("password");
            wait(true);
            fail("");
            try {
              await api("/account/confirm", "POST", { password });
              ref.current?.close();
              say("Identity confirmed. Choose your action again to continue.");
            } catch (e) {
              fail(message(e));
              form.reset();
            } finally {
              wait(false);
            }
          }}
        >
          <h2 id="confirm-title">Confirm your identity</h2>
          <p>{email === "owner@formnyx.invalid" ? "Workspace owner" : email}</p>
          <p>
            Your work stays open. After confirming, repeat the action yourself.
          </p>
          <input type="hidden" autoComplete="username" value={email} />
          <label>
            Workspace password
            <input
              name="password"
              type="password"
              required
              maxLength={128}
              autoComplete="current-password"
              disabled={busy}
            />
          </label>
          {err && (
            <p role="alert" className="error">
              {err}
            </p>
          )}
          <div className="row">
            <button
              type="button"
              disabled={busy}
              onClick={() => ref.current?.close()}
            >
              Cancel
            </button>
            <button className="cta" disabled={busy}>
              Confirm identity
            </button>
          </div>
        </form>
      </dialog>
      {status && (
        <p role="status">
          {status} <button onClick={() => say("")}>Dismiss</button>
        </p>
      )}
    </>
  );
}
