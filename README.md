# atCOM — AT command sender

atCOM is a web application that replaces the Windows tool **QCOM V1.6** for card / eSIM
engineers. It talks to a modem plugged into the laptop over USB, sends AT commands, runs QCOM
`.ini` command sequences with a single button, and decodes `AT+CSIM` exchanges as APDUs — with the
look and feel of **comXplorer** (card-trace), whose exports it shares.

The browser cannot open COM ports on its own, so a tiny local Node bridge
(`local-bridge/atcom-bridge.mjs`) does the serial I/O and streams it to the web app, exactly like
card-trace's SIMtrace bridge.

```
browser (atCOM web app)  ──HTTP + Server-Sent Events──▶  local bridge (127.0.0.1:8733)  ──serial──▶  USB modem
```

## Try it in bolt.new (no hardware, nothing to install)

[**Open atCOM in bolt.new**](https://bolt.new/github.com/GaelNap/atCOM) — or paste this repository's URL in
bolt's *Import from URL*. bolt installs the dependencies and starts the dev server (if it does not,
run `npm install` and `npm run dev` in its terminal); the preview that opens is the real app.

A WebContainer has no serial ports and cannot reach a process on your machine, so there the app
runs on its **virtual bridge**: the same fake modem the Node bridge uses, running inside the page
behind the port `FAKE0`, with the sequences of [`sequences/`](sequences) bundled in. Open `FAKE0`,
pick a sequence under *Sequences in the repository*, **Run sequence**, and browse the Terminal,
Sequence and APDU exchanges tabs and the exports — everything works except talking to a real modem.
The right-hand panel says *Virtual bridge · fake modem in the page* in this mode.

The first `npm run dev` in a fresh WebContainer takes a few seconds longer: Vite 8's bundler, Rolldown,
cannot load its native binary there and downloads its WebAssembly build instead (it needs network).

The rule: a page served from your own machine (`localhost`, `127.0.0.1`) talks to the local bridge;
a page served from anywhere else — bolt.new, StackBlitz, a hosted copy — starts on the virtual
bridge, because it cannot assume a bridge runs on the visitor's machine. One click switches: *use
the local bridge* in the status line, *Try the fake modem instead* on the bridge error card, or
`?bridge=local` / `?bridge=virtual` on the URL. The choice is remembered.

[`.bolt/`](.bolt) holds bolt's project files: `prompt` tells its AI what atCOM is and how to run and
check it there, `ignore` keeps binaries and lockfiles out of its context.

If the preview stays blank, open **`/diag.html`** on the preview's URL: it probes the dev server
and the app's modules and prints what fails — paste its output in a bug report. Known cause: Vite's
dev server only answers requests for hostnames it knows (`localhost`, IPs, and `server.allowedHosts`
in [`vite.config.ts`](vite.config.ts), which lists the `.webcontainer-api.io`, `.webcontainer.io`
and `.stackblitz.io` preview domains); any other hostname gets a 403 *Blocked request. This host is
not allowed* and nothing loads — add the domain the preview uses. Any startup error inside the app
is printed on the page itself (*atCOM could not start*) instead of leaving it empty.

## Prerequisites

