/**
 * Time formatting shared by the terminal, the APDU table and the exports, so
 * every timestamp in atCOM reads the same way card-trace's live trace does.
 */

/** hh:mm:ss.mmm — copied from card-trace's formatLiveTime (src/live/simtraceParser.ts). */
export function formatLiveTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

/** Epoch milliseconds to hh:mm:ss.mmm. */
export function formatTimestamp(t: number): string {
  return formatLiveTime(new Date(t));
}

/** yyyyMMdd_hhmmss, used in export file names. */
export function formatFileStamp(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

/** Human duration for the progress card: "850 ms", "4.2 s", "2 min 05 s". */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)} s`;
  const min = Math.floor(ms / 60000);
  const s = Math.round((ms % 60000) / 1000);
  return `${min} min ${String(s).padStart(2, '0')} s`;
}
