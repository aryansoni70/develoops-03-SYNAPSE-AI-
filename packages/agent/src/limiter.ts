/**
 * Rate limiter and retry-with-backoff for AI gateway calls (ported from Aceraa as is).
 *
 * Two concerns, one injectable clock:
 *  * Token bucket per gateway key (requests per minute). A caller waits for a token
 *    before making a call, so it never exceeds a gateway's RPM.
 *  * Retry with exponential backoff and jitter on HTTP 429 and 5xx, honouring a
 *    `Retry-After` header when the server sends one (seconds or an HTTP date).
 *
 * The clock and the sleep function are injected, so bucket refill and backoff
 * delays are deterministic in tests — no real timers, no wall-clock dependence.
 *
 * The slow/normal latency-profile timeouts live here too because the caller applies
 * them per gateway request: slow = 90 s step / 45 s first-token; normal = 30 s / 15 s.
 */

export type LatencyProfile = 'normal' | 'slow';

export interface CallTimeouts {
  /** Max time for a whole model step (tool calls included). */
  stepTimeoutMs: number;
  /** Max time to wait for the first token. */
  firstTokenTimeoutMs: number;
}

export function timeoutsForProfile(profile: LatencyProfile): CallTimeouts {
  if (profile === 'slow') {
    return { stepTimeoutMs: 90_000, firstTokenTimeoutMs: 45_000 };
  }
  return { stepTimeoutMs: 30_000, firstTokenTimeoutMs: 15_000 };
}

/** Reads AI_LATENCY_PROFILE from the environment; anything but 'normal' is 'slow'. */
export function latencyProfileFromEnv(): LatencyProfile {
  return process.env.AI_LATENCY_PROFILE === 'normal' ? 'normal' : 'slow';
}

/** An injectable clock, so tests can drive time deterministically. */
export interface Clock {
  now(): number;
}

export const realClock: Clock = {
  now: () => Date.now(),
};

/** An error returned by a gateway, carrying an HTTP status and headers. */
export interface GatewayError extends Error {
  status?: number;
  statusCode?: number;
  headers?: Record<string, string>;
  responseHeaders?: Record<string, string>;
}

export function gatewayStatus(error: unknown): number | undefined {
  const e = error as GatewayError | undefined;
  return typeof e?.status === 'number' ? e.status : typeof e?.statusCode === 'number' ? e.statusCode : undefined;
}

/** True when the error is an HTTP 429 or 5xx that is safe to retry. */
export function isRateLimitError(error: unknown): error is GatewayError {
  const status = gatewayStatus(error);
  if (typeof status === 'number' && (status === 429 || (status >= 500 && status < 600))) return true;
  if (typeof (error as Error)?.message === 'string' && /rate limit/i.test((error as Error).message)) return true;
  return false;
}

/** Milliseconds to wait before retrying, from a `Retry-After` header or message. */
export function retryAfterMs(error: unknown, now: number): number | undefined {
  const e = error as GatewayError | undefined;
  const headers = e?.responseHeaders ?? e?.headers;
  const header = headers ? (headers['retry-after'] ?? headers['Retry-After']) : undefined;
  if (header !== undefined) {
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.max(0, Math.ceil(seconds * 1000));
    const date = Date.parse(String(header));
    if (!Number.isNaN(date)) return Math.max(0, date - now);
  }
  // Groq error messages often include "Please try again in 3.255s"
  if (typeof e?.message === 'string') {
    const match = /try again in ([0-9]+(?:\.[0-9]+)?)s/i.exec(e.message);
    if (match && match[1]) {
      const s = parseFloat(match[1]);
      if (Number.isFinite(s)) return Math.max(0, Math.ceil(s * 1000) + 500);
    }
  }
  return undefined;
}

/** Token bucket: `capacity` tokens, refilling at `refillPerSecond` tokens per second. */
export class TokenBucket {
  private tokens: number;
  private lastRefill: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    private readonly clock: Clock,
  ) {
    this.tokens = capacity;
    this.lastRefill = clock.now();
  }

  /** ms to wait until a token is available; 0 when one can be taken now. */
  timeToNextToken(): number {
    this.refill();
    if (this.tokens >= 1) return 0;
    const needed = 1 - this.tokens;
    return Math.ceil((needed / this.refillPerSecond) * 1000);
  }

  /** Consume one token. Call only when timeToNextToken() is 0. */
  take(): void {
    if (!this.tryTake()) {
      throw new Error('TokenBucket: no token available');
    }
  }

  /** Consume one token if one is available now; never waits. */
  tryTake(): boolean {
    this.refill();
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }

  private refill(): void {
    const now = this.clock.now();
    const elapsedSeconds = (now - this.lastRefill) / 1000;
    this.tokens = Math.min(this.capacity, this.tokens + elapsedSeconds * this.refillPerSecond);
    this.lastRefill = now;
  }
}

