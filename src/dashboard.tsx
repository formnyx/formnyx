import { Usage } from "./usage";
import { Gauge } from "lucide-react";
import { Updates } from "./updates";
import { Setup } from "./setup";
import "./theme.css";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Button } from "@astryxdesign/core/Button";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { NewWorkspace, QuickFind, FormLibrary } from "./workspace";
import {
  BellRing,
  Building2,
  BookOpen,
  ChevronRight,
  Search,
} from "lucide-react";
import { Notifications } from "./notifications";
import { ConfirmSession } from "./confirm-session";
import { Account } from "./account";
import { Vault } from "./vault";
import { lazy, Suspense, useState, useEffect } from "react";
import {
  Layers,
  Inbox as InboxIcon,
  Users,
  Activity,
  Plus,
  Sparkles,
  LogOut,
  BarChart3,
  ArrowUpRight,
  ShieldCheck,
} from "lucide-react";
import {
  api,
  projectRows,
  message,
  date,
  type FormRow,
  type Me,
  type Member,
  type FormDetail,
  type Project,
} from "./client";
import { Brand, CopyRow } from "./components";
import { logout } from "./client";
import { Inbox } from "./inbox";

const Gallery = lazy(() => import("./gallery"));
const Studio = lazy(() => import("./studio"));
export default function Workspace(props: {
  me: Me;
  project: Project;
  switchTo: (id: string) => void;
}) {
  return (
    <Theme theme={neutralTheme} mode="light">
      <Dashboard {...props} />
    </Theme>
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
  const shortcutLabel = /Mac/.test(navigator.platform) ? "⌘K" : "Ctrl K";
  const [showSearch, setSearch] = useState(false);
  const [workspace, createWorkspace] = useState<
    "organization" | "project" | null
  >(null);
  const pages = [
    "Forms",
    "Analytics",
    "Inbox",
    "Account",
    ...(["owner", "manager"].includes(project.role)
      ? ["Setup Center", "Members", "Alerts"]
      : []),
    ...(me.owner ? ["Usage", "Safety Net", "Updates"] : []),
  ];
  const slug = (page: string) =>
    page === "Setup Center" ? "setup" : page.toLowerCase().replace(" ", "-");
  const current = () =>
    pages.find((p) => location.pathname === "/app/" + slug(p)) ?? "Forms";
  function open(page: string) {
    if (page !== tab) {
      window.history.pushState(
        null,
        "",
        "/app/" + slug(page) + "?project=" + encodeURIComponent(project.id),
      );
      setTab(page);
    }
  }
  useEffect(() => {
    function back() {
      setTab(current());
      edit(undefined);
    }
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  const [tab, setTab] = useState(current),
    [views, showViews] = useState<{ name: string; views: number }[]>([]),
    [trends, compare] = useState<
      { name: string; form: string; current: number; previous: number }[]
    >([]),
    [rows, forms] = useState<FormRow[]>([]),
    [members, people] = useState<Member[]>([]),
    [editing, edit] = useState<FormDetail>(),
    [create, choose] = useState<boolean | "ai">(false),
    [err, error] = useState(""),
    [tick, refresh] = useState(0),
    [busy, wait] = useState(false),
    [pendingInvites, pending] = useState<
      { id: string; role: string; expires: number }[]
    >([]),
    [older, cursor] = useState<string | null>(null),
    [audit, events] = useState<
      {
        id: number;
        name: string | null;
        actor: string | null;
        target: string | null;
        action: string;
        created: number;
      }[]
    >([]),
    [invitation, setLink] = useState<{
      id: string;
      role: string;
      link: string;
    }>(),
    [inviteRole, changeRole] = useState("viewer"),
    [totals, count] = useState<{ status: string; total: number }[]>([]),
    [health, report] = useState<{
      oldest_due: number | null;
      oldest_purge: number | null;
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
      if (tab === "Forms" || tab === "Inbox")
        forms(await projectRows<FormRow>(root + "/forms"));
      if (
        project.role !== "viewer" &&
        ["Forms", "Inbox", "Members"].includes(tab)
      )
        people((await api<{ items: Member[] }>(root + "/members")).items);
      if (tab === "Members" && owner) {
        const active = await projectRows<(typeof pendingInvites)[number]>(
          root + "/invitations",
        );
        pending(active);
        setLink((current) =>
          active.some((i) => i.id === current?.id) ? current : undefined,
        );
        const page = await api<{
          items: typeof audit;
          nextCursor: string | null;
        }>(root + "/audit");
        events(page.items);
        cursor(page.nextCursor);
      }
      if (tab === "Analytics") {
        showViews([]);
        const metrics = await api<{ items?: typeof views }>(
          root + "/views",
        ).catch(() => ({ items: [] }));
        showViews(metrics.items ?? []);
        compare((await api<{ items: typeof trends }>(root + "/trends")).items);
        count(
          (
            await api<{ items: { status: string; total: number }[] }>(
              root + "/analytics",
            )
          ).items,
        );
      }
      if (tab === "Safety Net" && me.owner)
        report(await api("/settings/health"));
    });
  }, [tick, tab]);
  const editor = (id: string) =>
    run(async () => {
      edit(await api<FormDetail>("/forms/" + id));
      choose(false);
    });
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k" &&
        !editing &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        setSearch(true);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [editing]);
  if (editing)
    return (
      <Studio
        initial={editing}
        alertRoot={owner ? root : undefined}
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
          { name: "Alerts", icon: BellRing },
          { name: "Setup Center", icon: ShieldCheck },
        ]
      : []),
    ...(me.owner
      ? [
          { name: "Usage", icon: Gauge },
          { name: "Safety Net", icon: Activity },
          { name: "Updates", icon: ArrowUpRight },
        ]
      : []),
    { name: "Account", icon: ShieldCheck },
  ];
  return (
    <div className="shell">
      <a className="skip" href="#workspace">
        Skip to content
      </a>
      <aside className="sidebar">
        <Brand />
        <div className="work">
          <label>
            <span className="kicker">Workspace</span>
            <select
              aria-label="Workspace"
              value={project.id}
              onChange={(e) => switchTo(e.target.value)}
            >
              {me.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {me.projects.length === 1
                    ? p.name
                    : p.organization + " / " + p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button
          className="jump"
          aria-keyshortcuts="Control+K Meta+K"
          onClick={() => setSearch(true)}
        >
          <Search />
          <span className="grow">Quick search</span>
          <kbd>{shortcutLabel}</kbd>
        </button>
        <select
          className="mobile-nav"
          aria-label="Go to page"
          value={tab}
          onChange={(e) => open(e.target.value)}
        >
          {nav.map((item) => (
            <option key={item.name}>{item.name}</option>
          ))}
        </select>
        <nav aria-label="Workspace pages">
          {nav.map((n) => (
            <div key={n.name}>
              {(n.name === "Forms" ||
                n.name === "Members" ||
                n.name === "Account") && (
                <div className="kicker">
                  {n.name === "Forms"
                    ? "Project"
                    : n.name === "Members"
                      ? "Management"
                      : "Personal"}
                </div>
              )}
              <button
                aria-current={tab === n.name ? "page" : undefined}
                className={tab === n.name ? "selected" : ""}
                onClick={() => open(n.name)}
              >
                <n.icon />
                {n.name}
              </button>
            </div>
          ))}
        </nav>
        {me.owner && (
          <div className="actions">
            <button onClick={() => createWorkspace("project")}>
              <Plus />
              New project
            </button>
            <button onClick={() => createWorkspace("organization")}>
              <Plus />
              New organization
            </button>
          </div>
        )}
        <div className="profile">
          <Avatar name={me.name} size="sm" tooltip={false} />
          <div className="grow">
            <b>{me.name}</b>
            <small>{project.role}</small>
          </div>
          <button className="icon" aria-label="Sign out" onClick={logout}>
            <LogOut />
          </button>
        </div>
      </aside>
      <main className="dashboard" id="workspace" tabIndex={-1}>
        <div className="crumb">
          <Building2 />
          <span>{project.organization}</span>
          <ChevronRight />
          <span>{project.name}</span>
          <ChevronRight />
          <b>{tab}</b>
          <span className="grow" />
          <a
            href="https://github.com/formnyx/formnyx/blob/main/docs/usage.md"
            rel="noreferrer"
            target="_blank"
          >
            <BookOpen />
            Docs
            <ArrowUpRight />
          </a>
        </div>
        {!me.access && <ConfirmSession email={me.email} />}
        <div className="screen" key={tab}>
          <header>
            <div className="grow">
              <h1>{tab}</h1>
              <p>
                {
                  (
                    {
                      "Setup Center":
                        "Check this project and see how to resolve issues.",
                      Forms: "Create, publish and connect your forms.",
                      Inbox: "Review responses and follow up with your team.",
                      Analytics: "Response activity over the last 30 days.",
                      Members: owner
                        ? "Invite teammates to this project. They don’t need Cloudflare or GitHub access for a standard installation."
                        : "Only project owners can invite or remove members.",
                      Alerts:
                        "Set up notifications and check delivery history.",
                      Account: "Protect access and manage your sessions.",
                      Usage:
                        "Track this installation and shared Cloudflare allowances.",
                      Updates:
                        "Keep this installation on the latest stable release.",
                      "Safety Net": "Check the health of your installation.",
                    } as Record<string, string>
                  )[tab]
                }
              </p>
            </div>
            {manager && tab === "Forms" && (
              <div className="row" style={{ flexWrap: "wrap" }}>
                <button onClick={() => choose("ai")}>
                  <Sparkles size={17} /> Build with AI
                </button>
                <Button
                  variant="primary"
                  className="cta"
                  label="New form"
                  icon={<Plus />}
                  onClick={() => choose(true)}
                />
              </div>
            )}
          </header>
          {err && (
            <p role="alert" className="error">
              {err}
            </p>
          )}
          {tab === "Forms" && (
            <FormLibrary
              rows={rows}
              manager={manager}
              busy={busy}
              create={() => choose(true)}
              edit={editor}
            />
          )}
          {tab === "Setup Center" && manager && (
            <Setup root={root} open={open} owner={me.owner} />
          )}{" "}
          {tab === "Alerts" && (
            <Notifications key={root} root={root} owner={owner} />
          )}
          {tab === "Account" &&
            (me.access ? (
              <section className="panel stack">
                <h2>Cloudflare Access</h2>
                <p>
                  Your administrator manages sign-in. Sign out and authenticate
                  again before sensitive changes.
                </p>
                <button onClick={logout}>End Access session</button>
              </section>
            ) : (
              <Account />
            ))}
          {tab === "Inbox" && (
            <Inbox
              key={project.id}
              user={me.user}
              forms={rows}
              project={project}
              members={members}
              manager={manager}
            />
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
              {!busy && !totals.length && (
                <p>Publish a form to start collecting responses.</p>
              )}
              {views.length > 0 && (
                <section>
                  <h3>Hosted and embedded page requests</h3>
                  <p>
                    Last 30 UTC dates · Includes reloads and bots. Direct
                    endpoint submissions are separate.
                  </p>
                  {views.map((item, i) => (
                    <div className="row" key={i}>
                      <span className="grow">{item.name}</span>
                      <strong>{item.views}</strong>
                    </div>
                  ))}
                </section>
              )}
              {trends.length > 0 && (
                <>
                  <h3>Responses by form</h3>
                  <p>
                    Last 30 days compared with the previous 30 days. Counts
                    exclude tests, trash and spam.
                  </p>
                  {trends.map((t) => (
                    <div className="row" key={t.form}>
                      <b className="grow">{t.name}</b>
                      <strong>{t.current}</strong>
                      <small>Previously {t.previous}</small>
                    </div>
                  ))}
                  <h3>By status</h3>
                </>
              )}
              {totals.map((t) => (
                <div className="row" key={t.status}>
                  <b>{t.status}</b>
                  <div className="grow">
                    <ProgressBar
                      label={t.status}
                      isLabelHidden
                      hasValueLabel={false}
                      max={Math.max(1, ...totals.map((item) => item.total))}
                      value={t.total}
                    />
                  </div>
                  {t.total}
                </div>
              ))}
            </div>
          )}
          {tab === "Members" && (
            <div className="panel stack">
              {owner && (
                <section className="invite-panel stack">
                  <h3>Invite a teammate</h3>
                  {me.access && (
                    <p>
                      First add the teammate to the Cloudflare Access policy and
                      map their identity in FORMNYX_ACCESS. This link grants
                      only the selected project role.
                    </p>
                  )}
                  <details>
                    <summary>Client handover checklist</summary>
                    <ol>
                      <li>
                        Confirm the client controls the domain and the
                        installation recovery keys.
                      </li>
                      <li>
                        Test the public endpoint and sender from a signed-out
                        browser.
                      </li>
                      <li>
                        Grant the minimum role, then verify that other projects
                        are hidden.
                      </li>
                      <li>
                        Verify an encrypted backup and revoke temporary
                        invitations.
                      </li>
                    </ol>
                    <p>Installation address · {location.origin}</p>
                    <p>Project ID · {project.id}</p>
                  </details>
                  <div className="invite-controls">
                    <label>
                      Project role
                      <select
                        aria-label="Invitation role"
                        value={inviteRole}
                        onChange={(e) => changeRole(e.target.value)}
                      >
                        <option value="viewer">Viewer</option>
                        <option value="operator">Operator</option>
                        <option value="manager">Manager</option>
                      </select>
                    </label>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          setLink(
                            await api<{
                              id: string;
                              role: string;
                              link: string;
                            }>(root + "/members", "POST", { role: inviteRole }),
                          );
                          refresh(tick + 1);
                        })
                      }
                    >
                      Create invite link
                    </button>
                  </div>
                  <p aria-live="polite">
                    {inviteRole === "viewer"
                      ? "Viewers can read live responses, including personal details."
                      : inviteRole === "operator"
                        ? "Operators can read and manage responses, assign work and add notes."
                        : "Managers can edit forms, publish changes and export responses."}
                  </p>
                  <small>
                    Share the link privately. Anyone with it can join once
                    within 24 hours. No email is sent automatically.
                  </small>
                  {invitation && (
                    <div className="invite-result" role="status">
                      <CopyRow
                        key={invitation.id}
                        label={`Private ${invitation.role} link`}
                        value={invitation.link}
                      />
                      <small>
                        Link {invitation.id.slice(0, 8)}. Copy now and send it
                        to one person. If you lose the link, revoke it and
                        create another.
                      </small>
                    </div>
                  )}
                </section>
              )}
              <div className="row">
                <h3 className="grow">Project team</h3>
                <button disabled={busy} onClick={() => refresh(tick + 1)}>
                  Refresh team
                </button>
              </div>
              {owner && pendingInvites.length > 0 && (
                <>
                  <h3>Pending invitations ({pendingInvites.length})</h3>
                  {pendingInvites.map((i) => (
                    <div className="row" key={i.id}>
                      <b>
                        {i.role}
                        {invitation?.id === i.id ? " · Just created" : ""}
                      </b>
                      <small className="grow">
                        Link {i.id.slice(0, 8)} · Expires {date(i.expires)}
                      </small>
                      <button
                        disabled={busy}
                        onClick={() => {
                          if (confirm("Revoke this invitation?"))
                            run(async () => {
                              await api(
                                root + "/invitations/" + i.id,
                                "DELETE",
                              );
                              if (invitation?.id === i.id) setLink(undefined);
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
              {members.map((m) => (
                <div className="row" key={m.id}>
                  <Avatar name={m.name} size="sm" tooltip={false} />
                  <b className="grow">{m.name}</b>
                  <span className="badge">{m.role}</span>
                  {owner && m.role !== "owner" && (
                    <button
                      onClick={() => {
                        if (
                          confirm("Remove project access for " + m.name + "?")
                        )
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
                  <p>
                    Download project activity, including member names and
                    resource identifiers. Keep this file private.
                  </p>
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const records: typeof audit = [];
                        let cursor: string | null = null;
                        do {
                          const page: {
                            items: typeof audit;
                            nextCursor: string | null;
                          } = await api(
                            root +
                              "/audit" +
                              (cursor
                                ? "?cursor=" + encodeURIComponent(cursor)
                                : ""),
                          );
                          records.push(...page.items);
                          if (records.length > 10000)
                            throw Error(
                              "This history exceeds 10,000 events. No partial file was downloaded.",
                            );
                          cursor = page.nextCursor;
                        } while (cursor);
                        const link = document.createElement("a");
                        link.download = "formnyx-activity.json";
                        link.href = URL.createObjectURL(
                          new Blob(
                            [
                              JSON.stringify({
                                project: project.id,
                                events: records,
                              }),
                            ],
                            { type: "application/json" },
                          ),
                        );
                        link.click();
                        setTimeout(() => URL.revokeObjectURL(link.href), 3000);
                      })
                    }
                  >
                    Export activity JSON
                  </button>
                  {audit.map((a) => (
                    <p key={a.id}>
                      {a.name || "System or former member"} ·{" "}
                      {a.action.replaceAll("_", " ")} · {date(a.created)}
                    </p>
                  ))}
                  {older && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const next = await api<{
                            items: typeof audit;
                            nextCursor: string | null;
                          }>(
                            root + "/audit?cursor=" + encodeURIComponent(older),
                          );
                          events([...audit, ...next.items]);
                          cursor(next.nextCursor);
                        })
                      }
                    >
                      Older activity
                    </button>
                  )}
                </details>
              )}
            </div>
          )}
          {tab === "Usage" && me.owner && <Usage />}
          {tab === "Updates" && me.owner && <Updates />}
          {tab === "Safety Net" && (
            <div className="panel stack">
              <h3>Background processing</h3>
              {health?.oldest_due &&
                health.oldest_due < Date.now() - 900000 && (
                  <p role="alert">
                    Alert overdue since {date(health.oldest_due)}. Check the
                    queue consumer.
                  </p>
                )}
              {health?.oldest_purge && (
                <p>Oldest pending purge · {date(health.oldest_purge)}</p>
              )}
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
                Failed alerts · {health?.failed ?? "Unknown"} · Unconfirmed
                sends · {health?.ambiguous ?? "Unknown"}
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
                Removed responses stay in Inbox → Trash for 30 days. Use the
                Inbox export controls for a copy of all matching responses. For
                an encrypted installation snapshot, use the recovery tool
                described in OPERATIONS.md. It pauses intake during export.
              </p>
              <p>
                Last export session ended ·{" "}
                {health?.last_kit ? date(health.last_kit) : "Not observed"}.
                Verify the archive on your own device.
              </p>
              <button onClick={() => refresh(tick + 1)}>Refresh</button>
            </div>
          )}
        </div>
      </main>
      {showSearch && (
        <QuickFind
          rows={manager ? rows : []}
          nav={nav}
          close={() => setSearch(false)}
          navigate={open}
          edit={editor}
        />
      )}
      {workspace && (
        <NewWorkspace
          org={workspace === "organization"}
          projectOrg={project.org}
          close={() => createWorkspace(null)}
        />
      )}
      {create && (
        <Suspense fallback={<p role="status">Loading templates…</p>}>
          <Gallery
            startAI={create === "ai"}
            key={root}
            root={root}
            busy={busy}
            error={err}
            close={() => choose(false)}
            create={(d) =>
              run(async () => {
                const { id } = await api<{ id: string }>(
                  root + "/forms",
                  "POST",
                  d,
                );
                await editor(id);
              })
            }
          />
        </Suspense>
      )}
    </div>
  );
}
