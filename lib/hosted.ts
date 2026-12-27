// Evaluated by the server. No credential is passed to the client.
export function storagePending() {
  return Boolean(
    process.env.VERCEL &&
    (!process.env.DATABASE_URL ||
      !(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) ||
      !(process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN)),
  );
}
