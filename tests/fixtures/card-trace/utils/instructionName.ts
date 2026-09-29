/**
 * Naming of the trace rows, shared by the XTI and ME/CARD text parsers.
 *
 * Trace tools label both halves of an exchange: the command half names the
 * instruction (SELECT, FETCH, TERMINAL RESPONSE...) while the response half
 * often only restates the status word ("OK + PROACTIVE, DATA", "SW 9000").
 * That is already visible in the response bytes, so it is left out of the
 * instruction name. A response label that says anything else is kept: the
 * proactive command a FETCH returned, or an error the card reported.
 */

/**
 * Response labels that only say the command succeeded. A label reporting a
 * failure (KO, ERROR, ...) is kept: it is the only place a failed exchange
 * shows up in the instruction column.
 */
const SUCCESS_LABEL_RE = /^(ok|sw)\b/i;

/** A label made of nothing but hex bytes, e.g. "9000" or "61 2F". */
const HEX_ONLY_RE = /^[0-9a-f]{2}(?:[\s:-]?[0-9a-f]{2})*$/i;

/** True when a response label only describes a successful status word. */
export function isStatusWordLabel(label: string): boolean {
  const text = label.trim();
  if (!text) return true;
  if (SUCCESS_LABEL_RE.test(text)) return true;
  if (HEX_ONLY_RE.test(text)) return true;
  return /status\s*word/i.test(text);
}

/**
 * Builds the name shown in the ETSI instruction column: the instruction, plus
 * what the card answered when that adds something (a proactive command name).
 */
export function combineInstructionNames(commandLabel: string, responseLabel: string): string {
  const command = commandLabel.trim();
  const response = responseLabel.trim();

  if (!command) return response || '—';
  if (!response || response === command || isStatusWordLabel(response)) return command;

  return `${command} - ${response}`;
}
