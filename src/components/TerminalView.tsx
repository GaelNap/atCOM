/**
 * Terminal tab: the live log of everything sent to and received from the
 * modem (typed badges, timestamps, click-to-unfold rows in card-trace's grid
 * style) and the input bar to type AT commands. Replaces QCOM's log area and
 * "Input String / Send Command" box.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Send, Terminal, Trash2 } from 'lucide-react';
import type { LineEnding, LogEntry, LogKind, PortSettings, UiSettings } from '../types';
import type { PortState } from '../bridge/useAtBridge';
import { describeFinalResult } from '../at/responseParser';
import { hexToBytes, spacedHex } from '../utils/hex';
import { formatSerialSettings } from '../utils/portFormat';
import { EmptyState } from './EmptyState';
import { StatusDot, type DotTone } from './StatusDot';
import { Checkbox, FilterInput, GhostButton, HEADER_CELL, INPUT_CLASS } from './ui';
import { HISTORY_MAX } from '../utils/storage';

const TYPE_BADGES: Record<LogKind, string> = {
  TX: 'bg-[#0d1f33] text-[#93c5fd] border-[#1e3a5f]',
  RX: 'bg-[#0d2825] text-[#5eead4] border-[#1a4a42]',
  OK: 'bg-[#0d2818] text-[#4ade80] border-[#1a4028]',
  ERR: 'bg-[#2a0f12] text-[#f87171] border-[#452023]',
  URC: 'bg-[#241533] text-[#c4b5fd] border-[#3b2a5a]',
  INFO: 'bg-[#161a26] text-[#8b92a8] border-[#252a3a]',
};

const TEXT_COLORS: Record<LogKind, string> = {
  TX: 'text-[#5eead4]',
  RX: 'text-[#c8ccd8]',
  OK: 'text-[#4ade80]',
  ERR: 'text-[#f87171]',
  URC: 'text-[#c4b5fd]',
  INFO: 'italic text-[#8b92a8]',
};


interface TerminalViewProps {
  entries: LogEntry[];
  exchangeCount: number;
  portState: PortState;
  portPath: string;
  portSettings: PortSettings | null;
  portError: string;
  /** True while the Terminal tab is the visible one (keyboard shortcuts). */
  active: boolean;
  ui: UiSettings;
  onUiChange: (patch: Partial<UiSettings>) => void;
  history: string[];
  onHistoryChange: (history: string[]) => void;
  onSend: (text: string, options: { enter: boolean; hex: boolean }) => void;
  onClear: () => void;
}

