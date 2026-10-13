/**
 * Sequence tab: the loaded QCOM command list as an editable table (enable,
 * command, HEX, Enter, delay) with each row's run status and last answer —
 * QCOM's "Command List" box without its fixed 29 rows. The row being executed
 * is highlighted and kept in view while a sequence runs.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ListChecks, Plus, Save, Trash2, X } from 'lucide-react';
import type { ExportDestination, RowStatus, RunProgress, Sequence, SequenceRow } from '../types';
import { EmptyState } from './EmptyState';
import { Checkbox, FilterInput, GhostButton, HEADER_CELL } from './ui';

const STATUS_BADGES: Record<RowStatus, { label: string; className: string }> = {
  idle: { label: '—', className: 'bg-[#161a26] text-[#4a5068] border-[#252a3a]' },
  sent: { label: 'SENT', className: 'bg-[#0d1f33] text-[#93c5fd] border-[#1e3a5f]' },
  ok: { label: 'OK', className: 'bg-[#0d2818] text-[#4ade80] border-[#1a4028]' },
  error: { label: 'ERR', className: 'bg-[#2a0f12] text-[#f87171] border-[#452023]' },
  timeout: { label: 'TIMEOUT', className: 'bg-[#281d0d] text-[#fbbf24] border-[#40300a]' },
  skip: { label: 'SKIP', className: 'bg-[#161a26] text-[#6b7290] border-[#252a3a]' },
};

const GRID = 'grid-cols-[40px_44px_1fr_64px_64px_96px_120px_1fr]';

const SMALL_INPUT =
  'w-20 px-2 py-1.5 bg-[#161a26] border border-[#252a3a] rounded-lg text-xs text-[#c8ccd8] font-mono placeholder-[#3a4058] focus:outline-hidden focus:border-[#3b82f6] disabled:opacity-50';

const CELL_INPUT =
  'w-full px-2 py-0.5 bg-transparent border border-transparent rounded-sm text-xs font-mono placeholder-[#3a4058] hover:border-[#252a3a] focus:bg-[#161a26] focus:border-[#3b82f6] focus:outline-hidden disabled:hover:border-transparent';

interface SequenceViewProps {
  sequence: Sequence | null;
  progress: RunProgress | null;
  running: boolean;
  onChange: (sequence: Sequence) => void;
  onNew: () => void;
  onClear: () => void;
  onSave?: () => Promise<ExportDestination | null>;
}

/** Command tooltip: its name and the optional per-row keys of the INI. */
function rowTooltip(row: SequenceRow): string {
  return [
    row.name || row.command,
    row.timeoutMs !== null ? `timeout ${row.timeoutMs} ms` : '',
    row.expect ? `expect /${row.expect}/` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Parses a number input: '' gives null, anything else a non-negative integer. */
function parseOptionalMs(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Math.floor(Number(trimmed));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function ToolbarNumber({
  label,
  value,
  onChange,
  min,
  disabled,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  disabled: boolean;
}) {
  // The field keeps what is typed (even empty) and commits valid numbers only,
  // so it can be cleared and retyped; leaving it restores the committed value.
  const [draft, setDraft] = useState(String(value));
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setDraft(String(value));
  }
  return (
    <label className="flex items-center gap-1.5 text-[11px] text-[#8b92a8]">
      {label}
      <input
        type="number"
        min={min}
        value={draft}
        disabled={disabled}
        onChange={e => {
          setDraft(e.target.value);
          const trimmed = e.target.value.trim();
          const n = Math.floor(Number(trimmed));
          if (trimmed !== '' && Number.isFinite(n) && n >= min) {
            setLastValue(n);
            onChange(n);
          }
        }}
        onBlur={() => setDraft(String(value))}
        className={SMALL_INPUT}
      />
    </label>
  );
}

export function SequenceView({ sequence, progress, running, onChange, onNew, onClear, onSave }: SequenceViewProps) {
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const rowRefs = useRef(new Map<number, HTMLDivElement>());

  const currentRowId = running ? (progress?.currentRowId ?? null) : null;

  useEffect(() => {
    if (currentRowId === null) return;
    rowRefs.current.get(currentRowId)?.scrollIntoView({ block: 'nearest' });
  }, [currentRowId]);

  const rows = useMemo(() => sequence?.rows ?? [], [sequence]);
  const filtered = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(
      r =>
        r.command.toLowerCase().includes(needle) ||
        r.name.toLowerCase().includes(needle) ||
        (progress?.rowResponse[r.id] ?? '').toLowerCase().includes(needle)
    );
  }, [rows, filter, progress]);

  if (!sequence) {
    return (
      <EmptyState icon={ListChecks} title="No sequence loaded" hint="Load a QCOM .ini file or pick one from the repository">
        <GhostButton icon={Plus} onClick={onNew}>
          Start an empty sequence
        </GhostButton>
      </EmptyState>
    );
  }

  const update = (patch: Partial<Sequence>) => onChange({ ...sequence, ...patch });
  const updateRow = (id: number, patch: Partial<SequenceRow>) =>
    update({ rows: sequence.rows.map(r => (r.id === id ? { ...r, ...patch } : r)) });
  const removeRow = (id: number) => update({ rows: sequence.rows.filter(r => r.id !== id) });
  const addRow = () => {
    const id = sequence.rows.reduce((m, r) => Math.max(m, r.id), -1) + 1;
    const section = sequence.rows.reduce((m, r) => Math.max(m, r.section), 0) + 1;
    update({
      rows: [
        ...sequence.rows,
        { id, section, enabled: true, command: '', delayMs: null, hex: false, enter: true, timeoutMs: null, name: '', expect: '' },
      ],
    });
  };

  const handleSave = async () => {
    if (!onSave) return;
    try {
      const destination = await onSave();
      if (!destination) setSaveMessage({ ok: false, text: 'Save cancelled — nothing written.' });
      else if (destination.kind === 'picker') setSaveMessage({ ok: true, text: `Saved as ${destination.fileName}` });
      else setSaveMessage({ ok: true, text: `${destination.fileName} sent to your browser downloads` });
    } catch (err) {
      setSaveMessage({ ok: false, text: `Save failed — ${err instanceof Error ? err.message : String(err)}` });
    }
  };

  const enabledCount = rows.filter(r => r.enabled).length;
  const allEnabled = rows.length > 0 && enabledCount === rows.length;

  const toggleExpanded = (id: number) =>
    setExpanded(prev => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="flex-1 flex flex-col min-w-0 overflow-hidden" id="sequence-view">
      <div className="px-4 pt-4 pb-3 border-b border-[#1e2230]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-[#3b82f6]" />
            <span className="text-sm font-bold text-[#e4e6ed]">Sequence</span>
          </div>
          <span className="px-2.5 py-1 bg-[#161a26] rounded-lg border border-[#252a3a] text-xs max-w-[280px] truncate" title={sequence.fileName}>
            <span className="text-[#6b7290]">File </span>
            <span className="font-mono text-[#c8ccd8]">{sequence.fileName}</span>
          </span>
          <span className="text-xs text-[#4a5068]">
            {rows.length} command(s) · {enabledCount} enabled
          </span>
          <Checkbox
            checked={allEnabled}
            onChange={enabled => update({ rows: sequence.rows.map(r => ({ ...r, enabled })) })}
            label="Select all"
            disabled={running || rows.length === 0}
          />
          <ToolbarNumber label="Run times" value={sequence.runTimes} min={1} disabled={running} onChange={runTimes => update({ runTimes })} />
          <ToolbarNumber
            label="Default delay (ms)"
            value={sequence.defaultDelayMs}
            min={0}
            disabled={running}
            onChange={defaultDelayMs => update({ defaultDelayMs })}
          />
          <ToolbarNumber
            label="Timeout (ms)"
            value={sequence.defaultTimeoutMs}
            min={1}
            disabled={running}
            onChange={defaultTimeoutMs => update({ defaultTimeoutMs })}
          />
          <Checkbox
            checked={sequence.stopOnError}
            onChange={stopOnError => update({ stopOnError })}
            label="Stop on error"
            disabled={running}
            title="Stop the run at the first error or timeout"
          />
          <GhostButton icon={Plus} onClick={addRow} disabled={running} title="Add a command at the end of the list">
            Add
          </GhostButton>
          {onSave && (
            <GhostButton icon={Save} onClick={() => void handleSave()} disabled={rows.length === 0} title="Save the list as a QCOM-compatible .ini">
              Save .ini
            </GhostButton>
          )}
          <GhostButton icon={Trash2} onClick={onClear} disabled={running} title="Unload the sequence">
            Clear
          </GhostButton>
          <FilterInput value={filter} onChange={setFilter} placeholder="Filter commands…" />
        </div>
        {saveMessage && (
          <p className={`text-xs mt-2 ${saveMessage.ok ? 'text-[#6ee7b7]' : 'text-[#fcd34d]'}`} data-testid="save-message">
            {saveMessage.text}
          </p>
        )}
      </div>

      <div className={`grid ${GRID} bg-[#161a26] border-b border-[#1e2230] shrink-0`}>
        <div className={`${HEADER_CELL} px-3`} title="Enabled">
          <span className="sr-only">Enabled</span>
        </div>
        <div className={`${HEADER_CELL} px-2 border-l border-[#1e2230]`}>#</div>
        <div className={`${HEADER_CELL} border-l border-[#1e2230]`}>Command</div>
        <div className={`${HEADER_CELL} px-2 border-l border-[#1e2230] text-center`}>HEX</div>
        <div className={`${HEADER_CELL} px-2 border-l border-[#1e2230] text-center`}>Enter</div>
        <div className={`${HEADER_CELL} px-2 border-l border-[#1e2230]`}>Delay</div>
        <div className={`${HEADER_CELL} border-l border-[#1e2230]`}>Status</div>
        <div className={`${HEADER_CELL} border-l border-[#1e2230]`}>Response</div>
      </div>

      <div className="flex-1 overflow-auto" data-testid="sequence-rows">
        {rows.length === 0 && (
          <div className="flex items-center justify-center py-16 text-[#4a5068] text-sm">
            No command found — expected a QCOM .ini sequence. Use Add to type commands.
          </div>
        )}
        {filtered.map((row, idx) => {
          const status = progress?.rowStatus[row.id] ?? 'idle';
          const badge = STATUS_BADGES[status];
          const response = progress?.rowResponse[row.id] ?? '';
          const isCurrent = row.id === currentRowId;
          const isOpen = expanded.has(row.id);
          return (
            <div
              key={row.id}
              ref={el => {
                if (el) rowRefs.current.set(row.id, el);
                else rowRefs.current.delete(row.id);
              }}
              data-row-status={status}
              className={`grid ${GRID} items-center border-b border-[#171b27] border-l-2 transition-colors hover:bg-[#1a1e2c] group ${
                isCurrent ? 'bg-[#141926] border-l-[#8b5cf6]' : `border-l-transparent ${idx % 2 === 0 ? 'bg-[#0d1019]' : 'bg-[#0f1320]'}`
              } ${row.enabled ? '' : 'opacity-60'}`}
            >
              <div className="px-3 py-1 flex items-center">
                <input
                  type="checkbox"
                  checked={row.enabled}
                  disabled={running}
                  onChange={e => updateRow(row.id, { enabled: e.target.checked })}
                  className="accent-[#3b82f6]"
                  aria-label={`Enable command ${row.section}`}
                />
              </div>
              <div className="px-2 py-1 text-[12px] font-mono text-[#4a5068] border-l border-[#171b27] flex items-center gap-1 h-full">
                <span className="group-hover:hidden">{row.section}</span>
                <button
                  onClick={() => removeRow(row.id)}
                  disabled={running}
                  title="Remove this command"
                  className="hidden group-hover:block p-0.5 rounded-sm hover:bg-[#252a3a] text-[#6b7290] hover:text-[#f87171] disabled:opacity-40"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              <div className="px-2 py-0.5 border-l border-[#171b27] min-w-0">
                <input
                  type="text"
                  value={row.command}
                  disabled={running}
                  onChange={e => updateRow(row.id, { command: e.target.value })}
                  title={rowTooltip(row)}
                  placeholder="AT command…"
                  spellCheck={false}
                  className={`${CELL_INPUT} text-[#5eead4]`}
                />
              </div>
              <div className="px-2 py-1 border-l border-[#171b27] flex justify-center">
                <input
                  type="checkbox"
                  checked={row.hex}
                  disabled={running}
                  onChange={e => updateRow(row.id, { hex: e.target.checked })}
                  className="accent-[#3b82f6]"
                  aria-label={`HEX for command ${row.section}`}
                />
              </div>
              <div className="px-2 py-1 border-l border-[#171b27] flex justify-center">
                <input
                  type="checkbox"
                  checked={row.enter}
                  disabled={running}
                  onChange={e => updateRow(row.id, { enter: e.target.checked })}
                  className="accent-[#3b82f6]"
                  aria-label={`Enter for command ${row.section}`}
                />
              </div>
              <div className="px-1.5 py-0.5 border-l border-[#171b27]">
                <input
                  type="text"
                  inputMode="numeric"
                  value={row.delayMs ?? ''}
                  disabled={running}
                  onChange={e => updateRow(row.id, { delayMs: parseOptionalMs(e.target.value) })}
                  placeholder={String(sequence.defaultDelayMs)}
                  title="Delay after this command (ms); empty = default delay"
                  className={`${CELL_INPUT} text-[#c8ccd8]`}
                />
              </div>
              <div className="px-4 py-1 border-l border-[#171b27]">
                <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-sm border tracking-wider ${badge.className}`}>
                  {badge.label}
                </span>
              </div>
              <div
                onClick={() => response && toggleExpanded(row.id)}
                className={`px-4 py-1 text-xs font-mono text-[#fbbf24] border-l border-[#171b27] min-w-0 ${response ? 'cursor-pointer' : ''}`}
                title={response}
              >
                <div className={isOpen ? 'break-all' : 'truncate'}>{response || ' '}</div>
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && rows.length > 0 && (
          <div className="flex items-center justify-center py-16 text-[#4a5068] text-sm">No command matches your filter</div>
        )}
      </div>
    </div>
  );
}
