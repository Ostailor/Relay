import { createHash } from "node:crypto";
import { z } from "zod";
import { database, type Query } from "./database";
import { ApiError, limitRate } from "./http";

const text = (max: number) => z.string().trim().min(1).max(max);
// Apply the SDK's path privacy defaults to direct HTTP senders, too.
const path = text(2048).transform((value) => {
  try {
    const parsed = new URL(value, "https://relay.invalid");
    return ["https:", "http:"].includes(parsed.protocol)
      ? parsed.pathname.slice(0, 2048)
      : "/";
  } catch {
    return "/";
  }
});
const duration = z.number().min(0).max(86400000);
const common = {
  id: z.uuid(),
  timestamp: z.number().int().nonnegative(),
  environment: text(128).default("production"),
  release: text(128).default("unknown"),
};
const exception = z.object({
  ...common,
  type: z.literal("error"),
  name: text(256),
  message: z.string().max(4096),
  stack: z.string().max(32768).optional(),
  path: path.optional(),
});
const request = z.object({
  ...common,
  type: z.literal("request"),
  method: text(16)
    .regex(/^[a-z]+$/i)
    .toUpperCase(),
  path,
  duration,
  status: z.number().int().min(0).max(599),
  spans: z
    .array(
      z.object({
        name: text(256),
        service: text(128),
        start: duration,
        duration,
      }),
    )
    .max(100)
    .default([]),
});
const batch = z.object({
  projectKey: text(128),
  events: z
    .array(z.discriminatedUnion("type", [exception, request]))
    .min(1)
    .max(50),
});

export function fingerprint(
  event: Pick<z.infer<typeof exception>, "name" | "message" | "stack">,
) {
  const frame =
    event.stack
      ?.split("\n")
      .find(
        (line) =>
          /^\s*at /.test(line) || (line.includes("@") && /:\d+/.test(line)),
      )
      ?.trim() ?? "";
  const normalized = [event.name, event.message, frame]
    .join("\n")
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/gi, "?")
    .replace(/\b(?:\d+|0x[0-9a-f]+)\b/gi, "?");
  return createHash("sha256").update(normalized).digest("hex");
}

// A unique partial index prevents duplicate incidents while a rule is open.
async function evaluateRules(
  query: Query,
  projectId: string,
  timestamp: number,
) {
  await query(
    `
    WITH sample AS (
      SELECT COUNT(fingerprint) AS errors, COUNT(duration) AS requests,
        percentile_cont(0.95) WITHIN GROUP (ORDER BY duration) AS p95
      FROM relay_events WHERE project_id=$1 AND occurred >= $2
    ), thresholds AS (
      SELECT r.*, CASE metric
        WHEN 'p95' THEN s.p95
        WHEN 'errorRate' THEN 100.0 * s.errors / NULLIF(s.requests,0)
        ELSE s.errors END AS value,
        CASE metric WHEN 'p95' THEN 'P95 latency' WHEN 'errorRate' THEN 'Error rate' ELSE 'Errors' END AS label,
        CASE metric WHEN 'p95' THEN ' ms' WHEN 'errorRate' THEN '%' ELSE '' END AS unit
      FROM relay_rules r CROSS JOIN sample s WHERE r.project_id=$1 AND enabled
    )
    INSERT INTO relay_incidents(project_id,rule_id,title,message,severity,status,created_at,updated_at)
    SELECT project_id, id, label || ' exceeded ' || threshold || unit,
      label || ' reached ' || round(value::numeric,2) || unit || ' over five minutes.',
      'major','investigating',$3,$3
    FROM thresholds WHERE value > threshold ON CONFLICT DO NOTHING
  `,
    [projectId, timestamp - 300000, timestamp],
  );
}

export async function ingest(data: unknown) {
  const { events, projectKey } = batch.parse(data);
  const db = await database();
  const [project] = await db.query<{ id: string }>(
    "SELECT id FROM relay_projects WHERE project_key=$1",
    [projectKey],
  );
  if (!project) throw new ApiError(401, "Invalid project key.");
  // Large stacks and traces cost more storage than tiny request events.
  const units = Math.max(
    events.length,
    Math.ceil(Buffer.byteLength(JSON.stringify(events)) / 4096),
  );
  await limitRate("ingest:" + project.id, units, 6000);

  const now = Date.now();
  const rows = events.map((event) => ({
    ...event,
    timestamp: Math.min(now, event.timestamp),
    fingerprint: event.type === "error" ? fingerprint(event) : null,
  }));

  return db.transaction(async (query) => {
    // Serialize per-project alert decisions and invalidate any previous dashboard cache.
    const updated = await query(
      "UPDATE relay_projects SET revision=revision+1 WHERE id=$1 AND project_key=$2 RETURNING id",
      [project.id, projectKey],
    );
    if (!updated.length) throw new ApiError(401, "Invalid project key.");
    const inserted = await query<{ fingerprint: string | null }>(
      `
      INSERT INTO relay_events(project_id,id,occurred,environment,release,fingerprint,duration,status,payload)
      SELECT $1,(e->>'id')::uuid,(e->>'timestamp')::float8,e->>'environment',e->>'release',
        e->>'fingerprint',(e->>'duration')::float8,(e->>'status')::int,e - 'fingerprint'
      FROM jsonb_array_elements($2::jsonb) AS e
      ON CONFLICT DO NOTHING RETURNING fingerprint
    `,
      [project.id, JSON.stringify(rows)],
    );
    const errors = inserted.flatMap((row) =>
      row.fingerprint ? [row.fingerprint] : [],
    );
    if (errors.length) {
      await query(
        "DELETE FROM relay_resolutions WHERE project_id=$1 AND fingerprint=ANY($2::text[])",
        [project.id, errors],
      );
    }
    if (inserted.length) await evaluateRules(query, project.id, now);
    return {
      accepted: inserted.length,
      duplicates: events.length - inserted.length,
    };
  });
}
