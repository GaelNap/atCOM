/** The INI parser against every real QCOM file in sequences/, plus the grammar edge cases. */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { parseIni } from '../src/sequence/iniParser';

const SEQUENCES_DIR = join(__dirname, '..', 'sequences');

/** Expected shape of every file shipped in sequences/. */
const EXPECTED: Record<string, { rows: number; enabled: number[]; delay: number }> = {
  'MA922l.ini': { rows: 22, enabled: [1, 2, 3, 4, 5], delay: 1000 },
  'SGP32_BF22_Get_euiccinfo2.ini': { rows: 6, enabled: [1, 2, 3, 4, 5, 6], delay: 500 },
  'SGP32_BF2D_Get_Profiles.ini': { rows: 7, enabled: [1, 2, 3, 5, 6, 7], delay: 500 },
  'SGP32_BF2D_Get_Profiles_BF22_Get_euiccinfo2.ini': { rows: 11, enabled: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], delay: 500 },
  'SGP32_BF31_Enable_Profiles.ini': { rows: 6, enabled: [1, 2, 3, 4, 5, 6], delay: 100 },
  'SGP32_BF32_Disable_Profiles.ini': { rows: 6, enabled: [1, 2, 3, 4, 5, 6], delay: 100 },
  'SGP32_BF55_Get_eIM_config_data.ini': { rows: 7, enabled: [1, 2, 3, 4, 5, 6, 7], delay: 500 },
  'SGP32_BF5F_Get_Connectibity_Parameters.ini': { rows: 6, enabled: [1, 2, 3, 5, 6, 7], delay: 500 },
  'SGP32_Local_Polling.ini': { rows: 5, enabled: [1, 2, 3, 4, 5], delay: 100 },
  'quectel_BC660K-GL.ini': { rows: 16, enabled: [1, 2, 10, 11, 12, 13, 14], delay: 1000 },
  'quectel_EG915U.ini': { rows: 22, enabled: [1, 2, 10, 11, 12, 13, 14], delay: 1000 },
};

const load = (name: string) => parseIni(readFileSync(join(SEQUENCES_DIR, name), 'utf8'), name);

describe('parseIni — files in sequences/', () => {
  it('knows every file of the folder', () => {
    const files = readdirSync(SEQUENCES_DIR).filter(f => f.endsWith('.ini')).sort();
    expect(files).toEqual(Object.keys(EXPECTED).sort());
  });

  for (const [name, expected] of Object.entries(EXPECTED)) {
    it(`loads ${name}`, () => {
      const seq = load(name);
      expect(seq.fileName).toBe(name);
      expect(seq.runTimes).toBe(1);
      expect(seq.defaultDelayMs).toBe(expected.delay);
      expect(seq.defaultTimeoutMs).toBe(10000);
      expect(seq.stopOnError).toBe(false);
      expect(seq.rows).toHaveLength(expected.rows);
      expect(seq.rows.filter(r => r.enabled).map(r => r.section)).toEqual(expected.enabled);
      // Sorted by section, ids follow the order.
      expect(seq.rows.map(r => r.id)).toEqual(seq.rows.map((_, i) => i));
      expect([...seq.rows.map(r => r.section)].sort((a, b) => a - b)).toEqual(seq.rows.map(r => r.section));
    });
  }

  it('keeps quotes, commas and "=" of CMD and maps an empty Delay to null', () => {
    const seq = load('SGP32_Local_Polling.ini');
    expect(seq.rows.map(r => r.command)).toEqual([
      'AT+CSIM=10,"0070000001"',
      'AT+CSIM=36,"01A404000DA00000084455F1279166010101"',
      'AT+CSIM=16,"0100000003400101"',
      'AT+CSIM=10,"0070800100"',
      'AT+CSIM=10,"80F2000000"',
    ]);
    expect(seq.rows.every(r => r.delayMs === null && r.enter && !r.hex)).toBe(true);
  });

  it('reads per-row delays and Enter=0', () => {
    const seq = load('quectel_EG915U.ini');
    const bySection = (n: number) => seq.rows.find(r => r.section === n)!;
    expect(bySection(1).delayMs).toBe(200);
    expect(bySection(2).delayMs).toBe(2000);
    expect(bySection(4).delayMs).toBeNull();
    expect(bySection(4).command).toBe('AT+QCFG="simpsm",0');
    expect(bySection(19).enter).toBe(false);
    expect(bySection(17).command).toBe('AT+CGDCONT=1,"IP","bicsapn"');
    expect(load('MA922l.ini').rows.find(r => r.section === 6)!.command).toBe('at+cfun=1,1');
  });
});

describe('parseIni — grammar', () => {
  it('accepts LF files, comments in column 0, case-insensitive keys and atCOM extensions', () => {
    const seq = parseIni(
      [
        '; atCOM comment',
        '# another comment',
        '[set]',
        'runtimes=3',
        'DELAYTIME = 250',
        'Timeout=5000',
        'StopOnError=1',
        'Unknown=whatever',
        '',
        '[2]',
        'cho=1',
        'cmd=AT+CSQ',
        'Timeout=2000',
        'Name=Signal quality',
        'Expect=\\+CSQ: \\d+',
        '[1]',
        'Cho=0',
        'CMD=AT;+CPIN?',
        '[NOTES]',
        'CMD=ignored',
      ].join('\n'),
      'x.ini'
    );
    expect(seq.runTimes).toBe(3);
    expect(seq.defaultDelayMs).toBe(250);
    expect(seq.defaultTimeoutMs).toBe(5000);
    expect(seq.stopOnError).toBe(true);
    expect(seq.rows.map(r => [r.section, r.enabled, r.command])).toEqual([
      [1, false, 'AT;+CPIN?'],
      [2, true, 'AT+CSQ'],
    ]);
    expect(seq.rows[1]).toMatchObject({ timeoutMs: 2000, name: 'Signal quality', expect: '\\+CSQ: \\d+', enter: true });
  });

  it('loads a file without [SET] with the defaults, and drops rows with an empty CMD', () => {
    const seq = parseIni('[1]\r\nCMD=AT\r\n[2]\r\nCho=1\r\nCMD=   \r\n[3]\r\nCMD=41540D\r\nHEX=1\r\nEnter=0\r\n', 'y.ini');
    expect(seq).toMatchObject({ runTimes: 1, defaultDelayMs: 100, defaultTimeoutMs: 10000, stopOnError: false });
    expect(seq.rows.map(r => r.command)).toEqual(['AT', '41540D']);
    expect(seq.rows[0]).toMatchObject({ enabled: true, enter: true, hex: false });
    expect(seq.rows[1]).toMatchObject({ hex: true, enter: false });
  });

  it('gives no rows for something that is not a sequence', () => {
    expect(parseIni('hello world\nfoo', 'z.ini').rows).toEqual([]);
  });
});
