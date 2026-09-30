/** The INI writer: QCOM layout, and parse → write → parse round trips on every real file. */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { parseIni } from '../src/sequence/iniParser';
import { QCOM_ROWS, writeIni } from '../src/sequence/iniWriter';
import type { Sequence } from '../src/types';

const SEQUENCES_DIR = join(__dirname, '..', 'sequences');
const files = readdirSync(SEQUENCES_DIR).filter(f => f.endsWith('.ini'));

describe('writeIni', () => {
  for (const name of files) {
    it(`round-trips ${name}`, () => {
      const original = readFileSync(join(SEQUENCES_DIR, name), 'utf8');
      const parsed = parseIni(original, name);
      const written = writeIni(parsed);
      expect(parseIni(written, name)).toEqual(parsed);
      // Same content as the QCOM file, apart from its CRLF line endings.
      expect(written).toBe(original.replace(/\r\n/g, '\n').replace(/\n?$/, '\n'));
    });
  }

  it('writes the QCOM layout with 29 rows and the atCOM keys only when set', () => {
    const seq: Sequence = {
      fileName: 'x.ini',
      runTimes: 2,
      defaultDelayMs: 300,
      defaultTimeoutMs: 5000,
      stopOnError: true,
      rows: [
        { id: 0, section: 1, enabled: true, command: 'AT+CSQ', delayMs: 50, hex: false, enter: true, timeoutMs: 2000, name: 'Signal', expect: '\\+CSQ' },
        { id: 1, section: 2, enabled: false, command: '41540D', delayMs: null, hex: true, enter: false, timeoutMs: null, name: '', expect: '' },
      ],
    };
    const text = writeIni(seq);
    expect(text.startsWith(
      '[SET]\nRunTimes=2\nDelayTime=300\nTimeout=5000\nStopOnError=1\n' +
        '[1]\nCho=1\nCMD=AT+CSQ\nDelay=50\nHEX=0\nEnter=1\nTimeout=2000\nName=Signal\nExpect=\\+CSQ\n' +
        '[2]\nCho=0\nCMD=41540D\nDelay=\nHEX=1\nEnter=0\n' +
        '[3]\nCho=0\nCMD=\nDelay=\nHEX=0\nEnter=0\n'
    )).toBe(true);
    expect(text.match(/^\[\d+\]$/gm)).toHaveLength(QCOM_ROWS);
    expect(text).not.toContain('\r');
    const back = parseIni(text, 'x.ini');
    expect(back).toEqual({ ...seq, rows: seq.rows.map(r => ({ ...r })) });
  });

  it('keeps sparse sections within QCOM\'s 29 rows and renumbers sections beyond them', () => {
    const make = (sections: number[]): Sequence => ({
      fileName: 's.ini',
      runTimes: 1,
      defaultDelayMs: 100,
      defaultTimeoutMs: 10000,
      stopOnError: false,
      rows: sections.map((section, id) => ({ id, section, enabled: true, command: `AT+R${section}`, delayMs: null, hex: false, enter: true, timeoutMs: null, name: '', expect: '' })),
    });
    const within = parseIni(writeIni(make([2, 10, 29])), 's.ini');
    expect(within.rows.map(r => r.section)).toEqual([2, 10, 29]);
    const beyond = writeIni(make([10, 40, 70]));
    expect(beyond.match(/^\[\d+\]$/gm)).toHaveLength(QCOM_ROWS);
    expect(parseIni(beyond, 's.ini').rows.map(r => [r.section, r.command])).toEqual([
      [1, 'AT+R10'],
      [2, 'AT+R40'],
      [3, 'AT+R70'],
    ]);
  });

  it('renumbers rows whose sections no longer increase, and grows past 29 rows', () => {
    const rows = Array.from({ length: 31 }, (_, i) => ({
      id: i,
      section: 31 - i,
      enabled: true,
      command: `AT+N${i}`,
      delayMs: null,
      hex: false,
      enter: true,
      timeoutMs: null,
      name: '',
      expect: '',
    }));
    const text = writeIni({ fileName: 'y.ini', runTimes: 1, defaultDelayMs: 100, defaultTimeoutMs: 10000, stopOnError: false, rows });
    expect(text.match(/^\[\d+\]$/gm)).toHaveLength(31);
    const back = parseIni(text, 'y.ini');
    expect(back.rows.map(r => r.command)).toEqual(rows.map(r => r.command));
    expect(back.rows.map(r => r.section)).toEqual(rows.map((_, i) => i + 1));
  });
});
