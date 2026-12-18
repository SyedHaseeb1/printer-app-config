# Printer Control App

A browser dashboard for monitoring and controlling an ESC/POS thermal printer. It is plain HTML and JavaScript (ES modules) with **no build step and no server**, so you can host it on GitHub Pages or open it from any static file server.

The app lives in [`docs/`](docs/). It talks to a real printer over HTTP, WebUSB or Web Serial. Until a printer is connected the dashboard shows "Not connected" and no data.

> The original Node/React version is still in `backend/` and `frontend/`. See [Legacy version](#legacy-version).

## Features

- **Dashboard tabs:** Overview (status, temperature chart, active alerts), Control, Queue (job history), Alerts (error log) and Settings
- **Printer commands:** beep, heat, speed, cut (full or partial), feed, reset and test print
- **Last sent bytes:** a hex viewer shows exactly what went to the printer
- **Three transports:** HTTP (default), WebUSB and Web Serial, chosen in Settings and remembered
- **Connection test:** Settings shows the exact URLs in use and a "Test connection" result (reachable, unreadable because of CORS, blocked, timeout, unreachable)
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

Open <http://localhost:8000>. On the first visit nothing is contacted and the Overview says **Not connected - choose a transport in Settings**.

The default transport is **HTTP** with host `10.32.0.204`, port `80`. Open **Settings**, press **Test connection**, then **Save settings** (or press **Connect** in the header). To use USB or serial instead, pick that transport in Settings and press **Connect**.

After you have saved settings once, the page reconnects to that printer automatically on each load.

## Transports

| Transport | Reaches the printer via | Works on the HTTPS Pages site | Temperature | Browsers |
|-----------|-------------------------|-------------------------------|-------------|----------|
| **HTTP** (default) | `GET /status` and `POST /raw` on the printer or a bridge | **Only if the browser allows it** (mixed content, see [Limitations](#limitations-on-the-hosted-page)) | If the printer reports it and CORS allows reading it | All |
| **WebUSB** | USB printer-class device, bulk OUT endpoint | Yes | Not available (`n/a`) | Chrome, Edge, Opera |
| **Web Serial** | Serial or USB-serial port, configurable baud rate | Yes | Not available (`n/a`) | Chrome, Edge, Opera |

- **HTTP** reads `http://HOST:PORT/status` and posts ESC/POS bytes to `http://HOST:PORT/raw`. The default host is `10.32.0.204` and the default port is `80`. The request is always attempted, even from an HTTPS page. The first POST uses `Content-Type: application/octet-stream`, which makes the browser send a CORS preflight.
- **If CORS blocks reading the reply**, the app retries with `no-cors`. The request still reaches the printer, but the response is opaque. The UI then says **Reachable** with "status unreadable (CORS)" rather than Online or Offline, and the job is marked as sent but unconfirmed. In `no-cors` mode the browser drops non-safelisted headers, so that POST carries the raw bytes with **no** `Content-Type` header. If your printer needs `application/octet-stream`, it must send CORS headers (including answering the `OPTIONS` preflight) so the normal request can be used.
- **If the printer can't be reached at all**, the status card shows **Offline** with the reason.
- **WebUSB** only shows that the link is up. It doesn't query printer status.
- **Web Serial** reads paper status with `GS r 1` when the printer answers.

Unsupported transports are disabled in Settings with an explanation.

### Settings

| Setting | Default | Range / notes |
|---------|---------|---------------|
| Transport | `http` | `http`, `webusb`, `webserial` (any other saved value falls back to `http`) |
| HTTP host | `10.32.0.204` | Hostname or IP |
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

- **Mixed content can block HTTP.** Pages is served over HTTPS, and browsers by default refuse to call a plain `http://` printer from an HTTPS page. The app always tries the request. If it fails on an HTTPS page with an `http://` target, it shows an explanation, because the browser doesn't say whether the cause was blocking or an unreachable printer. Fixes, in order:
  1. **Chrome or Edge:** click the padlock (or tune) icon in the address bar, open **Site settings**, set **Insecure content** to **Allow** for this site, and reload. Chrome may also ask for "local network" permission: allow it.
  2. **Run the app from `http://localhost`:** `python3 -m http.server 8000` inside `docs/`, then open <http://localhost:8000>.
  3. **Use WebUSB or Web Serial**, which work on the HTTPS page.
- **CORS.** For HTTP status to be readable, the printer or bridge must send CORS headers. Without them commands can still be sent (`no-cors`), but status stays unreadable and sends can't be confirmed.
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
    ├── transports/       # base, http, webusb, webserial, index (registry)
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

What has been checked (scripted, not by hand on a printer):

- Every command produces the same ESC/POS bytes as the original TypeScript builders.
- The HTTP transport against a mocked `fetch`: success, CORS block then `no-cors`, an HTTPS page with an `http://` target failing (explanation shown only after both attempts fail), timeout, HTTP error status, and migration of old saved settings to `http`.
- In headless Chromium, served from `python3 -m http.server`: the page loads with no console errors in the disconnected state and Settings lists only the real transports. Against a small local mock HTTP printer, with and without CORS headers, Test connection, Connect, each command's bytes (hex viewer), the Queue tab and reconnect after reload all worked. An HTTPS page calling an unroutable `http://` address was blocked and showed the explanation.

What has **not** been tested: a real printer (including the one at `10.32.0.204`) over HTTP, WebUSB or Web Serial; whether your printer's `/status` and `/raw` match the protocol above; whether it sends CORS headers; Chrome's "Insecure content" and "local network" prompts against a real LAN printer; Firefox and Safari; and a live GitHub Pages deployment. The WebUSB and Web Serial code was written from the specifications. Try your own printer and report problems.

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
