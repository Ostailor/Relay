"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Bell,
  BookOpen,
  Box,
  Check,
  ChevronDown,
  ChevronsUpDown,
  CircleAlert,
  Clock3,
  Command,
  Globe2,
  Layers,
  LayoutDashboard,
  ListTree,
  LogOut,
  Menu,
  PanelLeft,
  Plus,
  RadioTower,
  RefreshCw,
  Search,
  Settings2,
  Tag,
  TriangleAlert,
  Users,
  X,
} from "lucide-react";
import { EmptyProject } from "@/components/onboarding";
import { previewSession } from "@/lib/preview";
import { StatusReport } from "@/components/operations";
import { withDemo } from "@/lib/demo";
import type { Dashboard, Issue, Trace } from "@/lib/types";
import { Drop, Filter, Logo, Modal, Empty, type Mutate } from "@/components/ui";
import { Chart, Stats } from "@/components/charts";
import {
  Issues,
  IssueDetails,
  Traces,
  Comparison,
  Waterfall,
} from "@/components/monitor";
import { Operations } from "@/components/operations";
import { Account, Auth, Create } from "@/components/account";
const menu = [
  ["Overview", LayoutDashboard],
  ["Errors", CircleAlert],
  ["Performance", Activity],
  ["Traces", ListTree],
  ["Releases", Tag],
  ["Alerts", Bell],
  ["Incidents", TriangleAlert],
  ["Status page", RadioTower],
  ["Settings", Settings2],
  ["Documentation", BookOpen],
] as const;
const ranges: [string, string][] = [
  ["1", "Last hour"],
  ["6", "Last 6 hours"],
  ["24", "Last 24 hours"],
  ["168", "Last 7 days"],
  ["720", "Last 30 days"],
];
function current() {
  return (
    menu.find(
      ([s]) => s.toLowerCase().replace(" ", "-") === location.hash.slice(1),
    )?.[0] || "Overview"
  );
}
export default function RelayDashboard({
  sample = false,
  pending = false,
  signedOut = false,
}: {
  sample?: boolean;
  pending?: boolean;
  signedOut?: boolean;
}) {
  const [preview] = useState(() => (sample ? previewSession() : null));
  const [page, setPage] = useState<string>("Overview"),
    [modal, open] = useState(""),
    [invite, setInvite] = useState("");
  const [data, load] = useState<Dashboard>(),
    [error, fail] = useState(""),
    [login, setLogin] = useState(signedOut);
  const [project, switchId] = useState(""),
    [hours, range] = useState(24),
    [environment, env] = useState(""),
    [release, version] = useState("");
  const [collapsed, collapse] = useState(false),
    [mobile, slide] = useState(false),
    [live, poll] = useState(true),
    [refreshing, refresh] = useState(false);
  const [issue, inspect] = useState<Issue>(),
    [trace, show] = useState<Trace>(),
    [query, search] = useState(""),
    [notice, notify] = useState("");
  const seq = useRef(0);
  const navigate = (s: string) => {
    slide(false);
    open("");
    setPage(s);
    location.hash = s.toLowerCase().replace(" ", "-");
    window.scrollTo(0, 0);
  };
  const select = (id: string) => {
    switchId(id);
    env("");
    version("");
    slide(false);
    open("");
    inspect(undefined);
    show(undefined);
    if (id) localStorage.setItem("relayProject", id);
    else localStorage.removeItem("relayProject");
  };
  useEffect(() => {
    const hash = () => {
      setPage(
        sample && ["Settings", "Documentation"].includes(current())
          ? "Overview"
          : current(),
      );
      open("");
      slide(false);
    };
    hash();
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!document.querySelector("dialog[open]")) {
          search("");
          open("search");
        }
      }
      if (e.key === "Escape") slide(false);
    };
    window.addEventListener("hashchange", hash);
    window.addEventListener("keydown", key);
    if (sample)
      return () => {
        window.removeEventListener("hashchange", hash);
        window.removeEventListener("keydown", key);
      };
    setInvite(new URLSearchParams(location.search).get("invite") || "");
    switchId(localStorage.getItem("relayProject") || "");
    return () => {
      window.removeEventListener("hashchange", hash);
      window.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => notify(""), 3800);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  const fetchData = useCallback(
    async (manual = false) => {
      const id = ++seq.current;
      if (manual) refresh(true);
      const params = new URLSearchParams({ hours: String(hours) });
      if (project) params.set("projectId", project);
      if (environment) params.set("environment", environment);
      if (release) params.set("release", release);
      try {
        if (preview) {
          load(preview.read(hours, environment, release));
          return;
        }
        const res = await fetch("/api/dashboard?" + params, {
          cache: "no-store",
        });
        const result = await res.json();
        if (id !== seq.current) return;
        if (res.status === 401) {
          load(undefined);
          setLogin(true);
          return;
        }
        if (res.status === 404 && project) {
          switchId("");
          localStorage.removeItem("relayProject");
          return;
        }
        if (!res.ok) throw Error(result.error);
        fail("");
        setLogin(false);
        load(withDemo(result, hours, environment, release, Date.now()));
      } catch (e) {
        if (id === seq.current)
          fail(e instanceof Error ? e.message : "Unable to load the dashboard");
      } finally {
        if (manual) setTimeout(() => refresh(false), 550);
      }
    },
    [hours, project, environment, release, preview],
  );
  useEffect(() => {
    if (login) return;
    fetchData();
    return () => {
      seq.current++;
    };
  }, [fetchData, login]);
  useEffect(() => {
    if (!live || login) return;
    const timer = setInterval(() => {
      if (!document.hidden) fetchData();
    }, 5000);
    return () => clearInterval(timer);
  }, [fetchData, login, live]);
  const mutate: Mutate = async (action) => {
    try {
      if (preview) {
        preview.apply(action);
        await fetchData();
        return {};
      }
      const res = await fetch("/api/dashboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.error || "Could not save changes");
      if (
        action.action === "login" ||
        action.action === "logout" ||
        action.action === "deleteOwnAccount"
      ) {
        select("");
        navigate("Overview");
        load(undefined);
        if (action.action !== "login") {
          seq.current++;
          setLogin(true);
          return result;
        }
        setLogin(false);
        if (login) return result;
      }
      if (result.projectId) {
        select(result.projectId);
        navigate(
          action.action === "createProject" ? "Documentation" : "Overview",
        );
      } else if (!(action.action === "login" && project)) await fetchData();
      return result;
    } catch (e) {
      if (
        !["login", "changePassword", "deleteOwnAccount"].includes(action.action)
      )
        notify(e instanceof Error ? e.message : "Could not save changes");
      throw e;
    }
  };
  const toast = notice && (
    <div className="toast" role="alert">
      {notice}
    </div>
  );
  if (login || (data?.user.guest && invite))
    return (
      <>
        <Auth login={mutate} invite={!!invite} />
        {toast}
      </>
    );
  if (!data)
    return (
      <main className="center">
        <div className="stack loading">
          <Logo />
          {error ? (
            <>
              <p>{error}</p>
              <button className="btn" onClick={() => fetchData()}>
                Retry
              </button>
            </>
          ) : (
            <div className="loader" />
          )}
        </div>
        {toast}
      </main>
    );
  const { user, workspaces, projects } = data;
  const ws = workspaces.find((w) => w.id === data.project.workspaceId)!;
  const unresolved = data.issues.filter((i) => !i.resolved).length;
  const incidents = data.incidents.filter((i) => i.status !== "resolved");
  const nav = (items: (typeof menu)[number][]) =>
    items.map(([label, Icon]) => (
      <button
        key={label}
        title={label}
        className={page === label ? "active" : ""}
        onClick={() => navigate(label)}
      >
        <Icon />
        <span>{label}</span>
        {label === "Errors" && !!unresolved && <em>{unresolved}</em>}
        {label === "Incidents" && !!incidents.length && (
          <i className="incident-dot" />
        )}
      </button>
    ));
  const charts = (
    <div className="charts">
      <Chart data={data} kind="volume" hours={hours} />
      <Chart data={data} kind="latency" hours={hours} />
    </div>
  );
  const isMetrics = menu.slice(0, 5).some(([s]) => s === page);
  const options = (
    values: { name: string }[],
    all: string,
  ): [string, string][] => [
    ["", all],
    ...values.map(({ name }): [string, string] => [name, name]),
  ];
  const matches = (v: string) => v.toLowerCase().includes(query.toLowerCase());
  const found = data.issues.filter((v) =>
    matches(v.name + " " + v.message + " " + v.path),
  );
  const requests = data.traces.filter((t) =>
    matches(t.method + " " + t.path + " " + t.id),
  );
  const pages = (sample ? menu.slice(0, 8) : menu).filter(([label]) =>
    matches(label),
  );
  const firstRun =
    page === "Overview" &&
    !data.project.demo &&
    !environment &&
    !release &&
    hours === 24 &&
    !data.total.requests &&
    !data.total.errors &&
    !data.prior.requests &&
    !data.prior.errors &&
    !error;
  const dismiss = () => {
    history.replaceState({}, "", location.pathname + location.hash);
    setInvite("");
  };
  return (
    <div
      className={
        "shell " +
        (collapsed ? "collapsed " : "") +
        (mobile ? "mobile-open" : "")
      }
    >
      {mobile && <div className="scrim" onClick={() => slide(false)} />}
      <aside>
        <div className="side-head">
          <Logo />
          <button
            className="icon mobile"
            aria-label="Close navigation"
            onClick={() => slide(false)}
          >
            <X />
          </button>
        </div>
        {sample ? (
          <div className="sample-project row">
            <Box />
            acme-web
          </div>
        ) : (
          <Drop
            className="workspace"
            align="left"
            title="Switch workspace"
            label={
              <>
                <div className="workspace-mark">
                  {ws.name === "Acme Inc." ? (
                    <i />
                  ) : (
                    ws.name.charAt(0).toUpperCase()
                  )}
                </div>
                <b className="truncate">{ws.name}</b>
                <ChevronsUpDown />
              </>
            }
          >
            <small>Workspaces</small>
            {workspaces.map((w) => (
              <button
                key={w.id}
                onClick={() =>
                  select(projects.find((p) => p.workspaceId === w.id)!.id)
                }
              >
                {w.name}
                {ws.id === w.id && <Check />}
              </button>
            ))}
            <hr />
            <button onClick={() => open("workspace")}>
              <Plus />
              New workspace
            </button>
            <button onClick={() => navigate("Settings")}>
              <Users />
              Team settings
            </button>
          </Drop>
        )}
        <nav>
          <small>Monitor</small>
          {nav(menu.slice(0, 5))}
          <small>Manage</small>
          {nav(menu.slice(5, 8))}
        </nav>
        {sample ? (
          <div className="sample-notice stack">
            <b>Interactive demo</b>
            <p>Sample data only. Changes reset on reload.</p>
            {pending ? (
              <p>
                Live ingestion is unavailable while storage is being connected.
              </p>
            ) : (
              <a className="btn primary" href="/">
                Sign in to Relay <ArrowRight />
              </a>
            )}
          </div>
        ) : (
          <>
            <div className="side-end">{nav(menu.slice(8))}</div>
            <Drop
              className="profile"
              align="left"
              title="Account menu"
              label={
                <>
                  <div className="avatar">
                    {user.name
                      .split(" ")
                      .map((v) => v[0])
                      .slice(0, 2)
                      .join("")
                      .toUpperCase()}
                  </div>
                  <div className="truncate">
                    <b>{user.name}</b>
                    <span>{user.guest ? "Demo account" : ws.role}</span>
                  </div>
                  <ChevronsUpDown />
                </>
              }
            >
              <button onClick={() => navigate("Settings")}>
                <Settings2 />
                Settings
              </button>
              <button
                onClick={() => mutate({ action: "logout" }).catch(() => {})}
              >
                <LogOut />
                Sign out
              </button>
            </Drop>
          </>
        )}
      </aside>
      <main className="main">
        <header className="topbar hrow">
          <div className="row crumbs">
            <button
              className="icon desktop"
              aria-label="Toggle sidebar"
              onClick={() => collapse(!collapsed)}
            >
              <PanelLeft />
            </button>
            <button
              className="icon mobile"
              aria-label="Open navigation"
              onClick={() => slide(true)}
            >
              <Menu />
            </button>
            <div className="divider" />
            {sample ? (
              <b className="row">
                <Box />
                acme-web
              </b>
            ) : (
              <Drop
                className="project"
                align="left"
                title="Switch project"
                label={
                  <>
                    <Box />
                    <b className="truncate">{data.project.name}</b>
                    <ChevronDown size={14} />
                  </>
                }
              >
                <small>Projects</small>
                {projects
                  .filter((p) => p.workspaceId === ws.id)
                  .map((p) => (
                    <button key={p.id} onClick={() => select(p.id)}>
                      <Box />
                      {p.name}
                      {data.project.id === p.id && <Check />}
                    </button>
                  ))}
                <hr />
                <button onClick={() => open("project")}>
                  <Plus />
                  New project
                </button>
              </Drop>
            )}
            <span className="slash">/</span>
            <span className="crumb-page">{page}</span>
          </div>
          <div className="row right-tools">
            {sample &&
              (pending ? (
                <span
                  title="Storage connection pending. Only simulated data is available."
                  className="pill"
                >
                  Demo only
                </span>
              ) : (
                <a className="link" href="/">
                  Sign in <ArrowRight />
                </a>
              ))}
            <button
              className="search"
              aria-label="Search"
              onClick={() => {
                search("");
                open("search");
              }}
            >
              <Search />
              <span>Search...</span>
              <kbd>
                <Command /> K
              </kbd>
            </button>
            <Drop
              className="notifications"
              title="Notifications"
              label={
                <>
                  <Bell />
                  {!!incidents.length && <i />}
                </>
              }
            >
              <small>Active incidents</small>
              {incidents.map((i) => (
                <button key={i.id} onClick={() => navigate("Incidents")}>
                  <TriangleAlert />
                  {i.title}
                </button>
              ))}
              {!incidents.length && <p>No active incidents</p>}
              <hr />
              <button onClick={() => navigate("Alerts")}>
                Manage alerts <ArrowRight />
              </button>
            </Drop>
          </div>
        </header>
        <div className="content stack">
          <div className="heading hrow">
            <div className="row">
              <h1>{page}</h1>
              {isMetrics && (
                <button
                  className={"live " + (!live || error ? "paused" : "")}
                  title={
                    live
                      ? "Pause automatic updates"
                      : "Resume automatic updates"
                  }
                  onClick={() => poll(!live)}
                >
                  <i />
                  {error
                    ? "Offline"
                    : live
                      ? sample
                        ? "Sample"
                        : "Live"
                      : "Paused"}
                </button>
              )}
            </div>
            {isMetrics && (
              <div className="row filters">
                {(page === "Releases" || release) && (
                  <Filter
                    value={release}
                    onChange={version}
                    label="Release"
                    icon={<Tag />}
                    items={options(data.releases, "All releases")}
                  />
                )}
                <Filter
                  value={environment}
                  onChange={env}
                  label="Environment"
                  icon={<Layers />}
                  items={options(data.environments, "All environments")}
                />
                <Filter
                  value={String(hours)}
                  onChange={(v) => range(Number(v))}
                  label="Time range"
                  icon={<Clock3 />}
                  items={ranges}
                />
                <button
                  className="btn square"
                  title="Refresh data"
                  aria-label="Refresh data"
                  onClick={() => fetchData(true)}
                >
                  <RefreshCw className={refreshing ? "spin" : ""} />
                </button>
              </div>
            )}
          </div>
          {error && <p className="red">{error}</p>}
          {firstRun && (
            <EmptyProject
              data={data}
              docs={() => navigate("Documentation")}
              refresh={() => fetchData()}
            />
          )}
          {!firstRun &&
            !data.project.demo &&
            isMetrics &&
            !data.total.requests &&
            !data.total.errors && (
              <div className="panel padded hrow wrap">
                No events in this period.
                <button
                  className="link"
                  onClick={() => navigate("Documentation")}
                >
                  Set up the SDK <ArrowRight />
                </button>
              </div>
            )}
          {page === "Overview" && !firstRun && (
            <>
              <Stats data={data} hours={hours} />
              {charts}
              <Issues
                data={data}
                inspect={inspect}
                viewAll={() => navigate("Errors")}
              />
              <Traces data={data} viewAll={() => navigate("Traces")} />
            </>
          )}
          {page === "Errors" && (
            <>
              <Chart data={data} kind="errors" hours={hours} />
              <Issues data={data} inspect={inspect} />
            </>
          )}
          {page === "Traces" && <Traces data={data} />}
          {(page === "Performance" || page === "Releases") && (
            <>
              <Stats data={data} hours={hours} />
              {charts}
              <Comparison
                title={page === "Releases" ? "releases" : "environments"}
                rows={page === "Releases" ? data.releases : data.environments}
                select={page === "Releases" ? version : env}
              />
            </>
          )}
          {sample && page === "Status page" && (
            <StatusReport
              status={{
                name: data.project.name,
                incidents: data.incidents,
                uptime: 99.98,
              }}
            />
          )}
          {(!sample || page !== "Status page") &&
            ["Incidents", "Alerts", "Status page"].includes(page) && (
              <Operations
                key={page + data.project.id}
                page={page}
                data={data}
                mutate={mutate}
              />
            )}
          {["Settings", "Documentation"].includes(page) && (
            <Account
              key={data.project.id}
              data={data}
              mutate={mutate}
              docs={page === "Documentation"}
              refresh={() => fetchData()}
              overview={() => {
                env("");
                version("");
                range(24);
                navigate("Overview");
              }}
              open={(s) => (s === "Documentation" ? navigate(s) : open(s))}
            />
          )}
        </div>
      </main>
      {["project", "workspace"].includes(modal) && (
        <Create
          kind={modal}
          workspaceId={ws.id}
          mutate={mutate}
          close={() => open("")}
        />
      )}
      {issue && (
        <IssueDetails
          projectId={data.project.id}
          issue={issue}
          mutate={mutate}
          close={() => inspect(undefined)}
        />
      )}
      {trace && (
        <Modal
          title={trace.method + " " + trace.path}
          close={() => show(undefined)}
          wide
        >
          <Waterfall trace={trace} />
        </Modal>
      )}
      {modal === "search" && (
        <Modal title="Search" close={() => open("")}>
          <div className="stack">
            <input
              autoFocus
              type="search"
              placeholder="Find a page, error or request..."
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <div className="results">
              {pages.map(([name, Icon]) => (
                <button key={name} onClick={() => navigate(name)}>
                  <Icon />
                  {name}
                </button>
              ))}
              {found.slice(0, 6).map((i) => (
                <button
                  key={i.id}
                  onClick={() => {
                    open("");
                    inspect(i);
                  }}
                >
                  <CircleAlert />
                  <span className="truncate">
                    {i.name} · {i.message}
                  </span>
                </button>
              ))}
              {requests.slice(0, 5).map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    open("");
                    show(t);
                  }}
                >
                  <ListTree />
                  {t.method} {t.path}
                </button>
              ))}
              {!pages.length && !found.length && !requests.length && (
                <Empty>No results</Empty>
              )}
            </div>
          </div>
        </Modal>
      )}
      {invite && (
        <Modal title="Workspace invitation" close={dismiss}>
          <div className="stack">
            <p>Accept this invitation as {user.name}?</p>
            <div className="actions">
              <button className="btn" onClick={dismiss}>
                Cancel
              </button>
              <button
                className="btn primary"
                onClick={() =>
                  mutate({ action: "join", token: invite })
                    .then(dismiss)
                    .catch(() => {})
                }
              >
                Join workspace
              </button>
            </div>
          </div>
        </Modal>
      )}
      {toast}
    </div>
  );
}
