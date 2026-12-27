import { NextRequest } from "next/server";
import {
  GET as getDashboard,
  POST as updateDashboard,
} from "../../app/api/dashboard/route";
import { OPTIONS, POST as postEvents } from "../../app/api/ingest/route";
import { limitRate, readJson } from "./http";
import { dashboard, status } from "./dashboard";
import { act } from "./actions";
import { database } from "./database";
import { beforeAll, afterAll, expect, test, vi } from "vitest";
import { metrics } from "./metrics";
import { ingest } from "./ingest";

vi.hoisted(() => {
  vi.stubEnv("DATABASE_URL", process.env.RELAY_TEST_DATABASE_URL ?? "");
  vi.stubEnv("RELAY_DATA_DIR", "memory://");
  vi.stubEnv("RELAY_DEMO", "true");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  vi.stubEnv("KV_REST_API_URL", "");
  vi.stubEnv("KV_REST_API_TOKEN", "");
  vi.stubEnv("VERCEL", "");
});

beforeAll(async () => {
  const db = await database();
  if (process.env.RELAY_TEST_DATABASE_URL) {
    // This optional test target must be an empty, disposable database.
    const rows = await db.query("SELECT id FROM relay_users LIMIT 1");
    if (rows.length) throw new Error("Use an empty test database");
    const { readFile } = await import("node:fs/promises");
    await db.query(await readFile("db/demo.sql", "utf8"));
  }
}, 30000);
afterAll(async () => {
  await (await database()).close();
});

test("deduplicates retries and computes exact percentiles and issue trends", async () => {
  const timestamp = Date.now() - 30000;
  const events = [
    ...[10, 100, 300, 500].map((duration) => ({
      type: "request",
      duration,
      path: "/home",
      method: "GET",
      status: duration === 500 ? 500 : 200,
      timestamp,
      id: crypto.randomUUID(),
    })),
    ...[1, 2].map((id) => ({
      type: "error",
      name: "TypeError",
      message: "user " + id + " is missing",
      timestamp,
      id: crypto.randomUUID(),
    })),
  ];
  const data = { projectKey: "project_123", events };
  expect(await ingest(data)).toEqual({ accepted: 6, duplicates: 0 });
  expect(await ingest(data)).toEqual({ accepted: 0, duplicates: 6 });
  const { query } = await database();
  const result = await metrics(query, "demo", "1", { hours: 24 });
  expect(result.total).toMatchObject({
    requests: 4,
    errors: 2,
    p50: 200,
    failed: 1,
  });
  expect(result.total.p95).toBeCloseTo(470);
  expect(result.issues).toHaveLength(1);
  expect(result.issues[0].trend.at(-1)).toBe(2);
  expect(result.points.at(-1)?.errors).toBe(2);
  expect(result.traces).toHaveLength(4);
  expect(result.previous).toHaveLength(120);
  expect(result.environments[0].name).toBe("production");
  expect(result.releases[0].name).toBe("unknown");
  const filtered = await metrics(query, "demo", "1", {
    hours: 24,
    environment: "staging",
  });
  expect(filtered.total.requests).toBe(0);
  expect(filtered.environments).toHaveLength(1);
  expect(filtered.releases).toHaveLength(0);
  expect(
    await query("SELECT id FROM relay_incidents WHERE rule_id IS NOT NULL"),
  ).toHaveLength(1);
});

test("sessions and single-use invitations isolate projects and protect publication", async () => {
  const login = {
    action: "login",
    name: "Tenant One",
    password: "for the test only",
  };
  await expect(act(login)).rejects.toMatchObject({ status: 401 });
  const { session } = await act({ ...login, register: true });
  await expect(act({ ...login, register: true })).rejects.toMatchObject({
    status: 409,
  });
  expect(session).toBeTruthy();
  const search = new URLSearchParams();
  const { project } = await dashboard(search, session);
  const projectId = project.id;
  await expect(status(projectId)).rejects.toMatchObject({ status: 404 });
  const other = await act({ ...login, register: true, name: "Tenant Two" });
  const selected = new URLSearchParams({ projectId });
  await expect(dashboard(selected, other.session)).rejects.toMatchObject({
    status: 404,
  });
  await expect(
    act({ action: "setStatus", projectId, statusPublic: true }, other.session),
  ).rejects.toMatchObject({ status: 404 });
  const { token } = await act(
    { action: "invite", workspaceId: project.workspaceId },
    session,
  );
  expect(await act({ action: "join", token }, other.session)).toEqual({
    projectId,
  });
  await expect(
    act({ action: "join", token }, other.session),
  ).rejects.toMatchObject({ status: 404 });
  expect((await dashboard(selected, other.session)).members).toHaveLength(2);
  await expect(
    act({ action: "setStatus", projectId, statusPublic: true }, other.session),
  ).rejects.toMatchObject({ status: 403 });
  await act({ action: "setStatus", projectId, statusPublic: true }, session);
  expect(await status(projectId)).toEqual({
    name: project.name,
    uptime: null,
    incidents: [],
  });
  await act({ action: "logout" }, session);
  await expect(dashboard(selected, session)).rejects.toMatchObject({
    status: 401,
  });
  await expect(
    act({ ...login, password: "invalid password" }),
  ).rejects.toMatchObject({ status: 401 });
  const again = await act(login);
  expect((await dashboard(selected, again.session)).project.id).toBe(projectId);
});

