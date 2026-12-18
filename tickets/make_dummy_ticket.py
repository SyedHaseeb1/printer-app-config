#!/usr/bin/env python3
"""Builds a dummy 80 mm ticket as raw ESC/POS bytes plus an HTML preview of the same lines.
This script only writes files. It never talks to a printer."""
import datetime, html, os

COLS = 48  # 80 mm paper, font A: about 48 characters per line (typical, not measured on these printers)
HERE = os.path.dirname(os.path.abspath(__file__))
now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")

def two(left, right):
    return left + right.rjust(COLS - len(left))

SEP = "-" * COLS
# (align, bold, double_size, text)
lines = [
    ("c", True, True, "DUMMY TICKET"),
    ("c", False, False, "TEST ONLY - NOT A REAL RECEIPT"),
    ("l", False, False, SEP),
    ("l", False, False, "Ticket No : D-000123"),
    ("l", False, False, "Date      : " + now),
    ("l", False, False, "Counter   : 01"),
    ("l", False, False, SEP),
    ("l", False, False, two("Coffee x2", "7.00")),
    ("l", False, False, two("Sandwich x1", "5.50")),
    ("l", False, False, two("Water x1", "1.00")),
    ("l", False, False, SEP),
    ("l", False, False, two("Subtotal", "13.50")),
    ("l", False, False, two("Tax 10%", "1.35")),
    ("l", True, True, "TOTAL     14.85"),
    ("l", False, False, SEP),
    ("c", False, False, "Thank you!"),
    ("c", False, False, "This ticket is for printer testing"),
]

INIT, LF = b"\x1b\x40", b"\n"
ALIGN = {"l": b"\x1b\x61\x00", "c": b"\x1b\x61\x01"}
BOLD = {True: b"\x1b\x45\x01", False: b"\x1b\x45\x00"}
SIZE = {True: b"\x1d\x21\x11", False: b"\x1d\x21\x00"}   # double width + height / normal
FEED3 = b"\x1b\x64\x03"                                    # feed 3 lines
CUT = b"\x1d\x56\x42\x00"                                  # feed to cut position, partial cut

data = INIT
for align, bold, big, text in lines:
    data += ALIGN[align] + BOLD[bold] + SIZE[big] + text.encode("ascii") + LF
data += BOLD[False] + SIZE[False] + ALIGN["l"] + FEED3 + CUT

open(os.path.join(HERE, "dummy_ticket.bin"), "wb").write(data)
open(os.path.join(HERE, "dummy_ticket.hex.txt"), "w").write(" ".join("%02x" % b for b in data) + "\n")

rows = []
for align, bold, big, text in lines:
    st = "text-align:%s;" % ("center" if align == "c" else "left")
    if bold: st += "font-weight:700;"
    if big: st += "font-size:200%;line-height:1.1;"
    rows.append('<div style="%s">%s</div>' % (st, html.escape(text) or "&nbsp;"))
page = """<!DOCTYPE html><html><head><meta charset="utf-8"><title>Dummy ticket preview</title><style>
body{margin:0;background:#d9dde3;display:flex;justify-content:center;padding:24px 0;font-family:ui-monospace,Menlo,Consolas,monospace}
.paper{background:#fff;width:%dch;padding:18px 14px 26px;font-size:14px;line-height:1.35;color:#111;white-space:pre;box-shadow:0 2px 10px rgba(0,0,0,.25);
 clip-path:polygon(0 0,100%% 0,100%% calc(100%% - 8px),97%% 100%%,94%% calc(100%% - 8px),91%% 100%%,88%% calc(100%% - 8px),85%% 100%%,82%% calc(100%% - 8px),79%% 100%%,76%% calc(100%% - 8px),73%% 100%%,70%% calc(100%% - 8px),67%% 100%%,64%% calc(100%% - 8px),61%% 100%%,58%% calc(100%% - 8px),55%% 100%%,52%% calc(100%% - 8px),49%% 100%%,46%% calc(100%% - 8px),43%% 100%%,40%% calc(100%% - 8px),37%% 100%%,34%% calc(100%% - 8px),31%% 100%%,28%% calc(100%% - 8px),25%% 100%%,22%% calc(100%% - 8px),19%% 100%%,16%% calc(100%% - 8px),13%% 100%%,10%% calc(100%% - 8px),7%% 100%%,4%% calc(100%% - 8px),1%% 100%%,0 calc(100%% - 8px))}
</style></head><body><div class="paper">%s</div></body></html>""" % (COLS, "".join(rows))
open(os.path.join(HERE, "dummy_ticket_preview.html"), "w").write(page)
print("wrote %d bytes, %d lines" % (len(data), len(lines)))
