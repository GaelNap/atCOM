/**
 * atCOM's fake modem: an in-process emulator of a USB modem's AT port, so the
 * app can be developed, tested and demoed without hardware.
 *
 * Plain JavaScript with no Node or browser dependency (bytes are Uint8Array,
 * text is latin1), because the same emulator sits in two places:
 *   - behind the bridge's virtual port FAKE0 (atcom-bridge.mjs --fake);
 *   - inside the web app's virtual bridge (src/bridge/virtualBridge.ts), the
 *     mode used on bolt.new / StackBlitz or any static host.
 *
 * It echoes input like a real modem (ATE0 turns echo off), answers a fixed
 * command set, emits a few URCs (+CEREG: 1 after 2 s, RING every 30 s) and
 * splits every answer in two chunks to exercise the line assembler.
 */

export const FAKE_PATH = 'FAKE0';

/** The fake port as listed next to the real ones. */
export const FAKE_PORT_INFO = Object.freeze({ path: FAKE_PATH, friendlyName: 'atCOM fake modem', manufacturer: 'atCOM' });

/** 32 bytes of deterministic GET RESPONSE data: a small ProfileInfoListResponse. */
export const FAKE_GET_RESPONSE = 'BF2D1DA01BE3195A0A983310478407000050089F700101920750726F66696C65';

/** latin1: one byte per UTF-16 code unit, like Buffer.from(text, 'latin1'). */
function textToBytes(text) {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

function bytesToText(bytes) {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return out;
}

export class FakeModem {
  /** @param {(bytes: Uint8Array) => void} onData receives what the modem sends */
  constructor(onData) {
    this.onData = onData;
    this.echo = true;
    this.buffer = '';
    this.queue = Promise.resolve();
    this.timers = new Set();
    this.closed = false;
    this.later(2000, () => this.send('\r\n+CEREG: 1\r\n'));
    this.ring = setInterval(() => this.send('\r\nRING\r\n'), 30000);
  }

  later(ms, fn) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (!this.closed) fn();
    }, ms);
    this.timers.add(timer);
  }

  wait(ms) {
    return new Promise(ok => this.later(ms, ok));
  }

  send(text) {
    if (!this.closed) this.onData(textToBytes(text));
  }

  /** Sends an answer in two chunks split at a random point. */
  async sendSplit(text) {
    const cut = 1 + Math.floor(Math.random() * Math.max(1, text.length - 1));
    this.send(text.slice(0, cut));
    await this.wait(5 + Math.floor(Math.random() * 20));
    this.send(text.slice(cut));
  }

  /** Bytes written to the modem: commands and their line endings. */
  write(bytes) {
    const text = bytesToText(bytes);
    if (this.echo) this.later(2, () => this.send(text));
    for (const ch of text) {
      if (ch === '\r' || ch === '\n') {
        const line = this.buffer.trim();
        this.buffer = '';
        if (line) this.queue = this.queue.then(() => this.handle(line)).catch(() => undefined);
      } else {
        this.buffer += ch;
      }
    }
  }

  async answer(lines, final, delayMs = 20 + Math.floor(Math.random() * 40)) {
    await this.wait(delayMs);
    const text = [...lines, final].map(l => `\r\n${l}\r\n`).join('');
    await this.sendSplit(text);
  }

  async handle(line) {
    const cmd = line.toUpperCase();
    if (cmd === 'AT') return this.answer([], 'OK');
    if (cmd === 'ATE0' || cmd === 'ATE1') {
      await this.answer([], 'OK');
      this.echo = cmd === 'ATE1';
      return;
    }
    if (cmd.startsWith('AT+CFUN=')) return this.answer([], 'OK', 300);
    if (cmd.startsWith('AT+CEREG=') || cmd.startsWith('AT+CGDCONT=')) return this.answer([], 'OK');
    if (cmd === 'AT+CSQ') return this.answer(['+CSQ: 20,99'], 'OK');
    if (cmd === 'AT+CPIN?') return this.answer(['+CPIN: READY'], 'OK');
    if (cmd === 'AT+CGDCONT?') return this.answer(['+CGDCONT: 1,"IP","bicsapn","0.0.0.0",0,0'], 'OK');
    if (cmd === 'AT+QCCID') return this.answer(['+QCCID: 89330100000000000001'], 'OK');
    if (cmd === 'AT+SLOW') return this.answer([], 'OK', 8000);
    if (cmd === 'AT+FAIL') return this.answer([], '+CME ERROR: 3');
    if (cmd.startsWith('AT+CSIM=')) return this.csim(line.slice('AT+CSIM='.length));
    return this.answer([], 'ERROR');
  }

  async csim(params) {
    const m = params.match(/^\s*(\d+)\s*,\s*"([0-9A-Fa-f]*)"\s*$/);
    if (!m || Number(m[1]) !== m[2].length) return this.answer([], '+CME ERROR: 50');
    // Anything shorter than a 4-byte header falls through to 6D00.
    const apdu = m[2].length >= 8 && m[2].length % 2 === 0 ? m[2].toUpperCase() : '';
    const ins = apdu.slice(2, 4);
    const p1 = apdu.slice(4, 6);
    let rsp;
    if (ins === '70') rsp = p1 === '80' ? '9000' : '019000';
    else if (ins === 'A4' || ins === 'AA') rsp = '9000';
    else if (ins === 'E2') rsp = '6120';
    else if (ins === 'C0') rsp = `${FAKE_GET_RESPONSE}9000`;
    else if (ins === 'F2') rsp = '620482029000';
    else if (ins === 'CA') rsp = '9F7001019000';
    else rsp = '6D00';
    return this.answer([`+CSIM: ${rsp.length},"${rsp}"`], 'OK');
  }

  /** Stops every pending answer and URC timer. */
  close() {
    this.closed = true;
    clearInterval(this.ring);
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }
}
