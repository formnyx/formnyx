import { useState } from "react";
import { Code2, FileText, Upload, X, ArrowRight, Search } from "lucide-react";
import { templates, importBlueprint } from "../shared/templates";
import { schema, type Config } from "../shared/form";
import "./gallery.css";

export default function Gallery({
  busy,
  error,
  close,
  create,
}: {
  busy: boolean;
  error: string;
  close: () => void;
  create: (form: Config) => void;
}) {
  const [query, search] = useState(""),
    [preview, inspect] = useState<Config>(),
    [issue, fail] = useState("");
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
      <div className="toolbar">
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
          {preview.fields.map((f) => (
            <div key={f.key}>
              {f.label} · {f.type}
              {f.required ? " · Required" : ""}
            </div>
          ))}
          <small>
            Review fields and rules in Studio. Set allowed origins and team
            assignments before publishing.
          </small>
          <div className="row">
            <button onClick={() => inspect(undefined)}>Back</button>
            <button
              disabled={busy}
              className="primary"
              onClick={() => create(preview)}
            >
              Import as draft
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="template-list">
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
