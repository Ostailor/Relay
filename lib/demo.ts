import type {
  Dashboard,
  Issue,
  Metrics,
  Point,
  Segment,
  Summary,
  Trace,
} from "./types";

// The sample project is the only one that gets synthetic traffic. Each row describes
// one slice of its daily traffic, so the issue counts and comparison tables reconcile.
const environments = ["production", "staging", "development"];
const releases = ["v2.4.1", "v2.4.0", "v2.3.9"];
const traffic: Array<
  [
    env: number,
    version: number,
    requests: number,
    errors: number,
    ageSeconds: number,
    name: string,
    message: string,
    path: string,
    frame: string,
    caller: string,
  ]
> = [
  [
    0,
    0,
    372489,
    1482,
    12,
    "TypeError",
    "Cannot read properties of undefined (reading 'id')",
    "/api/users/me",
    "getUser (src/lib/auth.ts:42:18)",
    "getProfile (src/api/users.ts:87:22)",
  ],
  [
    0,
    0,
    293619,
    1024,
    49,
    "DatabaseError",
    "Connection pool timeout",
    "/api/orders",
    "acquire (src/db/pool.ts:118:11)",
    "listOrders (src/api/orders.ts:34:19)",
  ],
  [
    0,
    1,
    240166,
    826,
    134,
    "ReferenceError",
    "window is not defined",
    "/dashboard",
    "readTheme (src/hooks/useTheme.ts:14:7)",
    "Dashboard (src/pages/dashboard.tsx:76:12)",
  ],
  [
    0,
    0,
    106320,
    624,
    257,
    "NetworkError",
    "Failed to fetch payment details",
    "/api/payments",
    "request (src/lib/payments.ts:83:13)",
    "getPayment (src/api/payments.ts:141:8)",
  ],
  [
    0,
    2,
    69014,
    455,
    412,
    "SyntaxError",
    "Unexpected end of JSON input",
    "/api/webhooks",
    "parseBody (src/http/json.ts:12:23)",
    "handleWebhook (src/api/webhooks.ts:39:20)",
  ],
  [
    1,
    0,
    60714,
    313,
    651,
    "RangeError",
    "Maximum call stack size exceeded",
    "/settings",
    "merge (src/utils/config.ts:58:19)",
    "loadSettings (src/pages/settings.tsx:34:14)",
  ],
  [
    0,
    1,
    57482,
    243,
    958,
    "TimeoutError",
    "Search request exceeded 5000 ms",
    "/api/search",
    "query (src/services/search.ts:208:9)",
    "search (src/api/search.ts:64:16)",
  ],
  [
    1,
    1,
    34275,
    183,
    1680,
    "ValidationError",
    "Missing required field: email",
    "/api/signup",
    "validate (src/schema/user.ts:31:10)",
    "signup (src/api/signup.ts:26:22)",
  ],
  [
    1,
    2,
    22819,
    116,
    1920,
    "AuthenticationError",
    "Session token expired",
    "/api/session",
    "verify (src/lib/session.ts:97:22)",
    "authenticate (src/middleware/auth.ts:12:4)",
  ],
  [
    2,
    0,
    13124,
    71,
    2440,
    "CacheError",
    "Redis connection closed unexpectedly",
    "/api/products",
    "getCached (src/lib/redis.ts:30:8)",
    "getProducts (src/api/products.ts:9:30)",
  ],
  [
    2,
    1,
    9009,
    45,
    3480,
    "URIError",
    "URI malformed",
    "/api/redirect",
    "parsePath (src/http/params.ts:28:15)",
    "redirect (src/api/redirect.ts:63:16)",
  ],
  [
    2,
    2,
    5661,
    23,
    4760,
    "TypeError",
    "items.map is not a function",
    "/cart",
    "renderCart (src/cart/items.tsx:49:14)",
    "Cart (src/pages/cart.tsx:23:25)",
  ],
];
const buckets = 120;

function noise(seed: number) {
  const value = Math.sin(seed * 374.93 + 7.61) * 38475.96;
  return value - Math.floor(value);
}

// Apportion whole events by cumulative weight to avoid rounding drift.
function distribute(total: number, weights: number[]) {
  const scale = total / weights.reduce((sum, value) => sum + value, 0);
  let cursor = 0;
  return weights.map((value) => {
    const start = Math.round(cursor);
    cursor += value * scale;
    return Math.round(cursor) - start;
  });
}

function combine(rows: Summary[]): Summary {
  const sum = (metric: "requests" | "errors" | "failed") =>
    rows.reduce((n, row) => n + row[metric], 0);
  const requests = sum("requests");
  const sole = rows.find(
    (row) => row.requests > 0 && row.requests === requests,
  );
  // Only a visual approximation for the sample project. Real project percentiles
  // are computed over the underlying requests on the server.
  const blend = (metric: "p50" | "p95" | "p99") =>
    sole?.[metric] ??
    (requests
      ? Math.round(
          rows.reduce((n, row) => n + row.requests * row[metric], 0) / requests,
        )
      : 0);
  return {
    requests,
    errors: sum("errors"),
    failed: sum("failed"),
    p50: blend("p50"),
    p95: blend("p95"),
    p99: blend("p99"),
  };
}

