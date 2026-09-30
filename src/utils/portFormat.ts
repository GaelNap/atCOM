/**
 * Short human descriptions of serial settings, e.g. "115200 8N1 · no flow
 * control", used in the terminal toolbar and the INFO lines.
 */
import type { FlowControl, Parity, PortSettings, SerialPortInfo } from '../types';

const PARITY_LETTER: Record<Parity, string> = { none: 'N', even: 'E', odd: 'O', mark: 'M', space: 'S' };

export const FLOW_LABELS: Record<FlowControl, string> = {
  none: 'no flow control',
  rtscts: 'RTS/CTS',
  xonxoff: 'XON/XOFF',
};

/** "115200 8N1 · no flow control" */
export function formatSerialSettings(s: PortSettings): string {
  return `${s.baudRate} ${s.dataBits}${PARITY_LETTER[s.parity] ?? '?'}${s.stopBits} · ${FLOW_LABELS[s.flowControl] ?? s.flowControl}`;
}

/** "COM7 — Quectel USB AT Port", or just the path when there is no better name. */
export function formatPortLabel(p: SerialPortInfo): string {
  return p.friendlyName && p.friendlyName !== p.path ? `${p.path} — ${p.friendlyName}` : p.path;
}
