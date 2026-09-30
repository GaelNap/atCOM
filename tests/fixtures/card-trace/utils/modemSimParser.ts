/**
 * Parser for plain-text modem <-> SIM traces, the second file format the
 * application accepts next to XTI.
 *
 * Every exchange is written as two blocks, one per direction:
 *
 *   >>> ME -> CARD >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
 *   00 A4 00 04 02 3F 00
 *   SELECT
 *           <indented interpretation lines, optional>
 *
 *   <<< CARD -> ME <<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<
 *   61 2F
 *   OK + DATA
 *
 * ME -> CARD carries the APDU command, CARD -> ME the APDU response (data
 * followed by the status word). Each block is one hex line, then the tool's
 * own one-line interpretation, then indented detail lines that the
 * application re-derives from the bytes itself and therefore ignores here.
 *
 * The result uses the same TraceItem shape the XTI parser produces, so the
 * APDU exchanges, Session overview and TLS parser tabs and all exports work
 * on both formats without any further change.
 */
import type { TraceItem } from '../types';
import { getEtsiInstructionName } from './etsiInstructions';
import { combineInstructionNames } from './instructionName';
import { extractFormattedTime, parseTimestampValue } from './traceTime';

export type ModemSimDirection = 'command' | 'response';

export interface ModemSimBlock {
  direction: ModemSimDirection;
  /** APDU bytes as one uppercase hex string, without separators. */
  hex: string;
  /** The one-line interpretation printed by the trace tool, if any. */
  label: string;
  timestamp: number;
  formattedTime: string;
  /** 1-based line number of the direction header, for diagnostics. */
  line: number;
}

/**
 * Direction headers. Only whitespace and the >>>/<<< markers may precede the
 * device names, which keeps the indented "DEVICE:ME -> UICC" interpretation
 * lines from being mistaken for headers.
 */
const COMMAND_HEADER_RE = /^[\s>]*\b(?:ME|TERMINAL|DTE)\s*-+>\s*(?:CARD|UICC|SIM)\b/i;
const RESPONSE_HEADER_RE = /^[\s<]*\b(?:CARD|UICC|SIM)\s*-+>\s*(?:ME|TERMINAL|DTE)\b/i;

const HEX_LINE_RE = /^[0-9A-Fa-f]{2}(?:\s*[0-9A-Fa-f]{2})*$/;

function headerDirection(line: string): ModemSimDirection | null {
  if (COMMAND_HEADER_RE.test(line)) return 'command';
  if (RESPONSE_HEADER_RE.test(line)) return 'response';
  return null;
}

/**
 * Returns the line's bytes as one uppercase hex string, or null if the line is
 * not hex. The separators of the source file are dropped so trace items hold
 * the same continuous hex an XTI file provides.
 */
function asHexLine(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed || !HEX_LINE_RE.test(trimmed)) return null;
  const digits = trimmed.replace(/\s+/g, '');
  if (digits.length === 0 || digits.length % 2 !== 0) return null;
  return digits.toUpperCase();
}

/**
 * Reads a timestamp off a direction header, for trace tools that print one.
 * Only a printed clock time (optionally preceded by a date) counts, so a bare
 * number such as a channel or block index is never mistaken for a time.
 */
const HEADER_TIME_RE =
  /\d{1,2}[/\-.]\d{1,2}[/\-.]\d{4}\s+\d{1,2}:\d{2}:\d{2}(?:[:.]\d+)?|\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?|\d{1,2}:\d{2}:\d{2}(?:[:.]\d+)?/;

function headerTime(line: string): { timestamp: number; formattedTime: string } {
  const match = line.match(HEADER_TIME_RE);
  if (!match) return { timestamp: 0, formattedTime: '' };
  return {
    timestamp: parseTimestampValue(match[0]),
    formattedTime: extractFormattedTime(match[0]),
  };
}

/** Splits the trace into its direction blocks, in file order. */
export function parseModemSimBlocks(content: string): ModemSimBlock[] {
  const lines = content.split(/\r?\n/);
  const blocks: ModemSimBlock[] = [];

  for (let i = 0; i < lines.length; i++) {
    const direction = headerDirection(lines[i]);
    if (!direction) continue;

    const { timestamp, formattedTime } = headerTime(lines[i]);
    const hexParts: string[] = [];
    let label = '';

    // The block runs to the next direction header: the APDU bytes first
    // (wrapped over several lines in some traces), then the tool's one-line
    // interpretation. Indented lines are its byte-by-byte interpretation,
    // which the application re-derives from the hex itself.
    let j = i + 1;
    for (; j < lines.length && headerDirection(lines[j]) === null; j++) {
      const line = lines[j];
      if (!line.trim() || /^\s/.test(line)) continue;

      const hex = asHexLine(line);
      if (hex) {
        hexParts.push(hex);
        continue;
      }
      label = line.trim();
      break;
    }

    blocks.push({
      direction,
      hex: hexParts.join(''),
      label,
      timestamp,
      formattedTime,
      line: i + 1,
    });
    i = j - 1;
  }

  return blocks;
}

interface Exchange {
  command?: ModemSimBlock;
  response?: ModemSimBlock;
}

/**
 * Pairs each ME -> CARD block with the CARD -> ME block that answers it.
 * A command without a response, or a response without a command, still
 * produces its own item so nothing is dropped from the trace.
 */
function pairBlocks(blocks: ModemSimBlock[]): Exchange[] {
  const exchanges: Exchange[] = [];
  let open: Exchange | null = null;

  for (const block of blocks) {
    if (block.direction === 'command') {
      open = { command: block };
      exchanges.push(open);
      continue;
    }
    if (open && !open.response) {
      open.response = block;
    } else {
      exchanges.push({ response: block });
    }
    open = null;
  }

  return exchanges;
}

/** True when the content looks like a modem <-> SIM text trace. */
export function isModemSimContent(content: string): boolean {
  const lines = content.split(/\r?\n/);
  let commands = 0;
  let responses = 0;

  for (const line of lines) {
    const direction = headerDirection(line);
    if (direction === 'command') commands++;
    else if (direction === 'response') responses++;
    if (commands > 0 && responses > 0) return true;
  }

  return commands + responses > 0;
}

export function parseModemSimContent(content: string): TraceItem[] {
  return pairBlocks(parseModemSimBlocks(content)).map((exchange, id) => {
    const { command, response } = exchange;

    const commandName = command
      ? command.label || getEtsiInstructionName(command.hex)
      : '';
    const responseName = response?.label ?? '';

    return {
      id,
      instructionName: combineInstructionNames(commandName, responseName),
      commandHex: command?.hex ?? '',
      responseHex: response?.hex ?? '',
      timestamp: command?.timestamp || response?.timestamp || 0,
      formattedTime: command?.formattedTime || response?.formattedTime || '',
    };
  });
}
