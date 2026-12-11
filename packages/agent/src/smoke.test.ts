import { describe, expect, it } from 'vitest';
import { runSmoke } from './smoke';

describe('runSmoke', () => {
  it('reports a failure (never throws) when the model is unavailable', async () => {
    const saved = { p: process.env.AI_PROVIDER, m: process.env.AI_MODEL_AGENT };
    process.env.AI_PROVIDER = 'live';
    delete process.env.AI_MODEL_AGENT;
    try {
      const [r] = await runSmoke();
      expect(r).toMatchObject({ role: 'agent', ok: false });
      expect(r!.error).toMatch(/AI_MODEL_AGENT/);
    } finally {
      if (saved.p === undefined) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = saved.p;
      if (saved.m !== undefined) process.env.AI_MODEL_AGENT = saved.m;
    }
  });
});
