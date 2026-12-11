import { plannerPrompt } from './planner';
import { summaryPrompt } from './summary';

/** Versioned prompts; the version is stored on each agent run. */
export const PROMPTS = { planner: plannerPrompt, summary: summaryPrompt } as const;
export type PromptVersion = (typeof PROMPTS)[keyof typeof PROMPTS]['version'];
