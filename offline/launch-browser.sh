#!/usr/bin/env bash
# OPTIONAL helper: open offline/printer-postman.html in a Chromium-family browser that is allowed to
# READ replies from a printer that sends no CORS headers.
#
#   ################################################################################
#   #  WARNING. This starts the browser with web security TURNED OFF            #
#   #  (--disable-web-security --disable-site-isolation-trials).                #
#   #  In that window any page can read any other site's data.                  #
#   #  It runs in a THROWAWAY profile, and opens ONLY the local Printer Postman   #
#   #  file. Use that window for this tool and nothing else: no other websites,  #
#   #  no logins, no extensions. Close it when you are done.                    #
#   ################################################################################
#
# Usage:   offline/launch-browser.sh [--yes] [--file]
#          --yes   do not ask for confirmation
#          --file  open printer-postman.html as a file:// page instead (see below)
#
# By default the app is opened as a data: URL (the page, gzipped and base64-encoded, is built on the fly with gzip and
# base64; nothing is served and no file is written). Reason: with web security off, Chrome lets a data: page reach into a
# window it opens at the printer's address, but never a file:// page. That window ("session window") is what makes the printer's
# Cookie + XSRF-TOKEN login work from a page. A data: page has no localStorage, so settings are not remembered between runs.
# Env:     BROWSER      browser to use (a Chromium-family command: chromium, google-chrome-stable, brave, ...)
#          PP_PROFILE   throwaway profile directory (default /tmp/printer-postman-profile)
# What the flag does and does not do: replies of http://PRINTER_IP are readable and the OPTIONS preflight
# (JSON POST, XSRF-TOKEN header) is skipped. A page still cannot set the forbidden Cookie header or open raw TCP; reads
# that need login go through the session window instead (see docs/js/session.js and the README).
set -eu

yes=0; usefile=0
for a in "$@"; do case "$a" in --yes) yes=1;; --file) usefile=1;; *) echo "Unknown option $a. Usage: $0 [--yes] [--file]" >&2; exit 1;; esac; done
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
page="$here/printer-postman.html"
profile="${PP_PROFILE:-/tmp/printer-postman-profile}"
[ -f "$page" ] || { echo "Missing $page. Build it first: node tools/build-offline.mjs" >&2; exit 1; }

# Never point this at a real browser profile.
case "$profile" in
  *printer-postman*) ;;
  *) echo "Refusing profile directory '$profile': its name must contain 'printer-postman' so a real profile is never used." >&2; exit 1;;
esac
case "$profile" in "$HOME"|"$HOME"/|"$HOME/.config"*|"$HOME/.mozilla"*|"$HOME/Library"*) echo "Refusing '$profile': looks like a real profile location." >&2; exit 1;; esac

# Find a Chromium-family browser. Firefox and Safari have no equivalent switch and are not supported here.
bin=""
for c in "${BROWSER:-}" chromium chromium-browser google-chrome-stable google-chrome brave brave-browser microsoft-edge microsoft-edge-stable; do
  [ -n "$c" ] || continue
  # BROWSER may be a command name or a path; ignore anything with arguments or a non-Chromium name.
  case "$c" in *" "*) continue;; esac
  if command -v "$c" >/dev/null 2>&1; then
    case "$(basename "$c")" in
      chromium*|google-chrome*|chrome*|brave*|microsoft-edge*|msedge*) bin="$(command -v "$c")"; break;;
    esac
  fi
done
[ -n "$bin" ] || { echo "No Chromium-family browser found (looked for chromium, google-chrome, brave, edge). Set BROWSER=/path/to/it." >&2; exit 1; }

cat >&2 <<MSG

  !!  PRINTER POSTMAN OFFLINE LAUNCHER  !!
  Starting: $bin
  Profile : $profile   (throwaway; delete it any time)
  Opening : the local Printer Postman page only ($page)

  Web security is OFF in this browser window. Use it ONLY for Printer Postman.
  Do not open other websites, do not sign in anywhere, do not install extensions. Close it when done.

MSG
if [ "$yes" != 1 ] && [ -t 0 ]; then
  printf '  Continue? [y/N] ' >&2; read -r a; case "$a" in y|Y|yes) ;; *) echo "Cancelled." >&2; exit 1;; esac
fi

mkdir -p "$profile"
if [ "$usefile" = 1 ]; then
  url="file://$page"
else
  # data: URL = tiny bootstrap page + the gzipped, base64-encoded app. Needs gzip and base64 (standard tools).
  payload="$(gzip -9 -n -c "$page" | base64 | tr -d '\n')"
  boot='<!doctype html><meta charset="utf-8"><title>Printer Postman</title><body>Starting...<script>(async()=>{const b=atob("'"$payload"'");const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);const t=await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text();location.replace(URL.createObjectURL(new Blob([t],{type:"text/html"})))})()</script>'
  url="data:text/html;charset=utf-8,$(printf '%s' "$boot" | sed -e 's/%/%25/g' -e 's/#/%23/g' -e 's/</%3C/g' -e 's/>/%3E/g' -e 's/"/%22/g' -e 's/ /%20/g')"
fi
exec "$bin" \
  --user-data-dir="$profile" \
  --disable-web-security \
  --disable-site-isolation-trials \
  --no-first-run --no-default-browser-check \
  --disable-extensions --disable-sync \
  "$url"
