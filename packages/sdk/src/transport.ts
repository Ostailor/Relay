const bodyLimit = 256 * 1024;
const encoder = new TextEncoder();
const bytes = (value: string) => encoder.encode(value).byteLength;

export function createTransport(
  projectKey: string,
  endpoint: string,
  send: typeof fetch,
) {
  const prefix = `{"projectKey":${JSON.stringify(projectKey)},"events":[`;
  const baseSize = bytes(prefix) + 2;
  const queue: { json: string; size: number }[] = [];
  let active: Promise<boolean> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retries = 0;
  let retryDelay = 0;
  let closed = false;

  function schedule(delay: number) {
    if (closed || timer || active) return;
    timer = setTimeout(flush, delay);
    if (typeof timer === "object") timer.unref?.();
  }

  function enqueue(event: object) {
    if (closed || queue.length >= 200) return false;
    const json = JSON.stringify(event);
    const size = bytes(json);
    if (baseSize + size > bodyLimit) return false;
    queue.push({ json, size });
    if (queue.length >= 50 && retries === 0) void flush();
    else schedule(2000);
    return true;
  }

  async function drain() {
    let delivered = true;
    while (queue.length) {
      let size = baseSize;
      let count = 0;
      for (const item of queue) {
        const next = size + item.size + (count ? 1 : 0);
        if (count === 50 || next > bodyLimit) break;
        count++;
        size = next;
      }

      // Leave events in the queue until acknowledged, preserving IDs across retries.
      const body =
        prefix +
        queue
          .slice(0, count)
          .map(({ json }) => json)
          .join(",") +
        "]}";
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      let status = 0;
      let retryAfter = 0;
      try {
        const response = await send(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          referrerPolicy: "no-referrer",
          keepalive: size < 60 * 1024,
          signal: controller.signal,
          body,
        });
        status = response.status;
        retryAfter = Number(response.headers.get("Retry-After")) || 0;
        await response.body?.cancel();
      } catch {
        // Network failures must never interrupt application code.
      } finally {
        clearTimeout(timeout);
      }

      if (status < 200 || status >= 300) {
        delivered = false;
        const transient =
          !status || status === 408 || status === 429 || status >= 500;
        if (transient && !closed && retries < 3) {
          retries++;
          retryDelay = Math.max(Math.min(retryAfter, 300), 2 ** retries) * 1000;
          return false;
        }
      }
      retries = 0;
      queue.splice(0, count);
    }
    return delivered;
  }

  function flush(): Promise<boolean> {
    if (active) return active;
    clearTimeout(timer);
    timer = undefined;
    if (!queue.length) return Promise.resolve(true);
    active = drain().finally(() => {
      active = undefined;
      if (queue.length) schedule(retryDelay);
    });
    return active;
  }

  function close() {
    closed = true;
    return flush();
  }

  return { enqueue, flush, close };
}
