# Relay

Relay is a self-hosted application monitoring platform with a JavaScript and TypeScript SDK. It records exceptions and request timing, groups similar failures, and opens incidents when telemetry crosses a configured threshold.

## Try the hosted service

[Create an account](https://relay-observe.vercel.app) or [explore an isolated demo](https://relay-observe.vercel.app/demo). Each demo runs in one tab with sample traffic. Its changes disappear on reload.

1. Create a personal account and open **Documentation**.
2. Install the SDK in your application with `npm install @otailor/relay`.
3. Copy your project key and initialize the SDK at startup.

```ts
import { Relay } from "@otailor/relay";

Relay.init({ projectKey: "YOUR_HOSTED_PROJECT_KEY" });
Relay.captureException(new Error("Hello from Relay"));
await Relay.flush();
```

New keys beginning with `relay_observe_` identify this hosted service. Existing keys and self-hosted deployments use the explicit endpoint printed in **Documentation**. Owners can rotate a compromised key in **Settings**. Update every instrumented app after rotation. The old key stops working immediately.

The SDK removes common credentials from event strings before delivery. Apply additional redaction with `beforeSend` for application-specific data. The [SDK guide](packages/sdk/README.md) covers browser and Node usage.

## Run locally

Use Node.js 22.22.2. If you use nvm, run `nvm use` in this directory first.

```sh
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open [the dashboard](http://127.0.0.1:3000). The first request creates an embedded PostgreSQL database in `.relay/`. No external services are required for this local setup.

The default **acme-web** project includes simulated traffic. Its project key is `project_123`. Choose **acme-web → New project** to start with an empty dataset. The Documentation tab provides a setup snippet with the new project key and the server’s ingestion URL.

**Local demo mode shares one guest account with every visitor.** Keep it on a trusted machine. For isolated accounts, use a fresh database and set `RELAY_DEMO=false` or configure PostgreSQL. See [database setup, access controls and operating limits](db/README.md).

## Monitor another app

Install the [published SDK](https://www.npmjs.com/package/@otailor/relay) in the application you want to monitor. For a local Relay server, set the ingestion endpoint as shown below.

```sh
npm install @otailor/relay
```

```ts
import { Relay } from "@otailor/relay";

Relay.init({
  projectKey: "project_123",
  endpoint: "http://127.0.0.1:3000/api/ingest",
  environment: "staging",
  release: "v1.2.0",
});

Relay.captureException(new TypeError("Missing cart total"));
Relay.captureRequest({
  method: "POST",
  path: "/checkout",
  duration: 250,
  status: 500,
  spans: [{ service: "db", name: "Load cart", start: 5, duration: 120 }],
});
await Relay.flush();
```

The SDK queues events and attempts delivery every two seconds or at 50 events. Flush before a short-lived process exits. For same-origin browsers or a local Node app using the default server, only `projectKey` is required. See [SDK options and data handling](packages/sdk/README.md) for automatic browser capture, fetch instrumentation, delivery limits and privacy considerations.

## Explore the dashboard

- **Overview** refreshes every five seconds while visible. Click Live to pause. Use the date and environment controls, click legends to hide series, or expand a chart.
- **Errors** groups events by normalized exception name, message and first stack frame. Open a group to inspect its stack, resolve it or reopen it. A new occurrence reopens a resolved group.
- **Performance** and **Releases** compare environments and versions. Select a row to filter the time series. **Traces** displays each request’s spans on a shared timeline.
- **Alerts** evaluates error count, error rate and P95 latency over the last five minutes when a batch arrives. A breach opens an in-app incident. Update or resolve it in **Incidents**.
- **Status page** lets workspace owners publish request success and incident history at `/status/<project-id>`. Treat incident messages as public when sharing is enabled.
- **Settings** exposes project keys and single-use team invitations. Sign out of the shared guest account to create a personal login. Personal users can change their password and revoke other sessions, or permanently delete an account and solo-owned projects. Deletion is blocked for owners of shared workspaces.

## Architecture and checks

Next.js serves the React dashboard, Recharts visualizations, and route handlers. Zod validates telemetry. PostgreSQL deduplicates event IDs and stores each batch in a transaction. The dashboard uses indexed time ranges, SQL percentiles and a bounded metrics cache keyed by project revision. Upstash Redis shares rate limits across processes when configured. Local runs use process memory for limits.

```sh
npm run typecheck
npm test
npm run build
npm start
```

Stop the development server before starting another process on the same embedded database. Configure `DATABASE_URL`, `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` for hosted operation. The [example environment file](.env.example) lists server-side variables.

[GitHub Actions](.github/workflows/ci.yml) runs Vitest with embedded PostgreSQL, repeats the integration suite with PostgreSQL 17, builds the app, checks the SDK package and uploads the tarball as a CI artifact.

## Vercel production

The **relay** project uses Neon PostgreSQL and Upstash for Redis in US East. Vercel provides `DATABASE_URL`, `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Only the original hosted service sets `RELAY_HOSTED_ORIGIN` to `https://relay-observe.vercel.app`. Leave it unset for other deployments so telemetry stays on your infrastructure.

[Check service readiness](https://relay-observe.vercel.app/api/health) for PostgreSQL and Redis availability. Hosted builds with missing storage credentials serve the isolated demo. Connect both integrations and redeploy to enable accounts and telemetry. The local data directory, environment files, CLI state and test artifacts are excluded from source uploads.

## SDK release

The SDK uses the [@otailor/relay](https://www.npmjs.com/package/@otailor/relay) package name. For a new release, increment the SDK version, update the lockfile, and run the tests and production build. Confirm your npm account has publish access. CI only performs a dry run.

```sh
npm login
npm whoami
npm publish --dry-run -w @otailor/relay --access public
npm publish -w @otailor/relay --access public
```