test("alert thresholds trigger once, new exceptions reopen resolved issues, and status omits private data", async () => {
  const { session } = await act({
    action: "login",
    name: "Alerts",
    register: true,
    password: "for the test only",
  });
  const { projectId } = await act(
    { action: "createWorkspace", name: "Team" },
    session,
  );
  const search = new URLSearchParams({ projectId: projectId! });
  const get = () => dashboard(search, session);
  const { project } = await get();
  await act({ action: "setStatus", projectId, statusPublic: true }, session);
  await act(
    {
      action: "saveRule",
      projectId,
      rule: { enabled: true, threshold: 1, metric: "errors" },
    },
    session,
  );
  const report = () =>
    ingest({
      projectKey: project.key,
      events: [
        {
          id: crypto.randomUUID(),
          name: "BadQuery",
          message: "private",
          type: "error",
          timestamp: Date.now(),
        },
      ],
    });
  await report();
  const first = await get();
  expect(first.incidents).toHaveLength(0);
  await act(
    {
      action: "setResolved",
      projectId,
      issueId: first.issues[0].id,
      resolved: true,
    },
    session,
  );
  expect((await get()).issues[0].resolved).toBe(true);
  await Promise.all([report(), report()]);
  const after = await get();
  expect(after.issues[0]).toMatchObject({ resolved: false, events: 3 });
  expect(after.incidents).toHaveLength(1);
  const incident = {
    ...after.incidents[0],
    status: "resolved",
    message: "Repaired",
  };
  await act({ action: "saveIncident", projectId, incident }, session);
  await act(
    { action: "deleteRule", projectId, id: first.rules[0].id },
    session,
  );
  expect((await get()).rules).toHaveLength(0);
  await ingest({
    projectKey: project.key,
    events: [200, 503].map((status) => ({
      id: crypto.randomUUID(),
      method: "GET",
      path: "/private",
      duration: 12,
      type: "request",
      status,
      timestamp: Date.now(),
    })),
  });
  const published = await status(project.id);
  expect(published.uptime).toBe(50);
  expect(published.incidents[0].status).toBe("resolved");
  expect(JSON.stringify(published)).not.toContain("private");
});

test("rejects unknown keys, malformed batches, excess volume and oversized payloads", async () => {
  await expect(
    ingest({
      projectKey: "wrong",
      events: [
        {
          id: crypto.randomUUID(),
          name: "x",
          message: "",
          type: "error",
          timestamp: Date.now(),
        },
      ],
    }),
  ).rejects.toMatchObject({ status: 401 });
  await expect(
    ingest({ projectKey: "project_123", events: [] }),
  ).rejects.toMatchObject({ name: "ZodError" });
  await expect(limitRate("test", 101, 100)).rejects.toMatchObject({
    status: 429,
  });
  await expect(
    readJson(
      new Request("http://localhost", { method: "POST", body: "[]" }),
      1,
    ),
  ).rejects.toMatchObject({ status: 413 });
});

test("dashboard routes enforce origin, login cookie and logout", async () => {
  const url = "http://localhost/api/dashboard";
  const request = (origin: string, body: unknown, cookie = "") =>
    new NextRequest(url, {
      method: "POST",
      headers: {
        origin,
        host: "localhost",
        "Content-Type": "application/json",
        cookie,
      },
      body: JSON.stringify(body),
    });
  const login = {
    action: "login",
    name: "Session Tester",
    register: true,
    password: "for the test only",
  };
  expect(
    (await updateDashboard(request("http://other.example", login))).status,
  ).toBe(403);
  const response = await updateDashboard(request("http://localhost", login));
  expect(response.status).toBe(200);
  expect(response.headers.get("set-cookie")).toContain("HttpOnly");
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  const read = () =>
    getDashboard(new NextRequest(url, { headers: { cookie } }));
  expect((await (await read()).json()).user.name).toBe(login.name);
  const logout = await updateDashboard(
    request("http://localhost", { action: "logout" }, cookie),
  );
  expect(logout.status).toBe(200);
  expect((await read()).status).toBe(401);
});

