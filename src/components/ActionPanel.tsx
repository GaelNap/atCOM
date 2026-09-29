/**
 * Right-hand column of the app: identity header, port and sequence controls,
 * exports and the help footer. Mirrors card-trace's ActionPanel so both tools
 * are driven from the same place with the same look.
 */
import { Usb } from 'lucide-react';

export function ActionPanel() {
  return (
    <div className="w-80 shrink-0 bg-[#12151f] border-l border-[#1e2230] flex flex-col overflow-y-auto">
      <div className="p-6 border-b border-[#1e2230]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#3b82f6]/10 flex items-center justify-center">
            <Usb className="w-5 h-5 text-[#3b82f6]" />
          </div>
          <div>
            <h1 className="text-base font-bold text-[#e4e6ed] tracking-tight">atCOM</h1>
            <p className="text-xs text-[#4a5068]">AT command sender · AT+CSIM APDU</p>
          </div>
        </div>
      </div>

      <div className="mt-auto p-5 border-t border-[#1e2230]">
        <p className="text-[11px] text-[#3a4058] leading-relaxed">
          Sends AT commands to a USB modem, runs QCOM .ini sequences with one button and decodes AT+CSIM
          exchanges as APDUs. The atCOM bridge must run on this machine (node local-bridge/atcom-bridge.mjs) to
          reach the COM ports.
        </p>
      </div>
    </div>
  );
}
