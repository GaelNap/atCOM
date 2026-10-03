/**
 * Shared shapes of atCOM: serial settings, the terminal log, AT command
 * exchanges, sequences and run progress. Kept in one place so the protocol
 * layers (at/, sequence/, bridge/) and the components agree on them.
 */

export type Parity = 'none' | 'even' | 'odd' | 'mark' | 'space';
export type FlowControl = 'none' | 'rtscts' | 'xonxoff';
export type LineEnding = 'cr' | 'crlf' | 'lf';

export interface PortSettings {
  path: string;
  /** Default 115200. */
  baudRate: number;
  /** Default 8. */
  dataBits: 5 | 6 | 7 | 8;
  /** Default 1. */
  stopBits: 1 | 1.5 | 2;
  /** Default 'none'. */
  parity: Parity;
  /** Default 'none'. */
  flowControl: FlowControl;
  /** Default true. */
  dtr: boolean;
  /** Default true. */
  rts: boolean;
}

export const DEFAULT_PORT_SETTINGS: PortSettings = {
  path: '',
  baudRate: 115200,
  dataBits: 8,
  stopBits: 1,
  parity: 'none',
  flowControl: 'none',
  dtr: true,
  rts: true,
};

/** One serial port as listed by the bridge. */
export interface SerialPortInfo {
  path: string;
  friendlyName: string;
  manufacturer?: string;
  serialNumber?: string;
  vendorId?: string;
  productId?: string;
}

/**
 * Kind of a terminal line:
 * TX   — bytes written to the modem
 * RX   — response line of the pending command (or its echo)
 * OK   — final result code, success
 * ERR  — final result code, error, or a timeout
 * URC  — unsolicited result code
 * INFO — message from atCOM itself (port opened, run started…)
 */
export type LogKind = 'TX' | 'RX' | 'OK' | 'ERR' | 'URC' | 'INFO';

export interface LogEntry {
  id: number;
  kind: LogKind;
  /** Epoch milliseconds. */
  t: number;
  /** hh:mm:ss.mmm */
  time: string;
  text: string;
  /** Raw bytes of the line as uppercase hex, for the HEX view (empty for INFO). */
  hex: string;
  /** True for the modem's echo of the command, hidden unless "Show echo". */
  echo?: boolean;
  /** Exchange this line belongs to, if any. */
  exchangeId?: number;
}

export type ExchangeStatus = 'pending' | 'ok' | 'error' | 'timeout' | 'aborted';

/** Decoded APDU command of an AT+CSIM exchange. */
export interface CsimCommand {
  /** APDU bytes as uppercase hex, no separators. */
  hex: string;
  /** Length announced in AT+CSIM=<len>. */
  declaredLength: number;
  /** False when <len> differs from the number of hex digits. */
  lengthOk: boolean;
  cla: string;
  ins: string;
  p1: string;
  p2: string;
  /** Lc as hex, or '' when absent. */
  lc: string;
  /** Le as hex, or '' when absent. */
  le: string;
  /** Command data field as hex. */
  data: string;
  /** ISO 7816-4 case 1–4, or 0 when the length fits none of them. */
  apduCase: 0 | 1 | 2 | 3 | 4;
  instructionName: string;
}

export type SwTone = 'success' | 'info' | 'warning' | 'error';

/** Decoded APDU response of an AT+CSIM exchange. */
export interface CsimResponse {
  /** Full response (data + SW) as uppercase hex. */
  hex: string;
  declaredLength: number;
  lengthOk: boolean;
  data: string;
  /** Status word as 4 hex digits, or '' when the response is too short. */
  sw: string;
  swMeaning: string;
  swTone: SwTone;
}

export interface CsimExchange {
  command: CsimCommand;
  /** Null when the modem answered with an error and no +CSIM: line. */
  response: CsimResponse | null;
}

/** One command sent to the modem and everything it answered. */
export interface AtExchange {
  id: number;
  /** Command as typed (hex digits for HEX sends). */
  command: string;
  hex: boolean;
  /** Epoch ms of the write. */
  sentAt: number;
  sentTime: string;
  /** The modem's echo of the command, when it echoed. */
  echo?: string;
  /** Response lines (neither echo, nor final code, nor URC). */
  lines: string[];
  /** Final result code line, or a timeout / abort description. */
  final: string;
  status: ExchangeStatus;
  finishedAt?: number;
  /** True when another client (or a replayed backlog) sent it. */
  external?: boolean;
  /** Present for AT+CSIM commands. */
  csim?: CsimExchange;
}

// ---------------------------------------------------------------------------
// Sequences
// ---------------------------------------------------------------------------

export interface SequenceRow {
  /** Stable key within the loaded list. */
  id: number;
  /** Original INI section number ([n]). */
  section: number;
  enabled: boolean;
  command: string;
  /** Null = use the sequence's default delay. */
  delayMs: number | null;
  hex: boolean;
  enter: boolean;
  /** Null = use the sequence's default timeout. */
  timeoutMs: number | null;
  /** Optional label (atCOM extension). */
  name: string;
  /** Optional regex the joined response must match (atCOM extension). */
  expect: string;
}

export interface Sequence {
  fileName: string;
  runTimes: number;
  defaultDelayMs: number;
  defaultTimeoutMs: number;
  stopOnError: boolean;
  rows: SequenceRow[];
}

export type RowStatus = 'idle' | 'sent' | 'ok' | 'error' | 'timeout' | 'skip';

export type RunState = 'idle' | 'running' | 'stopping' | 'done' | 'stopped' | 'failed';

export interface RunProgress {
  state: RunState;
  /** 1-based current run. */
  run: number;
  runTimes: number;
  /** 1-based position of the current command among the enabled ones. */
  index: number;
  /** Number of enabled commands. */
  total: number;
  currentRowId: number | null;
  currentCommand: string;
  okCount: number;
  errorCount: number;
  timeoutCount: number;
  /** Status of every row in the latest run. */
  rowStatus: Record<number, RowStatus>;
  /** Last response snippet of every row. */
  rowResponse: Record<number, string>;
  startedAt: number;
  finishedAt?: number;
  /** Position of the command that failed the run (stopOnError). */
  failedAt?: number;
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

/** Where an export was written (same shape as card-trace's). */
export interface ExportDestination {
  /**
   * 'picker'   — written where the user pointed the save dialog
   * 'download' — handed to the browser's download folder
   */
  kind: 'picker' | 'download';
  fileName: string;
}

export interface ExportResult {
  count: number;
  /** Null when the user cancelled the save. */
  destination: ExportDestination | null;
}

// ---------------------------------------------------------------------------
// UI settings
// ---------------------------------------------------------------------------

export type TabId = 'port' | 'terminal' | 'sequence' | 'apdu';

/** Terminal toggles and preferences, persisted between sessions. */
export interface UiSettings {
  showTime: boolean;
  showEcho: boolean;
  hexView: boolean;
  autoScroll: boolean;
  sendWithEnter: boolean;
  sendHex: boolean;
  /** Advanced: what "Send with Enter" appends. */
  lineEnding: LineEnding;
  activeTab: TabId;
}

export const DEFAULT_UI_SETTINGS: UiSettings = {
  showTime: true,
  showEcho: false,
  hexView: false,
  autoScroll: true,
  sendWithEnter: true,
  sendHex: false,
  lineEnding: 'cr',
  activeTab: 'port',
};
