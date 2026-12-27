"use client";

import { useState, useEffect } from "react";
import {
  Activity,
  BellRing,
  CheckCircle2,
  CircleAlert,
  Clock3,
  ExternalLink,
  Globe,
  Lock,
  Pencil,
  Plus,
  Radio,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { CopyButton, Empty, Modal, type Mutate, ago } from "./ui";
import type {
  Action,
  Dashboard,
  Incident,
  Rule,
  PublicStatus,
} from "@/lib/types";
import "./operations.css";

const metrics = {
  errorRate: { label: "Error rate", unit: "%", icon: CircleAlert, initial: 2 },
  p95: { label: "P95 latency", unit: " ms", icon: Clock3, initial: 500 },
  errors: { label: "Error count", unit: "", icon: Activity, initial: 10 },
};
const date = (value: number) =>
  new Date(value).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });

function StatusLabel({ incident }: { incident: Incident }) {
  return (
    <span className={"ops-status " + incident.status}>
      <i />
      {incident.status}
    </span>
  );
}

export function StatusReport({ status }: { status: PublicStatus }) {
  const active = status.incidents.filter((i) => i.status !== "resolved");
  const affected = active.some((i) => i.severity === "critical");
  const Icon = active.length ? CircleAlert : CheckCircle2;
  return (
    <div className="ops stack">
      <div
        className={
          "panel ops-summary " +
          (affected ? "critical" : active.length ? "degraded" : "ok")
        }
      >
        <div className="row">
          <Icon size={22} />
          <h2>
            {affected
              ? "Major service disruption"
              : active.length
                ? "Degraded performance"
                : status.uptime === null
                  ? "No active incidents"
                  : "All systems operational"}
          </h2>
        </div>
        <div>
          Uptime · 24h{" "}
          <strong className="mono">
            {status.uptime === null
              ? "Unavailable"
              : status.uptime.toFixed(2) + "%"}
          </strong>
        </div>
      </div>
      <section className="panel">
        <div className="ops-head">
          <h2>Incident history</h2>
        </div>
        {status.incidents.length === 0 && <Empty>No incidents reported</Empty>}
        {status.incidents.map((i) => (
          <article className="ops-item" key={i.id}>
            <div className="ops-main">
              <div className="ops-flex">
                <strong>{i.title}</strong>
                <StatusLabel incident={i} />
              </div>
              <p>{i.message}</p>
              <small className="muted">Updated {date(i.updatedAt)}</small>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}

type Props = { page: string; data: Dashboard; mutate: Mutate };
type Editor =
  | { kind: "rule"; rule?: Rule }
  | { kind: "incident"; incident?: Incident }
  | { kind: "delete"; rule: Rule }
  | { kind: "publish" };

export function Operations(props: Props) {
  return <Screen key={props.data.project.id + props.page} {...props} />;
}

function Screen({ page, data, mutate }: Props) {
  const { project, incidents, rules } = data;
  const projectId = project.id;
  const preview = useStatusPage(
    page === "Status page" && project.statusPublic ? project.id : null,
  );
  const owner =
    data.workspaces.find((w) => w.id === project.workspaceId)?.role === "owner";
  const [editor, setEditor] = useState<Editor | null>(null);
  const [metric, setMetric] = useState<Rule["metric"]>("errorRate");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("All");
  const show = (value: Editor | null) => {
    setError("");
    setEditor(value);
    if (value?.kind === "rule") setMetric(value.rule?.metric ?? "errorRate");
  };
  const save = async (action: Action) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await mutate(action);
      if (action.action === "saveIncident") setFilter("All");
      show(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save changes.");
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    show(null);
  };
  const footer = (label: string, danger = false) => (
    <>
      {error && (
        <div role="alert" className="red">
          {error}
        </div>
      )}
      <div className="ops-foot">
        <button type="button" className="btn" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          type="submit"
          className={danger ? "btn ops-danger" : "btn primary"}
          disabled={busy}
        >
          {busy ? "Saving…" : label}
        </button>
      </div>
    </>
  );
  const listed = incidents.filter(
    (i) =>
      filter === "All" || (filter === "Resolved") === (i.status === "resolved"),
  );
  const url =
    (typeof window === "undefined" ? "" : window.location.origin) +
    "/status/" +
    encodeURIComponent(projectId);
  const active = project.statusPublic;
  return (
    <div className="ops stack">
      {page === "Alerts" ? (
        <>
          <section className="panel">
            <div className="ops-head">
              <h2>Alert rules</h2>
              <button
                className="btn primary"
                onClick={() => show({ kind: "rule" })}
              >
                <Plus size={16} />
                New rule
              </button>
            </div>
            {rules.length === 0 && <Empty>No alert rules yet</Empty>}
            {rules.map((r) => {
              const { icon: Icon, label, unit } = metrics[r.metric];
              return (
                <div className="ops-item" key={r.id}>
                  <span className="ops-icon">
                    <Icon size={18} />
                  </span>
                  <div className="ops-main">
                    <strong>
                      {label}{" "}
                      <span className="mono">
                        &gt; {r.threshold}
                        {unit}
                      </span>
                    </strong>
                    <p>Last 5 minutes · All environments</p>
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="ops-switch"
                      role="switch"
                      aria-checked={r.enabled}
                      title={r.enabled ? "Pause rule" : "Enable rule"}
                      aria-label={label + " alert"}
                      disabled={busy}
                      onClick={() =>
                        save({
                          action: "saveRule",
                          projectId,
                          rule: { ...r, enabled: !r.enabled },
                        })
                      }
                    >
                      <span />
                    </button>
                    <button
                      className="icon"
                      aria-label={"Edit " + label}
                      onClick={() => show({ kind: "rule", rule: r })}
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      className="icon"
                      aria-label={"Delete " + label}
                      onClick={() => show({ kind: "delete", rule: r })}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
          <div className="row muted">
            <BellRing size={16} />
            When new events push a metric above its threshold, Relay opens a
            major incident.
          </div>
        </>
      ) : page === "Incidents" ? (
        <>
          <div className="ops-toolbar">
            <div className="ops-tabs">
              {["All", "Active", "Resolved"].map((f) => (
                <button
                  key={f}
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                >
                  {f}
                </button>
              ))}
            </div>
            <button
              className="btn primary"
              onClick={() => show({ kind: "incident" })}
            >
              <Plus size={16} />
              New incident
            </button>
          </div>
          <section className="panel">
            {listed.length === 0 && (
              <Empty>
                {filter === "All"
                  ? "No incidents reported"
                  : "No " + filter.toLowerCase() + " incidents"}
              </Empty>
            )}
            {listed.map((i) => (
              <article key={i.id} className="ops-item">
                <span
                  className={
                    "ops-icon " + (i.status === "resolved" ? "ok" : i.severity)
                  }
                >
                  {i.status === "resolved" ? (
                    <CheckCircle2 size={18} />
                  ) : (
                    <Radio size={18} />
                  )}
                </span>
                <div className="ops-main">
                  <div className="ops-flex">
                    <strong>{i.title}</strong>
                    <StatusLabel incident={i} />
                  </div>
                  <p>{i.message}</p>
                  <small className="muted" title={date(i.updatedAt)}>
                    {i.severity[0].toUpperCase() + i.severity.slice(1)} · Opened{" "}
                    {date(i.createdAt)} · Updated {ago(i.updatedAt)}
                  </small>
                </div>
                <button
                  className="btn"
                  onClick={() => show({ kind: "incident", incident: i })}
                >
                  Update
                </button>
              </article>
            ))}
          </section>
        </>
      ) : (
        <>
          <section className="panel">
            <div className="ops-head">
              <h2 className="row">
                {active ? <Globe size={17} /> : <Lock size={17} />}{" "}
                {active ? "Public" : "Private"}
              </h2>
              {owner && (
                <button
                  className={active ? "btn" : "btn primary"}
                  onClick={() => show({ kind: "publish" })}
                >
                  {active ? "Unpublish" : "Publish status page"}
                </button>
              )}
            </div>
            <div className="ops-item">
              <div className="ops-main">
                {active ? (
                  <>
                    <a
                      className="ops-link mono"
                      target="_blank"
                      rel="noreferrer"
                      href={url}
                    >
                      {url} <ExternalLink size={14} />
                    </a>
                    <p>
                      Anyone with this link can see project uptime and incident
                      updates.
                    </p>
                  </>
                ) : (
                  <p>
                    Publishing shares project uptime and incident updates with
                    anyone who has the link.
                  </p>
                )}
                {!owner && <p>Only workspace owners can change visibility.</p>}
              </div>
              {active && <CopyButton value={url} label="Copy link" />}
            </div>
          </section>
          <h2 className="row">
            <ShieldCheck size={16} />
            Status preview · {project.name}
          </h2>
          <StatusReport
            status={{
              name: project.name,
              incidents,
              uptime: preview.page?.uptime ?? null,
            }}
          />
        </>
      )}
      {editor?.kind === "rule" && (
        <Modal
          title={editor.rule ? "Edit alert rule" : "New alert rule"}
          close={close}
        >
          <form
            className="stack ops-form"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              save({
                action: "saveRule",
                projectId,
                rule: {
                  id: editor.rule?.id,
                  metric,
                  threshold: Number(form.get("threshold")),
                  enabled: editor.rule?.enabled ?? true,
                },
              });
            }}
          >
            <label>
              Metric
              <select
                value={metric}
                onChange={(e) => setMetric(e.target.value as Rule["metric"])}
              >
                {Object.entries(metrics).map(([k, m]) => (
                  <option value={k} key={k}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Greater than
              {metrics[metric].unit
                ? " (" + metrics[metric].unit.trim() + ")"
                : ""}
              <input
                key={metric}
                required
                type="number"
                name="threshold"
                step={metric === "errors" ? 1 : "any"}
                min={0}
                max={1e9}
                defaultValue={
                  editor.rule?.metric === metric
                    ? editor.rule.threshold
                    : metrics[metric].initial
                }
              />
            </label>
            <p className="muted">
              Relay checks the last five minutes across all environments when
              events arrive.
            </p>
            {footer(editor.rule ? "Save changes" : "Create rule")}
          </form>
        </Modal>
      )}
      {editor?.kind === "delete" && (
        <Modal title="Delete alert rule?" close={close}>
          <form
            className="stack ops-form"
            onSubmit={(e) => {
              e.preventDefault();
              save({ action: "deleteRule", projectId, id: editor.rule.id });
            }}
          >
            <p>
              Relay will stop checking this{" "}
              {metrics[editor.rule.metric].label.toLowerCase()} threshold.
              Existing incidents will remain.
            </p>
            {footer("Delete rule", true)}
          </form>
        </Modal>
      )}
      {editor?.kind === "incident" && (
        <Modal
          title={editor.incident ? "Update incident" : "New incident"}
          close={close}
        >
          <form
            className="stack ops-form"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              save({
                action: "saveIncident",
                projectId,
                incident: {
                  id: editor.incident?.id,
                  title: String(form.get("title")).trim(),
                  message: String(form.get("message")).trim(),
                  severity: form.get("severity") as Incident["severity"],
                  status: form.get("status") as Incident["status"],
                },
              });
            }}
          >
            <label>
              Title
              <input
                name="title"
                defaultValue={editor.incident?.title}
                placeholder="Elevated API latency"
                required
                maxLength={200}
              />
            </label>
            <div className="ops-fields">
              <label>
                Severity
                <select
                  name="severity"
                  defaultValue={editor.incident?.severity ?? "minor"}
                >
                  <option value="minor">Minor</option>
                  <option value="major">Major</option>
                  <option value="critical">Critical</option>
                </select>
              </label>
              <label>
                Status
                <select
                  name="status"
                  defaultValue={editor.incident?.status ?? "investigating"}
                >
                  <option value="investigating">Investigating</option>
                  <option value="monitoring">Monitoring</option>
                  <option value="resolved">Resolved</option>
                </select>
              </label>
            </div>
            <label>
              Latest update
              <textarea
                name="message"
                rows={4}
                maxLength={4000}
                defaultValue={editor.incident?.message}
                placeholder="Describe the impact and current response."
              />
            </label>
            {active && (
              <div className="row muted">
                <Globe size={16} />
                This update will appear on the public status page.
              </div>
            )}
            {footer(editor.incident ? "Save changes" : "Create incident")}
          </form>
        </Modal>
      )}
      {editor?.kind === "publish" && (
        <Modal
          title={active ? "Unpublish status page?" : "Publish status page?"}
          close={close}
        >
          <form
            className="stack ops-form"
            onSubmit={(e) => {
              e.preventDefault();
              save({ action: "setStatus", projectId, statusPublic: !active });
            }}
          >
            <p>
              {active
                ? "The public link will stop working until you publish again."
                : "Anyone with the link can view this project’s name, uptime, incident titles and updates, including past incidents."}
            </p>
            {footer(active ? "Unpublish" : "Publish")}
          </form>
        </Modal>
      )}
    </div>
  );
}

export function useStatusPage(id: string | null): {
  page?: PublicStatus;
  error?: string;
} {
  const [result, set] = useState<{
    id: string;
    page?: PublicStatus;
    error?: string;
  }>();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const res = await fetch(
          "/api/status?projectId=" + encodeURIComponent(id),
          { signal: controller.signal, cache: "no-store" },
        );
        if (res.ok) set({ id, page: await res.json() });
        else set({ id, error: "Status page unavailable" });
      } catch {
        if (!controller.signal.aborted)
          set({ id, error: "Unable to connect. Retrying…" });
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 15000);
      }
    };
    refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id]);
  return result?.id === id ? result : {};
}
