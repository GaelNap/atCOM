/**
 * Transport stand-in for the session and runner tests: records every write
 * and lets a test (or a scripted modem) inject the bytes the modem answers.
 */
import type { Transport } from '../../src/at/session';
import { bytesToText, textToBytes } from '../../src/utils/hex';

export class ScriptedTransport implements Transport {
  writes: string[] = [];
  private rx = new Set<(bytes: Uint8Array, t: number) => void>();
  private ext = new Set<(bytes: Uint8Array, t: number) => void>();
  /** Called after each write; return the modem's answer chunks (or nothing). */
  respond?: (written: string) => string[] | void;
  failNextSend?: Error;

  async send(bytes: Uint8Array): Promise<void> {
    if (this.failNextSend) {
      const err = this.failNextSend;
      this.failNextSend = undefined;
      throw err;
    }
    const text = bytesToText(bytes);
    this.writes.push(text);
    const chunks = this.respond?.(text);
    if (chunks) queueMicrotask(() => chunks.forEach(c => this.receive(c)));
  }

  onRx(cb: (bytes: Uint8Array, t: number) => void) {
    this.rx.add(cb);
    return () => this.rx.delete(cb);
  }

  onExternalTx(cb: (bytes: Uint8Array, t: number) => void) {
    this.ext.add(cb);
    return () => this.ext.delete(cb);
  }

  receive(text: string, t = Date.now()) {
    for (const cb of this.rx) cb(textToBytes(text), t);
  }

  externalTx(text: string, t = Date.now()) {
    for (const cb of this.ext) cb(textToBytes(text), t);
  }
}
