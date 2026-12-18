# Printer Postman

## Run offline (no server, no Python, no GitHub Pages)

Open **`offline/printer-postman.html`** in your browser (double-click it, or `chromium offline/printer-postman.html`). It is one self-contained file: the page calls the printer's IP address directly with `fetch()`. Nothing is served, nothing goes through the internet, and it starts in Direct mode. Type the printer's IP at the top and press **Test printer** on the Connection page.

A page opened from disk has the origin `null`. There is no mixed-content problem (the https/Pages advice does not apply), and **CORS is the only thing that can block it**. If your printer sends no CORS headers, the request still reaches the printer, but the browser refuses to show the reply to the page. Browsers do not let a page lift that rule, so there is an **optional** launcher:

```sh
offline/launch-browser.sh        # honours BROWSER=chromium; also finds google-chrome, brave, edge
# by hand:
chromium --user-data-dir=/tmp/printer-postman-profile --disable-web-security --disable-site-isolation-trials "file://$PWD/offline/printer-postman.html"
```

> **Warning.** The launcher starts the browser with web security **off**, in a throwaway profile (`/tmp/printer-postman-profile`), and opens only the local file. In that window any page can read other sites' data. Use it **only for this tool**: no other websites, no sign-ins, no extensions. Close it when done. Chrome needs the separate `--user-data-dir` for the flag to take effect. Firefox and Safari have no equivalent. Check first whether you need it (below).

What the flag changes, measured against a local mock (see "What was and was not tested"): replies from a printer without CORS headers become readable, and the OPTIONS preflight for JSON POSTs and the `XSRF-TOKEN` header is skipped. What it does **not** change: the browser still refuses to send a `Cookie` header, so a printer that wants `Cookie: TOKEN=...` as well as the token header still cannot be used for calls that need login.

**Still impossible in any browser, offline or not:** raw TCP on port 9100 (live status, ESC/POS bytes, ticket printing, port check), the `Cookie` request header, and PDF files saved to disk (use Print, Save as PDF). Those need `printer_postman.py` (bridge mode).

**Rebuild the file** after changing anything in `docs/` (Node 18+, no packages): `node tools/build-offline.mjs`. `node tools/build-offline.mjs --check` tells you whether the committed file is current. The build inlines `docs/css`, bundles `docs/js` (the ES modules) into one classic script, and tightens the Content-Security-Policy (the script is allowed by hash; no external resources). Same input gives the same output.

**Does my printer send CORS headers?** Two read-only commands you can run yourself (replace `PRINTER_IP`; they change and print nothing):

```sh
# 1. The preflight the browser sends before the login POST and the XSRF-TOKEN header
curl -i -X OPTIONS 'http://PRINTER_IP/cgi-bin/api.cgi?opcode=0x2000' \
  -H 'Origin: null' -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: content-type,xsrf-token'

# 2. A plain read (model name, no login), as the page would send it
curl -i 'http://PRINTER_IP/cgi-bin/api.cgi?opcode=0x100b' -H 'Origin: null'
```

How to read the output:

- **No `Access-Control-` lines at all** in either answer: the printer sends no CORS headers. The offline page can send requests but cannot read replies, so use `offline/launch-browser.sh`.
- Command 2 shows `Access-Control-Allow-Origin: *` (or `null`): replies are readable by a file page.
- Command 1 answers `200` or `204` and lists `Access-Control-Allow-Origin` (`*` or `null`), `Access-Control-Allow-Methods` containing `POST`, and `Access-Control-Allow-Headers` containing `content-type` and `xsrf-token` (or `*`): login and token calls pass the preflight. A `404`/`405`, or missing `Allow-Headers`, means the browser blocks JSON POSTs and the token header even if command 2 is readable.
- Both fully allowed: you do not need the launcher; plain `offline/printer-postman.html` is enough (Chrome may ask once to allow "local network" access: choose Allow).

A small tester for Sunmi network printers. It reads a printer's settings and status, explains them in plain English, builds a report, sends custom requests, and (in bridge mode) can print a dummy ticket. Everything that could change or print anything asks you to confirm first.

## Two ways to run it

| Mode | What talks to the printer | Needs Python? | Best for |
| --- | --- | --- | --- |
| **Direct** (default) | Your browser, with `fetch()`, from the static site in `docs/` | No | Reading the printer's web API, if the printer allows it |
| **Bridge** (optional) | `printer_postman.py` on your computer; the page only talks to it | Yes (Python 3, standard library only) | Everything, including raw port 9100 and cookie login |

Switch on the **Connection** page (sidebar). The choice is remembered in your browser. A fresh install starts in Direct mode and never contacts the bridge address in that mode.

## Direct mode: what to expect

Direct mode is best effort. A web page has hard limits, and whether your printer works depends on the printer itself. The **Test printer** panel (Connection page) checks your printer step by step and tells you in plain language what will and will not work.

