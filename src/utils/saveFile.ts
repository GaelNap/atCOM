/**
 * Saving an export: card-trace's saveExportFile without its "next to the
 * loaded trace" folder step (atCOM exports a live session, not a file). The
 * save dialog opens with the name filled in; browsers without it get a
 * regular download.
 */
import type { ExportDestination } from '../types';

/** Copied from card-trace (src/utils/hexExporter.ts). */
export function downloadTextFile(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/** Copied from card-trace (src/utils/hexExporter.ts). */
async function writeToHandle(handle: FileSystemFileHandle, content: string): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

/**
 * Writes an export where the user points the save dialog, or hands it to the
 * browser's downloads when the dialog does not exist. Returns where the file
 * went, or null when the user cancelled.
 */
export async function saveExportFile(
  content: string,
  fileName: string,
  description = 'Text file',
  extension = '.txt'
): Promise<ExportDestination | null> {
  if ('showSaveFilePicker' in window) {
    try {
      const handle = await (window as Window).showSaveFilePicker({
        id: 'atcom-exports',
        suggestedName: fileName,
        types: [{ description, accept: { 'text/plain': [extension] } }],
      });
      await writeToHandle(handle, content);
      return { kind: 'picker', fileName: handle.name };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return null;
      console.warn('showSaveFilePicker failed, falling back to a download:', err);
    }
  }

  downloadTextFile(content, fileName);
  return { kind: 'download', fileName };
}
