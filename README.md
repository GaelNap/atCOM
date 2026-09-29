# atCOM — AT command sender

atCOM is a small web application that replaces the Windows tool **QCOM V1.6** for card / eSIM
engineers. It talks to a modem plugged into the laptop over USB, sends AT commands, runs QCOM
`.ini` command sequences with a single button, and decodes `AT+CSIM` exchanges as APDUs — with the
look and feel of **comXplorer** (card-trace).

The browser cannot open COM ports on its own, so a tiny local Node bridge
(`local-bridge/atcom-bridge.mjs`) does the serial I/O and streams it to the web app, exactly like
card-trace's SIMtrace bridge.

## Prerequisites

- Node.js ≥ 18 (with npm)
- A modem with a USB AT port — or none at all: the bridge has a built-in fake modem

## Install

```
npm install                  # the web app
npm install --prefix local-bridge   # the bridge (serialport)
```

## Run

1. Start the bridge (keep it running):

   ```
   node local-bridge/atcom-bridge.mjs
   ```

   On Windows you can double-click `local-bridge/start-atcom-bridge.bat` instead. The bridge
   listens on `http://127.0.0.1:8733` only.

2. Start the web app:

   ```
   npm run dev
   ```

   and open the URL Vite prints (usually `http://localhost:5173`).

3. Pick the modem's COM port in the right-hand panel, open it, and type AT commands in the
   **Terminal** tab — or load a sequence and press **Run sequence**.

## Sequences

The QCOM sequence files live in [`sequences/`](sequences). The bridge serves that folder, so the
files appear in the **Sequences in the repository** list of the panel; any other `.ini` can be
opened with **Load sequence (.ini)**. The files are QCOM-compatible: QCOM can still open them, and
files saved by atCOM open in QCOM.

## Fake modem (no hardware)

```
node local-bridge/atcom-bridge.mjs --fake
```

adds a virtual port `FAKE0` that answers the usual AT commands and a scripted set of `AT+CSIM`
APDUs. It works even when `serialport` is not installed, which makes it the way to develop and test
atCOM in CI or in a cloud session.

## Development

```
npm run lint
npm run typecheck
npm test
npm run build
```

`reference/QCOM_V1.6.exe` is the original tool, kept for reference; `docs/qcom-v1.6-ui.png` shows its
UI. `PLAN.md` is the implementation brief.
