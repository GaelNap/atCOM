/**
 * Writes a sequence back as a QCOM-compatible .ini, in the exact layout QCOM
 * itself saves: [SET] with RunTimes and DelayTime, then [1]…[29] with the keys
 * Cho, CMD, Delay, HEX, Enter. atCOM's own keys are only written when they
 * carry something, so QCOM (which ignores them) opens the file unchanged.
 */
import type { Sequence, SequenceRow } from '../types';
import { INI_DEFAULTS } from './iniParser';

/** QCOM's command list always has 29 rows. */
export const QCOM_ROWS = 29;

const bit = (v: boolean) => (v ? '1' : '0');

/**
 * Section number of each row: the original [n] when they still increase in
 * list order and fit QCOM's list (so rows stay where QCOM showed them),
 * otherwise 1…N. QCOM shows only [1]…[29], so a row kept at [40] would be
 * invisible there.
 */
function sectionNumbers(rows: SequenceRow[]): number[] {
  const kept = rows.map(r => r.section);
  const increasing = kept.every((n, i) => Number.isInteger(n) && n >= 1 && (i === 0 || n > kept[i - 1]));
  const fits = kept.length === 0 || kept[kept.length - 1] <= Math.max(QCOM_ROWS, rows.length);
  return increasing && fits ? kept : rows.map((_, i) => i + 1);
}

export function writeIni(sequence: Sequence): string {
  const lines: string[] = ['[SET]', `RunTimes=${Math.max(1, sequence.runTimes)}`, `DelayTime=${sequence.defaultDelayMs}`];
  if (sequence.defaultTimeoutMs !== INI_DEFAULTS.defaultTimeoutMs) lines.push(`Timeout=${sequence.defaultTimeoutMs}`);
  if (sequence.stopOnError) lines.push('StopOnError=1');

  const rows = sequence.rows.filter(r => r.command.trim() !== '');
  const sections = sectionNumbers(rows);
  const bySection = new Map(rows.map((r, i) => [sections[i], r]));
  const last = Math.max(QCOM_ROWS, ...sections, 0);

  for (let n = 1; n <= last; n++) {
    const row = bySection.get(n);
    lines.push(`[${n}]`);
    if (!row) {
      lines.push('Cho=0', 'CMD=', 'Delay=', 'HEX=0', 'Enter=0');
      continue;
    }
    lines.push(
      `Cho=${bit(row.enabled)}`,
      `CMD=${row.command}`,
      `Delay=${row.delayMs ?? ''}`,
      `HEX=${bit(row.hex)}`,
      `Enter=${bit(row.enter)}`
    );
    if (row.timeoutMs !== null) lines.push(`Timeout=${row.timeoutMs}`);
    if (row.name) lines.push(`Name=${row.name}`);
    if (row.expect) lines.push(`Expect=${row.expect}`);
  }
  return lines.join('\n') + '\n';
}
