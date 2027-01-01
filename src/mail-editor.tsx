import { useState } from "react";
import {
  defaultTemplate,
  mailTemplate,
  responseMail,
  type MailTemplate,
} from "../shared/response-mail";
const sample = {
  origin: "https://forms.example.org",
  project: "demo",
  projectName: "Studio North",
  submission: "fd926e81",
  created: Date.UTC(2027, 0, 1, 5, 10),
  config: JSON.stringify({
    name: "Project inquiry",
    fields: [
      { key: "name", label: "Full name" },
      { key: "email", label: "Email address" },
      { key: "message", label: "How can we help?" },
    ],
  }),
  payload: JSON.stringify({
    name: "Sam Rivera",
    email: "sam@example.org",
    message: "Could you send a quote for a new booking page?",
  }),
};
export function MailEditor({
  template = defaultTemplate,
  answers,
  busy,
  save,
}: {
  template?: MailTemplate;
  answers: boolean;
  busy: boolean;
  save: (enabled: boolean, value: MailTemplate | null) => void;
}) {
  const [draft, set] = useState(template),
    [enabled, toggle] = useState(answers),
    [keys, fields] = useState(template.keys?.join("\n") ?? "");
  const patch = (change: Partial<MailTemplate>) => set({ ...draft, ...change });
  const parsed = mailTemplate.safeParse({
    ...draft,
    keys:
      draft.keys === null
        ? null
        : Array.from(
            new Set(
              keys
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean),
            ),
          ),
  });
  const preview = responseMail(
    sample,
    enabled,
    parsed.success
      ? parsed.data
      : {
          ...draft,
          subject: draft.subject || defaultTemplate.subject,
          keys: draft.keys === null ? null : [],
        },
  );
  return (
    <details className="mail-editor">
      <summary>Edit email content</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (parsed.success && !busy)
            save(
              enabled,
              JSON.stringify(parsed.data) === JSON.stringify(defaultTemplate)
                ? null
                : parsed.data,
            );
        }}
      >
        <fieldset disabled={busy} className="stack">
          <legend>Response emails</legend>
          <small>
            Applies to all forms in this project, including queued alerts and
            retries.
          </small>
          <label>
            Email subject
            <input
              required
              maxLength={120}
              value={draft.subject}
              onChange={(e) => patch({ subject: e.target.value })}
            />
          </label>
          <label>
            Opening message
            <textarea
              maxLength={600}
              placeholder="Optional message for your team"
              rows={3}
              value={draft.intro}
              onChange={(e) => patch({ intro: e.target.value })}
            />
          </label>
          <small>
            Use {"{form}"}, {"{project}"} or {"{id}"} in the subject and
            message. The form name and reference always appear in the header.
          </small>
          <label>
            Button text
            <input
              required
              maxLength={48}
              value={draft.button}
              onChange={(e) => patch({ button: e.target.value })}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={draft.showProject}
              onChange={(e) => patch({ showProject: e.target.checked })}
            />
            Show project name
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={draft.showTime}
              onChange={(e) => patch({ showTime: e.target.checked })}
            />
            Show submission time
          </label>
          <label>
            Submitted answers
            <select
              value={!enabled ? "none" : draft.keys === null ? "all" : "some"}
              onChange={(e) => {
                const v = e.target.value;
                toggle(v !== "none");
                patch({ keys: v === "some" ? [] : null });
              }}
            >
              <option value="all">All submitted fields</option>
              <option value="some">Selected fields only</option>
              <option value="none">No answers</option>
            </select>
          </label>
          {enabled && draft.keys !== null && (
            <label>
              Field keys, one per line
              <textarea
                value={keys}
                onChange={(e) => fields(e.target.value)}
                placeholder={"email\nmessage"}
                rows={3}
              />
              <small>
                Use exact, case-sensitive field keys from Studio. Up to 50 keys.
                Matching nested values are included in full, subject to email
                size limits.
              </small>
            </label>
          )}
          {!parsed.success && (
            <p role="alert">
              Check the subject, button text and selected keys. A selection must
              include at least one key.
            </p>
          )}
          <div className="row">
            <button className="primary" disabled={!parsed.success}>
              Save email content
            </button>
            <button
              type="button"
              onClick={() => {
                set(defaultTemplate);
                fields("");
                toggle(true);
              }}
            >
              Restore defaults
            </button>
            <button
              type="button"
              onClick={(e) => {
                set(template);
                fields(template.keys?.join("\n") ?? "");
                toggle(answers);
                e.currentTarget.closest("details")?.removeAttribute("open");
              }}
            >
              Cancel
            </button>
          </div>
        </fieldset>
        <div className="mail-preview">
          <small>Live preview · Sample data only</small>
          <strong>{preview.subject}</strong>
          <iframe
            title="Email preview"
            sandbox=""
            tabIndex={-1}
            srcDoc={preview.html}
          />
        </div>
      </form>
    </details>
  );
}
