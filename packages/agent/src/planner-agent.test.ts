import { describe, expect, it } from 'vitest';
import { jsonSchema, tool } from 'ai';
import { FakeProvider } from './fake';
import { providerAsLanguageModel } from './provider-model';
import { createPlannerAgent } from './planner-agent';
import type { CompletionResult } from './types';

const schema = jsonSchema<{ id: string }>({ type: 'object', properties: { id: { type: 'string' } }, required: ['id'] });
const model = (fake: FakeProvider) => providerAsLanguageModel(fake, { agent: 'planner', model: 'fake-model' });

function setup(opts: { maxSteps?: number; tokenBudget?: number; toolCallConcurrency?: number } = {}) {
  const fake = new FakeProvider();
  const ran: string[] = [];
  let active = 0;
  let maxActive = 0;
  const slowTool = (name: string) =>
    tool({
      description: name,
      inputSchema: schema,
      execute: async ({ id }) => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise(r => setTimeout(r, 20));
        active--;
        ran.push(`${name}:${id}`);
        return { ok: id };
      },
    });
  const agent = createPlannerAgent({
    model: model(fake),
    instructions: 'You are the planner.',
    tools: { get_risk_overview: slowTool('get_risk_overview'), list_options: slowTool('list_options'), compare_plans: slowTool('compare_plans') },
    ...opts,
  });
  return { fake, agent, ran, maxActive: () => maxActive };
}

const run = (agent: ReturnType<typeof setup>['agent']) => agent.generate({ messages: [{ role: 'user', content: 'what breaks first?' }] });

/** A step with text and a tool call in one reply. */
const textAndTool = (text: string, name: string, input: unknown): CompletionResult => FakeProvider.toolCall(name, input, text);

/** Tool that returns the executor shape `{ content, isError }`, failing for id "bad". */
const executorTool = (description: string) =>
  tool({
    description,
    inputSchema: schema,
    execute: async ({ id }): Promise<{ content: string; isError: boolean }> =>
      id === 'bad' ? { content: '{"error":"invalid input","issues":["actions: required"]}', isError: true } : { content: '{"ok":true}', isError: false },
  });

