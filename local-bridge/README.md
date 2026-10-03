# atCOM local bridge

The atCOM web app needs a small local helper: a browser cannot open COM ports by itself (and the
Web Serial API shows no port names), so this bridge opens the modem's serial port, writes what the
app sends and streams what the modem answers back to the app over HTTP Server-Sent Events. It is
the same pattern as card-trace's SIMtrace bridge.

## Start the bridge

```
npm install --prefix local-bridge     # first time only: installs serialport
node local-bridge/atcom-bridge.mjs
```

or double-click `start-atcom-bridge.bat` on Windows (it runs `npm install` the first time).
Keep the window open while you use atCOM.

The bridge listens on `http://127.0.0.1:8733` (this machine only). The port can be changed with the
`ATCOM_BRIDGE_PORT` environment variable — the web app reads the matching `VITE_ATCOM_BRIDGE_URL`
at build time (default `http://127.0.0.1:8733`). It runs happily next to the card-trace bridge (8732).

Options:

| option | effect |
|---|---|
| `--fake` | adds the virtual port `FAKE0`, backed by a built-in fake modem (no hardware needed; works even if `serialport` is not installed) |
| `--sequences <dir>` | folder of `.ini` sequences offered in the app (default: `../sequences`, next to this folder) |

## Fake modem

`node local-bridge/atcom-bridge.mjs --fake` then open `FAKE0` in the app. It echoes commands
(`ATE0` / `ATE1`), answers `AT`, `AT+CSQ`, `AT+CPIN?`, `AT+CGDCONT?`, `AT+QCCID`, `AT+CFUN=…`,
`AT+SLOW` (8 s), `AT+FAIL` (`+CME ERROR: 3`) and a scripted set of `AT+CSIM` APDUs (MANAGE CHANNEL,
SELECT, STORE DATA, GET RESPONSE, STATUS, GET DATA…), anything else with `ERROR`. It sends
`+CEREG: 1` 2 s after the port opens and `RING` every 30 s, and splits every answer in two chunks.

The emulator is `fake-modem.mjs`, plain JavaScript with no Node dependency: the web app bundles the
same file into its virtual bridge, the mode it uses on bolt.new / StackBlitz where no local bridge
can run (see the main README).

## How it works

| request | what it does |
|---|---|
| `GET /status` | bridge state: version, open port and its settings, connected clients |
| `GET /ports` | serial ports with their friendly names (`COM7 — Quectel USB AT Port`) |
| `POST /open` | opens a port: `{ path, baudRate, dataBits, stopBits, parity, flowControl, dtr, rts }` |
| `POST /close` | closes it |
| `POST /send` | writes `{ hex }` — the exact bytes, the app adds the CR itself |
| `POST /signals` | sets `{ dtr, rts }` on the open port |
| `GET /sequences` | lists the `.ini` files of the sequences folder |
| `GET /sequences/:name` | returns one of them |
| `GET /stream` | SSE stream: current status, the recent backlog (so a reloaded page gets its history back), then live `tx`, `rx`, `status` and `signals` events |

## Troubleshooting

- **"The serialport package is not installed"** — run `npm install --prefix local-bridge` once.
- **"Port 8733 is already in use"** — another atCOM bridge is running; close it or set
  `ATCOM_BRIDGE_PORT`.
- **"Cannot open COM7: Access denied"** — another program (QCOM, a terminal, the modem's own tool)
  holds the port; close it first.
- **The modem answers nothing** — check the baudrate and that you picked the *AT* port (USB modems
  expose several: diagnostics, NMEA, modem, AT…).
