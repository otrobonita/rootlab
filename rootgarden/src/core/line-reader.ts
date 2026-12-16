/**
 * Cuts bytes that come in pieces into lines of text (RG-004). JSON Lines is read one line at a time, so the whole file is
 * never one string. A line feed is never a part of another UTF-8 character, so the bytes are cut first and decoded after.
 */

const LF = 0x0a;

export class LineReader {
  private readonly onLine: (text: string, lineNo: number) => void;
  private readonly refuse: (why: string) => Error;
  private readonly decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  /** The start of a line whose end has not come yet, in the pieces it came in. */
  private held: Uint8Array[] = [];
  private lineNo = 0;

  /** `refuse` makes the error of bytes that are not UTF-8 text without a byte order mark. */
  constructor(onLine: (text: string, lineNo: number) => void, refuse: (why: string) => Error) {
    this.onLine = onLine;
    this.refuse = refuse;
  }

  /** Takes the next bytes and hands over every line they end. The bytes must not change afterwards. */
  push(bytes: Uint8Array): void {
    let from = 0;
    for (let at = bytes.indexOf(LF); at >= 0; at = bytes.indexOf(LF, from)) {
      this.emit(bytes.subarray(from, at));
      from = at + 1;
    }
    if (from < bytes.length) this.held.push(bytes.subarray(from));
  }

  /** The last line, when the file does not end with a line feed. */
  end(): void {
    if (this.held.length > 0) this.emit(new Uint8Array(0));
  }

  private emit(tail: Uint8Array): void {
    this.lineNo += 1;
    let line = tail;
    if (this.held.length > 0) {
      line = new Uint8Array(this.held.reduce((sum, part) => sum + part.length, tail.length));
      let at = 0;
      for (const part of [...this.held, tail]) {
        line.set(part, at);
        at += part.length;
      }
      this.held = [];
    }
    if (this.lineNo === 1 && line[0] === 0xef && line[1] === 0xbb && line[2] === 0xbf) {
      throw this.refuse('starts with a UTF-8 byte order mark');
    }
    let text: string;
    try {
      text = this.decoder.decode(line);
    } catch {
      throw this.refuse('is not valid UTF-8');
    }
    if (text.trim() !== '') this.onLine(text, this.lineNo);
  }
}
