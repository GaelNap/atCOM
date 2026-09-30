/**
 * AtSession: the AT protocol engine of atCOM, and the only place its rules
 * live. It writes commands through a Transport, assembles and classifies
 * what the modem answers, keeps the terminal log and the list of command
 * exchanges, and resolves each sendCommand() promise when the command's
 * final result code arrives (or its timeout elapses). One command is pending
 * at a time; further calls wait their turn, so the manual input and the
 * sequence runner can share the port safely.
 */
import type { AtExchange, ExchangeStatus, LineEnding, LogEntry, LogKind } from '../types';
import { LineAssembler, type AssembledLine } from './lineAssembler';
import { classifyLine, parseFinalResult } from './responseParser';
import { decodeCsimCommand, decodeCsimResponse, isCsimCommand } from './csim';
import { bytesToHex, bytesToText, hexToBytes, spacedHex, textToBytes } from '../utils/hex';
import { formatTimestamp } from '../utils/time';

/** Byte pipe to the modem (the bridge today, Web Serial some day). */
export interface Transport {
  send(bytes: Uint8Array): Promise<void>;
  /** Subscribes to bytes read from the port; returns the unsubscribe function. */
  onRx(cb: (bytes: Uint8Array, t: number) => void): () => void;
  /**
   * Subscribes to writes this session did not make itself (another browser
   * tab, or the bridge's backlog replayed after a reload).
   */
  onExternalTx?(cb: (bytes: Uint8Array, t: number) => void): () => void;
}

export interface SendOptions {
  /** Append the line ending (CR by default) after the command. Default true. */
  appendCr?: boolean;
  /** The command is hex bytes ("41 54 0D") written raw. Default false. */
  hex?: boolean;
  /** Time to wait for a final result code. Default 10 000 ms. */
  timeoutMs?: number;
  /**
   * Cancels this command alone: dropped if still queued, aborted if pending.
   * Its reason (a string) is shown in the log. Other callers' commands in
   * the queue are not affected.
   */
  signal?: AbortSignal;
}

export interface SessionOptions {
  lineEnding?: LineEnding;
  /** Silence after which an unterminated line is shown. Default 300 ms. */
  flushMs?: number;
  now?: () => number;
  maxEntries?: number;
}

export interface SessionSnapshot {
  entries: LogEntry[];
  exchanges: AtExchange[];
  /** True while a command waits for its final result code. */
  busy: boolean;
}

interface Pending {
  exchangeId: number;
  /** Text the modem echoes back (the command without its line ending). */
  echoText: string;
  echoSeen: boolean;
  resolve?: (exchange: AtExchange) => void;
  timer: ReturnType<typeof setTimeout> | null;
  timeoutMs: number;
}

export const DEFAULT_TIMEOUT_MS = 10000;
const LINE_ENDINGS: Record<LineEnding, number[]> = { cr: [0x0d], crlf: [0x0d, 0x0a], lf: [0x0a] };

/** The reason an AbortSignal was aborted with, for the log. */
function signalReason(signal: AbortSignal | undefined): string {
  return typeof signal?.reason === 'string' ? signal.reason : 'Aborted';
}

export class AtSession {
  lineEnding: LineEnding;
  private entries: LogEntry[] = [];
  private exchanges: AtExchange[] = [];
  private pending: Pending | null = null;
  private queueTail: Promise<unknown> = Promise.resolve();
  private generation = 0;
  private abortReason = 'Aborted';
  private nextEntryId = 0;
  private nextExchangeId = 0;
  private listeners = new Set<() => void>();
  private snapshot: SessionSnapshot | null = null;
  private readonly assembler: LineAssembler;
  private readonly unsubscribe: Array<() => void> = [];
  private readonly now: () => number;
  private readonly maxEntries: number;