describe('createPlannerAgent', () => {
  it('passes the instructions as the system prompt and ends on a text reply', async () => {
    const { fake, agent } = setup();
    fake.enqueue('planner', FakeProvider.text('Done.'));
    const result = await run(agent);
    expect(result.text).toBe('Done.');
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]!.system).toBe('You are the planner.');
  });

  it('ends the turn after a successful clarification', async () => {
    const fake = new FakeProvider();
    const agent = createPlannerAgent({ model: model(fake), instructions: 'x', tools: { clarification: executorTool('card') } });
    fake.enqueue('planner', FakeProvider.toolCall('clarification', { id: 'c1' }), FakeProvider.text('must not run'));
    const result = await agent.generate({ messages: [{ role: 'user', content: 'x' }] });
    expect(result.steps).toHaveLength(1);
    expect(fake.pending('planner')).toBe(1);
  });

  it('ends the turn after a successful propose_import_mapping that came with text', async () => {
    const fake = new FakeProvider();
    const agent = createPlannerAgent({ model: model(fake), instructions: 'x', tools: { propose_import_mapping: executorTool('card') } });
    fake.enqueue('planner', textAndTool('I matched Account to Name.', 'propose_import_mapping', { id: 'm1' }), FakeProvider.text('must not run'));
    const result = await agent.generate({ messages: [{ role: 'user', content: 'x' }] });
    expect(result.steps).toHaveLength(1);
    expect(fake.pending('planner')).toBe(1);
  });

  it('keeps going after a textless propose_import_mapping so the model says what it matched', async () => {
    const fake = new FakeProvider();
    const agent = createPlannerAgent({ model: model(fake), instructions: 'x', tools: { propose_import_mapping: executorTool('card') } });
    fake.enqueue('planner', FakeProvider.toolCall('propose_import_mapping', { id: 'm1' }), FakeProvider.text('I matched your columns.'));
    const result = await agent.generate({ messages: [{ role: 'user', content: 'x' }] });
    expect(result.steps).toHaveLength(2);
    expect(result.text).toBe('I matched your columns.');
  });

  it('ends the turn after a successful propose_plan that came with text', async () => {
    const fake = new FakeProvider();
    const agent = createPlannerAgent({ model: model(fake), instructions: 'x', tools: { propose_plan: executorTool('plan card') } });
    fake.enqueue('planner', textAndTool('Customer priority saves PU-216.', 'propose_plan', { id: 'p1' }), FakeProvider.text('must not run'));
    const result = await agent.generate({ messages: [{ role: 'user', content: 'x' }] });
    expect(result.steps).toHaveLength(1);
    expect(fake.pending('planner')).toBe(1);
  });

  it('keeps going after a textless propose_plan so the model explains the card', async () => {
    const fake = new FakeProvider();
    const agent = createPlannerAgent({ model: model(fake), instructions: 'x', tools: { propose_plan: executorTool('plan card') } });
    fake.enqueue('planner', FakeProvider.toolCall('propose_plan', { id: 'p1' }), FakeProvider.text('Here is the plan.'));
    const result = await agent.generate({ messages: [{ role: 'user', content: 'x' }] });
    expect(result.steps).toHaveLength(2);
    expect(result.text).toBe('Here is the plan.');
  });

  it('keeps going when propose_plan fails validation, so the model can fix the plan', async () => {
    const fake = new FakeProvider();
    const agent = createPlannerAgent({ model: model(fake), instructions: 'x', tools: { propose_plan: executorTool('plan card') } });
    fake.enqueue('planner', textAndTool('Plan:', 'propose_plan', { id: 'bad' }), textAndTool('Fixed plan.', 'propose_plan', { id: 'p2' }), FakeProvider.text('never sent'));
    const result = await agent.generate({ messages: [{ role: 'user', content: 'x' }] });
    expect(result.steps).toHaveLength(2);
    expect(fake.pending('planner')).toBe(1);
  });

  it('ends a suggest_follow_ups step that has text', async () => {
    const fake = new FakeProvider();
    const agent = createPlannerAgent({ model: model(fake), instructions: 'x', tools: { suggest_follow_ups: executorTool('chips') } });
    fake.enqueue('planner', textAndTool('PU-216 breaks first.', 'suggest_follow_ups', { id: 's' }), FakeProvider.text('never sent'));
    const result = await agent.generate({ messages: [{ role: 'user', content: 'x' }] });
    expect(result.steps).toHaveLength(1);
  });

  it('stops after three steps of only invalid tool calls (nao hasRepeatedInvalidToolCalls)', async () => {
    const fake = new FakeProvider();
    const agent = createPlannerAgent({ model: model(fake), instructions: 'x', tools: { propose_plan: executorTool('plan card') } });
    for (let i = 0; i < 6; i++) fake.enqueue('planner', FakeProvider.toolCall('propose_plan', { id: 'bad' }, '', `c${i}`));
    const result = await agent.generate({ messages: [{ role: 'user', content: 'x' }] });
    expect(result.steps).toHaveLength(3);
  });

  it('stops on the same tool with the same input three times (nao MAX_IDENTICAL_TOOL_CALLS_PER_TURN)', async () => {
    const { fake, agent } = setup();
    for (let i = 0; i < 6; i++) fake.enqueue('planner', FakeProvider.toolCall('get_risk_overview', { id: 'same' }, '', `c${i}`));
    const result = await run(agent);
    expect(result.steps).toHaveLength(3);
  });

  it('stops after ten tool errors in a turn (nao MAX_TOOL_ERRORS_PER_TURN)', async () => {
    const fake = new FakeProvider();
    const failing = tool({
      description: 'fails',
      inputSchema: schema,
      execute: async (): Promise<{ content: string; isError: boolean }> => ({ content: '{"error":"no such order"}', isError: true }),
    });
    const agent = createPlannerAgent({ model: model(fake), instructions: 'x', tools: { get_order: failing }, maxSteps: 30, toolFreeFromStep: 30 });
    for (let i = 0; i < 15; i++) fake.enqueue('planner', FakeProvider.toolCall('get_order', { id: `o${i}` }, `try ${i}`, `c${i}`));
    const result = await agent.generate({ messages: [{ role: 'user', content: 'x' }] });
    expect(result.steps).toHaveLength(10);
  });

  it('offers only the active tools, and none from the tool-free step on', async () => {
    const fake = new FakeProvider();
    const noop = tool({ description: 'x', inputSchema: schema, execute: async () => ({ ok: true }) });
    const agent = createPlannerAgent({ model: model(fake), instructions: 'x', tools: { a: noop, b: noop, c: noop }, activeTools: ['a', 'b'], toolFreeFromStep: 2 });
    fake.enqueue('planner', FakeProvider.toolCall('a', { id: '1' }), FakeProvider.toolCall('b', { id: '2' }), FakeProvider.text('done'));
    await agent.generate({ messages: [{ role: 'user', content: 'x' }] });
    expect(fake.calls.map(c => (c.tools ?? []).map(t => t.name).sort())).toEqual([['a', 'b'], ['a', 'b'], []]);
  });

  it('stops at the step cap (default 10)', async () => {
    const { fake, agent } = setup({ maxSteps: 3 });
    for (let i = 0; i < 5; i++) fake.enqueue('planner', FakeProvider.toolCall('get_risk_overview', { id: `s${i}` }));
    const result = await run(agent);
    expect(result.steps).toHaveLength(3);
  });

  it('stops when the token budget is spent', async () => {
    // FakeProvider reports 10 in + 10 out per call, so a budget of 40 allows two calls.
    const { fake, agent } = setup({ tokenBudget: 40 });
    for (let i = 0; i < 5; i++) fake.enqueue('planner', FakeProvider.toolCall('get_risk_overview', { id: `s${i}` }));
    const result = await run(agent);
    expect(result.steps).toHaveLength(2);
  });

  it('serializes tool calls from one step by default and returns both results', async () => {
    const { fake, agent, ran, maxActive } = setup();
    fake.enqueue(
      'planner',
      {
        content: [
          { type: 'tool_use', id: 'c1', name: 'get_risk_overview', input: { id: 'a' } },
          { type: 'tool_use', id: 'c2', name: 'list_options', input: { id: 'b' } },
        ],
        stopReason: 'tool_use',
        model: 'fake-model',
        usage: { tokensIn: 10, tokensOut: 10 },
        costUsd: null,
      },
      FakeProvider.text('Both done.'),
    );
    const result = await run(agent);
    expect(ran.sort()).toEqual(['get_risk_overview:a', 'list_options:b']);
    expect(maxActive()).toBe(1);
    expect(result.text).toBe('Both done.');
    const toolResults = JSON.stringify(fake.calls[1]!.messages.at(-1)!.content);
    expect(toolResults).toContain('"toolUseId":"c1"');
    expect(toolResults).toContain('"toolUseId":"c2"');
  });

  it('sends a thrown tool error back to the model instead of throwing', async () => {
    const fake = new FakeProvider();
    const agent = createPlannerAgent({
      model: model(fake),
      instructions: 'x',
      tools: { get_order: tool({ description: 'fails', inputSchema: schema, execute: async (): Promise<{ ok: string }> => { throw new Error('database unavailable'); } }) },
    });
    fake.enqueue('planner', FakeProvider.toolCall('get_order', { id: 'a' }), FakeProvider.text('Sorry.'));
    const result = await agent.generate({ messages: [{ role: 'user', content: 'x' }] });
    expect(result.text).toBe('Sorry.');
    const sent = JSON.stringify(fake.calls[1]!.messages.at(-1)!.content);
    expect(sent).toContain('database unavailable');
    expect(sent).toContain('"isError":true');
  });
});
