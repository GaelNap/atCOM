/**
 * Sequence part of the ActionPanel: load a QCOM .ini (file picker or one of
 * the files the bridge serves), the loaded-file card, the single Run / Stop
 * button and the run progress card.
 */
import { useRef } from 'react';
import { Activity, AlertCircle, FileCode2, Play, Square, Upload } from 'lucide-react';
import type { SequenceFileInfo } from '../bridge/bridgeClient';
import type { RunProgress, Sequence } from '../types';
import { runnableRows } from '../sequence/runner';
import { formatDuration } from '../utils/time';
import { BTN_PURPLE, BTN_RED, BTN_SECONDARY, FieldLabel, SELECT_CLASS } from './ui';

interface SequenceControlsProps {
  sequence: Sequence | null;
  repositorySequences: SequenceFileInfo[];
  onLoad: (content: string, name: string) => void;
  onPick: (name: string) => void;
  loadError: string;
  progress: RunProgress | null;
  running: boolean;
  canRun: boolean;
  onRunToggle: () => void;
}

export function SequenceControls({
  sequence,
  repositorySequences,
  onLoad,
  onPick,
  loadError,
  progress,
  running,
  canRun,
  onRunToggle,
}: SequenceControlsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Same flow as card-trace's handleFileSelect: File System Access picker,
  // falling back to a plain file input.
  const handleFileSelect = async () => {
    if ('showOpenFilePicker' in window) {
      try {
        const [handle] = await (window as Window).showOpenFilePicker({
          id: 'atcom-sequences',
          types: [{ description: 'QCOM sequences (.ini)', accept: { 'text/plain': ['.ini'] } }],
        });
        const file = await handle.getFile();
        onLoad(await file.text(), file.name);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        console.warn('showOpenFilePicker failed, falling back to input:', err);
      }
    }
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => onLoad(String(ev.target?.result ?? ''), file.name);
    reader.readAsText(file);
    e.target.value = '';
  };

  const enabled = sequence ? runnableRows(sequence).length : 0;
  const inRepository = !!sequence && repositorySequences.some(s => s.name === sequence.fileName);

  return (
    <div className="px-4 pb-4 flex flex-col gap-3">
      <input ref={fileInputRef} type="file" accept=".ini" className="hidden" onChange={handleFileChange} />

      <button onClick={handleFileSelect} disabled={running} className={BTN_SECONDARY}>
        <Upload className="w-[18px] h-[18px]" />
        Load sequence (.ini)
      </button>

      {repositorySequences.length > 0 && (
        <div>
          <FieldLabel>Sequences in the repository</FieldLabel>
          <select
            value={inRepository ? sequence!.fileName : ''}
            onChange={e => e.target.value && onPick(e.target.value)}
            disabled={running}
            className={SELECT_CLASS}
            aria-label="Sequences in the repository"
          >
            <option value="">Pick a sequence…</option>
            {repositorySequences.map(s => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {loadError && <p className="text-xs text-[#f87171]">{loadError}</p>}

      {sequence && (
        <div className="p-4 bg-[#1a1f2e] rounded-xl border border-[#252a3a]">
          <div className="flex items-center gap-2 mb-2.5">
            <FileCode2 className="w-4 h-4 text-[#3b82f6]" />
            <span className="text-xs text-[#6b7290] font-medium">Loaded sequence</span>
          </div>
          <p className="text-sm text-[#c8ccd8] break-all font-medium">{sequence.fileName}</p>
          <div className="flex items-center gap-1.5 mt-2.5 pt-2.5 border-t border-[#252a3a]">
            {sequence.rows.length > 0 ? (
              <>
                <Activity className="w-3.5 h-3.5 text-[#5eead4] shrink-0" />
                <span className="text-xs text-[#5eead4] font-medium">
                  {sequence.rows.length} commands · {enabled} enabled · run ×{sequence.runTimes}
                </span>
              </>
            ) : (
              <>
                <AlertCircle className="w-3.5 h-3.5 text-[#fbbf24] shrink-0" />
                <span className="text-xs text-[#fbbf24] font-medium">No command found — expected a QCOM .ini sequence</span>
              </>
            )}
          </div>
        </div>
      )}

      <button onClick={onRunToggle} disabled={!running && !canRun} className={running ? BTN_RED : BTN_PURPLE}>
        {running ? (
          <>
            <Square className="w-[18px] h-[18px]" />
            {progress?.state === 'stopping' ? 'Stopping…' : 'Stop sequence'}
          </>
        ) : (
          <>
            <Play className="w-[18px] h-[18px]" />
            Run sequence
          </>
        )}
      </button>

      {progress && <ProgressCard progress={progress} />}
    </div>
  );
}

function ProgressCard({ progress }: { progress: RunProgress }) {
  const total = progress.total * progress.runTimes;
  const finished = progress.okCount + progress.errorCount + progress.timeoutCount;
  const fraction = progress.state === 'done' ? 1 : total > 0 ? Math.min(1, finished / total) : 0;
  const elapsed = (progress.finishedAt ?? Date.now()) - progress.startedAt;

  return (
    <div className="p-3 rounded-xl border text-xs bg-[#1a1f2e] border-[#252a3a] text-[#8b92a8]" data-testid="run-progress">
      <p>
        Run {progress.run}/{progress.runTimes} · command {progress.index}/{progress.total}
      </p>
      {progress.currentCommand && (
        <p className="font-mono text-[#5eead4] truncate mt-1" title={progress.currentCommand}>
          {progress.currentCommand}
        </p>
      )}
      <div className="h-1 bg-[#252a3a] rounded-full mt-2 overflow-hidden">
        <div className="h-full bg-[#8b5cf6] transition-all duration-200" style={{ width: `${fraction * 100}%` }} />
      </div>
      <p className="mt-2 flex items-center gap-3 font-mono">
        <span className="text-[#4ade80]" title="OK">✓ {progress.okCount}</span>
        <span className="text-[#f87171]" title="Errors">✗ {progress.errorCount}</span>
        <span className="text-[#fbbf24]" title="Timeouts">⏱ {progress.timeoutCount}</span>
      </p>
      {progress.state === 'done' && <p className="mt-2 text-[#4ade80] font-medium">Done in {formatDuration(elapsed)}</p>}
      {progress.state === 'stopping' && <p className="mt-2 text-[#fbbf24] font-medium">Stopping…</p>}
      {progress.state === 'stopped' && <p className="mt-2 text-[#fbbf24] font-medium">Stopped</p>}
      {progress.state === 'failed' && (
        <p className="mt-2 text-[#f87171] font-medium">Failed at command {progress.failedAt ?? progress.index}</p>
      )}
    </div>
  );
}
