/**
 * "COM port" tab: the port settings card and the Open / Close button, and
 * nothing else — centred in the window, at the width they had in the
 * ActionPanel (the QCOM "COM Port Setting" box as a page of its own).
 */
import { Plug, Unplug } from 'lucide-react';
import type { AtBridge } from '../bridge/useAtBridge';
import type { PortSettings } from '../types';
import { PortSettingsCard } from './PortSettingsCard';
import { BTN_PRIMARY, BTN_RED } from './ui';

interface ComPortViewProps {
  bridge: AtBridge;
  settings: PortSettings;
  onSettingsChange: (patch: Partial<PortSettings>) => void;
}

export function ComPortView({ bridge, settings, onSettingsChange }: ComPortViewProps) {
  const { port, bridgeState } = bridge;
  const bridgeReady = bridgeState === 'connected';
  const portBusy = port.state === 'opening' || port.state === 'closing';
  const portOpen = port.state === 'open' || port.state === 'closing';

  const handleSettingsChange = (patch: Partial<PortSettings>) => {
    onSettingsChange(patch);
    // DTR / RTS follow the checkboxes live while the port is open.
    if (port.state === 'open' && ('dtr' in patch || 'rts' in patch)) {
      void bridge.setSignals({ dtr: patch.dtr, rts: patch.rts });
    }
  };

  return (
    <div className="flex-1 min-w-0 flex items-center justify-center overflow-auto" id="com-port-view">
      <div className="w-80 shrink-0 bg-[#12151f] border border-[#1e2230] rounded-2xl pb-4">
        <PortSettingsCard
          settings={settings}
          onChange={handleSettingsChange}
          ports={bridge.ports}
          portsLoading={bridge.portsLoading}
          portsError={bridge.portsError}
          onRefreshPorts={() => void bridge.refreshPorts()}
          locked={portOpen || portBusy}
          bridgeReady={bridgeReady}
        />
        <div className="p-4 flex flex-col gap-3">
          {portOpen ? (
            <button onClick={() => void bridge.close()} disabled={portBusy} className={BTN_RED}>
              <Unplug className="w-[18px] h-[18px]" />
              {port.state === 'closing' ? 'Closing…' : 'Close port'}
            </button>
          ) : (
            <button
              onClick={() => void bridge.open(settings)}
              disabled={!bridgeReady || !settings.path || portBusy}
              className={BTN_PRIMARY}
            >
              <Plug className="w-[18px] h-[18px]" />
              {port.state === 'opening' ? 'Opening…' : 'Open port'}
            </button>
          )}
          {port.error && <p className="text-xs text-[#f87171] -mt-1">{port.error}</p>}
        </div>
      </div>
    </div>
  );
}
