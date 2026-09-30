/** The sequence runner against a scripted session: order, delays, stop, stopOnError, run times, Expect. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startRun, type RunnerSession } from '../src/sequence/runner';
import type { SendOptions } from '../src/at/session';
import type { AtExchange, ExchangeStatus, RunProgress, Sequence, SequenceRow } from '../src/types';

interface Call {
  text: string;
  options: SendOptions;
  at: number;
}

/** Answers each command after `latency` ms, with a scripted status and response. */
class FakeSession implements RunnerSession {
  calls: Call[] = [];
  aborted = 0;
  signalAborts = 0;
  latency = 10;
  script: (text: string) => { status: ExchangeStatus; lines?: string[]; final?: string } | 'hang' = () => ({
    status: 'ok',
    final: 'OK',
  });
  private pending: ((ex: AtExchange) => void) | null = null;
  private current: AtExchange | null = null;

  sendCommand(text: string, options: SendOptions): Promise<AtExchange> {
    this.calls.push({ text, options, at: Date.now() });
    const answer = this.script(text);
    const base: AtExchange = { id: this.calls.length, command: text, hex: !!options.hex, sentAt: Date.now(), sentTime: '', lines: [], final: '', status: 'pending' };
    return new Promise(resolve => {
      this.pending = resolve;
      this.current = base;
      // Like AtSession: the caller's signal aborts its pending command.
      options.signal?.addEventListener('abort', () => {
        if (this.pending !== resolve) return;
        this.signalAborts++;
        this.pending = null;
        resolve({ ...base, status: 'aborted', final: String(options.signal!.reason) });
      });
      if (answer === 'hang') return;
      setTimeout(() => {
        if (this.pending !== resolve) return;
        this.pending = null;
        resolve({ ...base, status: answer.status, lines: answer.lines ?? [], final: answer.final ?? (answer.status === 'ok' ? 'OK' : 'ERROR') });
      }, this.latency);
    });
  }

  abort(): void {
    this.aborted++;
    const resolve = this.pending;
    this.pending = null;
    if (resolve && this.current) resolve({ ...this.current, status: 'aborted', final: 'Aborted' });
  }
}

let nextId = 0;
function row(command: string, patch: Partial<SequenceRow> = {}): SequenceRow {
  const id = nextId++;
  return { id, section: id + 1, enabled: true, command, delayMs: null, hex: false, enter: true, timeoutMs: null, name: '', expect: '', ...patch };
}

function sequence(rows: SequenceRow[], patch: Partial<Sequence> = {}): Sequence {
  return { fileName: 't.ini', runTimes: 1, defaultDelayMs: 100, defaultTimeoutMs: 10000, stopOnError: false, rows, ...patch };
}

