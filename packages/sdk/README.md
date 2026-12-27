# @otailor/relay

Capture exceptions, measure request latency and send trace spans to a Relay project. Works in Node.js 20+ and modern browsers with Fetch and Web Crypto. Includes ESM, CommonJS and TypeScript declarations with no runtime dependencies.

## Install

Run this in the application you want to monitor. You can find the project key in the [Relay dashboard](https://relay-observe.vercel.app) under **Documentation**.

```sh
npm install @otailor/relay
```

## Send your first error

Initialize Relay once at startup. For new project keys from [Relay](https://relay-observe.vercel.app), this is enough.

```ts
import { Relay } from "@otailor/relay";
Relay.init({ projectKey: "YOUR_HOSTED_PROJECT_KEY" });
Relay.captureException(new Error("Hello from Relay"));
await Relay.flush();
```

For self-hosted projects, use the explicit ingestion URL from your dashboard.

```ts
import { Relay } from "@otailor/relay";

Relay.init({
  projectKey: "project_123",
  endpoint: "https://relay.example.com/api/ingest",
  environment: "staging",
  release: "1.4.0",
});

Relay.captureException(new TypeError("Missing cart total"), {
  path: "/checkout",
});
await Relay.flush();
```

Open **Errors** in the same project. Select the environment you just used. Exceptions that share a normalized message, type and first stack frame appear in one group.

CommonJS callers can use `const { Relay } = require("@otailor/relay")`. Place `await Relay.flush()` inside an async function when top-level await is unavailable.

## Configuration

| Option | Default | Purpose |
| --- | --- | --- |
| `projectKey` | Required | Identifies the receiving project. Anyone with this key can submit telemetry. |
| `endpoint` | See below | Full URL ending in `/api/ingest`. |
| `environment` | `production` | Distinguishes staging, development and production traffic. |
| `release` | `unknown` | Version or commit identifier used for release comparisons. |
| `captureUnhandled` | `true` | Listen for browser errors and unhandled promise rejections. Disable this if another error boundary reports them. |
| `instrumentFetch` | `false` | Measure global fetch calls through receipt of response headers. Network failures record status 0. |
| `beforeSend` | Unset | Synchronously edit or discard events before queueing them. |

Hosted keys beginning with `relay_observe_` automatically send events to `https://relay-observe.vercel.app/api/ingest`. An explicit endpoint or Node `RELAY_ENDPOINT` overrides that destination. For other keys, browsers default to `/api/ingest` on the application's own origin. Set an explicit endpoint when the dashboard runs on a different origin. Node uses `RELAY_ENDPOINT` or `http://localhost:3000/api/ingest`. In Node, call `Relay.captureException(error)` in your own error handlers.

## Trace a request

Measure the total request duration and provide spans to populate the waterfall under **Traces**. All timings are milliseconds. Each start time is an offset from the beginning of the request.

```ts
Relay.captureRequest({
  method: "POST",
  path: "/orders",
  status: 201,
  duration: 112,
  spans: [
    { name: "Check inventory", service: "postgres", start: 5, duration: 18 },
    { name: "Authorize payment", service: "payments", start: 26, duration: 80 },
  ],
});
```

## Control what leaves your app

The SDK strips hosts, query strings and fragments from HTTP path fields. It masks common credentials in text, including bearer tokens, authorization and cookie headers, common password and API key assignments, and credentials in URLs. These rules can miss application-specific secrets and personal information. Use route templates and sanitized error messages, especially when capturing browser events automatically.

Provide a synchronous `beforeSend` hook to apply project-specific rules. It receives a redacted event. Return an event of the same type or `null` to discard it. Relay filters the returned fields again before queueing. A thrown error drops the event.

```ts
import { Relay, type RelayEvent } from "@otailor/relay";

function beforeSend(event: RelayEvent): RelayEvent | null {
  if (event.path?.startsWith("/admin/")) return null;
  if (event.type === "request") {
    if (event.path === "/health") return null;
    event.path = event.path.replace(/^\/users\/\d+/, "/users/:id");
  } else if (event.name === "PaymentError") {
    event.message = "Payment failed";
    delete event.stack;
  }
  return event;
}

Relay.init({
  projectKey: "project_123",
  endpoint: "https://relay.example.com/api/ingest",
  beforeSend,
});
```

## Delivery and shutdown

- `captureException` and `captureRequest` return `true` when queued. A filtered or invalid event, a full queue, or an uninitialized client returns `false`.
- The in-memory queue holds up to 200 events. Relay sends batches of up to 50 events and 256 KiB after two seconds or when the queue reaches 50 events. Network errors, HTTP 408, 429 and 5xx responses trigger up to three automatic retries with stable event IDs.
- Call `await Relay.flush()` before a script or serverless handler exits. It resolves to `false` if a delivery attempt fails. Node timers do not keep the process running. Browser page exit delivery is best effort.
- `await Relay.close()` removes browser listeners, restores fetch instrumentation when Relay still owns it and attempts a final delivery. Reinitialize before capturing more events.
