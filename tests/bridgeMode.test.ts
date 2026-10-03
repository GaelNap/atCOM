/**
 * Choice of the bridge the page talks to: URL parameter, build-time setting,
 * WebContainer host detection, then the local bridge by default.
 */
import { describe, expect, it } from 'vitest';
import { bridgeModeUrl, resolveBridgeMode } from '../src/bridge/bridgeMode';

const local = { search: '', hostname: 'localhost' };
const boltPreview = 'zp1v56uxy8rdx5ypatb0ockcb9tr6a-oci3--5173--96435430.local-credentialless.webcontainer-api.io';

describe('resolveBridgeMode', () => {
  it('defaults to the local bridge', () => {
    expect(resolveBridgeMode(local)).toBe('local');
    expect(resolveBridgeMode({ ...local, hostname: '127.0.0.1' })).toBe('local');
    expect(resolveBridgeMode({ ...local, hostname: 'atcom.example.com' })).toBe('local');
  });

  it('follows ?bridge= before anything else', () => {
    expect(resolveBridgeMode({ ...local, search: '?bridge=virtual' })).toBe('virtual');
    expect(resolveBridgeMode({ search: '?tab=apdu&bridge=local', hostname: boltPreview, env: 'virtual' })).toBe('local');
    expect(resolveBridgeMode({ ...local, search: '?bridge=nonsense' })).toBe('local');
  });

  it('honours VITE_ATCOM_BRIDGE_URL=virtual, but not a bridge URL', () => {
    expect(resolveBridgeMode({ ...local, env: 'virtual' })).toBe('virtual');
    expect(resolveBridgeMode({ ...local, env: 'http://127.0.0.1:9000' })).toBe('local');
  });

  it('goes virtual on WebContainer previews (bolt.new, StackBlitz)', () => {
    for (const hostname of [boltPreview, 'abc--4173--def.local-corp.webcontainer.io', 'project.stackblitz.io']) {
      expect(resolveBridgeMode({ search: '', hostname }), hostname).toBe('virtual');
    }
    // Only as a suffix: a look-alike domain is not a container.
    expect(resolveBridgeMode({ search: '', hostname: 'webcontainer-api.io.example.com' })).toBe('local');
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
