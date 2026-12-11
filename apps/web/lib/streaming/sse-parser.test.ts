import { describe, expect, it } from 'vitest';
import { SseParser } from './sse-parser';

describe('SseParser', () => {
  it('parses complete events and ignores comments', () => {
    const p = new SseParser();
    const events = p.push(': connected\n\nevent: text.delta\ndata: {"text":"Hi"}\n\n: ping\n\n');
    expect(events).toEqual([{ event: 'text.delta', data: '{"text":"Hi"}' }]);
  });

  it('keeps an event split across chunks until it is complete', () => {
    const p = new SseParser();
    expect(p.push('event: step\nda')).toEqual([]);
    expect(p.push('ta: {"label":"reading')).toEqual([]);
    expect(p.push(' your attempts"}\n')).toEqual([]);
    expect(p.push('\n')).toEqual([{ event: 'step', data: '{"label":"reading your attempts"}' }]);
  });

  it('handles CRLF line endings, including a CR at a chunk boundary', () => {
    const p = new SseParser();
    expect(p.push('event: message.end\r')).toEqual([]);
    expect(p.push('\ndata: {}\r\n\r\n')).toEqual([{ event: 'message.end', data: '{}' }]);
  });

  it('joins multi-line data and defaults the event name', () => {
    const p = new SseParser();
    expect(p.push('data: a\ndata: b\n\n')).toEqual([{ event: 'message', data: 'a\nb' }]);
  });

  it('flushes a trailing event on end', () => {
    const p = new SseParser();
    p.push('event: error\ndata: {"message":"x"}');
    expect(p.end()).toEqual([{ event: 'error', data: '{"message":"x"}' }]);
  });
});
