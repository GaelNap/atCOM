export interface TraceItem {
  id: number;
  instructionName: string;
  commandHex: string;
  responseHex: string;
  timestamp: number;
  formattedTime: string;
}

export interface TimestampedChunk {
  hex: string;
  timestamp: number;
  formattedTime: string;
  direction: 'outgoing' | 'incoming';
  channel: number;
  itemIndex: number;
}

/** Where an export was written. */
export interface ExportDestination {
  /**
   * 'folder'   — written straight into the loaded trace's folder
   * 'picker'   — written where the user pointed the save dialog
   * 'download' — handed to the browser's download folder
   */
  kind: 'folder' | 'picker' | 'download';
  fileName: string;
  folderName?: string;
}

export interface GsmExportResult {
  count: number;
  /** Null when the user cancelled the save. */
  destination: ExportDestination | null;
}

export interface TlsExportResult {
  count: number;
  dnsCount: number;
  destination: ExportDestination | null;
}

export interface TableExportResult {
  count: number;
  destination: ExportDestination | null;
}
