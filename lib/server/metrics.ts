import type { Issue, Metrics, Point, Segment, Summary, Trace } from "../types";
import type { Query } from "./database";

const aggregate = `
  count(duration)::int AS requests, count(fingerprint)::int AS errors,
  count(*) FILTER (WHERE status >= 500 OR status=0)::int AS failed,
  coalesce(percentile_cont(0.50) WITHIN GROUP (ORDER BY duration),0) AS p50,
  coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY duration),0) AS p95,
  coalesce(percentile_cont(0.99) WITHIN GROUP (ORDER BY duration),0) AS p99`;

const empty: Summary = {
  requests: 0,
  errors: 0,
  failed: 0,
  p50: 0,
  p95: 0,
  p99: 0,
};
const cache = new Map<
  string,
  { expires: number; metrics: Metrics; bytes: number }
>();
let size = 0;
type Filters = { hours: number; environment?: string; release?: string };

export async function metrics(
  query: Query,
  id: string,
  revision: string,
  filters: Filters,
): Promise<Metrics> {
  const now = Date.now();
  const cacheKey = JSON.stringify([id, revision, filters]);
  const entry = cache.get(cacheKey);
  if (entry && entry.expires > now) return entry.metrics;
  if (entry) {
    cache.delete(cacheKey);
    size -= entry.bytes;
  }

  const width = filters.hours * 3600000;
  const start = now - width;
  const step = width / 120;
  const period = "project_id=$1 AND occurred >= $2 AND occurred <= $3";
  const scope =
    period +
    " AND ($4::text IS NULL OR environment=$4) AND ($5::text IS NULL OR release=$5)";
  const params = [
    id,
    start,
    now,
    filters.environment ?? null,
    filters.release ?? null,
  ];

  // Group both windows and their totals in SQL. Percentiles are computed from
  // individual durations, including for totals, never averaged across buckets.
  const rows = await query<
    Summary & { current: boolean; bucket: number | null }
  >(
    `
    SELECT occurred >= $6 AS current, least(239,floor((occurred-$2)/$7)::int) AS bucket,
      ${aggregate} FROM relay_events WHERE ${scope}
      GROUP BY GROUPING SETS ((1,2),(1))
  `,
    [id, start - width, now, params[3], params[4], start, step],
  );

  const series: Point[] = Array.from({ length: 240 }, (_, i) => ({
    ...empty,
    time: start - width + i * step,
  }));
  let total = empty,
    prior = empty;
  for (const { current, bucket, ...summary } of rows) {
    if (bucket !== null) Object.assign(series[bucket], summary);
    else if (current) total = summary;
    else prior = summary;
  }

  const segments = (
    column: "environment" | "release",
    other: "environment" | "release",
  ) =>
    query<Segment>(
      `
      SELECT ${column} AS name, ${aggregate} FROM relay_events WHERE ${period}
        AND ($4::text IS NULL OR ${other}=$4)
      GROUP BY ${column} ORDER BY count(*) DESC, name LIMIT 100
    `,
      [id, start, now, filters[other] ?? null],
    );

  const readTraces = () =>
    query<{ payload: Trace }>(
      `
    SELECT payload FROM relay_events WHERE ${scope} AND duration IS NOT NULL
    ORDER BY occurred DESC LIMIT 100
  `,
      params,
    );

  type Group = Pick<Issue, "id" | "firstSeen" | "lastSeen" | "events"> & {
    payload: Pick<
      Issue,
      "name" | "message" | "path" | "stack" | "environment" | "release"
    >;
    buckets: Record<string, number>;
  };
  const readGroups = () =>
    query<Group>(
      `
    WITH counts AS (
      SELECT fingerprint, least(29,floor((occurred-$2)/$6)::int) AS bucket,
        count(*) AS n, min(occurred) AS first, max(occurred) AS last
      FROM relay_events WHERE ${scope} AND fingerprint IS NOT NULL GROUP BY 1,2
    ), recent AS (
      SELECT fingerprint AS id, min(first) AS "firstSeen", max(last) AS "lastSeen",
        sum(n)::int AS events, jsonb_object_agg(bucket,n) AS buckets
      FROM counts GROUP BY fingerprint ORDER BY max(last) DESC LIMIT 100
    )
    SELECT recent.*, sample.payload FROM recent
    CROSS JOIN LATERAL (
      SELECT payload FROM relay_events WHERE ${scope} AND fingerprint=recent.id
      ORDER BY occurred DESC LIMIT 1
    ) sample ORDER BY "lastSeen" DESC
  `,
      [...params, step * 4],
    );

  const [traces, groups, environments, releases] = await Promise.all([
    total.requests ? readTraces() : [],
    total.errors ? readGroups() : [],
    segments("environment", "release"),
    segments("release", "environment"),
  ]);
  const issues = groups.map(({ payload, buckets, ...group }) => ({
    ...group,
    name: payload.name,
    message: payload.message,
    environment: payload.environment,
    release: payload.release,
    path: payload.path ?? "",
    stack: payload.stack ?? "",
    resolved: false,
    trend: Array.from({ length: 30 }, (_, i) => buckets[i] ?? 0),
  }));

  const result = {
    points: series.slice(120),
    previous: series.slice(0, 120),
    total,
    prior,
    issues,
    traces: traces.map(({ payload }) => payload),
    environments,
    releases,
  };
  const bytes = Buffer.byteLength(JSON.stringify(result));
  // Bound memory even with many filters and large error stacks.
  if (!cache.has(cacheKey)) {
    cache.set(cacheKey, { metrics: result, expires: now + 5000, bytes });
    size += bytes;
    for (const [key, item] of cache) {
      if (size <= 8 * 1024 * 1024) break;
      cache.delete(key);
      size -= item.bytes;
    }
  }
  return result;
}
