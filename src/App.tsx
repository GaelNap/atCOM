/**
 * atCOM shell: the tab bar, the three tab panes (kept mounted, hidden when
 * inactive) and the ActionPanel docked on the right — the same frame as
 * card-trace's App so both tools feel like siblings. It owns the user's
 * settings and wires the bridge hook to the views.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, ListChecks, Terminal, Usb } from 'lucide-react';
import { ActionPanel } from './components/ActionPanel';
import { ApduView } from './components/ApduView';
import type { ExportKind } from './components/ExportButtons';
import { ComPortView } from './components/ComPortView';
import { SequenceView } from './components/SequenceView';
import { TerminalView } from './components/TerminalView';
import { useAtBridge } from './bridge/useAtBridge';
import { getSequence } from './bridge/bridgeClient';
import { DEFAULT_TIMEOUT_MS } from './at/session';
import { emptySequence, parseIni } from './sequence/iniParser';
import { writeIni } from './sequence/iniWriter';
import { runnableRows, startRun, type RunHandle } from './sequence/runner';
import { formatDuration, formatFileStamp } from './utils/time';
import { csimExchanges, formatApduTable, formatLog, formatMeCardTrace } from './utils/exporters';
import { saveExportFile } from './utils/saveFile';
import {
  loadInputHistory,
  loadLastSequenceName,
  loadPortSettings,
  loadUiSettings,
  saveInputHistory,
  saveLastSequenceName,
  savePortSettings,
  saveUiSettings,
} from './utils/storage';
import {
  type ExportDestination,
  type PortSettings,
  type ExportResult,
  type RunProgress,
  type Sequence,
  type TabId,
  type UiSettings,
} from './types';

const TABS: { id: TabId; label: string; icon: typeof FileText }[] = [
  { id: 'port', label: 'COM port', icon: Usb },
  { id: 'terminal', label: 'Terminal', icon: Terminal },
  { id: 'sequence', label: 'Sequence', icon: ListChecks },
  { id: 'apdu', label: 'APDU exchanges', icon: FileText },
];

function App() {
  const bridge = useAtBridge();
  const { session, snapshot, ports } = bridge;
  const [portSettings, setPortSettings] = useState<PortSettings>(loadPortSettings);
  const [ui, setUi] = useState<UiSettings>(loadUiSettings);
  const [history, setHistory] = useState<string[]>(loadInputHistory);
  const [sequence, setSequence] = useState<Sequence | null>(null);
  const [sequenceError, setSequenceError] = useState('');
  const [progress, setProgress] = useState<RunProgress | null>(null);
  const runRef = useRef<RunHandle | null>(null);
  // Exports are named after the last sequence run, or timestamped.
  const [exportBaseName, setExportBaseName] = useState<string | null>(null);
  const activeTab = ui.activeTab;
  const running = progress?.state === 'running' || progress?.state === 'stopping';
  const portOpen = bridge.port.state === 'open';
  const canRun = portOpen && !!sequence && runnableRows(sequence).length > 0;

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

  useEffect(() => savePortSettings(portSettings), [portSettings]);
  useEffect(() => saveUiSettings(ui), [ui]);
  useEffect(() => saveInputHistory(history), [history]);

  const handleSend = useCallback(
    (text: string, options: { enter: boolean; hex: boolean }) => {
      session
        .sendCommand(text, { appendCr: options.enter, hex: options.hex, timeoutMs: DEFAULT_TIMEOUT_MS })
        .catch((err: unknown) => session.info(`Not sent — ${err instanceof Error ? err.message : String(err)}`));
    },
    [session]
  );

  const handleClear = useCallback(() => session.clear(), [session]);

  const loadSequence = useCallback(
    (content: string, name: string, options: { fromRepository?: boolean; showTab?: boolean } = {}) => {
      setSequence(parseIni(content, name));
      setSequenceError('');
      setProgress(null);
      // Only a repository file can be reloaded by name on the next visit.
      saveLastSequenceName(options.fromRepository ? name : null);
      if (options.showTab ?? true) updateUi({ activeTab: 'sequence' });
    },
    [updateUi]
  );

  const pickSequence = useCallback(
    (name: string, showTab = true) => {
      getSequence(name).then(
        content => loadSequence(content, name, { fromRepository: true, showTab }),
        (err: unknown) => setSequenceError(err instanceof Error ? err.message : String(err))
      );
    },
    [loadSequence]
  );

  // Reload the last sequence picked from the repository, once, on startup.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current || bridge.sequences.length === 0) return;
    restoredRef.current = true;
    const last = loadLastSequenceName();
    if (!sequence && last && bridge.sequences.some(s => s.name === last)) pickSequence(last, false);
  }, [bridge.sequences, pickSequence, sequence]);

  const handleSaveIni = useCallback(async (): Promise<ExportDestination | null> => {
    if (!sequence) return null;
    const name = /\.ini$/i.test(sequence.fileName) ? sequence.fileName : `${sequence.fileName}.ini`;
    const destination = await saveExportFile(writeIni(sequence), name, 'QCOM sequence', '.ini');
    if (destination?.kind === 'picker') {
      setSequence(prev => (prev ? { ...prev, fileName: destination.fileName } : prev));
      void bridge.refreshSequences();
    }
    return destination;
  }, [bridge, sequence]);

  const handleRunToggle = useCallback(() => {
    if (runRef.current) {
      runRef.current.stop();
      return;
    }
    if (!sequence) return;
    if (!portOpen) {
      session.info('Cannot run the sequence — the port is closed');
      return;
    }
    const count = runnableRows(sequence).length;
    setExportBaseName(sequence.fileName.replace(/\.[^.]+$/, ''));
    session.info(`Run started — ${sequence.fileName} · ${count} command(s) × ${sequence.runTimes}`);
    const handle = startRun(sequence, session, setProgress);
    runRef.current = handle;
    void handle.done.then(final => {
      runRef.current = null;
      const counts = `✓ ${final.okCount}  ✗ ${final.errorCount}  ⏱ ${final.timeoutCount}`;
      const elapsed = formatDuration((final.finishedAt ?? Date.now()) - final.startedAt);
      if (final.state === 'done') session.info(`Run done in ${elapsed} — ${counts}`);
      else if (final.state === 'stopped') session.info(`Run stopped — ${counts}`);
      else session.info(`Run failed at command ${final.failedAt ?? final.index} — ${counts}`);
    });
  }, [portOpen, sequence, session]);

  // A run cannot outlive its port: closing it (or losing it) fails the run,
  // even between two commands.
  useEffect(() => {
    if (!portOpen) runRef.current?.abort('Port closed');
  }, [portOpen]);

  const handleExport = useCallback(
    async (kind: ExportKind): Promise<ExportResult | null> => {
      const { entries, exchanges } = session.getSnapshot();
      const base = exportBaseName ?? `atcom_${formatFileStamp(new Date())}`;
      if (kind === 'log') {
        const visible = entries.filter(e => ui.showEcho || !e.echo);
        const destination = await saveExportFile(formatLog(visible, { includeEcho: ui.showEcho }), `${base}_log.txt`);
        return { count: visible.length, destination };
      }
      const count = csimExchanges(exchanges).length;
      if (count === 0) return { count: 0, destination: null };
      if (kind === 'table') {
        return { count, destination: await saveExportFile(formatApduTable(exchanges), `${base}_Table.txt`) };
      }
      return { count, destination: await saveExportFile(formatMeCardTrace(exchanges), `${base}_MECARD.txt`) };
    },
    [exportBaseName, session, ui.showEcho]
  );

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
        <div className={`flex-1 min-w-0 ${activeTab === 'port' ? 'flex' : 'hidden'}`}>
          <ComPortView bridge={bridge} settings={portSettings} onSettingsChange={updatePortSettings} />
        </div>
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
          <SequenceView
            sequence={sequence}
            progress={progress}
            running={running}
            onChange={setSequence}
            onNew={() => {
              setSequence(emptySequence());
              setProgress(null);
            }}
            onClear={() => {
              setSequence(null);
              setProgress(null);
              saveLastSequenceName(null);
            }}
            onSave={handleSaveIni}
          />
        </div>
        <div className={`flex-1 min-w-0 ${activeTab === 'apdu' ? 'flex' : 'hidden'}`}>
          <ApduView exchanges={snapshot.exchanges} />
        </div>
        <ActionPanel
          bridge={bridge}
          sequence={sequence}
          onSequenceLoad={loadSequence}
          onSequencePick={pickSequence}
          sequenceError={sequenceError}
          progress={progress}
          running={running}
          canRun={canRun}
          onRunToggle={handleRunToggle}
          hasData={snapshot.entries.length > 0}
          onExport={handleExport}
        />
      </div>
    </div>
  );
}

export default App;
