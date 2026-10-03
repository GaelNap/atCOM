/**
 * Right-hand column of the app: identity header, bridge status, sequence
 * controls, exports and the help footer (the COM port has its own tab). Mirrors
 * card-trace's ActionPanel so both tools are driven from the same place with
 * the same look.
 */
import { FlaskConical, RefreshCw, Usb } from 'lucide-react';
import { bridgeModeUrl } from '../bridge/bridgeClient';
import type { AtBridge } from '../bridge/useAtBridge';
import type { ExportResult, RunProgress, Sequence } from '../types';
import { ExportButtons, type ExportKind } from './ExportButtons';
import { SequenceControls } from './SequenceControls';
import { StatusDot } from './StatusDot';
import { GhostButton } from './ui';

interface ActionPanelProps {
  bridge: AtBridge;
  sequence: Sequence | null;
  onSequenceLoad: (content: string, name: string) => void;
  onSequencePick: (name: string) => void;
  sequenceError: string;
  progress: RunProgress | null;
  running: boolean;
  canRun: boolean;
  onRunToggle: () => void;
  hasData: boolean;
  onExport: (kind: ExportKind) => Promise<ExportResult | null>;
}

export function ActionPanel({
  bridge,
  sequence,
  onSequenceLoad,
  onSequencePick,
  sequenceError,
  progress,
  running,
  canRun,
  onRunToggle,
  hasData,
  onExport,
}: ActionPanelProps) {
  const { bridgeState } = bridge;
  const bridgeReady = bridgeState === 'connected';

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

      <div className="px-4 mt-4">
        {bridgeState === 'error' ? (
          <div className="p-3 rounded-xl border text-xs bg-[#2a0f12] border-[#452023] text-[#f87171]" data-testid="bridge-status">
            <p className="leading-relaxed">{bridge.bridgeError}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <GhostButton icon={RefreshCw} onClick={bridge.retry}>
                Retry
              </GhostButton>
              <GhostButton
                icon={FlaskConical}
                onClick={() => location.assign(bridgeModeUrl('virtual'))}
                title="Run atCOM on the fake modem inside this page — no COM port access"
              >
                Try the fake modem instead
              </GhostButton>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-[#8b92a8] px-1" data-testid="bridge-status">
            <StatusDot tone={bridgeReady ? 'live' : 'pending'} />
            {!bridgeReady ? (
              <span>Connecting…</span>
            ) : bridge.bridgeMode === 'virtual' ? (
              <span>
                Virtual bridge · fake modem in the page ·{' '}
                <a href={bridgeModeUrl('local')} className="underline decoration-dotted hover:text-[#c0c4d4]">
                  use the local bridge
                </a>
              </span>
            ) : (
              <span>
                Bridge connected
                {bridge.bridgeInfo ? ` · v${bridge.bridgeInfo.version}` : ''}
                {bridge.bridgeInfo?.fake ? ' · fake modem on' : ''}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="mt-4" />

      <SequenceControls
        sequence={sequence}
        repositorySequences={bridge.sequences}
        onLoad={onSequenceLoad}
        onPick={onSequencePick}
        loadError={sequenceError}
        progress={progress}
        running={running}
        canRun={canRun}
        onRunToggle={onRunToggle}
      />

      <div className="mx-4 mb-4 h-px bg-[#1e2230]" />

      <ExportButtons hasData={hasData} onExport={onExport} />

      <div className="mt-auto p-5 border-t border-[#1e2230]">
        <p className="text-[11px] text-[#3a4058] leading-relaxed">
          Sends AT commands to a USB modem, runs QCOM .ini sequences with one button and decodes AT+CSIM
          exchanges as APDUs.{' '}
          {bridge.bridgeMode === 'virtual'
            ? 'This page runs on its built-in fake modem: nothing reaches a COM port. On your own machine, start the atCOM bridge (node local-bridge/atcom-bridge.mjs) to talk to a real modem.'
            : 'The atCOM bridge must run on this machine (node local-bridge/atcom-bridge.mjs) to reach the COM ports.'}
        </p>
      </div>
    </div>
  );
}
