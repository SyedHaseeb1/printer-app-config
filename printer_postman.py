#!/usr/bin/env python3
"""
Printer Postman - a small local API tester for Sunmi network printers.

Run:   python3 printer_postman.py [port]        (default 8765)
Open:  http://127.0.0.1:8765

Optional: let a hosted copy of the UI (docs/, e.g. on GitHub Pages) use this
program as its bridge.  By default no other website may talk to it.  To allow one:

    python3 printer_postman.py --allow-origin https://syedhaseeb1.github.io

(repeatable, or set PRINTER_POSTMAN_ALLOW_ORIGINS=origin1,origin2).  Only an exact
scheme://host[:port] match is accepted, never "*".  While the bridge runs, any page
on a listed origin can send requests to printers on your LAN through it, so list
only sites you trust.  See README.md.

Why a local server and not just a web page?  Browsers refuse to set the Cookie
header and cannot open raw TCP sockets, and this printer needs both (login
cookie for its HTTP API, port 9100 for ESC/POS).  This script is the bridge.

Safety:
  * listens on 127.0.0.1 only, checks Host/Origin headers
  * only talks to private/LAN IP addresses (not loopback or link-local ones, unless
    PRINTER_POSTMAN_ALLOW_LOOPBACK=1 is set, which exists for testing with local mocks)
  * read-only requests run directly; anything else (write opcodes, unknown
    ESC/POS bytes that could print, cut or open a drawer) is refused until the
    UI has asked you to confirm.
Standard library only.
"""
import argparse
import base64
import datetime
import http.client
import http.server
import ipaddress
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import urlparse, parse_qs

DEFAULT_PORT = 8765
PORT = DEFAULT_PORT
ALLOWED_ORIGINS = set()  # exact browser origins allowed to call the API (empty = same-origin only)
ALLOW_LOOPBACK = os.environ.get("PRINTER_POSTMAN_ALLOW_LOOPBACK") == "1"  # test-only, off by default
SESSIONS = {}  # host -> login token (memory only)
LOCK = threading.Lock()

# Opcodes known to be read-only getters (plus login). Everything else needs confirm.
READ_OPCODES = {"0x1002", "0x1004", "0x1006", "0x1008", "0x100b", "0x100c",
                "0x100d", "0x1016", "0x101c", "0x101e", "0x1023", "0x1027", "0x2000"}
# ESC/POS queries that only ask for status/ID and never print or move anything.
READ_TCP = {"100401", "100402", "100403", "100404", "1d7201", "1d7202",
            "1d4941", "1d4942", "1d4943", "1d4944", "1d4945"}


def norm_hex(s):
    s = (s or "").lower().replace("0x", "").replace(",", " ")
    return "".join(s.split())


def check_target(host):
    try:
        ip = ipaddress.ip_address(socket.gethostbyname(host))
    except Exception:
        raise ValueError("cannot resolve host: %r" % host)
    if not ip.is_private:
        raise ValueError("only private/LAN addresses are allowed (got %s)" % ip)
    if (ip.is_loopback or ip.is_link_local or ip.is_unspecified or ip.is_multicast
            or ip.is_reserved) and not ALLOW_LOOPBACK:
        raise ValueError("loopback, link-local and other special addresses are not allowed (got %s)" % ip)
    return str(ip)  # callers connect to this exact address, so a second DNS lookup cannot swap it


def http_call(host, port, method, path, headers, body, timeout):
    ip = check_target(host)
    headers = dict(headers or {})
    if not any(k.lower() == "host" for k in headers):
        headers["Host"] = host if int(port) == 80 else "%s:%d" % (host, int(port))
    conn = http.client.HTTPConnection(ip, int(port), timeout=timeout)
    t0 = time.time()
    try:
        conn.request(method, path, body=body.encode() if body else None,
                     headers=headers)
        r = conn.getresponse()
        raw = r.read(2_000_000)
        return {
            "status": r.status, "reason": r.reason,
            "headers": r.getheaders(),
            "body": raw.decode("utf-8", "replace"),
            "size": len(raw), "ms": round((time.time() - t0) * 1000),
        }
    finally:
        conn.close()


def needs_confirm_http(method, path):
    u = urlparse(path)
    if u.path == "/cgi-bin/api.cgi":
        op = parse_qs(u.query).get("opcode", [""])[0]
        if op not in READ_OPCODES:
            return ("Opcode %s is not on the read-only list. It may CHANGE printer "
                    "settings (network, password, print config). Send anyway?" % (op or "(none)"))
        return None
    if method.upper() not in ("GET", "HEAD"):
        return "%s %s is not a plain read. Send anyway?" % (method, u.path)
    return None


def do_http(d):
    method = d.get("method", "GET").upper()
    path = d.get("path", "/")
    if not path.startswith("/"):
        path = "/" + path
    msg = needs_confirm_http(method, path)
    if msg and not d.get("confirmed"):
        return {"needs_confirm": msg}
    headers = dict(d.get("headers") or {})
    host = d["host"]
    if d.get("use_session"):
        tok = SESSIONS.get(host)
        if tok:
            headers["XSRF-TOKEN"] = tok
            headers["Cookie"] = "TOKEN=" + tok
    return http_call(host, d.get("port", 80), method, path, headers,
                     d.get("body"), float(d.get("timeout", 15)))


def do_login(d):
    host = d["host"]
    pw = d.get("password", "")
    # The printer's web UI sends Base64(UTF-8(password)); empty stays empty.
    enc = base64.b64encode(pw.encode()).decode()
    body = json.dumps({"params": [{"opcode": "0x2000", "param": {
        "account": {"user": d.get("user", "admin"), "password": enc}}}],
        "timestamp": int(time.time() * 1000)})
    r = http_call(host, d.get("port", 80), "POST", "/cgi-bin/api.cgi?opcode=0x2000",
                  {"Content-Type": "application/json"}, body, 15)
    token = ""
    errcode = None
    try:
        j = json.loads(r["body"])
        errcode = j.get("errcode")
        token = j["data"][0]["result"]["account"]["token"]
    except Exception:
        pass
    with LOCK:
        if token:
            SESSIONS[host] = token
        else:
            SESSIONS.pop(host, None)
    return {"ok": bool(token), "errcode": errcode, "ms": r["ms"],
            "token_preview": (token[:4] + "...") if token else ""}


def do_logout(d):
    with LOCK:
        SESSIONS.pop(d["host"], None)
    return {"ok": True}


def do_tcp(d):
    host = check_target(d["host"])
    h = norm_hex(d.get("hex"))
    if not h or len(h) % 2 or any(c not in "0123456789abcdef" for c in h):
        raise ValueError("hex must be an even number of hex digits")
    if h not in READ_TCP and not d.get("confirmed"):
        return {"needs_confirm": "These bytes are not on the read-only status list. "
                "Depending on the command they could PRINT, CUT paper, FEED or open the "
                "cash DRAWER. Send anyway?"}
    wait = max(0.1, min(float(d.get("wait_ms", 900)) / 1000, 10))
    t0 = time.time()
    s = socket.create_connection((host, int(d.get("port", 9100))), timeout=5)
    s.settimeout(wait)
    buf = b""
    try:
        s.sendall(bytes.fromhex(h))
        end = time.time() + wait
        while time.time() < end:
            try:
                c = s.recv(4096)
                if not c:
                    break
                buf += c
                s.settimeout(0.25)  # after the first bytes, only wait briefly for more
                end = time.time() + 0.25
            except socket.timeout:
                break
    finally:
        s.close()
    return {"sent": h, "hex": buf.hex(" "), "bytes": list(buf),
            "ascii": "".join(chr(b) if 32 <= b < 127 else "." for b in buf),
            "ms": round((time.time() - t0) * 1000)}



REPORT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "reports")
PORT_LIST = [(21, "FTP"), (22, "SSH"), (23, "Telnet"), (80, "Web (HTTP)"), (443, "Web (HTTPS)"),
             (515, "LPD printing"), (631, "IPP printing"), (9100, "Raw printing (ESC/POS)")]


def telnet_probe(host):
    """Connect, politely refuse every telnet option, and read what the printer shows.
    Sends no username or password."""
    s = socket.create_connection((host, 23), timeout=3)
    s.settimeout(1.5)
    try:
        first = s.recv(512)
    except socket.timeout:
        first = b""
    reply, i = b"", 0
    while i < len(first) - 2:
        if first[i] == 255 and first[i + 1] in (251, 253):
            reply += bytes([255, 254 if first[i + 1] == 251 else 252, first[i + 2]])
            i += 3
        else:
            i += 1
    if reply:
        s.sendall(reply)
    time.sleep(0.8)
    try:
        more = s.recv(512)
    except socket.timeout:
        more = b""
    s.close()
    data = re.sub(rb"\xff[\xfb-\xfe].", b"", first + more)
    return data.decode("latin-1", "replace").strip()


def do_ports(d):
    host = check_target(d["host"])
    out = []
    for port, name in PORT_LIST:
        row = {"port": port, "name": name, "open": False, "note": ""}
        try:
            socket.create_connection((host, port), timeout=1.0).close()
            row["open"] = True
        except OSError:
            pass
        if row["open"] and port == 23:
            try:
                text = telnet_probe(host)
                low = text.lower()
                if "login" in low or "password" in low:
                    row["note"] = "Asks for a login."
                elif text.endswith(("#", "$", ">")):
                    row["shell"] = True
                    row["note"] = "Shows a command prompt (%s) with no login. Anyone on the network gets a shell." % text.splitlines()[-1].strip()
                else:
                    row["note"] = "Open, but its greeting was not recognised."
            except Exception as e:
                row["note"] = "Open, but could not read its greeting (%s)." % e
        elif row["open"] and port == 9100:
            row["note"] = "Accepts print jobs from any computer on the network."
        elif row["open"] and port == 80:
            row["note"] = "Printer web interface."
        out.append(row)
    return {"ports": out}


def find_browser():
    for n in ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "chrome"):
        p = shutil.which(n)
        if p:
            return p
    return None


# Every report the UI builds starts with this (a CSP meta tag that blocks scripts and
# network access). Refusing anything else keeps /api/pdf from being used to run
# arbitrary HTML in the local browser.
REPORT_PREFIX = ('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
                 '<meta http-equiv="Content-Security-Policy" '
                 'content="default-src \'none\'; style-src \'unsafe-inline\'">')


def do_pdf(d):
    html = d.get("html", "")
    if not html or len(html) > 6_000_000:
        raise ValueError("report is empty or too large")
    if not html.startswith(REPORT_PREFIX):
        raise ValueError("not a Printer Postman report")
    browser = find_browser()
    if not browser:
        return {"error": "no_browser", "message": "No Chromium or Chrome was found on this computer to build the PDF."}
    os.makedirs(REPORT_DIR, exist_ok=True)
    host = re.sub(r"[^0-9A-Za-z._-]", "_", str(d.get("host", "printer")))
    name = "printer-report-%s-%s.pdf" % (host, datetime.datetime.now().strftime("%Y%m%d-%H%M%S"))
    out = os.path.join(REPORT_DIR, name)
    with tempfile.TemporaryDirectory() as td:
        hp = os.path.join(td, "report.html")
        with open(hp, "w", encoding="utf-8") as f:
            f.write(html)
        common = ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--print-to-pdf-no-header",
                  "--user-data-dir=" + os.path.join(td, "profile"), "--print-to-pdf=" + out, "file://" + hp]
        for extra in ([], ["--no-sandbox"]):
            try:
                subprocess.run([browser] + extra + common, stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL, timeout=90)
            except subprocess.TimeoutExpired:
                pass
            if os.path.exists(out) and os.path.getsize(out) > 1000:
                break
    if not (os.path.exists(out) and os.path.getsize(out) > 1000):
        return {"error": "pdf_failed", "message": "The browser ran but did not produce a PDF."}
    return {"path": out, "name": name, "url": "/reports/" + name, "size": os.path.getsize(out)}


ROUTES = {"/api/http": do_http, "/api/login": do_login, "/api/logout": do_logout,
          "/api/tcp": do_tcp, "/api/ports": do_ports, "/api/pdf": do_pdf}


def normalize_origin(o):
    """'https://Example.com/' -> 'https://example.com'. Rejects '*', 'null', paths, etc."""
    raw = (o or "").strip()
    if raw.endswith("/"):
        raw = raw[:-1]
    u = urlparse(raw)
    m = re.match(r"^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::(\d{1,5}))?$", u.netloc, re.I)
    port = int(m.group(2)) if m and m.group(2) else None
    if not m or (port is not None and not 0 < port < 65536):
        raise ValueError("not a plain origin like https://user.github.io (got %r)" % o)
    if (u.scheme.lower() not in ("http", "https") or not u.hostname or u.path or u.params
            or u.query or u.fragment or u.username is not None or u.password is not None
            or ("%s://%s" % (u.scheme, u.netloc)).lower() != raw.lower()):
        raise ValueError("not a plain origin like https://user.github.io (got %r)" % o)
    scheme, host = u.scheme.lower(), u.hostname.lower()
    if ":" in host:
        host = "[%s]" % host
    if port and not (port == (443 if scheme == "https" else 80)):
        host += ":%d" % port
    return "%s://%s" % (scheme, host)


