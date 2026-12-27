import { useState } from "react";
import {
  ArrowRight,
  ArrowUpDown,
  Check,
  ChevronRight,
  CircleX,
  RotateCcw,
  Search,
  TriangleAlert,
} from "lucide-react";
import {
  Badge,
  CopyButton,
  Empty,
  Filter,
  Modal,
  ago,
  fmt,
  rate,
  type Mutate,
} from "./ui";
import type { Dashboard, Issue, Segment, Trace } from "@/lib/types";
import { Spark, Chart } from "./charts";

export function IssueDetails({
  issue,
  close,
  mutate,
  projectId,
}: {
  issue: Issue;
  close: () => void;
  mutate: Mutate;
  projectId: string;
}) {
  return (
    <Modal title={issue.name} close={close} wide>
      <div className="stack">
        <h3 className="mono">{issue.message}</h3>
        <div className="row wrap">
          <Badge name={issue.environment} />
          <code>{issue.release}</code>
          <code>{issue.path}</code>
        </div>
        <div className="facts">
          {[
            ["Events", fmt(issue.events)],
            ["First seen", ago(issue.firstSeen)],
            ["Last seen", ago(issue.lastSeen)],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <h3>{v}</h3>
            </div>
          ))}
        </div>
        <div>
          <div className="hrow">
            <h2>Stack trace</h2>
            <CopyButton value={issue.stack || issue.message} />
          </div>
          <pre>{issue.stack || "No stack recorded"}</pre>
        </div>
        <div className="actions">
          <button
            className="btn primary"
            onClick={() =>
              mutate({
                action: "setResolved",
                projectId,
                issueId: issue.id,
                resolved: !issue.resolved,
              })
                .then(close)
                .catch(() => {})
            }
          >
            {issue.resolved ? <RotateCcw /> : <Check />}
            {issue.resolved ? "Reopen issue" : "Resolve issue"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function Issues({
  data,
  inspect,
  viewAll,
}: {
  data: Dashboard;
  inspect: (issue: Issue) => void;
  viewAll?: () => void;
}) {
  const [resolved, setResolved] = useState(false),
    [query, setQuery] = useState(""),
    [sort, change] = useState("last");
  let issues = data.issues.filter(
    (v) =>
      v.resolved === resolved &&
      [v.name, v.message, v.path, v.release]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  if (sort === "count") issues.sort((a, b) => b.events - a.events);
  if (viewAll) issues = issues.slice(0, 5);
  return (
    <section className="panel table-card">
      <div className="table-title hrow">
        {viewAll ? (
          <>
            <h2>Recent errors</h2>
            <button className="link" onClick={viewAll}>
              View all <ArrowRight />
            </button>
          </>
        ) : (
          <>
            <div className="tabs">
              {["Unresolved", "Resolved"].map((v, i) => (
                <button
                  key={v}
                  aria-selected={!!i === resolved}
                  onClick={() => setResolved(!!i)}
                >
                  {v}
                </button>
              ))}
            </div>
            <label className="field">
              <Search />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter errors"
              />
            </label>
          </>
        )}
      </div>
      <div className="issue-grid table-head">
        <span>Error</span>
        <span className="env-col">Environment</span>
        <button
          title="Sort by events"
          onClick={() => change(sort === "count" ? "last" : "count")}
        >
          Events {sort === "count" && <ArrowUpDown />}
        </button>
        <span className="trend-col">Trend</span>
        <button onClick={() => change("last")}>Last seen</button>
        <span />
      </div>
      {issues.map((v) => {
        const warn = /timeout|warn|limit/i.test(v.name + " " + v.message);
        return (
          <button
            className="issue-grid table-line"
            key={v.id}
            onClick={() => inspect(v)}
          >
            <div className="row">
              <div className={"issue-icon " + (warn ? "warn" : "")}>
                {warn ? <TriangleAlert /> : <CircleX />}
              </div>
              <div className="truncate">
                <b>{v.name}</b>
                <div className="subtitle truncate">{v.message}</div>
              </div>
            </div>
            <div className="env-col">
              <Badge name={v.environment} />
            </div>
            <span className="mono">{fmt(v.events)}</span>
            <div className="trend-col">
              <Spark
                values={v.trend}
                color={warn ? "#fdad50" : "#fc6377"}
                bars
              />
            </div>
            <span className="muted">{ago(v.lastSeen)}</span>
            <ChevronRight className="arrow" />
          </button>
        );
      })}
      {!issues.length && (
        <Empty>
          {query
            ? "No matching errors"
            : resolved
              ? "No resolved errors"
              : "No open errors in this period"}
        </Empty>
      )}
    </section>
  );
}
export function Waterfall({ trace: t }: { trace: Trace }) {
  const width = Math.max(
    1,
    t.duration,
    ...t.spans.map((s) => s.start + s.duration),
  );
  return (
    <div className="waterfall">
      <div className="hrow wrap">
        <h2>Request waterfall</h2>
        <span className="muted mono">
          {t.id} · {t.release}
        </span>
      </div>
      <div className="trace-meta row wrap">
        <span className="muted">{new Date(t.timestamp).toLocaleString()}</span>
        <Badge name={t.environment} />
        <CopyButton label="Copy trace ID" value={t.id} />
      </div>
      {!t.spans.length ? (
        <Empty>No spans recorded</Empty>
      ) : (
        <>
          <div className="span-row muted">
            <span>Service / Operation</span>
            <div className="hrow">
              <span>0</span>
              <span>{fmt(width / 2)}ms</span>
              <span>{fmt(width)}ms</span>
            </div>
          </div>
          {t.spans.map((span, i) => (
            <details className="span-detail" key={i}>
              <summary className="span-row">
                <div
                  className="truncate"
                  title={span.service + " / " + span.name}
                >
                  <span className="muted">{span.service}</span> {span.name}
                </div>
                <div className="rail">
                  <i
                    title={"Start +" + fmt(span.start) + "ms"}
                    style={{
                      marginLeft: (span.start * 100) / width + "%",
                      width: (span.duration * 100) / width + "%",
                      background: ["#a88aff", "#5fbcff", "#3bc59e", "#fbb659"][
                        i % 4
                      ],
                    }}
                  />
                </div>
                <span>{fmt(span.duration)}ms</span>
              </summary>
              <div className="span-detail-body stack">
                <code>{span.name}</code>
                <div className="row wrap">
                  <span>{span.service}</span>
                  <span>Start +{fmt(span.start)} ms</span>
                  <span>End +{fmt(span.start + span.duration)} ms</span>
                  {t.duration > 0 && (
                    <span>
                      {fmt((span.duration / t.duration) * 100)}% of request
                    </span>
                  )}
                </div>
              </div>
            </details>
          ))}
        </>
      )}
    </div>
  );
}
export function Traces({
  data,
  viewAll,
}: {
  data: Dashboard;
  viewAll?: () => void;
}) {
  const [open, set] = useState(""),
    [query, filter] = useState("");
  const [order, sort] = useState("recent");
  const [status, show] = useState("");
  const [method, choose] = useState("");
  const methods = Array.from(new Set(data.traces.map((t) => t.method))).sort();
  const results = data.traces
    .filter(
      (t) =>
        (!method || t.method === method) &&
        (!status ||
          (status === "failed"
            ? !t.status || t.status >= 500
            : Math.floor(t.status / 100) === Number(status))) &&
        [
          t.method,
          t.path,
          t.id,
          t.status,
          t.release,
          ...t.spans.flatMap((s) => [s.service, s.name]),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      order === "slow" ? b.duration - a.duration : b.timestamp - a.timestamp,
    )
    .slice(0, viewAll ? 5 : undefined);
  return (
    <section className="panel trace-table">
      <div className="table-title hrow">
        <h2>Recent requests</h2>
        {viewAll ? (
          <button className="link" onClick={viewAll}>
            All traces <ArrowRight />
          </button>
        ) : (
          <label className="field">
            <Search />
            <input
              placeholder="Path, service or trace ID"
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
          </label>
        )}
      </div>
      {!viewAll && (
        <div className="trace-tools hrow wrap">
          <div className="row wrap">
            <Filter
              value={method}
              label="Request method"
              items={[
                ["", "All methods"],
                ...methods.map((m): [string, string] => [m, m]),
              ]}
              onChange={choose}
            />
            <Filter
              value={status}
              label="Status"
              items={[
                ["", "All statuses"],
                ["failed", "Network & 5xx"],
                ["2", "2xx"],
                ["3", "3xx"],
                ["4", "4xx"],
                ["5", "5xx"],
              ]}
              onChange={show}
            />
            <Filter
              value={order}
              label="Sort by"
              icon={<ArrowUpDown />}
              items={[
                ["recent", "Newest first"],
                ["slow", "Slowest first"],
              ]}
              onChange={sort}
            />
            {(method || query || status) && (
              <button
                className="link"
                onClick={() => {
                  filter("");
                  choose("");
                  show("");
                }}
              >
                Reset filters
              </button>
            )}
          </div>
          <span className="muted">
            {results.length} of {data.traces.length} recent traces
          </span>
        </div>
      )}
      <div className="trace-grid table-head">
        <span>Request</span>
        <span className="env-col">Environment</span>
        <span>Status</span>
        <span>Duration</span>
        <span className="trend-col">Time</span>
      </div>
      {results.map((t) => (
        <div key={t.id}>
          <button
            className="trace-grid table-line"
            aria-expanded={open === t.id}
            onClick={() => set(open === t.id ? "" : t.id)}
          >
            <div className="row">
              <ChevronRight className={open === t.id ? "down" : ""} />
              <b className="mono">{t.method}</b>
              <span className="mono truncate">{t.path}</span>
            </div>
            <div className="env-col">
              <Badge name={t.environment} />
            </div>
            <span
              className={t.status && t.status < 400 ? "green mono" : "red mono"}
            >
              {t.status || "Failed"}
            </span>
            <span className="mono">{fmt(t.duration)}ms</span>
            <span className="trend-col muted">{ago(t.timestamp)}</span>
          </button>
          {open === t.id && <Waterfall trace={t} />}
        </div>
      ))}
      {!results.length && <Empty>No matching requests</Empty>}
    </section>
  );
}
export function Comparison({
  rows,
  title,
  select,
}: {
  rows: Segment[];
  title: string;
  select: (name: string) => void;
}) {
  return (
    <section className="panel table-card">
      <div className="table-title hrow">
        <h2>Compare {title}</h2>
      </div>
      <div className="compare-grid table-head">
        <span>{title === "releases" ? "Release" : "Environment"}</span>
        <span>Requests</span>
        <span className="env-col">Errors</span>
        <span>Error rate</span>
        <span>P95</span>
      </div>
      {rows.map((r) => (
        <button
          key={r.name}
          className="compare-grid table-line mono"
          onClick={() => select(r.name)}
        >
          <b className="truncate">{r.name}</b>
          <span>{fmt(r.requests)}</span>
          <span className="env-col">{fmt(r.errors)}</span>
          <span>{r.requests ? rate(r).toFixed(2) + "%" : "–"}</span>
          <span>{fmt(r.p95)}ms</span>
          <ChevronRight className="arrow" />
        </button>
      ))}
      {!rows.length && <Empty>No {title} in this period</Empty>}
    </section>
  );
}
