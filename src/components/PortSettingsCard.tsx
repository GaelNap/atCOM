/**
 * The "COM port" card of the ActionPanel: port, baudrate, framing, flow
 * control and the DTR / RTS lines — the QCOM "COM Port Setting" box in
 * card-trace's card style. Everything but DTR / RTS is locked while the port
 * is open; DTR / RTS are applied live.
 */
import { RefreshCw, Usb } from 'lucide-react';
import type { FlowControl, Parity, PortSettings, SerialPortInfo } from '../types';
import { formatPortLabel } from '../utils/portFormat';
import { Checkbox, FieldLabel, SELECT_CLASS } from './ui';

const BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600, 3000000];
const DATA_BITS: PortSettings['dataBits'][] = [5, 6, 7, 8];
const STOP_BITS: PortSettings['stopBits'][] = [1, 1.5, 2];
const PARITIES: { value: Parity; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'even', label: 'Even' },
  { value: 'odd', label: 'Odd' },
  { value: 'mark', label: 'Mark' },
  { value: 'space', label: 'Space' },
];
const FLOWS: { value: FlowControl; label: string }[] = [
  { value: 'none', label: 'No flow control' },
  { value: 'rtscts', label: 'RTS/CTS' },
  { value: 'xonxoff', label: 'XON/XOFF' },
];

interface PortSettingsCardProps {
  settings: PortSettings;
  onChange: (patch: Partial<PortSettings>) => void;
  ports: SerialPortInfo[];
  portsLoading: boolean;
  portsError: string;
  onRefreshPorts: () => void;
  /** True while the port is open (or opening): only DTR / RTS stay editable. */
  locked: boolean;
  /** False when the bridge is unreachable. */
  bridgeReady: boolean;
}

export function PortSettingsCard({
  settings,
  onChange,
  ports,
  portsLoading,
  portsError,
  onRefreshPorts,
  locked,
  bridgeReady,
}: PortSettingsCardProps) {
  const disabled = locked || !bridgeReady;
  const known = ports.some(p => p.path === settings.path);

  return (
    <div className="mx-4 mt-4 p-4 bg-[#1a1f2e] rounded-xl border border-[#252a3a]">
      <div className="flex items-center gap-2 mb-3">
        <Usb className="w-4 h-4 text-[#3b82f6]" />
        <span className="text-xs text-[#6b7290] font-medium">COM port</span>
      </div>

      <div className="space-y-3">
        <div>
          <FieldLabel>Port</FieldLabel>
          <div className="flex items-center gap-2">
            <select
              value={settings.path}
              onChange={e => onChange({ path: e.target.value })}
              disabled={disabled}
              className={SELECT_CLASS}
              aria-label="Port"
            >
              {!settings.path && <option value="">{ports.length ? 'Select a port…' : 'No port found'}</option>}
              {settings.path && !known && <option value={settings.path}>{settings.path} (not found)</option>}
              {ports.map(p => (
                <option key={p.path} value={p.path}>
                  {formatPortLabel(p)}
                </option>
              ))}
            </select>
            <button
              onClick={onRefreshPorts}
              disabled={!bridgeReady || portsLoading}
              title="Refresh the port list"
              className="p-2 rounded-lg border bg-[#161a26] border-[#252a3a] text-[#6b7290] hover:text-[#c0c4d4] transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${portsLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          {portsError && <p className="text-xs text-[#f87171] mt-2">{portsError}</p>}
        </div>

        <div>
          <FieldLabel>Baudrate</FieldLabel>
          <select
            value={settings.baudRate}
            onChange={e => onChange({ baudRate: Number(e.target.value) })}
            disabled={disabled}
            className={SELECT_CLASS}
            aria-label="Baudrate"
          >
            {!BAUD_RATES.includes(settings.baudRate) && <option value={settings.baudRate}>{settings.baudRate}</option>}
            {BAUD_RATES.map(b => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <FieldLabel>Data bits</FieldLabel>
            <select
              value={settings.dataBits}
              onChange={e => onChange({ dataBits: Number(e.target.value) as PortSettings['dataBits'] })}
              disabled={disabled}
              className={SELECT_CLASS}
              aria-label="Data bits"
            >
              {DATA_BITS.map(b => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel>Stop bits</FieldLabel>
            <select
              value={settings.stopBits}
              onChange={e => onChange({ stopBits: Number(e.target.value) as PortSettings['stopBits'] })}
              disabled={disabled}
              className={SELECT_CLASS}
              aria-label="Stop bits"
            >
              {STOP_BITS.map(b => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel>Parity</FieldLabel>
            <select
              value={settings.parity}
              onChange={e => onChange({ parity: e.target.value as Parity })}
              disabled={disabled}
              className={SELECT_CLASS}
              aria-label="Parity"
            >
              {PARITIES.map(p => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <FieldLabel>Flow control</FieldLabel>
          <select
            value={settings.flowControl}
            onChange={e => onChange({ flowControl: e.target.value as FlowControl })}
            disabled={disabled}
            className={SELECT_CLASS}
            aria-label="Flow control"
          >
            {FLOWS.map(f => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-5 pt-0.5">
          <Checkbox
            checked={settings.dtr}
            onChange={dtr => onChange({ dtr })}
            label="DTR"
            title="Data Terminal Ready — applied live while the port is open"
          />
          <Checkbox
            checked={settings.rts}
            onChange={rts => onChange({ rts })}
            label="RTS"
            title="Request To Send — applied live while the port is open"
          />
        </div>
      </div>
    </div>
  );
}
