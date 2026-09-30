/**
 * The three exports of an atCOM session: the terminal log as text, the APDU
 * table in card-trace's "Export Table" format, and an ME/CARD text trace that
 * card-trace opens directly (its modemSimParser format).
 */
import type { AtExchange, LogEntry, LogKind } from '../types';
import { spacedHex } from './hex';
import { formatTimestamp } from './time';

/** AT+CSIM exchanges, in order: the rows of the APDU tab and of the APDU exports. */
export function csimExchanges(exchanges: AtExchange[]): AtExchange[] {
  return exchanges.filter(ex => ex.csim);
}

const LOG_MARKERS: Record<LogKind, string> = {
  TX: '>>',
  RX: '<<',
  OK: '<<',
  ERR: '<<',
  URC: '!!',
  INFO: '--',
};

/**
 * One line per log entry: "12:34:56.789  >>  AT+CSIM=10,…". Lines atCOM wrote
 * itself (timeouts, send failures) are marked "--" like the INFO lines.
 */
export function formatLog(entries: LogEntry[], options: { includeEcho?: boolean } = {}): string {
  return (
    entries
      .filter(e => options.includeEcho || !e.echo)
      .map(e => {
        const marker = e.kind === 'ERR' && !e.hex ? '--' : LOG_MARKERS[e.kind];
        return `${e.time}  ${marker}  ${e.text}`;
      })
      .join('\n') + '\n'
  );
}

/** Instruction name as shown in the APDU tab and the table export. */
export function apduInstructionName(ex: AtExchange): string {
  return ex.csim?.command.instructionName ?? '—';
}

/**
 * Exactly card-trace's "Export Table": a tab-separated header, then one row
 * per exchange, hex without separators, response = data + SW.
 */
export function formatApduTable(exchanges: AtExchange[]): string {
  const header = 'ETSI Instruction\tTimestamp\tAPDU Command\tAPDU Response';
  const rows = csimExchanges(exchanges).map(
    ex => `${apduInstructionName(ex)}\t${ex.sentTime}\t${ex.csim!.command.hex}\t${ex.csim!.response?.hex ?? ''}`
  );
  return [header, ...rows].join('\n');
}

const ME_TO_CARD = `>>> ME -> CARD ${'>'.repeat(37)}`;
const CARD_TO_ME = `<<< CARD -> ME ${'<'.repeat(37)}`;

/** "00 70 00 00 01 " — uppercase, space-separated, with the trailing space of card-trace's samples. */
function traceBytes(hex: string): string {
  return `${spacedHex(hex)} `;
}

/**
 * ME/CARD text trace, one block per direction, blank line after each block:
 *
 *   >>> ME -> CARD >>>>>>…>>> 12:34:56.789
 *   00 70 00 00 01
 *   MANAGE CHANNEL
 *
 *   <<< CARD -> ME <<<<<<…<<< 12:34:56.851
 *   01 90 00
 *   OK
 */
export function formatMeCardTrace(exchanges: AtExchange[]): string {
  const lines: string[] = [];
  for (const ex of csimExchanges(exchanges)) {
    const { command, response } = ex.csim!;
    // Whole bytes only: card-trace reads a line with a lone hex digit as a label.
    const commandHex = command.hex.slice(0, command.hex.length - (command.hex.length % 2));
    if (!commandHex) continue;
    lines.push(`${ME_TO_CARD} ${ex.sentTime}`, traceBytes(commandHex), command.instructionName.replace(/\s*\(.*\)$/, ''), '');
    const responseHex = response ? response.hex.slice(0, response.hex.length - (response.hex.length % 2)) : '';
    if (response && responseHex) {
      const ok = response.swTone === 'success' || response.swTone === 'info';
      lines.push(
        `${CARD_TO_ME} ${formatTimestamp(ex.finishedAt ?? ex.sentAt)}`,
        traceBytes(responseHex),
        ok ? 'OK' : `ERROR ${response.sw || '—'}`,
        ''
      );
    }
  }
  return lines.join('\r\n') + (lines.length ? '\r\n' : '');
}
