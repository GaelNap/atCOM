/**
 * Export part of the ActionPanel: the three exports of the session (log,
 * APDU table, ME/CARD trace) with card-trace's result cards.
 */
import { useState } from 'react';
import { Download, FileCode2, Table } from 'lucide-react';
import type { ExportResult } from '../types';
import { ResultCard, SavedTo } from './ResultCard';
import { BTN_SECONDARY } from './ui';

type ExportKind = 'log' | 'table' | 'mecard';

const EXPORTS: { kind: ExportKind; label: string; icon: typeof Download; title: string; unit: string }[] = [
  { kind: 'log', label: 'Export log', icon: Download, title: 'Log Export', unit: 'lines exported to text file' },
  { kind: 'table', label: 'Export APDU table', icon: Table, title: 'Table Export', unit: 'APDU exchanges exported to text file' },
  { kind: 'mecard', label: 'Export ME/CARD trace', icon: FileCode2, title: 'ME/CARD Export', unit: 'APDU exchanges exported — open the file in card-trace' },
];

interface ExportButtonsProps {
  hasData: boolean;
  onExport: (kind: ExportKind) => Promise<ExportResult | null>;
}

export type { ExportKind };

export function ExportButtons({ hasData, onExport }: ExportButtonsProps) {
  const [results, setResults] = useState<Partial<Record<ExportKind, ExportResult>>>({});
  const [busy, setBusy] = useState<ExportKind | null>(null);

  const run = async (kind: ExportKind) => {
    setBusy(kind);
    try {
      const result = await onExport(kind);
      setResults(prev => ({ ...prev, [kind]: result ?? undefined }));
    } finally {
      setBusy(null);
    }
  };

  const dismiss = (kind: ExportKind) =>
    setResults(prev => {
      const next = { ...prev };
      delete next[kind];
      return next;
    });

  const shown = EXPORTS.filter(e => results[e.kind]);

  return (
    <>
      <div className="px-4 pb-4 flex flex-col gap-3">
        {EXPORTS.map(({ kind, label, icon: Icon }) => (
          <button key={kind} onClick={() => void run(kind)} disabled={!hasData || busy !== null} className={BTN_SECONDARY}>
            <Icon className="w-[18px] h-[18px]" />
            {busy === kind ? 'Exporting...' : label}
          </button>
        ))}
      </div>

      {shown.length > 0 && (
        <div className="mx-4 mb-4 space-y-2" data-testid="export-results">
          {shown.map(({ kind, title, unit }) => {
            const result = results[kind]!;
            return result.count > 0 ? (
              <ResultCard key={kind} title={title} tone="success" onClose={() => dismiss(kind)}>
                <div className="space-y-0.5">
                  <p className="text-xs text-[#6ee7b7] pl-6">
                    {result.count} {unit}
                  </p>
                  <SavedTo destination={result.destination} />
                </div>
              </ResultCard>
            ) : (
              <ResultCard key={kind} title={title} tone="warning" onClose={() => dismiss(kind)}>
                <p className="text-xs text-[#fcd34d] pl-6">No AT+CSIM exchange in this session — nothing to export</p>
              </ResultCard>
            );
          })}
        </div>
      )}
    </>
  );
}