test("ingest supports preflight, rejects malformed requests and allows cross-origin delivery", async () => {
  expect(OPTIONS().headers.get("Access-Control-Allow-Origin")).toBe("*");
  const send = (body: string) =>
    postEvents(
      new Request("http://localhost/api/ingest", { method: "POST", body }),
    );
  expect((await send("{")).status).toBe(400);
  expect((await send("[".repeat(256 * 1024 + 1))).status).toBe(413);
  const result = await send(
    JSON.stringify({
      projectKey: "project_123",
      events: [
        {
          id: crypto.randomUUID(),
          type: "request",
          timestamp: Date.now(),
          path: "/api",
          method: "GET",
          duration: 42,
          status: 200,
        },
      ],
    }),
  );
  expect(result.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect(await result.json()).toEqual({ accepted: 1, duplicates: 0 });
});

test("a real SDK batch reaches the selected project and triggers a latency incident", async () => {
  const { Relay } = await import("../../packages/sdk/src/index");
  const { session } = await act({
    action: "login",
    name: "SDK Integration",
    register: true,
    password: "only-for-tests",
  });
  const read = () =>
    dashboard(
      new URLSearchParams({
        hours: "1",
        environment: "staging",
        release: "v2.0.0",
      }),
      session,
    );
  const { project } = await read();
  await act(
    {
      action: "saveRule",
      projectId: project.id,
      rule: { metric: "p95", threshold: 200, enabled: true },
    },
    session,
  );
  const transport = vi.fn((url: string, init: RequestInit) =>
    postEvents(new Request(url, init)),
  );
  vi.stubGlobal("fetch", transport);
  try {
    Relay.init({
      projectKey: project.key,
      endpoint: "http://localhost/api/ingest",
      environment: "staging",
      release: "v2.0.0",
    });
    for (const item of [15, 20, 25])
      Relay.captureException(new TypeError("Missing price for cart " + item));
    for (const duration of [70, 95, 300])
      Relay.captureRequest({
        method: "POST",
        path: "/checkout?secret=removed",
        status: 201,
        duration,
        spans: [
          { name: "Lookup price", service: "db", start: 1, duration: 10 },
        ],
      });
    expect(await Relay.flush()).toBe(true);
    expect(transport).toHaveBeenCalledTimes(1);
    const result = await read();
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].events).toBe(3);
    expect(result.traces[0]).toMatchObject({
      path: "/checkout",
      spans: [{ name: "Lookup price" }],
    });
    expect(result.total.p95).toBeCloseTo(279.5);
    expect(result.incidents).toHaveLength(1);
    expect(result.incidents[0].title).toBe("P95 latency exceeded 200 ms");
  } finally {
    await Relay.close();
    vi.unstubAllGlobals();
  }
});

test("owners rotate ingestion keys, revoking old writers while preserving history", async () => {
  const { session } = await act({
    action: "login",
    register: true,
    name: "Key owner",
    password: "test-password",
  });
  const current = () => dashboard(new URLSearchParams(), session);
  const { project } = await current();
  const projectId = project.id;
  const post = (key: string) =>
    ingest({
      projectKey: key,
      events: [
        {
          id: crypto.randomUUID(),
          timestamp: Date.now(),
          type: "request",
          duration: 30,
          status: 200,
          method: "get",
          path: "https://username:private@relay.invalid/orders?private=yes#section",
        },
      ],
    });
  await post(project.key);
  const member = await act({
    action: "login",
    register: true,
    name: "Key member",
    password: "test-password",
  });
  const { token } = await act(
    { action: "invite", workspaceId: project.workspaceId },
    session,
  );
  await act({ action: "join", token }, member.session);
  const rotate = { action: "rotateProjectKey", projectId };
  await expect(act(rotate, member.session)).rejects.toMatchObject({
    status: 403,
  });
  await act(rotate, session);
  const next = await current();
  expect(next.project.key).not.toBe(project.key);
  expect(next.traces[0]).toMatchObject({ method: "GET", path: "/orders" });
  await expect(post(project.key)).rejects.toMatchObject({ status: 401 });
  await post(next.project.key);
  expect((await current()).total.requests).toBe(2);
  await expect(
    act(
      { action: "setResolved", projectId, issueId: "demo-1", resolved: true },
      session,
    ),
  ).rejects.toMatchObject({ status: 404 });
  if (!process.env.RELAY_TEST_DATABASE_URL) {
    await expect(
      act({ action: "rotateProjectKey", projectId: "demo" }),
    ).rejects.toMatchObject({ status: 403 });
    await act({
      action: "setResolved",
      projectId: "demo",
      issueId: "demo-1",
      resolved: true,
    });
    expect((await dashboard(new URLSearchParams())).resolvedIds).toContain(
      "demo-1",
    );
  }
});

