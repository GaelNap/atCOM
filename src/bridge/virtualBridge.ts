/**
 * The virtual bridge: the bridge API implemented inside the page. The fake
 * modem of local-bridge/fake-modem.mjs sits behind the single port FAKE0 and
 * the sequences of sequences/ are bundled at build time, so atCOM runs with
 * nothing installed or started — on bolt.new, StackBlitz or any static host.
 * It is a way to see and try the app, not to reach a modem: a browser cannot
 * open COM ports, which is what the local bridge is for.
 */
import { FAKE_PATH, FAKE_PORT_INFO, FakeModem } from '../../local-bridge/fake-modem.mjs';
import type { PortSettings, SerialPortInfo } from '../types';
import { bytesToHex, hexToBytes } from '../utils/hex';
import {
  BridgeError,
  type BridgeApi,
  type BridgeStatus,
  type SequenceFileInfo,
  type StreamHandle,
  type StreamHandlers,
  type StreamStatus,
} from './bridgeTypes';

export const VIRTUAL_BRIDGE_VERSION = 'virtual';

/** sequences/*.ini by file name, as the local bridge would serve them. */
const SEQUENCES: ReadonlyMap<string, string> = new Map(
  Object.entries(import.meta.glob<string>('../../sequences/*.ini', { query: '?raw', import: 'default', eager: true }))
    .map(([path, content]): [string, string] => [path.slice(path.lastIndexOf('/') + 1), content])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
);

interface OpenPort {
  settings: PortSettings;
  modem: FakeModem;
  openedAt: number;
}

let current: OpenPort | null = null;
const streams = new Set<StreamHandlers>();

function emit(fn: (handlers: StreamHandlers) => void) {
  for (const handlers of streams) fn(handlers);
}

function currentStatus(): StreamStatus {
  return current
    ? { state: 'open', port: current.settings.path, settings: current.settings, t: current.openedAt }
    : { state: 'idle' };
}

function requireOpen(): OpenPort {
  if (!current) throw new BridgeError('No port is open');
  return current;
}

function closeCurrent(): boolean {
  const port = current;
  if (!port) return false;
  current = null;
  port.modem.close();
  emit(s => s.onStatus?.({ state: 'closed', port: port.settings.path, t: Date.now() }));
  return true;
}

export const virtualBridge: BridgeApi = {
  async getStatus(): Promise<BridgeStatus> {
    return {
      running: true,
      version: VIRTUAL_BRIDGE_VERSION,
      open: current !== null,
      port: current?.settings.path ?? null,
      settings: current?.settings ?? null,
      clients: streams.size,
      fake: true,
    };
  },

  async listPorts(): Promise<SerialPortInfo[]> {
    return [{ ...FAKE_PORT_INFO }];
  },

  async openPort(settings) {
    if (settings.path !== FAKE_PATH) {
      throw new BridgeError(
        `Cannot open ${settings.path || 'this port'}: the in-browser bridge only has ${FAKE_PATH}. ` +
          'Start the local bridge on your machine to reach a real COM port.'
      );
    }
    closeCurrent();
    const port: OpenPort = {
      settings,
      openedAt: Date.now(),
      modem: new FakeModem(bytes => {
        if (current === port) emit(s => s.onRx?.({ t: Date.now(), hex: bytesToHex(bytes) }));
      }),
    };
    current = port;
    emit(s => s.onStatus?.(currentStatus()));
    return { ok: true };
  },

  async closePort() {
    return { ok: true, wasOpen: closeCurrent() };
  },

  async sendBytes(hex, src) {
    const clean = hex.replace(/\s+/g, '');
    if (!/^(?:[0-9A-Fa-f]{2})+$/.test(clean)) throw new BridgeError('Expected { hex } with an even number of hex digits');
    const port = requireOpen();
    const bytes = hexToBytes(clean);
    emit(s => s.onTx?.({ t: Date.now(), hex: clean.toUpperCase(), ...(src ? { src } : {}) }));
    port.modem.write(bytes);
    return { ok: true, bytes: bytes.length };
  },

  async setSignals(signals) {
    const port = requireOpen();
    const defined: Partial<Pick<PortSettings, 'dtr' | 'rts'>> = {};
    if (typeof signals.dtr === 'boolean') defined.dtr = signals.dtr;
    if (typeof signals.rts === 'boolean') defined.rts = signals.rts;
    port.settings = { ...port.settings, ...defined };
    return { ok: true };
  },

  async listSequences(): Promise<SequenceFileInfo[]> {
    // No file system here: the size is that of the bundled text, the date unknown.
    return [...SEQUENCES].map(([name, content]) => ({ name, size: new TextEncoder().encode(content).length, mtime: '' }));
  },

  async getSequence(name) {
    const content = SEQUENCES.get(name);
    if (content === undefined) throw new BridgeError(`Sequence not found: ${name}`);
    return content;
  },

  openStream(handlers): StreamHandle {
    streams.add(handlers);
    let active = true;
    // Asynchronous like a real connection, so the caller holds its handle first.
    queueMicrotask(() => {
      if (!active) return;
      handlers.onOpen?.();
      handlers.onStatus?.({ ...currentStatus(), current: true });
    });
    return {
      close: () => {
        active = false;
        streams.delete(handlers);
      },
      lastEventId: () => '',
    };
  },
};
