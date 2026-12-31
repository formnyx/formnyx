import { useState } from "react";
import { api, message, type Entry } from "./client";
export function Assist({ entry }: { entry: Entry }) {
  const [text, edit] = useState(
    Object.values(entry.payload)
      .join("\n")
      .slice(0, 2000)
      .replace(/[^\s@]+@[^\s@]+/g, "[email]")
      .replace(/\+?\d[\d ().-]{6,}\d/g, "[number]"),
  );
  const [task, choose] = useState("summary"),
    [result, set] = useState(""),
    [busy, wait] = useState(false);
  return (
    <details>
      <summary>Ask Workers AI</summary>
      <div className="stack">
        <p>
          Review and remove private details. Only this excerpt is sent to
          Cloudflare Workers AI when you choose Send. Suggestions never change
          the response.
        </p>
        <textarea
          aria-label="Excerpt for AI"
          maxLength={2000}
          value={text}
          disabled={busy}
          onChange={(e) => {
            edit(e.target.value);
            set("");
          }}
        />
        <select
          disabled={busy}
          aria-label="Suggestion type"
          value={task}
          onChange={(e) => {
            choose(e.target.value);
            set("");
          }}
        >
          <option value="summary">Summarize</option>
          <option value="tags">Suggest tags</option>
          <option value="translate">Translate to English</option>
          <option value="classify">Review category and spam</option>
          <option value="reply">Draft a reply</option>
        </select>
        <button
          type="button"
          disabled={busy || !text.trim()}
          onClick={async () => {
            wait(true);
            set("");
            try {
              set(
                (
                  await api<{ suggestion: string }>(
                    "/submissions/" + entry.id + "/assist",
                    "POST",
                    { task, text, consent: true },
                  )
                ).suggestion,
              );
            } catch (e) {
              set(message(e));
            } finally {
              wait(false);
            }
          }}
        >
          Send excerpt to Workers AI
        </button>
        <p role="status">{busy ? "Preparing suggestion…" : result}</p>
      </div>
    </details>
  );
}