test("reports database and local limits through the readiness endpoint", async () => {
  const { GET } = await import("../../app/api/health/route");
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({
    ok: true,
    database: process.env.RELAY_TEST_DATABASE_URL ? "postgres" : "embedded",
    redis: "local",
  });
});

test("password changes verify current credentials and revoke other sessions", async () => {
  const login = {
    action: "login",
    name: "Password tester",
    password: "original password",
  };
  const { session } = await act({ ...login, register: true });
  const other = await act(login);
  const change = {
    action: "changePassword",
    password: login.password,
    newPassword: "replacement password",
  };
  await expect(
    act({ ...change, password: "wrong password" }, session),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    act({ ...change, newPassword: login.password }, session),
  ).rejects.toMatchObject({ status: 400 });
  await act(change, session);
  expect((await dashboard(new URLSearchParams(), session)).user.name).toBe(
    login.name,
  );
  await expect(
    dashboard(new URLSearchParams(), other.session),
  ).rejects.toMatchObject({ status: 401 });
  await expect(act(login)).rejects.toMatchObject({ status: 401 });
  expect(
    (await act({ ...login, password: change.newPassword })).session,
  ).toBeTruthy();
});

test("self-deletion preserves shared workspaces and clears cookies, sessions and solo projects", async () => {
  const password = "only for testing!";
  const owner = await act({
    action: "login",
    register: true,
    name: "Account owner",
    password,
  });
  const member = await act({
    action: "login",
    register: true,
    name: "Account member",
    password,
  });
  const { project } = await dashboard(new URLSearchParams(), owner.session);
  const solo = await act(
    { action: "createWorkspace", name: "Solo" },
    owner.session,
  );
  const { token } = await act(
    { action: "invite", workspaceId: project.workspaceId },
    owner.session,
  );
  await act({ action: "join", token }, member.session);
  const remove = { action: "deleteOwnAccount", password };
  if (!process.env.RELAY_TEST_DATABASE_URL)
    await expect(act(remove)).rejects.toMatchObject({ status: 403 });
  await expect(
    act({ ...remove, password: "wrong password" }, member.session),
  ).rejects.toMatchObject({ status: 403 });
  await expect(act(remove, owner.session)).rejects.toMatchObject({
    status: 409,
  });
  expect(
    (await dashboard(new URLSearchParams(), owner.session)).workspaces,
  ).toHaveLength(2);
  await act(remove, member.session);
  expect(
    (await dashboard(new URLSearchParams(), owner.session)).members,
  ).toHaveLength(1);
  const response = await updateDashboard(
    new NextRequest("http://localhost/api/dashboard", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: "relay_session=" + owner.session,
      },
      body: JSON.stringify(remove),
    }),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({});
  expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  await expect(
    dashboard(new URLSearchParams(), owner.session),
  ).rejects.toMatchObject({ status: 401 });
  const db = await database();
  expect(
    await db.query("SELECT id FROM relay_projects WHERE id IN ($1,$2)", [
      project.id,
      solo.projectId,
    ]),
  ).toEqual([]);
});

test("a concurrent invitation redemption and owner deletion cannot both succeed", async () => {
  const password = "race test password";
  const owner = await act({
    action: "login",
    register: true,
    name: "Race owner",
    password,
  });
  const member = await act({
    action: "login",
    register: true,
    name: "Race member",
    password,
  });
  const { project } = await dashboard(new URLSearchParams(), owner.session);
  const { token } = await act(
    { action: "invite", workspaceId: project.workspaceId },
    owner.session,
  );
  const [removal, join] = await Promise.allSettled([
    act({ action: "deleteOwnAccount", password }, owner.session),
    act({ action: "join", token }, member.session),
  ]);
  if (join.status === "fulfilled") {
    expect(removal).toMatchObject({
      status: "rejected",
      reason: { status: 409 },
    });
    const result = await dashboard(
      new URLSearchParams({ projectId: project.id }),
      member.session,
    );
    expect(result.members).toHaveLength(2);
  } else {
    expect(join.reason).toMatchObject({ status: 404 });
    expect(removal.status).toBe("fulfilled");
    await expect(
      dashboard(new URLSearchParams(), owner.session),
    ).rejects.toMatchObject({ status: 401 });
  }
});
