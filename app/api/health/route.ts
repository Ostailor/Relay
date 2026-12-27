import { database } from "../../../lib/server/database";
import { checkRedis } from "../../../lib/server/http";

async function checkDatabase() {
  const db = await database();
  await db.query("SELECT 1 FROM relay_projects LIMIT 1");
  return process.env.DATABASE_URL ? "postgres" : "embedded";
}

export async function GET() {
  const [db, redis] = await Promise.allSettled([checkDatabase(), checkRedis()]);
  const ok = db.status === "fulfilled" && redis.status === "fulfilled";
  return Response.json(
    {
      ok,
      database: db.status === "fulfilled" ? db.value : "unavailable",
      redis: redis.status === "fulfilled" ? redis.value : "unavailable",
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
