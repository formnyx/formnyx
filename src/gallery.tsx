import { useState } from "react";
import { Code2, FileText, Upload, X, ArrowRight, Search } from "lucide-react";
import { templates, importBlueprint } from "../shared/templates";
import { schema, type Config } from "../shared/form";
import "./gallery.css";
import { Input } from "./field-preview";
import { Sparkles } from "lucide-react";
import { api, message } from "./client";

async function reference(file: File) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 4 * 1024 * 1024
  )
    throw Error("Use a PNG, JPEG or WebP under 4 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
    if (!data || data.length > 350000)
      throw Error("Crop your reference to the form and try again.");
    return data;
  } finally {
    bitmap.close();
  }
}

export default function Gallery({
  startAI,
  root,
  busy,
  error,
  close,
  create,
}: {
  startAI: boolean;
  root: string;
  busy: boolean;
  error: string;
  close: () => void;
  create: (form: Config) => void;
}) {
  const [model, selectModel] = useState("granite");
  const [last, remember] = useState<{
    model: string;
    prompt: string;
    image?: string;
    draft: Config;
  }>();
  const [prompt, describe] = useState(""),
    [image, attach] = useState<string>(),
    [pending, wait] = useState(""),
    [generated, mark] = useState(false);
  const [query, search] = useState(""),
    [preview, inspect] = useState<Config>(),
    [issue, fail] = useState("");
  const selected = image ? "vision" : model;
  const cached =
    last &&
    last.model === selected &&
    last.image === image &&
    last.prompt === prompt.trim()
      ? last.draft
      : undefined;
  const results = Object.entries(templates).filter(([title, d]) =>
    [title, d.name, d.description, ...d.fields.map((f) => f.label)]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <dialog
      className="gallery"
      aria-labelledby="gallery-title"
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onCancel={close}
    >
      <div className="row">
        <h2 id="gallery-title" className="grow">
          New form
        </h2>
        <button className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <p>
        Connect an existing site or start with a template. Only you and your
        team can see a draft.
      </p>
      <details open={startAI} hidden={!!preview} className="generator">
        <summary>
          <Sparkles size={18} /> Build with AI
        </summary>
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (pending || !prompt.trim()) return;
            if (cached) {
              fail("");
              inspect(cached);
              mark(true);
              return;
            }
            wait("Designing your form…");
            fail("");
            try {
              const draft = await api(root + "/generate-form", "POST", {
                prompt: prompt.trim(),
                model: selected,
                image,
                consent: true,
              });
              const parsed = schema.parse(draft);
              remember({
                model: selected,
                prompt: prompt.trim(),
                image,
                draft: parsed,
              });
              inspect(parsed);
              mark(true);
            } catch (e) {
              fail(message(e));
            } finally {
              wait("");
            }
          }}
        >
          <label>
            Describe your form
            <textarea
              autoFocus={startAI}
              required
              maxLength={1500}
              rows={3}
              disabled={!!pending}
              value={prompt}
              onChange={(e) => describe(e.target.value)}
              placeholder="A dark workshop registration page with name, email and a choice of morning or evening sessions."
            />
          </label>
          <label>
            AI model
            <select
              aria-label="AI model"
              value={selected}
              disabled={!!pending || !!image}
              onChange={(event) => selectModel(event.target.value)}
            >
              {image ? (
                <option value="vision">Llama 3.2 Vision · 11B</option>
              ) : (
                <>
                  <option value="granite">
                    Granite 4.0 H Micro · Low cost
                  </option>
                  <option value="mistral">Mistral Small 3.1 · 24B</option>
                </>
              )}
            </select>
            <small>
              {image
                ? "Image mode requires the vision model terms. Remove the image to return to text models."
                : model === "granite"
                  ? "Lowest cost here. Start with a short list of fields."
                  : "Higher usage. Try this for more complex instructions."}
            </small>
          </label>
          {!prompt && (
            <div className="examples">
              {Object.entries({
                "Event RSVP":
                  "Create an event RSVP with full name, email, number of guests and dietary preferences. Offer morning or evening sessions.",
                "Get a quote":
                  "Build a design project inquiry with name, email, project goals, budget range and preferred start date. Use a dark theme.",
                Feedback:
                  "Create a short anonymous feedback form with a 1 to 5 rating and an optional comment.",
              }).map(([title, text]) => (
                <button
                  type="button"
                  key={title}
                  disabled={!!pending}
                  onClick={() => describe(text)}
                >
                  {title}
                </button>
              ))}
            </div>
          )}
          <div className="row">
            {image ? (
              <>
                <img
                  alt="Form reference"
                  src={"data:image/jpeg;base64," + image}
                />
                <button
                  type="button"
                  disabled={!!pending}
                  onClick={() => {
                    attach(undefined);
                    remember(undefined);
                  }}
                >
                  Remove image
                </button>
              </>
            ) : (
              <label className="import-template">
                <Upload /> Add reference image
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={!!pending}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    wait("Preparing image…");
                    fail("");
                    try {
                      attach(await reference(file));
                      remember(undefined);
                    } catch (e) {
                      fail(message(e));
                    } finally {
                      wait("");
                    }
                  }}
                />
              </label>
            )}
            <button
              className="primary"
              disabled={busy || !!pending || !prompt.trim()}
            >
              {pending || (cached ? "Reopen preview" : "Generate preview")}
            </button>
          </div>
          <small>
            {cached
              ? "Reopening this draft uses no AI requests. Change the prompt or model for a new draft."
              : "Generate sends your prompt and optional image to Cloudflare Workers AI. Remove private details first. Review the fields before publishing."}
          </small>
        </form>
      </details>
      <div className="toolbar" hidden={!!preview || !!pending}>
        <div className="search">
          <Search />
          <input
            type="search"
            placeholder="Search templates or fields"
            aria-label="Search templates"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <label className="import-template">
          <Upload /> Import JSON
          <input
            type="file"
            aria-label="Import template"
            accept=".json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              inspect(undefined);
              fail("");
              try {
                if (file.size > 131072) throw Error();
                mark(false);
                inspect(importBlueprint(JSON.parse(await file.text())));
              } catch {
                fail(
                  "Choose a valid Formnyx v1 template under 128 KB. No form was created.",
                );
              }
            }}
          />
        </label>
      </div>
      {issue && (
        <p role="alert" className="error">
          {issue}
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {preview ? (
        <section className="panel stack">
          <h3>{preview.name}</h3>
          <p>{preview.description}</p>
          <p>
            {preview.hosted ? "Hosted form" : "Endpoint"} ·{" "}
            {preview.strict ? "Declared fields only" : "Accepts extra fields"} ·{" "}
            {preview.rules?.length ?? 0} rules
          </p>
          {generated ? (
            <div className="stack" key={JSON.stringify(preview.fields)}>
              <small>Preview only. Entries here are never submitted.</small>
              {preview.fields.map((f) => (
                <Input key={f.key} field={f} />
              ))}
              <button className="primary" disabled>
                {preview.submit}
              </button>
              <small>After submission · {preview.success}</small>
            </div>
          ) : (
            preview.fields.map((f) => (
              <div key={f.key}>
                {f.label} · {f.type}
                {f.required ? " · Required" : ""}
              </div>
            ))
          )}
          <small>
            Review the draft in Studio. Publish to get your hosted page and POST
            endpoint.
          </small>
          <div className="row">
            <button onClick={() => inspect(undefined)}>Back</button>
            <button
              disabled={busy}
              className="primary"
              onClick={() => create(preview)}
            >
              {generated ? "Open draft in Studio" : "Import as draft"}
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="template-list" inert={!!pending}>
            {results.map(([title, d]) => (
              <button
                key={title}
                disabled={busy}
                onClick={() => create(schema.parse(d))}
              >
                <span className="row">
                  {d.hosted ? <FileText /> : <Code2 />}
                  <b className="grow">{title}</b>
                  <ArrowRight />
                </span>
                <small>
                  {d.hosted
                    ? d.description
                    : "Keep your HTML and connect a POST endpoint."}
                </small>
                <span className="template-count">
                  {d.hosted
                    ? d.fields.length +
                      (d.fields.length === 1 ? " field" : " fields")
                    : "Existing website"}
                  {d.rules?.length ? " · Includes rule" : ""}
                </span>
              </button>
            ))}
          </div>
          {!results.length && (
            <p>
              No matching templates.{" "}
              <button onClick={() => search("")}>Clear search</button>
            </p>
          )}
        </>
      )}
    </dialog>
  );
}
