/** Line assembly: splitting on every terminator, chunk boundaries and the tail flush. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LineAssembler, type AssembledLine } from '../src/at/lineAssembler';
import { textToBytes } from '../src/utils/hex';

function collect() {
  const lines: AssembledLine[] = [];
  const assembler = new LineAssembler(l => lines.push(l), { flushMs: 300 });
  const push = (text: string, t = 1) => assembler.push(textToBytes(text), t);
  return { lines, assembler, push };
}

describe('LineAssembler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('splits on CRLF, LF and CR and skips empty lines', () => {
    const { lines, push } = collect();
    push('AT\r\r\nOK\r\n+CSQ: 20,99\nRING\rX\r\n');
    expect(lines.map(l => l.text)).toEqual(['AT', 'OK', '+CSQ: 20,99', 'RING', 'X']);
  });

  it('keeps the framing bytes of a line for the HEX view', () => {
    const { lines, push } = collect();
    push('\r\nOK\r\n');
    expect(lines).toHaveLength(1);
    expect(lines[0].hex).toBe('0D0A4F4B0D0A');
  });

  it('reassembles lines split across chunks', () => {
    const { lines, push } = collect();
    push('\r\n+CSIM: 6,"01');
    expect(lines).toHaveLength(0);
    push('9000"\r\n\r', 2);
    push('\nOK\r\n', 3);
    expect(lines.map(l => l.text)).toEqual(['+CSIM: 6,"019000"', 'OK']);
    expect(lines[0].t).toBe(2);
    expect(lines[1].t).toBe(3);
  });

  it('flushes an unterminated tail after 300 ms of silence', () => {
    const { lines, push } = collect();
    push('\r\n> ');
    vi.advanceTimersByTime(299);
    expect(lines).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(lines.map(l => l.text)).toEqual(['> ']);
  });

  it('restarts the silence timer on every chunk', () => {
    const { lines, push } = collect();
    push('+CSIM: 4,');
    vi.advanceTimersByTime(200);
    push('"9000"');
    vi.advanceTimersByTime(200);
    expect(lines).toHaveLength(0);
    push('\r\n');
    expect(lines.map(l => l.text)).toEqual(['+CSIM: 4,"9000"']);
    vi.advanceTimersByTime(1000);
    expect(lines).toHaveLength(1);
  });

  it('keeps a CRLF split between two chunks with its line', () => {
    const { lines, push } = collect();
    push('\r\nOK\r', 1);
    expect(lines).toHaveLength(0);
    push('\n', 2);
    push('\r\nRING\r\n', 3);
    expect(lines.map(l => [l.text, l.hex, l.t])).toEqual([
      ['OK', '0D0A4F4B0D0A', 1],
      ['RING', '0D0A52494E470D0A', 3],
    ]);
  });

  it('emits a line ending in a chunk-final CR when the next chunk does not start with LF', () => {
    const { lines, push } = collect();
    push('AT\r', 1);
    push('\r\nOK\r\n', 2);
    expect(lines.map(l => [l.text, l.hex, l.t])).toEqual([
      ['AT', '41540D', 1],
      ['OK', '0D0A4F4B0D0A', 2],
    ]);
  });

  it('emits a CR-terminated line on silence when no LF follows', () => {
    const { lines, push } = collect();
    push('\r\nOK\r', 5);
    vi.advanceTimersByTime(300);
    expect(lines.map(l => [l.text, l.hex, l.t])).toEqual([['OK', '0D0A4F4B0D', 5]]);
  });

  it('flush() emits the pending tail immediately', () => {
    const { lines, assembler, push } = collect();
    push('partial');
    assembler.flush();
    expect(lines.map(l => l.text)).toEqual(['partial']);
  });
});
