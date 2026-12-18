# Printer Control App

A browser dashboard for monitoring and controlling an ESC/POS thermal printer. It is plain HTML and JavaScript (ES modules) with **no build step and no server**, so you can host it on GitHub Pages or open it from any static file server.

The app lives in [`docs/`](docs/). It talks to the printer over HTTP, WebUSB or Web Serial. A built-in demo simulator lets you try everything without hardware.

> The original Node/React version is still in `backend/` and `frontend/`. See [Legacy version](#legacy-version).

## Features

- **Dashboard tabs:** Overview (status, temperature chart, active alerts), Control, Queue (job history), Alerts (error log) and Settings
- **Printer commands:** beep, heat, speed, cut (full or partial), feed, reset and test print
- **Last sent bytes:** a hex viewer shows exactly what went to the printer
- **Four transports:** Demo, HTTP, WebUSB and Web Serial, chosen in Settings and remembered
- **Live status:** the browser polls the printer (every 2 s by default, configurable from 1 to 60 s)
- **Local history:** jobs, errors, temperature readings and settings are stored in the browser's `localStorage`. Data older than 7 days (configurable) is pruned automatically, and Settings has a "Clear stored data" button
- **Input validation:** command values are checked, and `0` is a valid value where the printer allows it. Feed rejects `0`
- **No external requests:** no CDN, fonts or analytics

## Quick start

Browsers don't load ES modules from `file://`, so serve the folder:

```bash
cd docs
python3 -m http.server 8000      # any static file server works
```

Open <http://localhost:8000>. The app starts in **Demo** mode with a simulated printer, so every control works right away.

To use a real printer, open **Settings**, pick a transport, then click **Connect** in the page header.

## Transports

| Transport | Reaches the printer via | Works on the HTTPS Pages site | Temperature | Browsers |
|-----------|-------------------------|-------------------------------|-------------|----------|
| **Demo** (default) | Built-in simulator | Yes | Simulated | All |
| **HTTP** | `GET /status` and `POST /raw` on the printer or a bridge | **No** (mixed content, see below) | If the printer reports it | All |
| **WebUSB** | USB printer-class device, bulk OUT endpoint | Yes | Not available (`n/a`) | Chrome, Edge, Opera |
| **Web Serial** | Serial or USB-serial port, configurable baud rate | Yes | Not available (`n/a`) | Chrome, Edge, Opera |

- **HTTP** sends ESC/POS bytes as `application/octet-stream` to `http://HOST:PORT/raw` and reads `http://HOST:PORT/status`. The default host is `10.32.6.93` and the default port is `80`. If CORS blocks reading the response, the app retries with `no-cors`. Commands still reach the printer, but the app can't read status or confirm that a send worked.
- **WebUSB** only shows that the link is up. It doesn't query printer status.
- **Web Serial** reads paper status with `GS r 1` when the printer answers.
- **Demo** has Settings buttons to refill paper and to inject a fault or an offline state, so you can see the alerts.

Unsupported transports are disabled in Settings with an explanation.

### Settings

| Setting | Default | Range / notes |
|---------|---------|---------------|
| Transport | `demo` | `demo`, `http`, `webusb`, `webserial` |
| HTTP host | `10.32.6.93` | Hostname or IP |
| HTTP port | `80` | 1 to 65535 |
| HTTP timeout | `5000` ms | 500 to 60000 |
| Serial baud rate | `9600` | 1200 to 115200 |
| Poll interval | `2000` ms | 1000 to 60000 |
| Data retention | `7` days | 1 to 30 |

## Commands

| Command | Default value | Notes |
|---------|---------------|-------|
| Beep | duration `100` | |
| Heat | temperature `210`, print speed `50` | |
| Speed | `50` | |
| Cut | full | Partial cut optional |
| Feed | `1` line | Uses `ESC d n`. `0` is rejected |
| Reset | none | |
| Test print | none | |

Each command is validated, queued and sent one at a time through the active transport. Every attempt is recorded in the Queue tab.

## Deploy on GitHub Pages

1. Push the repository to GitHub.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select your branch, and pick **either** folder:
   - **`/ (root)`**: the root `index.html` redirects to `docs/`, so the app opens at `https://<user>.github.io/<repo>/docs/`.
   - **`/docs`**: the app opens directly at `https://<user>.github.io/<repo>/`.
4. Save, wait about a minute, then open the URL.

`.nojekyll` (in the root and in `docs/`) turns off Jekyll processing, so the site is served exactly as written. There is nothing to build.

### Limitations on the hosted page

- **Mixed content blocks HTTP.** Pages is served over HTTPS, and browsers refuse to call a plain `http://` printer from an HTTPS page. The app detects this and says so. Use **WebUSB** or **Web Serial** on the hosted page. To use HTTP, run the app from `http://localhost` as in [Quick start](#quick-start).
- **CORS.** For HTTP status to be readable, the printer or bridge must send CORS headers.
- **Secure context.** WebUSB and Web Serial need HTTPS or `localhost`.
- **Per-browser data.** History and settings stay in one browser on one origin. They aren't shared between devices.
- **No authentication.** Anyone who can open the page and reach the printer can send it commands.

## Project structure

```
docs/
├── index.html
├── css/styles.css
├── .nojekyll
└── js/
    ├── app.js            # entry point: wires the UI, controller and poller together
    ├── printer.js        # PrinterController: validate, queue, send, record jobs
    ├── escpos.js         # ESC/POS byte builders
    ├── state.js          # printer state shape and helpers
    ├── poller.js         # status polling loop (never overlaps itself)
    ├── storage.js        # localStorage: jobs, errors, temperature history, pruning
    ├── settings.js       # defaults and validation
    ├── events.js         # small event emitter
    ├── transports/       # base, demo, http, webusb, webserial, index (registry)
    └── ui/               # statusCard, chart (canvas), controlPanel, queue, alerts,
                          # hexViewer, settingsPanel, dom helpers
```

### Adding a transport

A transport implements four methods from `js/transports/base.js`:

```js
connect()          // open the link
send(bytes)        // Uint8Array of ESC/POS data
getStatus()        // resolves to the printer state shape
disconnect()
```

Add the file in `js/transports/`, register it in `transports/index.js` and add its id to `TRANSPORT_IDS` in `settings.js`.

## Testing status

What has been checked:

- Every command produces the same ESC/POS bytes as the original TypeScript builders.
- In headless Chromium, in Demo mode, the dashboard loaded without console errors. Each control sent the right bytes, alerts opened and cleared, and settings and history survived a reload.

What has **not** been tested: a real printer over HTTP, WebUSB or Web Serial, Firefox and Safari, and a live GitHub Pages deployment. The WebUSB and Web Serial code was written from the specifications. Try your own printer and report problems.

## Legacy version

The first implementation is kept for reference and is not needed by the static app:

- `backend/`: Express, Socket.io and SQLite server that talks to the printer over HTTP
- `frontend/`: React, Vite and Tailwind dashboard

It is about 70% complete (9 of 11 planned tasks). Known gaps: the poller is never started, the dashboard components aren't mounted, state field names disagree between backend and frontend, URLs are hardcoded to `localhost:3000`, several `.env.example` values are ignored, and there are no tests. The static app in `docs/` fixes these.

To run it:

```bash
npm install
cp backend/.env.example backend/.env    # set PRINTER_HOST and PRINTER_PORT
npm run dev                             # backend :3000, Vite dev server
npm run build && npm start              # production: one process serves API and UI
```

Planning notes are in `PLAN_LEDGER.md`, `PROGRESS.md` and `FINAL_STATUS.md`.

## License

None specified. The package is marked `private`.
