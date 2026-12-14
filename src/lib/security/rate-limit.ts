import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logEvent } from "@/lib/logger";

interface Bucket {
  count: number;
  resetAt: number;
}

const store = new Map<string, Bucket>();
let lastCleanup = 0;
let distributedLimiterUnavailableUntil = 0;

const CLEANUP_INTERVAL_MS = 60_000;
const DISTRIBUTED_RETRY_MS = 5 * 60_000;

function cleanup(now: number) {
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) return;
  lastCleanup = now;
  for (const [key, bucket] of store) {
    if (bucket.resetAt <= now) store.delete(key);
  }
}

function memoryRateLimit(
  key: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  cleanup(now);

  const existing = store.get(key);
  if (!existing || existing.resetAt <= now) {
    const bucket: Bucket = { count: 1, resetAt: now + windowMs };
    store.set(key, bucket);
    return { allowed: true, remaining: Math.max(0, limit - 1), resetAt: bucket.resetAt };
  }

  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: existing.resetAt };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    resetAt: existing.resetAt,
  };
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

/**
 * Rate limit requests.
 *
 * In hosted Supabase mode this uses the atomic `check_rate_limit` Postgres
 * function, so limits are shared across all serverless instances. Local
 * development falls back to an in-process sliding window.
 */
export async function checkRateLimit(
  key: string,
  limit = 20,
  windowMs = 60_000
): Promise<RateLimitResult> {
  if (isSupabaseConfigured() && Date.now() >= distributedLimiterUnavailableUntil) {
    try {
      const admin = createSupabaseAdminClient();
      const { data, error } = await admin.rpc("check_rate_limit", {
        p_key: key,
        p_limit: limit,
        p_window_seconds: Math.max(1, Math.ceil(windowMs / 1000)),
      });

      if (!error && Array.isArray(data) && data[0]) {
        const row = data[0] as {
          allowed: boolean;
          remaining: number;
          reset_at: string;
        };
        return {
          allowed: Boolean(row.allowed),
          remaining: Number(row.remaining ?? 0),
          resetAt: new Date(row.reset_at).getTime(),
        };
      }

      if (error) {
        // The function is installed by the latest migration. Retry later so a
        // database that is migrated after deploy recovers automatically, and
        // keep using per-instance limits in the meantime.
        distributedLimiterUnavailableUntil = Date.now() + DISTRIBUTED_RETRY_MS;
        logEvent("warn", "rate_limit.distributed_unavailable", {
          code: error.code,
          message: error.message,
        });
      }
    } catch (err) {
      distributedLimiterUnavailableUntil = Date.now() + DISTRIBUTED_RETRY_MS;
      logEvent("warn", "rate_limit.distributed_error", {
        message: err instanceof Error ? err.message : "Unknown error",
      });
    }
  }

  return memoryRateLimit(key, limit, windowMs);
}

export function clearRateLimitStore() {
  store.clear();
  lastCleanup = 0;
  distributedLimiterUnavailableUntil = 0;
}

export function resetDistributedRateLimiterForTests() {
  distributedLimiterUnavailableUntil = 0;
}
