/**
 * Plain functions over the atCOM bridge's HTTP API and SSE stream
 * (local-bridge/atcom-bridge.mjs). No React here, so the calls can be reused
 * by any front-end layer and the error messages stay in one place.
 */
import type { PortSettings, SerialPortInfo } from '../types';

export const BRIDGE_URL: string =
  (import.meta.env.VITE_ATCOM_BRIDGE_URL as string | undefined) ?? 'http://127.0.0.1:8733';

export const BRIDGE_UNREACHABLE_MESSAGE =
  `Cannot reach the atCOM bridge at ${BRIDGE_URL}. Start it on this machine with: ` +
  'node local-bridge/atcom-bridge.mjs (see local-bridge/README.md).';

export interface BridgeStatus {
  running: boolean;
  version: string;
  open: boolean;
  port: string | null;
  settings: PortSettings | null;
  clients: number;
  fake: boolean;
}

export interface SequenceFileInfo {
  name: string;
  size: number;
  mtime: string;
}

/** Payload of the SSE `status` event. */
export interface StreamStatus {
  state: 'idle' | 'open' | 'closed' | 'error';
  port?: string;
  settings?: PortSettings;
  message?: string;
  /** Epoch ms of the change. */
  t?: number;
  /** True for the snapshot sent first on every (re)connection. */
  current?: boolean;
}

export interface StreamData {
  t: number;
  hex: string;
  /** Client id of the sender, on `tx` events. */
  src?: string;
}

export interface StreamSignals {
  cts: boolean;
  dsr: boolean;
  dcd: boolean;
}

export interface StreamHandlers {
  onOpen?: () => void;
  onError?: () => void;
  onStatus?: (status: StreamStatus) => void;
  onTx?: (data: StreamData) => void;
  onRx?: (data: StreamData) => void;
  onSignals?: (signals: StreamSignals) => void;
}

export class BridgeError extends Error {}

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

export const getStatus = () => request<BridgeStatus>('/status');
export const listPorts = () => request<SerialPortInfo[]>('/ports');
export const openPort = (settings: PortSettings) => post<{ ok: true }>('/open', settings);
export const closePort = () => post<{ ok: true; wasOpen: boolean }>('/close', {});
export const sendBytes = (hex: string, src?: string) => post<{ ok: true; bytes: number }>('/send', { hex, src });
export const setSignals = (signals: { dtr?: boolean; rts?: boolean }) => post<{ ok: true }>('/signals', signals);
export const listSequences = () => request<SequenceFileInfo[]>('/sequences');
export const getSequence = (name: string) => request<string>(`/sequences/${encodeURIComponent(name)}`);

/**
 * Subscribes to the bridge's event stream. `since` is the id of the last
 * event already processed, so a reconnection only replays what was missed.
 * Returns the function that closes the stream.
 */
export function openStream(handlers: StreamHandlers, since?: string): { close: () => void; lastEventId: () => string } {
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
