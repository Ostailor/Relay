import { z } from "zod";
import type { Action } from "../types";
import {
  authenticate,
  createProject,
  createWorkspace,
  digest,
  login,
  manageAccount,
  projectKey,
  token,
} from "./auth";
import { database } from "./database";
import { ApiError } from "./http";

const id = z.string().min(1).max(128);
const name = z.string().trim().min(1).max(80);
const password = z.string().min(10).max(256);
const actions = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("login"),
    name: z.string().trim().min(2).max(64),
    password,
    register: z.boolean().default(false),
  }),
  z.object({ action: z.literal("logout") }),
  z.object({ action: z.literal("deleteOwnAccount"), password }),
  z.object({
    action: z.literal("changePassword"),
    password,
    newPassword: password,
  }),
  z.object({ action: z.literal("createWorkspace"), name }),
  z.object({ action: z.literal("createProject"), workspaceId: id, name }),
  z.object({ action: z.literal("invite"), workspaceId: id }),
  z.object({ action: z.literal("join"), token: id }),
  z.object({ action: z.literal("rotateProjectKey"), projectId: id }),
  z.object({
    action: z.literal("setStatus"),
    projectId: id,
    statusPublic: z.boolean(),
  }),
  z.object({
    action: z.literal("setResolved"),
    projectId: id,
    issueId: id,
    resolved: z.boolean(),
  }),
  z.object({
    action: z.literal("saveIncident"),
    projectId: id,
    incident: z.object({
      id: id.optional(),
      title: z.string().trim().min(1).max(200),
      message: z.string().max(4000),
      severity: z.enum(["minor", "major", "critical"]),
      status: z.enum(["investigating", "monitoring", "resolved"]),
    }),
  }),
  z.object({
    action: z.literal("saveRule"),
    projectId: id,
    rule: z.object({
      id: id.optional(),
      metric: z.enum(["p95", "errors", "errorRate"]),
      threshold: z.number().min(0).max(1e9),
      enabled: z.boolean(),
    }),
  }),
  z.object({ action: z.literal("deleteRule"), projectId: id, id }),
]) satisfies z.ZodType<Action>;

function requireOwner(role: string) {
  if (role !== "owner")
    throw new ApiError(403, "Workspace owner access required.");
}

