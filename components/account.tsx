import { useState } from "react";
import {
  Plus,
  Users,
  LogOut,
  ArrowRight,
  Terminal,
  Eye,
  EyeOff,
  Box,
  LoaderCircle,
  Activity,
  RotateCw,
  LayoutDashboard,
} from "lucide-react";
import { Logo, Modal, CopyButton, type Mutate } from "./ui";
import type { Dashboard } from "@/lib/types";
import { Quickstart } from "./onboarding";
import "./onboarding.css";

function TraceIllustration() {
  const spans = [
    { name: "POST /checkout", start: 0, duration: 284, color: "#a485ff" },
    { name: "Verify session", start: 10, duration: 32, color: "#6db7ff" },
    { name: "Fetch inventory", start: 48, duration: 71, color: "#41d6b0" },
    { name: "INSERT order", start: 127, duration: 143, color: "#ffb870" },
  ];
  return (
    <div className="access-trace" aria-hidden="true">
      <div className="hrow">
        <b className="row">
          <Activity size={16} /> Request trace
        </b>
        <span>Example</span>
      </div>
      {spans.map(({ name, start, duration, color }) => (
        <div className="access-span" key={name}>
          <span>{name}</span>
          <div>
            <i
              style={{
                marginLeft: (start / 284) * 100 + "%",
                width: (duration / 284) * 100 + "%",
                backgroundColor: color,
              }}
            />
          </div>
          <span>{duration}ms</span>
        </div>
      ))}
    </div>
  );
}
export function Auth({ login, invite }: { login: Mutate; invite: boolean }) {
  const [pending, setPending] = useState(false);
  const [register, setRegister] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const title = register ? "Create an account" : "Sign in to Relay";
  return (
    <main className="access">
      <div className="access-frame">
        <div className="access-story">
          <Logo />
          <div className="access-copy">
            <div>
              See where requests <span>slow down.</span>
            </div>
            <p>
              Track errors, inspect request traces, and compare releases across
              your environments.
            </p>
          </div>
          <TraceIllustration />
        </div>
        <form
          className="access-form stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (pending) return;
            const form = new FormData(e.currentTarget);
            setPending(true);
            setError("");
            try {
              await login({
                action: "login",
                name: String(form.get("name")).trim(),
                password: String(form.get("password")),
                register,
              });
            } catch (reason) {
              setError(
                reason instanceof Error
                  ? reason.message
                  : "Could not reach Relay. Please try again.",
              );
            } finally {
              setPending(false);
            }
          }}
        >
          <div>
            <h1>{title}</h1>
            <p>
              {invite
                ? "Continue to accept your team invitation."
                : register
                  ? "Start with a personal workspace and your first project."
                  : "Access your workspace and projects."}
            </p>
          </div>
          <label>
            Username
            <input
              name="name"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="Your username"
              minLength={2}
              maxLength={64}
              required
            />
          </label>
          <div>
            <label htmlFor="access-password">Password</label>
            <div className="access-password">
              <input
                key={String(register)}
                id="access-password"
                name="password"
                autoComplete={register ? "new-password" : "current-password"}
                type={visible ? "text" : "password"}
                minLength={10}
                maxLength={256}
                required
                placeholder={
                  register ? "At least 10 characters" : "Your password"
                }
              />
              <button
                type="button"
                className="icon"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </div>
          {error && (
            <span className="red" role="alert">
              {error}
            </span>
          )}
          <button type="submit" className="btn primary" disabled={pending}>
            {pending ? (
              <>
                <LoaderCircle className="spin" />
                Please wait…
              </>
            ) : (
              <>
                {register ? "Create account" : "Sign in"}
                <ArrowRight />
              </>
            )}
          </button>
          {!invite && (
            <a className="btn access-demo" href="/demo">
              <LayoutDashboard />
              Explore demo
            </a>
          )}
          <div className="access-switch">
            {register ? "Already have an account?" : "New to Relay?"}{" "}
            <button
              type="button"
              className="link"
              disabled={pending}
              onClick={() => {
                setRegister(!register);
                setVisible(false);
                setError("");
              }}
            >
              {register ? "Sign in" : "Create account"}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}

