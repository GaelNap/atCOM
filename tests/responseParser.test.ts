/** Final result codes, command / line names and the echo / response / URC rules. */
import { describe, expect, it } from 'vitest';
import {
  classifyLine,
  commandName,
  describeFinalResult,
  lineName,
  parseFinalResult,
} from '../src/at/responseParser';

describe('parseFinalResult', () => {
  it('recognizes success codes', () => {
    for (const code of ['OK', '0', 'CONNECT', 'CONNECT 115200']) {
      expect(parseFinalResult(code)?.status, code).toBe('ok');
    }
  });

  it('recognizes error codes', () => {
    for (const code of [
      'ERROR',
      '4',
      '+CME ERROR: 3',
      '+CME ERROR: SIM not inserted',
      '+CMS ERROR: 500',
      '+CMEE ERROR: 10',
      'NO CARRIER',
      'BUSY',
      'NO ANSWER',
      'NO DIALTONE',
      'COMMAND NOT SUPPORT',
      'ABORTED',
    ]) {
      expect(parseFinalResult(code)?.status, code).toBe('error');
    }
  });

  it('only matches whole lines, case-sensitively, and single digits', () => {
    for (const line of ['OKAY', 'ok', 'ERRORS', 'error', '+CSQ: 0', '00', '1', '2', 'RING', '+CME: 3']) {
      expect(parseFinalResult(line), line).toBeNull();
    }
    expect(parseFinalResult('  OK  ')?.code).toBe('OK');
  });

  it('names common +CME ERROR codes', () => {
    expect(describeFinalResult('+CME ERROR: 3')).toBe('operation not allowed');
    expect(describeFinalResult('+CME ERROR: 50')).toBe('incorrect parameters');
    expect(describeFinalResult('ERROR')).toBe('');
  });
});

describe('names', () => {
  it('extracts the command name', () => {
    expect(commandName('AT+CSIM=10,"0070000001"')).toBe('+CSIM');
    expect(commandName('AT+CPIN?')).toBe('+CPIN');
    expect(commandName('at+cfun=1,1')).toBe('+CFUN');
    expect(commandName('AT$QCUSATP?')).toBe('$QCUSATP');
    expect(commandName('AT+QCCID')).toBe('+QCCID');
    expect(commandName('ATE0')).toBe('E0');
  });

  it('extracts the name of a prefixed line', () => {
    expect(lineName('+CSQ: 20,99')).toBe('+CSQ');
    expect(lineName('+cereg: 1')).toBe('+CEREG');
    expect(lineName('+PBREADY')).toBe('+PBREADY');
  });
});

describe('classifyLine', () => {
  const csq = { text: 'AT+CSQ' };

  it('treats the command text as its echo, once', () => {
    expect(classifyLine('AT+CSQ', csq)).toBe('echo');
    expect(classifyLine('at+csq', csq)).toBe('echo');
    expect(classifyLine('AT+CSQ', { text: 'AT+CSQ', echoSeen: true })).toBe('response');
  });

  it('ends the command on a final result code', () => {
    expect(classifyLine('OK', csq)).toBe('final');
    expect(classifyLine('+CME ERROR: 3', csq)).toBe('final');
  });

  it('keeps same-name prefixed lines as the response and others as URCs', () => {
    expect(classifyLine('+CSQ: 20,99', csq)).toBe('response');
    expect(classifyLine('+CREG: 1', csq)).toBe('urc');
    expect(classifyLine('+CSIM: 6,"019000"', { text: 'AT+CSIM=10,"0070000001"' })).toBe('response');
    expect(classifyLine('$QCUSATP: 1', { text: 'AT$QCUSATP?' })).toBe('response');
    expect(classifyLine('89330100000000000001', { text: 'AT+CCID' })).toBe('response');
  });

  it('makes every line a URC when no command is pending', () => {
    for (const line of ['RING', '+CEREG: 1', 'RDY', 'OK']) {
      expect(classifyLine(line, null), line).toBe('urc');
    }
  });
});
