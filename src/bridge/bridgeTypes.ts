/**
 * The bridge API as the app sees it, and the payloads of its event stream.
 * Two implementations share it: httpBridge (the local Node bridge, which
 * owns the real serial ports) and virtualBridge (the fake modem inside the
 * page, for bolt.new / StackBlitz / static hosting).
 */
import type { PortSettings, SerialPortInfo } from '../types';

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
  /** ISO date of the file, or '' when unknown (bundled sequences). */
  mtime: string;
}

/** Payload of the `status` event. */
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

export interface StreamHandle {
  close: () => void;
  /** Id of the last event processed, for a manual reconnection ('' if none). */
  lastEventId: () => string;
}

export class BridgeError extends Error {}

/** What the app needs from a bridge, whichever implements it. */
export interface BridgeApi {
  getStatus(): Promise<BridgeStatus>;
  listPorts(): Promise<SerialPortInfo[]>;
  openPort(settings: PortSettings): Promise<{ ok: true }>;
  closePort(): Promise<{ ok: true; wasOpen: boolean }>;
  sendBytes(hex: string, src?: string): Promise<{ ok: true; bytes: number }>;
  setSignals(signals: { dtr?: boolean; rts?: boolean }): Promise<{ ok: true }>;
  listSequences(): Promise<SequenceFileInfo[]>;
  getSequence(name: string): Promise<string>;
  /**
   * Subscribes to the event stream. `since` is the id of the last event
   * already processed, so a reconnection only replays what was missed.
   */
  openStream(handlers: StreamHandlers, since?: string): StreamHandle;
}
