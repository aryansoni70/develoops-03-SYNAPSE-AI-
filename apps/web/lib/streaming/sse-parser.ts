/** One server-sent event as it arrives on the wire. */
export interface RawSseEvent {
  event: string;
  data: string;
  id?: string;
}

/**
 * Incremental parser for `text/event-stream` (WHATWG spec subset: event, data, id; comments ignored).
 * Feed it decoded chunks in any size; it yields complete events and keeps partial lines buffered,
 * so an event split across network chunks is never lost or parsed twice.
 */
export class SseParser {
  private buffer = '';
  private event = '';
  private data: string[] = [];
  private id: string | undefined;

  push(chunk: string): RawSseEvent[] {
    this.buffer += chunk;
    const out: RawSseEvent[] = [];
    let newline: number;
    while ((newline = this.nextLineBreak()) !== -1) {
      let line = this.buffer.slice(0, newline);
      // Treat \r\n as one break.
      const skip = this.buffer[newline] === '\r' && this.buffer[newline + 1] === '\n' ? 2 : 1;
      this.buffer = this.buffer.slice(newline + skip);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      const dispatched = this.processLine(line);
      if (dispatched) out.push(dispatched);
    }
    return out;
  }

  /** Flush a final event the server ended without a trailing blank line. */
  end(): RawSseEvent[] {
    const out = this.buffer.length > 0 ? this.push('\n') : [];
    const last = this.dispatch();
    return last ? [...out, last] : out;
  }

  private nextLineBreak(): number {
    const n = this.buffer.indexOf('\n');
    const r = this.buffer.indexOf('\r');
    if (r === -1) return n;
    if (n === -1) return r === this.buffer.length - 1 ? -1 : r; // a lone trailing \r may be half of \r\n
    return Math.min(n, r);
  }

  private processLine(line: string): RawSseEvent | null {
    if (line === '') return this.dispatch();
    if (line.startsWith(':')) return null;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') this.event = value;
    else if (field === 'data') this.data.push(value);
    else if (field === 'id') this.id = value;
    return null;
  }

  private dispatch(): RawSseEvent | null {
    if (this.data.length === 0) {
      this.event = '';
      return null;
    }
    const ev: RawSseEvent = { event: this.event || 'message', data: this.data.join('\n'), ...(this.id ? { id: this.id } : {}) };
    this.event = '';
    this.data = [];
    return ev;
  }
}
