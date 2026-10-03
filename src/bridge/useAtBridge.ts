/**
 * React hook tying the app to the local atCOM bridge: bridge reachability,
 * the port list, opening / closing the port, DTR / RTS, the sequences the
 * bridge serves, and the AtSession fed by the bridge's SSE stream. Mirrors
 * card-trace's useSimtraceLive (status union, refs, batched state updates).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AtSession, type SessionSnapshot, type Transport } from '../at/session';
import type { PortSettings, SerialPortInfo } from '../types';
import { bytesToHex, hexToBytes } from '../utils/hex';
import { formatSerialSettings } from '../utils/portFormat';
import {
  BRIDGE_MODE,
  BRIDGE_UNREACHABLE_MESSAGE,
  BRIDGE_URL,
  closePort,
  getStatus,
  listPorts,
  listSequences,
  openPort,
  openStream,
  sendBytes,
  setSignals as postSignals,
  type BridgeMode,
  type BridgeStatus,
  type SequenceFileInfo,
  type StreamStatus,
} from './bridgeClient';

export type BridgeState = 'connecting' | 'connected' | 'error';
export type PortState = 'closed' | 'opening' | 'open' | 'closing';

export interface PortStatus {
  state: PortState;
  path: string;
  settings: PortSettings | null;
  /** Last error about the port (open failed, unexpected close…). */
  error: string;
}

export interface AtBridge {
  bridgeUrl: string;
  /** 'local': the Node bridge over HTTP; 'virtual': the fake modem inside the page. */
  bridgeMode: BridgeMode;
  bridgeState: BridgeState;
  bridgeError: string;
  bridgeInfo: BridgeStatus | null;
  ports: SerialPortInfo[];
  portsLoading: boolean;
  portsError: string;
  refreshPorts: () => Promise<void>;
  sequences: SequenceFileInfo[];
  refreshSequences: () => Promise<void>;
  port: PortStatus;
  open: (settings: PortSettings) => Promise<void>;
  close: () => Promise<void>;
  setSignals: (signals: { dtr?: boolean; rts?: boolean }) => Promise<void>;
  session: AtSession;
  snapshot: SessionSnapshot;
  retry: () => void;
}

type Listener = (bytes: Uint8Array, t: number) => void;

/** Transport over the bridge; rx and foreign tx are pushed in by the stream. */
function createBridgeTransport(clientId: string) {
  const rx = new Set<Listener>();
  const externalTx = new Set<Listener>();
  const transport: Transport = {
    send: async bytes => {
      await sendBytes(bytesToHex(bytes), clientId);
    },
    onRx: cb => {
      rx.add(cb);
      return () => rx.delete(cb);
    },
    onExternalTx: cb => {
      externalTx.add(cb);
      return () => externalTx.delete(cb);
    },
  };
  return {
    transport,
    pushRx: (bytes: Uint8Array, t: number) => rx.forEach(cb => cb(bytes, t)),
    pushExternalTx: (bytes: Uint8Array, t: number) => externalTx.forEach(cb => cb(bytes, t)),
  };
}

const CLOSED: PortStatus = { state: 'closed', path: '', settings: null, error: '' };

