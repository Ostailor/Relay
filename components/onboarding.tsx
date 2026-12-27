import { useState } from "react";
import {
  ArrowRight,
  Circle,
  CircleAlert,
  CircleCheck,
  Code2,
  ListTree,
  LoaderCircle,
  Radio,
  Send,
  Terminal,
} from "lucide-react";
import { CopyButton, fmt } from "./ui";
import type { Dashboard } from "@/lib/types";
import sdk from "../packages/sdk/package.json";
import "./onboarding.css";
const { name, version } = sdk;
const installCommand = `npm install ${name}`;

function example(projectKey: string, browser: boolean) {
  return [
    "import { Relay } from " + JSON.stringify(name) + ";",
    "",
    "Relay.init({",
    "  projectKey: " + JSON.stringify(projectKey) + ",",
    ...(projectKey.startsWith("relay_observe_")
      ? []
      : [
          "  endpoint: " +
            JSON.stringify(location.origin + "/api/ingest") +
            ",",
        ]),
    '  environment: "development",',
    '  release: "v1.0.0",',
    ...(browser ? ["  instrumentFetch: true,"] : []),
    "});",
    "",
    'Relay.captureException(new Error("Hello from Relay"));',
    ...(browser ? [] : ["await Relay.flush();"]),
  ].join("\n");
}
const trace = [
  "Relay.captureRequest({",
  '  method: "GET", path: "/orders", status: 200, duration: 86,',
  "  spans: [",
  '    { name: "SELECT orders", service: "db", start: 8, duration: 46 }',
  "  ]",
  "});",
  "await Relay.flush();",
].join("\n");

