# atCOM — implementation plan

> **This file is the brief.** It is written to be handed as-is to Claude Opus 5.5 (or any
> capable coding agent) to build the application in this repository, phase by phase, with a
> commit at the end of every phase. Read the whole document once before writing any code.

> **Toolchain note (October 2026).** The app has since moved to Vite 8 and Tailwind CSS 4 (the
> `@tailwindcss/vite` plugin, CSS-first configuration in `src/index.css`). Where this brief names
> Vite 5, Tailwind 3, `tailwind.config.js`, `postcss.config.js`, `autoprefixer` or the `@tailwind`
> directives, `package.json`, `vite.config.ts` and `src/index.css` are authoritative.

---

## 0. How to work from this document

1. **Style reference = the private repository `GaelNap/card-trace`** (the "comXplorer" web app).
   atCOM must look and feel like a sibling of that app: same fonts, colors, spacing, component
   shapes, wording style and interaction habits. Attach that repository to your session and read
   it before starting (at least `src/index.css`, `src/App.tsx`, `src/components/ActionPanel.tsx`,
   `src/components/FileViewer.tsx`, `src/live/LiveTraceViewer.tsx`, `src/live/useSimtraceLive.ts`,
   `local-bridge/simtrace2-bridge.mjs`). If that repository cannot be attached, do **not** stop:
   every design token and every file to copy verbatim is reproduced in **Appendix A** and
   **Appendix B**, which are sufficient to build the app.
2. **Behaviour reference = QCOM V1.6**, the Windows tool this app replaces. Its executable is in
   this repository (`QCOM_V1.6.exe`) and a screenshot of its UI is in `docs/qcom-v1.6-ui.png`.
   The `*.ini` files at the repository root are real QCOM sequence files; they must load and run
   unchanged.
3. Execute the phases of **section 10 in order**. Each phase ends with the quality gates of
   **section 11** passing and one commit. Do not start a phase before the previous one is green.
4. No modem is needed to develop or verify: the local bridge has a **fake modem** (section 9).
   Use it for every automated check.
5. When this document and the card-trace code disagree on a visual detail, follow card-trace.
   When this document and QCOM disagree on behaviour, follow this document.

---

## 1. Goal

Build **atCOM**, a web application (Vite + React + TypeScript + Tailwind, exactly the card-trace
toolchain) plus a small local Node bridge, that lets a user:

- pick the COM port of a modem connected to the laptop over USB, set baudrate / data bits / stop
  bits / parity / flow control / DTR / RTS, and open or close the port;
- type an AT command and send it, seeing the modem's answer live;
- **load an AT command sequence from a QCOM-compatible `.ini` file and run the whole sequence
  with a single button**, each command waiting for the modem's final result code before the next
  one is sent;
- see every response the modem returns, and for `AT+CSIM` commands see the APDU command and
  the APDU response decoded (instruction name, response data, status word and its meaning) in the
  same table layout card-trace uses for APDU exchanges;
- export the session as a text log, as the APDU table card-trace exports, and as an ME/CARD text
  trace that card-trace can open directly.

The result is a tool a card / eSIM engineer can use instead of QCOM, with the comfort of
comXplorer.

---

## 2. What QCOM does today (reference behaviour)

From `docs/qcom-v1.6-ui.png` and the `.ini` files:

- **COM Port Setting** box: COM port, baudrate (9600 default), stop bits, parity, byte size,
  flow control ("No Ctrl Flow"), and an **Open Port** button.
- A big read-only log area showing everything sent and received, and a smaller area below it.
- **Operation** box: DTR and RTS checkboxes (both on), "View File", "Show Time", "HEX String",
  "Show In HEX", "Send With Enter" (on), an **Input String** field with **Send Command**, and a
  "Select File / Send File" pair.
- **Command List** box on the right: 29 fixed rows, each with an enable checkbox, the command
  text, a HEX checkbox, an Enter checkbox and a Delay (ms) field; a "Choose All Commands"
  checkbox; **Load Test Script** (loads an `.ini`), **Clear All Commands**, **Run Times** and
  **Delay Time (ms)** (the default delay).
- Sequence files are INI files (`[SET]` + one `[n]` section per row); see section 8.

atCOM keeps all of this behaviour that matters (port settings, DTR/RTS, send with Enter, HEX
send, show time, HEX view, command list with enable/HEX/Enter/delay, run times, default delay,
load script) and drops what does not ("Send File", the fixed 29 rows).

---

## 3. Requirements

### Must
- M1. List the serial ports of the machine with their friendly names (e.g.
  `COM7 — Quectel USB AT Port`), refresh on demand, remember the last used port.
- M2. Open / close a port with baudrate, data bits (5–8), stop bits (1, 1.5, 2), parity
  (none/even/odd/mark/space), flow control (none / RTS-CTS / XON-XOFF), DTR and RTS levels.
- M3. Send a typed AT command (with or without the trailing CR, or as raw HEX bytes) and show
  what comes back, line by line, with a timestamp per line.
- M4. Load a QCOM `.ini` sequence file (file picker, or one click on a file served by the bridge
  from the repository's `sequences/` folder), show it as an editable command list, and **run it
  with one button**; stop it with the same button.
- M5. Runner semantics: for every enabled command, send it, wait for the modem's final result
  code (`OK`, `ERROR`, `+CME ERROR`, …) or a timeout, then wait the row's delay (or the default
  delay), then continue; repeat the whole list *Run Times* times. Report OK / error / timeout per
  row and overall.
- M6. Show the terminal responses of every command, including unsolicited result codes (URCs)
  that arrive at any time.
- M7. Decode `AT+CSIM=<len>,"<hex>"` and its `+CSIM: <len>,"<hex>"` answer: APDU command bytes
  with the ETSI instruction name, response data, status word and its meaning; show them in an
  "APDU exchanges" tab laid out like card-trace's file viewer.
