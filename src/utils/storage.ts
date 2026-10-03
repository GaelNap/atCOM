/**
 * localStorage persistence of the user's choices (port settings, terminal
 * toggles, input history, last sequence), so a reload or a new session starts
 * where the user left off. Every access is wrapped: storage can be disabled,
 * full or hold values written by an older version.
 */
import {
  DEFAULT_PORT_SETTINGS,
  DEFAULT_UI_SETTINGS,
  type FlowControl,
  type LineEnding,
  type Parity,
  type PortSettings,
  type TabId,
  type UiSettings,
} from '../types';

export const STORAGE_KEYS = {
  portSettings: 'atcom.portSettings',
  ui: 'atcom.ui',
  inputHistory: 'atcom.inputHistory',
  lastSequenceName: 'atcom.lastSequenceName',
  bridgeMode: 'atcom.bridgeMode',
} as const;

export const HISTORY_MAX = 50;

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage disabled or full: the app keeps working without persistence.
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const pick = <T>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;
const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

export function loadPortSettings(): PortSettings {
  const stored = read(STORAGE_KEYS.portSettings);
  if (!isObject(stored)) return DEFAULT_PORT_SETTINGS;
  const d = DEFAULT_PORT_SETTINGS;
  return {
    path: typeof stored.path === 'string' ? stored.path : d.path,
    baudRate: typeof stored.baudRate === 'number' && stored.baudRate > 0 ? stored.baudRate : d.baudRate,
    dataBits: pick(stored.dataBits, [5, 6, 7, 8] as const, d.dataBits),
    stopBits: pick(stored.stopBits, [1, 1.5, 2] as const, d.stopBits),
    parity: pick<Parity>(stored.parity as Parity, ['none', 'even', 'odd', 'mark', 'space'], d.parity),
    flowControl: pick<FlowControl>(stored.flowControl as FlowControl, ['none', 'rtscts', 'xonxoff'], d.flowControl),
    dtr: bool(stored.dtr, d.dtr),
    rts: bool(stored.rts, d.rts),
  };
}

export const savePortSettings = (settings: PortSettings) => write(STORAGE_KEYS.portSettings, settings);

export function loadUiSettings(): UiSettings {
  const stored = read(STORAGE_KEYS.ui);
  if (!isObject(stored)) return DEFAULT_UI_SETTINGS;
  const d = DEFAULT_UI_SETTINGS;
  return {
    showTime: bool(stored.showTime, d.showTime),
    showEcho: bool(stored.showEcho, d.showEcho),
    hexView: bool(stored.hexView, d.hexView),
    autoScroll: bool(stored.autoScroll, d.autoScroll),
    sendWithEnter: bool(stored.sendWithEnter, d.sendWithEnter),
    sendHex: bool(stored.sendHex, d.sendHex),
    lineEnding: pick<LineEnding>(stored.lineEnding as LineEnding, ['cr', 'crlf', 'lf'], d.lineEnding),
    activeTab: pick<TabId>(stored.activeTab as TabId, ['port', 'terminal', 'sequence', 'apdu'], d.activeTab),
  };
}

export const saveUiSettings = (ui: UiSettings) => write(STORAGE_KEYS.ui, ui);

export function loadInputHistory(): string[] {
  const stored = read(STORAGE_KEYS.inputHistory);
  if (!Array.isArray(stored)) return [];
  return stored.filter((h): h is string => typeof h === 'string').slice(-HISTORY_MAX);
}

export const saveInputHistory = (history: string[]) => write(STORAGE_KEYS.inputHistory, history.slice(-HISTORY_MAX));

export function loadLastSequenceName(): string | null {
  const stored = read(STORAGE_KEYS.lastSequenceName);
  return typeof stored === 'string' && stored ? stored : null;
}

export const saveLastSequenceName = (name: string | null) => write(STORAGE_KEYS.lastSequenceName, name);

/** The bridge the user chose with ?bridge= (see bridge/bridgeMode.ts), if any. */
export function loadBridgeMode(): 'local' | 'virtual' | null {
  const stored = read(STORAGE_KEYS.bridgeMode);
  return stored === 'local' || stored === 'virtual' ? stored : null;
}

export const saveBridgeMode = (mode: 'local' | 'virtual') => write(STORAGE_KEYS.bridgeMode, mode);
