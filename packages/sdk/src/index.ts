import { pathname, text } from "./privacy";
import { createTransport } from "./transport";

export interface RelayOptions {
  projectKey: string;
  /** Full ingestion URL, including /api/ingest. */
  endpoint?: string;
  environment?: string;
  release?: string;
  /** Listen to browser errors and unhandled promise rejections. Default true. */
  captureUnhandled?: boolean;
  /** Record global fetch calls through response headers. Default false. */
  instrumentFetch?: boolean;
  /** Synchronously transform a redacted event, or return null to discard it. */
  beforeSend?: (event: RelayEvent) => RelayEvent | null;
}

export interface Span {
  name: string;
  service: string;
  /** Milliseconds since the start of the request. */
  start: number;
  duration: number;
}

export interface RequestTrace {
  method: string;
  path: string;
  status: number;
  /** Total elapsed milliseconds. */
  duration: number;
  spans?: Span[];
}

export type RelayEvent = {
  environment: string;
  release: string;
} & (
  | {
      type: "error";
      name: string;
      message: string;
      path?: string;
      stack?: string;
    }
  | ({ type: "request" } & RequestTrace)
);

function milliseconds(value: number) {
  return Number.isFinite(value) ? Math.min(86_400_000, Math.max(0, value)) : 0;
}

// Rebuild from known fields. This also prevents an untyped hook from
// serializing unsupported data or replacing SDK-generated IDs and timestamps.
function sanitize(event: RelayEvent): RelayEvent | null {
  const context = {
    environment: text(event.environment, 128, "production"),
    release: text(event.release, 128, "unknown"),
  };
  if (event.type === "error") {
    return {
      ...context,
      type: "error",
      name: text(event.name, 256, "Error"),
      message: text(event.message, 4096, "Unknown error"),
      stack: event.stack ? text(event.stack, 32768) : undefined,
      path: event.path ? pathname(event.path) : undefined,
    };
  }
  if (event.type !== "request") return null;
  const { status, method, path, duration, spans } = event;
  if (!Number.isInteger(status) || status < 0 || status > 599) return null;
  if (typeof method !== "string" || !/^[a-z]{1,16}$/i.test(method)) return null;
  return {
    ...context,
    type: "request",
    method: method.toUpperCase(),
    path: pathname(path),
    status,
    duration: milliseconds(duration),
    spans: spans?.slice(0, 100).map((span) => ({
      name: text(span.name, 256, "span"),
      service: text(span.service, 128, "app"),
      start: milliseconds(span.start),
      duration: milliseconds(span.duration),
    })),
  };
}

function eventId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // randomUUID is unavailable in insecure browser contexts, including LAN development.
  const id = crypto.getRandomValues(new Uint8Array(16));
  id[6] = (id[6] & 15) | 64;
  id[8] = (id[8] & 63) | 128;
  return Array.from(
    id,
    (n, i) =>
      ([4, 6, 8, 10].includes(i) ? "-" : "") + n.toString(16).padStart(2, "0"),
  ).join("");
}

function createClient(options: RelayOptions) {
  const browser = typeof window !== "undefined";
  const hosted = /^relay_observe_[A-Za-z0-9_-]{43}$/.test(options.projectKey);
  const endpoint =
    options.endpoint ||
    (!browser &&
      typeof process !== "undefined" &&
      process.env.RELAY_ENDPOINT) ||
    (hosted
      ? "https://relay-observe.vercel.app/api/ingest"
      : browser
        ? "/api/ingest"
        : "http://localhost:3000/api/ingest");
  const {
    environment = "production",
    release = "unknown",
    beforeSend,
  } = options;
  const original = globalThis.fetch;
  const send = original.bind(globalThis);
  const transport = createTransport(options.projectKey, endpoint, send);
  function enqueue(input: RelayEvent) {
    let event = sanitize(input);
    if (!event) return false;
    if (beforeSend) {
      const changed = beforeSend(event);
      if (!changed || changed.type !== input.type) return false;
      event = sanitize(changed);
      if (!event) return false;
    }
    return transport.enqueue({
      ...event,
      id: eventId(),
      timestamp: Date.now(),
    });
  }

  function captureException(error: unknown, context?: { path?: string }) {
    try {
      const exception = error instanceof Error ? error : undefined;
      return enqueue({
        type: "error",
        environment,
        release,
        name: exception?.name ?? "Error",
        message: exception?.message ?? String(error),
        stack: exception?.stack,
        path: context?.path ?? globalThis.location?.pathname,
      });
    } catch {
      return false;
    }
  }

  function captureRequest(request: RequestTrace) {
    try {
      return enqueue({ ...request, type: "request", environment, release });
    } catch {
      return false;
    }
  }

  const instrumented: typeof fetch = async (input, init) => {
    const start = performance.now();
    let status = 0;
    try {
      const response = await send(input, init);
      status = response.status;
      return response;
    } finally {
      const request = input instanceof Request ? input : undefined;
      captureRequest({
        method: init?.method ?? request?.method ?? "GET",
        path: request?.url ?? String(input),
        duration: performance.now() - start,
        status,
      });
    }
  };

  const onError = (event: ErrorEvent) =>
    captureException(event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent) =>
    captureException(event.reason);
  if (browser) {
    window.addEventListener("pagehide", transport.flush);
    if (options.captureUnhandled !== false) {
      window.addEventListener("error", onError);
      window.addEventListener("unhandledrejection", onRejection);
    }
  }
  if (options.instrumentFetch) globalThis.fetch = instrumented;

  function close() {
    if (browser) {
      window.removeEventListener("pagehide", transport.flush);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    }
    if (globalThis.fetch === instrumented) globalThis.fetch = original;
    return transport.close();
  }

  return { captureException, captureRequest, flush: transport.flush, close };
}

let client: ReturnType<typeof createClient> | undefined;

export const Relay = {
  init(options: RelayOptions) {
    if (!options.projectKey?.trim() || options.projectKey.length > 128)
      throw new Error("Relay requires a project key of 1–128 characters");
    void client?.close();
    client = createClient(options);
  },

  /** Returns true if the event was queued. */
  captureException(error: unknown, context?: { path?: string }) {
    return client?.captureException(error, context) ?? false;
  },

  /** Returns true if the event was queued. */
  captureRequest(request: RequestTrace) {
    return client?.captureRequest(request) ?? false;
  },

  /** Resolves false on delivery failure. Concurrent flush calls share a single request stream. */
  flush() {
    return client?.flush() ?? Promise.resolve(true);
  },

  /** Remove listeners and instrumentation and attempt one final delivery. */
  close() {
    const previous = client;
    client = undefined;
    return previous?.close() ?? Promise.resolve(true);
  },
};