- M8. Export: text log, APDU table (TSV identical to card-trace's "Export Table"), and ME/CARD
  text trace importable by card-trace.
- M9. Visual identity identical to card-trace (Appendix A); icons from `lucide-react` only.
- M10. Work without hardware through the bridge's fake modem, so everything can be verified in
  CI or in a cloud session.

### Should
- S1. Persist port settings, UI toggles and the manual-input history in `localStorage`.
- S2. Save the (edited) command list back to a QCOM-compatible `.ini`.
- S3. Filter box on every list (like every card-trace tab), copy buttons on hex cells,
  click-to-unfold long rows, stick-to-bottom auto-scroll.
- S4. Per-command optional keys in the INI (`Timeout`, `Name`, `Expect`) and `[SET]` keys
  (`Timeout`, `StopOnError`), all optional and ignored by QCOM.

### Won't (this iteration)
- Web Serial API transport (kept possible behind the transport interface, see 4.3).
- Sending a file to the modem, SMS prompt (`>`) handling, binary/PPP modes.
- Automatic GET RESPONSE on `61XX` or channel-number substitution (listed in section 12).

---

## 4. Architecture

```
┌────────────────────────────── browser (Chrome/Edge/Firefox) ──────────────────────────────┐
│  Vite + React 18 + TypeScript + Tailwind  —  src/                                          │
│  App.tsx ── tabs: Terminal | Sequence | APDU exchanges ──┐   ActionPanel (right, w-80)     │
│  at/  lineAssembler · responseParser · csim · session   │   port settings · load .ini      │
│  sequence/ iniParser · runner                           │   Run sequence · exports         │
│  bridge/ bridgeClient (fetch + EventSource) · useAtBridge                                   │
└───────────────────────────────────────────┬────────────────────────────────────────────────┘
                                            │ HTTP (JSON) + Server-Sent Events, 127.0.0.1:8733
┌───────────────────────────────────────────┴────────────────────────────────────────────────┐
│  local-bridge/atcom-bridge.mjs  (Node ≥ 18, dependency: serialport)                         │
│  GET /ports · POST /open · POST /close · POST /send · POST /signals · GET /stream (SSE)    │
│  GET /sequences · GET /sequences/:name · GET /status        --fake → built-in fake modem   │
└───────────────────────────────────────────┬────────────────────────────────────────────────┘
                                            │ serialport (COMx / /dev/ttyUSBx)
                                     ┌──────┴──────┐
                                     │  USB modem  │  AT commands · AT+CSIM → (e)UICC
                                     └─────────────┘
```

### 4.1 Why a local bridge (and not the Web Serial API)
- It is **exactly the pattern card-trace already uses** for its SYSMOCOM live trace
  (`local-bridge/simtrace2-bridge.mjs` + `useSimtraceLive` + SSE), so users and code stay
  familiar.
- `serialport` gives the **port list with friendly names** QCOM users expect in a dropdown; Web
  Serial only offers a native picker and no port names, and works in Chromium only.
- Any browser works, and the bridge can serve the repository's `sequences/` folder.

### 4.2 Bridge
One file, `local-bridge/atcom-bridge.mjs`, modelled on `simtrace2-bridge.mjs` (same logging
style, same CORS headers, same SSE helpers, same "backlog then live" stream behaviour), with its
own `local-bridge/package.json` declaring `serialport` (current major, ≥ 12; prebuilt binaries exist for Windows/macOS/Linux) as its only dependency, a
`start-atcom-bridge.bat` and a `README.md`. It binds to `127.0.0.1` only. Port `8733` by default
(`ATCOM_BRIDGE_PORT` env), so it can run next to the card-trace bridge on 8732. Full API in 7.1.

### 4.3 Front-end layering (testable without a browser)
- `bridge/bridgeClient.ts` — plain functions over `fetch`/`EventSource`, no React.
- `bridge/useAtBridge.ts` — React hook: bridge reachability, port list, open/close, settings,
  and the live `rx`/`tx` events; mirrors `useSimtraceLive.ts` (status union, refs, batching).
- `at/session.ts` — `AtSession` class: takes a `Transport` (`send(bytes)`, `onRx(cb)`),
  assembles lines, classifies them, tracks the pending command, resolves
  `sendCommand()` promises, emits `LogEntry`/`AtExchange` updates. Unit-tested with a scripted
  transport. **This is the only place AT protocol rules live.**
- `sequence/runner.ts` — drives an `AtSession` through a `Sequence`; pure async logic, unit-tested.
- Components only render state and call these layers.

---

## 5. Repository layout after the work

```
atCOM/
├── PLAN.md                         this document
├── README.md                       how to install, start the bridge, run the app
├── docs/qcom-v1.6-ui.png           QCOM reference screenshot (already here)
├── reference/QCOM_V1.6.exe         the original tool, moved here untouched (git mv)
├── sequences/*.ini                 the existing INI files, moved here untouched (git mv)
├── index.html  package.json  vite.config.ts  tailwind.config.js  postcss.config.js
├── tsconfig.json  tsconfig.app.json  tsconfig.node.json  eslint.config.js  .gitignore
├── local-bridge/
│   ├── atcom-bridge.mjs            serial bridge + fake modem
│   ├── package.json                { "dependencies": { "serialport": "<current major>" } }
│   ├── start-atcom-bridge.bat      npm install (first time) + node atcom-bridge.mjs
│   └── README.md
├── src/
│   ├── main.tsx  index.css  vite-env.d.ts  App.tsx
│   ├── types/index.ts              PortSettings, LogEntry, AtExchange, Sequence, RunProgress…
│   ├── types/file-system-access.d.ts   (copied from card-trace)
│   ├── bridge/bridgeClient.ts  bridge/useAtBridge.ts
│   ├── at/lineAssembler.ts  at/responseParser.ts  at/csim.ts  at/session.ts
│   ├── at/etsiInstructions.ts      (copied from card-trace)
│   ├── sequence/iniParser.ts  sequence/iniWriter.ts  sequence/runner.ts
│   ├── components/ActionPanel.tsx  PortSettingsCard.tsx  TerminalView.tsx
│   │   SequenceView.tsx  ApduView.tsx  CopyButton.tsx (copied)  StatusDot.tsx
│   └── utils/exporters.ts  utils/saveFile.ts  utils/time.ts  utils/storage.ts
└── tests/                          vitest: iniParser, responseParser, csim, session, runner
```

Keep the `package.json` `name` as `atcom`, scripts identical to card-trace plus
`"test": "vitest run"`. Dependencies: `react`, `react-dom`, `lucide-react` (same versions as
card-trace). Dev: the card-trace list plus `vitest`. **No other UI library.** Do not port
card-trace's `expiration.ts` or its Supabase dependency.

---

## 6. UI specification

### 6.1 Frame
Same shell as card-trace `App.tsx`: full-height `bg-[#0b0e17] text-[#e4e6ed]`, a tab bar at the
top (`bg-[#0d1019] border-b border-[#1e2230]`, active tab `border-b-2 border-[#3b82f6]
bg-[#12151f]`, blue icon), tab panes kept mounted and hidden with `hidden`, and the
**ActionPanel** docked on the right (`w-80 shrink-0 bg-[#12151f] border-l border-[#1e2230]`).

Tabs (in this order, lucide icons):

| id | label | icon |
|---|---|---|
| `terminal` | Terminal | `Terminal` |
| `sequence` | Sequence | `ListChecks` |
| `apdu` | APDU exchanges | `FileText` |

Page `<title>`: `atCOM — AT command sender`.

### 6.2 ActionPanel (right column, top to bottom)
Copy the structure and classes of card-trace's `ActionPanel.tsx`.

1. **Header** (`p-6 border-b`): blue rounded square with `Usb` icon, title **atCOM** (`text-base
   font-bold tracking-tight`), subtitle `AT command sender · AT+CSIM APDU` (`text-xs text-[#4a5068]`).
2. **Bridge status** line: `StatusDot` + text (`Bridge connected`, `Connecting…`, or an error
   card `bg-[#2a0f12] border-[#452023] text-[#f87171]` saying
   `Cannot reach the atCOM bridge at http://127.0.0.1:8733. Start it on this machine with:
   node local-bridge/atcom-bridge.mjs (see local-bridge/README.md).` and a small `Retry` ghost button).
3. **Port settings card** (`mx-4 p-4 bg-[#1a1f2e] rounded-xl border border-[#252a3a]`), label
   row `Usb` icon + `COM port` (`text-xs text-[#6b7290] font-medium`):
   - Port `<select>` (friendly name, path as value) + `RefreshCw` icon ghost button.
   - Baudrate `<select>`: 9600, 19200, 38400, 57600, 115200 (default), 230400, 460800, 921600,
     3000000.
   - One row of three selects: Data bits (8 default), Stop bits (1 default), Parity (None default).
   - Flow control `<select>`: `No flow control` (default), `RTS/CTS`, `XON/XOFF`.
   - Two checkboxes `DTR` and `RTS` (`accent-[#3b82f6]`, both on by default), applied live while
     the port is open.
   - Selects use the card-trace select classes; labels use the
     `text-[11px] text-[#6b7290] uppercase tracking-wider font-semibold mb-1.5` style.
   - Controls are disabled while the port is open (except DTR/RTS).
4. **Open port** button — primary blue (`bg-[#3b82f6] hover:bg-[#2563eb] … rounded-xl shadow-lg
   shadow-[#3b82f6]/20`), icon `Plug`. When open it becomes **Close port** in red
   (`bg-[#dc2626] hover:bg-[#b91c1c]`), icon `Unplug`. Disabled when the bridge is unreachable
   or no port is selected.
5. **Sequence card**:
   - `Load sequence (.ini)` secondary button (icon `Upload`) → File System Access picker with
     `<input type="file">` fallback, exactly like card-trace's `handleFileSelect`.
   - A `<select>` `Sequences in the repository` listing the files the bridge serves from
     `sequences/`; choosing one loads it (hidden when the bridge has none).
   - Loaded-file card like card-trace's: `FileCode2` icon, file name, then
     `N commands · M enabled · run ×R` in teal with the `Activity` icon; or an amber
     `AlertCircle` line `No command found — expected a QCOM .ini sequence`.
6. **Run sequence** — the single button (M4): purple like card-trace's live-trace button
   (`bg-[#8b5cf6] hover:bg-[#7c3aed]`), icon `Play`. While running it becomes **Stop sequence**,
   red, icon `Square`. Disabled when the port is closed or no enabled command exists.
7. **Progress card** (visible once a run started; `bg-[#1a1f2e] border-[#252a3a] text-xs`):
   line 1 `Run 1/1 · command 3/5`, line 2 the current command in mono teal (truncated), a 4px
   progress bar (`bg-[#252a3a]` track, `bg-[#8b5cf6]` fill), line 3 counts
   `✓ 3  ✗ 0  ⏱ 0` colored green/red/amber, and when finished `Done in 4.2 s` /
   `Stopped` / `Failed at command 4`.
8. **Export buttons** (secondary style, disabled when the session is empty):
   `Export log` (`Download`), `Export APDU table` (`Table`), `Export ME/CARD trace` (`FileCode2`).
   Each shows the card-trace `ResultCard` + `SavedTo` feedback (success green / warning amber),
   dismissable.
9. **Footer** help text (`text-[11px] text-[#3a4058] leading-relaxed`, `mt-auto p-5 border-t`):
   two sentences on what the app does and that the bridge must run locally.

### 6.3 Terminal tab
- **Toolbar** (`px-4 pt-4 pb-3 border-b border-[#1e2230]`, flex-wrap, like `LiveTraceViewer`):
  `Terminal` icon + bold title `Terminal`, `StatusDot` + text (`Port closed`,
  `COM7 · 115200 8N1 · no flow control`, `Error`), a counter `N line(s) · M command(s)`, the
  filter input (`Filter terminal…`), toggles as small checkboxes: `Show time` (on), `Show echo`
  (off), `HEX` (off), `Auto-scroll` (on); ghost buttons `Clear` (`Trash2`).
- **Header row** + rows in the card-trace grid style: `grid-cols-[70px_120px_1fr]` =
  Type badge · Timestamp (`text-[#94a3b8] font-mono`) · Text (mono). Row backgrounds alternate
  `#0d1019` / `#0f1320`, hover `#1a1e2c`, `border-b border-[#171b27]`, row number on hover,
  click-to-unfold (`truncate` ↔ `break-all`).
- Badges (same shape as `TYPE_BADGES`):

  | kind | badge | text color of the line |
  |---|---|---|
  | `TX` | blue `bg-[#0d1f33] text-[#93c5fd] border-[#1e3a5f]` | `text-[#5eead4]` |
  | `RX` | teal `bg-[#0d2825] text-[#5eead4] border-[#1a4a42]` | `text-[#c8ccd8]` |
  | `OK` (final, success) | green `bg-[#0d2818] text-[#4ade80] border-[#1a4028]` | `text-[#4ade80]` |
  | `ERR` (final, error / timeout) | red `bg-[#2a0f12] text-[#f87171] border-[#452023]` | `text-[#f87171]` |
  | `URC` | purple `bg-[#241533] text-[#c4b5fd] border-[#3b2a5a]` | `text-[#c4b5fd]` |
  | `INFO` (app messages: port opened, run started…) | grey `bg-[#161a26] text-[#8b92a8] border-[#252a3a]` | italic `text-[#8b92a8]` |

  `HEX` toggle shows each line's bytes as `0D 0A 4F 4B 0D 0A` instead of text.
- **Input bar** at the bottom (`border-t border-[#1e2230] p-3`): mono input
  (card-trace input classes, placeholder `AT command…`), checkboxes `Send with Enter` (on) and
  `HEX` (off), and a primary **Send** button (icon `Send`). Enter sends, ↑/↓ browse history
  (last 50, persisted), disabled while the port is closed.
- Empty state (port closed, nothing logged): centered `Terminal` icon `w-16 h-16 text-[#252a3a]`,
  `No port open`, `Select a COM port and open it to start talking to the modem`.

### 6.4 Sequence tab
- **Toolbar**: `ListChecks` icon + title `Sequence`, file-name chip, `Select all` checkbox,
  inputs `Run times`, `Default delay (ms)`, `Timeout (ms)`, checkbox `Stop on error`, ghost
  buttons `Save .ini` (`Save`), `Clear` (`Trash2`), and the filter input.
- **Rows** (`grid-cols-[40px_44px_1fr_64px_64px_96px_120px_1fr]`): enable checkbox · `#`
  (original INI section number, mono grey) · command (mono `text-[#5eead4]` editable input, bare
  `bg-transparent` until focused) · `HEX` checkbox · `Enter` checkbox · Delay input (placeholder =
  default) · status badge (`—`, `SENT`, `OK`, `ERR`, `TIMEOUT`, `SKIP`) · last response snippet
  (`+CSIM: 6,"019000"` in mono amber, unfoldable).
- The row currently executing gets `bg-[#141926]` and a 2px left border `border-l-[#8b5cf6]`;
  the list auto-scrolls to it.
- Empty state: `ListChecks` icon, `No sequence loaded`,
  `Load a QCOM .ini file or pick one from the repository`.

### 6.5 APDU exchanges tab
Copy card-trace `FileViewer.tsx` and adapt: only exchanges whose command was `AT+CSIM` appear.
Grid `grid-cols-[300px_120px_1fr_1fr_150px]`: **ETSI Instruction** · **Timestamp** · **APDU
Command** (mono teal + `CopyButton`) · **APDU Response** (mono amber + `CopyButton`) · **SW**
(mono; `9000 OK` green, `61XX`/`9100`-style informational amber, everything else red; hover
title = full meaning). Unfolded rows additionally show a small key/value line:
`CLA 01 · INS E2 STORE DATA · P1 91 · P2 00 · Lc 03 · Le —` and the SW meaning sentence. Filter,
counter, alternate rows, click-to-unfold exactly as in card-trace. Empty state text:
`No AT+CSIM exchange yet` / `AT+CSIM commands and their responses appear here as APDU exchanges`.

### 6.6 Feedback and states
- `StatusDot` component (copy from `LiveTraceViewer`): green pulsing = open/streaming, amber
  pulsing = connecting, red = error, grey = idle.
- Every asynchronous action shows its result with the `ResultCard`/`SavedTo` pattern or an
  inline error line `text-xs text-[#f87171] mt-2`.
- Never use `alert()`; never block the UI while a sequence runs (the Stop button must work).

### 6.7 Small UX rules (from card-trace)
- Wording: sentence case, short, with the em-dash style card-trace uses in status texts
  (`Live trace stopped — 12 line(s) captured`).
- Counters use `(s)` plurals as card-trace does: `3 line(s)`.
- Keyboard: `Enter` sends, `Esc` in the input clears it, `Ctrl+L` clears the terminal.
- Timestamps are `hh:mm:ss.mmm` (copy `formatLiveTime`).

---

## 7. Behaviour specification

### 7.1 Bridge API (`local-bridge/atcom-bridge.mjs`)
All responses JSON unless stated; CORS `*`; errors are `4xx/5xx` with `{ "error": "message" }`.

| Method & path | Body / query | Returns |
|---|---|---|
| `GET /status` | — | `{ running: true, version, open, port, settings, clients, fake }` |
| `GET /ports` | — | `[ { path, friendlyName, manufacturer, serialNumber, vendorId, productId } ]` (Windows `friendlyName`, else `manufacturer`, else the path). With `--fake`, always contains `{ path: "FAKE0", friendlyName: "atCOM fake modem" }`. |
| `POST /open` | `{ path, baudRate, dataBits, stopBits, parity, flowControl: "none"\|"rtscts"\|"xonxoff", dtr, rts }` | `{ ok: true }`; closes a previously open port first. |
| `POST /close` | — | `{ ok: true, wasOpen }` |
| `POST /send` | `{ hex }` — the exact bytes to write (the front-end appends the CR itself) | `{ ok: true, bytes }` |
| `POST /signals` | `{ dtr?, rts? }` | `{ ok: true }` |
| `GET /sequences` | — | `[ { name, size, mtime } ]` — `*.ini` in the folder given by `--sequences <dir>` (default `../sequences` relative to the bridge file) |
| `GET /sequences/:name` | — | `text/plain` content; `400` if the name contains a path separator or does not end in `.ini` |
| `GET /stream` | — | SSE: `retry: 2000`, then a `status` event, then the backlog (last 5000 events), then live events |

SSE events (`event:` name, JSON `data:`):
- `status` — `{ state: "idle" | "open" | "closed" | "error", port?, settings?, message? }`
- `tx` — `{ t: <epoch ms>, hex }` every write the bridge performed
- `rx` — `{ t: <epoch ms>, hex }` every chunk read from the port (raw, unassembled)
- `signals` — `{ cts, dsr, dcd }` on change (best effort)

Implementation notes: `serialport` `SerialPort.list()` for ports; `new SerialPort({ path,
baudRate, dataBits, stopBits, parity, rtscts, xon, xoff, autoOpen: false })`; `port.set({ dtr,
rts })` right after opening and on `/signals`; `port.on('data')` → `rx`. On port error or
unexpected close, emit `status: error`/`closed` and clear state. Log to the console like the
simtrace bridge (`[bridge] …`). Exit codes and messages must be readable by a non-developer.

### 7.2 Serial settings model
```ts
export interface PortSettings {
  path: string;
  baudRate: number;              // default 115200
  dataBits: 5 | 6 | 7 | 8;       // default 8
  stopBits: 1 | 1.5 | 2;         // default 1
  parity: 'none' | 'even' | 'odd' | 'mark' | 'space'; // default 'none'
  flowControl: 'none' | 'rtscts' | 'xonxoff';        // default 'none'
  dtr: boolean;                  // default true
  rts: boolean;                  // default true
}
```
Line ending for "Send with Enter": CR (`0x0D`) — V.250's S3 character. An advanced setting
`lineEnding: 'cr' | 'crlf' | 'lf'` (default `cr`) lives in the persisted UI settings, not in
the panel.

### 7.3 AT line assembly and response classification (`at/*`)
- **Line assembly** (`lineAssembler.ts`): concatenate `rx` chunks (latin1), split on `\r\n`,
  `\n` or `\r`; keep the unterminated tail; flush the tail as a line after 300 ms of silence so
  prompts like `> ` or unterminated banners are still shown. Ignore empty lines for the log but
  keep their timing.
- **Classification** (`responseParser.ts`), applied by `AtSession` to every assembled line:
  1. If a command is pending and the line equals the sent command text → `echo` (stored on the
     exchange, hidden unless *Show echo*).
  2. **Final result codes** (Appendix D) end the pending command: `OK`, `ERROR`,
     `+CME ERROR: …`, `+CMS ERROR: …`, `NO CARRIER`, `BUSY`, `NO ANSWER`, `NO DIALTONE`,
     `CONNECT…`, `COMMAND NOT SUPPORT`, `ABORTED`, and numeric `0`/`4` when the line is exactly
     one digit. Status: `ok` for `OK`/`0`/`CONNECT`, otherwise `error` with the code/text kept.
  3. While a command is pending, any other line is part of its response **unless** it is a
     prefixed line (`+`, `^`, `*`, `$`, `%`, `#`) whose name (text before `:`) differs from the
     command's name (text after `AT` up to the first `=`, `?` or end; compare case-insensitively)
     → then it is a `URC`. Example: `AT+CSQ` pending, `+CREG: 1` arrives → URC; `+CSQ: 20,99` →
     response.
  4. With no command pending, every line is a `URC` (`RING`, `+CEREG: …`, `RDY`, …).
- `AtSession.sendCommand(text, { appendCr, hex, timeoutMs })` writes the bytes through the
  transport, creates the `AtExchange`, and resolves when the final code arrives or the timeout
  elapses (`status: 'timeout'`). Only one command is pending at a time; a second call while one
  is pending waits for it (queue) — the manual input and the runner share this rule.
- `AtSession.abort()` marks the pending exchange `aborted` (used by Stop and by port close).

### 7.4 Sequence runner (`sequence/runner.ts`)
State machine, `RunProgress` published on every transition:

```
idle ──start──▶ running ──(all runs done)──▶ done
                  │  ▲                       
                  │  └── next command / next run
                  ├──(stop requested)──▶ stopping ──(pending command finished or aborted)──▶ stopped
                  └──(error/timeout && stopOnError)──▶ failed
```
For run `r` in `1..runTimes`, for each enabled command in file order:
1. Set the row status to `SENT`, publish progress.
2. `await session.sendCommand(cmd, { appendCr: row.enter, hex: row.hex, timeoutMs: row.timeoutMs ?? seq.defaultTimeoutMs })`.
3. Row status = `OK` / `ERR` / `TIMEOUT`; if `Expect` is set and the joined response does not
   match it → `ERR`.
4. If status ≠ OK and `stopOnError` → `failed`; else wait `row.delayMs ?? seq.defaultDelayMs`
   (interruptible by Stop), then continue.
Defaults: `defaultTimeoutMs` 10 000 (AT+CSIM on an eUICC can take seconds), `stopOnError`
false, `runTimes` 1, `defaultDelayMs` from the INI. Disabled rows get status `SKIP`. A run
with the port closed refuses to start with an INFO line.

### 7.5 AT+CSIM decoding (`at/csim.ts`)
- Command: `AT+CSIM=<len>,"<hex>"` → `<hex>` uppercased; check `<len> === hex.length` (show
  a warning badge on mismatch but still decode). Parse `CLA INS P1 P2` then, by length: 4 bytes
  = case 1; 5 = case 2 (`Le`); `5 + Lc` = case 3; `5 + Lc + 1` = case 4. Instruction name via
  `getEtsiInstructionName` (copied `etsiInstructions.ts`; add `0x84 GET CHALLENGE` as card-trace's
  live parser does). For `MANAGE CHANNEL` say `open` (P1=00) or `close channel N` (P1=80).
- Response: `+CSIM: <len>,"<hex>"` → last 2 bytes = SW, the rest = response data. SW meaning
  from Appendix C (`61XX` → `XX bytes available, send GET RESPONSE`; `6CXX` → `wrong Le, retry
  with XX`; `91XX` → `OK, proactive command pending (XX bytes)`).
- The `AtExchange.csim` field carries the decoded halves; the APDU tab and the exports read it.
  An exchange whose final code is an error and has no `+CSIM:` line still appears in the APDU
  tab with an empty response and SW `—`.

### 7.6 Exports (`utils/exporters.ts`, `utils/saveFile.ts`)
`saveFile.ts` = card-trace's `saveExportFile` without the trace-folder step: `showSaveFilePicker`
with a suggested name, fallback to a download, returning `ExportDestination`. Base name
`atcom_<yyyyMMdd_hhmmss>` (or the sequence's base name when one was run).

1. **Log** `…_log.txt` — one line per log entry:
   `12:34:56.789  >>  AT+CSIM=10,"0070000001"` / `12:34:56.851  <<  +CSIM: 6,"019000"` /
   `12:34:56.852  <<  OK` / `12:35:01.000  !!  +CEREG: 1` / `12:34:50.000  --  Port COM7 opened`.
2. **APDU table** `…_Table.txt` — exactly card-trace's format:
   header `ETSI Instruction\tTimestamp\tAPDU Command\tAPDU Response`, one row per CSIM exchange,
   hex without separators, response = data + SW.
3. **ME/CARD trace** `…_MECARD.txt` — importable by card-trace's `modemSimParser`:
   ```
   >>> ME -> CARD >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>> 12:34:56.789
   00 70 00 00 01 
   MANAGE CHANNEL

   <<< CARD -> ME <<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<< 12:34:56.851
   01 90 00 
   OK

   ```
   Bytes space-separated uppercase with a trailing space (as in card-trace's sample trace), the
   label line = ETSI instruction name for the command and `OK` / `ERROR <sw>` for the response,
   a blank line between blocks. Verify by feeding the output to card-trace's
   `parseModemSimContent` in a unit test (copy that parser into `tests/fixtures/` for the test
   only, do not ship it).

### 7.7 Persistence (`utils/storage.ts`)
`localStorage` keys, all wrapped in try/catch: `atcom.portSettings`, `atcom.ui` (toggles, line
ending, active tab), `atcom.inputHistory` (≤ 50), `atcom.lastSequenceName`.

---

## 8. INI format (QCOM-compatible)

The files in `sequences/` are the ground truth. Grammar accepted by `sequence/iniParser.ts`:

```ini
; Comment lines (';' or '#' in column 0) are accepted by atCOM only; QCOM never writes them
; and inline comments after a value are NOT supported (a CMD may legitimately contain ';').
[SET]
RunTimes=1
DelayTime=500
Timeout=10000
StopOnError=0

[1]
Cho=1
CMD=AT+CSIM=10,"0070000001"
Delay=
HEX=0
Enter=1
Timeout=
Name=
Expect=
```
Keys, one per row section:

| key | meaning |
|---|---|
| `RunTimes` (`[SET]`) | integer ≥ 1, default 1 |
| `DelayTime` (`[SET]`) | default delay in ms applied after each command, default 100 |
| `Timeout` (`[SET]`, atCOM extension) | default per-command timeout in ms, default 10000 |
| `StopOnError` (`[SET]`, atCOM extension) | `1` stops the run at the first error/timeout, default `0` |
| `Cho` | `1` = enabled, `0` = disabled |
| `CMD` | everything after the **first** `=` verbatim (quotes, commas and `=` included) |
| `Delay` | ms to wait after this command; empty = use `DelayTime` |
| `HEX` | `1` = `CMD` is hex bytes (`41 54 0D` or `41540D`) written raw |
| `Enter` | `1` = append the line ending (CR) |
| `Timeout` (row, atCOM extension) | per-row timeout in ms; empty = `[SET] Timeout` |
| `Name` (atCOM extension) | optional label shown in the row's tooltip |
| `Expect` (atCOM extension) | optional regex the joined response must match, else the row fails |

Parser rules: keys are case-insensitive; split each line at the **first** `=` only; `;` / `#`
start a comment only at column 0; blank lines ignored; unknown keys ignored; sections other
than `[SET]` and `[n]` ignored; a row whose `CMD` is empty is dropped; rows are sorted by their
number; a file with no `[SET]` still loads with defaults. Line endings LF or CRLF.

`sequence/iniWriter.ts` writes the same layout QCOM does: `[SET]` with `RunTimes` and
`DelayTime` (plus atCOM keys only when non-default), then sections `[1]`…`[29]` (pad with empty
rows `Cho=0 / CMD= / Delay= / HEX=0 / Enter=0` up to 29, more if the list is longer), keys in
QCOM's order `Cho, CMD, Delay, HEX, Enter`, LF line endings. QCOM must be able to open the file.

---

## 9. Fake modem (`--fake`)

`node local-bridge/atcom-bridge.mjs --fake` adds a virtual port `FAKE0` to `/ports`; opening it
attaches an in-process emulator instead of `serialport` (the bridge must start even if
`serialport` is not installed when `--fake` is given). Behaviour, all answers framed as
`\r\n<text>\r\n` and echoing the command line first (echo on by default, `ATE0` turns it off):

| Command | Answer (then `OK` unless stated) |
|---|---|
| `AT`, `ATE0`, `ATE1`, `AT+CFUN=…` (after 300 ms), `AT+CEREG=…`, `AT+CGDCONT=…` | `OK` |
| `AT+CSQ` | `+CSQ: 20,99` |
| `AT+CPIN?` | `+CPIN: READY` |
| `AT+CGDCONT?` | `+CGDCONT: 1,"IP","bicsapn","0.0.0.0",0,0` |
| `AT+QCCID` | `+QCCID: 89330100000000000001` |
| `AT+SLOW` | `OK` after 8 s (timeout testing) |
| `AT+FAIL` | `+CME ERROR: 3` (no `OK`) |
| `AT+CSIM=<n>,"<hex>"` with `n ≠ hex.length` | `+CME ERROR: 50` |
| `AT+CSIM` — `MANAGE CHANNEL` open (`xx 70 00 00 01`) | `+CSIM: 6,"019000"` |
| `AT+CSIM` — `MANAGE CHANNEL` close (`xx 70 80 xx 00`) | `+CSIM: 4,"9000"` |
| `AT+CSIM` — `SELECT` (INS `A4`), `TERMINAL CAPABILITY` (`AA`) | `+CSIM: 4,"9000"` |
| `AT+CSIM` — `STORE DATA` (`E2`) | `+CSIM: 4,"6120"` |
| `AT+CSIM` — `GET RESPONSE` (`C0`) | `+CSIM: 68,"BF2D1DA01B...` 32 bytes of deterministic data `...9000"` |
| `AT+CSIM` — `STATUS` (`F2`) | `+CSIM: 12,"62048202 9000"` (without the space) |
| `AT+CSIM` — `GET DATA` (`CA`) | `+CSIM: 10,"9F7001019000"` |
| any other `AT+CSIM` | `+CSIM: 4,"6D00"` |
| anything else | `ERROR` |

Additionally the fake modem emits the URC `+CEREG: 1` 2 s after the port is opened and `RING`
every 30 s, to exercise URC handling. Answers arrive in two chunks split at a random point to
exercise the line assembler.

---

## 10. Work plan

### Phase 0 — Scaffold and repository reorganisation
- `git mv` the `*.ini` files to `sequences/` and `QCOM_V1.6.exe` to `reference/`.
- Create the Vite app at the repository root from card-trace's template: copy the config
  files of Appendix B verbatim, `src/index.css`, `main.tsx`, `CopyButton.tsx`,
  `file-system-access.d.ts`, `etsiInstructions.ts`; write `index.html` with the atCOM title;
  `App.tsx` with the three empty tabs and the ActionPanel header + footer only.
- `README.md`: purpose, prerequisites (Node ≥ 22.12), `npm install`, start the bridge, `npm run dev`,
  where the sequences live, how to use the fake modem.
- **Gate**: `npm run lint`, `npm run typecheck`, `npm run build` pass; the app renders the shell.
- Commit: `Scaffold atCOM web app from the card-trace template`.

### Phase 1 — Bridge, port settings, terminal, manual send
- `local-bridge/atcom-bridge.mjs` with the full API of 7.1 and the fake modem of section 9;
  `local-bridge/package.json`, `.bat`, `README.md` (model: card-trace's bridge README).
- `bridge/bridgeClient.ts`, `bridge/useAtBridge.ts`, `at/lineAssembler.ts`,
  `at/responseParser.ts`, `at/session.ts`, `types/index.ts`.
- `PortSettingsCard.tsx`, the Open/Close button, `TerminalView.tsx` with the input bar.
- Tests: `lineAssembler` (split, tail flush), `responseParser` (all final codes, URC vs response
  rule, echo), `session` (scripted transport: OK, CME error, timeout, URC during a command,
  queueing of two commands).
- **Gate**: gates of 11 + manual/automated check: bridge `--fake`, open `FAKE0`, send `AT` →
  rows `TX AT`, `OK`; send `AT+FAIL` → red `ERR +CME ERROR: 3`; after 2 s a purple `URC +CEREG: 1`.
- Commit: `Add serial bridge with fake modem, port settings and terminal`.

### Phase 2 — Sequences: INI loading, Sequence tab, runner, Run button
- `sequence/iniParser.ts`, `sequence/runner.ts`, `SequenceView.tsx`, Load sequence (picker +
  bridge list), Run/Stop button, progress card.
- Tests: `iniParser` against **every file in `sequences/`** (row counts, enabled counts,
  `Delay=` empty → null, quotes preserved), `runner` with a scripted session (order, delays
  using fake timers, stop mid-delay, stopOnError, runTimes 2, Expect mismatch).
- **Gate**: with the fake modem, load `sequences/SGP32_Local_Polling.ini`, press Run: 5 rows go
  `SENT → OK`, the terminal shows each `+CSIM:` line, the progress card ends with `Done`.
  Load `sequences/quectel_EG915U.ini`: only the enabled rows run, unknown commands show `ERR`,
  the run continues (stopOnError off).
- Commit: `Load QCOM ini sequences and run them from a single button`.

### Phase 3 — AT+CSIM decoding, APDU tab, exports
- `at/csim.ts`, `ApduView.tsx`, SW column, `utils/exporters.ts`, `utils/saveFile.ts`, the three
  export buttons with result cards.
- Tests: `csim` (case 1–4 parsing, len mismatch, SW meanings, MANAGE CHANNEL open/close
  naming); `exporters` (table format byte-exact; ME/CARD output re-parsed by the copied
  card-trace parser yields the same command/response hex).
- **Gate**: after the Phase-2 run, the APDU tab shows 5 rows named `MANAGE CHANNEL`, `SELECT`,
  `INS 0x00`… with `9000` green; the three exports download files with the expected content.
- Commit: `Decode AT+CSIM exchanges and export logs, tables and ME/CARD traces`.

### Phase 4 — Polish, persistence, save .ini, docs
- `utils/storage.ts` persistence (S1), `iniWriter.ts` + `Save .ini` (S2), input history,
  keyboard shortcuts, HEX view, Show echo, stick-to-bottom scrolling, filters everywhere,
  `Select all`, editable rows, per-row `Timeout`/`Name`/`Expect` support, DTR/RTS live toggling,
  bridge `Retry`.
- Tests: `iniWriter` round-trip (parse → write → parse equals; output opens in QCOM layout).
- Final README pass, `local-bridge/README.md`, screenshots optional.
- **Gate**: all gates; a reload of the page restores port settings and toggles; saving a
  sequence and reloading it gives the same list.
- Commit: `Persist settings, save sequences as ini and polish the UI`.

---

## 11. Quality gates and testing

Run before every commit, all must pass:
```
npm run lint
npm run typecheck
npm test                 # vitest run
npm run build
node --check local-bridge/atcom-bridge.mjs
```
Automated end-to-end check (recommended; Chromium + Playwright are usually available):
`scripts/smoke.mjs` starts `node local-bridge/atcom-bridge.mjs --fake --sequences ./sequences`
and `vite preview`, opens the app, selects `FAKE0`, opens the port, picks
`SGP32_Local_Polling.ini` from the repository list, presses Run, waits for `Done`, asserts 5
APDU rows with SW `9000`, and closes. If Playwright is unavailable, perform the same steps by
hand with the fake modem and record the result in the commit message.

Coding conventions (from card-trace): function components + hooks, no class components except
`AtSession`; single quotes, semicolons, 2-space indent; a `/** … */` header comment on every
module explaining *why* it exists; Tailwind arbitrary colors inline (no theme extension);
`noUnusedLocals` clean; comments in English; no `any`.

---

## 12. Out of scope now, worth doing later
- Auto `GET RESPONSE` when a `+CSIM` answer ends in `61XX`, and automatic logical-channel
  substitution (`0070000001` → use the returned channel in the following `CLA`).
- Web Serial transport as an alternative to the bridge (implement `Transport` over
  `navigator.serial`).
- Sending the captured session straight into card-trace (shared `TraceItem` shape).
- A "Command palette" of frequent AT commands per modem family (Quectel, Sequans, Nordic).

---

## Appendix A — Design tokens copied from card-trace

**Fonts** (`src/index.css`): Google Fonts `Inter` 400/500/600/700 for UI, `JetBrains Mono`
400/500 for hex and commands (`.font-mono` → `'JetBrains Mono', 'Fira Code', 'Consolas',
monospace`). Body `background #0b0e17`, `color #e4e6ed`. Thin scrollbars (6px, thumb `#252a3a`,
hover `#3a4058`). Selection `#3b82f6` on white.

| Role | Value / classes |
|---|---|
| Page background / text | `bg-[#0b0e17]` / `text-[#e4e6ed]` |
| Tab bar | `bg-[#0d1019] border-b border-[#1e2230]`; active tab `text-[#e4e6ed] border-[#3b82f6] bg-[#12151f]`; inactive `text-[#6b7290] hover:text-[#c0c4d4] hover:bg-[#10131d]` |
| Side panel | `w-80 shrink-0 bg-[#12151f] border-l border-[#1e2230]` |
| Panel header icon box | `w-10 h-10 rounded-xl bg-[#3b82f6]/10`, icon `w-5 h-5 text-[#3b82f6]` |
| Card | `bg-[#1a1f2e] rounded-xl border border-[#252a3a] p-4`; label `text-xs text-[#6b7290] font-medium` |
| Primary button | `py-2 px-4 bg-[#3b82f6] hover:bg-[#2563eb] text-white font-medium rounded-xl transition-all duration-200 active:scale-[0.97] shadow-lg shadow-[#3b82f6]/20` |
| Purple (run/live) button | `bg-[#8b5cf6] hover:bg-[#7c3aed] shadow-[#8b5cf6]/20` |
| Red (stop/close) button | `bg-[#dc2626] hover:bg-[#b91c1c] shadow-[#dc2626]/20` |
| Secondary button | `bg-[#1a1f2e] hover:bg-[#222838] text-[#c0c4d4] font-medium rounded-xl border border-[#252a3a] disabled:opacity-40 disabled:cursor-not-allowed` |
| Ghost small button | `text-[11px] px-2.5 py-1.5 rounded-lg border bg-[#161a26] border-[#252a3a] text-[#6b7290] hover:text-[#c0c4d4]` |
| Text input | `bg-[#161a26] border border-[#252a3a] rounded-lg text-sm text-[#c8ccd8] placeholder-[#3a4058] focus:outline-hidden focus:border-[#3b82f6] focus:ring-1 focus:ring-[#3b82f6]/30` |
| Select | `px-3 py-2 bg-[#161a26] border border-[#252a3a] rounded-lg text-xs text-[#c8ccd8] font-mono focus:outline-hidden focus:border-[#3b82f6]` |
| Mono textarea | `bg-[#0b0e17] border-[#252a3a] text-xs text-[#5eead4] font-mono resize-y` |
| Checkbox | `accent-[#3b82f6]` |
| Field label | `text-[11px] text-[#6b7290] uppercase tracking-wider font-semibold mb-1.5` |
| Table header | `bg-[#161a26] border-b border-[#1e2230]`, cells `px-4 py-2 text-xs font-semibold text-[#6b7290] uppercase tracking-wider`, `border-l border-[#1e2230]` between cells |
| Table rows | alternate `bg-[#0d1019]` / `bg-[#0f1320]`, `hover:bg-[#1a1e2c]`, `border-b border-[#171b27]`, expanded `bg-[#141926]`, `cursor-pointer group` |
| Row number | `text-[#4a5068] text-[12px] font-mono opacity-0 group-hover:opacity-100`, `padStart(3,'0')` |
| Command hex / response hex / timestamp | `text-[#5eead4] font-mono` / `text-[#fbbf24] font-mono` / `text-[#94a3b8] font-mono` |
| Instruction name | `text-xs text-[#c0c4d4]` |
| Badge | `text-[10px] font-semibold px-1.5 py-0.5 rounded border tracking-wider` + colors of 6.3 |
| Chip | `px-2.5 py-1 bg-[#161a26] rounded-lg border border-[#252a3a] text-xs`, label `text-[#6b7290]`, value `font-mono text-[#c8ccd8]` |
| Result card success | `p-3.5 rounded-xl border bg-[#0d2818] border-[#1a4028]`, title `text-[#4ade80]`, body `text-[#6ee7b7]` |
| Result card warning | `bg-[#281d0d] border-[#40300a]`, title `text-[#fbbf24]`, body `text-[#fcd34d]` |
| Error card | `bg-[#2a0f12] border-[#452023] text-[#f87171]` |
| Neutral info card | `bg-[#1a1f2e] border-[#252a3a] text-[#8b92a8]` |
| Status dot | `w-2 h-2 rounded-full`: `bg-[#4ade80] animate-pulse` / `bg-[#fbbf24] animate-pulse` / `bg-[#f87171]` / `bg-[#4a5068]` |
| Empty state | icon `w-16 h-16 text-[#252a3a] strokeWidth={1.5}`, title `text-[#5a6078] text-lg font-medium`, hint `text-[#3a4058] text-sm mt-2` |
| Toolbar | `px-4 pt-4 pb-3 border-b border-[#1e2230]`, title `text-sm font-bold`, counters `text-xs text-[#4a5068]` |
| Footer help | `mt-auto p-5 border-t border-[#1e2230]`, `text-[11px] text-[#3a4058] leading-relaxed` |
| Filter input | `pl-10` with `Search` icon `absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#4a5068]` |

## Appendix B — Files to copy verbatim from card-trace
`package.json` (rename to `atcom`, drop `@supabase/supabase-js`, add `vitest`), `vite.config.ts`,
`tailwind.config.js`, `postcss.config.js`, `tsconfig.json`, `tsconfig.app.json`,
`tsconfig.node.json`, `eslint.config.js`, `.gitignore`, `src/index.css`, `src/main.tsx`,
`src/vite-env.d.ts`, `src/types/file-system-access.d.ts`, `src/components/CopyButton.tsx`,
`src/utils/etsiInstructions.ts` (+ `0x84: 'GET CHALLENGE'`), the `StatusDot` and
`ResultCard`/`SavedTo` helpers (extract them from `LiveTraceViewer.tsx` / `ActionPanel.tsx`),
`formatLiveTime` from `src/live/simtraceParser.ts`, and the `saveExportFile` /
`downloadTextFile` / `writeToHandle` helpers from `src/utils/hexExporter.ts`.

Key card-trace snippets to reproduce if the repository is not reachable:

```css
/* src/index.css */
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap');
@tailwind base; @tailwind components; @tailwind utilities;
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body, #root { height: 100%; background-color: #0b0e17; color: #e4e6ed;
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: #252a3a; border-radius: 3px; }
::-webkit-scrollbar-thumb:hover { background: #3a4058; }
.font-mono { font-family: 'JetBrains Mono', 'Fira Code', 'Consolas', monospace; }
::selection { background-color: #3b82f6; color: #ffffff; }
```

```json
// package.json versions (card-trace)
"react": "^18.3.1", "react-dom": "^18.3.1", "lucide-react": "^0.344.0",
"vite": "^5.4.2", "@vitejs/plugin-react": "^4.3.1", "typescript": "^5.5.3",
"tailwindcss": "^3.4.1", "postcss": "^8.4.35", "autoprefixer": "^10.4.18",
"eslint": "^9.9.1", "@eslint/js": "^9.9.1", "typescript-eslint": "^8.3.0",
"eslint-plugin-react-hooks": "^5.1.0-rc.0", "eslint-plugin-react-refresh": "^0.4.11",
"globals": "^15.9.0", "@types/react": "^18.3.5", "@types/react-dom": "^18.3.0"
```
`vite.config.ts` = `defineConfig({ plugins: [react()], optimizeDeps: { exclude: ['lucide-react'] } })`.
`tailwind.config.js` content = `['./index.html', './src/**/*.{js,ts,jsx,tsx}']`, no theme extension.
`tsconfig.app.json`: `target ES2020`, `lib ["ES2020","DOM","DOM.Iterable"]`, `moduleResolution
bundler`, `jsx react-jsx`, `strict`, `noUnusedLocals`, `noUnusedParameters`,
`noFallthroughCasesInSwitch`, `noEmit`, `include ["src"]`.

## Appendix C — Status word meanings (`at/csim.ts`)

| SW | Meaning |
|---|---|
| `9000` | OK |
| `61XX` | OK — XX bytes available, send GET RESPONSE |
| `62XX` / `63XX` | Warning — state unchanged / changed (`63CX`: X retries left) |
| `6200` | Warning — no information given |
| `6281` | Part of returned data may be corrupted |
| `6282` | End of file reached before reading Le bytes |
| `6283` | Selected file invalidated |
| `6400` / `6500` | Execution error |
| `6581` | Memory problem |
| `6700` | Wrong length |
| `6882` | Secure messaging not supported |
| `6981` | Command incompatible with file structure |
| `6982` | Security status not satisfied |
| `6983` | Authentication / PIN method blocked |
| `6984` | Referenced data invalidated |
| `6985` | Conditions of use not satisfied |
| `6986` | Command not allowed (no current EF) |
| `6A80` | Incorrect parameters in the data field |
| `6A81` | Function not supported |
| `6A82` | File / application not found |
| `6A83` | Record not found |
| `6A84` | Not enough memory space |
| `6A86` | Incorrect parameters P1–P2 |
| `6A88` | Referenced data not found |
| `6B00` | Wrong parameters P1–P2 |
| `6CXX` | Wrong Le — retry with Le = XX |
| `6D00` | Instruction not supported or invalid |
| `6E00` | Class not supported |
| `6F00` | Technical problem, no precise diagnosis |
| `91XX` | OK — proactive command pending, XX bytes (SIM toolkit) |
| `92XX` | Update successful after XX retries |
| `9300` | SIM toolkit busy |
| `9240` | Memory problem |
| `9400`…`9408` | No EF selected / out of range / file not found / inconsistent |
| `9802`…`9862` | Security errors (no CHV initialised, verification failed, blocked, …) |
| other | `Unknown status word` |

Tone: `9000`, `61XX`, `91XX`, `92XX` → success (green / amber-informational for 61/91);
`62XX`/`63XX` → warning (amber); everything else → error (red).

## Appendix D — Final result codes (`at/responseParser.ts`)

Success: `OK`, `0`, `CONNECT` (with optional speed suffix).
Error: `ERROR`, `4`, `+CME ERROR: <n or text>`, `+CMS ERROR: <n or text>`, `NO CARRIER`,
`BUSY`, `NO ANSWER`, `NO DIALTONE`, `COMMAND NOT SUPPORT`, `ABORTED`, `+CMEE ERROR` variants.
Match on the trimmed line, case-sensitive for the verbose words, and only when the whole line
is the code (a `+CME ERROR:` prefix followed by anything counts). Numeric codes only when the
line is exactly `0`–`9`.

Common `+CME ERROR` codes to name in a tooltip: 3 operation not allowed, 4 operation not
supported, 10 SIM not inserted, 11 SIM PIN required, 13 SIM failure, 14 SIM busy, 50 incorrect
parameters, 100 unknown.

## Appendix E — Worked example: `sequences/SGP32_Local_Polling.ini`

Enabled rows 1–5, `DelayTime=100`, `RunTimes=1`. Expected behaviour with the fake modem:

| # | CMD | fake answer | APDU tab row |
|---|---|---|---|
| 1 | `AT+CSIM=10,"0070000001"` | `+CSIM: 6,"019000"` | `MANAGE CHANNEL (open)` · cmd `0070000001` · rsp `019000` · `9000 OK` |
| 2 | `AT+CSIM=36,"01A404000DA00000084455F1279166010101"` | `+CSIM: 4,"9000"` | `SELECT` · rsp `9000` |
| 3 | `AT+CSIM=16,"0100000003400101"` | `+CSIM: 4,"6D00"` | `INS 0x00` · `6D00 Instruction not supported` (red) |
| 4 | `AT+CSIM=10,"0070800100"` | `+CSIM: 4,"9000"` | `MANAGE CHANNEL (close channel 1)` |
| 5 | `AT+CSIM=10,"80F2000000"` | `+CSIM: 12,"620482029000"` | `STATUS` · data `62048202` · `9000 OK` |

Terminal shows, per command: `TX` line, (echo hidden), `RX +CSIM: …`, `OK`; 100 ms between
commands; progress card ends `Done in ~0.6 s`, counts `✓ 5 ✗ 0 ⏱ 0` (row 3 answers with a SW
error but the AT command itself returned `OK`, so it counts as OK — the APDU tab is where the SW
error is visible). Export ME/CARD trace, open it in card-trace: 5 APDU exchanges listed.
