import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Relay } from "./src";

const settings = {
  projectKey: "project_123",
  endpoint: "https://relay.example/api/ingest",
};
const send = vi.fn<typeof fetch>();
const payload = (index = 0) =>
  JSON.parse(String(send.mock.calls[index][1]?.body));

beforeEach(() => {
  send
    .mockReset()
    .mockImplementation(async () => new Response(null, { status: 202 }));
  vi.stubGlobal("fetch", send);
});

afterEach(async () => {
  await Relay.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("batches errors and traces, strips request secrets and shares concurrent flushes", async () => {
  Relay.init({ ...settings, environment: "staging", release: "1.3" });
  Relay.captureException(new TypeError("Invalid amount"), {
    path: "/billing?card=secret",
  });
  const spans = [
    { name: "SELECT", service: "postgres", start: 1, duration: 5 },
  ];
  Relay.captureRequest({
    method: "post",
    path: "https://api.example/billing?token=secret#foo",
    status: 500,
    duration: 10,
    spans,
  });
  expect(send).not.toHaveBeenCalled();
  expect(await Promise.all([Relay.flush(), Relay.flush()])).toEqual([
    true,
    true,
  ]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0]).toBe(settings.endpoint);
  expect(payload()).toMatchObject({
    projectKey: settings.projectKey,
    events: [
      {
        name: "TypeError",
        message: "Invalid amount",
        type: "error",
        path: "/billing",
        environment: "staging",
        release: "1.3",
      },
      {
        type: "request",
        method: "POST",
        path: "/billing",
        status: 500,
        duration: 10,
        spans,
      },
    ],
  });
});

test("splits batches at 50 and retains events captured during a send", async () => {
  Relay.init(settings);
  for (let i = 0; i < 105; i++) Relay.captureException("example");
  await Relay.flush();
  expect(send.mock.calls.map((_, i) => payload(i).events.length)).toEqual([
    50, 50, 5,
  ]);
});

test("respects UTF-8 wire size limits and safely truncates a stack", async () => {
  Relay.init(settings);
  const error = new Error("example");
  error.stack = "測".repeat(40000);
  for (let i = 0; i < 5; i++) Relay.captureException(error);
  await Relay.flush();
  expect(send).toHaveBeenCalledTimes(3);
  for (const [, options] of send.mock.calls) {
    expect(Buffer.byteLength(String(options?.body))).toBeLessThanOrEqual(
      256 * 1024,
    );
  }
  expect(payload().events[0].stack.length).toBe(32768);
});

test("retries failed delivery with stable IDs and honors Retry-After", async () => {
  vi.useFakeTimers();
  send.mockResolvedValueOnce(
    new Response(null, { status: 429, headers: { "Retry-After": "10" } }),
  );
  Relay.init(settings);
  Relay.captureException("busy");
  expect(await Relay.flush()).toBe(false);
  await vi.advanceTimersByTimeAsync(9900);
  expect(send).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(100);
  expect(payload(1)).toEqual(payload(0));
});

test("discards permanently invalid batches without blocking future events", async () => {
  send.mockResolvedValueOnce(new Response(null, { status: 400 }));
  Relay.init(settings);
  Relay.captureException("bad");
  expect(await Relay.flush()).toBe(false);
  Relay.captureException("good");
  expect(await Relay.flush()).toBe(true);
  expect(payload(1).events).toHaveLength(1);
  expect(payload(1).events[0].message).toBe("good");
});

test("browser error capture is removed on reinitialization and pagehide flushes", async () => {
  const target = new EventTarget();
  vi.stubGlobal("window", target);
  Relay.init({ projectKey: settings.projectKey });
  Relay.init({ projectKey: "project_other" });
  target.dispatchEvent(
    Object.assign(new Event("error"), { error: new Error("broken") }),
  );
  target.dispatchEvent(
    Object.assign(new Event("unhandledrejection"), { reason: "rejected" }),
  );
  target.dispatchEvent(new Event("pagehide"));
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0]).toBe("/api/ingest");
  expect(payload().projectKey).toBe("project_other");
  expect(payload().events).toMatchObject([
    { message: "broken" },
    { message: "rejected" },
  ]);
});

test("preserves fetch behavior and avoids instrumenting its own ingestion", async () => {
  send
    .mockResolvedValueOnce(new Response("data"))
    .mockRejectedValueOnce(new Error("offline"));
  Relay.init({ ...settings, instrumentFetch: true });
  const response = await fetch("https://example.org/one");
  expect(await response.text()).toBe("data");
  await expect(fetch("https://example.org/two")).rejects.toThrow("offline");
  await Relay.close();
  expect(fetch).toBe(send);
  expect(send).toHaveBeenCalledTimes(3);
  expect(payload(2).events).toMatchObject([
    { path: "/one", status: 200 },
    { path: "/two", status: 0 },
  ]);
});

test("flushes automatically on a timer and never throws on a network error", async () => {
  vi.useFakeTimers();
  send.mockRejectedValueOnce(new Error("offline"));
  Relay.init(settings);
  Relay.captureException("error");
  await vi.advanceTimersByTimeAsync(2000);
  expect(send).toHaveBeenCalledTimes(1);
  expect(await Relay.flush()).toBe(true);
  expect(payload(1)).toEqual(payload(0));
});