class Handler(http.server.BaseHTTPRequestHandler):
    server_version = "PrinterPostman"

    def log_message(self, *a):
        pass

    def _host_ok(self):
        # Blocks DNS-rebinding: only the loopback names on our own port are accepted.
        return self.headers.get("Host", "") in ("127.0.0.1:%d" % PORT, "localhost:%d" % PORT)

    def _cors_origin(self):
        """The request's Origin if (and only if) it is on the allowlist, else None."""
        o = self.headers.get("Origin")
        return o if o and o in ALLOWED_ORIGINS and self._host_ok() else None

    def _origin_ok(self):
        if not self._host_ok():
            return False
        o = self.headers.get("Origin")
        return (not o or o in ("http://127.0.0.1:%d" % PORT, "http://localhost:%d" % PORT)
                or o in ALLOWED_ORIGINS)

    def _cors_headers(self):
        o = self._cors_origin()
        if o:
            self.send_header("Access-Control-Allow-Origin", o)  # the exact origin, never "*"
        if ALLOWED_ORIGINS:
            self.send_header("Vary", "Origin")

    def _send(self, code, ctype, data):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self._cors_headers()
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        # CORS preflight. Answered only for allowlisted origins; everyone else gets a
        # plain 403 with no CORS headers, so the browser refuses the real request.
        o = self._cors_origin()
        method = self.headers.get("Access-Control-Request-Method", "")
        wanted = [h.strip().lower() for h in
                  self.headers.get("Access-Control-Request-Headers", "").split(",") if h.strip()]
        if not o or method not in ("GET", "POST") or any(h != "content-type" for h in wanted):
            return self._send(403, "text/plain", b"forbidden")
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", o)
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "600")
        if self.headers.get("Access-Control-Request-Private-Network", "").lower() == "true":
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Content-Length", "0")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def do_GET(self):
        if not self._origin_ok():
            return self._send(403, "text/plain", b"forbidden")
        if self.path == "/api/ping":  # lets a hosted UI check that the bridge is running
            return self._send(200, "application/json", b'{"app": "printer-postman", "bridge": 1}')
        if self.path in ("/", "/index.html"):
            return self._send(200, "text/html; charset=utf-8", PAGE.encode())
        m = re.match(r"^/reports/([A-Za-z0-9._-]+\.pdf)$", self.path)
        if m:
            fp = os.path.join(REPORT_DIR, m.group(1))
            if os.path.isfile(fp):
                with open(fp, "rb") as f:
                    return self._send(200, "application/pdf", f.read())
        self._send(404, "text/plain", b"not found")

    def do_POST(self):
        if not self._origin_ok():
            return self._send(403, "text/plain", b"forbidden")
        if "application/json" not in self.headers.get("Content-Type", ""):
            return self._send(415, "text/plain", b"json only")
        fn = ROUTES.get(self.path)
        if not fn:
            return self._send(404, "text/plain", b"not found")
        try:
            n = int(self.headers.get("Content-Length", 0))
            out = fn(json.loads(self.rfile.read(n) or b"{}"))
        except Exception as e:  # report every failure to the UI
            out = {"error": "%s: %s" % (type(e).__name__, e)}
        self._send(200, "application/json", json.dumps(out).encode())


# The page below is served as-is. Plain-English explanations (EXPLAIN block) and the
# "what can be changed" guide (CFG) were derived from the printer's own web UI code;
# anything tagged "guess" is an educated inference, not confirmed.
PAGE = r"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Printer Postman</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:light dark;--bg:#f5f6f8;--card:#fff;--tx:#1b1f24;--mut:#667085;--line:#e4e7ec;--acc:#2563eb;--acct:#fff;--ok:#15803d;--okbg:#e8f6ec;--bad:#c62828;--badbg:#fdecec;--warn:#b45309;--warnbg:#fdf3e1;--chip:#eef1f5;--code:#f1f3f6}
@media(prefers-color-scheme:dark){:root{--bg:#0f1115;--card:#171a20;--tx:#e8eaed;--mut:#98a2b3;--line:#262b33;--acc:#5b9cff;--acct:#06142b;--ok:#4ade80;--okbg:#12281a;--bad:#ff7b72;--badbg:#321517;--warn:#f5b04a;--warnbg:#33260e;--chip:#20252d;--code:#11141a}}
*{box-sizing:border-box}html,body{height:100%}
body{margin:0;background:var(--bg);color:var(--tx);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;display:flex;flex-direction:column}
a{color:inherit;text-decoration:none}
button,input,select,textarea{font:inherit;color:inherit}
input,select,textarea{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:7px 10px}
input:focus,select:focus,textarea:focus,button:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
textarea{width:100%;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;resize:vertical}
.btn{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:7px 14px;cursor:pointer}.btn:hover{border-color:var(--acc)}
.btn.primary{background:var(--acc);color:var(--acct);border-color:var(--acc);font-weight:600}
header{display:flex;align-items:center;gap:14px;padding:0 18px;height:56px;background:var(--card);border-bottom:1px solid var(--line);flex:none}
.brand{font-weight:700;letter-spacing:-.01em}
header .ip{display:flex;align-items:center;gap:8px;color:var(--mut);font-size:13px}header .ip input{width:140px}
.pill{font-size:12.5px;padding:3px 11px;border-radius:99px;background:var(--chip);color:var(--mut)}
.pill.ok{background:var(--okbg);color:var(--ok)}.pill.bad{background:var(--badbg);color:var(--bad)}.pill.wait{background:var(--warnbg);color:var(--warn)}
.sp{flex:1}
details.conn{position:relative}details.conn>summary{list-style:none;cursor:pointer;padding:6px 12px;border:1px solid var(--line);border-radius:8px;font-size:13px}
details.conn>summary::-webkit-details-marker{display:none}
.connbox{position:absolute;right:0;top:40px;z-index:5;width:300px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;box-shadow:0 10px 30px rgba(0,0,0,.18);display:grid;gap:10px}
.connbox label{display:grid;gap:3px;font-size:12px;color:var(--mut)}.connbox .two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.connbox .acts{display:flex;gap:8px}
.app{flex:1;min-height:0;display:flex}
nav{width:236px;flex:none;overflow:auto;padding:14px 10px;border-right:1px solid var(--line);background:var(--card)}
nav h6{margin:16px 10px 5px;font-size:11px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:var(--mut)}nav h6:first-child{margin-top:2px}
nav a{display:block;padding:7px 10px;border-radius:8px;color:var(--tx);font-size:14px}nav a:hover{background:var(--chip)}nav a.on{background:var(--acc);color:var(--acct);font-weight:600}
nav a.rec{font-size:12.5px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#view{flex:1;min-width:0;overflow:auto;padding:26px 32px 60px}
.wrap{max-width:1000px;margin:0 auto}
.head{display:flex;align-items:flex-start;justify-content:space-between;gap:20px;margin-bottom:20px}
h1{margin:0;font-size:24px;letter-spacing:-.02em;line-height:1.2}.sub{margin:5px 0 0;color:var(--mut);max-width:62ch}
h2{margin:26px 0 10px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--mut);font-weight:600}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px 20px;margin-bottom:16px}
.card.muted,.card.empty{color:var(--mut)}.card.empty{text-align:center;padding:44px 20px}
.statusline{display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:10px;margin-bottom:14px;font-weight:600}
.statusline small{font-weight:400;opacity:.8}.statusline.ok{background:var(--okbg);color:var(--ok)}.statusline.bad{background:var(--badbg);color:var(--bad)}
.callout{border-radius:10px;padding:12px 14px;margin-bottom:14px}.callout.bad{background:var(--badbg);color:var(--bad)}.callout.warn{background:var(--warnbg);color:var(--warn)}.callout.ok{background:var(--okbg);color:var(--ok)}.callout.info{background:var(--chip);color:var(--tx)}
.callout ul{margin:6px 0 0;padding-left:20px}
.kvs{display:grid;grid-template-columns:minmax(150px,230px) minmax(90px,1.1fr) 2fr;column-gap:18px}
.kvs>div{padding:10px 0;border-bottom:1px solid var(--line)}.kvs>div:nth-last-child(-n+3){border-bottom:0}
.kvs .k{font-weight:600}.kvs .k small{display:block;font:400 11.5px ui-monospace,Menlo,monospace;color:var(--mut)}
.kvs .v{font-weight:600;word-break:break-word}.kvs .m{color:var(--mut)}
@media(max-width:900px){.kvs{grid-template-columns:1fr}.kvs>div{border:0;padding:2px 0}.kvs .k{padding-top:12px}}
.guess{font-size:10.5px;padding:1px 6px;border-radius:99px;background:var(--warnbg);color:var(--warn);margin-left:4px;cursor:help;white-space:nowrap}
details.more{border:1px solid var(--line);border-radius:10px;margin-top:10px;background:var(--card)}
details.more>summary{cursor:pointer;padding:10px 14px;font-weight:600;font-size:14px;color:var(--mut)}details.more[open]>summary{border-bottom:1px solid var(--line);color:var(--tx)}
details.more .in{padding:12px 14px}
pre{margin:0;background:var(--code);padding:12px;border-radius:8px;overflow:auto;white-space:pre-wrap;word-break:break-word;font:12.5px/1.55 ui-monospace,Menlo,Consolas,monospace}
table.t{width:100%;border-collapse:collapse;font-size:13.5px}table.t td,table.t th{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top}table.t th{color:var(--mut);font-weight:500;font-size:12px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:16px}.cards .card{margin:0}
.card h3{margin:0 0 10px;font-size:14px}
.li{display:flex;justify-content:space-between;gap:14px;padding:7px 0;border-bottom:1px solid var(--line)}.li:last-child{border:0}.li span{color:var(--mut)}.li b{text-align:right;word-break:break-word}
.li small{display:block;color:var(--mut);font-weight:400}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
.tile{display:flex;gap:12px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 16px}
.tile small{display:block;color:var(--mut)}.tile b{font-size:15px}
.dot{width:12px;height:12px;border-radius:50%;flex:none;background:var(--mut)}.dot.ok{background:#22c55e}.dot.bad{background:#ef4444}.dot.warn{background:#f59e0b}
.row{display:flex;gap:10px;margin-bottom:12px;align-items:center}.grow{flex:1;min-width:0}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}.chip{border:1px solid var(--line);background:var(--card);border-radius:99px;padding:5px 13px;cursor:pointer;font-size:13.5px}.chip.on{background:var(--acc);border-color:var(--acc);color:var(--acct);font-weight:600}
label.f{display:grid;gap:4px;font-size:12.5px;color:var(--mut);margin-bottom:12px}
.cfg{display:grid;grid-template-columns:1fr auto;gap:4px 14px;padding:14px 0;border-bottom:1px solid var(--line)}.cfg:last-child{border:0}
.cfg .n{font-weight:600}.cfg .now{color:var(--mut);font-size:13.5px}.cfg .eff{grid-column:1/3}.cfg .eff b{font-weight:600}
.cfg .how{grid-column:1/3;font-size:12.5px;color:var(--mut)}.cfg .how code{background:var(--code);padding:1px 5px;border-radius:5px}
.badges{display:flex;gap:6px;align-items:flex-start;flex-wrap:wrap;justify-content:flex-end}
.bdg{font-size:12px;padding:2px 10px;border-radius:99px;font-weight:600;white-space:nowrap}
.bdg.yes{background:var(--okbg);color:var(--ok)}.bdg.no{background:var(--chip);color:var(--mut)}.bdg.nf{background:var(--chip);color:var(--mut)}
.bdg.low{background:var(--okbg);color:var(--ok)}.bdg.med{background:var(--warnbg);color:var(--warn)}.bdg.high{background:var(--badbg);color:var(--bad)}
.big{font-size:18px;font-weight:600;margin:0 0 6px}
.kvs .ed{margin-top:7px;font-size:12.5px;color:var(--mut)}.kvs .ed .bdg{margin-right:4px}.bdg.unk{background:var(--warnbg);color:var(--warn)}
.tk{display:grid;grid-template-columns:minmax(280px,360px) 1fr;gap:20px;align-items:start}@media(max-width:900px){.tk{grid-template-columns:1fr}}
.paperbox{background:var(--chip);border-radius:14px;padding:24px;display:flex;justify-content:center;overflow:auto}
.paper{background:#fff;color:#111;font:14px/1.35 ui-monospace,Menlo,Consolas,monospace;padding:18px 14px 26px;white-space:pre;box-shadow:0 2px 10px rgba(0,0,0,.25)}
</style></head><body>
<header>
 <span class="brand">Printer Postman</span>
 <label class="ip">Printer <input id="host" value="10.32.0.204" spellcheck="false" aria-label="Printer IP address"></label>
 <span id="pill" class="pill">Not connected</span>
 <span class="sp"></span>
 <details class="conn"><summary>Connection settings</summary>
  <div class="connbox">
   <div class="two"><label>Web port<input id="hport" value="80"></label><label>Raw print port<input id="tport" value="9100"></label></div>
   <div class="two"><label>Web user<input id="user" value="admin"></label><label>Web password<input id="pass" type="password" placeholder="(empty)"></label></div>
   <div class="acts"><button class="btn primary" id="login">Test login</button><button class="btn" id="logout">Forget session</button></div>
   <small style="color:var(--mut)">You do not need to log in by hand: the app logs in when a page needs it.</small>
  </div></details>
</header>
<div class="app">
 <nav id="nav"></nav>
 <div id="view"></div>
</div>
<script>
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const post=(u,o)=>fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(o)}).then(r=>r.json());
/*EXPLAIN-START*/
const ERR={'1':'OK','-1':'HTTP error','-1001':'invalid parameters','-1002':'login expired','-1003':'not logged in'};
const DPI_H={0:203,1:180},DPI_V={0:203,1:180,2:360,3:406};
const LBL={model:'Model',sn:'Serial number',hw_ver:'Hardware revision',boot_ver:'Bootloader',fw_ver:'Firmware',app0_ver:'Application firmware',app1_ver:'Second app',miniapp_ver:'Mini-app',font_ver:'Font pack',tts_ver:'Voice engine',voice_pack_version:'Voice pack',print_mode:'Print mode',scan_library_version:'Scanner library',bt_mac:'Bluetooth address',bt_name:'Bluetooth name',mac:'MAC address',ssid:'Wi-Fi network','dhcp.ipaddr':'IP address (from router)','dhcp.netmask':'Subnet mask','static.*':'Fixed IP settings',density:'Print density',quality:'Print quality',fine_print:'Fine print',paper_adaptive:'Paper width mode',PaperNotTakenActions:'Beep if receipt not taken',print_horizontal_accuracy:'Horizontal resolution',print_vertical_accuracy:'Vertical resolution (feeds)',default_charset:'Text encoding','audio.local_*':'Local beep','audio.cloud_*':'Cloud-order beep',audio_list:'Stored sounds',cover_cutting:'Cut when cover closes',electrify_cutting:'Cut at power-on',save_paper_pattern:'Paper-saving mode',cutting_auto_logo:'Auto logo on cut',top_logo:'Top logo',bottom_logo:'Bottom logo',type:'Paper width',support:'Extra width options','account.token':'Session token',result:'Result','bt.name':'Bluetooth name (binding page)','bt.bind':'Bluetooth binding','bt.mode':'Binding mode','bt.counts':'Bluetooth devices','bt.records':'Pairing records','scan.kb':'Scanner keyboard output','scan.beep':'Beep on good scan','scan.warn':'Warning sound','scan.led':'Scanner LED','scan.all':'All scanner values','log.entries':'Print log entries'};
const cidr=m=>{const p=String(m).split('.');return p.length===4?p.reduce((a,x)=>a+(+x).toString(2).replace(/0/g,'').length,0):null};
const onoff=v=>v?'On':'Off';
const LOGOT={0:'none',1:'NV bitmap',2:'gray-scale'},ALIGN={0:'left',1:'center',2:'right'};
const FACT={e:'no',h:'Set at the factory. It cannot be changed.'},FW={e:'no',h:'The web UI has no firmware update function. Updates come from the vendor.'},ROUTER={e:'no',h:'Given by the router, so it cannot be typed in. To control it, set a fixed address (opcode 0x1003 wired, 0x1005 Wi-Fi) or reserve the address in the router.'};
const P9='Web UI "Print Settings", or opcode 0x1009, field ',C17='Web UI "Cutter Settings", or opcode 0x1017, field ',BT='Web UI "Bluetooth", or opcode 0x101d (automatic binding, manual binding, delete a record). Manual binding also needs the pairing button on the back of the printer.',SC='Web UI "Scanner Settings", or opcode 0x1024. The "Restore default values" button resets them.';
const EDIT={model:FACT,sn:FACT,hw_ver:{e:'no',h:'Hardware revision. It cannot be changed.'},boot_ver:FW,fw_ver:FW,app0_ver:FW,app1_ver:FW,miniapp_ver:FW,
 font_ver:{e:'no',h:'Built in. The web UI has no font picker and no font upload.'},tts_ver:{e:'no',h:'Built in.'},voice_pack_version:{e:'no',h:'Built in.'},
 print_mode:{e:'nf',h:'The printer reports it, but no setting for it was found in the web UI.'},scan_library_version:{e:'no',h:'Built in.'},
 bt_mac:{e:'no',h:'Fixed hardware address.'},bt_name:{e:'unk',h:'The Bluetooth page has a "Device Name" field, but whether it can be edited was not confirmed.'},
 mac:{e:'no',h:'Fixed hardware address. The web UI cannot change it.'},type:{e:'no',h:'Hardware. To print on narrower paper use "Paper width mode" (opcode 0x1009, printer.paper_adaptive).'},support:{e:'no',h:'Reported by the printer. It cannot be changed.'},
 ssid:{e:'yes',h:'Web UI "Wi-Fi" page ("Configure Wi-Fi"), or opcode 0x1029 (network name). Opcode 0x102a scans for networks.'},
 'dhcp.ipaddr':ROUTER,'dhcp.netmask':ROUTER,'static.*':{e:'yes',h:'Web UI "Ethernet" or "Wi-Fi" page, or opcode 0x1003 (wired) or 0x1005 (Wi-Fi): ip, netmask, gateway, dns. Blank means DHCP.'},
 density:{e:'yes',h:P9+'printer.density (70-130).'},quality:{e:'yes',h:P9+'printer.quality (0-100).'},fine_print:{e:'yes',h:P9+'printer.fine_print (0 or 1).'},
 paper_adaptive:{e:'yes',h:P9+'printer.paper_adaptive (0 keep width, 1 adaptive, 2 force 58 mm).'},
 print_horizontal_accuracy:{e:'yes',h:P9+'printer.print_horizontal_accuracy (0 = 203 dpi, 1 = simulate 180).'},
 print_vertical_accuracy:{e:'yes',h:P9+'printer.print_vertical_accuracy (0 = 203, 1 = 180, 2 = 360, 3 = 406).'},
 default_charset:{e:'yes',h:'Web UI "Print Settings", or opcode 0x1009, fields default_charset.utf-8, default_charset.cjk and default_charset.codepage.'},
 PaperNotTakenActions:{e:'yes',h:P9+'printer.PaperNotTakenActions (2 = on, 0 = off).'},
 'audio.local_*':{e:'yes',h:'Opcode 0x1020, or the audio block of opcode 0x1009 (local_current_audio, local_interval, local_count). Only offered when the printer reports support.'},
 'audio.cloud_*':{e:'yes',h:'Opcode 0x1020, or the audio block of opcode 0x1009 (cloud_current_audio, cloud_interval, cloud_count). Only offered when the printer reports support.'},
 audio_list:{e:'no',h:'The sound files are built in. No upload was found in the web UI.'},
 cover_cutting:{e:'yes',h:C17+'cover_cutting (0 or 1).'},electrify_cutting:{e:'yes',h:C17+'electrify_cutting (0 or 1).'},save_paper_pattern:{e:'yes',h:C17+'save_paper_pattern (0 or 1).'},cutting_auto_logo:{e:'yes',h:C17+'cutting_auto_logo (0 or 1).'},
 top_logo:{e:'yes',h:'Placement: opcode 0x1017 (top_logo). The bitmap itself is uploaded on the web UI "Image Settings" page (opcodes 0x100d to 0x101a).'},
 bottom_logo:{e:'yes',h:'Placement: opcode 0x1017 (bottom_logo). The bitmap itself is uploaded on the web UI "Image Settings" page (opcodes 0x100d to 0x101a).'},
 'account.token':{e:'no',h:'Created at login. It cannot be set.'},
 'bt.name':{e:'unk',h:'Shown on the Bluetooth binding page. Whether it can be edited was not confirmed.'},'bt.bind':{e:'yes',h:BT},'bt.mode':{e:'yes',h:BT},'bt.counts':{e:'no',h:'Counts reported by the printer. They change as devices pair and connect.'},'bt.records':{e:'yes',h:BT},
 'scan.kb':{e:'yes',h:SC},'scan.beep':{e:'yes',h:SC},'scan.warn':{e:'yes',h:SC},'scan.led':{e:'yes',h:SC},'scan.all':{e:'yes',h:SC},
 'log.entries':{e:'no',h:'Read only. Opcodes 0x101e (list) and 0x101f (one job). No way to clear it from the web UI was found.'}};
