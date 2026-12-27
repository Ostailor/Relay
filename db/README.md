# Running Relay's backend

## Local development

From the repo root, run `npm ci` and `npm run dev`. The first API request initializes an embedded PostgreSQL database with PGlite in `.relay/`. Use a single server process per data directory. You can change the directory with `RELAY_DATA_DIR`.

The default local demo signs every visitor into the same **Alex Morgan** account. Anyone with access to this server can view or change its workspaces. Keep this mode on a trusted development machine and use synthetic data. The `acme-web` project accepts `project_123`. Its charts and status page include simulated traffic. Its alert rules evaluate only events sent to the ingestion API. Create a new project for clean measurements.

To try account isolation locally, start with `RELAY_DEMO=false` and a fresh data directory. Turning off automatic sign-in leaves any existing sample data and previously published status pages in that directory. To test a second user without restarting, sign out through Settings and use a different username.

## PostgreSQL and Redis

Set these server-side environment variables in `.env.local` or your hosting provider and restart Next.js.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Dedicated PostgreSQL connection URL. Setting this selects the PostgreSQL pool and disables demo seeding and automatic sign-in. |
| `UPSTASH_REDIS_REST_URL` | REST URL of a dedicated Upstash Redis database for shared rate limits. |
| `UPSTASH_REDIS_REST_TOKEN` | Write-capable token for that database. |

Vercel requires `DATABASE_URL` and both Redis variables. It also accepts the `KV_REST_API_URL` and `KV_REST_API_TOKEN` names. Use a pooled PostgreSQL URL with TLS for hosted deployments. Give the connection role permission to create tables and indexes in a dedicated schema accessible only to the Relay service. Each Vercel instance opens at most three concurrent PostgreSQL connections. Other processes use up to eight. On first use, Relay checks the migration marker and runs [schema.sql](./schema.sql) under a transaction-scoped advisory lock only when needed. New databases start empty. Existing embedded data is kept separate. Use TLS, keep database credentials server-side, and plan backups and retention for the event table. Relay stores events until explicitly removed by the database operator.

Outside Vercel, omitting both Redis variables uses local, per-process limits that reset on restart. A partial configuration blocks writes. With Redis configured, Relay atomically increments counters and sets an expiry. Redis command failures fail the request. On Vercel the server also limits each source IP to 1,200 ingestion requests and 120 dashboard changes per minute before parsing the body. Add edge protection for public traffic, and preserve the original host and HTTPS protocol at your reverse proxy.

Check `GET /api/health` after deployment. A healthy hosted response is HTTP 200 with `{"ok":true,"database":"postgres","redis":"upstash"}`. The endpoint runs a small PostgreSQL query and a Redis ping without disclosing credentials. Missing or unreachable dependencies return HTTP 503. A local instance can instead report `embedded` and `local`.

## Access and sharing

- Creating an account initializes a personal workspace and project. Signing in requires an existing account. Usernames are case-insensitive, 2–64 characters. Passwords are 10–256 characters, salted and hashed with scrypt. Sessions use HTTP-only cookies and expire after 30 days. Self-registration is open.
- Owners generate single-use, seven-day invitation links from Settings. Anyone who has the link and signs in to a personal account can join. Share the link privately.
- Members can read every project in an assigned workspace, create projects, resolve issues, change alert rules and manage incidents. Only owners can invite users, publish or unpublish status pages, and rotate project keys. Rotating a key preserves history and immediately stops delivery from clients with the old key. Update all senders. The sample project key is fixed.
- Published status pages expose project name, request success over 24 hours and up to 100 incident reports, including their messages. Write incidents for a public audience. New projects are private by default.

## Ingestion and reporting

`POST /api/ingest` accepts JSON from the SDK. A project key grants write access to telemetry only. Browser clients necessarily expose that key. Scrub personal information, secrets and sensitive paths before calling the SDK.

- A batch contains 1–50 events and at most 256 KiB of JSON. Each project has a fixed-window budget of 6,000 units per minute. A batch costs one unit per submitted event, or one unit per 4 KiB of validated event JSON rounded up, whichever is greater. The server strips query strings, fragments and hosts from HTTP paths. A 429 response includes `Retry-After` in seconds.
- A single transaction inserts the batch, ignores duplicate event UUIDs within the project, reopens recurring issues and evaluates enabled rules. A successful response reports `accepted` and `duplicates`.
- An issue fingerprint uses the exception name, message and first stack frame with numeric and UUID values normalized. Resolutions apply across environments and releases in the project.
- Every new batch checks the previous five minutes. Error count measures exceptions. Error rate measures exceptions per 100 requests and requires at least one request. P95 measures request duration in milliseconds. Values strictly above a threshold open one incident per rule. Resolve incidents manually after recovery. Alert delivery is in-app.
- Request success treats network errors (status 0) and HTTP 5xx responses as failures. Period percentiles use all matching request durations. Charts show 120 buckets for each selected and previous window. Lists are capped at 100 recent error groups and 100 recent requests. A bounded five-second metrics cache includes the project revision in its key so new ingestion bypasses stale entries.

## Tests

`npx vitest run lib/server/server.test.ts` uses an in-memory PGlite database and disables external Redis calls. To exercise the PostgreSQL adapter, set `RELAY_TEST_DATABASE_URL` to an **empty disposable database** before running the same command. The test creates tables and records there. It never uses the application's `DATABASE_URL`.