  constructor(private readonly transport: Transport, options: SessionOptions = {}) {
    this.lineEnding = options.lineEnding ?? 'cr';
    this.now = options.now ?? Date.now;
    this.maxEntries = options.maxEntries ?? 20000;
    this.assembler = new LineAssembler(line => this.handleLine(line), { flushMs: options.flushMs });
    this.unsubscribe.push(transport.onRx((bytes, t) => this.assembler.push(bytes, t)));
    if (transport.onExternalTx) {
      this.unsubscribe.push(transport.onExternalTx((bytes, t) => this.handleExternalTx(bytes, t)));
    }
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * Sends one command and resolves with its exchange once the final result
   * code arrived, the timeout elapsed or the session was aborted. Rejects
   * only when the command itself is invalid (bad hex).
   */
  sendCommand(text: string, options: SendOptions = {}): Promise<AtExchange> {
    const generation = this.generation;
    const run = this.queueTail.then(() => {
      if (generation !== this.generation) return this.skipped(text, options, this.abortReason);
      if (options.signal?.aborted) return this.skipped(text, options, signalReason(options.signal));
      return this.execute(text, options);
    });
    this.queueTail = run.catch(() => undefined);
    return run;
  }

  /**
   * Aborts the pending command and drops every queued one, whoever sent it
   * (port close). To cancel only one caller's commands, use SendOptions.signal.
   */
  abort(reason = 'Aborted'): void {
    this.generation++;
    this.abortReason = reason;
    if (this.pending) this.abortPending(this.pending, reason);
  }

  /** Called when the port closed: shows what was still buffered, then aborts. */
  portClosed(reason = 'Port closed'): void {
    this.assembler.flush();
    this.abort(reason);
  }

  /** Adds an atCOM message (INFO line) to the log. */
  info(text: string, t = this.now()): void {
    this.log('INFO', text, t);
  }

  /** Clears the log and the exchange list (the pending command keeps waiting). */
  clear(): void {
    const pendingId = this.pending?.exchangeId;
    this.entries = [];
    this.exchanges = this.exchanges.filter(ex => ex.id === pendingId);
    this.changed();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Current state; the same object is returned until something changes. */
  getSnapshot(): SessionSnapshot {
    if (!this.snapshot) {
      this.snapshot = { entries: this.entries.slice(), exchanges: this.exchanges.slice(), busy: this.pending !== null };
    }
    return this.snapshot;
  }

  dispose(): void {
    this.abort('Session closed');
    this.assembler.reset();
    for (const off of this.unsubscribe) off();
    this.listeners.clear();
  }

  // -------------------------------------------------------------------------
  // Sending
  // -------------------------------------------------------------------------

  private abortPending(pending: Pending, reason: string) {
    const exchange = this.findExchange(pending.exchangeId);
    this.finish(pending, 'aborted', reason, this.now());
    this.log('INFO', `${reason} — no final result code for ${exchange?.command ?? 'the pending command'}`, this.now());
  }

  private execute(text: string, options: SendOptions): Promise<AtExchange> {
    const hex = options.hex ?? false;
    const appendCr = options.appendCr ?? true;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    const body = hex ? hexToBytes(text) : textToBytes(text);
    const ending = appendCr ? LINE_ENDINGS[this.lineEnding] : [];
    const bytes = new Uint8Array(body.length + ending.length);
    bytes.set(body);
    bytes.set(ending, body.length);

    // A command another client started stops being tracked once ours goes out.
    if (this.pending && !this.pending.resolve) this.finish(this.pending, 'aborted', 'Superseded', this.now());

    const t = this.now();
    const command = hex ? spacedHex(text) : text;
    const exchange = this.addExchange(command, hex, t);
    this.log('TX', command, t, bytesToHex(bytes), { exchangeId: exchange.id });

    const echoText = bytesToText(body).replace(/[\r\n]+$/, '');
    const { signal } = options;
    return new Promise<AtExchange>(resolve => {
      const onAbort = () => {
        if (this.pending === pending) this.abortPending(pending, signalReason(signal));
      };
      const pending = this.startPending(exchange.id, echoText, timeoutMs, done => {
        signal?.removeEventListener('abort', onAbort);
        resolve(done);
      });
      signal?.addEventListener('abort', onAbort, { once: true });
      this.transport.send(bytes).catch((err: unknown) => {
        if (this.pending !== pending) return;
        const message = err instanceof Error ? err.message : String(err);
        this.log('ERR', `Send failed — ${message}`, this.now(), '', { exchangeId: exchange.id });
        this.finish(pending, 'error', `Send failed — ${message}`, this.now());
      });
    });
  }

  /** Resolution of a command dropped from the queue: logged, never sent. */
  private async skipped(text: string, options: SendOptions, reason: string): Promise<AtExchange> {
    const t = this.now();
    this.log('INFO', `Not sent — ${options.hex ? spacedHex(text) : text} (${reason})`, t);
    return {
      id: -1,
      command: text,
      hex: options.hex ?? false,
      sentAt: t,
      sentTime: formatTimestamp(t),
      lines: [],
      final: `Not sent — ${reason}`,
      status: 'aborted',
      finishedAt: t,
    };
  }

  private startPending(
    exchangeId: number,
    echoText: string,
    timeoutMs: number,
    resolve?: (exchange: AtExchange) => void
  ): Pending {
    const pending: Pending = { exchangeId, echoText, echoSeen: false, resolve, timer: null, timeoutMs };
    pending.timer = setTimeout(() => {
      if (this.pending !== pending) return;
      const seconds = (timeoutMs / 1000).toFixed(1);
      this.log('ERR', `Timeout — no final result code after ${seconds} s`, this.now(), '', { exchangeId });
      this.finish(pending, 'timeout', `Timeout after ${seconds} s`, this.now());
    }, timeoutMs);
    this.pending = pending;
    this.changed();
    return pending;
  }

  private finish(pending: Pending, status: ExchangeStatus, final: string, t: number) {
    if (pending.timer !== null) clearTimeout(pending.timer);
    if (this.pending === pending) this.pending = null;
    const updated = this.updateExchange(pending.exchangeId, ex => {
      const done: AtExchange = { ...ex, status, final, finishedAt: t };
      if (ex.csim) done.csim = { ...ex.csim, response: decodeCsimResponse(ex.lines) };
      return done;
    });
    this.changed();
    pending.resolve?.(updated ?? this.lostExchange(pending.exchangeId, status, final, t));
  }

  // -------------------------------------------------------------------------
  // Receiving
  // -------------------------------------------------------------------------

  private handleLine(line: AssembledLine) {
    const pending = this.pending;
    const kind = classifyLine(line.text, pending ? { text: pending.echoText, echoSeen: pending.echoSeen } : null);

    if (kind === 'urc' || !pending) {
      this.log('URC', line.text, line.t, line.hex);
      return;
    }

    const exchangeId = pending.exchangeId;
    if (kind === 'echo') {
      pending.echoSeen = true;
      this.updateExchange(exchangeId, ex => ({ ...ex, echo: line.text }));
      this.log('RX', line.text, line.t, line.hex, { exchangeId, echo: true });
      return;
    }

    if (kind === 'final') {
      const result = parseFinalResult(line.text)!;
      this.log(result.status === 'ok' ? 'OK' : 'ERR', line.text.trim(), line.t, line.hex, { exchangeId });
      this.finish(pending, result.status, result.code, line.t);
      return;
    }

    this.updateExchange(exchangeId, ex => ({ ...ex, lines: [...ex.lines, line.text] }));
    this.log('RX', line.text, line.t, line.hex, { exchangeId });
  }

  /**
   * A write made by someone else: tracked like our own command (without a
   * promise) so its answer is classified correctly, e.g. when the bridge
   * replays its backlog after a page reload.
   */
  private handleExternalTx(bytes: Uint8Array, t: number) {
    const raw = bytesToText(bytes);
    const text = raw.replace(/[\r\n]+$/, '');
    const printable = /^[\x20-\x7e]*$/.test(text);
    const command = printable ? text : spacedHex(bytesToHex(bytes));

    if (this.pending) {
      // While our own command is pending, or when the write continues the
      // pending one (no line ending, e.g. an SMS body ending in Ctrl+Z),
      // only show it. A new line from another client supersedes an earlier
      // foreign command that never got its final result code.
      const continuation = !/[\r\n]$/.test(raw) || raw.endsWith('\x1a');
      if (this.pending.resolve || continuation) {
        this.log('TX', command, t, bytesToHex(bytes));
        return;
      }
      this.finish(this.pending, 'aborted', 'Superseded', t);
    }
    const exchange = this.addExchange(command, !printable, t, true);
    this.log('TX', command, t, bytesToHex(bytes), { exchangeId: exchange.id });
    if (text.trim()) this.startPending(exchange.id, text, DEFAULT_TIMEOUT_MS);
  }

  // -------------------------------------------------------------------------
  // Log and exchange bookkeeping
  // -------------------------------------------------------------------------

  private addExchange(command: string, hex: boolean, t: number, external = false): AtExchange {
    const exchange: AtExchange = {
      id: this.nextExchangeId++,
      command,
      hex,
      sentAt: t,
      sentTime: formatTimestamp(t),
      lines: [],
      final: '',
      status: 'pending',
      ...(external ? { external: true } : {}),
    };
    if (!hex && isCsimCommand(command)) {
      const decoded = decodeCsimCommand(command);
      if (decoded) exchange.csim = { command: decoded, response: null };
    }
    this.exchanges.push(exchange);
    if (this.exchanges.length > this.maxEntries) this.exchanges.splice(0, this.exchanges.length - this.maxEntries);
    this.changed();
    return exchange;
  }

  /** Stand-in for an exchange trimmed from the list while it was pending. */
  private lostExchange(id: number, status: ExchangeStatus, final: string, t: number): AtExchange {
    return { id, command: '', hex: false, sentAt: t, sentTime: formatTimestamp(t), lines: [], final, status, finishedAt: t };
  }

  private findExchange(id: number): AtExchange | undefined {
    for (let i = this.exchanges.length - 1; i >= 0; i--) {
      if (this.exchanges[i].id === id) return this.exchanges[i];
    }
    return undefined;
  }

  private updateExchange(id: number, update: (ex: AtExchange) => AtExchange): AtExchange | undefined {
    for (let i = this.exchanges.length - 1; i >= 0; i--) {
      if (this.exchanges[i].id === id) {
        this.exchanges[i] = update(this.exchanges[i]);
        this.changed();
        return this.exchanges[i];
      }
    }
    return undefined;
  }

  private log(
    kind: LogKind,
    text: string,
    t: number,
    hex = '',
    extra: { exchangeId?: number; echo?: boolean } = {}
  ) {
    this.entries.push({ id: this.nextEntryId++, kind, t, time: formatTimestamp(t), text, hex, ...extra });
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, Math.ceil(this.maxEntries / 10));
    }
    this.changed();
  }

  private changed() {
    this.snapshot = null;
    for (const listener of this.listeners) listener();
  }
}
