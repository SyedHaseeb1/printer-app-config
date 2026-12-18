# Printer Control App

A dashboard for monitoring and controlling an ESC/POS thermal printer. The main app is now a **static, no-build HTML + JavaScript (ES modules) site in [`docs/`](docs/)** that runs entirely in the browser and can be hosted on GitHub Pages. It talks to the printer over HTTP, WebUSB or Web Serial, or uses a built-in demo simulator, and stores jobs, errors and temperature history in the browser (localStorage).

The original Express + Socket.io + SQLite backend and React/Vite frontend are retained, unchanged, in `backend/` and `frontend/` (see [Legacy backend and frontend](#legacy-backend-and-frontend)).

## Static browser app (`docs/`)

- Tabs: Overview (status card, temperature chart, active alerts), Control, Queue (job history), Alerts (error log), Settings
- Controls: beep, heat, speed, cut (full/partial), feed, reset, test print, plus a "Last sent bytes" hex viewer
- Printer transports, selectable in Settings and remembered:
  - **Demo simulator** (default): fake printer with drifting temperature and paper level; needs no hardware
  - **HTTP**: `GET http://HOST:PORT/status` and `POST /raw` (`application/octet-stream`). Default host `10.32.6.93`, port `80`. If CORS blocks reading the response, requests fall back to `no-cors`: they still reach the printer, but the response (and status) cannot be read
  - **WebUSB**: claims a printer-class USB interface with a bulk OUT endpoint
  - **Web Serial**: configurable baud rate; reads paper status via `GS r 1` when the printer answers
- Polling in the browser (default 2 s, configurable 1-60 s) replaces Socket.io
- Jobs, error log, temperature history and settings persist in localStorage; data older than 7 days (configurable) is deleted automatically, and Settings has a "Clear stored data" button
- Command values are validated (0 is a valid value); state uses one camelCase shape; no hardcoded URLs; no external network requests

WebUSB and Web Serial cannot report a printhead temperature, so the temperature shows "n/a" for those transports.

### Run locally

```bash
cd docs
python3 -m http.server 8000     # any static file server works
# open http://localhost:8000
```

Open it via `http://localhost` rather than `file://`, because browsers do not load ES modules from `file://`. WebUSB and Web Serial also need a secure context (`https://` or `localhost`).

### Deploy on GitHub Pages

1. Push the repository to GitHub.
2. Go to **Settings -> Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select branch **main** and folder **/docs**, then save.
4. Open the URL GitHub shows (`https://<user>.github.io/<repo>/`).

`docs/.nojekyll` disables Jekyll processing. There is no build step.

Limitations when hosted on GitHub Pages:

- **Mixed content:** Pages is served over `https`, and browsers block `https` pages from calling a plain `http://` printer. The HTTP transport therefore will not work against a LAN printer from the hosted page (the app detects this and says so). Open the page via `http://localhost` (as above), or use WebUSB, Web Serial or Demo.
- **CORS:** the printer or bridge must send CORS headers for status to be readable; otherwise the app can only send fire-and-forget commands.
- **Browser support:** WebUSB and Web Serial work in Chromium-based browsers (Chrome, Edge, Opera) only; Firefox and Safari do not support them. HTTP and Demo work everywhere. Those options are disabled with an explanation when unsupported.
- Data is stored per browser and per origin; it is not shared between devices.

## Legacy backend and frontend

The sections below describe the original Node/React implementation, which is kept for reference and still works as described. It is not required for the static app.

> **Legacy status: ~70% complete (9 of 11 planned tasks).** The legacy backend API and dashboard components exist, but a few pieces are not wired together (see [Known limitations (legacy)](#known-limitations-legacy)). The static app in `docs/` fixes these issues: the poller is started, the dashboard is mounted, the state is camelCase everywhere, values of `0` are accepted and nothing is hardcoded to localhost.

## Features (legacy)

- Printer commands: beep, heat, speed, cut, feed, reset
- Live printer state pushed to the browser over Socket.io
- SQLite logging of print jobs, errors and temperature history (WAL mode)
- REST API for status, logs and temperature graphs
- Single-process production mode: the backend serves the built frontend

## Tech stack (legacy)

| Layer | Technology |
|-------|------------|
| Backend | Node.js (>= 18), Express 4, Socket.io 4, better-sqlite3, TypeScript, tsx |
| Frontend | React 18, Vite 5, Tailwind CSS 3, axios, socket.io-client, TypeScript |
| Repo | npm workspaces monorepo (`backend/`, `frontend/`), ES modules |

## Project structure

```
printer-control-app/
├── docs/                     # static browser app (GitHub Pages), no build step
│   ├── index.html, css/, .nojekyll
│   └── js/                   # app, escpos, state, poller, storage, transports/, ui/
├── backend/
│   ├── src/
│   │   ├── index.ts          # Express + Socket.io server, /health, static serving
│   │   ├── api/              # routes, status, commands, logs
│   │   ├── printer/          # HTTP client, ESC/POS command builders, state, poller
│   │   └── db/               # SQLite schema, init, queries
│   └── .env.example
├── frontend/
│   └── src/
│       ├── App.tsx
│       ├── components/       # Dashboard, StatusCard, ControlPanel, PrintQueue, Alerts, TemperatureChart
│       └── hooks/            # useWebSocket, useAPI
├── PLAN_LEDGER.md            # original task plan
├── PROGRESS.md / FINAL_STATUS.md
└── package.json
```

## How it talks to the printer (legacy)

The backend does not use CUPS, IPP or a serial port. `PrinterClient` makes plain HTTP calls to the printer (or a print-server bridge in front of it):

- `GET  http://<PRINTER_HOST>:<PRINTER_PORT>/status`
- `POST http://<PRINTER_HOST>:<PRINTER_PORT>/raw`, sending ESC/POS bytes as `application/octet-stream`

Your printer or bridge must expose those two endpoints.

## Getting started (legacy)

### Prerequisites

- Node.js >= 18 and npm >= 9
- A printer reachable over HTTP as described above

### Install

```bash
npm install
```

### Configure

```bash
cp backend/.env.example backend/.env
```

Edit `backend/.env`. The variables the code currently reads are:

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `3000` | Backend port |
| `NODE_ENV` | — | `production` makes the backend serve the built frontend |
| `CORS_ORIGIN` | `http://localhost:3001` | Allowed browser origin |
| `PRINTER_HOST` | `localhost` | Printer hostname or IP |
| `PRINTER_PORT` | `9100` | Port of the printer's HTTP endpoint |

`.env.example` also lists `PRINTER_HTTP_PORT`, `PRINTER_RAW_PORT`, `DATABASE_PATH`, `LOG_LEVEL`, `POLLING_INTERVAL_MS`, `DATA_RETENTION_DAYS` and `AUTO_CLEANUP_ENABLED`. The code does not read these yet. Set `PRINTER_PORT`, not `PRINTER_HTTP_PORT`.

### Run in development

```bash
npm run dev
```

This starts the backend (`tsx`) and the Vite dev server together. The backend listens on port 3000. Vite also prefers port 3000 and falls back to 3001 if it's taken. Make sure `CORS_ORIGIN` matches the port Vite actually uses.

### Build and run in production

```bash
npm run build   # builds both workspaces and copies the frontend into backend/dist/public
npm start       # NODE_ENV=production, serves API + UI from one process
```

`npm start` uses Unix shell syntax (`mkdir -p`, `cp -r`, inline env vars), so on Windows run it under WSL or Git Bash.

### Type checking

```bash
npm run type-check -w backend
npm run type-check -w frontend
```

There is no test suite yet.

## API (legacy)

All JSON responses use `{ success, data?, error? }`. Command responses also include `action`.

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Liveness check |
| GET | `/api/status` | Current in-memory printer state |
| GET | `/api/logs/errors?limit=50&offset=0` | Error log |
| GET | `/api/logs/jobs?limit=100&offset=0` | Print job log |
| GET | `/api/graphs/temperature?hours=24` | Temperature history |
| POST | `/api/command/beep` | Body: `{ "duration": 100 }` |
| POST | `/api/command/heat` | Body: `{ "temperature": 210, "printSpeed": 50 }` |
| POST | `/api/command/speed` | Body: `{ "speed": 50 }` |
| POST | `/api/command/cut` | Body: `{ "partial": false }` |
| POST | `/api/command/feed` | Body: `{ "lines": 1 }` |
| POST | `/api/command/reset` | No body |

Every command is recorded in the `print_jobs` table.

**WebSocket (Socket.io, same port as the API):** the server emits a `message` event with `{ type: "status_update", timestamp, data: PrinterState }` when a client connects and whenever `emitPrinterUpdate()` is called.

Example:

```bash
curl -X POST http://localhost:3000/api/command/feed \
  -H 'Content-Type: application/json' \
  -d '{"lines": 3}'
```

## Known limitations (legacy)

This is a work in progress. Things to know:

- **No live polling.** `PrinterPoller` is defined but never started, so printer state stays at its default (offline, temperature 0) until the poller is wired into `index.ts`.
- **The dashboard isn't mounted.** `App.tsx` renders a basic status view. `Dashboard`, `ControlPanel`, `PrintQueue`, `Alerts` and `TemperatureChart` exist but aren't imported yet.
- **State field names disagree.** The backend uses camelCase (`paperLevel`, `isOnline`). Some frontend code reads snake_case (`paper_level`, `is_online`).
- **Hardcoded URLs.** The frontend hooks call `http://localhost:3000` directly, which breaks if the app is served from another host or port. The Vite `/api` proxy targets port 3001 and isn't used.
- **Config gaps.** Several `.env.example` variables are ignored. The SQLite file is always `backend/printer_control.db`.
- **No authentication.** Anyone who can reach the server can send commands to the printer. Don't expose it to an untrusted network.
- **No tests**, Dockerfile or CI yet.
- Command handlers use `parseInt(x || default)`, so an explicit `0` becomes the default value.

## Roadmap (legacy)

- Start the poller and push live updates to clients
- Mount the dashboard in `App.tsx` and align the state field names
- Make the API base URL configurable
- Wire up the unused environment variables
- Unit and integration tests, including against a real printer
- Authentication for command endpoints

## License

None specified. The package is marked `private`.
