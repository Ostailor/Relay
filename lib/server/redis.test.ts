import { expect, test, vi } from "vitest";
import { limitRate } from "./http";

test("shared rate limiting increments the submitted event count and sets a TTL atomically", async () => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "local-test");
  const mock = vi.fn(async (_url: string, init: RequestInit) => {
    const commands = JSON.parse(String(init.body));
    expect(commands[0][0]).toBe("incrby");
    expect(commands[0][1]).toMatch(/^relay:ingest:abc:\d+$/);
    expect(commands[0][2]).toBe(4);
    expect(commands[1]).toEqual(["expire", commands[0][1], 120]);
    return Response.json([{ result: 101 }, { result: 1 }]);
  });
  vi.stubGlobal("fetch", mock);
  try {
    await expect(limitRate("ingest:abc", 4, 100)).rejects.toMatchObject({
      status: 429,
    });
    expect(mock).toHaveBeenCalledTimes(1);
    expect(String(mock.mock.calls[0][0])).toContain("/multi-exec");
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
