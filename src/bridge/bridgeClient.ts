/**
 * The bridge the app talks to, behind one set of functions: the local Node
 * bridge over HTTP (local-bridge/atcom-bridge.mjs, the one with real serial
 * ports) or the virtual bridge inside the page (fake modem only — bolt.new,
 * StackBlitz, static hosting). bridgeMode.ts picks one when the app loads.
 */
import { BRIDGE_MODE } from './bridgeMode';
import { httpBridge } from './httpBridge';
import { virtualBridge } from './virtualBridge';

export * from './bridgeTypes';
export { BRIDGE_MODE, bridgeModeUrl, type BridgeMode } from './bridgeMode';
export { BRIDGE_UNREACHABLE_MESSAGE, BRIDGE_URL } from './httpBridge';

const bridge = BRIDGE_MODE === 'virtual' ? virtualBridge : httpBridge;

export const { getStatus, listPorts, openPort, closePort, sendBytes, setSignals, listSequences, getSequence, openStream } = bridge;
