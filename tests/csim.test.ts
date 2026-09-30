/** AT+CSIM decoding: APDU cases, length mismatch, MANAGE CHANNEL naming and status words. */
import { describe, expect, it } from 'vitest';
import { decodeCsimCommand, decodeCsimResponse, describeApduHeader, describeSw, isCsimCommand } from '../src/at/csim';

describe('decodeCsimCommand', () => {
  it('parses case 1 to 4 APDUs', () => {
    expect(decodeCsimCommand('AT+CSIM=8,"80F20000"')).toMatchObject({ apduCase: 1, lc: '', le: '', data: '' });
    expect(decodeCsimCommand('AT+CSIM=10,"80F2000000"')).toMatchObject({ apduCase: 2, le: '00', instructionName: 'STATUS' });
    expect(decodeCsimCommand('AT+CSIM=16,"81E2910003BF2200"')).toMatchObject({
      apduCase: 3,
      cla: '81',
      ins: 'E2',
      p1: '91',
      p2: '00',
      lc: '03',
      data: 'BF2200',
      le: '',
      instructionName: 'STORE DATA',
    });
    expect(decodeCsimCommand('AT+CSIM=42,"01A4040010A0000005591010FFFFFFFF8900000100"')).toMatchObject({
      apduCase: 3,
      lc: '10',
      data: 'A0000005591010FFFFFFFF8900000100',
      le: '',
    });
    expect(decodeCsimCommand('AT+CSIM=10,0070000001')).toBeNull(); // quotes missing
    expect(decodeCsimCommand('AT+CSIM=4,"ZZ00"')).toBeNull();
    expect(decodeCsimCommand('AT+CSIM=22,"00A4040004A000000100"')).toMatchObject({ apduCase: 4, lc: '04', data: 'A0000001', le: '00' });
  });

  it('keeps decoding when <len> does not match the hex, and flags it', () => {
    const cmd = decodeCsimCommand('AT+CSIM=12,"0070000001"')!;
    expect(cmd.lengthOk).toBe(false);
    expect(cmd.declaredLength).toBe(12);
    expect(cmd.instructionName).toBe('MANAGE CHANNEL (open)');
    expect(decodeCsimCommand('AT+CSIM=10,"0070000001"')!.lengthOk).toBe(true);
  });

  it('flags an odd number of hex digits and leaves the case unknown', () => {
    const cmd = decodeCsimCommand('AT+CSIM=11,"00700000010"')!;
    expect(cmd).toMatchObject({ lengthOk: false, apduCase: 0, le: '', declaredLength: 11 });
  });

  it('names MANAGE CHANNEL open and close', () => {
    expect(decodeCsimCommand('AT+CSIM=10,"0070000001"')!.instructionName).toBe('MANAGE CHANNEL (open)');
    expect(decodeCsimCommand('AT+CSIM=10,"0070800100"')!.instructionName).toBe('MANAGE CHANNEL (close channel 1)');
    expect(decodeCsimCommand('AT+CSIM=10,"0070800300"')!.instructionName).toBe('MANAGE CHANNEL (close channel 3)');
  });

  it('uppercases, accepts lowercase AT and names unknown instructions by INS', () => {
    const cmd = decodeCsimCommand('at+csim=16,"0100000003400101"')!;
    expect(cmd.hex).toBe('0100000003400101');
    expect(cmd.instructionName).toBe('INS 0x00');
    expect(decodeCsimCommand('AT+CSIM=10,"0084000008"')!.instructionName).toBe('GET CHALLENGE');
    expect(isCsimCommand('AT+CSIM=10,"0070000001"')).toBe(true);
    expect(isCsimCommand('AT+CSQ')).toBe(false);
  });

  it('describes the header', () => {
    expect(describeApduHeader(decodeCsimCommand('AT+CSIM=16,"01E2910003BF2200"')!)).toBe(
      'CLA 01 · INS E2 STORE DATA · P1 91 · P2 00 · Lc 03 · Le —'
    );
  });
});

describe('decodeCsimResponse', () => {
  it('splits data and status word', () => {
    expect(decodeCsimResponse(['+CSIM: 6,"019000"'])).toEqual({
      hex: '019000',
      declaredLength: 6,
      lengthOk: true,
      data: '01',
      sw: '9000',
      swMeaning: 'OK',
      swTone: 'success',
    });
    expect(decodeCsimResponse(['+CSIM: 4,"6d00"'])).toMatchObject({ data: '', sw: '6D00', swTone: 'error' });
  });

  it('finds the +CSIM: line among other lines, accepts missing quotes, and returns null without one', () => {
    expect(decodeCsimResponse(['something', '+CSIM: 4,9000'])).toMatchObject({ sw: '9000' });
    expect(decodeCsimResponse(['+csim: 6,"019000"'])).toMatchObject({ data: '01', sw: '9000' });
    expect(decodeCsimResponse(['+CSIM: 6,"019000"', '+CSIM: 4,"6D00"'])!.sw).toBe('9000');
    expect(decodeCsimResponse([])).toBeNull();
    expect(decodeCsimResponse(['+CME ERROR: 50'])).toBeNull();
  });
});

describe('describeSw', () => {
  it('gives the meaning and tone of the status words', () => {
    expect(describeSw('9000')).toEqual({ meaning: 'OK', tone: 'success' });
    expect(describeSw('6120')).toEqual({ meaning: 'OK — 32 bytes available (0x20), send GET RESPONSE', tone: 'info' });
    expect(describeSw('910B').tone).toBe('info');
    expect(describeSw('910B').meaning).toMatch(/proactive command pending, 11 bytes/);
    expect(describeSw('9201').tone).toBe('success');
    expect(describeSw('6C10')).toEqual({ meaning: 'Wrong Le — retry with Le = 0x10 (16)', tone: 'error' });
    expect(describeSw('6283').tone).toBe('warning');
    expect(describeSw('63C2')).toEqual({ meaning: 'Warning — verification failed, 2 retries left', tone: 'warning' });
    expect(describeSw('6A82')).toEqual({ meaning: 'File / application not found', tone: 'error' });
    expect(describeSw('6D00')).toEqual({ meaning: 'Instruction not supported or invalid', tone: 'error' });
    expect(describeSw('9240')).toEqual({ meaning: 'Memory problem', tone: 'error' });
    expect(describeSw('1234')).toEqual({ meaning: 'Unknown status word', tone: 'error' });
    expect(describeSw('')).toEqual({ meaning: 'No status word', tone: 'error' });
  });
});
