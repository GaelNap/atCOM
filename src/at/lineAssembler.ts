/**
 * Turns the raw chunks read from the serial port into lines. The modem's
 * answers arrive split at arbitrary points, so bytes are accumulated until a
 * line terminator (CR, LF or CRLF); an unterminated tail is flushed after a
 * short silence so prompts such as "> " still show up.
 */
import { bytesToHex, bytesToText } from '../utils/hex';

export interface AssembledLine {
  /** Line text without terminators (latin1). */
  text: string;
  /**
   * Raw bytes of the line as hex, including the empty lines that preceded it
   * and its own terminator: "\r\nOK\r\n" gives 0D0A4F4B0D0A.
   */
  hex: string;
  /** Epoch ms of the chunk that completed the line. */
  t: number;
}

export interface LineAssemblerOptions {
  /** Silence after which an unterminated tail is emitted as a line. */
  flushMs?: number;
}

const CR = 0x0d;
const LF = 0x0a;

export class LineAssembler {
  private text: number[] = [];
  private raw: number[] = [];
  private lastT = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly flushMs: number;

  constructor(
    private readonly onLine: (line: AssembledLine) => void,
    options: LineAssemblerOptions = {}
  ) {
    this.flushMs = options.flushMs ?? 300;
  }

  push(bytes: Uint8Array | number[], t: number): void {
    this.cancelFlush();
    this.lastT = t;
    const data = Array.from(bytes);
    for (let i = 0; i < data.length; i++) {
      const b = data[i];
      this.raw.push(b);
      if (b !== CR && b !== LF) {
        this.text.push(b);
        continue;
      }
      // Keep a CRLF pair together when both bytes are in this chunk.
      if (b === CR && data[i + 1] === LF) {
        this.raw.push(LF);
        i++;
      }
      if (this.text.length > 0) this.emit(t);
      // Empty lines are not logged; their bytes stay in `raw` and are shown
      // in front of the next line in the HEX view.
    }
    if (this.raw.length > 0) this.scheduleFlush();
  }

  /** Emits the pending tail now (used when the port closes). */
  flush(): void {
    this.cancelFlush();
    if (this.text.length > 0) this.emit(this.lastT);
    this.raw = [];
  }

  /** Drops everything pending without emitting it. */
  reset(): void {
    this.cancelFlush();
    this.text = [];
    this.raw = [];
  }

  private emit(t: number) {
    const line: AssembledLine = { text: bytesToText(this.text), hex: bytesToHex(this.raw), t };
    this.text = [];
    this.raw = [];
    this.onLine(line);
  }

  private scheduleFlush() {
    if (this.text.length === 0) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.text.length > 0) this.emit(this.lastT);
    }, this.flushMs);
  }

  private cancelFlush() {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
