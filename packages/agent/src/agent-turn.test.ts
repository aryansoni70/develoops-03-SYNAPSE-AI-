import { describe, expect, it } from 'vitest';
import { FakeProvider } from './fake';
import { providerAsLanguageModel } from './provider-model';
import { createPlannerAgent } from './planner-agent';
import { buildToolSet, readCost, runAgentStream, type AgentStep } from './agent-turn';

const specs = [
  { name: 'get_order', description: 'look up an order', inputSchema: { type: 'object', properties: { orderId: { type: 'string' } } } },
];

function agentWith(fake: FakeProvider, execute: Parameters<typeof buildToolSet>[1]) {
  return createPlannerAgent({
    model: providerAsLanguageModel(fake, { agent: 'planner', model: 'fake-model' }),
    instructions: 'planner',
    tools: buildToolSet(specs, execute),
  });
}

describe('runAgentStream', () => {
  it('forwards reasoning deltas to onReasoning, separate from text', async () => {
    const fake = new FakeProvider();
    fake.enqueue('planner', FakeProvider.withReasoning('Compare budgets first.', FakeProvider.text('PU-216 breaks first.')));
    const agent = agentWith(fake, async () => ({ content: '{}', isError: false }));
    let text = '';
    let thought = '';
    await runAgentStream(agent, { messages: [{ role: 'user', content: 'x' }], abortSignal: new AbortController().signal }, {
      onText: d => (text += d),
      onReasoning: d => (thought += d),
    });
    expect(thought).toBe('Compare budgets first.');
    expect(text).toBe('PU-216 breaks first.');
  });

  it('reads the cost the provider model attaches', () => {
    expect(readCost({ sto: { costUsd: 0.012 } })).toBe(0.012);
    expect(readCost({ sto: { costUsd: null } })).toBeNull();
    expect(readCost(undefined)).toBeNull();
  });

  it('streams text, reports each step with its tool calls and tokens, and sums the totals', async () => {
    const fake = new FakeProvider();
    fake.enqueue('planner', FakeProvider.toolCall('get_order', { orderId: 'a' }, 'Let me check.'), FakeProvider.text('Done.'));
    const executed: unknown[] = [];
    const agent = agentWith(fake, async (_name, input) => {
      executed.push(input);
      return { content: '{"order":"a"}', isError: false };
    });
    let text = '';
    const starts: number[] = [];
    const ended: AgentStep[] = [];
    const totals = await runAgentStream(agent, { messages: [{ role: 'user', content: 'hi' }], abortSignal: new AbortController().signal }, {
      onText: (d) => (text += d),
      onStepStart: (i) => starts.push(i),
      onStepEnd: (s) => ended.push(s),
    });
    expect(text).toBe('Let me check.Done.');
    expect(executed).toEqual([{ orderId: 'a' }]);
    expect(starts).toEqual([0, 1]);
    expect(ended.map((s) => s.toolCalls)).toEqual([['get_order'], []]);
    expect(totals).toMatchObject({ tokensIn: 20, tokensOut: 20, costUsd: null });
    expect(totals.steps).toHaveLength(2);
  });

  it('sends an isError tool result to the model as an error', async () => {
    const fake = new FakeProvider();
    fake.enqueue('planner', FakeProvider.toolCall('get_order', { orderId: 'zzz' }), FakeProvider.text('Sorry.'));
    const agent = agentWith(fake, async () => ({ content: '{"error":"unknown order"}', isError: true }));
    await runAgentStream(agent, { messages: [{ role: 'user', content: 'x' }], abortSignal: new AbortController().signal }, { onText: () => {} });
    const sent = JSON.stringify(fake.calls[1]!.messages.at(-1)!.content);
    expect(sent).toContain('unknown order');
    expect(sent).toContain('"isError":true');
  });

  it('throws the model error so the caller can mark the reply failed', async () => {
    const fake = new FakeProvider();
    fake.enqueue('planner', () => {
      throw new Error('provider down');
    });
    const agent = agentWith(fake, async () => ({ content: '{}', isError: false }));
    await expect(
      runAgentStream(agent, { messages: [{ role: 'user', content: 'x' }], abortSignal: new AbortController().signal }, { onText: () => {} }),
    ).rejects.toThrow('provider down');
    expect(fake.calls).toHaveLength(1);
  });

  it('stops streaming when aborted mid-reply', async () => {
    const fake = new FakeProvider();
    const controller = new AbortController();
    fake.enqueue('planner', FakeProvider.text('x'.repeat(600)));
    const agent = agentWith(fake, async () => ({ content: '{}', isError: false }));
    let text = '';
    await runAgentStream(agent, { messages: [{ role: 'user', content: 'x' }], abortSignal: controller.signal }, {
      onText: (d) => {
        text += d;
        if (text.length > 50) controller.abort();
      },
    }).catch(() => undefined);
    expect(controller.signal.aborted).toBe(true);
    expect(text.length).toBeLessThan(600);
  });
});