| Feature | Direct mode | Why |
| --- | --- | --- |
| Model, serial, paper width (no login) | Works if the printer sends CORS headers | The browser hides replies from servers that do not allow the page |
| Versions, network, print settings, cutter, print log (need login) | Works only if the printer accepts the token **without** the Cookie header | A browser cannot set `Cookie`; the bridge sends `Cookie: TOKEN=...` and `XSRF-TOKEN` |
| Custom request, with confirm before writes | Works under the same conditions; the same read-only opcode list as the Python app decides what needs confirmation | |
| Overview and report | Reads only; opens as a printable page (Print, Save as PDF) | No PDF file can be written by a page |
| Live status, custom ESC/POS bytes, dummy ticket printing, port check | **Not possible** (shown as disabled, with the reason and a "Use bridge mode" button) | Needs raw TCP on port 9100; a page cannot open sockets |
| PDF saved on disk, reports/tickets stored by the bridge | **Not possible** | Needs the bridge |
| Ticket preview, download `.bin`, copy hex | Works | Done in the browser. Print the file with e.g. `nc PRINTER_IP 9100 < dummy_ticket.bin` |

Three things decide whether Direct mode works with your printer, and none of them can be fixed from the page:

1. **CORS.** The printer must answer with `Access-Control-Allow-Origin`, and, because the API uses JSON and an `XSRF-TOKEN` header, also answer the `OPTIONS` preflight allowing `Content-Type` and `XSRF-TOKEN`. If it does not, the printer answers but the browser refuses to show the reply to the page ("answered but unreadable").
2. **Mixed content.** A page on `https` (GitHub Pages) calling a plain `http` printer is blocked by default. Fixes: in Chrome or Edge click the padlock or tune icon beside the address, Site settings, set **Insecure content** to **Allow**, reload; or open the page from `http://localhost` (see below). Firefox and Safari offer no equivalent per-site switch.
3. **Cookie login.** If the printer insists on `Cookie: TOKEN=...` in addition to the token header, calls that need login fail with "not logged in" even after a successful login. The app then says so. Use bridge mode for those.

Chrome and Edge may also ask whether the site may look for and connect to devices on your local network. Choose Allow. If you chose Block earlier: padlock or tune icon, Site settings, **Local network access**, Allow.

### Test printer: the steps

1. **Page origin and protocol:** https or http, and whether mixed content is likely.
2. **Reachability:** a `no-cors` request tells whether anything answers; it separates "no answer in 5 s" from "failed at once" (refused, or blocked by the browser; the browser does not say which).
3. **Readable reply:** a normal GET of opcode `0x100b`; if step 2 answered but this fails, the printer sends no usable CORS headers.
4. **Preflight:** a JSON POST (login style), then the same with the `XSRF-TOKEN` header.
5. **Optional login test:** with your user and password (used once, never stored), then a read that carries only the token header, to see whether the Cookie is needed.
6. **Verdict:** a feature table (works, partly, not known, not possible) and the exact remedies for what failed.

The test only sends read-only requests: model name (`0x100b`) and, with a login test, login (`0x2000`) and versions (`0x1006`).

### Run it from http://localhost instead of https

Any static file server works, for example (run from the project folder):

```
python3 -m http.server 8000 --directory docs
```

or `npx serve docs`, or an editor's "live server". Then open `http://localhost:8000`. An `http` page can call an `http` printer without the mixed-content block. (You cannot open `docs/index.html` from a `file://` path: browsers refuse ES modules there.)

## GitHub Pages

Settings, Pages, "Deploy from a branch", branch `master.js` (or whichever branch holds this code), folder:

- `/docs`: serves the UI directly, or
- `/ (root)`: the root `index.html` redirects to `docs/`.

`docs/.nojekyll` is included. The site is static: no build step, no external resources. The page is on `https`, so read the mixed-content note above before blaming the app.

## Bridge mode (optional)

`printer_postman.py` is a local Python 3 program (standard library only). It is the only thing that can open raw TCP sockets and set the `Cookie` header. It also still serves the original all-in-one UI.

```
 Browser tab                          Your computer                       Your LAN
+------------------------+  fetch   +--------------------------+  HTTP   +-----------+
| docs/ UI, bridge mode  | -------> | printer_postman.py       | ------> | printer   |
| (GitHub Pages, or any  |  JSON    | bridge, 127.0.0.1:8765   |  TCP    | :80, :9100|
|  static host)          | <------- | session token, confirm   | ------> |           |
+------------------------+  CORS:   | gate, private-IP check   |         +-----------+
                      only listed   +--------------------------+
                      origins
```

### Quick start

Original all-in-one (unchanged): `python3 printer_postman.py`, then open http://127.0.0.1:8765. An optional port can be given: `python3 printer_postman.py 9000`.

