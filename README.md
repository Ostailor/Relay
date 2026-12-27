# <img src="app/icon.svg" width="32" height="32" alt=""> Relay

Monitor JavaScript and TypeScript apps in the browser and on Node.js. Relay groups exceptions, shows where requests spend their time, and opens incidents when error or latency thresholds are crossed.

**[Explore the live demo](https://relay-observe.vercel.app/demo)** · **[Get the npm package](https://www.npmjs.com/package/@otailor/relay)** · [Open the dashboard](https://relay-observe.vercel.app) · [SDK reference](packages/sdk/README.md) · [Run locally](#run-locally)

[![Relay overview showing 24 hours of sample request volume, response time percentiles and recent errors](docs/images/overview.png)](https://relay-observe.vercel.app/demo)

## Try an investigation

The [demo](https://relay-observe.vercel.app/demo) runs in your browser with sample traffic. No account is required. You can resolve issues and update incidents without affecting anyone else. Reload to reset the data.

### Where did the request spend its time?

Open [Traces](https://relay-observe.vercel.app/demo#traces), select **Network & 5xx**, and expand the `GET /api/orders` request that returned **504**. Click the `SELECT orders` span. The query ran for **1,004 ms** of the **1,240 ms** request, accounting for **81%** of its duration.

[![Waterfall for GET /api/orders with the PostgreSQL span expanded, showing its start, end and duration](docs/images/order-trace.png)](https://relay-observe.vercel.app/demo#traces)

### How often has this error happened?

In [Errors](https://relay-observe.vercel.app/demo#errors), open the first `TypeError`. Relay grouped **1,482 events** from the last 24 hours. The first stack frame points to `getUser` in `src/lib/auth.ts`. Select **Resolve issue**, then open **Resolved** to find it again.

<details>
<summary>View the grouped error and stack trace</summary>

![TypeError on /api/users/me in release v2.4.1 with event count, first and last occurrence, and stack trace](docs/images/error-group.png)

</details>

## Connect your app

[Create a Relay account](https://relay-observe.vercel.app) and copy your project key from **Documentation**. Install the SDK in the application you want to monitor.

```sh
npm install @otailor/relay
```

Initialize Relay once at startup. This example sends a test exception and a request with one database span. All timings are in milliseconds.

```ts
import { Relay } from "@otailor/relay";

Relay.init({
  projectKey: "YOUR_HOSTED_PROJECT_KEY",
  environment: "development",
  release: "v1.0.0",
});

Relay.captureException(new TypeError("Missing cart total"));
Relay.captureRequest({
  method: "GET",
  path: "/orders",
  status: 200,
  duration: 86,
  spans: [
    { service: "db", name: "SELECT orders", start: 8, duration: 52 },
  ],
});

await Relay.flush();
```

Look for the exception in **Errors** and the request in **Traces**. The dashboard refreshes every five seconds while visible. Call `flush()` before a script ends or a serverless handler returns.

Browser clients capture unhandled errors by default. Set `instrumentFetch: true` to record fetch timings. Project keys allow event submission only. Use [`beforeSend`](packages/sdk/README.md#control-what-leaves-your-app) to remove sensitive data specific to your application.

## Architecture

The hosted service runs Next.js on Vercel, with Neon PostgreSQL for durable storage and Upstash Redis for shared rate limits.

### From SDK to database

![The SDK sends a batch to the Next.js ingestion handler, which checks Redis counters and commits events and incident updates in PostgreSQL](docs/images/ingestion.svg)

- **Batching.** The [SDK transport](packages/sdk/src/transport.ts) flushes after two seconds or when the queue reaches 50 events. Each request carries at most 256 KiB.
- **Retries and grouping.** Retries keep the original event UUID. PostgreSQL ignores duplicate IDs within a project. The [ingestion service](lib/server/ingest.ts) groups distinct occurrences by normalized exception name, message and first stack frame. A new occurrence reopens a resolved issue.
- **Alerts.** When a batch inserts new events, Relay checks the previous five minutes across the project. Error count, error rate or P95 latency above a configured threshold opens one active incident per rule. Teams update and resolve incidents in the dashboard.

### Team access and public status

![The dashboard verifies workspace membership. The public status API checks publication and returns the project name, request success and incident history.](docs/images/access.svg)

The [dashboard API](lib/server/dashboard.ts) checks the session and workspace membership before reading telemetry. Owners can invite teammates, rotate project keys, and publish or unpublish a status page at `/status/<project-id>`. **Published incident messages are public.** Stack traces and request spans stay in the team dashboard.

| Metric | How Relay calculates it |
| --- | --- |
| P50, P95, P99 | PostgreSQL computes each percentile directly from request durations in the selected window. |
| Error rate | Reported exceptions per 100 requests. A single request can produce multiple exceptions. |
| Uptime | Percentage of recorded requests that avoided a network failure or HTTP 5xx response. The public page uses the last 24 hours. |

[Metrics queries](lib/server/metrics.ts) divide each time window into 120 buckets. A five-second, in-process cache uses the project revision and filters as part of its key, so a new batch invalidates the previous results.

## Run locally

Use Node.js 22. The [`.nvmrc`](.nvmrc) pins the version used in CI. Local development uses embedded PostgreSQL through PGlite and in-memory rate limits.

```sh
git clone https://github.com/Ostailor/Relay.git
cd Relay
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open [localhost:3000](http://127.0.0.1:3000). The first API request creates `.relay/`. To send the quickstart events to the local **acme-web** sample project, replace the `Relay.init` call with this one.

```ts
Relay.init({
  projectKey: "project_123",
  endpoint: "http://127.0.0.1:3000/api/ingest",
  environment: "development",
});
```

**Local demo mode shares one guest account.** Keep it on a trusted machine. Choose **acme-web → New project** for a dataset without sample traffic. To test separate accounts, use a fresh data directory and set `RELAY_DEMO=false`.

### Self-hosting

Set `DATABASE_URL`, `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` on the server. Vercel Marketplace installations can use `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Leave `RELAY_HOSTED_ORIGIN` unset on your own deployment and use the SDK endpoint from **Documentation**.

See the [backend guide](db/README.md) for access controls, retention, rate limits and deployment settings. The [example environment file](.env.example) lists the configuration keys. Check `GET /api/health` after deployment to verify storage connectivity.

### Development checks

```sh
npm run typecheck
npm test
npm run build
```

Run `npm start` to serve the production build. Stop the development server first if both processes would use the same embedded database.

[GitHub Actions](https://github.com/Ostailor/Relay/actions/workflows/ci.yml) runs Vitest, repeats the integration tests against PostgreSQL 17, builds the app, and checks the [SDK package](packages/sdk) with an npm publish dry run.

<details>
<summary>Publish a new SDK version</summary>

Increment the SDK version, update the lockfile, and run the checks above. Confirm the signed-in npm account has publish access to `@otailor/relay`.

```sh
npm login
npm whoami
npm publish --dry-run -w @otailor/relay --access public
npm publish -w @otailor/relay --access public
```

</details>
