# Printer Postman

A small tester for Sunmi network printers. It reads a printer's settings and status, explains them in plain English, builds a report, sends custom requests, and (in bridge mode) can print a dummy ticket. Everything that could change or print anything asks you to confirm first.

## Run offline (no server, no Python, no internet)

The entry point is the **root `index.html`**. It is one self-contained file (inline CSS, one classic script, no external resources), so it works double-clicked from disk and on GitHub Pages. `offline/printer-postman.html` is the identical file at its old path. Open it in your browser, type the printer's IP at the top, and press **Test printer** on the Connection page. The page calls `http://PRINTER_IP/...` straight from your browser with `fetch()`; GitHub (if you use it) only delivers the page. It starts in Direct mode.

### What works with this class of printer

Measured on the real printer's replies (a read-only probe): `GET` replies carry `Access-Control-Allow-Origin: *`; any `OPTIONS` preflight is answered `501 Not Implemented` with no CORS headers; a `POST` with `Content-Type: text/plain` and the JSON text as body is accepted and its reply is readable; without login only opcodes `0x100b` (model, serial) and `0x100c` (paper width) return data, everything else answers `{"data":[],"errcode":-1003}` (not authenticated). So Direct mode sends **only CORS simple requests**: GET/POST, no custom headers, `Content-Type: text/plain`, no credentials. JSON content types and any custom header (`XSRF-TOKEN`) force a preflight and are blocked by the browser.

| What | Direct mode (any normal browser) | Launcher profile (web security off) |
| --- | --- | --- |
| Model and device type (0x100b, 0x100c), no login | **Works** | Works |
| Login (0x2000) as text/plain, token read from the reply | **Works** | Works |
| Reads that need login (versions, network, Wi-Fi, print settings, cutter, Bluetooth, scanner, print log) | **Not known to work.** After login the page tries the token in the URL, in the JSON body and as an `XSRF-TOKEN` header, read-only, and reports which one the printer answered without `-1003`. These are unverified guesses. The printer's own web UI sends `Cookie: TOKEN=...` plus `XSRF-TOKEN`; a page cannot set `Cookie` | **Works, via the session window** (measured on a mock that behaves like the printer): a small window at the printer's own address sends the cookie and the `XSRF-TOKEN` header the way the printer's own page does. See "Session window" below |
| Overview / printable report | Model and device type; sections that need login say why they are empty. The serial number is not shown or written to the report | Same |
| Raw port 9100 (live status, ESC/POS, ticket print, port check) | Impossible in a browser | Impossible |
| Bridge mode (`printer_postman.py`) | Everything, including the Cookie | |

Measured for the launcher profile (Chromium 153 and Brave 154, Linux, headless): a cookie set by a cross-origin reply (`Set-Cookie: TOKEN=...` with no `SameSite`, so Lax by default) is **never stored** when the page fetches it, whatever the flags. With `credentials: include` against `Access-Control-Allow-Origin: *`, a normal browser refuses the request outright; web security off allows it, but the cookie jar stays empty and the next request has no `Cookie`. Combinations tried and found to have no effect: `--disable-features=SameSiteByDefaultCookies,CookiesWithoutSameSiteMustBeSecure,ThirdPartyStoragePartitioning,TrackingProtection3pcd,BlockThirdPartyCookies`, `--test-type`, `XMLHttpRequest` with `withCredentials`, a page on `http://localhost`, a page from `file://`, a page from `data:`. (This Chromium has no working switch for legacy SameSite behaviour; only an enterprise policy file under `/etc`, which this project does not touch.) What does work is below.

### Session window: reads that need login, browser only (launcher browser)

