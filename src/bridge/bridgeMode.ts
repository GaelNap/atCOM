/**
 * Which bridge the page talks to: the local Node bridge over HTTP, or the
 * virtual bridge inside the page (fake modem, no serial ports). Decided once,
 * when the app loads:
 *   1. `?bridge=virtual` / `?bridge=local` on the page URL — and remembered;
 *   2. the remembered choice;
 *   3. `VITE_ATCOM_BRIDGE_URL=virtual` at build time;
 *   4. a page served from this machine (localhost, 127.0.0.1, a file) can
 *      reach a local bridge: local. A page served from anywhere else —
 *      bolt.new, StackBlitz, a hosted copy — cannot assume one: virtual.
 * The status line and the bridge error card switch with one click.
 */
import { loadBridgeMode, saveBridgeMode } from '../utils/storage';

export type BridgeMode = 'local' | 'virtual';

export const BRIDGE_MODE_PARAM = 'bridge';

export const isBridgeMode = (value: unknown): value is BridgeMode => value === 'local' || value === 'virtual';

const LOCAL_HOST = /^(localhost|.+\.localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\]|::1)$/i;

/** True for a page served from this machine ('' is a file:// page). */
export const isLocalHost = (hostname: string): boolean => hostname === '' || LOCAL_HOST.test(hostname);

export interface BridgeModeInputs {
  /** location.search */
  search: string;
  /** location.hostname */
  hostname: string;
  /** VITE_ATCOM_BRIDGE_URL */
  env?: string;
  /** The remembered choice, if any. */
  stored?: BridgeMode | null;
}

export function resolveBridgeMode({ search, hostname, env, stored }: BridgeModeInputs): BridgeMode {
  const param = new URLSearchParams(search).get(BRIDGE_MODE_PARAM);
  if (isBridgeMode(param)) return param;
  if (stored) return stored;
  if (env === 'virtual') return 'virtual';
  return isLocalHost(hostname) ? 'local' : 'virtual';
}

/** The page's URL with the mode forced, so the choice survives reloads. */
export function bridgeModeUrl(mode: BridgeMode, href: string = location.href): string {
  const url = new URL(href);
  url.searchParams.set(BRIDGE_MODE_PARAM, mode);
  return url.toString();
}

function currentBridgeMode(): BridgeMode {
  if (typeof location === 'undefined') return 'local';
  const mode = resolveBridgeMode({
    search: location.search,
    hostname: location.hostname,
    env: import.meta.env.VITE_ATCOM_BRIDGE_URL as string | undefined,
    stored: loadBridgeMode(),
  });
  // A mode asked for in the URL is kept for the next visits without it.
  if (isBridgeMode(new URLSearchParams(location.search).get(BRIDGE_MODE_PARAM))) saveBridgeMode(mode);
  return mode;
}

export const BRIDGE_MODE: BridgeMode = currentBridgeMode();
