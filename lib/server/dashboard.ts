import { z } from "zod";
import { demoMetrics } from "../demo";
import type { Dashboard, Incident, Project, PublicStatus } from "../types";
import { authenticate } from "./auth";
import { database, type Query } from "./database";
import { ApiError } from "./http";
import { metrics } from "./metrics";

const params = z.object({
  hours: z.coerce.number().min(1).max(720).default(24),
  environment: z.string().max(128).optional(),
  release: z.string().max(128).optional(),
  projectId: z.string().max(128).optional(),
});
function incidents(query: Query, project: string) {
  return query<Incident>(
    `
    SELECT id,title,message,status,severity,created_at AS "createdAt",updated_at AS "updatedAt"
    FROM relay_incidents WHERE project_id=$1 ORDER BY (status='resolved'), updated_at DESC LIMIT 100
  `,
    [project],
  );
}

export async function dashboard(
  search: URLSearchParams,
  session?: string,
): Promise<Dashboard> {
  const user = await authenticate(session);
  const { query } = await database();
  const { projectId, ...filters } = params.parse(Object.fromEntries(search));
  const [workspaces, all] = await Promise.all([
    query<Dashboard["workspaces"][number]>(
      `
    SELECT w.id,w.name,m.role FROM relay_members m JOIN relay_workspaces w ON w.id=m.workspace_id
    WHERE m.user_id=$1 ORDER BY w.created_at,w.id
  `,
      [user.id],
    ),
    query<Project & { revision: string }>(
      `
    SELECT p.id,p.name,p.workspace_id AS "workspaceId",p.project_key AS key,p.demo,p.status_public AS "statusPublic", p.revision::text
    FROM relay_projects p JOIN relay_members m ON p.workspace_id=m.workspace_id
    WHERE m.user_id=$1 ORDER BY p.created_at,p.id
  `,
      [user.id],
    ),
  ]);
  const projects = all.map(({ revision, ...project }) => project);
  const index = projectId ? projects.findIndex((p) => p.id === projectId) : 0;
  const project = projects[index];
  if (!project) throw new ApiError(404, "Project not found.");
  // Only load project data after checking the viewer's membership. Independent
  // queries can run together to keep polling latency low with a remote pool.
  const [data, members, rules, reports] = await Promise.all([
    metrics(query, project.id, all[index].revision, filters),
    query<Dashboard["members"][number]>(
      `
    SELECT u.name,m.role FROM relay_members m JOIN relay_users u ON m.user_id=u.id
    WHERE workspace_id=$1 ORDER BY role DESC,u.name
  `,
      [project.workspaceId],
    ),
    query<Dashboard["rules"][number]>(
      `
    SELECT id,metric,threshold,enabled FROM relay_rules WHERE project_id=$1 ORDER BY metric,id
  `,
      [project.id],
    ),
    incidents(query, project.id),
  ]);
  const resolved =
    !data.issues.length && !project.demo
      ? []
      : await query<{ fingerprint: string }>(
          `SELECT fingerprint FROM relay_resolutions WHERE project_id=$1
      AND (fingerprint=ANY($2::text[]) OR ($3::boolean AND fingerprint LIKE 'demo-%'))`,
          [project.id, data.issues.map((issue) => issue.id), project.demo],
        );
  const resolvedIds = resolved.map((r) => r.fingerprint);
  return {
    ...data,
    issues: data.issues.map((issue) => ({
      ...issue,
      resolved: resolvedIds.includes(issue.id),
    })),
    user: { name: user.name, guest: user.id === "demo" },
    workspaces,
    members,
    projects,
    project,
    incidents: reports,
    rules,
    resolvedIds,
  };
}

export async function status(projectId: string | null): Promise<PublicStatus> {
  const { query } = await database();
  if (!projectId) throw new ApiError(400, "Project required.");
  const [project] = await query<{ name: string; demo: boolean }>(
    "SELECT name,demo FROM relay_projects WHERE id=$1 AND status_public",
    [projectId],
  );
  if (!project) throw new ApiError(404, "Status page unavailable.");
  const now = Date.now();
  const [sample] = await query<{ requests: number; failed: number }>(
    `
    SELECT count(*)::int AS requests, count(*) FILTER (WHERE status=0 OR status>=500)::int AS failed
    FROM relay_events WHERE project_id=$1 AND occurred >= $2 AND duration IS NOT NULL
  `,
    [projectId, now - 86400000],
  );
  if (project.demo) {
    const { total } = demoMetrics(24, "", "", now);
    sample.requests += total.requests;
    sample.failed += total.failed;
  }
  return {
    name: project.name,
    incidents: await incidents(query, projectId),
    uptime: sample.requests
      ? 100 * (1 - sample.failed / sample.requests)
      : null,
  };
}
