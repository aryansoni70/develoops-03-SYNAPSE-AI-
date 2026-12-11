import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Clock,
  executeWithRateLimit,
  gatewayStatus,
  isRateLimitError,
  latencyProfileFromEnv,
  realClock,
  RateLimiter,
  retryAfterMs,
  timeoutsForProfile,
  TokenBucket,
} from './limiter';

class FakeClock implements Clock {
  nowMs = 0;
  now(): number {
    return this.nowMs;
  }
  advance(ms: number): void {
    this.nowMs += ms;
  }
}

function makeError(status: number, headers?: Record<string, string>): Error {
  const error = new Error(`gateway ${status}`) as Error & {
    status: number;
    headers?: Record<string, string>;
  };
  error.status = status;
  if (headers) error.headers = headers;
  return error;
}

describe('timeoutsForProfile', () => {
  it('slow profile uses the long NIM timeouts', () => {
    expect(timeoutsForProfile('slow')).toEqual({ stepTimeoutMs: 90_000, firstTokenTimeoutMs: 45_000 });
  });

  it('normal profile uses the production timeouts', () => {
    expect(timeoutsForProfile('normal')).toEqual({ stepTimeoutMs: 30_000, firstTokenTimeoutMs: 15_000 });
  });
});

describe('latencyProfileFromEnv', () => {
  const saved = process.env.AI_LATENCY_PROFILE;
  beforeEach(() => {
    delete process.env.AI_LATENCY_PROFILE;
  });
  afterEach(() => {
    if (saved === undefined) {
      delete process.env.AI_LATENCY_PROFILE;
    } else {
      process.env.AI_LATENCY_PROFILE = saved;
    }
  });

  it('defaults to slow', () => {
    expect(latencyProfileFromEnv()).toBe('slow');
  });

  it('reads normal and slow', () => {
    process.env.AI_LATENCY_PROFILE = 'normal';
    expect(latencyProfileFromEnv()).toBe('normal');
    process.env.AI_LATENCY_PROFILE = 'slow';
    expect(latencyProfileFromEnv()).toBe('slow');
  });

  it('treats anything else as slow', () => {
    process.env.AI_LATENCY_PROFILE = 'weird';
    expect(latencyProfileFromEnv()).toBe('slow');
  });
});

describe('realClock', () => {
  it('returns a current-ish timestamp', () => {
    const before = Date.now();
    const now = realClock.now();
    const after = Date.now();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(after);
  });
});

describe('TokenBucket', () => {
  it('lets you take up to capacity tokens immediately', () => {
    const clock = new FakeClock();
    const bucket = new TokenBucket(2, 60, clock); // 2 tokens, refills 1/sec
    expect(bucket.timeToNextToken()).toBe(0);
    bucket.take();
    expect(bucket.timeToNextToken()).toBe(0);
    bucket.take();
    const wait = bucket.timeToNextToken();
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(1050);
  });

  it('refills over time with the fake clock', () => {
    const clock = new FakeClock();
    const bucket = new TokenBucket(1, 60, clock);
    bucket.take();
    expect(bucket.timeToNextToken()).toBeGreaterThan(0);
    clock.advance(1000);
    expect(bucket.timeToNextToken()).toBe(0);
    bucket.take();
  });

  it('caps tokens at capacity no matter how long you wait', () => {
    const clock = new FakeClock();
    const bucket = new TokenBucket(1, 60, clock);
    clock.advance(3_600_000); // an hour: far more than needed to refill
    expect(bucket.timeToNextToken()).toBe(0);
    bucket.take();
    expect(bucket.timeToNextToken()).toBeGreaterThan(0);
  });
});

describe('RateLimiter', () => {
  it('tracks an independent bucket per gateway', () => {
    const clock = new FakeClock();
    const limiter = new RateLimiter(
      { nebius: { requestsPerMinute: 60, burst: 1 }, backup: { requestsPerMinute: 60, burst: 1 } },
      clock,
    );
    expect(limiter.timeToNextToken('nebius')).toBe(0);
    expect(limiter.timeToNextToken('backup')).toBe(0);
    limiter.take('nebius');
    expect(limiter.timeToNextToken('nebius')).toBeGreaterThan(0);
    // another gateway is unaffected by nebius's consumption
    expect(limiter.timeToNextToken('backup')).toBe(0);
  });

  it('throws on a gateway with no configured limit', () => {
    const limiter = new RateLimiter({}, new FakeClock());
    expect(() => limiter.timeToNextToken('nebius')).toThrow(/no rate limit configured for gateway "nebius"/);
  });
});

