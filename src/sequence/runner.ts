/**
 * Sequence runner: drives an AT session through a loaded sequence — the
 * "run the whole list with one button" of QCOM. Every enabled command is
 * sent, its final result code awaited, then the row's delay (or the default
 * one) waited before the next; the list is repeated Run Times times. Pure
 * async logic with a progress callback, so it is tested without a browser.
 *
 *   idle ─start─▶ running ─(all runs done)─▶ done
 *                   ├─(stop)─▶ stopping ─(pending command ends)─▶ stopped
 *                   ├─(error/timeout && stopOnError)─▶ failed
 *                   └─(port closed)─▶ failed
 *
 * Stop cancels only the runner's own commands (through an AbortSignal), so a
 * command the user typed meanwhile still goes out.
 */
import type { SendOptions } from '../at/session';
import type { AtExchange, RowStatus, RunProgress, Sequence, SequenceRow } from '../types';

/** What the runner needs from AtSession. */
export interface RunnerSession {
  sendCommand(text: string, options: SendOptions): Promise<AtExchange>;
}

export interface RunHandle {
  /** Resolves with the final progress (done, stopped or failed). */
  done: Promise<RunProgress>;
  /** Requests a stop: the delay is interrupted and the pending command aborted. */
  stop: () => void;
  /** Ends the run as failed at the current command (the port closed). */
  abort: (reason?: string) => void;
}

export interface RunOptions {
  now?: () => number;
}

/** Enabled rows with something to send, in file order. */
export function runnableRows(sequence: Sequence): SequenceRow[] {
  return sequence.rows.filter(r => r.enabled && r.command.trim() !== '');
}

/** Short answer shown in the row: the last response line, or the final code. */
export function responseSnippet(exchange: AtExchange): string {
  const last = [...exchange.lines].reverse().find(l => l.trim() !== '');
  return last?.trim() || exchange.final;
}

export function startRun(
  sequence: Sequence,
  session: RunnerSession,
  onProgress: (progress: RunProgress) => void,
  options: RunOptions = {}
): RunHandle {
  const now = options.now ?? Date.now;
  const rows = runnableRows(sequence);
  const runTimes = Math.max(1, sequence.runTimes);

  let stopRequested = false;
  let failRequested = false;
  let wake: (() => void) | null = null;
  const controller = new AbortController();

  const initialStatus = (): Record<number, RowStatus> =>
    Object.fromEntries(sequence.rows.map(r => [r.id, rows.includes(r) ? 'idle' : 'skip'])) as Record<number, RowStatus>;

  let progress: RunProgress = {
    state: 'running',
    run: 1,
    runTimes,
    index: 0,
    total: rows.length,
    currentRowId: null,
    currentCommand: '',
    okCount: 0,
    errorCount: 0,
    timeoutCount: 0,
    rowStatus: initialStatus(),
    rowResponse: {},
    startedAt: now(),
  };

  const publish = (patch: Partial<RunProgress>) => {
    progress = { ...progress, ...patch };
    onProgress(progress);
  };

  const setRow = (id: number, status: RowStatus, response?: string) => {
    publish({
      rowStatus: { ...progress.rowStatus, [id]: status },
      ...(response !== undefined ? { rowResponse: { ...progress.rowResponse, [id]: response } } : {}),
    });
  };

  /** Waits, unless a stop request cuts the delay short. */
  const delay = (ms: number) =>
    new Promise<void>(resolve => {
      if (ms <= 0 || stopRequested) return resolve();
      const timer = setTimeout(() => {
        wake = null;
        resolve();
      }, ms);
      wake = () => {
        clearTimeout(timer);
        wake = null;
        resolve();
      };
    });

  const finish = (state: RunProgress['state'], patch: Partial<RunProgress> = {}): RunProgress => {
    publish({ state, finishedAt: now(), currentRowId: null, currentCommand: '', ...patch });
    return progress;
  };

  const run = async (): Promise<RunProgress> => {
    onProgress(progress);
    for (let r = 1; r <= runTimes; r++) {
      if (r > 1) publish({ run: r, index: 0, rowStatus: initialStatus() });

      for (let i = 0; i < rows.length; i++) {
        if (failRequested) return finish('failed', { failedAt: i + 1 });
        if (stopRequested) return finish('stopped');
        const row = rows[i];
        publish({ index: i + 1, currentRowId: row.id, currentCommand: row.command });
        setRow(row.id, 'sent');

        let exchange: AtExchange;
        try {
          exchange = await session.sendCommand(row.command, {
            appendCr: row.enter,
            hex: row.hex,
            timeoutMs: row.timeoutMs ?? sequence.defaultTimeoutMs,
            signal: controller.signal,
          });
        } catch (err) {
          // Invalid command (bad hex): counts as an error, nothing was sent.
          const message = err instanceof Error ? err.message : String(err);
          exchange = { id: -1, command: row.command, hex: row.hex, sentAt: now(), sentTime: '', lines: [], final: message, status: 'error' };
        }

        if (exchange.status === 'aborted') {
          setRow(row.id, 'idle', 'Aborted');
          return finish(stopRequested && !failRequested ? 'stopped' : 'failed', stopRequested && !failRequested ? {} : { failedAt: i + 1 });
        }

        let status: RowStatus = exchange.status === 'ok' ? 'ok' : exchange.status === 'timeout' ? 'timeout' : 'error';
        let snippet = responseSnippet(exchange);
        if (status === 'ok' && row.expect) {
          const matched = matchesExpect(row.expect, exchange.lines);
          if (matched !== true) {
            status = 'error';
            snippet = matched === false ? `Expect /${row.expect}/ not matched — ${snippet}` : matched;
          }
        }

        setRow(row.id, status, snippet);
        publish({
          okCount: progress.okCount + (status === 'ok' ? 1 : 0),
          errorCount: progress.errorCount + (status === 'error' ? 1 : 0),
          timeoutCount: progress.timeoutCount + (status === 'timeout' ? 1 : 0),
        });

        if (status !== 'ok' && sequence.stopOnError) return finish('failed', { failedAt: i + 1 });

        const isLast = r === runTimes && i === rows.length - 1;
        if (!isLast) await delay(row.delayMs ?? sequence.defaultDelayMs);
        // The port closed during the delay: the run fails at the command that was next.
        if (failRequested && !isLast) return finish('failed', { failedAt: i + 2 > rows.length ? 1 : i + 2 });
      }
    }
    return finish(failRequested ? 'failed' : stopRequested ? 'stopped' : 'done');
  };

  const done = run();

  return {
    done,
    stop: () => {
      if (stopRequested || progress.state !== 'running') return;
      stopRequested = true;
      publish({ state: 'stopping' });
      wake?.();
      controller.abort('Sequence stopped');
    },
    abort: (reason = 'Port closed') => {
      if (failRequested || (progress.state !== 'running' && progress.state !== 'stopping')) return;
      failRequested = true;
      stopRequested = true;
      wake?.();
      controller.abort(reason);
    },
  };
}

/** True / false for a valid Expect regex, or an error message when it is invalid. */
function matchesExpect(expect: string, lines: string[]): boolean | string {
  try {
    return new RegExp(expect).test(lines.join('\n'));
  } catch {
    return `Invalid Expect regex: ${expect}`;
  }
}
