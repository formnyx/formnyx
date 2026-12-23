import { Notifications } from "./notifications";
import { Account } from "./account";
import { Vault } from "./vault";
import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
  Inbox as InboxIcon,
  Users,
  Activity,
  Plus,
  ArrowRight,
  LogOut,
  BarChart3,
  FileText,
  Code2,
  X,
  CircleCheck,
  ArrowUpRight,
  ShieldCheck,
} from "lucide-react";
import {
  api,
  templates,
  message,
  date,
  link,
  type FormRow,
  type Me,
  type Member,
  type FormDetail,
  type Project,
} from "./client";
import { Studio, CopyRow } from "./studio";
import { Inbox } from "./inbox";
import "./style.css";

const invite = location.pathname === "/invite" ? location.hash.slice(1) : "";
if (invite) history.replaceState(null, "", "/invite");
function Brand() {
  return (
    <div className="brand">
      <span>
        <i />
        <i />
        <i />
      </span>
      Formnyx
    </div>
  );
}
async function logout() {
  await api("/auth/logout", "POST", {});
  location.replace("/login");
}
function SignIn({ claim }: { claim: boolean }) {
  const [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [recover, reset] = useState(
      !claim && !invite && location.pathname === "/recover",
    ),
    [join, register] = useState(!!invite);
  return (
    <main className="welcome">
      <section className="art">
        <Brand />
        <div className="intro">
          <div className="kicker">YOUR FORM WORKSPACE</div>
          <h1>
            Every response,
            <br />
            <em>in one place.</em>
          </h1>
          <p>
            Build a form, connect your website and manage responses with your
            team.
          </p>
        </div>
        <div className="illustration" aria-hidden="true">
          <div className="sheet back" />
          <div className="sheet mid" />
          <div className="sheet front">
            <div className="row">
              <FileText />
              <b>Contact form</b>
            </div>
            <i />
            <i />
            <i />
            <div className="seal">
              <CircleCheck />
            </div>
          </div>
        </div>
        <small>Independent by design · Built for Cloudflare Workers</small>
      </section>
      <section className="signin">
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            wait(true);
            fail("");
            const data = Object.fromEntries(new FormData(e.currentTarget));
            try {
              if (recover) await api("/auth/recover", "POST", data);
              else if (claim) await api("/setup/claim", "POST", data);
              else if (join)
                await api("/auth/join", "POST", { ...data, proof: invite });
              if (!claim)
                await api("/auth/login", "POST", {
                  email: data.email,
                  password: data.password,
                });
              if (invite)
                await api("/invitations/accept", "POST", { token: invite });
              location.replace("/app");
            } catch (ex) {
              fail(message(ex));
              wait(false);
            }
          }}
        >
          <div className="mobile">
            <Brand />
          </div>
          <div className="kicker">
            <ShieldCheck />{" "}
            {claim
              ? "FIRST-TIME SETUP"
              : invite
                ? "TEAM INVITATION"
                : "WORKSPACE ACCESS"}
          </div>
          <h2>
            {claim
              ? "Create your workspace"
              : join
                ? "Join your team"
                : recover
                  ? "Reset your password"
                  : "Welcome back"}
          </h2>
          <p>
            {claim
              ? "Claim this installation with your bootstrap secret and create the owner account."
              : recover
                ? "Enter your saved code and a new password. This consumes the code, ends all sessions and revokes your backup devices."
                : "Sign in to access your forms and responses."}
          </p>
          {(claim || recover) && (
            <label>
              {recover ? "Recovery code" : "Bootstrap secret"}
              <input
                type="password"
                name="proof"
                required
                autoComplete="off"
                placeholder={
                  recover
                    ? "From your offline copy"
                    : "From your deployment settings"
                }
              />
            </label>
          )}
          {(claim || join) && (
            <label>
              Your name
              <input name="name" required maxLength={80} autoComplete="name" />
            </label>
          )}
          <label>
            Email address
            <input
              type="email"
              name="email"
              required
              placeholder="you@company.com"
              autoComplete="email"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              name="password"
              minLength={12}
              maxLength={128}
              required
              autoComplete={
                claim || join || recover ? "new-password" : "current-password"
              }
              placeholder="At least 12 characters"
            />
          </label>
          {error && (
            <div role="alert" className="error">
              {error}
            </div>
          )}
          <button className="primary large" disabled={busy}>
            {busy
              ? "Please wait…"
              : claim
                ? "Create workspace"
                : join
                  ? "Join workspace"
                  : recover
                    ? "Reset and sign in"
                    : "Sign in"}
            <ArrowRight />
          </button>
          {!claim && !invite && (
            <button
              type="button"
              onClick={() => {
                fail("");
                reset(!recover);
              }}
            >
              {recover ? "Back to sign in" : "Use a recovery code"}
            </button>
          )}
          {invite && (
            <button type="button" onClick={() => register(!join)}>
              {join ? "I already have an account" : "Create an account"}
            </button>
          )}
        </form>
      </section>
    </main>
  );
}
function Dashboard({
  me,
  project,
  switchTo,
}: {
  me: Me;
  project: Project;
  switchTo: (id: string) => void;
}) {
  const [tab, open] = useState("Forms"),
    [rows, forms] = useState<FormRow[]>([]),
    [members, people] = useState<Member[]>([]),
    [editing, edit] = useState<FormDetail>(),
    [create, choose] = useState(false),
    [err, error] = useState(""),
    [tick, refresh] = useState(0),
    [busy, wait] = useState(false),
    [pendingInvites, pending] = useState<
      { id: string; role: string; expires: number }[]
    >([]),
    [audit, events] = useState<
      { id: number; name: string; action: string; created: number }[]
    >([]),
    [invitation, setLink] = useState(""),
    [totals, count] = useState<{ status: string; total: number }[]>([]),
    [health, report] = useState<{
      last_cron: number;
      probe_received: number;
      pending: number;
      failed: number;
      ambiguous: number;
      trash: number;
      expired: number;
      last_kit: number;
    }>();
  const root = "/projects/" + project.id,
    manager = ["manager", "owner"].includes(project.role),
    owner = project.role === "owner";
  async function run(fn: () => Promise<void>) {
    wait(true);
    error("");
    try {
      await fn();
    } catch (e) {
      error(message(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    run(async () => {
      forms((await api<{ items: FormRow[] }>(root + "/forms")).items);
      if (project.role !== "viewer")
        people((await api<{ items: Member[] }>(root + "/members")).items);
      if (tab === "Members" && owner) {
        pending(
          (await api<{ items: typeof pendingInvites }>(root + "/invitations"))
            .items,
        );
        events((await api<{ items: typeof audit }>(root + "/audit")).items);
      }
      if (tab === "Analytics")
        count(
          (
            await api<{ items: { status: string; total: number }[] }>(
              root + "/analytics",
            )
          ).items,
        );
      if (tab === "Safety Net" && me.owner)
        report(await api("/settings/health"));
    });
  }, [tick, tab]);
  const editor = (id: string) =>
    run(async () => {
      edit(await api<FormDetail>("/forms/" + id));
      choose(false);
    });
  if (editing)
    return (
      <Studio
        initial={editing}
        members={members}
        close={() => {
          edit(undefined);
          refresh(tick + 1);
        }}
      />
    );
  const nav = [
    { name: "Forms", icon: Layers },
    { name: "Inbox", icon: InboxIcon },
    { name: "Analytics", icon: BarChart3 },
    ...(manager
      ? [
          { name: "Members", icon: Users },
          { name: "Alerts", icon: Activity },
        ]
      : []),
    ...(me.owner ? [{ name: "Safety Net", icon: Activity }] : []),
    { name: "Account", icon: ShieldCheck },
  ];
  async function createProject(org: boolean) {
    const name = prompt(org ? "Organization name" : "Project name");
    if (name)
      await run(async () => {
        const { id } = await api<{ id: string }>(
          org
            ? "/organizations"
            : "/organizations/" + project.org + "/projects",
          "POST",
          { name },
        );
        location.replace("/app?project=" + encodeURIComponent(id));
      });
  }
  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <div className="work">
          <span className="kicker">WORKSPACE</span>
          <select
            aria-label="Workspace"
            value={project.id}
            onChange={(e) => switchTo(e.target.value)}
          >
            {me.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.organization} / {p.name}
              </option>
            ))}
          </select>
        </div>
        <nav>
          {nav.map((n) => (
            <button
              key={n.name}
              className={tab === n.name ? "selected" : ""}
              onClick={() => open(n.name)}
            >
              <n.icon />
              {n.name}
            </button>
          ))}
        </nav>
        {me.owner && (
          <div className="actions">
            <button onClick={() => createProject(false)}>
              <Plus />
              New project
            </button>
            <button onClick={() => createProject(true)}>
              <Plus />
              New organization
            </button>
          </div>
        )}
        <div className="profile">
          <span className="avatar">{me.name[0]}</span>
          <div className="grow">
            <b>{me.name}</b>
            <small>{project.role}</small>
          </div>
          <button className="icon" aria-label="Sign out" onClick={logout}>
            <LogOut />
          </button>
        </div>
      </aside>
      <main className="dashboard">
        <div className="crumb">
          {project.organization} <span>/</span> {project.name}
        </div>
        <header>
          <div className="grow">
            <h1>{tab}</h1>
            <p>
              {
                (
                  {
                    Forms: "Create, publish and connect your forms.",
                    Inbox: "Review responses and follow up with your team.",
                    Analytics: "Response activity over the last 30 days.",
                    Members: "Manage access to this project.",
                    Alerts: "Set up notifications and check delivery history.",
                    Account: "Protect access and manage your sessions.",
                    "Safety Net": "Check the health of your installation.",
                  } as Record<string, string>
                )[tab]
              }
            </p>
          </div>
          {manager && tab === "Forms" && (
            <button className="primary" onClick={() => choose(true)}>
              <Plus />
              New form
            </button>
          )}
        </header>
        {err && (
          <p role="alert" className="error">
            {err}
          </p>
        )}
        {tab === "Forms" &&
          (!rows.length ? (
            <div className="panel empty">
              <span className="tile">
                <Layers />
              </span>
              <h2>{busy ? "Loading…" : "No forms yet"}</h2>
              <p>
                {manager
                  ? "Start with a template or connect an existing HTML form."
                  : "Forms will appear here when your team creates them."}
              </p>
              {manager && (
                <button onClick={() => choose(true)}>
                  Create your first form
                  <ArrowRight />
                </button>
              )}
            </div>
          ) : (
            <div className="cards">
              {rows.map((f) => (
                <article className="panel stack" key={f.id}>
                  <div className="row">
                    <span className="tile">
                      <FileText />
                    </span>
                    <span className="grow" />
                    <span className={"badge " + f.status}>{f.status}</span>
                  </div>
                  <h3>{f.name}</h3>
                  <small>Created {date(f.created)}</small>
                  {manager && (
                    <>
                      <CopyRow label="Endpoint" value={link(f)} />
                      <button onClick={() => editor(f.id)}>
                        Open studio
                        <ArrowUpRight />
                      </button>
                    </>
                  )}
                </article>
              ))}
            </div>
          ))}
        {tab === "Alerts" && <Notifications root={root} owner={owner} />}
        {tab === "Account" && <Account />}
        {tab === "Inbox" && (
          <Inbox project={project} members={members} manager={manager} />
        )}
        {tab === "Analytics" && (
          <div className="panel stack">
            <h2>
              {totals
                .filter((t) => t.status !== "spam")
                .reduce((a, t) => a + t.total, 0)}{" "}
              responses
            </h2>
            <p>Excludes spam, tests and trash</p>
            {totals.map((t) => (
              <div className="row" key={t.status}>
                <b>{t.status}</b>
                <progress
                  className="grow"
                  max={Math.max(...totals.map((t) => t.total))}
                  value={t.total}
                />
                {t.total}
              </div>
            ))}
          </div>
        )}
        {tab === "Members" && (
          <div className="panel stack">
            {owner && (
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const role = new FormData(e.currentTarget).get("role");
                  run(async () => {
                    setLink(
                      (
                        await api<{ link: string }>(root + "/members", "POST", {
                          role,
                        })
                      ).link,
                    );
                    refresh(tick + 1);
                  });
                }}
              >
                <select name="role" aria-label="Invitation role">
                  <option value="viewer">Viewer</option>
                  <option value="operator">Operator</option>
                  <option value="manager">Manager</option>
                </select>
                <button className="primary" disabled={busy}>
                  Create invitation
                </button>
              </form>
            )}
            {invitation && (
              <>
                <CopyRow
                  label="Private invitation · expires in 24 hours"
                  value={invitation}
                />
                <p>
                  Share privately. Anyone with this link can accept the
                  invitation once.
                </p>
              </>
            )}
            {owner && pendingInvites.length > 0 && (
              <>
                <h3>Pending invitations</h3>
                {pendingInvites.map((i) => (
                  <div className="row" key={i.id}>
                    <b>{i.role}</b>
                    <small className="grow">Expires {date(i.expires)}</small>
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (confirm("Revoke this invitation?"))
                          run(async () => {
                            await api(root + "/invitations/" + i.id, "DELETE");
                            setLink("");
                            refresh(tick + 1);
                          });
                      }}
                    >
                      Revoke invitation
                    </button>
                  </div>
                ))}
              </>
            )}
            <h3>Project team</h3>
            {members.map((m) => (
              <div className="row" key={m.id}>
                <span className="avatar">{m.name[0]}</span>
                <b className="grow">{m.name}</b>
                <span className="badge">{m.role}</span>
                {owner && m.role !== "owner" && (
                  <button
                    onClick={() => {
                      if (confirm("Remove project access for " + m.name + "?"))
                        run(async () => {
                          await api(root + "/members/" + m.id, "DELETE");
                          refresh(tick + 1);
                        });
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            {owner && audit.length > 0 && (
              <details>
                <summary>Recent project activity</summary>
                {audit.map((a) => (
                  <p key={a.id}>
                    {a.name} · {a.action.replaceAll("_", " ")} ·{" "}
                    {date(a.created)}
                  </p>
                ))}
              </details>
            )}
          </div>
        )}
        {tab === "Safety Net" && (
          <div className="panel stack">
            <h3>Background processing</h3>
            {health?.last_cron && Date.now() - health.last_cron > 900000 && (
              <p className="error">
                The scheduler has not checked in for over 15 minutes. Inspect
                the Worker before relying on automated tasks.
              </p>
            )}
            <p>
              Last scheduled run ·{" "}
              {health?.last_cron ? date(health.last_cron) : "Not observed"}
            </p>
            <p>
              Queue check ·{" "}
              {health?.probe_received
                ? date(health.probe_received)
                : "Not observed"}
            </p>
            <p>Pending assignments · {health?.pending ?? "Unknown"}</p>
            <p>
              Failed alerts · {health?.failed ?? "Unknown"} · Unconfirmed sends
              · {health?.ambiguous ?? "Unknown"}
            </p>
            <p>
              Recoverable responses · {health?.trash ?? "Unknown"} · Expired
              awaiting purge · {health?.expired ?? "Unknown"}
            </p>
            <hr />
            <Vault key={project.org} project={project} />
            <hr />
            <h3>Data protection</h3>
            <p>
              Removed responses stay in Inbox → Trash for 30 days. Use the Inbox
              export controls for a manual copy of each page. For an encrypted
              installation snapshot, use the recovery tool described in
              OPERATIONS.md. It pauses intake during export.
            </p>
            <p>
              Last export session ended ·{" "}
              {health?.last_kit ? date(health.last_kit) : "Not observed"}.
              Verify the archive on your own device.
            </p>
            <button onClick={() => refresh(tick + 1)}>Refresh</button>
          </div>
        )}
      </main>
      {create && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => choose(false)}
        >
          <div className="row">
            <h2 className="grow">New form</h2>
            <button
              className="icon"
              aria-label="Close"
              onClick={() => choose(false)}
            >
              <X />
            </button>
          </div>
          <p>
            Choose a starting point. Your draft stays private until published.
          </p>
          <div className="templates">
            {Object.entries(templates).map(([name, d]) => (
              <button
                disabled={busy}
                key={name}
                onClick={() =>
                  run(async () => {
                    const { id } = await api<{ id: string }>(
                      root + "/forms",
                      "POST",
                      d,
                    );
                    await editor(id);
                  })
                }
              >
                {d.hosted ? <FileText /> : <Code2 />}
                <b>{name}</b>
                <small>
                  {d.hosted ? d.fields.length + " fields" : "Existing website"}
                </small>
              </button>
            ))}
          </div>
          {err && <p className="error">{err}</p>}
        </dialog>
      )}
    </div>
  );
}
function App() {
  const [mode, set] = useState("loading"),
    [me, user] = useState<Me>(),
    [project, pick] = useState(
      new URLSearchParams(location.search).get("project"),
    ),
    [problem, fail] = useState("");
  useEffect(() => {
    (async () => {
      const status = await api<{ claimed: boolean; staging: boolean }>(
        "/setup/status",
      );
      if (status.staging) document.body.classList.add("sandbox");
      if (!status.claimed) return set("claim");
      if (invite) return set("login");
      const res = await fetch("/api/v1/me");
      if (res.status === 401) return set("login");
      if (!res.ok) throw new Error("Workspace unavailable");
      user((await res.json()) as Me);
    })().catch((e) => fail(message(e)));
  }, []);
  if (problem)
    return (
      <div className="empty">
        <h2>Workspace unavailable</h2>
        <p>{problem}</p>
        <button onClick={() => location.reload()}>Try again</button>
      </div>
    );
  if (me) {
    const p = me.projects.find((p) => p.id === project) || me.projects[0];
    if (!p)
      return (
        <div className="empty">
          <h2>No active project</h2>
          <p>Ask your team for an invitation.</p>
          <button onClick={logout}>Sign out</button>
        </div>
      );
    return <Dashboard key={p.id} me={me} project={p} switchTo={pick} />;
  }
  return mode === "loading" ? (
    <div className="empty">
      <Brand />
      Loading workspace…
    </div>
  ) : (
    <SignIn claim={mode === "claim"} />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