describe('executeWithRateLimit', () => {
  const limits = { nebius: { requestsPerMinute: 60, burst: 10 } };

  function harness(responses: Array<{ ok: boolean; status?: number; headers?: Record<string, string> }>) {
    const clock = new FakeClock();
    const sleeps: number[] = [];
    const retries: Array<{ attempt: number; delayMs: number; status: number }> = [];
    let index = 0;
    const limiter = new RateLimiter(limits, clock);
    const fn = vi.fn(async () => {
      const response = responses[index++]!;
      if (!response.ok) {
        throw makeError(response.status ?? 500, response.headers);
      }
      return 'done';
    });
    const run = (overrides: Partial<Parameters<typeof executeWithRateLimit>[0]> = {}) =>
      executeWithRateLimit({
        gateway: 'nebius',
        limiter,
        clock,
        sleep: (ms) => {
          sleeps.push(ms);
          clock.advance(ms);
          return Promise.resolve();
        },
        fn,
        ...overrides,
        onRetry: (attempt, delayMs, error) => {
          retries.push({ attempt, delayMs, status: error.status! });
          overrides.onRetry?.(attempt, delayMs, error);
        },
      });
    return { clock, sleeps, retries, fn, run, limiter };
  }

  it('succeeds on the first try with no sleeping', async () => {
    const { run, fn, sleeps } = harness([{ ok: true }]);
    await expect(run()).resolves.toBe('done');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });

  it('retries on 429 and then succeeds', async () => {
    const { run, fn, sleeps, retries } = harness([
      { ok: false, status: 429 },
      { ok: false, status: 429 },
      { ok: true },
    ]);
    await expect(run()).resolves.toBe('done');
    expect(fn).toHaveBeenCalledTimes(3);
    // jitter is 0: first retry 1000 ms, second retry 2000 ms
    expect(sleeps).toEqual([1000, 2000]);
    expect(retries).toEqual([
      { attempt: 1, delayMs: 1000, status: 429 },
      { attempt: 2, delayMs: 2000, status: 429 },
    ]);
  });

  it('retries on 5xx', async () => {
    const { run, fn, sleeps } = harness([{ ok: false, status: 500 }, { ok: true }]);
    await expect(run()).resolves.toBe('done');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([1000]);
  });

  it('gives up after maxAttempts and throws the last error', async () => {
    const { run, fn, sleeps } = harness([
      { ok: false, status: 429 },
      { ok: false, status: 429 },
      { ok: false, status: 429 },
    ]);
    await expect(run({ maxAttempts: 3 })).rejects.toThrow(/gateway 429/);
    expect(fn).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([1000, 2000]);
  });

  it('honours a Retry-After header in seconds', async () => {
    const { run, fn, sleeps } = harness([
      { ok: false, status: 429, headers: { 'retry-after': '5' } },
      { ok: true },
    ]);
    await expect(run()).resolves.toBe('done');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([5000]);
  });

  it('honours a Retry-After HTTP date', async () => {
    const clock = new FakeClock();
    const future = new Date(clock.nowMs + 7000).toUTCString();
    const responses = [
      { ok: false, status: 429, headers: { 'Retry-After': future } },
      { ok: true },
    ];
    let index = 0;
    const limiter = new RateLimiter({ nebius: { requestsPerMinute: 60, burst: 10 } }, clock);
    const fn = vi.fn(async () => {
      const response = responses[index++]!;
      if (!response.ok) throw makeError(response.status!, response.headers);
      return 'done';
    });
    const sleeps: number[] = [];
    await executeWithRateLimit({
      gateway: 'nebius',
      limiter,
      clock,
      sleep: (ms) => {
        sleeps.push(ms);
        clock.advance(ms);
        return Promise.resolve();
      },
      fn,
    });
    expect(fn).toHaveBeenCalledTimes(2);
    expect(sleeps[0]).toBeGreaterThanOrEqual(6900);
    expect(sleeps[0]).toBeLessThanOrEqual(7100);
  });

  it('does not retry a non-rate-limit error (400)', async () => {
    const { run, fn, sleeps } = harness([{ ok: false, status: 400 }]);
    await expect(run()).rejects.toThrow(/gateway 400/);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });

  it('rate limiting forces a wait between calls', async () => {
    const strict = { nebius: { requestsPerMinute: 60, burst: 1 } };
    const clock = new FakeClock();
    const sleeps: number[] = [];
    const limiter = new RateLimiter(strict, clock);
    const fn = vi.fn(async () => 'ok');
    const run = () =>
      executeWithRateLimit({
        gateway: 'nebius',
        limiter,
        clock,
        sleep: (ms) => {
          sleeps.push(ms);
          clock.advance(ms);
          return Promise.resolve();
        },
        fn,
      });
    await expect(run()).resolves.toBe('ok');
    // second call right away: bucket empty, must wait ~1 second for a token
    await expect(run()).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([1000]);
  });

  it('realClock is the default real clock', () => {
    expect(typeof realClock.now).toBe('function');
  });
});

describe('gatewayStatus and helpers', () => {
  it('reads status and statusCode', () => {
    expect(gatewayStatus(makeError(429))).toBe(429);
    const e = new Error('x') as Error & { statusCode: number };
    e.statusCode = 502;
    expect(gatewayStatus(e)).toBe(502);
    expect(gatewayStatus(new Error('no status'))).toBeUndefined();
  });

  it('isRateLimitError matches 429 and 5xx only', () => {
    expect(isRateLimitError(makeError(429))).toBe(true);
    expect(isRateLimitError(makeError(500))).toBe(true);
    expect(isRateLimitError(makeError(599))).toBe(true);
    expect(isRateLimitError(makeError(400))).toBe(false);
    expect(isRateLimitError(makeError(499))).toBe(false);
    expect(isRateLimitError(new Error('boom'))).toBe(false);
  });

  it('retryAfterMs parses seconds and returns undefined when absent', () => {
    expect(retryAfterMs(makeError(429, { 'retry-after': '3' }), 1000)).toBe(3000);
    expect(retryAfterMs(makeError(429), 1000)).toBeUndefined();
    expect(retryAfterMs(makeError(429, {}), 1000)).toBeUndefined();
  });
});
