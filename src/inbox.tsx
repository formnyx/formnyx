import { useEffect, useRef, useState } from "react";
import { Trash2, Search, Undo2, Mail, MailOpen, X } from "lucide-react";
import {
  api,
  date,
  message,
  ApiError,
  type Project,
  type Entry,
  type Member,
} from "./client";
const statuses = ["new", "in_progress", "resolved", "spam", "archived"];
type Note = { id: string; name: string; body: string; created: number };
import { Assist } from "./assist";
import { ResponseExport } from "./response-export";
export function Inbox({
  user,
  forms,
  project,
  members,
  manager,
}: {
  user: string;
  forms: { id: string; name: string }[];
  project: Project;
  members: Member[];
  manager: boolean;
}) {
  const [assist, enableAssist] = useState(false);
  const [entries, list] = useState<Entry[]>([]),
    [checked, check] = useState<Entry[]>([]),
    [status, filter] = useState(""),
    [tag, filterTag] = useState(""),
    [view, setView] = useState("all"),
    [days, range] = useState("30"),
    [assignee, assign] = useState(""),
    [search, query] = useState(""),
    [history, navigate] = useState<string[]>([]),
    [form, chooseForm] = useState(""),
    cursor = history.at(-1) ?? "",
    [next, more] = useState<string | null>(null),
    [selected, select] = useState<Entry>(),
    drawer = useRef<HTMLDialogElement>(null),
    [err, error] = useState(""),
    [tick, reload] = useState(0),
    [loading, wait] = useState(true);
  const [expanded, expand] = useState(false);
  const filterCount = [
    view !== "all",
    days !== "30",
    form,
    assignee,
    status,
    tag,
  ].filter(Boolean).length;
  const staff = project.role !== "viewer",
    params = new URLSearchParams({
      view,
      form,
      cursor,
      q: search,
      days,
      assignee,
      status,
      tag,
    }).toString();
  useEffect(() => {
    check([]);
  }, [params, tick, project.role]);
  const storage =
    "formnyx.views.v1." + user + "." + project.id + "." + project.role;
  type Saved = {
    label: string;
    status: string;
    view: string;
    form: string;
    days: string;
    assignee: string;
  };
  const [saved, setSaved] = useState<Saved[]>(() => {
    try {
      const data: unknown = JSON.parse(localStorage.getItem(storage) || "[]");
      return Array.isArray(data)
        ? data
            .filter(
              (v) =>
                v &&
                ["label", "status", "view", "form", "days", "assignee"].every(
                  (k) => typeof v[k] === "string",
                ),
            )
            .slice(0, 8)
        : [];
    } catch {
      return [];
    }
  });
  const [label, nameView] = useState("");
  function discard() {
    const el = drawer.current;
    const tags = el?.querySelector<HTMLInputElement>('input[name="tags"]');
    const note = el?.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Private note"]',
    );
    return (
      (!note?.value && tags?.value === tags?.defaultValue) ||
      confirm("Discard unsaved tags or private note?")
    );
  }
  function remember(next: Saved[]) {
    try {
      localStorage.setItem(storage, JSON.stringify(next));
      setSaved(next);
      nameView("");
      error("");
    } catch {
      error("Browser storage unavailable. Allow site storage to save views.");
    }
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.defaultPrevented ||
        document.querySelector("dialog[open]:not(.drawer)") ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;

      if (e.key === "/" && !selected) {
        e.preventDefault();
        document
          .querySelector<HTMLInputElement>(
            ".dashboard input[aria-label^='Search last']",
          )
          ?.focus();
        return;
      }
      if (loading || !entries.length || !["j", "k"].includes(e.key)) return;
      e.preventDefault();
      const index = entries.findIndex((item) => item.id === selected?.id);
      const target =
        index === -1
          ? 0
          : Math.min(
              entries.length - 1,
              Math.max(0, index + (e.key === "j" ? 1 : -1)),
            );
      if (entries[target].id === selected?.id || !discard()) return;
      select(entries[target]);
      document
        .querySelectorAll<HTMLElement>(".entry")
        [target]?.scrollIntoView({ block: "nearest" });
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [entries, selected, loading]);
  const [linkError, setLinkError] = useState("");
  const path = "/projects/" + project.id;
  useEffect(() => {
    const url = new URL(location.href);
    const id = url.searchParams.get("response");
    if (!id || url.searchParams.get("project") !== project.id) return;
    const request = new AbortController();
    api<{ items: Entry[]; role?: string }>(
      path + "/submissions?response=" + encodeURIComponent(id),
      "GET",
      undefined,
      undefined,
      request.signal,
    )
      .then((res) => {
        if (request.signal.aborted) return;
        const entry = res.items.find((item) => item.id === id);
        if (entry && res.role === project.role) select(entry);
        else setLinkError("Response unavailable. Check your project or Trash.");
      })
      .catch((e) => {
        if (!request.signal.aborted) setLinkError(message(e));
      });
    return () => request.abort();
  }, [project.id, project.role]);
  useEffect(() => {
    const request = new AbortController();
    let active = true;
    wait(true);
    more(null);
    let revision = 0;
    async function load() {
      const current = ++revision;
      try {
        const res = await api<{
          items: Entry[];
          nextCursor: string | null;
          accessLost?: boolean;
          role?: string;
          assist?: boolean;
        }>(
          path + "/submissions?" + params,
          "GET",
          undefined,
          undefined,
          request.signal,
        );
        if (active && current === revision) {
          if (res.accessLost || (res.role && res.role !== project.role)) {
            list([]);
            check([]);
            select(undefined);
            more(null);
            error(
              res.accessLost
                ? "Project access lost. Refresh your workspace to choose another project."
                : "Your project role changed. Refresh to load your current permissions.",
            );
            return;
          }
          enableAssist(!!res.assist);
          list(res.items);
          more(res.nextCursor);
          error("");
        }
      } catch (e) {
        if (active && current === revision) {
          error(message(e));
          if (
            e instanceof ApiError &&
            [
              "SIGN_IN_REQUIRED",
              "ACCESS_REQUIRED",
              "FORBIDDEN",
              "NOT_FOUND",
            ].includes(e.code)
          ) {
            list([]);
            check([]);
            select(undefined);
          }
        }
      } finally {
        if (active && current === revision) wait(false);
      }
    }
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (!document.hidden) await load();
      if (active) timer = setTimeout(poll, 30000);
    }
    function resume() {
      if (!document.hidden && active) void load();
    }
    document.addEventListener("visibilitychange", resume);
    const initial = setTimeout(async () => {
      await load();
      if (active) timer = setTimeout(poll, 30000);
    }, 180);
    return () => {
      active = false;
      request.abort();
      document.removeEventListener("visibilitychange", resume);
      clearTimeout(initial);
      clearTimeout(timer);
    };
  }, [params, tick, project.role]);
  return (
    <>
      <details className="panel saved-filters">
        <summary>Saved views ({saved.length})</summary>
        <p>
          Store filters in this browser. Search text and tags stay private to
          this session. Use J and K to move between responses, / to search and
          Esc to close.
        </p>
        {saved.map((v, i) => (
          <div className="row" key={v.label}>
            <button
              onClick={() => {
                filter(v.status);
                setView(v.view);
                chooseForm(v.form);
                range(v.days);
                assign(v.assignee);
                query("");
                filterTag("");
                navigate([]);
                select(undefined);
              }}
            >
              {v.label}
            </button>
            <button
              aria-label={"Remove view " + v.label}
              onClick={() => remember(saved.filter((_, n) => n !== i))}
            >
              Remove
            </button>
          </div>
        ))}
        {saved.length < 8 && (
          <form
            className="toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              if (!label.trim() || saved.some((v) => v.label === label.trim()))
                return;
              remember([
                ...saved,
                { label: label.trim(), view, form, status, days, assignee },
              ]);
            }}
          >
            <input
              aria-label="View name"
              placeholder="Name these filters"
              maxLength={40}
              value={label}
              onChange={(e) => nameView(e.target.value)}
            />
            <button
              disabled={
                !label.trim() || saved.some((v) => v.label === label.trim())
              }
            >
              Save filters
            </button>
          </form>
        )}
      </details>
      <div className="toolbar inbox-tools">
        <div className="search">
          <Search />
          <input
            aria-label={"Search last " + days + " days"}
            placeholder={"Search last " + days + " days"}
            value={search}
            onChange={(e) => {
              navigate([]);
              query(e.target.value);
            }}
          />
        </div>
        <button
          type="button"
          className="filter-toggle"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          {expanded
            ? "Hide filters"
            : manager
              ? "Filters and export"
              : "Filters"}
          {filterCount > 0 && " (" + filterCount + ")"}
        </button>
        {filterCount > 0 && (
          <button
            type="button"
            onClick={() => {
              filter("");
              setView("all");
              chooseForm("");
              range("30");
              assign("");
              filterTag("");
              navigate([]);
              select(undefined);
            }}
          >
            Clear filters
          </button>
        )}
        <select
          aria-label="View"
          value={view}
          onChange={(e) => {
            navigate([]);
            setView(e.target.value);
            select(undefined);
          }}
        >
          {[
            "all",
            "unread",
            ...(staff ? ["test"] : []),
            ...(manager ? ["trash"] : []),
          ].map((v) => (
            <option value={v} key={v}>
              {v === "all" ? "All responses" : v[0].toUpperCase() + v.slice(1)}
            </option>
          ))}
        </select>
        <select
          aria-label="Search period"
          value={days}
          onChange={(e) => {
            range(e.target.value);
            navigate([]);
          }}
        >
          {[30, 90, 365].map((n) => (
            <option key={n} value={n}>
              Last {n} days
            </option>
          ))}
        </select>
        {staff && (
          <select
            aria-label="Filter by assignee"
            value={assignee}
            onChange={(e) => {
              assign(e.target.value);
              navigate([]);
            }}
          >
            <option value="">All assignees</option>
            <option value="none">Unassigned</option>
            {members
              .filter((m) => m.role !== "viewer")
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
        )}
        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => {
            filter(e.target.value);
            navigate([]);
          }}
        >
          <option value="">All statuses</option>
          {statuses.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        {staff && (
          <input
            style={{ maxWidth: 150 }}
            aria-label="Filter by tag"
            placeholder="Exact tag"
            value={tag}
            onChange={(e) => {
              filterTag(e.target.value);
              navigate([]);
            }}
          />
        )}
        <select
          aria-label="Filter by form"
          value={form}
          onChange={(e) => {
            navigate([]);
            chooseForm(e.target.value);
            select(undefined);
          }}
        >
          <option value="">All forms</option>
          {forms.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </div>
      {manager && (
        <ResponseExport
          key={params}
          path={path}
          params={params}
          disabled={loading || !!err || !entries.length}
        />
      )}
      {err && (
        <p role="alert" className="error">
          {err}
        </p>
      )}
      {linkError && (
        <p role="alert" className="error">
          {linkError} <button onClick={() => setLinkError("")}>Dismiss</button>
        </p>
      )}
      {!!checked.length && (
        <div className="toolbar">
          <b>{checked.length} selected</b>
          <select
            aria-label="Bulk status"
            value=""
            onChange={async (e) => {
              const status = e.target.value;
              if (
                !status ||
                !confirm(
                  "Change " + checked.length + " responses to " + status + "?",
                )
              )
                return;
              try {
                await api(path + "/bulk", "POST", {
                  status,
                  items: checked.map(({ id, rev }) => ({ id, rev })),
                });
                reload(tick + 1);
              } catch (e) {
                error(message(e));
                check([]);
              }
            }}
          >
            <option value="">Change status…</option>
            {statuses.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <button onClick={() => check([])}>Clear selection</button>
        </div>
      )}
      <div className="panel">
        {entries.length ? (
          entries.map((e) => (
            <div className="row" key={e.id}>
              {staff && !e.deleted && !e.test && (
                <input
                  type="checkbox"
                  aria-label={"Select " + e.name + " " + date(e.created)}
                  checked={checked.some((x) => x.id === e.id)}
                  onChange={(v) =>
                    check(
                      v.target.checked
                        ? [...checked, e]
                        : checked.filter((x) => x.id !== e.id),
                    )
                  }
                />
              )}
              <button
                style={{ minWidth: 0 }}
                className="entry"
                onClick={() => select(e)}
              >
                {e.unread ? <Mail /> : <MailOpen />}
                <span className="grow">
                  <b>
                    {String(
                      e.payload.name ||
                        e.payload.email ||
                        Object.values(e.payload)[0] ||
                        "Response",
                    )}
                  </b>
                  <small>
                    {e.name} ·{" "}
                    {Object.values(e.payload).map(String).join(" · ")}
                  </small>
                </span>
                {e.tags.length > 0 && <small>{e.tags.join(", ")}</small>}
                {e.assignee && (
                  <small>
                    {members.find((m) => m.id === e.assignee)?.name}
                  </small>
                )}
                <span className="badge">{e.status}</span>
                <small>{date(e.created)}</small>
              </button>
            </div>
          ))
        ) : (
          <div className="empty">
            <Mail />
            <h3>
              {loading
                ? "Loading…"
                : err
                  ? "Could not load responses"
                  : search
                    ? "No matching answers"
                    : "No responses here"}
            </h3>
            <p>
              {err
                ? "Check the error above and try again."
                : search
                  ? "Try a shorter phrase or a wider date range. Search matches answer values only."
                  : view === "test"
                    ? "Use the Test tab in Studio to send a response."
                    : "Responses from your forms will appear here."}
            </p>
          </div>
        )}
      </div>
      <div className="row">
        {history.length > 1 && (
          <button onClick={() => navigate([])}>First page</button>
        )}
        {cursor && (
          <button onClick={() => navigate(history.slice(0, -1))}>
            Previous page
          </button>
        )}
        {(cursor || next) && <span>Page {history.length + 1}</span>}
        {next && (
          <button
            disabled={loading}
            onClick={() => navigate([...history, next])}
          >
            Next page
          </button>
        )}
      </div>
      {selected && (
        <Drawer
          key={selected.id}
          assist={assist}
          initial={selected}
          members={members}
          manager={manager}
          staff={staff}
          drawer={drawer}
          discard={discard}
          close={() => select(undefined)}
          refresh={() => reload((n) => n + 1)}
        />
      )}
    </>
  );
}

function Answer({ value, depth = 0 }: { value: unknown; depth?: number }) {
  if (value === null || value === "") return <small>Empty</small>;
  if (typeof value === "boolean") return <p>{value ? "Yes" : "No"}</p>;
  if (typeof value !== "object") return <p>{String(value)}</p>;
  if (depth >= 4) return <p>{JSON.stringify(value)}</p>;
  if (!Object.keys(value).length) return <small>Empty</small>;
  if (Array.isArray(value))
    return (
      <ul>
        {value.map((item, i) => (
          <li key={i}>
            <Answer value={item} depth={depth + 1} />
          </li>
        ))}
      </ul>
    );
  return (
    <dl>
      {Object.entries(value).map(([key, item]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>
            <Answer value={item} depth={depth + 1} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Drawer({
  assist,
  initial,
  staff,
  manager,
  members,
  drawer,
  discard,
  close,
  refresh,
}: {
  assist: boolean;
  initial: Entry;
  staff: boolean;
  manager: boolean;
  members: Member[];
  drawer: React.RefObject<HTMLDialogElement | null>;
  discard: () => boolean;
  close: () => void;
  refresh: () => void;
}) {
  const [labels, setLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    api<{ labels: Record<string, string> }>(
      "/submissions/" + initial.id + "/labels",
    )
      .then((r) => {
        if (active) setLabels(r.labels);
      })
      .catch(() => {
        if (active) setLabels({});
      });
    return () => {
      active = false;
    };
  }, [initial.id]);
  const [selected, setSelected] = useState(initial),
    [notes, update] = useState<Note[]>([]),
    [tick, reload] = useState(0),
    [err, error] = useState("");
  useEffect(() => {
    let current = true;
    if (selected && staff && !selected.deleted)
      api<{ items: Note[] }>("/submissions/" + selected.id + "/notes")
        .then((r) => {
          if (current) update(r.items);
        })
        .catch((e) => {
          if (current) error(message(e));
        });
    return () => {
      current = false;
    };
  }, [selected.id, selected.deleted, staff, tick]);
  async function change(
    e: Entry,
    data: Record<string, unknown> | "trash" | "restore",
  ) {
    if (
      data === "trash" &&
      !confirm("Move this response to trash for 30 days?")
    )
      return;
    if (data === "trash" && !discard()) return;
    const el = drawer.current;
    error("");
    try {
      await api(
        data === "restore"
          ? "/trash/submission/" + e.id + "/restore"
          : "/submissions/" + e.id,
        data === "trash" ? "DELETE" : data === "restore" ? "POST" : "PATCH",
        typeof data === "object" ? data : {},
        e.rev,
      );
      refresh();
      if (!el?.isConnected) return;
      if (typeof data === "string") close();
      else
        setSelected({
          ...e,
          rev: e.rev + 1,
          status: typeof data.status === "string" ? data.status : e.status,
          unread: "unread" in data ? Number(data.unread) : e.unread,
          assignee:
            "assigneeId" in data
              ? (data.assigneeId as string | null)
              : e.assignee,
          tags: Array.isArray(data.tags) ? data.tags : e.tags,
        });
    } catch (ex) {
      error(message(ex));
    }
  }
  return (
    <dialog
      ref={(el) => {
        drawer.current = el;
        if (el && !el.open) el.showModal();
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (discard()) close();
      }}
      className="drawer"
    >
      <div className="row">
        <b className="grow">{selected.name}</b>
        <button
          className="icon"
          aria-label="Close"
          onClick={() => {
            if (discard()) close();
          }}
        >
          <X />
        </button>
      </div>
      <small>{date(selected.created)}</small>
      {staff && !!selected.attachment && !selected.deleted && (
        <p>
          <a href={"/api/v1/submissions/" + selected.id + "/file"}>
            Scan and download attachment
          </a>{" "}
          · Untrusted file. Scan before opening.
        </p>
      )}
      {assist && staff && !selected.deleted && <Assist entry={selected} />}
      {Object.entries(selected.payload).map(([k, v]) => (
        <div className="answer" key={k}>
          <small>{Object.hasOwn(labels, k) ? labels[k] : k}</small>
          <Answer value={v} />
        </div>
      ))}
      <details>
        <summary>Raw answers</summary>
        <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {JSON.stringify(selected.payload, null, 2)}
        </pre>
      </details>
      {staff && !selected.deleted && (
        <div className="stack">
          <div className="row">
            <select
              value={selected.status}
              aria-label="Status"
              onChange={(e) => change(selected, { status: e.target.value })}
            >
              {statuses.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <button
              onClick={() => change(selected, { unread: !selected.unread })}
            >
              {selected.unread ? "Mark read" : "Mark unread"}
            </button>
            <button
              title="Move to trash"
              aria-label="Move to trash"
              onClick={() => change(selected, "trash")}
            >
              <Trash2 />
            </button>
          </div>
          <select
            aria-label="Assign to"
            value={selected.assignee || ""}
            onChange={(e) =>
              change(selected, {
                assigneeId: e.target.value === "none" ? null : e.target.value,
              })
            }
          >
            <option disabled value="">
              Assign to…
            </option>
            <option value="none">Unassign</option>
            {members
              .filter((m) => m.role !== "viewer")
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              change(selected, {
                tags: String(new FormData(event.currentTarget).get("tags"))
                  .split(",")
                  .map((t) => t.trim())
                  .filter(Boolean),
              });
            }}
          >
            <label className="grow">
              Tags, comma separated
              <input name="tags" defaultValue={selected.tags.join(", ")} />
            </label>
            <button>Save tags</button>
          </form>
          <h3>Private notes</h3>
          {notes.map((n) => (
            <div key={n.id}>
              <small>
                {n.name} · {date(n.created)}
              </small>
              <p>{n.body}</p>
            </div>
          ))}
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const value = form.elements.namedItem(
                "text",
              ) as HTMLTextAreaElement;
              const draft = value.value;
              error("");
              try {
                await api("/submissions/" + selected.id + "/notes", "POST", {
                  body: new FormData(form).get("text"),
                });
                if (value.value === draft) form.reset();
                reload((n) => n + 1);
              } catch (ex) {
                error(message(ex));
              }
            }}
          >
            <textarea
              name="text"
              required
              aria-label="Private note"
              placeholder="Add a note for your team"
            />
            <button>Add note</button>
          </form>
        </div>
      )}
      {manager && !!selected.deleted && (
        <button onClick={() => change(selected, "restore")}>
          <Undo2 /> Restore response
        </button>
      )}
      {err && (
        <div role="alert" className="error">
          {err}{" "}
          <button
            onClick={() => {
              if (discard()) {
                close();
                refresh();
              }
            }}
          >
            Close and refresh inbox
          </button>
        </div>
      )}
    </dialog>
  );
}
