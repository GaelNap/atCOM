/**
 * AT+CSIM decoding (3GPP TS 27.007 §8.17): the APDU a command carries and the
 * APDU response the modem returns, with the ETSI instruction name, the ISO
 * 7816-4 case and the status word's meaning. This is what turns a QCOM-style
 * AT session into the APDU table card engineers read in card-trace.
 */
import type { CsimCommand, CsimResponse, SwTone } from '../types';
import { getEtsiInstructionName } from './etsiInstructions';

const CSIM_COMMAND_RE = /^\s*AT\+CSIM\s*=\s*(\d+)\s*,\s*"([^"]*)"\s*$/i;
const CSIM_RESPONSE_RE = /^\s*\+CSIM:\s*(\d+)\s*,\s*"?([0-9A-Fa-f\s]*?)"?\s*$/i;

export function isCsimCommand(command: string): boolean {
  return /^\s*AT\+CSIM\s*=/i.test(command);
}

const byteAt = (hex: string, index: number) => hex.slice(index * 2, index * 2 + 2);

/** Instruction name, with the MANAGE CHANNEL direction spelled out. */
function instructionName(hex: string): string {
  const name = getEtsiInstructionName(hex);
  if (byteAt(hex, 1) !== '70' || hex.length < 8) return name;
  const p1 = byteAt(hex, 2);
  if (p1 === '00') return `${name} (open)`;
  if (p1 === '80') return `${name} (close channel ${parseInt(byteAt(hex, 3), 16)})`;
  return name;
}

/**
 * Decodes AT+CSIM=<len>,"<hex>". A length that does not match the hex is
 * reported (lengthOk false) but the APDU is decoded anyway.
 */
export function decodeCsimCommand(command: string): CsimCommand | null {
  const m = command.match(CSIM_COMMAND_RE);
  if (!m) return null;
  const hex = m[2].replace(/\s+/g, '').toUpperCase();
  if (!/^[0-9A-F]*$/.test(hex)) return null;

  const declaredLength = Number(m[1]);
  const length = Math.floor(hex.length / 2);
  const header = {
    cla: byteAt(hex, 0),
    ins: byteAt(hex, 1),
    p1: byteAt(hex, 2),
    p2: byteAt(hex, 3),
  };

  let apduCase: CsimCommand['apduCase'] = 0;
  let lc = '';
  let le = '';
  let data = '';
  // An odd number of hex digits is not an APDU: only its header is shown.
  const whole = hex.length % 2 === 0;
  if (whole && length === 4) {
    apduCase = 1;
  } else if (whole && length === 5) {
    apduCase = 2;
    le = byteAt(hex, 4);
  } else if (whole && length > 5) {
    const n = parseInt(byteAt(hex, 4), 16);
    if (n > 0 && length === 5 + n) {
      apduCase = 3;
      lc = byteAt(hex, 4);
      data = hex.slice(10, 10 + n * 2);
    } else if (n > 0 && length === 5 + n + 1) {
      apduCase = 4;
      lc = byteAt(hex, 4);
      data = hex.slice(10, 10 + n * 2);
      le = byteAt(hex, 5 + n);
    }
  }

  return {
    hex,
    declaredLength,
    lengthOk: declaredLength === hex.length && whole,
    ...header,
    lc,
    le,
    data,
    apduCase,
    instructionName: hex.length >= 4 ? instructionName(hex) : '—',
  };
}

/** Decodes the +CSIM: <len>,"<hex>" line of a response, if there is one. */
export function decodeCsimResponse(lines: string[]): CsimResponse | null {
  for (const line of lines) {
    const m = line.match(CSIM_RESPONSE_RE);
    if (!m) continue;
    const hex = m[2].replace(/\s+/g, '').toUpperCase();
    const declaredLength = Number(m[1]);
    const sw = hex.length >= 4 ? hex.slice(-4) : '';
    const { meaning, tone } = describeSw(sw);
    return {
      hex,
      declaredLength,
      lengthOk: declaredLength === hex.length,
      data: sw ? hex.slice(0, -4) : hex,
      sw,
      swMeaning: meaning,
      swTone: tone,
    };
  }
  return null;
}