const EDLBL={yes:'Can be set',no:'Read-only',nf:'No setting found',unk:'Not confirmed'};
const logCount=l=>Array.isArray(l)?l.length:((l&&(l.list||l.logs))?(l.list||l.logs).length:0);
function explain(op,j){
 const rows=[];const R=(k,v,m,g)=>rows.push({k,l:LBL[k]||k,v:(v===undefined||v===null||v==='')?'(empty)':String(v),m:m||'',g:!!g,ed:EDIT[k]||null});
 const d=j.data&&j.data[0];if(!d)return rows;const r=d.result||{};
 if(op!=='0x2000'&&d.errcode!==undefined&&d.errcode!==1){R('result','Not available','This printer answered this call with code '+d.errcode+' and no data. Most likely this feature does not exist on this model or firmware (inferred).');rows[rows.length-1].ed={e:'unk',h:'Not available on this printer, so there is nothing to set (inferred).'};return rows}
 if(op==='0x100b'){R('model',r.model,'The printer model name.');R('sn',r.sn,'Serial number, unique to this unit.');}
 else if(op==='0x100c'){R('type',r.type===1?'80 mm':(r.type===0?'58 mm':r.type),'Paper width this printer is built for.',1);
  R('support',(r.support&&r.support.length)?r.support.join(', '):'None','Extra paper-width options the printer offers.');}
 else if(op==='0x1006'){
  R('model',r.model,'Printer model.');R('sn',r.sn,'Serial number.');R('hw_ver',r.hw_ver,'Hardware (board) revision.');
  R('boot_ver',r.boot_ver,'Bootloader version.');R('fw_ver',r.fw_ver,'Main firmware version.');
  R('app0_ver',r.app0_ver,'Application firmware. The raw-port command GS I 0x41 reports firmware/app together, e.g. 4.3.0/4.9.0.');
  R('app1_ver',r.app1_ver,'Second application slot.',1);R('miniapp_ver',r.miniapp_ver,'Mini-app (extension) version.',1);
  R('font_ver',r.font_ver,'Built-in font pack. It cannot be changed from the web UI.');
  R('tts_ver',r.tts_ver,'Voice-prompt engine version.');R('voice_pack_version',r.voice_pack_version,'Voice and sound pack version.');
  R('print_mode',r.print_mode,'Printing mode. Meaning not confirmed.');
  R('scan_library_version',r.scan_library_version,r.scan_library_version==='---'?'No barcode-scan library on this unit.':'Scanner library version.');
  R('bt_mac',r.bt_mac,'Bluetooth address.');R('bt_name',r.bt_name,'Name shown when pairing over Bluetooth.');}
 else if(op==='0x1002'||op==='0x1004'){
  const wifi=op==='0x1004';const dh=r.dhcp||{},st=r.static||{};
  R('mac',r.mac,wifi?'Wi-Fi adapter address.':'Wired Ethernet adapter address.');
  if(wifi)R('ssid',r.ssid||'Not set',r.ssid?'Wi-Fi network it joins.':'No Wi-Fi network configured, so Wi-Fi is not in use.');
  const p=cidr(dh.netmask);
  R('dhcp.ipaddr',dh.ipaddr||'None',dh.ipaddr?'Address the router gave this printer right now.':'This connection has no address, so it is not in use.');
  R('dhcp.netmask',dh.netmask?dh.netmask+(p!==null?'  (/'+p+')':''):'None',p!==null&&dh.netmask?'The local network has '+(Math.pow(2,32-p)-2)+' usable addresses.':'');
  const manual=st.ipaddr||st.netmask||st.gateway||st.dns;
  R('static.*',manual?[st.ipaddr,st.netmask,st.gateway,st.dns].join(' / '):'None',manual?'Fixed address entered by hand: ip / mask / gateway / dns.':'No fixed address, so the printer uses DHCP and its address could change.');}
 else if(op==='0x1008'){
  const p=r.printer||{},c=r.default_charset||{},a=r.audio||{};
  const hd=DPI_H[p.print_horizontal_accuracy],vd=DPI_V[p.print_vertical_accuracy];
  R('density',p.density,'How hot the print head runs (web UI range 70-130). '+(p.density<100?'Below the middle value of 100: lighter, crisper, longer head life.':p.density>100?'Above the middle value of 100: darker and bolder, but can blur small text and barcodes.':'The middle of the range: the normal setting.'));
  R('quality',p.quality,'Quality slider (web UI range 0-100). Exact effect not confirmed.',1);
  R('fine_print',onoff(p.fine_print),'Probably sharper small text.',1);
  R('paper_adaptive',({0:'Keep width',1:'Adaptive',2:'Force 58 mm'})[p.paper_adaptive]||p.paper_adaptive,({0:'Prints for the full paper width.',1:'Adapts printing for narrower paper.',2:'Forces printing at 58 mm width.'})[p.paper_adaptive]||'Unknown mode.');
  if(p.print_horizontal_accuracy===undefined){R('print_horizontal_accuracy','Not reported','This printer does not report its resolution, so its dpi is unknown and it probably has no setting for it (inferred).');rows[rows.length-1].ed={e:'unk',h:'Not reported by this printer. Probably not available on this firmware (inferred).'};R('print_vertical_accuracy','Not reported','Same: not reported, so feed distances cannot be compared or matched by setting.');rows[rows.length-1].ed={e:'unk',h:'Not reported by this printer. Probably not available on this firmware (inferred).'}}else{
  R('print_horizontal_accuracy',hd?hd+' dpi'+(p.print_horizontal_accuracy?' (simulated)':''):p.print_horizontal_accuracy,hd?'Dots per inch across the paper. 1 dot = '+(25.4/hd).toFixed(3)+' mm. Simulated modes give wider side margins.':'Unknown value.');
  R('print_vertical_accuracy',vd?vd+' dpi'+(p.print_vertical_accuracy?' (simulated)':''):p.print_vertical_accuracy,vd?'Dots per inch along the paper. A 10 mm feed is about '+Math.round(10/25.4*vd)+' units. Other values make the same feed command move a different distance.':'Unknown value.',p.print_vertical_accuracy?1:0)}
  R('default_charset','UTF-8 '+onoff(c['utf-8'])+', CJK '+onoff(c.cjk)+', codepage '+c.codepage,'How the printer reads text it receives. UTF-8 on = expects UTF-8 text. CJK = Chinese double-byte mode. Codepage = older single-byte table.');
  R('PaperNotTakenActions',p.PaperNotTakenActions===2?'On':(p.PaperNotTakenActions===0?'Off':p.PaperNotTakenActions),'Reminder beep when a printed receipt is not taken. The web UI saves 2 for its "enable beep" switch on and 0 for off.',1);
  if(a.local_interval!==undefined){
   R('audio.local_*',a.local_count?'every '+a.local_interval+', '+a.local_count+' times':'Silent','Beep for local events. Interval '+a.local_interval+', repeat count '+a.local_count+'.',1);
   R('audio.cloud_*',a.cloud_count?'every '+a.cloud_interval+', '+a.cloud_count+' times':'Silent','Beep for cloud orders. Interval '+a.cloud_interval+', repeat count '+a.cloud_count+'.',1);
   R('audio_list',(a.audio_list||[]).length+' files','Sound files stored on the printer. Selected: '+(a.local_current_audio||'none')+'.');}}
 else if(op==='0x1016'){
  R('cover_cutting',onoff(r.cover_cutting),'Feed/cut paper when the cover is closed.',1);
  R('electrify_cutting',onoff(r.electrify_cutting),'Feed/cut paper at power-on.',1);
  R('save_paper_pattern',onoff(r.save_paper_pattern),'Paper-saving mode (less blank feed).',1);
  R('cutting_auto_logo',onoff(r.cutting_auto_logo),'Print a stored logo automatically at each cut.',1);
  [['top_logo','Logo at the top of every receipt.'],['bottom_logo','Logo at the bottom of every receipt.']].forEach(([k,t])=>{const l=r[k]||{};R(k,(LOGOT[l.type]||'unknown')+(l.type?', '+(ALIGN[l.align]||'?'):''),l.type?t:t+' None stored or enabled.');});}
 else if(op==='0x2000'){const t=r.account&&r.account.token;R('account.token',t?t.slice(0,4)+'...':'None',t?'Login worked. Later calls send this token as header XSRF-TOKEN and cookie TOKEN.':'Login failed.');}
 else if(op==='0x101c'){const di=r.devInfo||{},rec=r.records||[];
  R('bt.name',di.name||'(not reported)','The Bluetooth name on the binding page.');
  R('bt.bind',di.bind?'Bound':'Not bound','Whether a device is bound (paired) for Bluetooth printing.',1);
  R('bt.mode',di.mode,'Binding mode value. Meaning not confirmed.');
  R('bt.counts',(di.conNum||0)+' connected, '+(di.recNum||0)+' remembered','Devices connected now and devices in the pairing record.',1);
  R('bt.records',rec.length+' records','Phones or tablets that have paired. The Bluetooth page also shows first-pairing and last-connection times.');}
 else if(op==='0x1023'){const n=Object.keys(r).length;
  if(!n)R('scan.all','Not reported','This printer returned no scanner settings.');
  else{R('scan.kb',onoff(r.scan_kb_en),'Sends scanned codes as keyboard typing.',1);R('scan.beep',onoff(r.scan_voice_decode_en),'Beep when a code is read successfully.',1);
   R('scan.warn',onoff(r.scan_voice_warn_en),'Warning sound.',1);R('scan.led',onoff(r.scan_led_flash),'Scanner LED flash.',1);
   R('scan.all',n+' values','The full scanner set-up (decoder, exposure, gain, code-type options). This model may have no scanner fitted: the versions page shows no scanner library.');}}
 else if(op==='0x101e'){R('log.entries',logCount(r)+' entries','Recent print jobs the printer remembers (time, method, task id, raw data). 0 means the log is empty or not switched on.');}
 else R('result','See raw reply','No built-in explanation for opcode '+op+'.');
 return rows;}