test("keeps inline data and non-HTTP URL contents out of trace paths", async () => {
  Relay.init(settings);
  Relay.captureRequest({
    method: "GET",
    path: "data:text/plain,private",
    status: 200,
    duration: 1,
  });
  await Relay.flush();
  expect(payload().events[0].path).toBe("/");
});

test("redacts common credentials in error text, stack frames and signed URLs", async () => {
  Relay.init(settings);
  const error = new Error(
    [
      "POST https://user:secret1@api.example/orders?signature=secret2#secret3",
      '{"password":"secret4 with spaces", "api_key": "secret5"}',
      "Authorization: Bearer secret6",
      "Cookie: data=secret7; theme=secret8",
      "https://example.com/magic-link/secret9",
      "token=secret10 clientSecret=secret11",
      "eyJsecret12.payload.sig npm_secret13longtoken",
    ].join("\n"),
  );
  error.stack =
    error.message +
    "\n    at checkout (https://cdn.example/app.js?key=secret14)";
  Relay.captureException(error, {
    path: "/reset-password/secret15?email=secret16",
  });
  await Relay.flush();
  const event = payload().events[0];
  expect(JSON.stringify(event)).not.toMatch(/secret\d|with spaces/);
  expect(event.message).toContain("https://[REDACTED]@api.example/orders");
  expect(event.path).toBe("/reset-password/[REDACTED]");
  expect(event.stack).toContain("at checkout (https://cdn.example/app.js)");
});

test("sanitizes span labels and passes a detached request to beforeSend", async () => {
  const span = {
    name: "GET /inventory?key=private",
    service: "auth",
    duration: 5,
    start: 1,
  };
  let observed = "";
  Relay.init({
    ...settings,
    beforeSend(event) {
      observed = JSON.stringify(event);
      if (event.type === "request") {
        event.path = "/users/:id?key=private";
        event.spans![0].name = "password=private";
      }
      return {
        ...event,
        release: "v2",
        custom: "private",
        id: "invalid",
        timestamp: -5,
      };
    },
  });
  Relay.captureRequest({
    method: "POST",
    status: 201,
    duration: 40,
    path: "/invite/private",
    spans: [span],
  });
  await Relay.flush();
  expect(observed).not.toContain("private");
  expect(observed).toContain("/invite/[REDACTED]");
  expect(span.name).toBe("GET /inventory?key=private");
  expect(payload().events[0]).toMatchObject({
    type: "request",
    release: "v2",
    path: "/users/:id",
    spans: [{ name: "password=[REDACTED]" }],
  });
  expect(send.mock.calls[0][1]?.body).not.toContain("private");
  expect(payload().events[0].id).not.toBe("invalid");
  expect(payload().events[0].timestamp).toBeGreaterThan(0);
});

test("discards blocked events and hook failures without interrupting capture", async () => {
  Relay.init({
    ...settings,
    beforeSend(event) {
      if (event.type === "request") return { ...event, status: 9999 };
      if (event.message === "secret") return null;
      if (event.message === "bad hook") throw new Error("hook failure");
      return { ...event, message: "safe", stack: undefined };
    },
  });
  expect(
    Relay.captureRequest({
      method: "GET",
      status: 200,
      duration: 42,
      path: "/",
    }),
  ).toBe(false);
  expect(Relay.captureException("secret")).toBe(false);
  expect(Relay.captureException("bad hook")).toBe(false);
  expect(await Relay.flush()).toBe(true);
  expect(send).not.toHaveBeenCalled();
  expect(Relay.captureException(new Error("keep"))).toBe(true);
  await Relay.flush();
  expect(payload().events).toHaveLength(1);
  expect(payload().events[0].message).toBe("safe");
  expect(payload().events[0].stack).toBeUndefined();
});

test("evaluates the hook once, even if delivery is retried", async () => {
  const beforeSend = vi.fn<
    NonNullable<import("./src").RelayOptions["beforeSend"]>
  >((event) => event);
  Relay.init({ ...settings, beforeSend });
  send.mockResolvedValueOnce(new Response(null, { status: 503 }));
  Relay.captureException("example");
  expect(await Relay.flush()).toBe(false);
  expect(await Relay.flush()).toBe(true);
  expect(beforeSend).toHaveBeenCalledTimes(1);
  expect(payload(1)).toEqual(payload(0));
});

test("recognizes hosted keys and always respects an explicit endpoint", async () => {
  const projectKey = "relay_observe_" + "a".repeat(43);
  vi.stubGlobal("window", new EventTarget());
  Relay.init({ projectKey });
  Relay.captureException("example");
  await Relay.flush();
  expect(send.mock.calls[0][0]).toBe(
    "https://relay-observe.vercel.app/api/ingest",
  );
  Relay.init({ projectKey, endpoint: settings.endpoint });
  Relay.captureException("example");
  await Relay.flush();
  expect(send.mock.calls[1][0]).toBe(settings.endpoint);
});