export function useAtBridge(): AtBridge {
  const [clientId] = useState(() => Math.random().toString(36).slice(2, 10));
  const [link] = useState(() => createBridgeTransport(clientId));
  const [session] = useState(() => new AtSession(link.transport));
  const [snapshot, setSnapshot] = useState<SessionSnapshot>(() => session.getSnapshot());

  const [bridgeState, setBridgeState] = useState<BridgeState>('connecting');
  const [bridgeError, setBridgeError] = useState('');
  const [bridgeInfo, setBridgeInfo] = useState<BridgeStatus | null>(null);
  const [ports, setPorts] = useState<SerialPortInfo[]>([]);
  const [portsLoading, setPortsLoading] = useState(false);
  const [portsError, setPortsError] = useState('');
  const [sequences, setSequences] = useState<SequenceFileInfo[]>([]);
  const [port, setPortState] = useState<PortStatus>(CLOSED);

  const portRef = useRef<PortStatus>(CLOSED);
  const streamRef = useRef<ReturnType<typeof openStream> | null>(null);
  // A close seen only in a reconnection snapshot, reported unless the
  // replayed backlog reports it itself.
  const gapCloseRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setPort = useCallback((next: PortStatus | ((prev: PortStatus) => PortStatus)) => {
    const value = typeof next === 'function' ? next(portRef.current) : next;
    portRef.current = value;
    setPortState(value);
  }, []);

  const setBridge = useCallback((state: BridgeState, error = '') => {
    setBridgeState(state);
    setBridgeError(error);
  }, []);

  // Session changes are flushed to React in batches, so a burst of lines
  // (a replayed backlog, a long answer) renders once.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = session.subscribe(() => {
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        setSnapshot(session.getSnapshot());
      }, 50);
    });
    return () => {
      off();
      if (timer !== null) clearTimeout(timer);
    };
  }, [session]);

  const refreshPorts = useCallback(async () => {
    setPortsLoading(true);
    try {
      setPorts(await listPorts());
      setPortsError('');
    } catch (err) {
      setPortsError(err instanceof Error ? err.message : String(err));
    } finally {
      setPortsLoading(false);
    }
  }, []);

  const refreshSequences = useCallback(async () => {
    try {
      setSequences(await listSequences());
    } catch {
      setSequences([]);
    }
  }, []);

  const handleStatus = useCallback(
    (status: StreamStatus) => {
      const t = status.t ?? Date.now();
      const prev = portRef.current;

      if (status.state === 'open' && status.port) {
        setPort({ state: 'open', path: status.port, settings: status.settings ?? null, error: '' });
        if (!status.current) {
          const details = status.settings ? ` — ${formatSerialSettings(status.settings)}` : '';
          session.info(`Port ${status.port} opened${details}`, t);
        }
        return;
      }

      if (status.state === 'error') {
        setPort(p => ({ ...p, error: status.message ?? 'Port error' }));
        session.info(`Port error — ${status.message ?? 'unknown error'}`, t);
        return;
      }

      // 'closed' or 'idle'
      const wasOpen = prev.state === 'open' || prev.state === 'closing';
      setPort({ ...CLOSED, error: status.message ?? '' });
      if (status.current) {
        if (wasOpen) {
          session.portClosed(`Port ${prev.path} closed`);
          // The backlog replayed right after this snapshot normally holds the
          // close itself, with its own time; only a restarted bridge has lost it.
          if (gapCloseRef.current !== null) clearTimeout(gapCloseRef.current);
          const path = prev.path;
          gapCloseRef.current = setTimeout(() => {
            gapCloseRef.current = null;
            session.info(`Port ${path} was closed while the bridge was unreachable`, t);
          }, 1000);
        }
        return;
      }
      if (gapCloseRef.current !== null) {
        clearTimeout(gapCloseRef.current);
        gapCloseRef.current = null;
      }
      if (status.state === 'closed') {
        session.portClosed(`Port ${status.port ?? prev.path} closed`);
        session.info(status.message ?? `Port ${status.port ?? prev.path} closed`, t);
      }
    },
    [session, setPort]
  );

  const connect = useCallback(() => {
    const since = streamRef.current?.lastEventId();
    streamRef.current?.close();
    setBridge('connecting');
    streamRef.current = openStream(
      {
        onOpen: () => {
          setBridge('connected');
          getStatus().then(setBridgeInfo, () => undefined);
          void refreshPorts();
          void refreshSequences();
        },
        onError: () => {
          // EventSource keeps retrying on its own; the Retry button forces it.
          setBridge('error', BRIDGE_UNREACHABLE_MESSAGE);
        },
        onStatus: handleStatus,
        onTx: data => {
          if (data.src === clientId) return;
          link.pushExternalTx(hexToBytes(data.hex), data.t);
        },
        onRx: data => link.pushRx(hexToBytes(data.hex), data.t),
      },
      since
    );
  }, [clientId, handleStatus, link, refreshPorts, refreshSequences, setBridge]);

  useEffect(() => {
    connect();
    return () => {
      streamRef.current?.close();
    };
  }, [connect]);

  const open = useCallback(
    async (settings: PortSettings) => {
      setPort({ state: 'opening', path: settings.path, settings, error: '' });
      try {
        await openPort(settings);
        // The stream's status event normally lands first; this covers a
        // stream that is momentarily reconnecting.
        if (portRef.current.state === 'opening') setPort({ state: 'open', path: settings.path, settings, error: '' });
      } catch (err) {
        setPort({ ...CLOSED, error: err instanceof Error ? err.message : String(err) });
      }
    },
    [setPort]
  );

  const close = useCallback(async () => {
    setPort(p => ({ ...p, state: 'closing', error: '' }));
    session.abort('Port closing');
    try {
      await closePort();
      if (portRef.current.state === 'closing') setPort(CLOSED);
    } catch (err) {
      setPort(p => ({ ...p, state: 'open', error: err instanceof Error ? err.message : String(err) }));
    }
  }, [session, setPort]);

  const setSignals = useCallback(
    async (signals: { dtr?: boolean; rts?: boolean }) => {
      if (portRef.current.state !== 'open') return;
      const defined: { dtr?: boolean; rts?: boolean } = {};
      if (typeof signals.dtr === 'boolean') defined.dtr = signals.dtr;
      if (typeof signals.rts === 'boolean') defined.rts = signals.rts;
      try {
        await postSignals(defined);
        setPort(p => (p.settings ? { ...p, settings: { ...p.settings, ...defined } } : p));
      } catch (err) {
        setPort(p => ({ ...p, error: err instanceof Error ? err.message : String(err) }));
      }
    },
    [setPort]
  );

  return {
    bridgeUrl: BRIDGE_URL,
    bridgeMode: BRIDGE_MODE,
    bridgeState,
    bridgeError,
    bridgeInfo,
    ports,
    portsLoading,
    portsError,
    refreshPorts,
    sequences,
    refreshSequences,
    port,
    open,
    close,
    setSignals,
    session,
    snapshot,
    retry: connect,
  };
}
