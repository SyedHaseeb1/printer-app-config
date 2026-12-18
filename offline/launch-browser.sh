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
# Usage:   offline/launch-browser.sh [--yes]
# Env:     BROWSER      browser to use (a Chromium-family command: chromium, google-chrome-stable, brave, ...)
#          PP_PROFILE   throwaway profile directory (default /tmp/printer-postman-profile)
# What the flag does and does not do: replies of http://PRINTER_IP are readable and the OPTIONS preflight
# (JSON POST, XSRF-TOKEN header) is skipped. It cannot set the forbidden Cookie header, and it cannot open raw TCP.
set -eu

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
  Opening : file://$page   (this file only)

  Web security is OFF in this browser window. Use it ONLY for Printer Postman.
  Do not open other websites, do not sign in anywhere, do not install extensions. Close it when done.

MSG
if [ "${1:-}" != "--yes" ] && [ -t 0 ]; then
  printf '  Continue? [y/N] ' >&2; read -r a; case "$a" in y|Y|yes) ;; *) echo "Cancelled." >&2; exit 1;; esac
fi

mkdir -p "$profile"
exec "$bin" \
  --user-data-dir="$profile" \
  --disable-web-security \
  --disable-site-isolation-trials \
  --no-first-run --no-default-browser-check \
  --disable-extensions --disable-sync \
  "file://$page"