function statusText(s){if(s>=200&&s<300)return 'Request succeeded.';if(s>=300&&s<400)return 'Redirected elsewhere.';if(s===401||s===403)return 'Not allowed: login or permission needed.';if(s===404)return 'That path does not exist on the printer.';if(s===405)return 'The printer does not accept this method here.';if(s>=500)return 'The printer had an internal error.';return 'Problem with the request.'}
const HDR={'content-type':'Format of the body.','set-cookie':'The printer hands out a session cookie named TOKEN. It only matters after a successful login.','access-control-allow-origin':'"*" means any web page in a browser may call this printer. Convenient for web apps, but it also means any page on your network could.','connection':'"close" = one request per connection.','content-length':'Size of the body in bytes.','last-modified':'When this file was built into the printer firmware.'};
/* What can be edited. e = yes | no | nf (no setting found). r = risk. cur = current value from the live results. */
const CFG=[
 {g:'Print look and layout',items:[
  {n:'Print density',e:'yes',r:'low',cur:R=>R.ps.printer.density+' (range 70-130)',eff:'How dark everything prints, for every app that uses this printer. Higher is darker and bolder but can blur small text and barcodes and wears the print head faster. Lower is lighter and crisper.',how:'Web UI "Print Settings", or opcode 0x1009, field printer.density'},
  {n:'Print quality and fine print',e:'yes',r:'low',cur:R=>'quality '+R.ps.printer.quality+', fine print '+onoff(R.ps.printer.fine_print),eff:'Sharpness versus speed of the print. Exact effect not confirmed.',how:'Opcode 0x1009, fields printer.quality, printer.fine_print'},
  {n:'Horizontal resolution (203 or simulated 180 dpi)',e:'yes',r:'med',cur:R=>R.ps.printer.print_horizontal_accuracy===undefined?'not reported by this printer':DPI_H[R.ps.printer.print_horizontal_accuracy]+' dpi',eff:'Changes the side margins and how many dots fit across the paper. Every app\'s layout shifts. Keep it the same on all your printers.',how:'Opcode 0x1009, field printer.print_horizontal_accuracy (0 = 203, 1 = 180)'},
  {n:'Vertical resolution (203, or simulated 180, 360, 406 dpi)',e:'yes',r:'med',cur:R=>R.ps.printer.print_vertical_accuracy===undefined?'not reported by this printer':DPI_V[R.ps.printer.print_vertical_accuracy]+' dpi',eff:'Changes how far the paper moves for each feed unit, so spacing between lines and blocks changes for every app. This is the main cause of "same 10 mm, different gap" between printers.',how:'Opcode 0x1009, field printer.print_vertical_accuracy (0 = 203, 1 = 180, 2 = 360, 3 = 406)'},
  {n:'Paper width mode',e:'yes',r:'med',cur:R=>({0:'Keep width',1:'Adaptive',2:'Force 58 mm'})[R.ps.printer.paper_adaptive],eff:'Tells the printer to print for narrower paper. A wrong choice cuts off the right side of receipts or leaves them narrow with a blank strip.',how:'Opcode 0x1009, field printer.paper_adaptive (0 = keep, 1 = adaptive, 2 = force 58 mm)'},
  {n:'Text encoding (UTF-8, CJK, codepage)',e:'yes',r:'med',cur:R=>'UTF-8 '+onoff(R.ps.default_charset['utf-8'])+', CJK '+onoff(R.ps.default_charset.cjk)+', codepage '+R.ps.default_charset.codepage,eff:'How the printer reads incoming text. If it does not match what your app sends, accents and special characters print as junk.',how:'Opcode 0x1009, fields default_charset.utf-8, .cjk, .codepage'}]},
 {g:'Cutter, logos and sounds',items:[
  {n:'Cut or feed when the cover closes',e:'yes',r:'low',cur:R=>R.cu.cover_cutting===undefined?'not available on this printer':onoff(R.cu.cover_cutting),eff:'Whether the printer feeds or cuts paper each time the cover is closed after changing the roll.',how:'Web UI "Cutter Setting", or opcode 0x1017, field cover_cutting'},
  {n:'Cut or feed at power-on',e:'yes',r:'low',cur:R=>R.cu.electrify_cutting===undefined?'not available on this printer':onoff(R.cu.electrify_cutting),eff:'Whether the printer feeds or cuts paper every time it is switched on.',how:'Opcode 0x1017, field electrify_cutting'},
  {n:'Paper-saving mode',e:'yes',r:'med',cur:R=>R.cu.save_paper_pattern===undefined?'not available on this printer':onoff(R.cu.save_paper_pattern),eff:'Probably trims blank feed around receipts. That changes the space at the top and bottom of each receipt, so it can make spacing differ between printers.',how:'Opcode 0x1017, field save_paper_pattern'},
  {n:'Auto logo on cut',e:'yes',r:'low',cur:R=>R.cu.cutting_auto_logo===undefined?'not available on this printer':onoff(R.cu.cutting_auto_logo),eff:'Prints a stored logo automatically at each cut. Makes every receipt longer if a logo is stored.',how:'Opcode 0x1017, field cutting_auto_logo'},
  {n:'Top and bottom logos',e:'yes',r:'med',cur:R=>R.cu.top_logo.type===undefined?'not available on this printer':'top: '+(LOGOT[R.cu.top_logo.type]||'?')+', bottom: '+(LOGOT[R.cu.bottom_logo.type]||'?'),eff:'Adds a stored bitmap to the top or bottom of every receipt, which lengthens them. Logos are uploaded and deleted on the web UI "Image Settings" page.',how:'Opcode 0x1017 (placement), image opcodes 0x100d to 0x101a (upload and delete)'},
  {n:'Reminder beep when a receipt is not taken',e:'yes',r:'low',cur:R=>R.ps.printer.PaperNotTakenActions===2?'On':'Off',eff:'The printer beeps to remind staff to take a printed receipt.',how:'Opcode 0x1009, field printer.PaperNotTakenActions (the web UI saves 2 for on, 0 for off)'},
  {n:'Beep sounds, interval and repeat count',e:'yes',r:'low',cur:R=>R.ps.audio?('local '+(R.ps.audio.local_count?'on':'silent')+', cloud '+(R.ps.audio.cloud_count?'on':'silent')):'not reported',eff:'Which stored sound plays for local events and cloud orders, how often, and how many times. Only shown when the printer reports support.',how:'Opcode 0x1020, or the audio block of opcode 0x1009'}]},
 {g:'Network and access',items:[
  {n:'Wired network: fixed IP address',e:'yes',r:'high',cur:R=>(R.eth.dhcp&&R.eth.dhcp.ipaddr?R.eth.dhcp.ipaddr+' from the router (DHCP)':'none'),eff:'The printer\'s address changes. Every POS app or device with the old address (for example 10.32.0.204) can no longer print until it is updated. A wrong or duplicate address can make the printer unreachable.',how:'Web UI "Network", or opcode 0x1003 (static ip, mask, gateway, dns). Blank means DHCP.'},
  {n:'Wi-Fi network and fixed IP',e:'yes',r:'high',cur:R=>R.wf.ssid?('joins '+R.wf.ssid):'Wi-Fi not set up',eff:'Makes the printer join a Wi-Fi network and takes on another address. Wrong details can leave the printer off the network.',how:'Opcodes 0x1005 (fixed IP), 0x1028, 0x1029 (network name), 0x102a (scan)'},
  {n:'Web admin password',e:'yes',r:'high',cur:R=>'empty (anyone can log in)',eff:'The web page and any tool or app that logs in will need the new password. If it is lost, getting back in may need a factory reset (not tested). Setting one is recommended, since an empty password lets anyone on the network change every setting.',how:'Opcode 0x2002 (old and new password, user "admin"). The web UI sends passwords as Base64.'},
  {n:'Address given by the router (DHCP)',e:'no',r:'',cur:R=>R.eth.dhcp&&R.eth.dhcp.ipaddr,eff:'Decided by your router, not the printer. To keep the same address, make a DHCP reservation for the printer\'s MAC address on the router.',how:'Router setting'},
  {n:'Admin user name',e:'no',r:'',cur:R=>'admin',eff:'Fixed. The web UI only changes the password.',how:'-'},
  {n:'Turning telnet, raw port 9100 or the web server off',e:'nf',r:'',cur:R=>'always on',eff:'The web UI has no setting for this. The unauthenticated telnet shell and open port 9100 cannot be closed from it. Look in the vendor docs or ask Sunmi.',how:'Not found in the web UI'}]},
  {g:'Other pages in the web UI',items:[
  {n:'Bluetooth pairing',e:'yes',r:'low',cur:R=>!R.bt.devInfo?'not available on this printer':((R.bt.devInfo.bind)?'bound':'not bound')+', '+((R.bt.records||[]).length)+' pairing records',eff:'Controls which phones or tablets can connect by Bluetooth: automatic or manual binding, and deleting a paired device, which disconnects it.',how:'Web UI "Bluetooth", opcodes 0x101c (read), 0x101d (set). Manual binding also needs the pairing button on the back of the printer.'},
  {n:'Barcode scanner settings',e:'yes',r:'low',cur:R=>Object.keys(R.sc).length?Object.keys(R.sc).length+' values reported':'not reported',eff:'How the built-in scanner, if fitted, reads and sends codes: keyboard output, beeps, LED and decoding. This unit shows no scanner library, so it may have no scanner. "Restore default values" resets them.',how:'Web UI "Scanner Settings", opcodes 0x1023 (read), 0x1024 (set)'},
  {n:'Hyper Wi-Fi',e:'yes',r:'high',cur:R=>Object.keys(R.hw).length?'configured':'not set up',eff:'A second Wi-Fi set-up page. Wrong details can leave the printer off the network.',how:'Web UI "Hyper Wi-Fi", opcodes 0x1027 (read), 0x1028 (set), 0x1029 (network name), 0x102a (scan)'},
  {n:'Print log',e:'no',r:'',cur:R=>logCount(R.lg)+' entries',eff:'A read-only list of recent print jobs with their raw data. No way to clear it from the web UI was found.',how:'Web UI "Print Log", opcodes 0x101e (list), 0x101f (one job)'}]},
 {g:'Fixed by the device (read-only)',items:[
  {n:'Model and serial number',e:'no',r:'',cur:R=>R.di.model+' / '+R.di.sn,eff:'Set at the factory.',how:'Read only: opcodes 0x100b, 0x1006'},
  {n:'Firmware, application, bootloader, hardware versions',e:'no',r:'',cur:R=>'fw '+R.di.fw_ver+', app '+R.di.app0_ver+', hw '+R.di.hw_ver,eff:'The web UI has no firmware update function. Updates come from the vendor.',how:'Read only: opcode 0x1006'},
  {n:'Font pack',e:'no',r:'',cur:R=>R.di.font_ver,eff:'Built in. No font picker in the web UI.',how:'Read only: opcode 0x1006'},
  {n:'Paper width the hardware is built for',e:'no',r:'',cur:R=>R.pw.type===1?'80 mm':(R.pw.type===0?'58 mm':'?'),eff:'Hardware. Use "Paper width mode" above to print narrower paper.',how:'Read only: opcode 0x100c'},
  {n:'MAC addresses and Bluetooth name',e:'no',r:'',cur:R=>R.eth.mac+' (wired), '+R.di.bt_name,eff:'Fixed. The web UI shows them but has no way to change them.',how:'Read only: opcodes 0x1002, 0x1004, 0x1006'}]}
];
/*EXPLAIN-END*/
/* ---------- app state and calls ---------- */
const cfg=()=>({host:$('#host').value.trim(),port:+$('#hport').value||80});
const tport=()=>+$('#tport').value||9100;
let loggedFor='',rid=0;const hist=[];
function pill(k,t){const p=$('#pill');p.className='pill '+k;p.textContent=t}
async function doLogin(){pill('wait','Logging in...');const r=await post('/api/login',{...cfg(),user:$('#user').value,password:$('#pass').value});
 if(r.error){loggedFor='';pill('bad','Printer unreachable');return {ok:false,error:r.error}}
 if(r.ok){loggedFor=cfg().host;pill('ok','Connected')}else{loggedFor='';pill('bad','Login failed')}return r}
