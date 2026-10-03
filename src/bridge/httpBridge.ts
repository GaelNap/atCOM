/**
 * The bridge API over HTTP and Server-Sent Events, against the local Node
 * bridge (local-bridge/atcom-bridge.mjs) that owns the machine's serial
 * ports. No React here, so the calls can be reused by any front-end layer
 * and the error messages stay in one place.
 */
import type { PortSettings, SerialPortInfo } from '../types';
import {
  BridgeError,
  type BridgeApi,
  type BridgeStatus,
  type SequenceFileInfo,
  type StreamData,
  type StreamHandle,
  type StreamHandlers,
  type StreamSignals,
  type StreamStatus,
} from './bridgeTypes';

const configuredUrl = import.meta.env.VITE_ATCOM_BRIDGE_URL as string | undefined;

export const BRIDGE_URL: string = configuredUrl && configuredUrl !== 'virtual' ? configuredUrl : 'http://127.0.0.1:8733';

export const BRIDGE_UNREACHABLE_MESSAGE =
  `Cannot reach the atCOM bridge at ${BRIDGE_URL}. Start it on this machine with: ` +
  'node local-bridge/atcom-bridge.mjs (see local-bridge/README.md).';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BRIDGE_URL}${path}`, init);
  } catch {
    throw new BridgeError(BRIDGE_UNREACHABLE_MESSAGE);
  }
  const type = response.headers.get('Content-Type') ?? '';
  const body: unknown = type.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body ? String((body as { error: unknown }).error) : `HTTP ${response.status}`;
    throw new BridgeError(message);
  }
  return body as T;
}

function post<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const getStatus = () => request<BridgeStatus>('/status');
const listPorts = () => request<SerialPortInfo[]>('/ports');
const openPort = (settings: PortSettings) => post<{ ok: true }>('/open', settings);
const closePort = () => post<{ ok: true; wasOpen: boolean }>('/close', {});
const sendBytes = (hex: string, src?: string) => post<{ ok: true; bytes: number }>('/send', { hex, src });
const setSignals = (signals: { dtr?: boolean; rts?: boolean }) => post<{ ok: true }>('/signals', signals);
const listSequences = () => request<SequenceFileInfo[]>('/sequences');
const getSequence = (name: string) => request<string>(`/sequences/${encodeURIComponent(name)}`);

function openStream(handlers: StreamHandlers, since?: string): StreamHandle {
  const url = `${BRIDGE_URL}/stream${since ? `?since=${encodeURIComponent(since)}` : ''}`;
  const es = new EventSource(url);
  let lastId = since ?? '';

  const on = <T>(event: string, handler: ((data: T) => void) | undefined) => {
    es.addEventListener(event, e => {
      const message = e as MessageEvent<string>;
      // The bridge replays only what follows Last-Event-ID, so nothing is
      // dropped here; the id is kept for a manual reconnection. (Events
      // without an id of their own report the previous one.)
      if (message.lastEventId && isNewer(message.lastEventId, lastId)) lastId = message.lastEventId;
      handler?.(JSON.parse(message.data) as T);
    });
  };

  es.onopen = () => handlers.onOpen?.();
  es.onerror = () => handlers.onError?.();
  on<StreamStatus>('status', handlers.onStatus);
  on<StreamData>('tx', handlers.onTx);
  on<StreamData>('rx', handlers.onRx);
  on<StreamSignals>('signals', handlers.onSignals);

  return { close: () => es.close(), lastEventId: () => lastId };
}

/** Event ids are "<boot>-<n>": newer when from another boot or with a higher n. */
function isNewer(id: string, last: string): boolean {
  if (!last) return true;
  const [boot, n] = id.split('-');
  const [lastBoot, lastN] = last.split('-');
  return boot !== lastBoot || Number(n) > Number(lastN);
}

export const httpBridge: BridgeApi = {
  getStatus,
  listPorts,
  openPort,
  closePort,
  sendBytes,
  setSignals,
  listSequences,
  getSequence,
  openStream,
};
