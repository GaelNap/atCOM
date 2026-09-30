/**
 * The bridge as a black box: starts local-bridge/atcom-bridge.mjs --fake on a
 * spare port and checks its HTTP API, its SSE stream and the fake modem, so
 * the Node side is covered by `npm test` without a browser.
 */
import { spawn, type ChildProcess } from 'child_process';
import { createServer } from 'net';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
let bridge: ChildProcess;
let base = '';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitUp(url: string) {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('bridge did not start');
}

const post = (path: string, body: unknown) =>
  fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const toHex = (text: string) => Buffer.from(text, 'latin1').toString('hex');

interface SseEvent {
  event: string;
  id: string;
  data: Record<string, unknown>;
}

/** Reads the SSE stream until `until` returns true (or times out). */
async function readStream(path: string, until: (events: SseEvent[]) => boolean, timeoutMs = 5000): Promise<SseEvent[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const events: SseEvent[] = [];
  try {
    const res = await fetch(`${base}${path}`, { signal: controller.signal });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep;
      while ((sep = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const fields = Object.fromEntries(
          block
            .split('\n')
            .filter(l => /^(event|data|id): /.test(l))
            .map(l => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)])
        );
        if (fields.event) events.push({ event: fields.event, id: fields.id ?? '', data: JSON.parse(fields.data) });
      }
      if (until(events)) break;
    }
  } catch (err) {
    if (!(err instanceof Error && err.name === 'AbortError')) throw err;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
  return events;
}

const rxText = (events: SseEvent[]) =>
  events
    .filter(e => e.event === 'rx')
    .map(e => Buffer.from(String(e.data.hex), 'hex').toString('latin1'))
    .join('');

beforeAll(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  bridge = spawn(process.execPath, ['local-bridge/atcom-bridge.mjs', '--fake', '--sequences', './sequences'], {
    cwd: ROOT,
    env: { ...process.env, ATCOM_BRIDGE_PORT: String(port) },
    stdio: 'ignore',
  });
  await waitUp(`${base}/status`);
});

afterAll(() => {
  bridge?.kill();
});

describe('atcom-bridge --fake', () => {
  it('reports its status and lists the fake port', async () => {
    const status = await (await fetch(`${base}/status`)).json();
    expect(status).toMatchObject({ running: true, open: false, fake: true });
    const ports = await (await fetch(`${base}/ports`)).json();
    expect(ports).toContainEqual(expect.objectContaining({ path: 'FAKE0', friendlyName: 'atCOM fake modem' }));
  });

  it('serves the sequences folder and refuses path tricks', async () => {
    const list = (await (await fetch(`${base}/sequences`)).json()) as { name: string }[];
    expect(list.map(s => s.name)).toContain('SGP32_Local_Polling.ini');
    const text = await (await fetch(`${base}/sequences/SGP32_Local_Polling.ini`)).text();
    expect(text).toContain('CMD=AT+CSIM=10,"0070000001"');
    expect((await fetch(`${base}/sequences/..%2Fpackage.json`)).status).toBe(400);
    expect((await fetch(`${base}/sequences/nope.ini`)).status).toBe(404);
  });

  it('survives request targets that are not valid URLs', async () => {
    const { request } = await import('http');
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: Number(new URL(base).port), path: '//', method: 'GET' }, res => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', reject);
      req.end();
    });
    expect(status).toBe(400);
    expect((await fetch(`${base}/status`)).ok).toBe(true);
  });

  it('rejects sends while closed and bad requests', async () => {
    const res = await post('/send', { hex: '4154' });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/No port is open/);
    expect((await post('/open', { path: 'FAKE0', parity: 'weird' })).status).toBe(400);
  });

  it('opens FAKE0, streams tx/rx with echo and answers AT+CSIM', async () => {
    expect((await post('/open', { path: 'FAKE0', baudRate: 115200 })).status).toBe(200);
    const streamed = readStream('/stream', ev => /\+CSIM: 6,"019000"[\s\S]*OK\r\n/.test(rxText(ev)));
    await new Promise(r => setTimeout(r, 100));
    expect(await (await post('/send', { hex: toHex('AT+CSIM=10,"0070000001"\r'), src: 'test' })).json()).toEqual({ ok: true, bytes: 24 });
    const events = await streamed;

    expect(events[0]).toMatchObject({ event: 'status', data: { state: 'open', port: 'FAKE0', current: true } });
    const tx = events.find(e => e.event === 'tx')!;
    expect(tx.data).toMatchObject({ src: 'test' });
    expect(tx.id).toMatch(/^[a-z0-9]+-\d+$/);
    expect(rxText(events)).toBe('AT+CSIM=10,"0070000001"\r\r\n+CSIM: 6,"019000"\r\n\r\nOK\r\n');
  });

  it('replays only the events after Last-Event-ID / since', async () => {
    const all = await readStream('/stream', ev => ev.filter(e => e.event === 'rx').length >= 2, 1500);
    const lastId = all.filter(e => e.id).at(-1)!.id;
    const seq = (id: string) => Number(id.split('-')[1]);
    const replay = await readStream(`/stream?since=${lastId}`, () => false, 400);
    // Nothing already seen comes again (a live URC may still arrive).
    expect(replay.filter(e => e.id && seq(e.id) <= seq(lastId))).toEqual([]);
    const fromOtherBoot = await readStream('/stream?since=zzz-999999', ev => ev.some(e => e.event === 'tx'), 1500);
    expect(fromOtherBoot.some(e => e.event === 'tx')).toBe(true);
  });

  it('answers the scripted commands and closes', async () => {
    const streamed = readStream('/stream', ev => /\+CME ERROR: 3\r\n/.test(rxText(ev)) && /ERROR\r\n[\s\S]*ERROR/.test(rxText(ev)));
    await new Promise(r => setTimeout(r, 100));
    for (const cmd of ['AT+CSQ', 'AT+CSIM=12,"0070000001"', 'AT+CSIM=2,"00"', 'AT+QRST=1', 'AT+FAIL']) {
      await post('/send', { hex: toHex(`${cmd}\r`) });
      await new Promise(r => setTimeout(r, 150));
    }
    const text = rxText(await streamed);
    expect(text).toContain('+CSQ: 20,99');
    expect(text).toContain('+CME ERROR: 50');
    // A short APDU whose length is right gets 6D00, not a CME error (PLAN §9).
    expect(text).toContain('AT+CSIM=2,"00"\r\r\n+CSIM: 4,"6D00"\r\n\r\nOK\r\n');
    expect(text).toContain('\r\nERROR\r\n');
    expect(text).toContain('+CME ERROR: 3');
    expect(await (await post('/close', {})).json()).toEqual({ ok: true, wasOpen: true });
    expect((await (await fetch(`${base}/status`)).json()).open).toBe(false);
  });
});
