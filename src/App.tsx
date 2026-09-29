/**
 * atCOM shell: the tab bar, the three tab panes (kept mounted, hidden when
 * inactive) and the ActionPanel docked on the right — the same frame as
 * card-trace's App so both tools feel like siblings. It owns the user's
 * settings and wires the bridge hook to the views.
 */
import { useCallback, useEffect, useState } from 'react';
import { FileText, ListChecks, Terminal } from 'lucide-react';
import { ActionPanel } from './components/ActionPanel';
import { EmptyState } from './components/EmptyState';
import { TerminalView } from './components/TerminalView';
import { useAtBridge } from './bridge/useAtBridge';
import { DEFAULT_TIMEOUT_MS } from './at/session';
import { DEFAULT_PORT_SETTINGS, DEFAULT_UI_SETTINGS, type PortSettings, type TabId, type UiSettings } from './types';

const TABS: { id: TabId; label: string; icon: typeof FileText }[] = [
  { id: 'terminal', label: 'Terminal', icon: Terminal },
  { id: 'sequence', label: 'Sequence', icon: ListChecks },
  { id: 'apdu', label: 'APDU exchanges', icon: FileText },
];

function App() {
  const bridge = useAtBridge();
  const { session, snapshot, ports } = bridge;
  const [portSettings, setPortSettings] = useState<PortSettings>(DEFAULT_PORT_SETTINGS);
  const [ui, setUi] = useState<UiSettings>(DEFAULT_UI_SETTINGS);
  const [history, setHistory] = useState<string[]>([]);
  const activeTab = ui.activeTab;

  const updatePortSettings = useCallback((patch: Partial<PortSettings>) => {
    setPortSettings(prev => ({ ...prev, ...patch }));
  }, []);

  const updateUi = useCallback((patch: Partial<UiSettings>) => {
    setUi(prev => ({ ...prev, ...patch }));
  }, []);

  // Pick the first port once the list arrives, when none is chosen yet.
  useEffect(() => {
    if (!portSettings.path && ports.length > 0) updatePortSettings({ path: ports[0].path });
  }, [ports, portSettings.path, updatePortSettings]);

  useEffect(() => {
    session.lineEnding = ui.lineEnding;
  }, [session, ui.lineEnding]);

  const handleSend = useCallback(
    (text: string, options: { enter: boolean; hex: boolean }) => {
      session
        .sendCommand(text, { appendCr: options.enter, hex: options.hex, timeoutMs: DEFAULT_TIMEOUT_MS })
        .catch((err: unknown) => session.info(`Not sent — ${err instanceof Error ? err.message : String(err)}`));
    },
    [session]
  );

  const handleClear = useCallback(() => session.clear(), [session]);

  return (
    <div className="h-screen flex flex-col bg-[#0b0e17] text-[#e4e6ed] overflow-hidden">
      <div className="flex items-end gap-1 px-4 pt-2 bg-[#0d1019] border-b border-[#1e2230] shrink-0">
        {TABS.map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => updateUi({ activeTab: tab.id })}
              className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-t-lg border-b-2 transition-colors ${
                isActive
                  ? 'text-[#e4e6ed] border-[#3b82f6] bg-[#12151f]'
                  : 'text-[#6b7290] border-transparent hover:text-[#c0c4d4] hover:bg-[#10131d]'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-[#3b82f6]' : ''}`} />
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 flex overflow-hidden">
        <div className={`flex-1 min-w-0 ${activeTab === 'terminal' ? 'flex' : 'hidden'}`}>
          <TerminalView
            entries={snapshot.entries}
            exchangeCount={snapshot.exchanges.length}
            portState={bridge.port.state}
            portPath={bridge.port.path}
            portSettings={bridge.port.settings}
            portError={bridge.port.error}
            active={activeTab === 'terminal'}
            ui={ui}
            onUiChange={updateUi}
            history={history}
            onHistoryChange={setHistory}
            onSend={handleSend}
            onClear={handleClear}
          />
        </div>
        <div className={`flex-1 min-w-0 ${activeTab === 'sequence' ? 'flex' : 'hidden'}`}>
          <EmptyState
            icon={ListChecks}
            title="No sequence loaded"
            hint="Load a QCOM .ini file or pick one from the repository"
          />
        </div>
        <div className={`flex-1 min-w-0 ${activeTab === 'apdu' ? 'flex' : 'hidden'}`}>
          <EmptyState
            icon={FileText}
            title="No AT+CSIM exchange yet"
            hint="AT+CSIM commands and their responses appear here as APDU exchanges"
          />
        </div>
        <ActionPanel bridge={bridge} settings={portSettings} onSettingsChange={updatePortSettings} />
      </div>
    </div>
  );
}

export default App;
