import { expect, test, vi } from "vitest";
import { GET } from "../../app/api/health/route";
import { authenticate } from "./auth";
import { database } from "./database";
import { checkRedis, limitSource } from "./http";

vi.hoisted(() => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  vi.stubEnv("KV_REST_API_URL", "");
  vi.stubEnv("KV_REST_API_TOKEN", "");
  vi.stubEnv("RELAY_DEMO", "true");
});

test("a hosted instance without credentials cannot create a demo workspace or use private memory limits", async () => {
  await expect(authenticate()).rejects.toMatchObject({ status: 401 });
  await expect(database()).rejects.toMatchObject({ status: 503 });
  await expect(checkRedis()).rejects.toMatchObject({ status: 503 });
  const response = await GET();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({
    ok: false,
    database: "unavailable",
    redis: "unavailable",
  });
});

test("Redis aliases support PING and source throttling without logging raw addresses", async () => {
  vi.stubEnv("KV_REST_API_URL", "https://redis.example");
  vi.stubEnv("KV_REST_API_TOKEN", "secret");
  const send = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (String(url).endsWith("/multi-exec")) {
      expect(body[0][1]).toMatch(/^relay:source:ingest:[0-9a-f]{64}:\d+$/);
      return Response.json([{ result: 2 }, { result: 1 }]);
    }
    expect(String(init.body)).toMatch(/ping/i);
    const result = { result: "PONG" };
    return Response.json(Array.isArray(body[0]) ? [result] : result);
  });
  vi.stubGlobal("fetch", send);
  try {
    const response = await GET();
    expect(await response.json()).toEqual({
      ok: false,
      database: "unavailable",
      redis: "upstash",
    });
    const request = new Request("https://relay.invalid", {
      headers: { "x-real-ip": "192.0.2.1" },
    });
    await expect(limitSource(request, "ingest", 1)).rejects.toMatchObject({
      status: 429,
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(String(send.mock.calls[0][0])).toContain("redis.example");
  } finally {
    vi.unstubAllGlobals();
    vi.stubEnv("KV_REST_API_URL", "");
    vi.stubEnv("KV_REST_API_TOKEN", "");
  }
});
