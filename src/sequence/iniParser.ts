/**
 * Reads QCOM sequence files (.ini): a [SET] section with the run settings and
 * one [n] section per command row. Real QCOM files must load unchanged, and
 * atCOM's optional keys (Timeout, StopOnError, Name, Expect) are accepted on
 * top, since QCOM ignores keys it does not know.
 */
import type { Sequence, SequenceRow } from '../types';

export const INI_DEFAULTS = {
  runTimes: 1,
  defaultDelayMs: 100,
  defaultTimeoutMs: 10000,
  stopOnError: false,
} as const;

interface RawRow {
  section: number;
  keys: Map<string, string>;
}

/** Parses an optional non-negative integer; empty or invalid gives null. */
function optionalInt(value: string | undefined): number | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  return Number(trimmed);
}

function flag(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return value.trim() !== '0';
}

/**
 * Grammar: keys are case-insensitive and split at the first '=' only (a CMD
 * keeps its quotes, commas and '='); ';' and '#' start a comment only in
 * column 0; blank lines, unknown keys and unknown sections are ignored; rows
 * with an empty CMD are dropped; rows are sorted by their number.
 */
export function parseIni(content: string, fileName: string): Sequence {
  const set = new Map<string, string>();
  const rows: RawRow[] = [];
  let current: Map<string, string> | null = null;

  for (const line of content.split(/\r\n|\n|\r/)) {
    if (line.startsWith(';') || line.startsWith('#')) continue;
    if (!line.trim()) continue;

    const section = line.trim().match(/^\[([^\]]*)\]$/);
    if (section) {
      const name = section[1].trim();
      if (name.toUpperCase() === 'SET') {
        current = set;
      } else if (/^\d+$/.test(name)) {
        const keys = new Map<string, string>();
        rows.push({ section: Number(name), keys });
        current = keys;
      } else {
        current = null;
      }
      continue;
    }

    const eq = line.indexOf('=');
    if (eq < 0 || !current) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    if (!key) continue;
    current.set(key, line.slice(eq + 1));
  }

  const sequenceRows: SequenceRow[] = rows
    .filter(r => (r.keys.get('cmd') ?? '').trim() !== '')
    .sort((a, b) => a.section - b.section)
    .map((r, id) => ({
      id,
      section: r.section,
      // A hand-written row without Cho / Enter is meant to run as typed.
      enabled: flag(r.keys.get('cho'), true),
      command: r.keys.get('cmd') ?? '',
      delayMs: optionalInt(r.keys.get('delay')),
      hex: flag(r.keys.get('hex'), false),
      enter: flag(r.keys.get('enter'), true),
      timeoutMs: optionalInt(r.keys.get('timeout')),
      name: (r.keys.get('name') ?? '').trim(),
      expect: (r.keys.get('expect') ?? '').trim(),
    }));

  const runTimes = optionalInt(set.get('runtimes'));
  return {
    fileName,
    runTimes: runTimes && runTimes >= 1 ? runTimes : INI_DEFAULTS.runTimes,
    defaultDelayMs: optionalInt(set.get('delaytime')) ?? INI_DEFAULTS.defaultDelayMs,
    defaultTimeoutMs: optionalInt(set.get('timeout')) || INI_DEFAULTS.defaultTimeoutMs,
    stopOnError: flag(set.get('stoponerror'), INI_DEFAULTS.stopOnError),
    rows: sequenceRows,
  };
}

/** An empty sequence to type commands into. */
export function emptySequence(fileName = 'new_sequence.ini'): Sequence {
  return {
    fileName,
    runTimes: INI_DEFAULTS.runTimes,
    defaultDelayMs: INI_DEFAULTS.defaultDelayMs,
    defaultTimeoutMs: INI_DEFAULTS.defaultTimeoutMs,
    stopOnError: INI_DEFAULTS.stopOnError,
    rows: [],
  };
}
