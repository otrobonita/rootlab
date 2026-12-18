/**
 * Cuts a file from somewhere else into the JSON values it holds (RG-002). Most are JSON Lines, one request on each line, and are
 * read as such. A file can also be one value laid out over many lines, or several of them, and start with a byte order mark.
 * Only the mark and the first line are needed to tell which it is.
 */

import { LineReader } from './line-reader.ts';

const LF = 0x0a;
const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const OPEN = new Set([0x7b, 0x5b]);
const CLOSE = new Set([0x7d, 0x5d]);

interface Reader {
  push(bytes: Uint8Array): void;
  end(): void;
}

/** Values that do not keep to lines: a value ends where its first bracket closes. Brackets in a text do not count. */
class ValueReader implements Reader {
  private held: Uint8Array[] = [];
  private depth = 0;
  private inText = false;
  private escaped = false;
  private count = 0;
  private readonly decoder = new TextDecoder('utf-8', { fatal: true });
  private readonly onValue: (text: string, no: number) => void;
  private readonly refuse: (why: string) => Error;

  constructor(onValue: (text: string, no: number) => void, refuse: (why: string) => Error) {
    this.onValue = onValue;
    this.refuse = refuse;
  }

  push(bytes: Uint8Array): void {
    let from = 0;
    for (let at = 0; at < bytes.length; at++) {
      const byte = bytes[at]!;
      if (this.escaped) this.escaped = false;
      else if (this.inText) {
        if (byte === BACKSLASH) this.escaped = true;
        else if (byte === QUOTE) this.inText = false;
      } else if (byte === QUOTE) this.inText = true;
      else if (OPEN.has(byte)) this.depth += 1;
      else if (CLOSE.has(byte) && --this.depth === 0) {
        this.held.push(bytes.subarray(from, at + 1));
        from = at + 1;
        this.emit();
      }
    }
    if (from < bytes.length) this.held.push(bytes.subarray(from));
  }

  /** What is left is space, or a value that was cut off. */
  end(): void {
    if (this.held.length > 0) this.emit();
  }

  private emit(): void {
    let text = '';
    try {
      for (const [at, part] of this.held.entries()) text += this.decoder.decode(part, { stream: at < this.held.length - 1 });
    } catch {
      throw this.refuse('is not valid UTF-8');
    }
    this.held = [];
    if (text.trim() !== '') this.onValue(text, ++this.count);
  }
}

export class JsonReader implements Reader {
  /** The bytes from before the first line ended. */
  private start: Uint8Array[] = [];
  private reader: Reader | null = null;
  private readonly onValue: (text: string, no: number) => void;
  private readonly refuse: (why: string) => Error;

  constructor(onValue: (text: string, no: number) => void, refuse: (why: string) => Error) {
    this.onValue = onValue;
    this.refuse = refuse;
  }

  push(bytes: Uint8Array): void {
    if (this.reader) {
      this.reader.push(bytes);
      return;
    }
    this.start.push(bytes);
    if (bytes.includes(LF)) this.choose();
  }

  end(): void {
    if (!this.reader) this.choose();
    this.reader!.end();
  }

  private choose(): void {
    const all = new Uint8Array(this.start.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of this.start) {
      all.set(part, at);
      at += part.length;
    }
    this.start = [];
    const from = all[0] === 0xef && all[1] === 0xbb && all[2] === 0xbf ? 3 : 0;
    const end = all.indexOf(LF, from);
    // a file without a line end is one value, or several side by side
    const Kind = end >= 0 && isJson(new TextDecoder().decode(all.subarray(from, end))) ? LineReader : ValueReader;
    this.reader = new Kind(this.onValue, this.refuse);
    this.reader.push(all.subarray(from));
  }
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}
