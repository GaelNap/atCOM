/**
 * Export feedback, copied from card-trace's ActionPanel: a dismissable result
 * card (success green / warning amber) and the line saying where the file went.
 */
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ExportDestination } from '../types';

export function ResultCard({
  title,
  tone,
  onClose,
  children,
}: {
  title: string;
  tone: 'success' | 'warning';
  onClose: () => void;
  children: ReactNode;
}) {
  const isSuccess = tone === 'success';
  const Icon = isSuccess ? CheckCircle2 : AlertCircle;
  return (
    <div
      className={`relative p-3.5 rounded-xl border ${
        isSuccess ? 'bg-[#0d2818] border-[#1a4028]' : 'bg-[#281d0d] border-[#40300a]'
      }`}
    >
      <button
        onClick={onClose}
        title="Dismiss"
        className={`absolute top-2 right-2 p-1 rounded-sm transition-colors ${
          isSuccess ? 'text-[#4ade80]/60 hover:text-[#4ade80] hover:bg-[#134029]' : 'text-[#fbbf24]/60 hover:text-[#fbbf24] hover:bg-[#3d2c0c]'
        }`}
      >
        <X className="w-3.5 h-3.5" />
      </button>
      <div className="flex items-center gap-2 mb-1.5">
        <Icon className={`w-4 h-4 ${isSuccess ? 'text-[#4ade80]' : 'text-[#fbbf24]'}`} />
        <span className={`text-xs font-semibold ${isSuccess ? 'text-[#4ade80]' : 'text-[#fbbf24]'}`}>{title}</span>
      </div>
      {children}
    </div>
  );
}

export function SavedTo({ destination }: { destination: ExportDestination | null }) {
  if (!destination) {
    return <p className="text-xs text-[#fcd34d] pl-6">Save cancelled — nothing written.</p>;
  }
  if (destination.kind === 'picker') {
    return <p className="text-xs text-[#6ee7b7] pl-6 break-all">Saved as {destination.fileName}</p>;
  }
  return (
    <p className="text-xs text-[#fcd34d] pl-6 break-all">
      {destination.fileName} sent to your browser downloads — this browser has no save dialog.
    </p>
  );
}