const ensure=async()=>loggedFor===cfg().host?{ok:true}:doLogin();
$('#login').onclick=doLogin;$('#logout').onclick=async()=>{await post('/api/logout',cfg());loggedFor='';pill('','Not connected')};
$('#host').onchange=()=>{loggedFor='';pill('','Not connected')};
const parse=t=>{try{return JSON.parse(t)}catch(e){return null}};
const mkReq=op=>({...cfg(),method:'POST',path:'/cgi-bin/api.cgi?opcode='+op,headers:{'Content-Type':'application/json'},body:JSON.stringify({params:[{opcode:op,param:{}}],timestamp:Date.now()}),use_session:true,timeout:15});
async function callOp(op,needLogin){
 if(needLogin){const e=await ensure();if(!e.ok)return {fail:e.error?'Cannot reach the printer ('+e.error+'). Check the IP address and network.':'The printer rejected the web user or password. Open Connection settings and check them.'}}
 const req=mkReq(op);let r=await post('/api/http',req);
 if(r.error)return {fail:'Cannot reach the printer ('+r.error+'). Check the IP address and network.',req};
 let j=parse(r.body);
 if(needLogin&&j&&j.errcode===-1003){loggedFor='';const e=await ensure();if(e.ok){r=await post('/api/http',req);j=parse(r.body)}}
 return {req,r,j}}
const resOf=x=>(x&&x.j&&x.j.data&&x.j.data[0]&&x.j.data[0].result)||{};
const curlOf=q=>{let c=`curl -X ${q.method} 'http://${q.host}:${q.port}${q.path}'`;for(const[k,v] of Object.entries(q.headers||{}))c+=` -H '${k}: ${v}'`;if(q.use_session)c+=` -H 'XSRF-TOKEN: <token>' -H 'Cookie: TOKEN=<token>'`;if(q.body)c+=` --data '${q.body.replace(/'/g,"'\\''")}'`;return c};
const head=(t,d,a)=>`<div class="head"><div><h1>${esc(t)}</h1>${d?`<p class="sub">${esc(d)}</p>`:''}</div><div>${a||''}</div></div>`;
const edHtml=x=>x.ed?`<div class="ed"><span class="bdg ${x.ed.e}">${EDLBL[x.ed.e]}</span> ${esc(x.ed.h)}</div>`:'';
const kvHtml=rows=>'<div class="kvs">'+rows.map(x=>`<div class="k">${esc(x.l)}${x.l!==x.k?`<small>${esc(x.k)}</small>`:''}</div><div class="v">${esc(x.v)}</div><div class="m">${esc(x.m)}${x.g?'<span class="guess" title="Educated guess from the web UI field names, not confirmed">guess</span>':''}${edHtml(x)}</div>`).join('')+'</div>';
function resultHtml(x,op){
 if(x.fail)return `<div class="callout bad"><b>No usable reply.</b><br>${esc(x.fail)}</div>`;
 const {req,r,j}=x;const code=j?j.errcode:null;const good=r.status>=200&&r.status<300&&(code===null||code===1);
 let h=`<div class="statusline ${good?'ok':'bad'}">${good?'&#10003; The printer answered':'&#10007; '+(code!==null&&code!==1?'The printer said: '+esc(ERR[code]||'error '+code):esc(statusText(r.status)))}<small>${r.ms} ms &middot; ${r.size} bytes</small></div>`;
 if(code===-1003)h+='<div class="callout warn">This call needs a login. Use a page from the sidebar (they log in automatically) or tick "send login token" in Custom request.</div>';
 const rows=(op&&j)?explain(op,j):[];
 if(rows.length)h+=`<h2>What the reply means</h2><div class="card">${kvHtml(rows)}</div>`;
 else if(good)h+=`<h2>What the reply means</h2><div class="card muted">${op?'No data in this reply.':'This is not an API call, so there is nothing to explain. See the raw reply below.'}</div>`;
 h+=`<h2>Reply headers</h2><div class="card"><table class="t"><tr><th>Header</th><th>Value</th><th>Meaning</th></tr>${r.headers.map(a=>`<tr><td>${esc(a[0])}</td><td>${esc(a[0].toLowerCase()==='set-cookie'?a[1].replace(/=[^;]+/,'=...'):a[1])}</td><td>${esc(HDR[a[0].toLowerCase()]||'')}</td></tr>`).join('')}</table></div>`;
 h+=`<h2>Raw data</h2><details class="more"><summary>Raw reply</summary><div class="in"><pre>${esc(j?JSON.stringify(j,null,2):r.body.slice(0,50000))}</pre></div></details>`;
 h+=`<details class="more"><summary>Request that was sent</summary><div class="in"><pre>${esc(curlOf(req))}</pre></div></details>`;
 return h}
const OPS={'0x100b':{t:'Model and serial',d:'Which printer is this? Answers without a login.',login:0},'0x100c':{t:'Paper width',d:'The paper width this printer is built for.',login:0},
 '0x1006':{t:'Versions and Bluetooth',d:'Hardware, firmware, font and voice versions, plus the Bluetooth address and name.',login:1},
 '0x1002':{t:'Ethernet',d:'The wired connection: its address, subnet and whether a fixed address is set.',login:1},
 '0x1004':{t:'Wi-Fi',d:'The wireless adapter and the network it is set to join.',login:1},
 '0x1008':{t:'Print settings',d:'Density, resolution, paper width mode, text encoding and beeps.',login:1},
 '0x1016':{t:'Cutter and logos',d:'What the cutter does and which logos are added to receipts.',login:1},
 '0x101c':{t:'Bluetooth',d:'Bluetooth pairing state and the devices that have paired.',login:1},
 '0x1023':{t:'Scanner settings',d:'Settings of the built-in barcode scanner, if this model has one.',login:1},
 '0x101e':{t:'Print log',d:'Recent print jobs the printer remembers.',login:1}};
const NAV=[['Start',[['overview','Overview'],['live','Live status']]],['Printer',[['op:0x100b','Model and serial'],['op:0x1006','Versions'],['op:0x100c','Paper width'],['op:0x101e','Print log']]],['Network',[['op:0x1002','Ethernet'],['op:0x1004','Wi-Fi'],['op:0x101c','Bluetooth']]],['Settings',[['op:0x1008','Print settings'],['op:0x1016','Cutter and logos'],['op:0x1023','Scanner settings'],['config','What can be changed']]],['Test print',[['ticket','Dummy ticket']]],['Advanced',[['http','Custom request'],['tcp','Custom ESC/POS bytes']]]];
function navHtml(){let h='';NAV.forEach(([g,it])=>{h+=`<h6>${g}</h6>`+it.map(([id,t])=>`<a href="#${id}" data-id="${id}">${esc(t)}</a>`).join('')});
 if(hist.length){h+='<h6>Recent custom sends</h6>'+hist.slice(-6).reverse().map((x,i)=>`<a class="rec" href="#${x.kind}" data-h="${hist.length-1-i}" title="${esc(x.label)}">${esc(x.label)}</a>`).join('')}
 $('#nav').innerHTML=h}
$('#nav').onclick=e=>{const a=e.target.closest('a[data-h]');if(a){window.__fill=hist[+a.dataset.h]}};
function render(){const h=(location.hash||'#overview').slice(1);const [id,qs]=h.split('?');const my=++rid;$('#host').oninput=null;navHtml();
 document.querySelectorAll('#nav a[data-id]').forEach(a=>a.classList.toggle('on',a.dataset.id===id));
 const V=$('#view');V.scrollTop=0;
 if(id==='overview')return vOverview(V,my,qs);if(id==='live')return vLive(V,my);if(id==='config')return vConfig(V,my);
 if(id==='http')return vHttp(V);if(id==='tcp')return vTcp(V);if(id==='ticket')return vTicket(V);if(id.startsWith('op:'))return vOp(V,my,id.slice(3));
 V.innerHTML='<div class="wrap"><p>Page not found.</p></div>'}
window.addEventListener('hashchange',render);
/* ---------- single call page ---------- */
async function vOp(V,my,op){const m=OPS[op];if(!m){V.innerHTML='<div class="wrap"><p>Unknown call.</p></div>';return}
 V.innerHTML='<div class="wrap">'+head(m.t,m.d,'<button class="btn" id="again">Ask again</button>')+'<div id="out"><div class="card muted">Asking the printer...</div></div></div>';
 $('#again').onclick=render;const x=await callOp(op,m.login);if(my!==rid)return;$('#out').innerHTML=resultHtml(x,op)}
