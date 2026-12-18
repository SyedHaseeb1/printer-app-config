# Printer Control App

A web dashboard for monitoring and controlling an ESC/POS thermal printer. An Express + Socket.io backend talks to the printer over HTTP and logs activity to SQLite. A React frontend shows status and sends commands.

> **Status: ~70% complete (9 of 11 planned tasks).** The backend API and the dashboard components exist, but a few pieces aren't wired together yet. See [Known limitations](#known-limitations) before relying on it.

## Features

- Printer commands: beep, heat, speed, cut, feed, reset
- Live printer state pushed to the browser over Socket.io
- SQLite logging of print jobs, errors and temperature history (WAL mode)
- REST API for status, logs and temperature graphs
- Single-process production mode: the backend serves the built frontend

## Tech stack

| Layer | Technology |
|-------|------------|
| Backend | Node.js (>= 18), Express 4, Socket.io 4, better-sqlite3, TypeScript, tsx |
| Frontend | React 18, Vite 5, Tailwind CSS 3, axios, socket.io-client, TypeScript |
| Repo | npm workspaces monorepo (`backend/`, `frontend/`), ES modules |

## Project structure

```
printer-control-app/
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

## How it talks to the printer

The backend does not use CUPS, IPP or a serial port. `PrinterClient` makes plain HTTP calls to the printer (or a print-server bridge in front of it):

- `GET  http://<PRINTER_HOST>:<PRINTER_PORT>/status`
- `POST http://<PRINTER_HOST>:<PRINTER_PORT>/raw`, sending ESC/POS bytes as `application/octet-stream`

Your printer or bridge must expose those two endpoints.

## Getting started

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

## API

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

## Known limitations

This is a work in progress. Things to know:

- **No live polling.** `PrinterPoller` is defined but never started, so printer state stays at its default (offline, temperature 0) until the poller is wired into `index.ts`.
- **The dashboard isn't mounted.** `App.tsx` renders a basic status view. `Dashboard`, `ControlPanel`, `PrintQueue`, `Alerts` and `TemperatureChart` exist but aren't imported yet.
- **State field names disagree.** The backend uses camelCase (`paperLevel`, `isOnline`). Some frontend code reads snake_case (`paper_level`, `is_online`).
- **Hardcoded URLs.** The frontend hooks call `http://localhost:3000` directly, which breaks if the app is served from another host or port. The Vite `/api` proxy targets port 3001 and isn't used.
- **Config gaps.** Several `.env.example` variables are ignored. The SQLite file is always `backend/printer_control.db`.
- **No authentication.** Anyone who can reach the server can send commands to the printer. Don't expose it to an untrusted network.
- **No tests**, Dockerfile or CI yet.
- Command handlers use `parseInt(x || default)`, so an explicit `0` becomes the default value.

## Roadmap

- Start the poller and push live updates to clients
- Mount the dashboard in `App.tsx` and align the state field names
- Make the API base URL configurable
- Wire up the unused environment variables
- Unit and integration tests, including against a real printer
- Authentication for command endpoints

## License

None specified. The package is marked `private`.
