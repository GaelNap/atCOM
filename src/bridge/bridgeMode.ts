/**
 * Which bridge the page talks to: the local Node bridge over HTTP, or the
 * virtual bridge inside the page (fake modem, no serial ports). The choice is
 * made once, when the app loads:
 *   1. `?bridge=virtual` / `?bridge=local` on the page URL;
 *   2. `VITE_ATCOM_BRIDGE_URL=virtual` at build time;
 *   3. a WebContainer host (bolt.new, StackBlitz), where no local process can
 *      be reached, is virtual;
 *   4. otherwise local.
 */

export type BridgeMode = 'local' | 'virtual';

export const BRIDGE_MODE_PARAM = 'bridge';

/** Preview hosts of browser-side containers: the page runs where no local bridge can be reached. */
const WEB_CONTAINER_HOST = /(^|\.)(webcontainer-api\.io|webcontainer\.io|stackblitz\.io)$/i;

export interface BridgeModeInputs {
  /** location.search */
  search: string;
  /** location.hostname */
  hostname: string;
  /** VITE_ATCOM_BRIDGE_URL */
  env?: string;
}

export function resolveBridgeMode({ search, hostname, env }: BridgeModeInputs): BridgeMode {
  const param = new URLSearchParams(search).get(BRIDGE_MODE_PARAM);
  if (param === 'virtual' || param === 'local') return param;
  if (env === 'virtual') return 'virtual';
  if (WEB_CONTAINER_HOST.test(hostname)) return 'virtual';
  return 'local';
}

/** The page's URL with the mode forced, so the choice survives reloads. */
export function bridgeModeUrl(mode: BridgeMode, href: string = location.href): string {
  const url = new URL(href);
  url.searchParams.set(BRIDGE_MODE_PARAM, mode);
  return url.toString();
}

export const BRIDGE_MODE: BridgeMode =
  typeof location === 'undefined'
    ? 'local'
    : resolveBridgeMode({
        search: location.search,
        hostname: location.hostname,
        env: import.meta.env.VITE_ATCOM_BRIDGE_URL as string | undefined,
      });
