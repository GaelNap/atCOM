/**
 * Exports: the log format, card-trace's table format byte for byte, and the
 * ME/CARD trace read back by card-trace's own parser (test-only copy).
 */
import { describe, expect, it } from 'vitest';
import { formatApduTable, formatLog, formatMeCardTrace } from '../src/utils/exporters';
import { parseModemSimContent } from './fixtures/card-trace/utils/modemSimParser';
import { decodeCsimCommand, decodeCsimResponse } from '../src/at/csim';
import type { AtExchange, LogEntry } from '../src/types';

let id = 0;
function csim(command: string, response: string | null, sentTime: string, status: AtExchange['status'] = 'ok'): AtExchange {
  const lines = response ? [`+CSIM: ${response.length},"${response}"`] : [];
  return {
    id: id++,
    command,
    hex: false,
    sentAt: 0,
    sentTime,
    lines,
    final: status === 'ok' ? 'OK' : '+CME ERROR: 50',
    status,
    finishedAt: new Date(2026, 8, 29, 12, 34, 56, 851).getTime(),
    csim: { command: decodeCsimCommand(command)!, response: decodeCsimResponse(lines) },
  };
}

const plain: AtExchange = { id: 99, command: 'AT+CSQ', hex: false, sentAt: 0, sentTime: '12:00:00.000', lines: ['+CSQ: 20,99'], final: 'OK', status: 'ok' };

const exchanges: AtExchange[] = [
  csim('AT+CSIM=10,"0070000001"', '019000', '12:34:56.789'),
  plain,
  csim('AT+CSIM=36,"01A404000DA00000084455F1279166010101"', '9000', '12:34:57.000'),
  csim('AT+CSIM=16,"0100000003400101"', '6D00', '12:34:57.200'),
  csim('AT+CSIM=12,"0070000001"', null, '12:34:57.400', 'error'),
  csim('AT+CSIM=10,"80F2000000"', '620482029000', '12:34:57.600'),
];

describe('formatApduTable', () => {
  it('writes card-trace\'s Export Table format exactly', () => {
    expect(formatApduTable(exchanges)).toBe(
      [
        'ETSI Instruction\tTimestamp\tAPDU Command\tAPDU Response',
        'MANAGE CHANNEL (open)\t12:34:56.789\t0070000001\t019000',
        'SELECT\t12:34:57.000\t01A404000DA00000084455F1279166010101\t9000',
        'INS 0x00\t12:34:57.200\t0100000003400101\t6D00',
        'MANAGE CHANNEL (open)\t12:34:57.400\t0070000001\t',
        'STATUS\t12:34:57.600\t80F2000000\t620482029000',
      ].join('\n')
    );
  });
});

describe('formatMeCardTrace', () => {
  const trace = formatMeCardTrace(exchanges);

  it('writes ME -> CARD / CARD -> ME blocks with spaced uppercase bytes and a trailing space', () => {
    expect(trace.startsWith(
      '>>> ME -> CARD >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>> 12:34:56.789\r\n00 70 00 00 01 \r\nMANAGE CHANNEL\r\n\r\n' +
        '<<< CARD -> ME <<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<< 12:34:56.851\r\n01 90 00 \r\nOK\r\n\r\n'
    )).toBe(true);
    expect(trace).toContain('6D 00 \r\nERROR 6D00\r\n');
  });

  it('is read back by card-trace\'s parser with the same command and response bytes', () => {
    const items = parseModemSimContent(trace);
    expect(items.map(i => [i.commandHex, i.responseHex])).toEqual([
      ['0070000001', '019000'],
      ['01A404000DA00000084455F1279166010101', '9000'],
      ['0100000003400101', '6D00'],
      ['0070000001', ''],
      ['80F2000000', '620482029000'],
    ]);
    expect(items.map(i => i.instructionName)).toEqual([
      'MANAGE CHANNEL',
      'SELECT',
      'INS 0x00 - ERROR 6D00',
      'MANAGE CHANNEL',
      'STATUS',
    ]);
    expect(items[0].formattedTime).toMatch(/^12:34:56/);
  });
});

describe('formatMeCardTrace — malformed commands', () => {
  it('writes whole bytes only, so card-trace keeps the command bytes', () => {
    const odd = [csim('AT+CSIM=11,"00700000010"', '6D00', '12:00:00.000')];
    const items = parseModemSimContent(formatMeCardTrace(odd));
    expect(items.map(i => [i.commandHex, i.responseHex])).toEqual([['0070000001', '6D00']]);
  });
});

describe('formatLog', () => {
  const entry = (kind: LogEntry['kind'], text: string, hex = '41', extra: Partial<LogEntry> = {}): LogEntry => ({
    id: id++,
    kind,
    t: 0,
    time: '12:34:56.789',
    text,
    hex,
    ...extra,
  });

  it('marks each line with its direction', () => {
    const log = formatLog([
      entry('INFO', 'Port COM7 opened', ''),
      entry('TX', 'AT+CSIM=10,"0070000001"'),
      entry('RX', 'AT+CSIM=10,"0070000001"', '41', { echo: true }),
      entry('RX', '+CSIM: 6,"019000"'),
      entry('OK', 'OK'),
      entry('URC', '+CEREG: 1'),
      entry('ERR', '+CME ERROR: 3'),
      entry('ERR', 'Timeout — no final result code after 10.0 s', ''),
    ]);
    expect(log).toBe(
      [
        '12:34:56.789  --  Port COM7 opened',
        '12:34:56.789  >>  AT+CSIM=10,"0070000001"',
        '12:34:56.789  <<  +CSIM: 6,"019000"',
        '12:34:56.789  <<  OK',
        '12:34:56.789  !!  +CEREG: 1',
        '12:34:56.789  <<  +CME ERROR: 3',
        '12:34:56.789  --  Timeout — no final result code after 10.0 s',
        '',
      ].join('\n')
    );
  });
});
