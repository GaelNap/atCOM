/**
 * Classification of the lines a modem sends back (V.250 / 3GPP TS 27.007):
 * echo of the command, final result code, response line of the pending
 * command, or unsolicited result code. Pure functions, used only by
 * AtSession, so all AT protocol rules live in one place.
 */

export type FinalStatus = 'ok' | 'error';

export interface FinalResult {
  status: FinalStatus;
  /** The final result code as received (trimmed). */
  code: string;
}

export type LineClass = 'echo' | 'final' | 'response' | 'urc';

/** Verbose final result codes that are the whole line. */
const OK_CODES = new Set(['OK']);
const ERROR_CODES = new Set([
  'ERROR',
  'NO CARRIER',
  'BUSY',
  'NO ANSWER',
  'NO DIALTONE',
  'COMMAND NOT SUPPORT',
  'ABORTED',
]);

/** +CME ERROR: …, +CMS ERROR: … and the +CMEE ERROR variant some modems print. */
const EXTENDED_ERROR_RE = /^\+CM(?:E|S|EE) ERROR\b/;
const CONNECT_RE = /^CONNECT(?:\s.*)?$/;

/** Returns the final result code a line carries, or null for any other line. */
export function parseFinalResult(line: string): FinalResult | null {
  const code = line.trim();
  if (!code) return null;
  if (OK_CODES.has(code) || CONNECT_RE.test(code)) return { status: 'ok', code };
  if (ERROR_CODES.has(code) || EXTENDED_ERROR_RE.test(code)) return { status: 'error', code };
  // Numeric (ATV0) result codes, only when the line is a single digit.
  if (code === '0') return { status: 'ok', code };
  if (code === '4') return { status: 'error', code };
  return null;
}

/** Common +CME ERROR codes (3GPP TS 27.007 §9.2), shown as a tooltip. */
const CME_ERRORS: Record<number, string> = {
  0: 'phone failure',
  3: 'operation not allowed',
  4: 'operation not supported',
  10: 'SIM not inserted',
  11: 'SIM PIN required',
  12: 'SIM PUK required',
  13: 'SIM failure',
  14: 'SIM busy',
  15: 'SIM wrong',
  16: 'incorrect password',
  30: 'no network service',
  50: 'incorrect parameters',
  100: 'unknown',
};

/** Human meaning of a final result code, or '' when there is nothing to add. */
export function describeFinalResult(code: string): string {
  const cme = code.match(/^\+CME ERROR:\s*(\d+)\s*$/);
  if (cme) return CME_ERRORS[Number(cme[1])] ?? '';
  return '';
}

const PREFIX_CHARS = '+^*$%#';

/** True for lines such as "+CSQ: 20,99", "^SYSINFO: …", "$QCUSATP: 1". */
export function isPrefixedLine(line: string): boolean {
  const first = line.trimStart()[0];
  return first !== undefined && PREFIX_CHARS.includes(first);
}

/** Name of a prefixed line: the text before ':' ("+CSQ: 20,99" -> "+CSQ"). */
export function lineName(line: string): string {
  const trimmed = line.trim();
  const colon = trimmed.indexOf(':');
  return (colon >= 0 ? trimmed.slice(0, colon) : trimmed).trim().toUpperCase();
}

/**
 * Name of a command: the text after "AT" up to the first '=', '?' or the end
 * ("AT+CSIM=10,…" -> "+CSIM", "AT+CPIN?" -> "+CPIN", "ATE0" -> "E0").
 */
export function commandName(command: string): string {
  const trimmed = command.trim();
  const body = /^AT/i.test(trimmed) ? trimmed.slice(2) : trimmed;
  const end = body.search(/[=?]/);
  return (end >= 0 ? body.slice(0, end) : body).trim().toUpperCase();
}

export interface PendingCommand {
  /** Command text as written to the modem, without line ending. */
  text: string;
  /** True once the echo was seen, so a later identical line is a response. */
  echoSeen?: boolean;
}

/**
 * Classifies one assembled line:
 * 1. with a command pending, a line equal to the command is its echo;
 * 2. final result codes end the pending command;
 * 3. with a command pending, other lines are its response, unless they are
 *    prefixed lines whose name differs from the command's (URCs);
 * 4. with no command pending, every line is a URC.
 */
export function classifyLine(line: string, pending: PendingCommand | null): LineClass {
  const trimmed = line.trim();
  if (pending && !pending.echoSeen && trimmed.toUpperCase() === pending.text.trim().toUpperCase()) {
    return 'echo';
  }
  if (!pending) return 'urc';
  if (parseFinalResult(trimmed)) return 'final';
  if (isPrefixedLine(trimmed) && lineName(trimmed) !== commandName(pending.text)) return 'urc';
  return 'response';
}
