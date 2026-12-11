import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineAgentTool } from './tool';

describe('defineAgentTool', () => {
  const toolInput = z.object({
    skillId: z.string(),
    depth: z.number().optional(),
  });

  it('returns an AI SDK tool definition and an executor', () => {
    const tool = defineAgentTool({
      name: 'get_skill',
      description: 'Look up a skill.',
      input: toolInput,
      run: async (input) => ({ skillId: input.skillId }),
    });
    expect(tool.tool).toBeDefined();
    expect(typeof tool.run).toBe('function');
  });

  it('bad input returns an error result, never throws', async () => {
    const tool = defineAgentTool({
      name: 'get_skill',
      description: 'Look up a skill.',
      input: toolInput,
      run: async (input) => input,
    });
    const result = await tool.run({ not: 'a skill id' });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('invalid input');
    expect(result.content).toContain('skillId');
  });

  it('timeout returns an error result, never throws', async () => {
    const tool = defineAgentTool({
      name: 'slow_tool',
      description: 'A slow tool.',
      input: toolInput,
      timeoutMs: 50,
      run: async () => new Promise(() => {}), // never resolves
    });
    const result = await tool.run({ skillId: 'nlm.laws.second_law' });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('timed out');
  });

  it('emits the step label on start', async () => {
    const onStep = vi.fn();
    const tool = defineAgentTool({
      name: 'get_skill',
      description: 'Look up a skill.',
      step: 'looking up your weak skills',
      input: toolInput,
      run: async (input) => input.skillId,
    });
    const result = await tool.run({ skillId: 'nlm.laws.second_law' }, { onStep });
    expect(result.isError).toBe(false);
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(onStep).toHaveBeenCalledWith('looking up your weak skills');
  });

  it('returns the successful result stringified', async () => {
    const tool = defineAgentTool({
      name: 'get_skill',
      description: 'Look up a skill.',
      input: toolInput,
      run: async (input) => ({ skillId: input.skillId, found: true }),
    });
    const result = await tool.run({ skillId: 'nlm.laws.second_law' });
    expect(result.isError).toBe(false);
    expect(JSON.parse(result.content)).toEqual({ skillId: 'nlm.laws.second_law', found: true });
  });

  it('applies toModelOutput to the successful result', async () => {
    const tool = defineAgentTool({
      name: 'get_skill',
      description: 'Look up a skill.',
      input: toolInput,
      toModelOutput: (output) => ({ compact: (output as { skillId: string }).skillId }),
      run: async (input) => input,
    });
    const result = await tool.run({ skillId: 'nlm.laws.second_law' });
    expect(result.isError).toBe(false);
    expect(JSON.parse(result.content)).toEqual({ compact: 'nlm.laws.second_law' });
  });

});
