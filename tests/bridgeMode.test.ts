/**
 * Choice of the bridge the page talks to: URL parameter, remembered choice,
 * build-time setting, then local only for a page served from this machine.
 */
import { describe, expect, it } from 'vitest';
import { bridgeModeUrl, isLocalHost, resolveBridgeMode } from '../src/bridge/bridgeMode';

const local = { search: '', hostname: 'localhost' };
const boltPreview = 'zp1v56uxy8rdx5ypatb0ockcb9tr6a-oci3--5173--96435430.local-credentialless.webcontainer-api.io';

describe('isLocalHost', () => {
  it('knows the names of this machine', () => {
    for (const h of ['localhost', 'LOCALHOST', 'app.localhost', '127.0.0.1', '127.1.2.3', '0.0.0.0', '[::1]', '']) {
      expect(isLocalHost(h), h).toBe(true);
    }
    for (const h of ['192.168.1.20', '10.0.0.5', 'atcom.example.com', 'localhost.example.com', boltPreview]) {
      expect(isLocalHost(h), h).toBe(false);
    }
  });
});

describe('resolveBridgeMode', () => {
  it('is local on this machine, virtual anywhere else', () => {
    expect(resolveBridgeMode(local)).toBe('local');
    expect(resolveBridgeMode({ ...local, hostname: '127.0.0.1' })).toBe('local');
    expect(resolveBridgeMode({ search: '', hostname: boltPreview })).toBe('virtual');
    expect(resolveBridgeMode({ search: '', hostname: 'abc--4173--def.local-corp.webcontainer.io' })).toBe('virtual');
    expect(resolveBridgeMode({ search: '', hostname: 'gaelnap.github.io' })).toBe('virtual');
    expect(resolveBridgeMode({ search: '', hostname: '192.168.1.20' })).toBe('virtual');
  });

  it('follows ?bridge= before anything else', () => {
    expect(resolveBridgeMode({ ...local, search: '?bridge=virtual' })).toBe('virtual');
    expect(resolveBridgeMode({ search: '?tab=apdu&bridge=local', hostname: boltPreview, env: 'virtual', stored: 'virtual' })).toBe('local');
    expect(resolveBridgeMode({ ...local, search: '?bridge=nonsense' })).toBe('local');
  });

  it('then the remembered choice', () => {
    expect(resolveBridgeMode({ ...local, stored: 'virtual' })).toBe('virtual');
    expect(resolveBridgeMode({ search: '', hostname: boltPreview, stored: 'local', env: 'virtual' })).toBe('local');
    expect(resolveBridgeMode({ ...local, stored: null })).toBe('local');
  });

  it('honours VITE_ATCOM_BRIDGE_URL=virtual, but not a bridge URL', () => {
    expect(resolveBridgeMode({ ...local, env: 'virtual' })).toBe('virtual');
    expect(resolveBridgeMode({ ...local, env: 'http://127.0.0.1:9000' })).toBe('local');
  });
});

describe('bridgeModeUrl', () => {
  it('sets or replaces the bridge parameter and keeps the rest of the URL', () => {
    expect(bridgeModeUrl('virtual', 'http://localhost:5173/')).toBe('http://localhost:5173/?bridge=virtual');
    expect(bridgeModeUrl('local', 'http://localhost:5173/?bridge=virtual&tab=apdu#x')).toBe(
      'http://localhost:5173/?bridge=local&tab=apdu#x'
    );
  });
});
