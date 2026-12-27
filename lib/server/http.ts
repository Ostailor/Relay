import { NextResponse } from "next/server";
import { Redis } from "@upstash/redis";
import { ZodError } from "zod";
import { isIP } from "node:net";
import { createHash } from "node:crypto";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function failure(error: unknown) {
  if (error instanceof ApiError) {
    const response = NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
    if (error.status === 429)
      response.headers.set(
        "Retry-After",
        String(60 - (Math.floor(Date.now() / 1000) % 60)),
      );
    return response;
  }
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    return NextResponse.json(
      {
        error: [issue.path.join("."), issue.message]
          .filter(Boolean)
          .join(" — "),
      },
      { status: 400 },
    );
  }
  // Do not log user payloads, credentials or SQL parameters.
  console.error(
    "Relay request failed",
    error instanceof Error ? error.name : "Unknown error",
  );
  return NextResponse.json(
    { error: "Relay could not complete the request." },
    { status: 500 },
  );
}

export async function readJson(
  request: Request,
  limit: number,
): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > limit)
    throw new ApiError(413, "Request body too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "Missing JSON body.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new ApiError(413, "Request body too large.");
    }
    chunks.push(value);
  }
  try {
    const data = JSON.parse(
      Buffer.concat(chunks).toString("utf8"),
      (_, value) => {
        if (typeof value === "string" && /[\u0000\ud800-\udfff]/u.test(value))
          throw new Error();
        return value;
      },
    );
    return data;
  } catch {
    throw new ApiError(400, "Invalid JSON body.");
  }
}

let redis: Redis | undefined;
const counters = new Map<string, number>();
let windowId = 0;

function sharedRedis() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url && !token && !process.env.VERCEL) return;
  if (!url || !token)
    throw new ApiError(503, "Shared rate limiting is not configured.");
  return (redis ??= Redis.fromEnv({
    retry: false,
    signal: () => AbortSignal.timeout(3500),
  }));
}

export async function checkRedis() {
  const client = sharedRedis();
  if (!client) return "local";
  if ((await client.ping()) !== "PONG")
    throw new Error("Redis health check failed");
  return "upstash";
}

// Limit abusive requests before parsing payloads or consulting PostgreSQL.
// Only trust edge-supplied IP headers on Vercel. Never store raw IPs.
export async function limitSource(
  request: Request,
  path: "ingest" | "dashboard",
  budget: number,
) {
  if (!process.env.VERCEL) return;
  const ip =
    request.headers.get("x-real-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0].trim();
  if (!ip || !isIP(ip)) return;
  const id = createHash("sha256").update(ip).digest("hex");
  await limitRate("source:" + path + ":" + id, 1, budget);
}

export async function limitRate(key: string, count: number, budget: number) {
  const minute = Math.floor(Date.now() / 60000);
  let used: number;
  const client = sharedRedis();
  if (client) {
    const bucket = "relay:" + key + ":" + minute;
    [used] = await client
      .multi()
      .incrby(bucket, count)
      .expire(bucket, 120)
      .exec<[number, number]>();
  } else {
    if (windowId !== minute) {
      counters.clear();
      windowId = minute;
    }
    used = (counters.get(key) ?? 0) + count;
    counters.set(key, used);
  }
  if (used > budget)
    throw new ApiError(429, "Rate limit reached. Retry next minute.");
}