const EXACT_SW: Record<string, string> = {
  '9000': 'OK',
  '6200': 'Warning — no information given',
  '6281': 'Warning — part of returned data may be corrupted',
  '6282': 'Warning — end of file reached before reading Le bytes',
  '6283': 'Warning — selected file invalidated',
  '6400': 'Execution error — state of non-volatile memory unchanged',
  '6500': 'Execution error — state of non-volatile memory changed',
  '6581': 'Memory problem',
  '6700': 'Wrong length',
  '6881': 'Logical channel not supported',
  '6882': 'Secure messaging not supported',
  '6981': 'Command incompatible with file structure',
  '6982': 'Security status not satisfied',
  '6983': 'Authentication / PIN method blocked',
  '6984': 'Referenced data invalidated',
  '6985': 'Conditions of use not satisfied',
  '6986': 'Command not allowed (no current EF)',
  '6A80': 'Incorrect parameters in the data field',
  '6A81': 'Function not supported',
  '6A82': 'File / application not found',
  '6A83': 'Record not found',
  '6A84': 'Not enough memory space',
  '6A86': 'Incorrect parameters P1–P2',
  '6A88': 'Referenced data not found',
  '6B00': 'Wrong parameters P1–P2',
  '6D00': 'Instruction not supported or invalid',
  '6E00': 'Class not supported',
  '6F00': 'Technical problem, no precise diagnosis',
  '9240': 'Memory problem',
  '9300': 'SIM toolkit busy',
  '9400': 'No EF selected',
  '9402': 'Out of range (invalid address)',
  '9404': 'File ID / pattern not found',
  '9408': 'File inconsistent with the command',
  '9802': 'No CHV initialised',
  '9804': 'Access condition not fulfilled / verification failed',
  '9808': 'In contradiction with CHV status',
  '9810': 'In contradiction with invalidation status',
  '9840': 'Verification failed, CHV blocked',
  '9850': 'Increase cannot be performed, maximum value reached',
  '9862': 'Authentication error, application specific',
};

/** Meaning and tone of a status word (4 hex digits). */
export function describeSw(sw: string): { meaning: string; tone: SwTone } {
  const code = sw.toUpperCase();
  if (!/^[0-9A-F]{4}$/.test(code)) return { meaning: 'No status word', tone: 'error' };
  const sw1 = code.slice(0, 2);
  const xx = code.slice(2);
  const n = parseInt(xx, 16);

  if (code === '9000') return { meaning: 'OK', tone: 'success' };
  if (sw1 === '61') return { meaning: `OK — ${n} bytes available (0x${xx}), send GET RESPONSE`, tone: 'info' };
  if (sw1 === '91') return { meaning: `OK — proactive command pending, ${n} bytes (0x${xx}) (SIM toolkit)`, tone: 'info' };
  if (code === '9240') return { meaning: EXACT_SW[code], tone: 'error' };
  if (sw1 === '92') return { meaning: `Update successful after ${n} retries`, tone: 'success' };
  if (sw1 === '6C') return { meaning: `Wrong Le — retry with Le = 0x${xx} (${n})`, tone: 'error' };

  if (EXACT_SW[code]) return { meaning: EXACT_SW[code], tone: sw1 === '62' || sw1 === '63' ? 'warning' : 'error' };

  if (sw1 === '62') return { meaning: 'Warning — state of non-volatile memory unchanged', tone: 'warning' };
  if (sw1 === '63') {
    if (xx[0] === 'C') return { meaning: `Warning — verification failed, ${parseInt(xx[1], 16)} retries left`, tone: 'warning' };
    return { meaning: 'Warning — state of non-volatile memory changed', tone: 'warning' };
  }
  if (sw1 === '64' || sw1 === '65') return { meaning: 'Execution error', tone: 'error' };
  if (sw1 === '67') return { meaning: 'Wrong length', tone: 'error' };
  if (sw1 === '68') return { meaning: 'Function in CLA not supported', tone: 'error' };
  if (sw1 === '69') return { meaning: 'Command not allowed', tone: 'error' };
  if (sw1 === '6A') return { meaning: 'Wrong parameters', tone: 'error' };
  if (sw1 === '94') return { meaning: 'Referencing error (no EF selected, out of range, file not found)', tone: 'error' };
  if (sw1 === '98') return { meaning: 'Security error', tone: 'error' };
  return { meaning: 'Unknown status word', tone: 'error' };
}

/** "CLA 01 · INS E2 STORE DATA · P1 91 · P2 00 · Lc 03 · Le —" */
export function describeApduHeader(command: CsimCommand): string {
  const name = getEtsiInstructionName(command.hex);
  return [
    `CLA ${command.cla || '—'}`,
    `INS ${command.ins || '—'}${command.ins ? ` ${name}` : ''}`,
    `P1 ${command.p1 || '—'}`,
    `P2 ${command.p2 || '—'}`,
    `Lc ${command.lc || '—'}`,
    `Le ${command.le || '—'}`,
  ].join(' · ');
}