/* ---------- live status (raw port) ---------- */
async function tq(hex,wait){return post('/api/tcp',{...cfg(),port:tport(),hex,wait_ms:wait||500})}
const byte=r=>(r&&r.bytes&&r.bytes.length)?r.bytes[0]:null;
async function liveRead(){const o={};for(const [k,h] of [['s1','10 04 01'],['s2','10 04 02'],['s3','10 04 03'],['s4','10 04 04']]){const r=await tq(h);if(r&&r.error){o.err=r.error;return o}o[k]=byte(r)}return o}
function tiles(o){if(o.err)return [{l:'Raw print port',s:'bad',t:'Unreachable',n:o.err}];
 const T=[];const add=(l,s,t,n)=>T.push({l,s,t,n:n||''});
 const none=(l)=>add(l,'na','No reply','The printer did not answer. It may be busy printing.');
 if(o.s1===null)none('Connection');else add('Connection',(o.s1&8)?'bad':'ok',(o.s1&8)?'Offline':'Online');
 if(o.s2===null)none('Cover');else add('Cover',(o.s2&4)?'bad':'ok',(o.s2&4)?'Open':'Closed',(o.s2&0x20)?'Printing stopped: paper end.':'');
 if(o.s3===null)none('Errors');else add('Errors',(o.s3&0x68)?'bad':'ok',(o.s3&0x68)?'Error':'None',[(o.s3&8)&&'cutter/mechanical error',(o.s3&0x20)&&'unrecoverable error',(o.s3&0x40)&&'recoverable error'].filter(Boolean).join(', '));
 if(o.s4===null)none('Paper');else add('Paper',(o.s4&0x60)?'bad':((o.s4&0x0c)?'warn':'ok'),(o.s4&0x60)?'Out of paper':((o.s4&0x0c)?'Running low':'OK'));
 return T}
const tileHtml=T=>'<div class="tiles">'+T.map(t=>`<div class="tile"><i class="dot ${t.s==='na'?'':t.s}"></i><div><b>${esc(t.t)}</b><small>${esc(t.l)}${t.n?' &middot; '+esc(t.n):''}</small></div></div>`).join('')+'</div>';
async function vLive(V,my){V.innerHTML='<div class="wrap">'+head('Live status','What the printer reports right now over its raw print port. Read-only.','<button class="btn" id="again">Refresh</button>')+'<div id="out"><div class="card muted">Asking the printer...</div></div></div>';
 $('#again').onclick=render;const o=await liveRead();if(my!==rid)return;
 let h=tileHtml(tiles(o));
 h+='<h2>Identity (from the raw port)</h2><div class="card" id="ident"><span class="muted">Reading...</span></div>';
 h+='<h2>About the cash drawer</h2><div class="callout info">This printer\'s two drawer readings disagree (one says connected-high, the other low) and stay the same on every read. The drawer state is not reliable here. Opening it needs a real open command, which this app does not send.</div>';
 $('#out').innerHTML=h;
 const ids=[['Maker','1d 49 42'],['Model','1d 49 43'],['Serial','1d 49 44'],['Firmware / app','1d 49 41'],['Text encoding','1d 49 45']];let rows='';
 for(const [l,hx] of ids){const r=await tq(hx);if(my!==rid)return;const v=r&&r.ascii?r.ascii.replace(/^_/,'').replace(/\.$/,''):'(no reply)';rows+=`<div class="li"><span>${l}</span><b>${esc(v)}</b></div>`}
 const el=$('#ident');if(el)el.innerHTML=rows}
/* ---------- overview ---------- */
const li=(l,v,n)=>`<div class="li"><span>${esc(l)}</span><b>${esc(v===undefined||v===''?'-':v)}${n?`<small>${esc(n)}</small>`:''}</b></div>`;
/* ---------- run everything, overview and PDF report ---------- */
const buildR=D=>{const g=op=>resOf(D.x[op]);const R={ps:g('0x1008'),cu:g('0x1016'),eth:g('0x1002'),wf:g('0x1004'),di:g('0x1006'),pw:g('0x100c'),bt:g('0x101c'),sc:g('0x1023'),lg:g('0x101e'),hw:g('0x1027')};
 R.ps.printer=R.ps.printer||{};R.ps.default_charset=R.ps.default_charset||{};R.cu.top_logo=R.cu.top_logo||{};R.cu.bottom_logo=R.cu.bottom_logo||{};return R};
async function collectAll(step){
 const D={when:new Date(),host:cfg().host,x:{},tcp:[]};
 step('Reading model and serial number');D.x['0x100b']=await callOp('0x100b',0);D.x['0x100c']=await callOp('0x100c',0);
 step('Logging in to the web interface');D.en=await ensure();
 if(D.en.ok){for(const [op,t] of [['0x1006','device versions'],['0x1002','Ethernet settings'],['0x1004','Wi-Fi settings'],['0x1008','print settings'],['0x1016','cutter and logo settings'],['0x101c','Bluetooth'],['0x1023','scanner settings'],['0x101e','print log'],['0x1027','Hyper Wi-Fi']]){step('Reading '+t);D.x[op]=await callOp(op,1)}}
 step('Reading live status and identity from the raw print port');
 for(const [hex,name] of TCP){const r=await tq(hex,500);if(r&&r.error){D.rawErr=r.error;break}D.tcp.push({name,hex,reply:r.hex||'',ascii:r.ascii||'',bytes:r.bytes||[],meaning:decodeTcp(hex,r.bytes||[],r.ascii||'')})}
 const by=h=>{const e=D.tcp.find(t=>t.hex===h);return e&&e.bytes.length?e.bytes[0]:null};
 D.live=D.rawErr?{err:D.rawErr}:{s1:by('10 04 01'),s2:by('10 04 02'),s3:by('10 04 03'),s4:by('10 04 04')};D.tiles=tiles(D.live);
 step('Checking which network ports are open');D.ports=await post('/api/ports',{host:D.host});
 D.R=buildR(D);return D}
function findings(D){const F=[];const add=(s,t,d)=>F.push({s,t,d:d||''});const p=D.R.ps.printer||{};
 const idx=D.x['0x100b'];if(!idx||idx.fail)add('bad','The printer web interface could not be reached',(idx&&idx.fail)||'');
 if(D.en&&!D.en.ok)add('warn','Could not log in to the web interface','The printer rejected the user or password, so most settings could not be read.');
 D.tiles.forEach(t=>{if(t.s==='bad')add('bad',t.l+': '+t.t,t.n);if(t.s==='warn')add('warn',t.l+': '+t.t,t.n)});
 if(D.en&&D.en.ok&&!$('#pass').value)add('warn','The web admin password is empty','Anyone on the network can log in and change every setting, including the network address.');
 if(p.print_horizontal_accuracy||p.print_vertical_accuracy)add('warn','Resolution is not the standard 203 dpi','Feed distances and margins differ from a standard printer.');
 ((D.ports&&D.ports.ports)||[]).forEach(pt=>{if(!pt.open)return;
  if(pt.port===23)add(pt.shell?'bad':'warn','Telnet is open'+(pt.shell?' and gives a shell with no login':''),pt.note);
  else if(pt.port===9100)add('info','Raw print port 9100 is open to the whole network','Anyone on the network can send print jobs to this printer.');
  else if(pt.port!==80)add('info',pt.name+' (port '+pt.port+') is open',pt.note)});
 const ac=idx&&idx.r&&idx.r.headers&&idx.r.headers.find(h=>h[0].toLowerCase()==='access-control-allow-origin');
 if(ac)add('info','The web API allows any web page to call it','The printer sends Access-Control-Allow-Origin: *.');
 const uns=['0x1016','0x101c','0x1023','0x101e'].filter(op=>{const x=D.x[op];const d=x&&x.j&&x.j.data&&x.j.data[0];return d&&d.errcode!==undefined&&d.errcode!==1});
 if(uns.length)add('info','Not available on this printer: '+uns.map(o=>OPS[o].t).join(', '),'It answered with code 3 and no data, so this model or firmware most likely does not have these pages.');
 if(p.print_horizontal_accuracy===undefined&&D.en&&D.en.ok)add('info','This printer does not report its resolution (dpi)','Its feed distances and margins cannot be compared with printers that report 203 dpi, and there is probably no setting to match them.');
 if(!F.some(f=>f.s==='bad'||f.s==='warn'))F.unshift({s:'ok',t:'No problems found',d:''});return F}