- Node.js 22.12 or newer (with npm): Vite 8 needs 20.19+ and Vitest 5 needs 22.12+
- A recent browser: Chrome or Edge 111+, Firefox 128+, Safari 16.4+ (the floor of Tailwind CSS 4 and
  of Vite 8's default build target)
- A modem with a USB AT port — or none at all: the bridge has a built-in fake modem

## Install

```
npm install                          # the web app
npm install --prefix local-bridge    # the bridge (its only dependency: serialport)
```

## Run

1. Start the bridge and keep it running:

   ```
   node local-bridge/atcom-bridge.mjs
   ```

   On Windows you can double-click `local-bridge/start-atcom-bridge.bat` instead (it installs
   `serialport` the first time). The bridge listens on `http://127.0.0.1:8733`, this machine only.
   See [`local-bridge/README.md`](local-bridge/README.md).

2. Start the web app:

   ```
   npm run dev
   ```

   and open the URL Vite prints (usually `http://localhost:5173`). `npm run build` produces a static
   site in `dist/` that works the same way.

## Using atCOM

**COM port tab** — pick the port (`COM7 — Quectel USB AT Port`), baudrate, data
bits, stop bits, parity, flow control, DTR and RTS, then **Open port**. DTR and RTS can be toggled
while the port is open. The last settings are remembered.

**Terminal tab** — every line sent and received, with its type (`TX`, `RX`, `OK`, `ERR`, `URC`,
`INFO`) and time. Type a command in the input bar and press Enter. *Send with Enter* appends the
line ending (CR by default; CRLF / LF can be picked next to it), *HEX* sends raw bytes
(`41 54 0D`). ↑ / ↓ browse the last 50 commands, Esc clears the input, Ctrl+L clears the terminal.
Toggles: *Show time*, *Show echo* (the modem's echo of each command), *HEX* (the bytes of each line),
*Auto-scroll*. Click a line to unfold it.

**Sequences** — **Load sequence (.ini)** opens any QCOM file; *Sequences in the repository* lists the
files of [`sequences/`](sequences) served by the bridge. The **Sequence tab** shows the list:
enable, command, HEX, Enter and delay are editable, *Add* appends a command, *Save .ini* writes a
QCOM-compatible file. **Run sequence** sends every enabled command, waits for its final result code
(`OK`, `ERROR`, `+CME ERROR: …`) or the timeout, waits the row's delay (or the default delay), and
goes on; the list runs *Run times* times. The same button stops the run. Each row shows `OK`, `ERR`,
`TIMEOUT` or `SKIP` and the modem's answer; the panel shows the progress.

**APDU exchanges tab** — every `AT+CSIM` command as an APDU exchange, laid out like card-trace:
instruction (`MANAGE CHANNEL (open)`, `SELECT`, `STORE DATA`…), command, response and status word
(`9000 OK` in green, `61XX` / `91XX` in amber, errors in red; hover for the meaning). Click a row for
the header fields (`CLA · INS · P1 · P2 · Lc · Le`) and the status word's meaning.

**Exports** — *Export log* (the terminal as text), *Export APDU table* (card-trace's
"Export Table" format) and *Export ME/CARD trace* (a text trace card-trace opens directly). Files are
named after the last sequence run (`SGP32_Local_Polling_Table.txt`) or timestamped
(`atcom_20260929_143000_log.txt`).

## Sequence files

atCOM reads and writes QCOM's format unchanged — a `[SET]` section and one `[n]` section per row:

```ini
[SET]
RunTimes=1
DelayTime=100
[1]
Cho=1
CMD=AT+CSIM=10,"0070000001"
Delay=
HEX=0
Enter=1
```

`Cho` enables the row, `CMD` is taken verbatim after the first `=`, an empty `Delay` uses
`DelayTime`, `HEX=1` sends `CMD` as raw bytes, `Enter=1` appends the line ending. atCOM also
understands optional keys that QCOM ignores: `Timeout` (ms) and `StopOnError=1` in `[SET]`,
`Timeout`, `Name` and `Expect` (a regex the response must match) in a row. Lines starting with `;`
or `#` are comments.

## Fake modem (no hardware)

```
node local-bridge/atcom-bridge.mjs --fake
```

adds a virtual port `FAKE0` that echoes commands and answers `AT`, `AT+CSQ`, `AT+CPIN?`, `AT+QCCID`,
a scripted set of `AT+CSIM` APDUs (MANAGE CHANNEL, SELECT, STORE DATA, GET RESPONSE, STATUS…),
`AT+SLOW` (after 8 s) and `AT+FAIL` (`+CME ERROR: 3`); anything else gets `ERROR`. It also sends
`+CEREG: 1` two seconds after opening and `RING` every 30 s. It works even when `serialport` is not
installed, which makes it the way to develop and test atCOM in CI or in a cloud session. The emulator
itself is [`local-bridge/fake-modem.mjs`](local-bridge/fake-modem.mjs), shared with the virtual bridge
of the bolt.new mode above.

## Configuration

| setting | where |
|---|---|
| Bridge port | `ATCOM_BRIDGE_PORT` environment variable of the bridge (default 8733) |
| Bridge URL used by the app | `VITE_ATCOM_BRIDGE_URL` at build time (default `http://127.0.0.1:8733`) |
| Sequences folder | `--sequences <dir>` option of the bridge (default `sequences/`) |
| Bridge mode | `?bridge=virtual` / `?bridge=local` on the app's URL (remembered), or `VITE_ATCOM_BRIDGE_URL=virtual` at build time; by default local on `localhost` / `127.0.0.1`, virtual anywhere else |

## Development

```
npm run lint
npm run typecheck
npm test                                  # vitest: protocol, INI, runner, CSIM, exports, bridge
npm run build
node --check local-bridge/atcom-bridge.mjs
```

The app builds with **Vite 8** and is styled with **Tailwind CSS 4** through the `@tailwindcss/vite`
plugin. Tailwind is configured CSS-first in [`src/index.css`](src/index.css) (`@theme` for the fonts
and line heights); there is no `tailwind.config.js` and no PostCSS config. Custom CSS in that file
stays inside `@layer base`: Tailwind 4 uses native cascade layers, so an unlayered rule would override
every utility class.

End-to-end check in a real browser, with the fake modem (needs Playwright with Chromium, local or
global):

```
npm run build && node scripts/smoke.mjs
```

It opens `FAKE0`, runs `SGP32_Local_Polling.ini` and `quectel_EG915U.ini` from the repository list,
checks the Sequence, Terminal and APDU tabs and the three exports, then the persistence of the
settings and a Save .ini / reload round trip, and finally runs the first sequence again through the
virtual bridge (`?bridge=virtual`).

### Layout

```
.bolt/               bolt.new project files: prompt for its AI, ignore list
public/diag.html     diagnostics page (server and module probes) for a blank preview
local-bridge/        serial bridge (Node, serialport) and fake-modem.mjs, the emulator shared with the app
sequences/           QCOM .ini sequences, served by the bridge (bundled into the virtual bridge)
reference/           QCOM_V1.6.exe, the original tool (docs/qcom-v1.6-ui.png shows its UI)
src/at/              AT protocol: line assembly, response classification, AtSession, AT+CSIM decoding
src/bridge/          bridge API: httpBridge (fetch + EventSource), virtualBridge (fake modem in the page), bridgeMode, useAtBridge
src/sequence/        INI parser / writer and the sequence runner
src/components/      ActionPanel, Terminal / Sequence / APDU views, shared UI pieces
src/utils/           exports, save dialog, persistence, formatting
tests/               vitest suites (tests/fixtures/card-trace: test-only copy of card-trace's parser)
scripts/smoke.mjs    end-to-end browser check
```

`PLAN.md` is the implementation brief.

## Not supported yet

- Automatic `GET RESPONSE` on `61XX` and logical-channel substitution in the following commands
- Web Serial API transport (the `Transport` interface of `src/at/session.ts` is ready for it)
- Sending a file to the modem, the SMS `>` prompt, binary / PPP modes