export function TerminalView({
  entries,
  exchangeCount,
  portState,
  portPath,
  portSettings,
  portError,
  active,
  ui,
  onUiChange,
  history,
  onHistoryChange,
  onSend,
  onClear,
}: TerminalViewProps) {
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [input, setInput] = useState('');
  const [inputError, setInputError] = useState('');
  // Position in the history while browsing it with the arrow keys (-1 = draft).
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);

  const isOpen = portState === 'open';

  const toggleRow = (id: number) =>
    setExpanded(prev => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  // Row numbers count the displayed log, before the text filter.
  const numbered = useMemo(
    () =>
      entries
        .filter(e => ui.showEcho || !e.echo)
        .map((entry, i) => ({ entry, n: i + 1 })),
    [entries, ui.showEcho]
  );

  const filtered = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return numbered;
    return numbered.filter(
      ({ entry }) =>
        entry.text.toLowerCase().includes(needle) ||
        entry.kind.toLowerCase() === needle ||
        spacedHex(entry.hex).toLowerCase().includes(needle)
    );
  }, [numbered, filter]);

  useEffect(() => {
    if (ui.autoScroll && stickToBottomRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [filtered.length, ui.autoScroll, ui.hexView, ui.showTime]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottomRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 48;
  };

  // Ctrl+L clears the terminal, as in most terminal emulators.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        onClear();
        setExpanded(new Set());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, onClear]);

  const send = () => {
    const text = input.trim();
    // An empty line gets no final result code from a modem: nothing to send.
    if (!isOpen || !text) return;
    if (ui.sendHex) {
      try {
        hexToBytes(text);
      } catch (err) {
        setInputError(err instanceof Error ? err.message : String(err));
        return;
      }
    }
    setInputError('');
    onSend(text, { enter: ui.sendWithEnter, hex: ui.sendHex });
    if (text) {
      const next = [...history.filter(h => h !== text), text].slice(-HISTORY_MAX);
      onHistoryChange(next);
    }
    setInput('');
    setDraft('');
    setHistoryIndex(-1);
    stickToBottomRef.current = true;
  };

  const browseHistory = (direction: 1 | -1) => {
    if (history.length === 0) return;
    let index = historyIndex;
    if (index === -1) {
      if (direction === 1) return;
      setDraft(input);
      index = history.length;
    }
    index += direction;
    if (index >= history.length) {
      setHistoryIndex(-1);
      setInput(draft);
      return;
    }
    index = Math.max(0, index);
    setHistoryIndex(index);
    setInput(history[index]);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      send();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      browseHistory(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      browseHistory(1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setInput('');
      setInputError('');
      setHistoryIndex(-1);
    }
  };

  let statusTone: DotTone = 'idle';
  let statusText = 'Port closed';
  if (portState === 'open') {
    statusTone = 'live';
    statusText = `${portPath}${portSettings ? ` · ${formatSerialSettings(portSettings)}` : ''}`;
  } else if (portState === 'opening') {
    statusTone = 'pending';
    statusText = `Opening ${portPath}…`;
  } else if (portState === 'closing') {
    statusTone = 'pending';
    statusText = `Closing ${portPath}…`;
  } else if (portError) {
    statusTone = 'error';
    statusText = 'Error';
  }

  if (!isOpen && portState !== 'opening' && entries.length === 0) {
    return (
      <div className="flex-1 flex flex-col min-w-0">
        <EmptyState
          icon={Terminal}
          title="No port open"
          hint="Select a COM port and open it to start talking to the modem"
        />
        {portError && <p className="text-xs text-[#f87171] text-center pb-6 px-6">{portError}</p>}
      </div>
    );
  }

  const grid = ui.showTime ? 'grid-cols-[70px_120px_1fr]' : 'grid-cols-[70px_1fr]';

  return (
    <div className="flex-1 flex flex-col min-w-0 overflow-hidden" id="terminal-view">
      <div className="px-4 pt-4 pb-3 border-b border-[#1e2230]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Terminal className="w-4 h-4 text-[#3b82f6] shrink-0" />
            <span className="text-sm font-bold text-[#e4e6ed]">Terminal</span>
            <span className="flex items-center gap-1.5 text-xs text-[#8b92a8] min-w-0" data-testid="terminal-status">
              <StatusDot tone={statusTone} />
              <span className="truncate">{statusText}</span>
            </span>
          </div>
          <span className="text-xs text-[#4a5068]">
            {numbered.length} line(s) · {exchangeCount} command(s)
          </span>
          <FilterInput value={filter} onChange={setFilter} placeholder="Filter terminal…" />
          <div className="flex items-center gap-3">
            <Checkbox checked={ui.showTime} onChange={showTime => onUiChange({ showTime })} label="Show time" />
            <Checkbox
              checked={ui.showEcho}
              onChange={showEcho => onUiChange({ showEcho })}
              label="Show echo"
              title="Show the modem's echo of each command"
            />
            <Checkbox
              checked={ui.hexView}
              onChange={hexView => onUiChange({ hexView })}
              label="HEX"
              title="Show the bytes of every line instead of its text"
            />
            <Checkbox checked={ui.autoScroll} onChange={autoScroll => onUiChange({ autoScroll })} label="Auto-scroll" />
          </div>
          <GhostButton
            icon={Trash2}
            onClick={() => {
              onClear();
              setExpanded(new Set());
            }}
            title="Clear the terminal (Ctrl+L)"
          >
            Clear
          </GhostButton>
        </div>
        {portError && <p className="text-xs text-[#f87171] mt-2">{portError}</p>}
      </div>

      <div className={`grid ${grid} bg-[#161a26] border-b border-[#1e2230] shrink-0`}>
        <div className={HEADER_CELL}>Type</div>
        {ui.showTime && <div className={`${HEADER_CELL} border-l border-[#1e2230]`}>Timestamp</div>}
        <div className={`${HEADER_CELL} border-l border-[#1e2230]`}>{ui.hexView ? 'Bytes' : 'Text'}</div>
      </div>

      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-auto" data-testid="terminal-rows">
        {numbered.length === 0 && (
          <div className="flex items-center justify-center py-16 text-[#4a5068] text-sm">
            {isOpen ? 'Nothing received yet — type an AT command below.' : 'No data.'}
          </div>
        )}
        {filtered.map(({ entry, n }, idx) => {
          const isRowOpen = expanded.has(entry.id);
          const text = ui.hexView && entry.hex ? spacedHex(entry.hex) : entry.text;
          const meaning = entry.kind === 'ERR' ? describeFinalResult(entry.text) : '';
          return (
            <div
              key={entry.id}
              onClick={() => toggleRow(entry.id)}
              className={`grid ${grid} border-b border-[#171b27] transition-colors hover:bg-[#1a1e2c] cursor-pointer group ${
                idx % 2 === 0 ? 'bg-[#0d1019]' : 'bg-[#0f1320]'
              } ${isRowOpen ? 'bg-[#141926]' : ''}`}
            >
              <div className="px-3 py-1 flex items-center gap-1.5">
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-sm border tracking-wider ${TYPE_BADGES[entry.kind]}`}
                >
                  {entry.kind}
                </span>
              </div>
              {ui.showTime && (
                <div className="px-3 py-1 text-xs text-[#94a3b8] font-mono truncate border-l border-[#171b27]">
                  {entry.time}
                </div>
              )}
              <div
                className={`px-3 py-1 text-xs font-mono border-l border-[#171b27] flex items-start gap-2 min-w-0 ${TEXT_COLORS[entry.kind]} ${
                  entry.echo ? 'opacity-70' : ''
                }`}
                title={meaning ? `${entry.text} — ${meaning}` : undefined}
              >
                <span className="text-[#4a5068] text-[12px] shrink-0 not-italic opacity-0 group-hover:opacity-100 transition-opacity">
                  {String(n).padStart(3, '0')}
                </span>
                <span className={isRowOpen ? 'break-all whitespace-pre-wrap' : 'truncate whitespace-pre'}>
                  {text || ' '}
                  {meaning && isRowOpen && <span className="text-[#8b92a8] not-italic"> — {meaning}</span>}
                </span>
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && numbered.length > 0 && (
          <div className="flex items-center justify-center py-16 text-[#4a5068] text-sm">No line matches your filter</div>
        )}
      </div>

      <div className="border-t border-[#1e2230] p-3 shrink-0">
        <div className="flex items-center gap-3">
          <input
            type="text"
            value={input}
            onChange={e => {
              setInput(e.target.value);
              setInputError('');
            }}
            onKeyDown={handleKeyDown}
            disabled={!isOpen}
            placeholder={isOpen ? (ui.sendHex ? 'Hex bytes, e.g. 41 54 0D…' : 'AT command…') : 'Open a port to send commands'}
            spellCheck={false}
            autoComplete="off"
            aria-label="AT command"
            className={`flex-1 min-w-0 px-3 py-2 font-mono ${INPUT_CLASS}`}
          />
          <Checkbox
            checked={ui.sendWithEnter}
            onChange={sendWithEnter => onUiChange({ sendWithEnter })}
            label="Send with Enter"
            title="Append a carriage return (the modem's line ending) after the command"
          />
          <select
            value={ui.lineEnding}
            onChange={e => onUiChange({ lineEnding: e.target.value as LineEnding })}
            disabled={!ui.sendWithEnter}
            title="Line ending appended by Send with Enter (and by sequence rows with Enter)"
            aria-label="Line ending"
            className="px-2 py-1 bg-[#161a26] border border-[#252a3a] rounded-lg text-[11px] text-[#8b92a8] font-mono focus:outline-hidden focus:border-[#3b82f6] disabled:opacity-40"
          >
            <option value="cr">CR</option>
            <option value="crlf">CRLF</option>
            <option value="lf">LF</option>
          </select>
          <Checkbox
            checked={ui.sendHex}
            onChange={sendHex => onUiChange({ sendHex })}
            label="HEX"
            title="The input is hex bytes, written raw"
          />
          <button
            onClick={send}
            disabled={!isOpen}
            className="flex items-center gap-2 py-2 px-4 bg-[#3b82f6] hover:bg-[#2563eb] text-white text-sm font-medium rounded-xl transition-all duration-200 active:scale-[0.97] shadow-lg shadow-[#3b82f6]/20 disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100 disabled:hover:bg-[#3b82f6] shrink-0"
          >
            <Send className="w-4 h-4" />
            Send
          </button>
        </div>
        {inputError && <p className="text-xs text-[#f87171] mt-2">{inputError}</p>}
      </div>
    </div>
  );
}
