import "./style.css";
import { lazy, Suspense, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ArrowRight, FileText, CircleCheck, ShieldCheck } from "lucide-react";
import { api, message, logout, type Me } from "./client";
import { Brand } from "./components";
const Dashboard = lazy(() => import("./dashboard"));
// Opening a second private link in the same tab can change only its fragment.
// Start a fresh verification instead of keeping the previous result on screen.
window.addEventListener("hashchange", () => {
  if (
    (location.pathname === "/invite" && location.hash) ||
    (location.pathname === "/setup" && location.hash.startsWith("#verify="))
  ) {
    location.reload();
  }
});
const invite = location.pathname === "/invite" ? location.hash.slice(1) : "";
if (invite) history.replaceState(null, "", "/invite");
const fromSetupLink =
  location.pathname === "/setup" && location.hash.startsWith("#verify=");
let setupProof = fromSetupLink ? location.hash.slice("#verify=".length) : "";
if (fromSetupLink) history.replaceState(null, "", "/setup");

const databases = "https://dash.cloudflare.com/?to=/:account/workers/d1/";
function VerifyOwner({ studio }: { studio?: string }) {
  const [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [manual, showManual] = useState(false);
  async function pasteLink() {
    wait(true);
    fail("");
    try {
      await verify(await navigator.clipboard.readText());
    } catch {
      wait(false);
      showManual(true);
      fail(
        "Clipboard access is unavailable. Paste your private link in the field below.",
      );
    }
  }
  async function verify(value: string) {
    wait(true);
    fail("");
    try {
      const input = value.trim();
      const prefix = location.origin + "/setup#verify=";
      const proof = input.startsWith(prefix)
        ? input.slice(prefix.length)
        : input;
      if (!/^[0-9a-f]{24}$/i.test(proof))
        throw new Error(
          "Use the private setup link for this address or the 24-character backup code.",
        );
      await api("/setup/verify", "POST", { proof });
      location.replace("/setup");
    } catch (e) {
      fail(message(e));
      wait(false);
      showManual(true);
    }
  }
  useEffect(() => {
    if (!fromSetupLink) return;
    const token = setupProof;
    setupProof = "";
    void verify(token);
  }, []);
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!manual || busy) return;
        const field = e.currentTarget.elements.namedItem(
          "proof",
        ) as HTMLInputElement;
        const value = field.value;
        field.value = "";
        void verify(value);
      }}
    >
      <div className="mobile">
        <Brand />
      </div>
      <div className="kicker">
        <ShieldCheck /> FIRST-TIME SETUP
      </div>
      <h2>Connect your workspace</h2>
      <p>
        Use a private Cloudflare link to create the first account. This keeps
        anyone else who visits this address from claiming your workspace.
      </p>
      <a
        className="studio-link"
        href={studio || databases}
        target="_blank"
        rel="noreferrer"
      >
        {studio ? "Open Cloudflare Studio" : "Open Cloudflare D1"}{" "}
        <ArrowRight />
      </a>
      <ol className="setup-steps">
        {!studio && (
          <li>
            Choose this Worker’s database and open <b>Studio</b>.
          </li>
        )}
        <li>
          Open the <code>formnyx_setup</code> table.
        </li>
        <li>
          Open <code>setup_link</code> to continue, or copy it and tap
          <b> Paste and verify</b> here.
        </li>
      </ol>
      <small>
        Keep this link private. It expires in 15 minutes. Refresh this page,
        then Studio, for a new link.
      </small>
      {busy ? (
        <p role="status">Verifying your link…</p>
      ) : manual ? (
        <>
          <label>
            Private link or backup code
            <input
              type="password"
              autoComplete="off"
              name="proof"
              placeholder="Paste from Cloudflare Studio"
              autoFocus
              required
              maxLength={400}
            />
          </label>
          <button className="primary large">
            Continue <ArrowRight />
          </button>
        </>
      ) : (
        <>
          <button type="button" onClick={pasteLink}>
            Paste and verify <ArrowRight />
          </button>
          <button
            className="link"
            type="button"
            onClick={() => showManual(true)}
          >
            Enter manually
          </button>
        </>
      )}
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      {studio && (
        <small>
          Can’t open Studio? Check your Worker’s Bindings → DB, then open the
          matching database in{" "}
          <a href={databases} target="_blank" rel="noreferrer">
            Cloudflare D1
          </a>
          .
        </small>
      )}
    </form>
  );
}
type InviteInfo = {
  project: string;
  role: string;
  expires: number;
  signedIn?: string;
};
function SignIn({
  mode,
  studio,
  info,
}: {
  mode: string;
  studio?: string;
  info?: InviteInfo;
}) {
  const [team, setTeam] = useState(false);
  const ownerLogin = mode === "owner-login" && !team;
  const automatic = mode === "auto";
  const passwordSetup = mode === "password";
  const claim = mode === "claim" || automatic || passwordSetup;
  const invitation = !claim && !!invite;
  const [current, setCurrent] = useState(info?.signedIn);
  const [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [recover, reset] = useState(
      !claim && !invite && location.pathname === "/recover",
    ),
    [join, register] = useState(invitation && !current);
  return (
    <main className="welcome">
      <section className="art">
        <Brand />
        <div className="intro">
          <div className="kicker">Private workspace</div>
          <h1>
            Every response,
            <br />
            <span>in one place.</span>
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
        <small>Self hosted on Cloudflare Workers</small>
      </section>
      <section className="signin">
        {mode === "verify" ? (
          <VerifyOwner studio={studio} />
        ) : (
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              wait(true);
              fail("");
              const data = Object.fromEntries(new FormData(e.currentTarget));
              try {
                if (recover) {
                  if (data.password !== data.confirmPassword)
                    throw new Error("New passwords don’t match.");
                  delete data.confirmPassword;
                  data.proof = String(data.proof).trim();
                  await api("/auth/recover", "POST", data);
                } else if (claim) await api("/setup/claim", "POST", data);
                else if (join) {
                  await api("/auth/join", "POST", { ...data, proof: invite });
                  register(false);
                }
                if (!claim && !current)
                  await api("/auth/login", "POST", {
                    email: data.email,
                    password: data.password,
                  });
                if (invitation) {
                  if (!current) setCurrent(String(data.email));
                  const accepted = await api<{ project: string }>(
                    "/invitations/accept",
                    "POST",
                    { token: invite },
                  );
                  location.replace(
                    "/app?project=" + encodeURIComponent(accepted.project),
                  );
                  return;
                }
                location.replace(
                  !claim && location.pathname === "/app/inbox"
                    ? "/app/inbox" + location.search
                    : "/app",
                );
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
                : invitation
                  ? "Join your team"
                  : recover
                    ? "Reset your password"
                    : "Welcome back"}
            </h2>
            {info ? (
              <div className="invite-info">
                <p>
                  You’re invited to <b>{info.project}</b> as a{" "}
                  <b>{info.role}</b>.
                </p>
                <small>Expires {new Date(info.expires).toLocaleString()}</small>
                <p>
                  {current
                    ? "Signed in as " + current
                    : join
                      ? "Create an account for this Formnyx installation or sign in below."
                      : "Sign in with your existing Formnyx account to join."}
                </p>
              </div>
            ) : passwordSetup ? (
              <p>
                Enter the password you set in Cloudflare when you deployed
                Formnyx. This protects your workspace from being claimed by a
                visitor.
              </p>
            ) : automatic ? (
              <div className="setup-guide">
                <CircleCheck />
                Cloudflare ownership verified
              </div>
            ) : (
              <p>
                {claim
                  ? "Claim this installation with your bootstrap secret and create the owner account."
                  : recover
                    ? ownerLogin
                      ? "Enter the recovery code saved in Account and choose a new password. This signs out all devices."
                      : "Enter your email and the one-time code you saved in Account. Resetting signs out all devices and disconnects backups. Save a new code after signing in."
                    : "Sign in to access your forms and responses."}
              </p>
            )}
            {((claim && !automatic && !passwordSetup) || recover) && (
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
            {((claim && !passwordSetup) || join) && (
              <label>
                Your name
                <input
                  name="name"
                  required
                  maxLength={80}
                  autoComplete="name"
                />
              </label>
            )}
            {!current && (
              <>
                {!passwordSetup && !ownerLogin && (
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
                )}
                <label>
                  {recover
                    ? "New password"
                    : passwordSetup
                      ? "Owner setup password"
                      : claim || join || recover
                        ? "Password (at least 12 characters)"
                        : "Password"}
                  <input
                    type="password"
                    key={recover ? "reset" : "login"}
                    name="password"
                    minLength={12}
                    maxLength={128}
                    required
                    autoComplete={
                      (claim && !passwordSetup) || join || recover
                        ? "new-password"
                        : "current-password"
                    }
                    placeholder={
                      passwordSetup
                        ? "Password from deployment"
                        : claim || join || recover
                          ? "Create a password"
                          : "Enter your password"
                    }
                  />
                </label>
                {recover && (
                  <label>
                    Confirm new password
                    <input
                      type="password"
                      name="confirmPassword"
                      autoComplete="new-password"
                      required
                      minLength={12}
                      maxLength={128}
                    />
                  </label>
                )}
              </>
            )}
            {passwordSetup && (
              <details>
                <summary>Forgot your setup password?</summary>
                <p>
                  Before the first signup, replace OWNER_SETUP_PASSWORD in your
                  Worker’s Settings → Variables and Secrets and deploy the
                  change.
                </p>
              </details>
            )}
            {recover && (
              <details>
                <summary>Don’t have a code?</summary>
                <p>
                  If you’re still signed in on another device, try Account →
                  Create recovery code. Without a saved code or an eligible
                  session, you can’t reset by email or use the deployment
                  password.
                </p>
              </details>
            )}
            {error && (
              <div role="alert" className="error">
                {error}
                {automatic && <a href="/setup">Return to setup</a>}
              </div>
            )}
            <button className="primary large" disabled={busy}>
              {busy
                ? "Please wait…"
                : claim
                  ? "Create workspace"
                  : invitation
                    ? current
                      ? "Accept invitation"
                      : join
                        ? "Create account and join"
                        : "Sign in and join"
                    : recover
                      ? "Reset and sign in"
                      : "Sign in"}
              <ArrowRight />
            </button>
            {mode === "owner-login" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setTeam(!team);
                  fail("");
                }}
              >
                {team ? "Sign in as owner" : "Sign in with a team email"}
              </button>
            )}
            {!claim && !invite && (
              <button
                type="button"
                onClick={() => {
                  fail("");
                  history.replaceState(
                    null,
                    "",
                    recover ? "/login" : "/recover",
                  );
                  reset(!recover);
                }}
              >
                {recover ? "Back to sign in" : "Forgot password?"}
              </button>
            )}
            {invitation && (
              <button
                type="button"
                onClick={() => {
                  fail("");
                  if (current) setCurrent(undefined);
                  else register(!join);
                }}
              >
                {current
                  ? "Use another account"
                  : join
                    ? "I already have an account"
                    : "Create an account"}
              </button>
            )}
          </form>
        )}
      </section>
    </main>
  );
}
function App() {
  const [mode, set] = useState("loading"),
    [studio, setStudio] = useState<string>(),
    [me, user] = useState<Me>(),
    [info, showInvite] = useState<InviteInfo>(),
    [project, pick] = useState(
      new URLSearchParams(location.search).get("project"),
    ),
    [problem, fail] = useState("");
  useEffect(() => {
    (async () => {
      const status = await api<{
        claimed: boolean;
        accessSetup?: "member" | "owner";
        staging: boolean;
        ownerCode?: boolean;
        passwordSetup?: boolean;
        passwordOnly?: boolean;
        invalidPasswordConfig?: boolean;
        verified?: boolean;
        studio?: string;
      }>("/setup/status");
      if (status.staging) document.body.classList.add("sandbox");
      if (status.accessSetup) return set("access-" + status.accessSetup);
      if (!status.claimed) {
        if (status.invalidPasswordConfig)
          throw new Error(
            "In Cloudflare, open this Worker’s Settings → Variables and Secrets. Replace OWNER_SETUP_PASSWORD with a unique password of 12–128 characters, deploy the change and try again.",
          );
        if (status.passwordSetup) return set("password");
        setStudio(status.studio);
        return set(
          !status.ownerCode ? "claim" : status.verified ? "auto" : "verify",
        );
      }
      if (location.pathname === "/invite" && !invite)
        throw new Error(
          "Open the complete private invitation link you received.",
        );
      const res = await fetch("/api/v1/me");
      if (invite) {
        const details = await api<InviteInfo>("/invitations/preview", "POST", {
          token: invite,
        });
        if (res.ok)
          details.signedIn = ((await res.json()) as { email: string }).email;
        showInvite(details);
        return set("login");
      }
      if (res.status === 401)
        return set(status.passwordOnly ? "owner-login" : "login");
      if (!res.ok) throw new Error("Workspace unavailable");
      user((await res.json()) as Me);
    })().catch((e) => fail(message(e)));
  }, []);
  useEffect(() => {
    function restoreProject() {
      pick(new URLSearchParams(location.search).get("project"));
    }
    window.addEventListener("popstate", restoreProject);
    return () => window.removeEventListener("popstate", restoreProject);
  }, []);
  if (problem)
    return (
      <div className="empty">
        <h2>
          {location.pathname === "/invite"
            ? "Invitation unavailable"
            : "Workspace unavailable"}
        </h2>
        <p>{problem}</p>
        {location.pathname === "/invite" ? (
          <a href="/app">Go to workspace</a>
        ) : (
          <button onClick={() => location.reload()}>Try again</button>
        )}
      </div>
    );
  if (mode === "access-owner" || mode === "access-member")
    return (
      <main className="empty">
        <Brand />
        <h1>
          {mode === "access-owner"
            ? "Create your workspace"
            : "Connect your account"}
        </h1>
        <p>
          Cloudflare verified your identity. Continue on {location.host} without
          creating another password.
        </p>
        <button
          className="primary"
          onClick={async (e) => {
            e.currentTarget.disabled = true;
            try {
              await api("/access/register", "POST", {});
              location.reload();
            } catch (error) {
              fail(message(error));
            }
          }}
        >
          Continue with Cloudflare
        </button>
      </main>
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
    return (
      <Suspense
        fallback={
          <div className="empty" role="status">
            <Brand />
            Loading workspace…
          </div>
        }
      >
        <Dashboard
          key={p.id}
          me={me}
          project={p}
          switchTo={(id) => {
            history.replaceState(
              null,
              "",
              "/app?project=" + encodeURIComponent(id),
            );
            pick(id);
          }}
        />
      </Suspense>
    );
  }
  return mode === "loading" ? (
    <div className="empty">
      <Brand />
      Loading workspace…
    </div>
  ) : (
    <SignIn mode={mode} studio={studio} info={info} />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