function Snippet({ code, file }: { code: string; file?: string }) {
  return (
    <div className={"setup-snippet" + (file ? "" : " setup-shell")}>
      <div className="hrow">
        {file ? (
          <span className="row">
            <Code2 />
            {file}
          </span>
        ) : (
          <div className="row">
            <Terminal />
            <code>{code}</code>
          </div>
        )}
        <CopyButton value={code} label={file ? "Copy code" : undefined} />
      </div>
      {file && (
        <pre>
          {code
            .split(/("[^"\n]*"|\b(?:import|from|new|await|true|Relay)\b)/g)
            .map((token, i) =>
              i % 2 === 0 ? (
                token
              ) : (
                <span
                  key={i}
                  className={
                    token.startsWith('"') ? "setup-string" : "setup-keyword"
                  }
                >
                  {token}
                </span>
              ),
            )}
        </pre>
      )}
    </div>
  );
}

async function sendPair(key: string) {
  const shared = {
    timestamp: Date.now(),
    path: "/relay/example",
    environment: "relay-test",
    release: "sample",
  };
  const spans = [
    { service: "auth", name: "Verify session", start: 0, duration: 12 },
    { service: "db", name: "SELECT orders", start: 18, duration: 52 },
    { service: "api", name: "Serialize response", start: 76, duration: 9 },
  ];
  const events = [
    {
      ...shared,
      id: crypto.randomUUID(),
      type: "error",
      name: "RelayTestError",
      message: "Test exception from Relay setup",
      stack:
        "RelayTestError: Test exception from Relay setup\n    at getOrders (example.ts:18:9)\n    at handleRequest (server.ts:32:5)",
    },
    {
      ...shared,
      id: crypto.randomUUID(),
      type: "request",
      method: "GET",
      status: 200,
      duration: 86,
      spans,
    },
  ];
  const response = await fetch("/api/ingest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectKey: key, events }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  if (!response.ok || result.accepted !== events.length)
    throw Error(result.error || "Relay did not acknowledge both events.");
}

function TestEvents({
  data,
  refresh,
  overview,
}: {
  data: Dashboard;
  refresh?: () => void;
  overview?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const send = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await sendPair(data.project.key);
      setSent(true);
      refresh?.();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to reach Relay. Check your connection.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="setup-test stack">
      <div aria-live="polite">
        {sent ? (
          <div className="stack">
            <h3 className="green row">
              <CircleCheck />
              Both events received
            </h3>
            <p>
              Look for <code>RelayTestError</code> in Errors and{" "}
              <code>GET /relay/example</code> in Traces. Clear any environment
              or release filters first.
            </p>
          </div>
        ) : (
          <p>
            Send an exception and a trace to the <code>relay-test</code>{" "}
            environment. They count toward project metrics and may trigger
            alerts.
          </p>
        )}
        {error && (
          <div className="red" role="alert">
            {error}
          </div>
        )}
      </div>
      {sent && overview ? (
        <button className="btn primary" onClick={overview}>
          View overview <ArrowRight />
        </button>
      ) : (
        <button className="btn" disabled={busy} onClick={send}>
          {busy ? (
            <>
              <LoaderCircle className="spin" />
              Sending…
            </>
          ) : (
            <>
              <Send />
              {sent ? "Send again" : "Send test events"}
            </>
          )}
        </button>
      )}
    </div>
  );
}

export function EmptyProject({
  data,
  docs,
  refresh,
}: {
  data: Dashboard;
  docs: () => void;
  refresh: () => void;
}) {
  return (
    <section className="panel setup-entry">
      <div className="stack">
        <small className="row">
          <Radio />
          Waiting for events
        </small>
        <h2>Connect your application</h2>
        <p>
          Install the Relay SDK in your project, then initialize it with the key
          for <strong>{data.project.name}</strong>. The dashboard will update
          when your first event arrives.
        </p>
        <Snippet code={installCommand} />
        <div>
          <button className="btn primary" onClick={docs}>
            Open setup guide <ArrowRight />
          </button>
        </div>
      </div>
      <div className="stack">
        <h2 className="row">
          <ListTree />
          Try a sample trace
        </h2>
        <TestEvents data={data} refresh={refresh} />
      </div>
    </section>
  );
}

function Receipt({ data }: { data: Dashboard }) {
  const rows = [
    ["Exceptions", data.total.errors],
    ["Requests", data.total.requests],
  ] as const;
  return (
    <section className="panel stack padded">
      <h2 className="row">
        <Radio />
        Project activity
      </h2>
      <p>
        {data.project.demo
          ? "Demo totals include sample data."
          : "Counts reflect the current dashboard filters."}
      </p>
      <div>
        {rows.map(([label, n]) => (
          <div className="setup-count hrow" key={label}>
            <span className="row">
              {n ? (
                <CircleCheck className="green" />
              ) : (
                <Circle className="muted" />
              )}
              {label}
            </span>
            <span className="mono">{fmt(n)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
export function Quickstart({
  data,
  refresh,
  overview,
}: {
  data: Dashboard;
  refresh?: () => void;
  overview?: () => void;
}) {
  const [browser, setBrowser] = useState(true);
  return (
    <div className="setup-docs">
      <div className="stack">
        <section className="panel padded stack">
          <div className="hrow wrap">
            <h2>
              <span>1</span> Install the SDK
            </h2>
            <code>
              {name} · v{version}
            </code>
          </div>
          <p>
            Run this command in your application directory. The package includes
            TypeScript declarations.
          </p>
          <Snippet code={installCommand} />
        </section>
        <section className="panel padded stack">
          <div className="hrow wrap">
            <h2>
              <span>2</span> Initialize {data.project.name}
            </h2>
            <div className="setup-choice">
              <button aria-pressed={browser} onClick={() => setBrowser(true)}>
                Browser
              </button>
              <button aria-pressed={!browser} onClick={() => setBrowser(false)}>
                Node.js
              </button>
            </div>
          </div>
          <p>
            {browser
              ? "Add this once to your browser entry point. The example captures uncaught exceptions, unhandled rejections and fetch timings."
              : "Run this in a Node.js 20+ ES module. In production, capture exceptions in your error handlers and flush before a short-lived process exits."}
          </p>
          <Snippet
            code={example(data.project.key, browser)}
            file={browser ? "client.ts" : "server.mjs"}
          />
          <p className="row">
            <CircleAlert />
            Remove sensitive data from error messages, paths and stack traces
            before sending them.
          </p>
        </section>
        <section className="panel padded stack">
          <h2>
            <span>3</span> Trace a request
          </h2>
          <p>
            Add spans to inspect a request in Traces. Specify durations and
            start offsets in milliseconds relative to the start of the request.
          </p>
          <Snippet code={trace} file={browser ? "client.ts" : "server.mjs"} />
        </section>
        <section className="panel padded stack">
          <h2>Read your dashboard</h2>
          <p>
            Error rate counts exceptions per 100 requests. Uptime measures the
            percentage of requests without network failures or 5xx responses.
            P95 is the response time at the 95th percentile.
          </p>
          {overview && (
            <button className="link" onClick={overview}>
              View overview <ArrowRight />
            </button>
          )}
        </section>
      </div>
      <div className="stack setup-side">
        <Receipt data={data} />
        <section className="panel padded stack">
          <h2 className="row">
            <Send />
            Test ingestion
          </h2>
          <TestEvents data={data} refresh={refresh} overview={overview} />
        </section>
        <section className="panel padded stack">
          <h2>No events yet?</h2>
          <p>
            Check that the project key and ingestion URL match the example.
            Clear dashboard filters and confirm that{" "}
            <code>POST /api/ingest</code> returns a successful response.
          </p>
          <button
            className="link"
            onClick={() => {
              refresh?.();
              overview?.();
            }}
          >
            Check dashboard <ArrowRight />
          </button>
        </section>
      </div>
    </div>
  );
}