/* ---- PDF report document ---- */
const REPORT_CSS=`@page{size:A4;margin:15mm 14mm}*{box-sizing:border-box}body{font:10.5pt/1.45 -apple-system,"Segoe UI",Helvetica,Arial,sans-serif;color:#1b1f24;margin:0}h1{font-size:22pt;margin:0 0 3pt}h2{font-size:13pt;margin:20pt 0 6pt;padding-bottom:3pt;border-bottom:2px solid #2563eb;break-after:avoid}h3{font-size:11pt;margin:12pt 0 4pt;break-after:avoid}.sub{color:#667085;margin:0 0 8pt}table{width:100%;border-collapse:collapse;margin:4pt 0 8pt;font-size:9.3pt}th,td{text-align:left;vertical-align:top;padding:4pt 6pt;border-bottom:1px solid #e4e7ec}th{background:#f1f3f6;font-weight:600;font-size:8.3pt;color:#475467}tr{break-inside:avoid}.k{font-weight:600;width:19%}.v{font-weight:600;width:15%}.mut{color:#667085}.badge{display:inline-block;padding:1pt 7pt;border-radius:9pt;font-size:8.3pt;font-weight:600;white-space:nowrap}.ok{background:#e8f6ec;color:#15803d}.bad{background:#fdecec;color:#c62828}.warn{background:#fdf3e1;color:#b45309}.info{background:#eef1f5;color:#475467}pre{font:7.8pt/1.4 ui-monospace,Menlo,Consolas,monospace;background:#f6f7f9;padding:6pt;border-radius:4pt;white-space:pre-wrap;word-break:break-all;margin:3pt 0 8pt}thead{display:table-header-group}.pb{break-before:page}.foot{margin-top:18pt;color:#667085;font-size:8.5pt}`;
function reportHtml(D){const e=esc,R=D.R;
 const rKV=rows=>'<table><tr><th>Setting</th><th>Value</th><th>What it means</th><th>Can it be set?</th></tr>'+rows.map(x=>`<tr><td class="k">${e(x.l)}</td><td class="v">${e(x.v)}</td><td>${e(x.m)}${x.g?' <span class="mut">(best guess)</span>':''}</td><td>${x.ed?`<span class="badge ${({yes:'ok',no:'info',nf:'info',unk:'warn'})[x.ed.e]}">${EDLBL[x.ed.e]}</span><div class="mut">${e(x.ed.h)}</div>`:''}</td></tr>`).join('')+'</table>';
 const opRows=op=>{const x=D.x[op];if(!x)return '<p class="mut">Not read, because login was not possible.</p>';if(x.fail)return `<p class="mut">Not available: ${e(x.fail)}</p>`;if(x.j&&x.j.errcode!==1)return `<p class="mut">The printer replied: ${e(ERR[x.j.errcode]||x.j.errcode)}.</p>`;return rKV(explain(op,x.j))};
 const id=resOf(D.x['0x100b']);const di=R.di;const F=findings(D);
 let b=`<h1>Printer report</h1><p class="sub">${e(id.model||di.model||'Printer')} &middot; serial ${e(id.sn||di.sn||'?')} &middot; ${e(D.host)}<br>Created ${e(D.when.toLocaleString())} with Printer Postman. Every check was read-only: nothing was printed or changed.</p>`;
 b+='<h2>1. Summary</h2><table><tr><th style="width:11%">Level</th><th style="width:38%">Finding</th><th>Details</th></tr>'+F.map(f=>`<tr><td><span class="badge ${f.s}">${({ok:'OK',info:'Note',warn:'Warning',bad:'Problem'})[f.s]}</span></td><td class="k" style="width:auto">${e(f.t)}</td><td>${e(f.d)}</td></tr>`).join('')+'</table>';
 b+='<h2>2. Printer identity and versions</h2>'+(D.x['0x1006']?opRows('0x1006'):opRows('0x100b'))+'<h3>Paper width</h3>'+opRows('0x100c');
 b+='<h2>3. Live status</h2><p class="sub">What the printer reported over its raw print port at the time of the check.</p><table><tr><th>Item</th><th>Status</th><th>Detail</th></tr>'+D.tiles.map(t=>`<tr><td class="k">${e(t.l)}</td><td><span class="badge ${t.s==='na'?'info':t.s}">${e(t.t)}</span></td><td>${e(t.n)}</td></tr>`).join('')+'</table><p class="mut">Cash drawer: this printer\'s two drawer readings disagree, so the drawer state is not reliable.</p>';
 b+='<h2>4. Network</h2><h3>Ethernet</h3>'+opRows('0x1002')+'<h3>Wi-Fi</h3>'+opRows('0x1004');
 b+='<h2>5. Print settings</h2>'+opRows('0x1008');
 b+='<h2>6. Cutter and logos</h2>'+opRows('0x1016');
 b+='<h2>7. Bluetooth, scanner and print log</h2><h3>Bluetooth</h3>'+opRows('0x101c')+'<h3>Scanner</h3>'+opRows('0x1023')+'<h3>Print log</h3>'+opRows('0x101e');
 b+='<h2>8. Open network ports and security</h2>';
 const pts=(D.ports&&D.ports.ports)||[];b+=D.ports&&D.ports.error?`<p class="mut">Port check failed: ${e(D.ports.error)}</p>`:'<table><tr><th>Port</th><th>Service</th><th>State</th><th>Note</th></tr>'+pts.map(p=>`<tr><td class="k">${p.port}</td><td>${e(p.name)}</td><td><span class="badge ${p.open?(p.port===23?'bad':'info'):'ok'}">${p.open?'Open':'Closed'}</span></td><td>${e(p.note||'')}</td></tr>`).join('')+'</table>';
 b+='<h2 class="pb">9. What can be changed, and what a change affects</h2><p class="sub">Taken from the printer\'s own web page code. Nothing was changed to test this. Whether a change needs a restart is not known, and the web page saves a whole block of settings at once, so changing a single field on its own is untested. Whether your app\'s own ESC/POS commands can override any of these for a single print job was not tested either.</p>';
 CFG.forEach(g=>{b+=`<h3>${e(g.g)}</h3><table><tr><th style="width:24%">Setting</th><th style="width:18%">Now</th><th style="width:14%">Can change?</th><th>If you change it</th></tr>`+g.items.map(i=>{let now='';try{const v=i.cur(R);now=(v===undefined||v===null||String(v).includes('undefined'))?'':String(v)}catch(x){}
  const ed=i.e==='yes'?'Yes':(i.e==='no'?'No (read-only)':'No setting found');
  return `<tr><td class="k" style="width:auto">${e(i.n)}</td><td>${e(now)}</td><td>${ed}${i.r?`<br><span class="badge ${i.r==='low'?'ok':(i.r==='med'?'warn':'bad')}">${({low:'low risk',med:'medium risk',high:'high risk'})[i.r]}</span>`:''}</td><td>${e(i.eff)}<div class="mut">How: ${e(i.how)}</div></td></tr>`}).join('')+'</table>'});
 b+='<h2 class="pb">Appendix A. Raw print port replies</h2><table><tr><th>Query</th><th>Bytes sent</th><th>Reply</th><th>Meaning</th></tr>'+(D.tcp.length?D.tcp.map(t=>`<tr><td class="k" style="width:auto">${e(t.name)}</td><td>${e(t.hex)}</td><td>${e(t.reply||'(none)')}</td><td>${e(t.meaning)}</td></tr>`).join(''):`<tr><td colspan="4">${e(D.rawErr||'No replies.')}</td></tr>`)+'</table>';
 b+='<h2>Appendix B. Raw web API replies</h2>';
 ['0x100b','0x100c','0x1006','0x1002','0x1004','0x1008','0x1016','0x101c','0x1023','0x101e','0x1027'].forEach(op=>{const x=D.x[op];if(!x)return;b+=`<h3>Opcode ${op}${OPS[op]?' - '+e(OPS[op].t):''}</h3><pre>${e(x.j?JSON.stringify(x.j,null,1):(x.fail||(x.r&&x.r.body)||''))}</pre>`});
 b+='<p class="foot">Items marked "best guess" were inferred from the names of fields in the printer\'s web page and are not confirmed. Generated by Printer Postman.</p>';
 b=b.replace(/<table><tr>(<th[^]*?<\/tr>)/g,'<table><thead><tr>$1</thead><tbody>').replace(/<\/table>/g,'</tbody></table>');
 return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Printer report ${e(D.host)}</title><style>${REPORT_CSS}</style></head><body>${b}</body></html>`}
async function savePdf(D,box){box.innerHTML='<div class="card muted">Creating the PDF...</div>';const html=reportHtml(D);const r=await post('/api/pdf',{html,host:D.host});
 if(r.path){box.innerHTML=`<div class="callout ok"><b>PDF report saved.</b><br>${esc(r.path)} (${Math.round(r.size/1024)} KB)<div style="margin-top:8px"><a class="btn primary" href="${esc(r.url)}" target="_blank" rel="noopener">Open PDF</a></div></div>`;return}
 box.innerHTML=`<div class="callout warn"><b>Could not create the PDF automatically.</b><br>${esc(r.message||r.error||'Unknown error')}<div style="margin-top:8px"><button class="btn primary" id="prt">Open printable report</button> <span class="mut">then choose Print, Save as PDF</span></div></div>`;
 $('#prt').onclick=()=>{const w=window.open('','_blank');if(!w){alert('The browser blocked the pop-up. Allow pop-ups for this page and try again.');return}w.document.write(html);w.document.close();setTimeout(()=>w.print(),400)}}
async function vOverview(V,my,qs){
 V.innerHTML='<div class="wrap">'+head('Overview','Checks the printer and can save everything, with plain-English explanations, as a PDF report. Read-only: nothing is printed or changed.','<button class="btn" id="go">Check only</button> <button class="btn primary" id="gopdf">Run everything and save PDF</button>')+'<div id="ov"><div class="card empty"><p class="big">Ready when you are</p>Press <b>Run everything and save PDF</b> to read every setting and status, check the open ports, and write the PDF report.<br>Press <b>Check only</b> to just see the results here.</div></div></div>';
 $('#go').onclick=()=>run(false);$('#gopdf').onclick=()=>run(true);
 async function run(pdf){const ov=$('#ov');const steps=[];
  const step=m=>{steps.push(m);ov.innerHTML='<div class="card"><h3>Working...</h3>'+steps.map((s,i)=>`<div class="li"><span>${i<steps.length-1?'&#10003;':'...'}</span><b style="font-weight:500">${esc(s)}</b></div>`).join('')+'</div>'};
  step('Starting');const D=await collectAll(step);if(my!==rid)return;
  const R=D.R,id=resOf(D.x['0x100b']),pw=resOf(D.x['0x100c']),di=R.di,eth=R.eth,wf=R.wf,ps=R.ps,cu=R.cu,p=ps.printer||{};
  const F=findings(D).filter(f=>f.s==='bad'||f.s==='warn'||f.s==='ok');const probs=F.filter(f=>f.s!=='ok');
  let h='<div id="pdfbox"></div>';
  h+=probs.length?`<div class="callout warn"><b>${probs.length} thing${probs.length>1?'s':''} worth a look</b><ul>${probs.map(f=>`<li>${esc(f.t)}${f.d?' &mdash; '+esc(f.d):''}</li>`).join('')}</ul></div>`:'<div class="callout ok"><b>No problems found.</b></div>';
  h+=tileHtml(D.tiles)+'<h2></h2><div class="cards">';
  h+=`<div class="card"><h3>Printer</h3>${li('Model',id.model||di.model)}${li('Serial number',id.sn||di.sn)}${li('Firmware',di.fw_ver,di.app0_ver?'application '+di.app0_ver:'')}${li('Hardware',di.hw_ver)}${li('Paper width',pw.type===1?'80 mm':(pw.type===0?'58 mm':'-'))}${li('Bluetooth',di.bt_name,di.bt_mac)}</div>`;
  const dh=eth.dhcp||{},pf=cidr(dh.netmask);
  h+=`<div class="card"><h3>Network</h3>${li('Wired address',dh.ipaddr,dh.netmask?(pf!==null?'mask '+dh.netmask+' (/'+pf+')':dh.netmask):'')}${li('Address type',eth.static&&eth.static.ipaddr?'Fixed':'From the router (DHCP)')}${li('Wired MAC',eth.mac)}${li('Wi-Fi',wf.ssid?wf.ssid:'Not set up',wf.mac)}</div>`;
  const hd=DPI_H[p.print_horizontal_accuracy],vd=DPI_V[p.print_vertical_accuracy],cs=ps.default_charset||{};
  h+=`<div class="card"><h3>Print setup</h3>${li('Density',p.density,'range 70-130, middle 100')}${li('Resolution',hd&&vd?hd+' x '+vd+' dpi':'Not reported by this printer',hd===203&&vd===203?'standard':'')}${li('A 10 mm feed is',vd?Math.round(10/25.4*vd)+' units':'-','at '+(vd||'?')+' dpi vertical')}${li('Paper width mode',({0:'Keep width',1:'Adaptive',2:'Force 58 mm'})[p.paper_adaptive])}${li('Text encoding',cs['utf-8']?'UTF-8':(cs.cjk?'CJK':'Codepage '+cs.codepage))}</div>`;
  h+=`<div class="card"><h3>Cutter and logos</h3>${cu.cover_cutting===undefined?li('Cutter settings','Not available on this printer'):li('Cut when cover closes',onoff(cu.cover_cutting))+li('Cut at power-on',onoff(cu.electrify_cutting))+li('Paper-saving mode',onoff(cu.save_paper_pattern))+li('Auto logo on cut',onoff(cu.cutting_auto_logo))+li('Logos',(cu.top_logo&&cu.top_logo.type)||(cu.bottom_logo&&cu.bottom_logo.type)?'Stored':'None')}</div>`;
  const pts=(D.ports&&D.ports.ports)||[];
  h+=`<div class="card"><h3>Open ports</h3>${pts.length?pts.map(q=>li(q.name+' ('+q.port+')',q.open?'Open':'Closed',q.open&&q.note?q.note:'')).join(''):li('Port check',D.ports&&D.ports.error?D.ports.error:'-')}</div></div>`;
  h+='<p class="sub" style="margin-top:16px">See <a href="#config" style="color:var(--acc)">What can be changed</a> for which of these you can edit and what each change affects.</p>';
  ov.innerHTML=h;window.__D=D;const box=$('#pdfbox');
  if(pdf)await savePdf(D,box);else{box.innerHTML='<div class="callout info" style="display:flex;justify-content:space-between;align-items:center;gap:12px"><span>Want these results, with explanations, as a PDF?</span><button class="btn primary" id="svpdf">Save PDF report</button></div>';$('#svpdf').onclick=()=>savePdf(D,box)}}
 if(qs==='run')run(false);if(qs==='pdf')run(true)}
/* ---------- what can be changed ---------- */
function cfgList(R,filter){let h='';CFG.forEach(g=>{const items=g.items.filter(i=>filter==='all'||(filter==='yes'&&i.e==='yes')||(filter==='no'&&i.e!=='yes'));if(!items.length)return;
 h+=`<h2>${esc(g.g)}</h2><div class="card">`+items.map(i=>{let now='';if(R){try{const v=i.cur(R);now=(v===undefined||v===null||String(v).includes('undefined'))?'':String(v)}catch(e){now=''}}
  const eb=i.e==='yes'?'<span class="bdg yes">You can change it</span>':(i.e==='no'?'<span class="bdg no">Read-only</span>':'<span class="bdg nf">No setting found</span>');
  const rb=i.r?`<span class="bdg ${i.r}">${({low:'Low risk',med:'Medium risk',high:'High risk'})[i.r]}</span>`:'';
  return `<div class="cfg"><div><div class="n">${esc(i.n)}</div><div class="now">${R?(now?'Now: '+esc(now):''):'Now: reading...'}</div></div><div class="badges">${eb}${rb}</div><div class="eff"><b>${i.e==='yes'?'If you change it: ':'Why: '}</b>${esc(i.eff)}</div><div class="how">How: ${esc(i.how)}</div></div>`}).join('')+'</div>'});
 return h||'<div class="card muted">Nothing in this filter.</div>'}
async function vConfig(V,my){let filter='all',R=null;
 V.innerHTML='<div class="wrap">'+head('What can be changed','Which printer settings you can edit, which are fixed, and what a change would affect.')+
 '<div class="callout info"><b>This app only reads.</b> Changing anything means sending a save call yourself from Custom request, and the app asks you to confirm first. The printer\'s own web page always saves a whole block of settings at once. Sending just one field is untested and might reset the others. Whether a change needs a restart is not known: it was not tested. Whether your app\'s own ESC/POS commands can override any of these for a single print job was not tested either.</div>'+
 '<div class="chips" id="chips"></div><div id="list"></div></div>';
 const draw=()=>{$('#chips').innerHTML=[['all','Everything'],['yes','You can change'],['no','Fixed or not available']].map(([k,t])=>`<button class="chip ${filter===k?'on':''}" data-f="${k}">${t}</button>`).join('');$('#list').innerHTML=cfgList(R,filter)};
 $('#chips').onclick=e=>{const b=e.target.closest('[data-f]');if(b){filter=b.dataset.f;draw()}};draw();
 const en=await ensure();if(my!==rid)return;if(!en.ok){R={ps:{printer:{},default_charset:{}},cu:{top_logo:{},bottom_logo:{}},eth:{},wf:{},di:{},pw:{},bt:{},sc:{},lg:{},hw:{}};draw();return}
 const g=async(op)=>resOf(await callOp(op,1));
 const nR={ps:await g('0x1008'),cu:await g('0x1016'),eth:await g('0x1002'),wf:await g('0x1004'),di:await g('0x1006'),pw:await g('0x100c'),bt:await g('0x101c'),sc:await g('0x1023'),lg:await g('0x101e'),hw:await g('0x1027')};
 if(my!==rid)return;nR.ps.printer=nR.ps.printer||{};nR.ps.default_charset=nR.ps.default_charset||{};nR.cu.top_logo=nR.cu.top_logo||{};nR.cu.bottom_logo=nR.cu.bottom_logo||{};R=nR;draw()}
/* ---------- custom HTTP request ---------- */
function vHttp(V){const f=window.__fill&&window.__fill.kind==='http'?window.__fill.req:null;window.__fill=null;
 V.innerHTML='<div class="wrap">'+head('Custom request','Build any HTTP request to the printer. Read-only calls send straight away. Anything that could change the printer asks you to confirm.')+
 `<div class="card"><label class="f">Start from a read-only call<select id="tmpl"><option value="">Choose...</option>${Object.entries(OPS).map(([o,m])=>`<option value="${o}">${esc(m.t)} (${o})</option>`).join('')}</select></label>
 <div class="row"><select id="method"><option>POST</option><option>GET</option><option>PUT</option><option>DELETE</option></select><input id="path" class="grow" value="/cgi-bin/api.cgi?opcode=0x100b" spellcheck="false"><button class="btn primary" id="send">Send</button></div>
 <label class="f">Body<textarea id="body" rows="7" spellcheck="false"></textarea></label>
 <details class="more" style="margin:0 0 10px"><summary>Headers</summary><div class="in"><textarea id="headers" rows="3" spellcheck="false">{"Content-Type":"application/json"}</textarea></div></details>
 <label><input type="checkbox" id="usesess" style="padding:0"> Send login token (needed for most settings calls)</label></div><div id="cout"></div></div>`;
 const tpl=op=>JSON.stringify({params:[{opcode:op,param:{}}],timestamp:'{{now}}'},null,1).replace('"{{now}}"','{{now}}');
 $('#body').value=tpl('0x100b');$('#usesess').checked=false;
 if(f){$('#method').value=f.method;$('#path').value=f.path;$('#headers').value=JSON.stringify(f.headers);$('#body').value=f.rawBody||'';$('#usesess').checked=!!f.use_session}
 $('#tmpl').onchange=e=>{const o=e.target.value;if(!o)return;$('#method').value='POST';$('#path').value='/cgi-bin/api.cgi?opcode='+o;$('#body').value=tpl(o);$('#usesess').checked=!!OPS[o].login};
 $('#send').onclick=async()=>{let headers;try{headers=JSON.parse($('#headers').value||'{}')}catch(e){alert('Headers must be valid JSON');return}
  const raw=$('#body').value;const req={...cfg(),method:$('#method').value,path:$('#path').value,headers,body:raw?raw.replace(/\{\{now\}\}/g,Date.now()):null,rawBody:raw,use_session:$('#usesess').checked,timeout:15};
  $('#cout').innerHTML='<div class="card muted">Sending...</div>';
  if(req.use_session)await ensure();
  let r=await post('/api/http',req);
  if(r.needs_confirm){if(!confirm(r.needs_confirm)){$('#cout').innerHTML='<div class="card muted">Cancelled. Nothing was sent.</div>';return}req.confirmed=true;r=await post('/api/http',req)}
  hist.push({kind:'http',label:req.method+' '+(req.path.split('opcode=')[1]||req.path),req});navHtml();
  if(r.error){$('#cout').innerHTML=`<div class="callout bad"><b>No usable reply.</b><br>${esc(r.error)}</div>`;return}
  const m=/opcode=(0x[0-9a-fA-F]+)/.exec(req.path);
  $('#cout').innerHTML=resultHtml({req,r,j:parse(r.body)},m?m[1].toLowerCase():null)}}
/* ---------- dummy ticket ---------- */
function ticketLines(cols,title){const sep='-'.repeat(cols),two=(l,r)=>l+r.padStart(cols-l.length),d=new Date(),p=n=>String(n).padStart(2,'0');
 const now=d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());
 const t=(title||'DUMMY TICKET').replace(/[^\x20-\x7e]/g,'?').slice(0,Math.floor(cols/2))||'DUMMY TICKET';
 return [['c',1,1,t],['c',0,0,'TEST ONLY - NOT A REAL RECEIPT'],['l',0,0,sep],['l',0,0,'Ticket No : D-000123'],['l',0,0,'Date      : '+now],['l',0,0,'Counter   : 01'],['l',0,0,sep],
  ['l',0,0,two('Coffee x2','7.00')],['l',0,0,two('Sandwich x1','5.50')],['l',0,0,two('Water x1','1.00')],['l',0,0,sep],['l',0,0,two('Subtotal','13.50')],['l',0,0,two('Tax 10%','1.35')],
  ['l',1,1,'TOTAL     14.85'],['l',0,0,sep],['c',0,0,'Thank you!'],['c',0,0,'This ticket is for testing']]}
function ticketBytes(lines,cut){const b=[0x1b,0x40];for(const [a,bold,big,t] of lines){b.push(0x1b,0x61,a==='c'?1:0,0x1b,0x45,bold?1:0,0x1d,0x21,big?0x11:0);for(const ch of t)b.push(ch.charCodeAt(0)&0x7f);b.push(10)}
 b.push(0x1b,0x45,0,0x1d,0x21,0,0x1b,0x61,0,0x1b,0x64,3);if(cut)b.push(0x1d,0x56,0x42,0);return b}
const hexOf=b=>b.map(x=>x.toString(16).padStart(2,'0')).join(' ');
function vTicket(V){
 V.innerHTML='<div class="wrap">'+head('Dummy ticket','Build a short test ticket, preview it, and print it on the printer chosen at the top. Nothing is sent until you press Print and confirm.')+
 `<div class="tk"><div class="card"><label class="f">Title<input id="tkTitle" value="DUMMY TICKET" maxlength="24" spellcheck="false"></label>
  <label class="f">Characters per line<select id="tkCols"><option value="48">48 (80 mm paper)</option><option value="32">32 (58 mm paper)</option></select></label>
  <label><input type="checkbox" id="tkCut" checked style="padding:0"> Cut paper after printing</label>
  <div class="row" style="margin-top:16px"><button class="btn primary" id="tkPrint">Print on this printer...</button></div>
  <div class="row"><button class="btn" id="tkBin">Download .bin</button><button class="btn" id="tkHex">Copy hex</button></div>
  <p class="sub" id="tkNote"></p><div id="tkOut"></div>
  <p class="sub" style="font-size:12.5px">The preview assumes the printer fits this many characters per line. That was not measured on your printers, so a real print may wrap or space differently.</p></div>
  <div class="paperbox"><div class="paper" id="tkPaper"></div></div></div></div>`;
 const draw=()=>{const cols=+$('#tkCols').value,lines=ticketLines(cols,$('#tkTitle').value),bytes=ticketBytes(lines,$('#tkCut').checked);
  $('#tkPaper').style.width='calc('+cols+'ch + 28px)';
  $('#tkPaper').innerHTML=lines.map(l=>`<div style="text-align:${l[0]==='c'?'center':'left'};${l[1]?'font-weight:700;':''}${l[2]?'font-size:200%;line-height:1.1;':''}">${esc(l[3])||'&nbsp;'}</div>`).join('');
  $('#tkNote').textContent=bytes.length+' bytes. Printer: '+cfg().host+' (change it at the top).';window.__tk=bytes};
 ['tkTitle','tkCols','tkCut'].forEach(i=>$('#'+i).oninput=draw);$('#host').oninput=draw;draw();
 $('#tkHex').onclick=()=>{navigator.clipboard.writeText(hexOf(window.__tk));$('#tkHex').textContent='Copied';setTimeout(()=>$('#tkHex').textContent='Copy hex',1200)};
 $('#tkBin').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([new Uint8Array(window.__tk)]));a.download='dummy_ticket.bin';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)};
 $('#tkPrint').onclick=async()=>{const bytes=window.__tk,host=cfg().host;
  if(!confirm('This will PRINT a test ticket on '+host+' and use paper'+($('#tkCut').checked?' (it will also cut)':'')+'.\n\nContinue?'))return;
  $('#tkOut').innerHTML='<div class="callout info">Sending...</div>';
  const r=await post('/api/tcp',{...cfg(),port:tport(),hex:hexOf(bytes),wait_ms:500,confirmed:true});
  $('#tkOut').innerHTML=r.error?`<div class="callout bad"><b>Not sent.</b><br>${esc(r.error)}</div>`:`<div class="callout ok"><b>Sent ${bytes.length} bytes to ${esc(host)}.</b><br>The printer sends no reply to print data, so this does not prove it printed. Check the paper.</div>`}}
/* ---------- custom ESC/POS ---------- */
const TCP=[['10 04 01','Printer status'],['10 04 02','Offline cause'],['10 04 03','Error status'],['10 04 04','Paper status'],['1d 72 01','Paper sensor'],['1d 72 02','Drawer'],['1d 49 41','Firmware'],['1d 49 42','Maker'],['1d 49 43','Model'],['1d 49 44','Serial'],['1d 49 45','Encoding']];
const bit=(b,n)=>(b>>n)&1;
function decodeTcp(hex,bytes,ascii){const k=hex.replace(/\s+/g,'').toLowerCase();if(!bytes.length)return 'No reply. The command may not be supported, or the printer is busy.';const b=bytes[0];
 if(k==='100401')return (bit(b,3)?'Offline':'Online');
 if(k==='100402')return [bit(b,2)&&'Cover is open',bit(b,3)&&'Feed button pressed',bit(b,5)&&'Stopped: paper end',bit(b,6)&&'Error'].filter(Boolean).join(', ')||'Cover closed, no feed button, no paper-end stop, no error';
 if(k==='100403')return [bit(b,3)&&'Cutter/mechanical error',bit(b,5)&&'Unrecoverable error',bit(b,6)&&'Recoverable error'].filter(Boolean).join(', ')||'No errors';
 if(k==='100404')return bit(b,5)||bit(b,6)?'Paper is out':(bit(b,2)||bit(b,3)?'Paper is running low':'Paper OK');
 if(k==='1d7201')return (b&0x0c)?'Paper is out':((b&3)?'Paper is running low':'Paper OK');
 if(k==='1d7202')return 'Drawer connector reads '+(bit(b,0)?'high':'low')+' (not reliable on this printer)';
 if(/^1d49(41|42|43|44|45)$/.test(k))return ascii.replace(/^_/,'').replace(/\.$/,'');
 return 'Raw reply only. No built-in explanation for these bytes.'}
function vTcp(V){const f=window.__fill&&window.__fill.kind==='tcp'?window.__fill.req:null;window.__fill=null;
 V.innerHTML='<div class="wrap">'+head('Custom ESC/POS bytes','Talk to the printer on its raw print port. The preset chips only ask questions. Any other bytes could print, cut, feed or open the drawer, so the app asks first.')+
 `<div class="card"><div class="chips" id="pre">${TCP.map(t=>`<button class="chip" data-x="${t[0]}">${esc(t[1])}</button>`).join('')}</div>
 <div class="row"><input id="hex" class="grow" value="10 04 01" spellcheck="false" aria-label="Hex bytes"><button class="btn primary" id="send">Send</button></div></div><div id="tout"></div></div>`;
 if(f)$('#hex').value=f.hex;
 $('#pre').onclick=e=>{const b=e.target.closest('[data-x]');if(b){$('#hex').value=b.dataset.x;$('#send').click()}};
 $('#send').onclick=async()=>{const hex=$('#hex').value;$('#tout').innerHTML='<div class="card muted">Sending...</div>';
  const req={...cfg(),port:tport(),hex,wait_ms:700};let r=await post('/api/tcp',req);
  if(r.needs_confirm){if(!confirm(r.needs_confirm)){$('#tout').innerHTML='<div class="card muted">Cancelled. Nothing was sent.</div>';return}req.confirmed=true;r=await post('/api/tcp',req)}
  hist.push({kind:'tcp',label:'bytes '+hex,req:{hex}});navHtml();
  if(r.error){$('#tout').innerHTML=`<div class="callout bad"><b>No usable reply.</b><br>${esc(r.error)}</div>`;return}
  $('#tout').innerHTML=`<div class="card"><p class="big">${esc(decodeTcp(r.sent,r.bytes,r.ascii))}</p><span class="sub">${r.ms} ms</span></div><details class="more" open><summary>Raw bytes</summary><div class="in"><pre>sent:   ${esc(r.sent.replace(/(..)/g,'$1 ').trim())}\nreply:  ${esc(r.hex||'(none)')}\ntext:   ${esc(r.ascii||'')}</pre></div></details>`}}
render();
</script></body></html>
"""

def parse_args(argv):
    ap = argparse.ArgumentParser(
        prog="printer_postman.py",
        description="Printer Postman: local bridge and UI for testing Sunmi network printers.")
    ap.add_argument("port", nargs="?", type=int, default=DEFAULT_PORT,
                    help="port to listen on, 127.0.0.1 only (default %d)" % DEFAULT_PORT)
    ap.add_argument("--allow-origin", action="append", default=[], metavar="ORIGIN",
                    help="let pages from this website origin (e.g. https://user.github.io) "
                    "call the bridge. Repeatable. Also read from PRINTER_POSTMAN_ALLOW_ORIGINS "
                    "(comma separated). Default: none.")
    a = ap.parse_args(argv)
    env = [x for x in os.environ.get("PRINTER_POSTMAN_ALLOW_ORIGINS", "").split(",") if x.strip()]
    try:
        origins = {normalize_origin(o) for o in env + a.allow_origin}
    except ValueError as e:
        ap.error(str(e))
    return a.port, origins


if __name__ == "__main__":
    PORT, ALLOWED_ORIGINS = parse_args(sys.argv[1:])
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print("Printer Postman running at http://127.0.0.1:%d  (Ctrl+C to stop)" % PORT)
    if ALLOWED_ORIGINS:
        print("Websites allowed to use this bridge: " + ", ".join(sorted(ALLOWED_ORIGINS)))
        print("While it runs, pages from those sites can send requests to printers on your LAN.")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