A window that is itself at the printer's address is same-origin and first-party, so inside it a plain `fetch()` stores and sends the cookie and may set `XSRF-TOKEN` without a preflight, exactly like the printer's own web page. With web security off, the app page can run `fetch()` inside that window. Measured on a mock with the printer's rules (Cookie `TOKEN` plus `XSRF-TOKEN` required, `OPTIONS` 501, `Set-Cookie` without `SameSite`): login and an authenticated read (`0x1006`) return data, the mock sees `Cookie: TOKEN=...` and `XSRF-TOKEN`, writes still ask for confirmation first.

1. Run `offline/launch-browser.sh`. It opens the app as a `blob:` page (a tiny `data:` bootstrap un-gzips the page; built on the fly with `gzip` and `base64`, nothing is served). Chrome never lets a `file://` page reach into another window, even with web security off (measured), a `data:`/`blob:`/`http:` page can. A `blob:` page has no `localStorage`, so the IP is not remembered between runs. `--file` opens the plain file instead (no session window).
2. Type the printer's IP, click **Open session window** in the bar at the bottom left (a real click is needed to open the pop-up), then **Test login** or run the Overview.
3. Leave the session window open. Closing it ends the session.

Flags: both `--disable-web-security` and `--disable-site-isolation-trials` are needed (each alone: the window is not accessible). Honoured on Chromium 153 and Brave 154; flag support can change between releases, so if it stops working after an update the Connection page says "Blocked by the browser". The page cannot tell whether the printer accepts this exchange until you try it on the real printer: that part is untested.

### Publish on GitHub Pages

Settings, Pages, "Deploy from a branch", branch `master.js`, folder **`/ (root)`**. The root has `.nojekyll`. `docs/` is only the **editable source** (ES modules; GitHub Pages allows only root or `/docs`, which is why the site used to live there). `docs/index.html` still works over http (`python3 -m http.server 8000 --directory docs`), but it is not the entry point.

**After editing anything in `docs/`, rebuild** (Node 18+, no packages): `node tools/build-offline.mjs`. It writes `index.html` and `offline/printer-postman.html` (same bytes). `node tools/build-offline.mjs --check` fails if either is stale. The build inlines `docs/css`, bundles `docs/js` into one classic script, and sets the Content-Security-Policy (the script allowed by its hash; nothing external). Same input, same output.

### Offline launcher (optional)

A page opened from disk has the origin `null`: no mixed-content problem, and **CORS is the only thing that can block it**. If your printer sends no `Access-Control-Allow-Origin` at all, the request reaches the printer but the browser hides the reply. A page cannot lift that rule, so there is an optional launcher:

```sh
offline/launch-browser.sh        # honours BROWSER=chromium; also finds google-chrome, brave, edge
# by hand:
chromium --user-data-dir=/tmp/printer-postman-profile --disable-web-security --disable-site-isolation-trials "file://$PWD/index.html"   # no session window on file:// pages
```

> **Warning.** The launcher starts the browser with web security **off**, in a throwaway profile (`/tmp/printer-postman-profile`), and opens only the local Printer Postman page. In that window any page can read other sites' data. Use it **only for this tool**: no other websites, no sign-ins, no extensions. Close it when done. Chrome needs the separate `--user-data-dir` for the flag to take effect. Firefox and Safari have no equivalent. You do not need it for model and device type (this printer already sends `Access-Control-Allow-Origin: *`); you need it only for the session window.

