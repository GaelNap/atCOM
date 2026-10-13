/**
 * APDU exchanges tab: every AT+CSIM command of the session shown as an APDU
 * exchange — instruction, command, response and status word — in the layout
 * of card-trace's FileViewer, so a modem session reads like a card trace.
 */
import { useMemo, useState } from 'react';
import { FileText } from 'lucide-react';
import type { AtExchange, SwTone } from '../types';
import { describeApduHeader } from '../at/csim';
import { describeFinalResult } from '../at/responseParser';
import { csimExchanges } from '../utils/exporters';
import { CopyButton } from './CopyButton';
import { EmptyState } from './EmptyState';
import { FilterInput, HEADER_CELL } from './ui';

const GRID = 'grid-cols-[300px_120px_1fr_1fr_150px]';

const SW_COLORS: Record<SwTone, string> = {
  success: 'text-[#4ade80]',
  info: 'text-[#fbbf24]',
  warning: 'text-[#fbbf24]',
  error: 'text-[#f87171]',
};

/** Text of the SW cell: "9000 OK", otherwise the bare status word (meaning on hover). */
function swLabel(sw: string): string {
  return sw === '9000' ? '9000 OK' : sw || '\u2014';
}

interface ApduViewProps {
  exchanges: AtExchange[];
}

export function ApduView({ exchanges }: ApduViewProps) {
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const items = useMemo(() => csimExchanges(exchanges), [exchanges]);
  const position = useMemo(() => new Map(items.map((ex, i) => [ex.id, i + 1])), [items]);
  const filtered = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return items;
    return items.filter(ex => {
      const { command, response } = ex.csim!;
      return (
        command.instructionName.toLowerCase().includes(needle) ||
        command.hex.toLowerCase().includes(needle) ||
        (response?.hex ?? '').toLowerCase().includes(needle) ||
        (response?.swMeaning ?? '').toLowerCase().includes(needle)
      );
    });
  }, [items, filter]);

  const toggleRow = (id: number) =>
    setExpanded(prev => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  if (items.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="No AT+CSIM exchange yet"
        hint="AT+CSIM commands and their responses appear here as APDU exchanges"
      />
    );
  }

  return (
    <div className="flex-1 flex flex-col min-w-0 overflow-hidden" id="apdu-view">
      <div className="px-4 pt-4 pb-3 border-b border-[#1e2230]">
        <FilterInput value={filter} onChange={setFilter} placeholder="Filter APDU exchanges…" />
        <p className="text-xs text-[#4a5068] mt-2">
          {filtered.length} of {items.length} exchange(s) · AT+CSIM · click a line to unfold it
        </p>
      </div>

      <div className={`grid ${GRID} bg-[#161a26] border-b border-[#1e2230] shrink-0`}>
        <div className={HEADER_CELL}>ETSI Instruction</div>
        <div className={`${HEADER_CELL} border-l border-[#1e2230]`}>Timestamp</div>
        <div className={`${HEADER_CELL} border-l border-[#1e2230]`}>APDU Command</div>
        <div className={`${HEADER_CELL} border-l border-[#1e2230]`}>APDU Response</div>
        <div className={`${HEADER_CELL} border-l border-[#1e2230]`}>SW</div>
      </div>

      <div className="flex-1 overflow-auto" data-testid="apdu-rows">
        {filtered.map((ex, idx) => {
          const { command, response } = ex.csim!;
          const isOpen = expanded.has(ex.id);
          const cell = isOpen ? 'break-all' : 'truncate';
          const pending = ex.status === 'pending';
          const finalMeaning = describeFinalResult(ex.final);
          const noResponseText = pending
            ? 'Waiting for the modem…'
            : `Modem answered ${ex.final || 'nothing'}${finalMeaning ? ` — ${finalMeaning}` : ''}`;
          return (
            <div
              key={ex.id}
              onClick={() => toggleRow(ex.id)}
              className={`grid ${GRID} border-b border-[#171b27] transition-colors hover:bg-[#1a1e2c] cursor-pointer group ${
                idx % 2 === 0 ? 'bg-[#0d1019]' : 'bg-[#0f1320]'
              } ${isOpen ? 'bg-[#141926]' : ''}`}
            >
              <div className="px-4 py-1 text-xs text-[#c0c4d4] flex items-start gap-2 min-w-0" title={command.instructionName}>
                <span className="text-[#4a5068] text-[12px] font-mono shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                  {String(position.get(ex.id) ?? 0).padStart(3, '0')}
                </span>
                <span className={isOpen ? 'wrap-break-word' : 'truncate'}>{command.instructionName}</span>
                {!command.lengthOk && (
                  <span
                    className="text-[10px] font-semibold px-1.5 py-0.5 rounded-sm border tracking-wider bg-[#281d0d] text-[#fbbf24] border-[#40300a] shrink-0"
                    title={
                      command.hex.length % 2
                        ? `Odd number of hex digits (${command.hex.length}) — not a whole APDU`
                        : `AT+CSIM length ${command.declaredLength} does not match the ${command.hex.length} hex digits sent`
                    }
                  >
                    LEN
                  </span>
                )}
              </div>
              <div className="px-4 py-1 text-xs text-[#94a3b8] font-mono truncate border-l border-[#171b27]" title={ex.sentTime}>
                {ex.sentTime}
              </div>
              <div className="px-4 py-1 text-xs text-[#5eead4] font-mono border-l border-[#171b27] min-w-0" title={command.hex}>
                <div className="flex items-start gap-1 min-w-0">
                  <span className={cell}>{command.hex || '—'}</span>
                  <CopyButton text={command.hex} />
                </div>
                {isOpen && <p className="text-[11px] text-[#8b92a8] mt-1 wrap-break-word">{describeApduHeader(command)}</p>}
              </div>
              <div
                className="px-4 py-1 text-xs text-[#fbbf24] font-mono border-l border-[#171b27] min-w-0"
                title={response?.hex ?? noResponseText}
              >
                <div className="flex items-start gap-1 min-w-0">
                  <span className={cell}>{response?.hex || (pending ? '…' : '—')}</span>
                  <CopyButton text={response?.hex ?? ''} />
                </div>
                {isOpen && (
                  <p className="text-[11px] text-[#8b92a8] mt-1 wrap-break-word">
                    {response
                      ? `Data ${response.data || '—'} · SW ${response.sw || '—'}${response.lengthOk ? '' : ` · announced length ${response.declaredLength}`}`
                      : noResponseText}
                  </p>
                )}
              </div>
              <div
                className={`px-4 py-1 text-xs font-mono border-l border-[#171b27] min-w-0 ${response ? SW_COLORS[response.swTone] : 'text-[#4a5068]'}`}
                title={response ? `${response.sw} — ${response.swMeaning}` : noResponseText}
                data-sw={response?.sw ?? ''}
              >
                <div className="truncate">{response ? swLabel(response.sw) : '—'}</div>
                {isOpen && response && <p className="text-[11px] text-[#8b92a8] mt-1 wrap-break-word font-sans">{response.swMeaning}</p>}
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="flex items-center justify-center py-16 text-[#4a5068] text-sm">No exchange matches your filter</div>
        )}
      </div>
    </div>
  );
}