Hosted UI plus local bridge:

1. Host `docs/` (GitHub Pages, or `python3 -m http.server 8000 --directory docs`).
2. Start the bridge and tell it which site may use it:

   ```
   python3 printer_postman.py --allow-origin https://YOUR-NAME.github.io
   ```

   `--allow-origin` can be repeated, or set `PRINTER_POSTMAN_ALLOW_ORIGINS=origin1,origin2`. Give the exact origin (scheme, host, optional port; no path, never `*`).
3. Open the page, go to **Connection**, choose **Bridge**. It checks `http://127.0.0.1:8765` (changeable; saved in your browser). If the bridge is not running, the page shows how to start it.
4. Enter the printer's IP address at the top and use the pages in the sidebar.

Chrome and Edge may ask whether the site may "access devices on your local network" the first time (a public site calling `127.0.0.1`). Choose Allow.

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

- Direct mode depends on the printer's CORS behaviour, mixed-content rules and cookie handling (above). It can fail entirely for a printer that sends no CORS headers; the Test printer panel will say so.
- Direct mode cannot do raw TCP: no live status, ESC/POS, ticket printing or port check. Those pages are disabled with an explanation.
- Direct mode shows only the reply headers the printer exposes through CORS.
- Bridge mode does nothing without the bridge running on the same computer as the browser, and an `https` page cannot reach a plain-`http` bridge on another machine.
- The bridge builds the PDF with Chromium or Chrome installed on its computer. Without one (and always in direct mode), use the printable page: browser Print, Save as PDF.
- The printer IP field starts empty in the hosted UI; it is remembered per browser after you enter it. The password is never stored. Saved in `localStorage`: mode, bridge address, printer address, ports and web user name.

## What was and was not tested

Tested against local mock servers on `127.0.0.1` only (a mock Sunmi HTTP API with switchable CORS and auth style, and in bridge mode also a mock port 9100), using headless Chromium driven over the DevTools protocol:

- Direct mode, mock with permissive CORS: Test printer verdict "works"; login; reads with and without login (only `XSRF-TOKEN` reached the mock, no Cookie); write opcode asks for confirmation, Cancel sends nothing, OK sends once; a typed `Cookie` header is dropped with a notice; POST to a non-API path asks to confirm; overview and printable report.
- Direct mode, mock without CORS: the test reports "answered but unreadable", and the pages show the same explanation.
- Direct mode, closed port: "failed at once" message on the test and on the pages.
- Direct mode, mock that wants the Cookie: the test and the pages show the cookie limitation.
- Disabled pages (live status, ESC/POS, ticket printing) show their reasons; fresh install defaults to direct mode and makes no request to the bridge address.
- Mixed content: an https page (self-signed certificate) calling `http://fake.test` (mapped to loopback so the browser treats it as non-local) is blocked and the test says so; with insecure content allowed the same test passes.
- Bridge mode smoke test against the existing bridge and mock: mode switch, connect check, reads, login with Cookie and token header, live status over TCP, ticket print enabled, PDF path, and the setup help when the bridge is down.
- No console errors other than the browser's own CORS and network lines.

**Offline build (`offline/printer-postman.html`), measured with headless Chromium 153 on Linux against local mock servers on 127.0.0.1 only:**

| Case (page opened as `file://`, origin `null`) | Result |
| --- | --- |
| `docs/index.html` opened from disk | Fails: `Access to script at 'file:///.../js/app.js' from origin 'null' has been blocked by CORS policy` (ES modules are not loaded from `file://`). This is why the single-file build exists. |
| Printer sends no CORS headers, normal browser | The request reaches the printer (`Origin: null`), the reply is hidden. JSON POSTs and the `XSRF-TOKEN` header are blocked at the preflight (the printer never sees the POST). The page reports "answered but unreadable" and shows the launcher. |
| Printer sends `Access-Control-Allow-Origin: *`, or `null`, and allows `Content-Type, XSRF-TOKEN` | Everything works: probe, login, token calls, read opcodes, confirm-before-write. |
| Printer sends no CORS headers, browser from `launch-browser.sh` | Replies readable; no preflight is sent at all; no `Origin` header is sent. |
| Forbidden `Cookie` header, with or without the flag | Never sent. A cookie-only printer still fails for calls that need login. |
| `docs/` served over http, and bridge mode | Re-run: direct-mode suite and bridge smoke test pass. |

**Not tested:** the launcher with a visible (non-headless) window, a real printer (whether it sends CORS headers, accepts the token without the Cookie, or answers `OPTIONS` is unknown), a real GitHub Pages deployment, Chrome's local network permission prompt and the "Insecure content" setting itself (the flag-based equivalent was used), Firefox and Safari, and Windows or macOS. The mock replies come from this project's own notes on the printer's API, so a real device may differ.
