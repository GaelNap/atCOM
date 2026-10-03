#!/usr/bin/env node
/**
 * atCOM local serial bridge.
 *
 * Browsers cannot open COM ports by themselves (and Web Serial offers no port
 * names), so this small bridge does the serial I/O for the atCOM web app: it
 * lists the machine's serial ports, opens the one the app asks for, writes
 * the bytes the app sends and streams everything it reads back over
 * Server-Sent Events. It follows card-trace's simtrace2-bridge.mjs: same
 * logging, same CORS headers, same "backlog then live" SSE stream.
 *
 * Usage:
 *   node atcom-bridge.mjs [--fake] [--sequences <dir>]
 *
 *   --fake             add a virtual port FAKE0 backed by the fake modem of
 *                      fake-modem.mjs (works even when serialport is not
 *                      installed)
 *   --sequences <dir>  folder served by GET /sequences (default: ../sequences
 *                      next to this file)
 *   port: 8733, override with the ATCOM_BRIDGE_PORT environment variable
 *
 * Endpoints (CORS: *), bound to 127.0.0.1 only:
 *   GET  /status           { running, version, open, port, settings, clients, fake }
 *   GET  /ports            serial ports with friendly names
 *   POST /open             { path, baudRate, dataBits, stopBits, parity, flowControl, dtr, rts }
 *   POST /close            close the open port
 *   POST /send             { hex, src? } write these exact bytes
 *   POST /signals          { dtr?, rts? }
 *   GET  /sequences        *.ini files of the sequences folder
 *   GET  /sequences/:name  one of them, as text
 *   GET  /stream           Server-Sent Events: status, then backlog, then live
 *                          tx / rx / status / signals events
 */
import { createServer } from 'http';
import { readdir, readFile, stat } from 'fs/promises';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { FAKE_PATH, FAKE_PORT_INFO, FakeModem } from './fake-modem.mjs';

const VERSION = '0.1.0';
const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.ATCOM_BRIDGE_PORT ?? 8733);
const BACKLOG_MAX = 5000;

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: node atcom-bridge.mjs [--fake] [--sequences <dir>]');
  console.log('  --fake             add the virtual port FAKE0 (built-in fake modem)');
  console.log('  --sequences <dir>  folder of .ini sequences served to the app (default ../sequences)');
  console.log('  ATCOM_BRIDGE_PORT  environment variable to change the HTTP port (default 8733)');
  process.exit(0);
}
const FAKE = args.includes('--fake');
const seqIndex = args.indexOf('--sequences');
const SEQUENCES_DIR = seqIndex >= 0 && args[seqIndex + 1]
  ? resolve(process.cwd(), args[seqIndex + 1])
  : resolve(HERE, '..', 'sequences');

// serialport is loaded lazily so the bridge still starts with --fake on a
// machine where `npm install` was never run in local-bridge/.
let SerialPort = null;
try {
  ({ SerialPort } = await import('serialport'));
} catch (err) {
  if (!FAKE) {
    console.error('[bridge] The "serialport" package is not installed, so no COM port can be opened.');
    console.error('[bridge] Install it once with:  npm install --prefix local-bridge');
    console.error('[bridge] (or start the bridge with --fake to use the built-in fake modem)');
    console.error(`[bridge] details: ${err.message}`);
    process.exit(1);
  }
  console.log('[bridge] serialport is not installed — only the fake modem FAKE0 is available');
}

// ---------------------------------------------------------------------------
// SSE clients and backlog
// ---------------------------------------------------------------------------

// Event ids are "<boot>-<n>": after a bridge restart a client's Last-Event-ID
// names another boot, and it gets the whole (new) backlog instead of nothing.
const BOOT = Date.now().toString(36);
let eventSeq = 0;
const clients = new Set();
const backlog = [];

