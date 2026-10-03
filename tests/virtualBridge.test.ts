/**
 * The in-browser virtual bridge: the bridge API with the fake modem behind
 * FAKE0 and the repository's sequences bundled in, as used on bolt.new.
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BridgeError, type StreamData, type StreamStatus } from '../src/bridge/bridgeTypes';
import { virtualBridge } from '../src/bridge/virtualBridge';
import { DEFAULT_PORT_SETTINGS } from '../src/types';
import { bytesToHex, bytesToText, hexToBytes, textToBytes } from '../src/utils/hex';

const SEQUENCES_DIR = join(__dirname, '..', 'sequences');
const FAKE = { ...DEFAULT_PORT_SETTINGS, path: 'FAKE0' };
const hexOf = (text: string) => bytesToHex(textToBytes(text));

interface Captured {
  opened: number;
  statuses: StreamStatus[];
  tx: StreamData[];
  rx: StreamData[];
  close: () => void;
}

function subscribe(): Captured {
  const captured = { opened: 0, statuses: [] as StreamStatus[], tx: [] as StreamData[], rx: [] as StreamData[] };
  const handle = virtualBridge.openStream({
    onOpen: () => captured.opened++,
    onStatus: s => captured.statuses.push(s),
    onTx: d => captured.tx.push(d),
    onRx: d => captured.rx.push(d),
  });
  return Object.assign(captured, { close: handle.close });
}

/** Everything the modem sent so far, as text. */
const received = (c: Captured) => c.rx.map(d => bytesToText(hexToBytes(d.hex))).join('');

describe('virtualBridge', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(async () => {
    await virtualBridge.closePort();
    vi.useRealTimers();
  });

  it('reports a running fake bridge with the single port FAKE0', async () => {
    expect(await virtualBridge.getStatus()).toMatchObject({ running: true, version: 'virtual', open: false, port: null, fake: true });
    expect(await virtualBridge.listPorts()).toEqual([{ path: 'FAKE0', friendlyName: 'atCOM fake modem', manufacturer: 'atCOM' }]);
  });

  it('sends the current status first on every stream, then the changes', async () => {
    const before = subscribe();
    await vi.advanceTimersByTimeAsync(0);
    expect(before.opened).toBe(1);
    expect(before.statuses).toEqual([{ state: 'idle', current: true }]);

    await virtualBridge.openPort(FAKE);
    const after = subscribe();
    await vi.advanceTimersByTimeAsync(0);
    expect(before.statuses[1]).toMatchObject({ state: 'open', port: 'FAKE0', settings: FAKE });
    expect(before.statuses[1]).not.toHaveProperty('current');
    expect(after.statuses).toEqual([expect.objectContaining({ state: 'open', port: 'FAKE0', current: true })]);
    expect(await virtualBridge.getStatus()).toMatchObject({ open: true, port: 'FAKE0', settings: FAKE, clients: 2 });
    before.close();
    after.close();
  });

  it('refuses any other port and rejects sends while closed', async () => {
    await expect(virtualBridge.openPort({ ...FAKE, path: 'COM7' })).rejects.toBeInstanceOf(BridgeError);
    await expect(virtualBridge.openPort({ ...FAKE, path: 'COM7' })).rejects.toThrow(/Cannot open COM7: .*only has FAKE0/);
    expect((await virtualBridge.getStatus()).open).toBe(false);
    await expect(virtualBridge.sendBytes('41540D')).rejects.toThrow('No port is open');
  });

  it('echoes and answers AT, reporting tx then rx on the stream', async () => {
    await virtualBridge.openPort(FAKE);
    const stream = subscribe();
    expect(await virtualBridge.sendBytes(hexOf('AT\r'), 'me')).toEqual({ ok: true, bytes: 3 });
    expect(stream.tx).toEqual([expect.objectContaining({ hex: '41540D', src: 'me' })]);
    expect(stream.rx).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(received(stream)).toBe('AT\r\r\nOK\r\n');
    // The echo, then the answer in two chunks.
    expect(stream.rx).toHaveLength(3);
    stream.close();
  });

  it('answers the scripted AT+CSIM APDUs and rejects bad hex', async () => {
    await virtualBridge.openPort(FAKE);
    const stream = subscribe();
    await virtualBridge.sendBytes(hexOf('ATE0\r'));
    await vi.advanceTimersByTimeAsync(200);
    expect(received(stream)).toBe('ATE0\r\r\nOK\r\n');
    stream.rx.length = 0;

    await virtualBridge.sendBytes(hexOf('AT+CSIM=10,"0070000001"\r'));
    await vi.advanceTimersByTimeAsync(200);
    expect(received(stream)).toBe('\r\n+CSIM: 6,"019000"\r\n\r\nOK\r\n');
    await expect(virtualBridge.sendBytes('41 5')).rejects.toThrow(/even number of hex digits/);
    stream.close();
  });

  it('sends URCs while open and stops them when the port closes', async () => {
    await virtualBridge.openPort(FAKE);
    const stream = subscribe();
    await vi.advanceTimersByTimeAsync(2100);
    expect(received(stream)).toBe('\r\n+CEREG: 1\r\n');

    expect(await virtualBridge.closePort()).toEqual({ ok: true, wasOpen: true });
    expect(stream.statuses[stream.statuses.length - 1]).toMatchObject({ state: 'closed', port: 'FAKE0' });
    await vi.advanceTimersByTimeAsync(60000);
    expect(received(stream)).toBe('\r\n+CEREG: 1\r\n');
    expect(await virtualBridge.closePort()).toEqual({ ok: true, wasOpen: false });
    stream.close();
  });

  it('keeps DTR / RTS in the port settings', async () => {
    await virtualBridge.openPort(FAKE);
    expect(await virtualBridge.setSignals({ dtr: false })).toEqual({ ok: true });
    expect((await virtualBridge.getStatus()).settings).toMatchObject({ dtr: false, rts: true });
    await virtualBridge.closePort();
    await expect(virtualBridge.setSignals({ rts: false })).rejects.toThrow('No port is open');
  });

  it('serves the repository sequences bundled at build time', async () => {
    const onDisk = readdirSync(SEQUENCES_DIR).filter(f => f.endsWith('.ini')).sort();
    const list = await virtualBridge.listSequences();
    expect(list.map(s => s.name)).toEqual(onDisk);
    expect(onDisk).toContain('SGP32_Local_Polling.ini');

    const content = await virtualBridge.getSequence('SGP32_Local_Polling.ini');
    expect(content).toBe(readFileSync(join(SEQUENCES_DIR, 'SGP32_Local_Polling.ini'), 'utf8'));
    expect(list.find(s => s.name === 'SGP32_Local_Polling.ini')).toEqual({
      name: 'SGP32_Local_Polling.ini',
      size: Buffer.byteLength(content),
      mtime: '',
    });
    await expect(virtualBridge.getSequence('nope.ini')).rejects.toThrow('Sequence not found: nope.ini');
  });

  it('stops calling a closed stream', async () => {
    const stream = subscribe();
    stream.close();
    await virtualBridge.openPort(FAKE);
    await vi.advanceTimersByTimeAsync(0);
    expect(stream.opened).toBe(0);
    expect(stream.statuses).toEqual([]);
  });
});