function segments(rows: Segment[]): Segment[] {
  const names = new Set(rows.map((row) => row.name));
  return Array.from(names, (name) => ({
    name,
    ...combine(rows.filter((row) => row.name === name)),
  })).sort((a, b) => b.requests - a.requests);
}

const loadProfile = [
  0.68, 0.84, 0.7, 1.05, 1.19, 0.87, 0.94, 0.68, 0.49, 0.43, 0.57, 0.74, 0.63,
  0.96, 1.25, 1.04, 1.41, 1.16, 1.56, 1.22, 0.94, 1.16, 0.86, 0.98, 0.81, 1.16,
  1.39, 1.06, 1.32, 1.05, 1.27,
];

function series(
  summary: Summary,
  start: number,
  range: number,
  seed: number,
  issues?: Issue[],
): Point[] {
  const previous = !issues;
  const shape = Array.from({ length: buckets }, (_, i) => {
    const x = previous ? (i + 4 + 3 * Math.sin(i / 9)) % buckets : i;
    const j = Math.floor(x / 4);
    const load =
      loadProfile[j] + (loadProfile[j + 1] - loadProfile[j]) * (x / 4 - j);
    const n = i * 5 + seed + (previous ? 1000 : 0);
    const spike = Math.max(0, (noise(n) - 0.9) * 10) ** 2;
    return {
      volume: load + 0.24 * (noise(n + 1) - 0.5) + 0.31 * spike,
      errors: (0.5 + load) * (0.22 + noise(n + 2) + spike),
      failed: 0.15 + noise(n + 3) ** 3 + spike,
      latency:
        1 + (load - 1) * 0.35 + 0.35 * (noise(n + 4) - 0.5) + spike * 0.95,
    };
  });
  const counts = distribute(
    summary.requests,
    shape.map((p) => p.volume),
  );
  const errorWeights = shape.map((p) => p.errors);
  // An issue's trend bar spans four chart buckets.
  const errors = issues
    ? Array.from({ length: 30 }, (_, j) =>
        distribute(
          issues.reduce((n, issue) => n + issue.trend[j], 0),
          errorWeights.slice(j * 4, j * 4 + 4),
        ),
      ).flat()
    : distribute(summary.errors, errorWeights);
  const failed = distribute(
    summary.failed,
    shape.map((p) => p.failed),
  );
  return shape.map(({ latency }, i) => ({
    time: start + (i * range) / buckets,
    requests: counts[i],
    errors: errors[i],
    failed: failed[i],
    p50:
      counts[i] &&
      Math.round(
        summary.p50 * (0.56 + 0.38 * latency + 0.18 * (noise(i) - 0.5)),
      ),
    p95: counts[i] && Math.round(summary.p95 * latency),
    p99:
      counts[i] &&
      Math.round(summary.p99 * (latency + 0.22 * (noise(i + 500) - 0.5))),
  }));
}

const routes: Array<[string, string, string, string]> = [
  ["POST", "/api/checkout", "INSERT orders", "POST /payments"],
  ["GET", "/api/users/me", "SELECT users", "GET /permissions"],
  ["GET", "/api/orders", "SELECT orders", "GET /shipping"],
  ["GET", "/api/products", "SELECT products", "GET /inventory"],
  ["PATCH", "/api/settings", "UPDATE settings", "PUT /profile"],
  ["POST", "/api/auth/login", "SELECT accounts", "POST /session"],
];

function trace(
  index: number,
  timestamp: number,
  environment: string,
  release: string,
  failed: boolean,
): Trace {
  const [method, path, sql, api] = routes[index % routes.length];
  const duration = failed
    ? 1240
    : Math.round(52 + 329 * noise(index + 65) ** 2);
  const span = (
    service: string,
    name: string,
    start: number,
    length: number,
  ) => ({
    service,
    name,
    start: Math.round(start * duration),
    duration: Math.round(length * duration),
  });
  return {
    id: "demo-" + Math.floor(noise(index) * 1e13).toString(16),
    method,
    path,
    timestamp,
    duration,
    environment,
    release,
    status: failed ? 504 : method === "POST" && index % 6 === 0 ? 201 : 200,
    spans: [
      span("api", method + " " + path, 0, 1),
      span("auth", "Verify session", 0.02, 0.12),
      span("redis", "GET session", 0.05, 0.05),
      span("postgres", sql, 0.16, failed ? 0.81 : 0.28),
      ...(failed
        ? []
        : [
            span("http", api, 0.46, 0.38),
            span("redis", "SET cache", 0.86, 0.05),
            span("api", "Serialize response", 0.93, 0.06),
          ]),
    ],
  };
}