function sse(res, event, data, id) {
  res.write(`${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/** Records an event in the backlog and sends it to every connected client. */
function emit(event, data) {
  const entry = { seq: ++eventSeq, event, data };
  backlog.push(entry);
  if (backlog.length > BACKLOG_MAX) backlog.shift();
  for (const res of clients) sse(res, event, data, `${BOOT}-${entry.seq}`);
}

/** Sequence number after which a (re)connecting client needs the backlog. */
function replayAfter(lastEventId) {
  if (!lastEventId) return 0;
  const [boot, n] = String(lastEventId).split('-');
  return boot === BOOT && Number.isFinite(Number(n)) ? Number(n) : 0;
}

// ---------------------------------------------------------------------------
// Port state
// ---------------------------------------------------------------------------

/**
 * The open port, if any:
 *   { path, settings, openedAt, write(buf), set(signals), close(), kind }
 */
let current = null;
let signalsTimer = null;
let lastSignals = null;

function currentStatus() {
  return current
    ? { state: 'open', port: current.path, settings: current.settings, t: current.openedAt }
    : { state: 'idle' };
}

function describeSettings(s) {
  const parity = { none: 'N', even: 'E', odd: 'O', mark: 'M', space: 'S' }[s.parity] ?? '?';
  const flow = s.flowControl === 'rtscts' ? 'RTS/CTS' : s.flowControl === 'xonxoff' ? 'XON/XOFF' : 'no flow control';
  return `${s.baudRate} ${s.dataBits}${parity}${s.stopBits} · ${flow} · DTR ${s.dtr ? 'on' : 'off'} · RTS ${s.rts ? 'on' : 'off'}`;
}

function normalizeSettings(body) {
  const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
  const settings = {
    path: String(body.path ?? ''),
    baudRate: num(body.baudRate, 115200),
    dataBits: num(body.dataBits, 8),
    stopBits: num(body.stopBits, 1),
    parity: String(body.parity ?? 'none'),
    flowControl: String(body.flowControl ?? 'none'),
    dtr: body.dtr !== false,
    rts: body.rts !== false,
  };
  if (!settings.path) throw new HttpError(400, 'No port given — pick a COM port first.');
  if (![5, 6, 7, 8].includes(settings.dataBits)) throw new HttpError(400, `Unsupported data bits: ${settings.dataBits}`);
  if (![1, 1.5, 2].includes(settings.stopBits)) throw new HttpError(400, `Unsupported stop bits: ${settings.stopBits}`);
  if (!['none', 'even', 'odd', 'mark', 'space'].includes(settings.parity)) throw new HttpError(400, `Unsupported parity: ${settings.parity}`);
  if (!['none', 'rtscts', 'xonxoff'].includes(settings.flowControl)) throw new HttpError(400, `Unsupported flow control: ${settings.flowControl}`);
  if (!(settings.baudRate > 0)) throw new HttpError(400, `Unsupported baudrate: ${settings.baudRate}`);
  return settings;
}

function stopSignalPolling() {
  if (signalsTimer) clearInterval(signalsTimer);
  signalsTimer = null;
  lastSignals = null;
}

/** Forgets the open port after it closed (on request or unexpectedly). */
function dropCurrent(handle, status) {
  if (current !== handle) return;
  current = null;
  stopSignalPolling();
  emit('status', { ...status, t: Date.now() });
}

async function openSerial(settings) {
  if (!SerialPort) {
    throw new HttpError(503, 'The "serialport" package is not installed — run: npm install --prefix local-bridge');
  }
  const port = new SerialPort({
    path: settings.path,
    baudRate: settings.baudRate,
    dataBits: settings.dataBits,
    stopBits: settings.stopBits,
    parity: settings.parity,
    rtscts: settings.flowControl === 'rtscts',
    xon: settings.flowControl === 'xonxoff',
    xoff: settings.flowControl === 'xonxoff',
    autoOpen: false,
  });
  await new Promise((ok, fail) => port.open(err => (err ? fail(err) : ok())));
  await new Promise(ok => port.set({ dtr: settings.dtr, rts: settings.rts }, () => ok()));

  const handle = {
    kind: 'serial',
    path: settings.path,
    settings,
    openedAt: Date.now(),
    closing: false,
    write: buf =>
      new Promise((ok, fail) => {
        port.write(buf, err => (err ? fail(err) : port.drain(dErr => (dErr ? fail(dErr) : ok()))));
      }),
    set: signals => new Promise((ok, fail) => port.set(signals, err => (err ? fail(err) : ok()))),
    get: () => new Promise((ok, fail) => port.get((err, s) => (err ? fail(err) : ok(s)))),
    close: () =>
      new Promise(ok => {
        handle.closing = true;
        if (!port.isOpen) return ok();
        port.close(() => ok());
      }),
  };

  // Only the port the bridge currently tracks may feed the stream.
  port.on('data', chunk => {
    if (current === handle) emit('rx', { t: Date.now(), hex: chunk.toString('hex').toUpperCase() });
  });
  port.on('error', err => {
    if (current !== handle) return;
    console.error(`[bridge] ${settings.path} error: ${err.message}`);
    emit('status', { state: 'error', port: settings.path, message: `${settings.path}: ${err.message}`, t: Date.now() });
  });
  port.on('close', () => {
    if (handle.closing) return;
    console.log(`[bridge] ${settings.path} closed unexpectedly`);
    dropCurrent(handle, {
      state: 'closed',
      port: settings.path,
      message: `${settings.path} closed unexpectedly — was the modem unplugged or reset?`,
    });
  });
  return handle;
}

function openFake(settings) {
  const handle = {
    kind: 'fake',
    path: settings.path,
    settings,
    openedAt: Date.now(),
    write: async buf => modem.write(buf),
    set: async () => undefined,
    get: async () => ({ cts: true, dsr: true, dcd: false }),
    close: async () => modem.close(),
  };
  const modem = new FakeModem(bytes => {
    if (current === handle) emit('rx', { t: Date.now(), hex: Buffer.from(bytes).toString('hex').toUpperCase() });
  });
  return handle;
}

/** Emits a `signals` event whenever CTS / DSR / DCD change (best effort). */
function startSignalPolling(handle) {
  stopSignalPolling();
  const poll = async () => {
    if (current !== handle) return stopSignalPolling();
    try {
      const s = await handle.get();
      const next = { cts: !!s.cts, dsr: !!s.dsr, dcd: !!s.dcd };
      if (!lastSignals || next.cts !== lastSignals.cts || next.dsr !== lastSignals.dsr || next.dcd !== lastSignals.dcd) {
        lastSignals = next;
        emit('signals', next);
      }
    } catch {
      // Some drivers cannot report modem status lines; nothing to show then.
    }
  };
  void poll();
  signalsTimer = setInterval(poll, 500);
}

/**
 * Opening and closing run one after the other: two overlapping /open
 * requests would otherwise both open a port and leak the first one.
 */
let portOp = Promise.resolve();
function serialize(fn) {
  const run = portOp.then(fn, fn);
  portOp = run.catch(() => undefined);
  return run;
}

async function closeCurrent() {
  const handle = current;
  if (!handle) return false;
  current = null;
  stopSignalPolling();
  await handle.close().catch(() => undefined);
  console.log(`[bridge] closed ${handle.path}`);
  emit('status', { state: 'closed', port: handle.path, t: Date.now() });
  return true;
}

async function openPort(body) {
  const settings = normalizeSettings(body);
  await closeCurrent();
  let handle;
  try {
    handle = FAKE && settings.path === FAKE_PATH ? openFake(settings) : await openSerial(settings);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.error(`[bridge] cannot open ${settings.path}: ${err.message}`);
    throw new HttpError(500, `Cannot open ${settings.path}: ${err.message}`);
  }
  current = handle;
  console.log(`[bridge] opened ${settings.path} — ${describeSettings(settings)}`);
  emit('status', currentStatus());
  startSignalPolling(handle);
}

// ---------------------------------------------------------------------------
// Port list
// ---------------------------------------------------------------------------

async function listPorts() {
  const ports = [];
  if (FAKE) ports.push({ ...FAKE_PORT_INFO });
  if (SerialPort) {
    let found;
    try {
      found = await SerialPort.list();
    } catch (err) {
      // Keep the fake port usable on machines where enumeration fails
      // (e.g. Linux containers without udevadm).
      if (!FAKE) throw err;
      console.warn(`[bridge] cannot list the serial ports (${err.message}) — showing the fake modem only`);
      found = [];
    }
    for (const p of found) {
      // Windows names ports "Quectel USB AT Port (COM7)"; the path is shown
      // next to the name already, so the suffix is dropped.
      const friendly = (p.friendlyName ?? '').replace(/\s*\((COM\d+)\)\s*$/i, '').trim();
      ports.push({
        path: p.path,
        friendlyName: friendly || p.manufacturer || p.path,
        manufacturer: p.manufacturer,
        serialNumber: p.serialNumber,
        vendorId: p.vendorId,
        productId: p.productId,
      });
    }
  }
  return ports;
}

// ---------------------------------------------------------------------------
// Sequences folder
// ---------------------------------------------------------------------------

async function listSequences() {
  let names;
  try {
    names = await readdir(SEQUENCES_DIR);
  } catch {
    return [];
  }
  const files = [];
  for (const name of names.filter(n => n.toLowerCase().endsWith('.ini')).sort((a, b) => a.localeCompare(b))) {
    try {
      const s = await stat(join(SEQUENCES_DIR, name));
      if (s.isFile()) files.push({ name, size: s.size, mtime: s.mtime.toISOString() });
    } catch {
      // File vanished between readdir and stat — skip it.
    }
  }
  return files;
}

async function readSequence(name) {
  if (!name || /[/\\]/.test(name) || name.includes('..') || !name.toLowerCase().endsWith('.ini')) {
    throw new HttpError(400, 'Invalid sequence name — expected a plain file name ending in .ini');
  }
  try {
    return await readFile(join(SEQUENCES_DIR, name), 'utf8');
  } catch {
    throw new HttpError(404, `Sequence not found: ${name}`);
  }
}

// The fake modem behind FAKE0 lives in fake-modem.mjs, shared with the web
// app's virtual bridge (src/bridge/virtualBridge.ts).

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  // Lets a web app served from a public origin reach this loopback bridge
  // (Chrome's Private Network Access preflight).
  'Access-Control-Allow-Private-Network': 'true',
};

function json(res, status, body) {
  res.writeHead(status, { ...CORS, 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((ok, fail) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1_000_000) {
        fail(new HttpError(413, 'Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body.trim()) return ok({});
      try {
        ok(JSON.parse(body));
      } catch {
        fail(new HttpError(400, 'Request body is not valid JSON'));
      }
    });
    req.on('error', fail);
  });
}

function requireOpen() {
  if (!current) throw new HttpError(409, 'No port is open — open a COM port first.');
  return current;
}

async function route(req, res, url) {
  const { pathname } = url;

  if (req.method === 'GET' && pathname === '/status') {
    return json(res, 200, {
      running: true,
      version: VERSION,
      open: !!current,
      port: current?.path ?? null,
      settings: current?.settings ?? null,
      clients: clients.size,
      fake: FAKE,
    });
  }

  if (req.method === 'GET' && pathname === '/ports') {
    try {
      return json(res, 200, await listPorts());
    } catch (err) {
      throw new HttpError(500, `Cannot list the serial ports: ${err.message}`);
    }
  }

  if (req.method === 'POST' && pathname === '/open') {
    const body = await readJson(req);
    await serialize(() => openPort(body));
    return json(res, 200, { ok: true });
  }

  if (req.method === 'POST' && pathname === '/close') {
    return json(res, 200, { ok: true, wasOpen: await serialize(closeCurrent) });
  }

  if (req.method === 'POST' && pathname === '/send') {
    const body = await readJson(req);
    const hex = String(body.hex ?? '').replace(/\s+/g, '');
    if (!/^(?:[0-9A-Fa-f]{2})+$/.test(hex)) throw new HttpError(400, 'Expected { hex } with an even number of hex digits');
    const handle = requireOpen();
    const buf = Buffer.from(hex, 'hex');
    emit('tx', { t: Date.now(), hex: hex.toUpperCase(), ...(body.src ? { src: String(body.src) } : {}) });
    try {
      await handle.write(buf);
    } catch (err) {
      throw new HttpError(500, `Write to ${handle.path} failed: ${err.message}`);
    }
    return json(res, 200, { ok: true, bytes: buf.length });
  }

  if (req.method === 'POST' && pathname === '/signals') {
    const body = await readJson(req);
    const handle = requireOpen();
    const signals = {};
    if (typeof body.dtr === 'boolean') signals.dtr = body.dtr;
    if (typeof body.rts === 'boolean') signals.rts = body.rts;
    try {
      await handle.set(signals);
    } catch (err) {
      throw new HttpError(500, `Cannot set DTR/RTS on ${handle.path}: ${err.message}`);
    }
    handle.settings = { ...handle.settings, ...signals };
    console.log(`[bridge] ${handle.path} signals: DTR ${handle.settings.dtr ? 'on' : 'off'} · RTS ${handle.settings.rts ? 'on' : 'off'}`);
    return json(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/sequences') {
    return json(res, 200, await listSequences());
  }

  if (req.method === 'GET' && pathname.startsWith('/sequences/')) {
    let name;
    try {
      name = decodeURIComponent(pathname.slice('/sequences/'.length));
    } catch {
      throw new HttpError(400, 'Invalid sequence name');
    }
    const content = await readSequence(name);
    res.writeHead(200, { ...CORS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(content);
    return;
  }

  if (req.method === 'GET' && pathname === '/stream') {
    res.writeHead(200, {
      ...CORS,
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('retry: 2000\n\n');
    sse(res, 'status', { ...currentStatus(), current: true });
    const after = replayAfter(req.headers['last-event-id'] ?? url.searchParams.get('since'));
    for (const entry of backlog) {
      if (entry.seq > after) sse(res, entry.event, entry.data, `${BOOT}-${entry.seq}`);
    }
    if (lastSignals) sse(res, 'signals', lastSignals);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  if (req.method === 'GET' && pathname === '/') {
    res.writeHead(200, { ...CORS, 'Content-Type': 'text/plain' });
    res.end(
      `atCOM bridge ${VERSION}\nport open: ${current ? current.path : 'none'}\nfake modem: ${FAKE ? 'on' : 'off'}\n` +
        'endpoints: GET /status, GET /ports, POST /open, POST /close, POST /send, POST /signals, ' +
        'GET /sequences, GET /sequences/:name, GET /stream (SSE)\n'
    );
    return;
  }

  throw new HttpError(404, `Unknown endpoint: ${req.method} ${pathname}`);
}

const server = createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }
  // A fixed base: request targets such as "//" or a malformed Host header
  // must not throw here, outside the error handling below.
  let url;
  try {
    url = new URL(req.url ?? '/', 'http://127.0.0.1');
  } catch {
    json(res, 400, { error: 'Bad request URL' });
    return;
  }
  route(req, res, url).catch(err => {
    const status = err instanceof HttpError ? err.status : 500;
    if (status >= 500) console.error(`[bridge] ${req.method} ${url.pathname}: ${err.message}`);
    if (!res.headersSent) json(res, status, { error: err.message });
    else res.end();
  });
});

// Keeps SSE connections alive through proxies and lets dead clients surface.
setInterval(() => {
  for (const res of clients) res.write(': keep-alive\n\n');
}, 15000).unref();

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[bridge] Port ${PORT} is already in use — is another atCOM bridge already running?`);
    console.error('[bridge] Close it, or set ATCOM_BRIDGE_PORT to use another port.');
  } else {
    console.error(`[bridge] Cannot start the HTTP server: ${err.message}`);
  }
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[bridge] atCOM bridge ${VERSION} listening on http://127.0.0.1:${PORT}`);
  console.log(`[bridge] sequences folder: ${SEQUENCES_DIR}`);
  if (FAKE) console.log(`[bridge] fake modem enabled — open port ${FAKE_PATH} in the web app`);
  console.log('[bridge] waiting for the web app — keep this window open');
});

async function shutdown() {
  console.log('[bridge] shutting down');
  await closeCurrent().catch(() => undefined);
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
