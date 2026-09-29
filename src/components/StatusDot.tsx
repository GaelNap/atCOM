/**
 * Small colored status dot, copied from card-trace's LiveTraceViewer:
 * green pulsing = open / streaming, amber pulsing = connecting,
 * red = error, grey = idle.
 */
export type DotTone = 'live' | 'pending' | 'error' | 'idle';

const DOT_CLASSES: Record<DotTone, string> = {
  live: 'bg-[#4ade80] animate-pulse',
  pending: 'bg-[#fbbf24] animate-pulse',
  error: 'bg-[#f87171]',
  idle: 'bg-[#4a5068]',
};

export function StatusDot({ tone }: { tone: DotTone }) {
  return <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${DOT_CLASSES[tone]}`} />;
}
