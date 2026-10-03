/** Persistence: round trips, and safe fallbacks for missing, corrupt or foreign values. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  loadBridgeMode,
  loadInputHistory,
  loadLastSequenceName,
  loadPortSettings,
  loadUiSettings,
  saveBridgeMode,
  saveInputHistory,
  saveLastSequenceName,
  savePortSettings,
  saveUiSettings,
  STORAGE_KEYS,
} from '../src/utils/storage';
import { DEFAULT_PORT_SETTINGS, DEFAULT_UI_SETTINGS } from '../src/types';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

let storage: MemoryStorage;
beforeEach(() => {
  storage = new MemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = storage;
});
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('storage', () => {
  it('returns the defaults when nothing is stored', () => {
    expect(loadPortSettings()).toEqual(DEFAULT_PORT_SETTINGS);
    expect(loadUiSettings()).toEqual(DEFAULT_UI_SETTINGS);
    expect(loadInputHistory()).toEqual([]);
    expect(loadLastSequenceName()).toBeNull();
    expect(loadBridgeMode()).toBeNull();
  });

  it('round-trips every value', () => {
    const port = { ...DEFAULT_PORT_SETTINGS, path: 'COM7', baudRate: 9600, stopBits: 2 as const, parity: 'even' as const, dtr: false };
    savePortSettings(port);
    expect(loadPortSettings()).toEqual(port);
    const ui = { ...DEFAULT_UI_SETTINGS, showTime: false, lineEnding: 'crlf' as const, activeTab: 'apdu' as const };
    saveUiSettings(ui);
    expect(loadUiSettings()).toEqual(ui);
    saveInputHistory(Array.from({ length: 60 }, (_, i) => `AT+X${i}`));
    expect(loadInputHistory()).toHaveLength(50);
    expect(loadInputHistory()[49]).toBe('AT+X59');
    saveLastSequenceName('SGP32_Local_Polling.ini');
    expect(loadLastSequenceName()).toBe('SGP32_Local_Polling.ini');
    saveLastSequenceName(null);
    expect(storage.data.has(STORAGE_KEYS.lastSequenceName)).toBe(false);
    saveBridgeMode('virtual');
    expect(loadBridgeMode()).toBe('virtual');
  });

  it('ignores corrupt JSON and invalid fields', () => {
    storage.setItem(STORAGE_KEYS.portSettings, '{not json');
    expect(loadPortSettings()).toEqual(DEFAULT_PORT_SETTINGS);
    storage.setItem(STORAGE_KEYS.portSettings, JSON.stringify({ path: 'COM3', dataBits: 9, parity: 'weird', baudRate: -5 }));
    expect(loadPortSettings()).toEqual({ ...DEFAULT_PORT_SETTINGS, path: 'COM3' });
    storage.setItem(STORAGE_KEYS.ui, JSON.stringify({ hexView: 'yes', activeTab: 'nope' }));
    expect(loadUiSettings()).toEqual(DEFAULT_UI_SETTINGS);
    storage.setItem(STORAGE_KEYS.inputHistory, JSON.stringify(['AT', 3, null, 'ATI']));
    expect(loadInputHistory()).toEqual(['AT', 'ATI']);
    storage.setItem(STORAGE_KEYS.bridgeMode, JSON.stringify('remote'));
    expect(loadBridgeMode()).toBeNull();
  });

  it('keeps working when storage throws', () => {
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => undefined,
    };
    expect(loadUiSettings()).toEqual(DEFAULT_UI_SETTINGS);
    expect(() => saveUiSettings(DEFAULT_UI_SETTINGS)).not.toThrow();
  });
});
