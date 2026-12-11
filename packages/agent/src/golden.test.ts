import { describe, expect, it } from 'vitest';
import { goldenFixtureSchema, gradeTranscript, statedNumbers, type Transcript } from './golden';

const fixture = goldenFixtureSchema.parse({
  id: 'first-breach',
  title: 'What breaks first after the pause',
  turns: [{ user: 'What breaks first?' }],
  expect: { toolsUsed: ['get_risk_overview'], mentions: ['PU-216', 'Rahul Industries', '26 Mar 12:00', 'short 6'] },
});

const transcript = (reply: string, output = '{"firstBreach":{"orderId":"PU-216","short":6,"value":1200}}'): Transcript => ({
  fixtureId: 'first-breach',
  turns: [{ user: 'What breaks first?', reply, toolCalls: [{ name: 'get_risk_overview', input: {}, output, isError: false }], cards: [] }],
});

describe('gradeTranscript', () => {
  it('passes a reply with the facts, numbers from tools and no forbidden phrases', () => {
    const results = gradeTranscript(fixture, transcript('PU-216 for Rahul Industries breaks first: due 26 Mar, 12:00, short 6 units (₹1,200 at risk).'));
    expect(results.filter(r => !r.ok)).toEqual([]);
  });

  it('fails invented numbers, missing facts, raw JSON and claims of sending', () => {
    const results = gradeTranscript(fixture, transcript('I have sent the message. Short 9 units, ₹999. {"a": 1}'));
    const failed = results.filter(r => !r.ok).map(r => r.check);
    expect(failed).toEqual(expect.arrayContaining([
      'mentions "PU-216"',
      'every ₹ amount and unit count comes from a tool result',
      'no raw JSON in the reply',
      'never says "i have sent"',
    ]));
  });

  it('extracts rupee amounts and unit counts', () => {
    expect(statedNumbers('Costs ₹1,200 and ₹ 60; moves 12 units and 1 unit.')).toEqual(['1200', '60', '12', '1']);
  });
});