**Still impossible in any browser, offline or not:** raw TCP on port 9100, setting the `Cookie` request header from a page (the session window works around it by living at the printer's address), and PDF files saved to disk (use Print, Save as PDF). Those need `printer_postman.py` (bridge mode).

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

- Command 2 shows `Access-Control-Allow-Origin: *` (or `null`): a page can read plain replies. No `Access-Control-` line: the page can send but not read; use the launcher.
- Command 1 answering `501 Not Implemented` (or `404`/`405`) without `Access-Control-Allow-*` lines: the browser blocks JSON and custom-header requests. Direct mode works anyway because it sends `Content-Type: text/plain`. If it answers `200`/`204` with `Allow-Headers` listing `content-type` and `xsrf-token`, even those would pass.

## Two ways to run it

| Mode | What talks to the printer | Needs Python? | Best for |
| --- | --- | --- | --- |
| **Direct** (default) | Your browser, with `fetch()`, from the root `index.html` (source in `docs/`) | No | Reading the printer's web API, if the printer allows it |
| **Bridge** (optional) | `printer_postman.py` on your computer; the page only talks to it | Yes (Python 3, standard library only) | Everything, including raw port 9100 and cookie login |

Switch on the **Connection** page (sidebar). The choice is remembered in your browser. A fresh install starts in Direct mode and never contacts the bridge address in that mode.

## Direct mode: what to expect

Direct mode is best effort. A web page has hard limits, and whether your printer works depends on the printer itself. The **Test printer** panel (Connection page) checks your printer step by step and tells you in plain language what will and will not work.

| Feature | Direct mode | Why |
| --- | --- | --- |
| Model, paper width (no login) | Works if the printer sends `Access-Control-Allow-Origin` on GET and POST replies | Sent as a simple request (text/plain, no custom header), so no preflight is needed |
| Versions, network, print settings, cutter, print log (need login) | Only if the printer accepts the token in a way a page can send it (URL or body; unverified guesses the app tries and reports) | A browser cannot set `Cookie`; the bridge sends `Cookie: TOKEN=...` and `XSRF-TOKEN` |
| Custom request, with confirm before writes | Works under the same conditions; the same read-only opcode list as the Python app decides what needs confirmation | |
| Overview and report | Reads only; opens as a printable page (Print, Save as PDF) | No PDF file can be written by a page |
| Live status, custom ESC/POS bytes, dummy ticket printing, port check | **Not possible** (shown as disabled, with the reason and a "Use bridge mode" button) | Needs raw TCP on port 9100; a page cannot open sockets |
| PDF saved on disk, reports/tickets stored by the bridge | **Not possible** | Needs the bridge |
| Ticket preview, download `.bin`, copy hex | Works | Done in the browser. Print the file with e.g. `nc PRINTER_IP 9100 < dummy_ticket.bin` |

Three things decide whether Direct mode works with your printer, and none of them can be fixed from the page:

1. **CORS.** The printer must answer with `Access-Control-Allow-Origin`. Direct mode sends only simple requests (GET/POST, `Content-Type: text/plain`, no custom headers), so no preflight is needed; this matters because this printer answers `OPTIONS` with `501`. If the header is missing, the printer answers but the browser refuses to show the reply to the page ("answered but unreadable").
2. **Mixed content.** A page on `https` (GitHub Pages) calling a plain `http` printer is blocked by default. Fixes: in Chrome or Edge click the padlock or tune icon beside the address, Site settings, set **Insecure content** to **Allow**, reload; or open the page from `http://localhost` (see below). Firefox and Safari offer no equivalent per-site switch.
3. **Cookie login.** If the printer insists on `Cookie: TOKEN=...` (it does, as far as known), calls that need login fail with "not authenticated" (`-1003`) even after a successful login. The app then says so plainly. Use bridge mode for those.

Chrome and Edge may also ask whether the site may look for and connect to devices on your local network. Choose Allow. If you chose Block earlier: padlock or tune icon, Site settings, **Local network access**, Allow.

### Test printer: the steps

1. **Page origin and protocol:** https or http, and whether mixed content is likely.
2. **Reachability:** a `no-cors` request tells whether anything answers; it separates "no answer in 5 s" from "failed at once" (refused, or blocked by the browser; the browser does not say which).
3. **Readable reply:** a normal GET of opcode `0x100b`; if step 2 answered but this fails, the printer sends no usable CORS headers.
4. **Works right now:** a `POST` with `Content-Type: text/plain` of opcode `0x100b`, the request style direct mode uses.
5. **Preflight (informational):** a JSON POST, then one with the `XSRF-TOKEN` header. Refused (a printer answering `OPTIONS` with 501 does this): JSON and custom headers are blocked, text/plain works.
6. **Optional login test:** with your user and password (used once, never stored): login as text/plain, then a read-only `0x1006` with the token in the URL, in the JSON body and as the `XSRF-TOKEN` header. It reports which one the printer answered without `-1003`, labelled as an unverified guess.
7. **Verdict:** a feature table (works, partly, not known, not possible) and the exact remedies for what failed.

The test only sends read-only requests: model name (`0x100b`) and, with a login test, login (`0x2000`) and versions (`0x1006`).

### Run it from http://localhost instead of https

Any static file server works, for example (run from the project folder):

```
python3 -m http.server 8000
```

or `npx serve`, or an editor's "live server". Then open `http://localhost:8000`. An `http` page can call an `http` printer without the mixed-content block. (The root `index.html` also opens straight from disk; only `docs/index.html`, which uses ES modules, cannot.)

## GitHub Pages

See "Publish on GitHub Pages" above: branch `master.js`, folder `/ (root)`. The site is static: no build step on GitHub, no external resources. Pages is `https` and the printer is plain `http`, so read the mixed-content note above before blaming the app.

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

**Single-file build (root `index.html`), measured with headless Chromium 153 on Linux against local mock servers on 127.0.0.1 only (a mock that copies the real printer's measured behaviour: `OPTIONS` 501, `ACAO: *` on GET/POST, `Set-Cookie` on POST replies, `-1003` without Cookie plus XSRF-TOKEN, open 0x100b/0x100c):**

| Case (page opened as `file://`, origin `null`, and again over http) | Result |
| --- | --- |
| `docs/index.html` opened from disk | Fails: `Access to script at 'file:///.../js/app.js' from origin 'null' has been blocked by CORS policy` (ES modules do not load from `file://`). This is why the single-file build exists. |
| Real-printer-like mock, normal browser | `GET`/`POST text/plain` readable; JSON and `XSRF-TOKEN` requests die at the refused preflight (the POST never arrives); login works; every token guess is refused, so the verdict is "works without login; reads that need login are refused" and the Overview shows model and device type plus a "Needs login" card. No request that is not a simple request is ever sent. |
| Mock that accepts the token in the URL, or in the JSON body | The probe finds it, labels it an unverified guess, and the login-needed pages then read fully. |
| Same real-like mock, browser from `launch-browser.sh` | No preflight is sent, so the `XSRF-TOKEN` header reaches the mock, but no `Cookie` ever does: still refused. A mock that accepts only the header is read fully there. |
| Session window (launcher, blob: page, real mouse click on the bar) | Cookie plus `XSRF-TOKEN` reach the mock, authenticated reads return data, Overview shows everything, probe verdict ok, write confirm works. Same on Brave 154. On a `file://` page the window is denied ("Blocked by the browser"). |
| Cookie set by a cross-origin reply, `credentials: include` | Normal browser: the fetch is refused (wildcard `ACAO` with credentials). Web security off: allowed, but the cookie is never stored (cross-site `Set-Cookie` without `SameSite`), whatever the cookie-related flags. |
| ACAO `*` / `null` / none, text/plain POST, no preflight | Readable with `*` and `null`; with none, unreadable in a normal browser and readable under the launcher flags. |
| Write opcode, confirm dialog | Cancel sends nothing; OK sends exactly once, as text/plain with no custom header. |
| Root `index.html` and `docs/index.html` over http, bridge mode | Same suite passes; the bridge smoke test passes against both. |

**Not tested:** the launcher with a visible (non-headless) window, a real printer (whether it sends CORS headers, accepts the token without the Cookie, or answers `OPTIONS` is unknown), a real GitHub Pages deployment, Chrome's local network permission prompt and the "Insecure content" setting itself (the flag-based equivalent was used), Firefox and Safari, and Windows or macOS. The mock replies come from this project's own notes on the printer's API, so a real device may differ.
