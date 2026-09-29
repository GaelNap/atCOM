/** Checks the ETSI instruction table copied from card-trace, including the added GET CHALLENGE. */
import { describe, expect, it } from 'vitest';
import { getEtsiInstructionName } from '../src/at/etsiInstructions';

describe('getEtsiInstructionName', () => {
  it('names known instructions with or without separators', () => {
    expect(getEtsiInstructionName('00A4040C')).toBe('SELECT');
    expect(getEtsiInstructionName('00 70 00 00 01')).toBe('MANAGE CHANNEL');
    expect(getEtsiInstructionName('0084000008')).toBe('GET CHALLENGE');
  });

  it('falls back to the raw INS byte, or a dash for too-short input', () => {
    expect(getEtsiInstructionName('0100000003400101')).toBe('INS 0x00');
    expect(getEtsiInstructionName('01')).toBe('—');
  });
});