export interface RateLimitOptions {
  requestsPerMinute: number;
  /** Max burst (bucket capacity). Defaults to requestsPerMinute. */
  burst?: number;
}

/** Token buckets, one per gateway key. */
export class RateLimiter {
  private readonly buckets = new Map<string, TokenBucket>();

  constructor(
    private readonly limits: Record<string, RateLimitOptions>,
    private readonly clock: Clock,
  ) {}

  /** ms to wait before the next call to `gateway` may proceed (0 if it may proceed now). */
  timeToNextToken(gateway: string): number {
    return this.bucketFor(gateway).timeToNextToken();
  }

  /** Consume one token for `gateway`. */
  take(gateway: string): void {
    this.bucketFor(gateway).take();
  }

  /**
   * Wait until one token is available, then consume it. Concurrent callers may wake together, so
   * the loop re-checks instead of trusting the wait computed before sleeping.
   */
  async acquire(gateway: string, sleep: (ms: number) => Promise<void>, signal?: AbortSignal): Promise<void> {
    const bucket = this.bucketFor(gateway);
    for (;;) {
      if (signal?.aborted) throw signal.reason ?? new Error('AI request aborted');
      const waitMs = bucket.timeToNextToken();
      if (waitMs === 0 && bucket.tryTake()) return;
      await sleep(Math.max(1, waitMs));
    }
  }

  private bucketFor(gateway: string): TokenBucket {
    let bucket = this.buckets.get(gateway);
    if (!bucket) {
      const limit = this.limits[gateway];
      if (!limit) {
        throw new Error(`RateLimiter: no rate limit configured for gateway "${gateway}"`);
      }
      const rpm = limit.requestsPerMinute;
      bucket = new TokenBucket(limit.burst ?? rpm, rpm / 60, this.clock);
      this.buckets.set(gateway, bucket);
    }
    return bucket;
  }
}

export interface BackoffOptions {
  /** First retry delay in ms. Default 1000. */
  baseDelayMs?: number;
  /** Max delay in ms. Default 30000. */
  maxDelayMs?: number;
  /** Jitter factor 0..1; a random fraction of the delay is added. Default 0. */
  jitter?: number;
}

function backoffMs(attempt: number, options: Required<BackoffOptions>): number {
  // `attempt` is 1-based: 1 = the first retry.
  const exponential = options.baseDelayMs * Math.pow(2, attempt - 1);
  const capped = Math.min(exponential, options.maxDelayMs);
  const jitter = options.jitter > 0 ? Math.random() * capped * options.jitter : 0;
  return Math.floor(capped + jitter);
}

export interface ExecuteWithRateLimitOptions<T> {
  gateway: string;
  limiter: RateLimiter;
  clock: Clock;
  sleep: (ms: number) => Promise<void>;
  fn: () => Promise<T>;
  /** Total attempts including the first try. Default 5. */
  maxAttempts?: number;
  /** Backoff tuning. Defaults: base 1000 ms, max 30000 ms, jitter 0. */
  backoff?: BackoffOptions;
  /** Called before each retry with (attempt, delayMs, error). */
  onRetry?: (attempt: number, delayMs: number, error: GatewayError) => void;
  /** Caller cancellation; checked before each attempt and each wait. */
  signal?: AbortSignal;
}

/**
 * Run `fn` with per-gateway rate limiting and retry-on-429/5xx backoff.
 *
 * Before each attempt it waits for a token from the gateway's bucket. On a 429 or
 * 5xx it sleeps for `Retry-After` (when present) or exponential backoff + jitter,
 * then retries, up to `maxAttempts`. Any other error propagates immediately.
 */
export async function executeWithRateLimit<T>(opts: ExecuteWithRateLimitOptions<T>): Promise<T> {
  const maxAttempts = opts.maxAttempts ?? 5;
  const backoff: Required<BackoffOptions> = {
    baseDelayMs: opts.backoff?.baseDelayMs ?? 1000,
    maxDelayMs: opts.backoff?.maxDelayMs ?? 30_000,
    jitter: opts.backoff?.jitter ?? 0,
  };

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await opts.limiter.acquire(opts.gateway, opts.sleep, opts.signal);

    try {
      return await opts.fn();
    } catch (error) {
      lastError = error;
      if (!isRateLimitError(error)) {
        throw error;
      }
      if (attempt === maxAttempts) {
        throw error;
      }
      const err = error;
      const retryAfter = retryAfterMs(err, opts.clock.now());
      const delayMs = retryAfter ?? backoffMs(attempt, backoff);
      if (opts.onRetry) {
        opts.onRetry(attempt, delayMs, err);
      }
      if (opts.signal?.aborted) throw opts.signal.reason ?? new Error('AI request aborted');
      await opts.sleep(delayMs);
    }
  }
  throw lastError;
}