export function Create({
  kind,
  workspaceId,
  mutate,
  close,
}: {
  kind: string;
  workspaceId: string;
  mutate: Mutate;
  close: () => void;
}) {
  const [busy, set] = useState(false);
  return (
    <Modal title={"New " + kind} close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          set(true);
          const name = String(new FormData(e.currentTarget).get("name")).trim();
          try {
            await mutate(
              kind === "project"
                ? { action: "createProject", workspaceId, name }
                : { action: "createWorkspace", name },
            );
            close();
          } catch {
          } finally {
            set(false);
          }
        }}
      >
        <label>
          {kind === "project" ? "Project" : "Workspace"} name
          <input
            autoFocus
            required
            name="name"
            placeholder={kind === "project" ? "checkout-api" : "Acme Inc."}
            maxLength={80}
            pattern=".*\S.*"
          />
        </label>
        <div className="actions">
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            Create {kind}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function RotateKey({
  project,
  mutate,
}: {
  project: Dashboard["project"];
  mutate: Mutate;
}) {
  const [confirming, confirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [previousKey, setPreviousKey] = useState("");
  const close = () => {
    if (!pending) confirm(false);
  };
  return (
    <>
      <button
        type="button"
        className="btn"
        onClick={() => {
          setError("");
          confirm(true);
        }}
      >
        <RotateCw />
        Rotate key
      </button>
      {previousKey && previousKey !== project.key && (
        <span role="status" className="green">
          Key rotated. Update your SDK configuration.
        </span>
      )}
      {confirming && (
        <Modal title="Rotate project key?" close={close}>
          <div className="stack">
            <p>
              Relay will immediately stop accepting events sent with the current
              key for <strong>{project.name}</strong>. Update every client to
              use the new key. Existing events will stay available.
            </p>
            {error && (
              <span role="alert" className="red">
                {error}
              </span>
            )}
            <div className="actions">
              <button className="btn" disabled={pending} onClick={close}>
                Cancel
              </button>
              <button
                className="btn primary"
                disabled={pending}
                onClick={async () => {
                  setPending(true);
                  try {
                    await mutate({
                      action: "rotateProjectKey",
                      projectId: project.id,
                    });
                    setPreviousKey(project.key);
                    confirm(false);
                  } catch (e) {
                    setError(
                      e instanceof Error ? e.message : "Key rotation failed.",
                    );
                  } finally {
                    setPending(false);
                  }
                }}
              >
                {pending ? "Rotating…" : "Rotate project key"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

export function Account({
  data,
  docs,
  mutate,
  open,
  refresh,
  overview,
}: {
  data: Dashboard;
  docs: boolean;
  mutate: Mutate;
  open: (s: string) => void;
  refresh?: () => void;
  overview?: () => void;
}) {
  const [url, set] = useState("");
  const ws = data.workspaces.find((w) => w.id === data.project.workspaceId)!;

  const [inviting, setInviting] = useState(false);
  if (docs)
    return <Quickstart data={data} refresh={refresh} overview={overview} />;
  return (
    <div className="stack project-config">
      <section className="panel padded stack">
        <div className="hrow wrap">
          <h2 className="row">
            <Box />
            <span className="truncate">{data.project.name}</span>
            {data.project.demo && <span className="pill">Demo project</span>}
          </h2>
          <button className="btn" onClick={() => open("project")}>
            <Plus /> New project
          </button>
        </div>
        <div>
          <small>Project key</small>
          <div className="config-value row wrap">
            <code>{data.project.key}</code>
            <CopyButton label="Copy key" value={data.project.key} />
            {ws.role === "owner" && !data.project.demo && (
              <RotateKey project={data.project} mutate={mutate} />
            )}
          </div>
          <p>
            The SDK uses this key to send events. It cannot read dashboard data.
          </p>
        </div>
        {data.project.demo && (
          <p>
            This project includes simulated traffic alongside incoming events.
            Create a separate project to see only your own traffic.
          </p>
        )}
        <button className="link" onClick={() => open("Documentation")}>
          <Terminal /> Connect your application <ArrowRight />
        </button>
      </section>
      <section className="panel padded stack">
        <div className="hrow wrap">
          <h2 className="row">
            <Users /> <span className="truncate">{ws.name}</span> · Team
          </h2>
          {ws.role === "owner" && (
            <button
              className="btn"
              disabled={inviting}
              onClick={async () => {
                setInviting(true);
                try {
                  const { token } = await mutate({
                    action: "invite",
                    workspaceId: ws.id,
                  });
                  if (token)
                    set(
                      location.origin + "/?invite=" + encodeURIComponent(token),
                    );
                } catch {
                } finally {
                  setInviting(false);
                }
              }}
            >
              <Plus />
              Create invite link
            </button>
          )}
        </div>
        {url && (
          <div>
            <div className="row config-value">
              <input
                aria-label="Invite link"
                readOnly
                value={url}
                onFocus={(e) => e.target.select()}
              />
              <CopyButton label="Copy link" value={url} />
            </div>
            <p>
              Share this link privately. It grants access to all projects in
              this workspace and expires after one use or seven days.
            </p>
          </div>
        )}
        <div>
          {data.members.map((m) => (
            <div key={m.name} className="hrow config-member">
              <div className="row">
                <span>{m.name.slice(0, 1).toUpperCase()}</span>
                <b className="truncate">{m.name}</b>
                {m.name === data.user.name && (
                  <span className="muted">(you)</span>
                )}
              </div>
              <span className="muted">{m.role}</span>
            </div>
          ))}
        </div>
      </section>
      {!data.user.guest && (
        <ProfileSettings name={data.user.name} mutate={mutate} />
      )}
      <div className="hrow wrap">
        <button className="btn" onClick={() => open("workspace")}>
          <Plus />
          New workspace
        </button>
        <button
          className="btn"
          onClick={() => mutate({ action: "logout" }).catch(() => {})}
        >
          <LogOut />
          Sign out
        </button>
      </div>
    </div>
  );
}

function ProfileSettings({ name, mutate }: { name: string; mutate: Mutate }) {
  const [mode, setMode] = useState<"change" | "delete" | null>(null);
  const [error, fail] = useState(""),
    [busy, pending] = useState(false),
    [changed, confirm] = useState(false);
  const removing = mode === "delete";
  const close = () => {
    if (!busy) setMode(null);
  };
  const show = (mode: "change" | "delete") => {
    fail("");
    confirm(false);
    setMode(mode);
  };
  return (
    <section className="panel stack padded">
      <h2 className="row">
        <Users /> Account · {name}
      </h2>
      <div className="hrow wrap">
        <button className="btn" onClick={() => show("change")}>
          Change password
        </button>
        <button className="red" onClick={() => show("delete")}>
          Delete account
        </button>
      </div>
      {changed && (
        <span className="green" role="status">
          Password updated. Other sessions have been signed out.
        </span>
      )}
      {mode && (
        <Modal
          title={removing ? "Delete your account?" : "Change password"}
          close={close}
        >
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              const values = new FormData(e.currentTarget);
              const password = String(values.get("current"));
              const newPassword = String(values.get("next"));
              if (!removing && newPassword !== values.get("confirm")) {
                fail("The new passwords do not match.");
                return;
              }
              pending(true);
              fail("");
              try {
                await mutate(
                  removing
                    ? { action: "deleteOwnAccount", password }
                    : { action: "changePassword", password, newPassword },
                );
                setMode(null);
                confirm(!removing);
              } catch (e) {
                fail(e instanceof Error ? e.message : "Please try again.");
              } finally {
                pending(false);
              }
            }}
          >
            <input hidden readOnly autoComplete="username" value={name} />
            <p>
              {removing
                ? "This permanently deletes your personal workspaces, projects, events and incident history. You’ll leave any teams you joined. Deletion is blocked if you own a workspace with other members."
                : "Use at least 10 characters. All other sessions will be signed out."}
            </p>
            <label>
              Current password
              <input
                name="current"
                type="password"
                autoComplete="current-password"
                required
                maxLength={256}
                minLength={10}
              />
            </label>
            {removing ? (
              <label className="row">
                <input required type="checkbox" />I understand that this cannot
                be undone.
              </label>
            ) : (
              <>
                <label>
                  New password
                  <input
                    name="next"
                    type="password"
                    autoComplete="new-password"
                    required
                    maxLength={256}
                    minLength={10}
                  />
                </label>
                <label>
                  Repeat new password
                  <input
                    name="confirm"
                    type="password"
                    autoComplete="new-password"
                    required
                    maxLength={256}
                    minLength={10}
                  />
                </label>
              </>
            )}
            {error && (
              <p className="red" role="alert">
                {error}
              </p>
            )}
            <div className="actions">
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={close}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={removing ? "btn ops-danger" : "btn primary"}
                disabled={busy}
              >
                {busy
                  ? "Saving…"
                  : removing
                    ? "Delete account"
                    : "Save password"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
