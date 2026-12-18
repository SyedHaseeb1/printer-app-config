# Printer Postman

A small tester for Sunmi network printers. It reads a printer's settings and status, explains them in plain English, builds a PDF report, sends custom requests, and can print a dummy ticket. Everything that could change or print anything asks you to confirm first.

It comes in two parts:

| Part | What it is |
| --- | --- |
| `printer_postman.py` | A local Python 3 program (standard library only). It is the **bridge**: the only thing that talks to a printer. It also still serves the original all-in-one UI. |
| `docs/` | The same UI as a static site (plain HTML, CSS and JavaScript modules, no build step, no external resources). It can be hosted on GitHub Pages and talks only to the bridge. |

## Why a bridge is unavoidable

A web page, however it is hosted, cannot do two things this printer needs:

- open a raw TCP socket (ESC/POS on port 9100, port checks, the telnet probe), and
- set the `Cookie` header (the printer's HTTP API wants the login token as `Cookie: TOKEN=...`).

An `https` page also cannot call a plain `http` device on your LAN (mixed content). So the hosted UI never contacts a printer. It sends JSON to the bridge on your own computer, and the bridge does the printer I/O.

```
 Browser tab                          Your computer                       Your LAN
+------------------------+  fetch   +--------------------------+  HTTP   +-----------+
| docs/ UI               | -------> | printer_postman.py       | ------> | printer   |
| (GitHub Pages, or any  |  JSON    | bridge, 127.0.0.1:8765   |  TCP    | :80, :9100|
|  static host)          | <------- | session token, confirm   | ------> |           |
+------------------------+  CORS:   | gate, private-IP check   |         +-----------+
                      only listed   +--------------------------+
                      origins
```

## Quick start

### Mode 1: original all-in-one (unchanged)

```
python3 printer_postman.py
```

Open http://127.0.0.1:8765. An optional port can be given: `python3 printer_postman.py 9000`. No other website can use it in this mode.

### Mode 2: hosted UI plus local bridge

1. Host `docs/` (see "GitHub Pages" below) or serve it locally, for example `python3 -m http.server 8000 --directory docs`.
2. Start the bridge and tell it which site may use it:

   ```
   python3 printer_postman.py --allow-origin https://syedhaseeb1.github.io
   ```

   `--allow-origin` can be repeated, or set `PRINTER_POSTMAN_ALLOW_ORIGINS=origin1,origin2`. Give the exact origin (scheme, host, optional port; no path, never `*`).
3. Open the Pages URL. The page checks the bridge at `http://127.0.0.1:8765` (change it under **Bridge** in the sidebar; the address is saved in your browser). If the bridge is not running, the page shows how to start it.
4. Enter the printer's IP address at the top and use the pages in the sidebar.

Chrome and Edge may ask whether the site may "access devices on your local network" the first time (a public site calling `127.0.0.1`). Choose Allow. Firefox and Safari may behave differently.

## GitHub Pages

Settings, Pages, "Deploy from a branch", branch `master.js` (or whichever branch holds this code), folder:

- `/ (root)`: the root `index.html` redirects to `docs/`, or
- `/docs`: serves the UI directly.

`docs/.nojekyll` is included. The site is static, so there is nothing to build.

## What the bridge exposes

All endpoints are on `127.0.0.1` only.

| Method and path | Purpose |
| --- | --- |
| `GET /` | The original embedded UI (same-origin use). |
| `GET /api/ping` | Returns `{"app":"printer-postman","bridge":1}`. Used by the hosted UI's connection check. |
| `POST /api/http` | HTTP request to the printer (`host`, `port`, `method`, `path`, `headers`, `body`, `use_session`, `confirmed`). Anything not on the read-only list returns `{"needs_confirm": "..."}` until resent with `confirmed: true`. |
| `POST /api/login`, `POST /api/logout` | Log in to the printer's web API; the token is kept in the bridge's memory and attached as `Cookie` and `XSRF-TOKEN`. |
| `POST /api/tcp` | Send hex bytes to port 9100 and read the reply. Status queries run directly; other bytes need `confirmed: true`. |
| `POST /api/ports` | Check a fixed list of well-known ports on the printer (telnet greeting is read, no credentials are sent). |
| `POST /api/pdf` | Build the PDF report with a local Chromium/Chrome and store it in `reports/`. |
| `GET /reports/<name>.pdf` | Download a generated report. |
| `OPTIONS *` | CORS preflight, answered only for allowed origins. |

## Security notes

Things the bridge does, in both modes:

- Listens on `127.0.0.1` only, and rejects any request whose `Host` is not `127.0.0.1:<port>` or `localhost:<port>` (blocks DNS rebinding).
- Only talks to private LAN addresses. Loopback, link-local and other special addresses are refused unless `PRINTER_POSTMAN_ALLOW_LOOPBACK=1` is set, which exists only for testing against local mock servers. The address is resolved once and that exact address is connected to.
- The write/print confirmation is enforced by the bridge: unknown opcodes and unknown ESC/POS bytes are refused until the request carries `confirmed: true`.
- `/api/pdf` only accepts the report document the UI builds (it starts with a content security policy that blocks scripts and network access).

The CORS addition:

- The allowlist is **empty by default**, so with no flag the behaviour is the same as before: other websites cannot call the bridge.
- A listed origin gets `Access-Control-Allow-Origin` set to that exact origin (never `*`) and `Vary: Origin`. Preflight (`OPTIONS`) is answered only for listed origins, only for `GET`/`POST` and the `Content-Type` header, and includes `Access-Control-Allow-Private-Network: true` when the browser asks.
- Every other origin gets a plain 403 with no CORS headers, so the browser blocks the request and the reply.

**What listing a site means.** While the bridge is running, any page loaded from a listed origin can ask it to talk to printers on your LAN, including sending requests with `confirmed: true` that skip the confirmation prompt. The confirmation is a rule inside the bridge, not something a website you listed cannot bypass. List only sites you control or trust, and stop the bridge when you are not using it. On GitHub Pages the origin is the whole `https://<user>.github.io` site, so every project page under that user is in the same origin.

The printer's web password is typed into the page and sent to the bridge only to log in; it is not saved in the browser. Saved in `localStorage`: bridge address, printer address, ports and web user name.

`reports/` and `tickets/` can contain device details (serial numbers, addresses, open ports). They are listed in `.gitignore` so they are not published. If they were committed earlier, `.gitignore` does not remove them from the repository or its history.

## Limitations

- The hosted UI does nothing without the bridge running on the same computer as the browser.
- An `https` Pages site can reach the bridge on `127.0.0.1` but not a plain-`http` bridge on another machine.
- The PDF report is made by the bridge using Chromium or Chrome installed on that computer. Without one, the UI offers a printable page (browser Print, Save as PDF).
- The PDF link opens from the bridge address, and the saved path shown is on the computer running the bridge.
- The printer IP field starts empty in the hosted UI (the original had a fixed default); it is remembered per browser after you enter it.

## What was and was not tested

Tested against local mock servers only (a mock Sunmi HTTP API and a mock port 9100 on `127.0.0.1`), using headless Chromium: bridge connection check, login (cookie and token header reached the mock), opcode reads, write opcode confirm flow (cancel sends nothing, OK resends with `confirmed`), raw hex send and receive, dummy ticket print confirm, live status, "what can be changed", overview, PDF report, a non-allowed origin being blocked (reads and preflight), the empty state when the bridge is down, and no console errors. The rendered text of every page matched the original UI for the same mock data.

**Not tested:** a real printer, a real GitHub Pages deployment, Chrome's local-network permission prompt for public site to loopback, Firefox and Safari, and Windows or macOS. The mock replies are written from this project's own notes on the printer's API, so a real device may differ.