export async function act(
  body: unknown,
  session?: string,
): Promise<{
  session?: string;
  clearSession?: boolean;
  projectId?: string;
  token?: string;
}> {
  const input = actions.parse(body);
  if (input.action === "login")
    return {
      session: await login(input.name, input.password, input.register, session),
    };
  const db = await database();
  if (input.action === "logout") {
    if (session)
      await db.query("DELETE FROM relay_sessions WHERE digest=$1", [
        digest(session),
      ]);
    return { session: "out" };
  }
  const user = await authenticate(session);
  if (input.action === "deleteOwnAccount" || input.action === "changePassword")
    return manageAccount(user.id, session, input);
  return db.transaction(async (query) => {
    switch (input.action) {
      case "createWorkspace":
        return createWorkspace(query, user.id, input.name);
      case "invite":
      case "createProject": {
        const [member] = await query<{ role: string }>(
          "SELECT role FROM relay_members WHERE user_id=$1 AND workspace_id=$2",
          [user.id, input.workspaceId],
        );
        if (!member) throw new ApiError(404, "Workspace not found.");
        if (input.action === "createProject")
          return createProject(query, input.workspaceId, input.name);
        requireOwner(member.role);
        const code = token();
        await query("DELETE FROM relay_invites WHERE expires_at <= now()");
        await query(
          "INSERT INTO relay_invites VALUES ($1,$2,now()+interval '7 days')",
          [digest(code), input.workspaceId],
        );
        return { token: code };
      }
      case "join": {
        if (user.id === "demo")
          throw new ApiError(
            401,
            "Sign in with your own account to accept invitations.",
          );
        // Take the same parent lock as a membership insert before consuming the
        // invitation, so deletion and joining never wait on one another in reverse.
        const [invite] = await query<{ workspace_id: string }>(
          `
          WITH target AS (
            SELECT w.id FROM relay_workspaces w JOIN relay_invites i ON i.workspace_id=w.id
            WHERE i.digest=$1 AND i.expires_at>now() FOR KEY SHARE OF w
          )
          DELETE FROM relay_invites WHERE digest=$1 AND workspace_id IN (SELECT id FROM target) RETURNING workspace_id
        `,
          [digest(input.token)],
        );
        if (!invite)
          throw new ApiError(404, "Invitation expired or already used.");
        const joined = await query(
          `
          INSERT INTO relay_members VALUES ($1,$2,'member') ON CONFLICT DO NOTHING RETURNING user_id
        `,
          [user.id, invite.workspace_id],
        );
        if (!joined.length)
          throw new ApiError(409, "Already a member of this workspace.");
        const [project] = await query<{ id: string }>(
          "SELECT id FROM relay_projects WHERE workspace_id=$1 ORDER BY created_at,id LIMIT 1",
          [invite.workspace_id],
        );
        return { projectId: project.id };
      }
    }

    const project = input.projectId;
    const [member] = await query<{ role: string }>(
      `
      SELECT m.role FROM relay_projects p JOIN relay_members m ON p.workspace_id=m.workspace_id
      WHERE p.id=$1 AND m.user_id=$2
    `,
      [project, user.id],
    );
    if (!member) throw new ApiError(404, "Project not found.");

    switch (input.action) {
      case "rotateProjectKey": {
        requireOwner(member.role);
        const rotated = await query(
          "UPDATE relay_projects SET project_key=$2 WHERE id=$1 AND NOT demo RETURNING id",
          [project, projectKey()],
        );
        if (!rotated.length)
          throw new ApiError(403, "The demo project key is fixed.");
        break;
      }
      case "setStatus":
        requireOwner(member.role);
        await query("UPDATE relay_projects SET status_public=$2 WHERE id=$1", [
          project,
          input.statusPublic,
        ]);
        break;
      case "setResolved": {
        const valid = await query(
          `SELECT 1 FROM relay_projects p WHERE p.id=$1 AND
            ((p.demo AND $2 ~ '^demo-([1-9]|1[0-2])$') OR EXISTS
            (SELECT 1 FROM relay_events e WHERE e.project_id=p.id AND e.fingerprint=$2))`,
          [project, input.issueId],
        );
        if (!valid.length) throw new ApiError(404, "Issue not found.");
        await query(
          input.resolved
            ? "INSERT INTO relay_resolutions VALUES ($1,$2) ON CONFLICT DO NOTHING"
            : "DELETE FROM relay_resolutions WHERE project_id=$1 AND fingerprint=$2",
          [project, input.issueId],
        );
        break;
      }
      case "saveIncident": {
        const i = input.incident;
        const values = [
          project,
          i.title,
          i.message,
          i.severity,
          i.status,
          Date.now(),
        ];
        if (i.id) {
          const updated = await query(
            `
            UPDATE relay_incidents SET title=$2,message=$3,severity=$4,status=$5,updated_at=$6
            WHERE project_id=$1 AND id=$7 RETURNING id
          `,
            [...values, i.id],
          );
          if (!updated.length) throw new ApiError(404, "Incident not found.");
        } else {
          await query(
            `
            INSERT INTO relay_incidents(project_id,title,message,severity,status,created_at,updated_at)
            VALUES ($1,$2,$3,$4,$5,$6,$6)
          `,
            values,
          );
        }
        break;
      }
      case "saveRule": {
        const r = input.rule;
        const values = [project, r.metric, r.threshold, r.enabled];
        if (r.id) {
          const updated = await query(
            `
            UPDATE relay_rules SET metric=$2,threshold=$3,enabled=$4 WHERE project_id=$1 AND id=$5 RETURNING id
          `,
            [...values, r.id],
          );
          if (!updated.length) throw new ApiError(404, "Rule not found.");
        } else {
          await query(
            "INSERT INTO relay_rules(project_id,metric,threshold,enabled) VALUES ($1,$2,$3,$4)",
            values,
          );
        }
        break;
      }
      case "deleteRule": {
        const removed = await query(
          "DELETE FROM relay_rules WHERE project_id=$1 AND id=$2 RETURNING id",
          [project, input.id],
        );
        if (!removed.length) throw new ApiError(404, "Rule not found.");
        break;
      }
    }
    return {};
  });
}