describe('startRun', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    nextId = 0;
  });
  afterEach(() => vi.useRealTimers());

  it('sends the enabled commands in order, waiting each row delay, and skips disabled rows', async () => {
    const session = new FakeSession();
    const seq = sequence([
      row('AT', { delayMs: 500 }),
      row('AT+CSQ', { enabled: false }),
      row('AT+CPIN?', { enter: false, timeoutMs: 3000 }),
      row('41540D', { hex: true }),
    ]);
    const updates: RunProgress[] = [];
    const run = startRun(seq, session, p => updates.push(p));
    await vi.runAllTimersAsync();
    const final = await run.done;

    expect(session.calls.map(c => c.text)).toEqual(['AT', 'AT+CPIN?', '41540D']);
    // latency 10 + row delay 500, then latency 10 + default delay 100
    expect(session.calls.map(c => c.at)).toEqual([0, 510, 620]);
    expect(session.calls[1].options).toMatchObject({ appendCr: false, hex: false, timeoutMs: 3000 });
    expect(session.calls[2].options).toMatchObject({ appendCr: true, hex: true, timeoutMs: 10000 });
    expect(session.calls[0].options.signal).toBeInstanceOf(AbortSignal);
    expect(final.state).toBe('done');
    expect(final.finishedAt).toBe(630); // no delay after the last command
    expect(final).toMatchObject({ okCount: 3, errorCount: 0, timeoutCount: 0, total: 3, index: 3 });
    expect(final.rowStatus).toEqual({ 0: 'ok', 1: 'skip', 2: 'ok', 3: 'ok' });
    expect(updates.some(u => u.rowStatus[0] === 'sent' && u.currentRowId === 0)).toBe(true);
  });

  it('reports errors and timeouts per row and keeps going without stopOnError', async () => {
    const session = new FakeSession();
    session.script = text =>
      text === 'AT+QRST=1'
        ? { status: 'error', final: 'ERROR' }
        : text === 'AT+SLOW'
          ? { status: 'timeout', final: 'Timeout after 10.0 s' }
          : { status: 'ok', lines: ['+CSIM: 6,"019000"'] };
    const run = startRun(sequence([row('AT+QRST=1'), row('AT+SLOW'), row('AT+CSIM=10,"0070000001"')]), session, () => undefined);
    await vi.runAllTimersAsync();
    const final = await run.done;
    expect(final.state).toBe('done');
    expect(final.rowStatus).toEqual({ 0: 'error', 1: 'timeout', 2: 'ok' });
    expect(final.rowResponse).toEqual({ 0: 'ERROR', 1: 'Timeout after 10.0 s', 2: '+CSIM: 6,"019000"' });
    expect(final).toMatchObject({ okCount: 1, errorCount: 1, timeoutCount: 1 });
  });

  it('fails at the first error with stopOnError', async () => {
    const session = new FakeSession();
    session.script = text => (text === 'AT+FAIL' ? { status: 'error', final: '+CME ERROR: 3' } : { status: 'ok' });
    const run = startRun(sequence([row('AT'), row('AT+FAIL'), row('AT')], { stopOnError: true }), session, () => undefined);
    await vi.runAllTimersAsync();
    const final = await run.done;
    expect(final.state).toBe('failed');
    expect(final.failedAt).toBe(2);
    expect(session.calls).toHaveLength(2);
    expect(final.rowStatus[2]).toBe('idle');
  });

  it('stops during a delay without sending the next command', async () => {
    const session = new FakeSession();
    const run = startRun(sequence([row('AT', { delayMs: 5000 }), row('AT+CSQ')]), session, () => undefined);
    await vi.advanceTimersByTimeAsync(1000);
    expect(session.calls).toHaveLength(1);
    run.stop();
    const final = await run.done;
    expect(final.state).toBe('stopped');
    expect(session.calls).toHaveLength(1);
    expect(final.rowStatus).toEqual({ 0: 'ok', 1: 'idle' });
    expect(final.finishedAt).toBe(1000);
  });

  it('stops while a command is pending by aborting it', async () => {
    const session = new FakeSession();
    session.script = () => 'hang';
    const updates: RunProgress[] = [];
    const run = startRun(sequence([row('AT+SLOW'), row('AT')]), session, p => updates.push(p));
    await vi.advanceTimersByTimeAsync(100);
    run.stop();
    expect(updates.at(-1)!.state === 'stopping' || updates.at(-1)!.state === 'stopped').toBe(true);
    expect(updates.some(u => u.state === 'stopping')).toBe(true);
    const final = await run.done;
    // Only the runner's own command is cancelled, through its signal.
    expect(session.signalAborts).toBe(1);
    expect(session.aborted).toBe(0);
    expect(session.calls[0].options.signal!.reason).toBe('Sequence stopped');
    expect(final.state).toBe('stopped');
    expect(final.rowResponse[0]).toBe('Aborted');
    expect(session.calls).toHaveLength(1);
  });

  it('fails the run when the port closes during a delay, without sending more', async () => {
    const session = new FakeSession();
    const run = startRun(sequence([row('AT', { delayMs: 5000 }), row('AT+CSQ'), row('AT')], { runTimes: 3 }), session, () => undefined);
    await vi.advanceTimersByTimeAsync(1000);
    run.abort('Port closed');
    const final = await run.done;
    expect(final).toMatchObject({ state: 'failed', failedAt: 2, okCount: 1, errorCount: 0 });
    expect(session.calls).toHaveLength(1);
  });

  it('fails the run when the port closes while a command is pending', async () => {
    const session = new FakeSession();
    session.script = () => 'hang';
    const run = startRun(sequence([row('AT+SLOW'), row('AT')]), session, () => undefined);
    await vi.advanceTimersByTimeAsync(100);
    run.abort('Port closed');
    const final = await run.done;
    expect(final).toMatchObject({ state: 'failed', failedAt: 1 });
    expect(session.calls[0].options.signal!.reason).toBe('Port closed');
    expect(session.calls).toHaveLength(1);
  });

  it('repeats the list Run Times times', async () => {
    const session = new FakeSession();
    const runs: number[] = [];
    const run = startRun(sequence([row('AT'), row('AT+CSQ')], { runTimes: 2 }), session, p => runs.push(p.run));
    await vi.runAllTimersAsync();
    const final = await run.done;
    expect(session.calls.map(c => c.text)).toEqual(['AT', 'AT+CSQ', 'AT', 'AT+CSQ']);
    expect(final).toMatchObject({ state: 'done', run: 2, runTimes: 2, okCount: 4 });
    expect(new Set(runs)).toEqual(new Set([1, 2]));
    // 3 delays of 100 ms between 4 commands of 10 ms
    expect(final.finishedAt).toBe(340);
  });

  it('fails a row whose response does not match Expect', async () => {
    const session = new FakeSession();
    session.script = () => ({ status: 'ok', lines: ['+CSQ: 99,99'] });
    const run = startRun(
      sequence([row('AT+CSQ', { expect: '^\\+CSQ: [0-3]\\d,' }), row('AT+CSQ', { expect: '\\+CSQ: 99' }), row('AT', { expect: '(' })]),
      session,
      () => undefined
    );
    await vi.runAllTimersAsync();
    const final = await run.done;
    expect(final.rowStatus).toEqual({ 0: 'error', 1: 'ok', 2: 'error' });
    expect(final.rowResponse[0]).toBe('Expect /^\\+CSQ: [0-3]\\d,/ not matched — +CSQ: 99,99');
    expect(final.rowResponse[2]).toBe('Invalid Expect regex: (');
    expect(final.errorCount).toBe(2);
  });

  it('marks the run failed when the command is aborted by something else (port closed)', async () => {
    const session = new FakeSession();
    session.script = () => 'hang';
    const run = startRun(sequence([row('AT'), row('AT')]), session, () => undefined);
    await vi.advanceTimersByTimeAsync(50);
    session.abort();
    const final = await run.done;
    expect(final).toMatchObject({ state: 'failed', failedAt: 1 });
  });
});
