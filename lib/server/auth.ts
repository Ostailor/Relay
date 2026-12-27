import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { database, demoMode, type Query } from "./database";
import { ApiError, limitRate } from "./http";

export const token = () => randomBytes(32).toString("base64url");
// Only the official deployment opts into SDK auto-routing. A self-hosted
// install always uses local keys, even on other Vercel projects.
export const projectKey = () =>
  (process.env.RELAY_HOSTED_ORIGIN === "https://relay-observe.vercel.app"
    ? "relay_observe_"
    : "project_") + token();
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const hash = promisify(scrypt);
type User = { id: string; name: string };

export async function authenticate(session?: string): Promise<User> {
  if (demoMode && !session) return { id: "demo", name: "Alex Morgan" };
  if (session && session !== "out") {
    const { query } = await database();
    const [user] = await query<User>(
      `
      SELECT u.id,u.name FROM relay_users u JOIN relay_sessions s ON s.user_id=u.id
      WHERE s.digest=$1 AND s.expires_at>now()
    `,
      [digest(session)],
    );
    if (user) return user;
  }
  throw new ApiError(401, "Sign in to continue.");
}

export async function createProject(
  query: Query,
  workspace: string,
  name: string,
) {
  const [project] = await query<{ id: string }>(
    `
    INSERT INTO relay_projects(workspace_id,name,project_key) VALUES ($1,$2,$3) RETURNING id
  `,
    [workspace, name, projectKey()],
  );
  return { projectId: project.id };
}

export async function createWorkspace(
  query: Query,
  userId: string,
  name: string,
) {
  const [workspace] = await query<{ id: string }>(
    "INSERT INTO relay_workspaces(name) VALUES ($1) RETURNING id",
    [name],
  );
  await query("INSERT INTO relay_members VALUES ($1,$2,'owner')", [
    userId,
    workspace.id,
  ]);
  return createProject(query, workspace.id, "My project");
}

export async function login(
  name: string,
  password: string,
  register: boolean,
  previous?: string,
) {
  await limitRate("auth", 1, 120);
  await limitRate("login:" + digest(name.toLowerCase()), 1, 10);
  const db = await database();
  const [existing] = await db.query<{
    id: string;
    password_hash: string | null;
  }>("SELECT id,password_hash FROM relay_users WHERE lower(name)=lower($1)", [
    name,
  ]);
  const [salt, expected] = (existing?.password_hash ?? token()).split(":");
  const derived = (await hash(password, salt, 64)) as Buffer;
  if (register && existing)
    throw new ApiError(409, "Account already exists. Sign in instead.");
  if (
    !register &&
    (!expected || !timingSafeEqual(derived, Buffer.from(expected, "hex")))
  ) {
    throw new ApiError(401, "Invalid name or password.");
  }
  return db.transaction(async (query) => {
    let userId = existing?.id;
    if (register) {
      const [user] = await query<{ id: string }>(
        `
        INSERT INTO relay_users(name,password_hash) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id
      `,
        [name, salt + ":" + derived.toString("hex")],
      );
      if (!user)
        throw new ApiError(409, "Account already exists. Sign in again.");
      userId = user.id;
      await createWorkspace(query, userId, name + "'s workspace");
    } else {
      // A concurrent password change must not issue a session for the old hash.
      const [current] = await query(
        "SELECT id FROM relay_users WHERE id=$1 AND password_hash=$2 FOR SHARE",
        [userId, existing.password_hash],
      );
      if (!current) throw new ApiError(401, "Invalid name or password.");
    }
    const session = token();
    await query(
      "DELETE FROM relay_sessions WHERE digest=$1 OR expires_at<=now()",
      [digest(previous ?? "")],
    );
    await query(
      "INSERT INTO relay_sessions VALUES ($1,$2,now()+interval '30 days')",
      [digest(session), userId],
    );
    return session;
  });
}

export async function manageAccount(
  userId: string,
  session: string | undefined,
  action:
    | { action: "deleteOwnAccount"; password: string }
    | { action: "changePassword"; password: string; newPassword: string },
) {
  if (!session || userId === "demo")
    throw new ApiError(403, "Use a personal account to make this change.");
  await limitRate("credentials:" + userId, 1, 5);
  const db = await database();
  const sessionDigest = digest(session);
  return db.transaction(async (query) => {
    const [user] = await query<{ password_hash: string }>(
      "SELECT password_hash FROM relay_users WHERE id=$1 FOR UPDATE",
      [userId],
    );
    const [active] = await query(
      "SELECT 1 FROM relay_sessions WHERE user_id=$1 AND digest=$2 AND expires_at>now() FOR UPDATE",
      [userId, sessionDigest],
    );
    if (!active || !user?.password_hash)
      throw new ApiError(401, "Sign in to continue.");
    const [salt, expected] = user.password_hash.split(":");
    const derived = (await hash(action.password, salt, 64)) as Buffer;
    if (!timingSafeEqual(derived, Buffer.from(expected, "hex")))
      throw new ApiError(403, "Current password is incorrect.");
    if (action.action === "changePassword") {
      if (action.password === action.newPassword)
        throw new ApiError(400, "Choose a different password.");
      const nextSalt = token();
      const nextHash = (await hash(action.newPassword, nextSalt, 64)) as Buffer;
      await query("UPDATE relay_users SET password_hash=$1 WHERE id=$2", [
        nextSalt + ":" + nextHash.toString("hex"),
        userId,
      ]);
      await query(
        "DELETE FROM relay_sessions WHERE user_id=$1 AND digest<>$2",
        [userId, sessionDigest],
      );
      return {};
    }
    // Lock parents before counting members. New memberships need a conflicting
    // foreign-key lock, and any already-committed joins appear in the next query.
    const owned = await query<{ id: string }>(
      `
      SELECT w.id FROM relay_workspaces w JOIN relay_members m ON m.workspace_id=w.id
      WHERE m.user_id=$1 AND m.role='owner' ORDER BY w.id FOR UPDATE OF w
    `,
      [userId],
    );
    const ids = owned.map((row) => row.id);
    const [shared] = await query(
      "SELECT 1 FROM relay_members WHERE workspace_id=ANY($1::text[]) AND user_id<>$2 LIMIT 1",
      [ids, userId],
    );
    if (shared)
      throw new ApiError(
        409,
        "You own a workspace with other members. This account cannot be deleted.",
      );
    await query("DELETE FROM relay_workspaces WHERE id=ANY($1::text[])", [ids]);
    await query("DELETE FROM relay_users WHERE id=$1", [userId]);
    return { clearSession: true };
  });
}