export function demoMetrics(
  hours: number,
  environment: string,
  release: string,
  now: number,
): Metrics {
  const days = hours / 24;
  const range = hours * 3600000;
  const variation = hours === 24 ? 0 : noise(hours) - 0.5;
  const rows = traffic.map(
    (
      [env, version, volume, count, age, name, message, path, frame, caller],
      i,
    ) => {
      const requests = Math.round(volume * days * (1 + 0.35 * variation));
      const events = Math.max(
        1,
        Math.round(count * days * (1 - 0.2 * variation)),
      );
      const latency =
        1 +
        [-0.03, 0.12, 0.32][env] +
        [0, 0.04, -0.1][version] +
        0.24 * variation;
      const summary = {
        requests,
        errors: events,
        failed: Math.round(requests * (0.00019 + env * 0.0001)),
        p50: Math.round(82 * latency),
        p95: Math.round(251 * latency),
        p99: Math.round(415 * latency),
      };
      const lastSeen = now - Math.round(age * Math.min(1000, range / 5200));
      const lastBucket = Math.floor(30 * (1 - (now - lastSeen) / range));
      const trend = distribute(
        events - 1,
        Array.from({ length: 30 }, (_, j) =>
          j <= lastBucket ? noise(j + 30 * i + variation) ** 2 + 0.05 : 0,
        ),
      );
      trend[lastBucket]++;
      const firstBucket = trend.findIndex((n) => n > 0);
      const issue: Issue = {
        id: "demo-" + (i + 1),
        name,
        message,
        path,
        stack: [
          name + ": " + message,
          frame,
          caller,
          "async handleRequest (src/server.ts:102:9)",
          "async processTicksAndRejections (node:internal/process/task_queues:95:5)",
        ].join("\n    at "),
        events,
        environment: environments[env],
        release: releases[version],
        resolved: false,
        lastSeen,
        firstSeen:
          events === 1 ? lastSeen : now - range + (firstBucket * range) / 30,
        trend,
      };
      return { summary, issue };
    },
  );

  const byEnv = rows.filter(
    ({ issue }) => !environment || issue.environment === environment,
  );
  const byRelease = rows.filter(
    ({ issue }) => !release || issue.release === release,
  );
  const selected = byEnv.filter(
    ({ issue }) => !release || issue.release === release,
  );
  const total = combine(selected.map((row) => row.summary));
  const issues = selected.map((row) => row.issue);
  const prior = {
    requests: Math.round(total.requests / (1.146 + 0.32 * variation)),
    errors: Math.round(total.errors / (1.012 - 0.12 * variation)),
    failed: Math.round(total.failed * 1.31),
    p50: Math.round(total.p50 * 0.98),
    p95: Math.round(total.p95 / (1.078 + 0.27 * variation)),
    p99: Math.round(total.p99 / 1.056),
  };
  const seed =
    (environments.indexOf(environment) + 1) * 40 +
    (releases.indexOf(release) + 1) * 160 +
    variation;
  return {
    total,
    prior,
    issues,
    points: series(total, now - range, range, seed, issues),
    previous: series(prior, now - 2 * range, range, seed),
    environments: segments(
      byRelease.map((row) => ({ name: row.issue.environment, ...row.summary })),
    ),
    releases: segments(
      byEnv.map((row) => ({ name: row.issue.release, ...row.summary })),
    ),
    traces: Array.from({ length: 24 }, (_, i) => {
      const issue = rows[i % rows.length].issue;
      return trace(
        i,
        now - (i * i + 3 * i + 4) * 1000,
        issue.environment,
        issue.release,
        i % 13 === 2 && i < 13 * total.failed,
      );
    }).filter(
      (t) =>
        (!environment || t.environment === environment) &&
        (!release || t.release === release),
    ),
  };
}

export function withDemo(
  data: Dashboard,
  hours: number,
  environment: string,
  release: string,
  now: number,
): Dashboard {
  if (!data.project.demo) return data;
  const demo = demoMetrics(hours, environment, release, now);
  const merge = (sample: Point[], actual: Point[]) =>
    sample.map((row, i) => {
      const point = actual[i];
      return point ? { time: point.time, ...combine([row, point]) } : row;
    });
  const issues = demo.issues.map((issue) => ({
    ...issue,
    resolved: data.resolvedIds.includes(issue.id),
  }));
  return {
    ...data,
    points: merge(demo.points, data.points),
    previous: merge(demo.previous, data.previous),
    total: combine([demo.total, data.total]),
    prior: combine([demo.prior, data.prior]),
    environments: segments([...demo.environments, ...data.environments]),
    releases: segments([...demo.releases, ...data.releases]),
    issues: [...data.issues, ...issues].sort((a, b) => b.lastSeen - a.lastSeen),
    traces: [...data.traces, ...demo.traces].sort(
      (a, b) => b.timestamp - a.timestamp,
    ),
  };
}
