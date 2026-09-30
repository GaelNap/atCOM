/** AtSession against a scripted transport: final codes, errors, timeouts, URCs, queueing. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AtSession } from '../src/at/session';
import { ScriptedTransport } from './helpers/scriptedTransport';

function setup() {
  const transport = new ScriptedTransport();
  const session = new AtSession(transport, { flushMs: 300 });
  const kinds = () => session.getSnapshot().entries.map(e => `${e.kind}${e.echo ? '(echo)' : ''} ${e.text}`);
  return { transport, session, kinds };
}

describe('AtSession', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('resolves on OK and logs TX, echo, response and final code', async () => {
    const { transport, session, kinds } = setup();
    transport.respond = w => (w === 'AT+CSQ\r' ? ['AT+CSQ\r', '\r\n+CSQ: 2', '0,99\r\n\r\nOK\r\n'] : undefined);
    const ex = await session.sendCommand('AT+CSQ');
    expect(transport.writes).toEqual(['AT+CSQ\r']);
    expect(ex.status).toBe('ok');
    expect(ex.final).toBe('OK');
    expect(ex.echo).toBe('AT+CSQ');
    expect(ex.lines).toEqual(['+CSQ: 20,99']);
    expect(kinds()).toEqual(['TX AT+CSQ', 'RX(echo) AT+CSQ', 'RX +CSQ: 20,99', 'OK OK']);
    const tx = session.getSnapshot().entries[0];
    expect(tx.hex).toBe('41542B4353510D');
  });

  it('resolves with an error on +CME ERROR', async () => {
    const { transport, session, kinds } = setup();
    transport.respond = () => ['AT+FAIL\r\r\n+CME ERROR: 3\r\n'];
    const ex = await session.sendCommand('AT+FAIL');
    expect(ex.status).toBe('error');
    expect(ex.final).toBe('+CME ERROR: 3');
    expect(kinds().at(-1)).toBe('ERR +CME ERROR: 3');
  });

  it('times out when no final result code arrives', async () => {
    const { transport, session, kinds } = setup();
    transport.respond = () => ['AT+SLOW\r'];
    const promise = session.sendCommand('AT+SLOW', { timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(999);
    expect(session.getSnapshot().busy).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    const ex = await promise;
    expect(ex.status).toBe('timeout');
    expect(kinds().at(-1)).toBe('ERR Timeout — no final result code after 1.0 s');
    // A late OK is then unsolicited.
    transport.receive('\r\nOK\r\n');
    expect(kinds().at(-1)).toBe('URC OK');
  });

  it('logs a URC arriving in the middle of a command without ending it', async () => {
    const { transport, session, kinds } = setup();
    transport.respond = () => ['AT+CSQ\r\r\n+CEREG: 1\r\n', '\r\n+CSQ: 20,99\r\n', '\r\nOK\r\n'];
    const ex = await session.sendCommand('AT+CSQ');
    expect(ex.lines).toEqual(['+CSQ: 20,99']);
    expect(kinds()).toContain('URC +CEREG: 1');
  });

  it('logs lines as URCs when nothing is pending', () => {
    const { transport, kinds } = setup();
    transport.receive('\r\nRING\r\n');
    expect(kinds()).toEqual(['URC RING']);
  });

  it('queues a second command until the first one finished', async () => {
    const { transport, session } = setup();
    let answer: (() => void) | null = null;
    transport.respond = w => {
      if (w === 'AT\r') answer = () => transport.receive('\r\nOK\r\n');
      if (w === 'AT+CPIN?\r') return ['\r\n+CPIN: READY\r\n\r\nOK\r\n'];
    };
    const first = session.sendCommand('AT');
    const second = session.sendCommand('AT+CPIN?');
    await vi.advanceTimersByTimeAsync(10);
    expect(transport.writes).toEqual(['AT\r']);
    answer!();
    expect((await first).status).toBe('ok');
    const ex2 = await second;
    expect(transport.writes).toEqual(['AT\r', 'AT+CPIN?\r']);
    expect(ex2.lines).toEqual(['+CPIN: READY']);
  });

  it('abort() ends the pending command and drops the queued ones', async () => {
    const { transport, session } = setup();
    const first = session.sendCommand('AT+SLOW');
    const second = session.sendCommand('AT');
    await vi.advanceTimersByTimeAsync(0);
    session.abort('Stopped');
    expect((await first).status).toBe('aborted');
    expect((await second).status).toBe('aborted');
    expect(transport.writes).toEqual(['AT+SLOW\r']);
    // The session stays usable afterwards.
    transport.respond = () => ['\r\nOK\r\n'];
    expect((await session.sendCommand('AT')).status).toBe('ok');
  });

  it('a signal cancels only its own command: a queued manual command still goes out', async () => {
    const { transport, session, kinds } = setup();
    transport.respond = w => (w === 'ATI\r' ? ['\r\nQuectel\r\n\r\nOK\r\n'] : undefined);
    const controller = new AbortController();
    const runnerRow = session.sendCommand('AT+CSIM=10,"0070000001"', { signal: controller.signal });
    const manual = session.sendCommand('ATI');
    const nextRow = session.sendCommand('AT+CSIM=10,"0070800100"', { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort('Sequence stopped');
    expect((await runnerRow).status).toBe('aborted');
    expect((await manual).status).toBe('ok');
    expect((await nextRow).status).toBe('aborted');
    expect(transport.writes).toEqual(['AT+CSIM=10,"0070000001"\r', 'ATI\r']);
    expect(kinds()).toContain('INFO Sequence stopped — no final result code for AT+CSIM=10,"0070000001"');
    expect(kinds()).toContain('INFO Not sent — AT+CSIM=10,"0070800100" (Sequence stopped)');
  });

  it('abort() logs every queued command it drops', async () => {
    const { transport, session, kinds } = setup();
    const first = session.sendCommand('AT+SLOW');
    const second = session.sendCommand('ATI');
    await vi.advanceTimersByTimeAsync(0);
    session.abort('Port COM7 closed');
    expect((await second).final).toBe('Not sent — Port COM7 closed');
    await first;
    expect(transport.writes).toEqual(['AT+SLOW\r']);
    expect(kinds()).toContain('INFO Not sent — ATI (Port COM7 closed)');
  });

  it('a new foreign command supersedes an unanswered foreign one', () => {
    const { transport, session, kinds } = setup();
    transport.externalTx('AT+CGMI\r');
    transport.externalTx('AT+CSQ\r');
    transport.receive('AT+CSQ\r\r\n+CSQ: 20,99\r\n\r\nOK\r\n');
    const [cgmi, csq] = session.getSnapshot().exchanges;
    expect(cgmi).toMatchObject({ command: 'AT+CGMI', status: 'aborted', final: 'Superseded', lines: [] });
    expect(csq).toMatchObject({ command: 'AT+CSQ', status: 'ok', lines: ['+CSQ: 20,99'] });
    expect(kinds()).not.toContain('URC +CSQ: 20,99');
  });

  it('a foreign write without line ending continues the pending foreign command', () => {
    const { transport, session } = setup();
    transport.externalTx('AT+CMGS="+33600000000"\r');
    transport.externalTx('hello\x1a');
    expect(session.getSnapshot().exchanges).toHaveLength(1);
    expect(session.getSnapshot().exchanges[0].status).toBe('pending');
  });

  it('sends HEX commands raw and honours appendCr and the line ending', async () => {
    const { transport, session } = setup();
    transport.respond = () => ['\r\nOK\r\n'];
    await session.sendCommand('41 54 0D', { hex: true, appendCr: false });
    await session.sendCommand('4154', { hex: true });
    session.lineEnding = 'crlf';
    await session.sendCommand('AT');
    await session.sendCommand('AT', { appendCr: false });
    expect(transport.writes).toEqual(['AT\r', 'AT\r', 'AT\r\n', 'AT']);
    await expect(session.sendCommand('4G', { hex: true })).rejects.toThrow(/hex/);
  });

  it('reports a failed write as an error', async () => {
    const { transport, session, kinds } = setup();
    transport.failNextSend = new Error('No port is open');
    const ex = await session.sendCommand('AT');
    expect(ex.status).toBe('error');
    expect(kinds().at(-1)).toBe('ERR Send failed — No port is open');
  });

  it('tracks writes made by another client so their answers are classified', () => {
    const { transport, session, kinds } = setup();
    transport.externalTx('AT+CSQ\r');
    transport.receive('AT+CSQ\r\r\n+CSQ: 20,99\r\n\r\nOK\r\n');
    const ex = session.getSnapshot().exchanges[0];
    expect(ex.external).toBe(true);
    expect(ex.status).toBe('ok');
    expect(kinds()).toEqual(['TX AT+CSQ', 'RX(echo) AT+CSQ', 'RX +CSQ: 20,99', 'OK OK']);
  });

  it('clear() empties the log but keeps a pending command resolvable', async () => {
    const { transport, session } = setup();
    const p = session.sendCommand('AT');
    await vi.advanceTimersByTimeAsync(0);
    session.clear();
    expect(session.getSnapshot().entries).toEqual([]);
    transport.receive('\r\nOK\r\n');
    expect((await p).status).toBe('ok');
  });
});
