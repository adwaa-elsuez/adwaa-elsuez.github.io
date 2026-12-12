#!/usr/bin/env python3
"""Stamp every stylesheet and script URL with a hash of that file's contents.

Each <link href="...style.css"> and <script src="...site.js"> reference gets
?v=<first 10 hex chars of the file's sha256>. A changed file therefore has a
new URL, so a browser or CDN cannot serve a stale copy. Run from the repo root.
"""
import hashlib
import os
import re
import sys

ASSETS = ["style.css", "site.js", "config.js", "defaults.js", "request.js", "admin.js"]
ROOT = os.path.dirname(os.path.abspath(__file__))
SKIP_DIRS = {".git", ".github", "node_modules"}


def digest(name):
    with open(os.path.join(ROOT, name), "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()[:10]


def main():
    stamps = {a: digest(a) for a in ASSETS if os.path.exists(os.path.join(ROOT, a))}
    changed = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for fn in filenames:
            if not fn.endswith(".html"):
                continue
            path = os.path.join(dirpath, fn)
            with open(path, encoding="utf-8") as fh:
                html = fh.read()
            new = html
            for asset, stamp in stamps.items():
                pattern = re.compile(
                    r'((?:href|src)="[^"]*?/?)' + re.escape(asset) + r'(?:\?[^"]*)?(")'
                )
                new = pattern.sub(
                    lambda m, a=asset, s=stamp: m.group(1) + a + "?v=" + s + m.group(2), new
                )
            if new != html:
                with open(path, "w", encoding="utf-8") as fh:
                    fh.write(new)
                changed.append(os.path.relpath(path, ROOT))
    for name, stamp in sorted(stamps.items()):
        print("%s v=%s" % (name, stamp))
    print("%d html file(s) updated" % len(changed))
    return 0


if __name__ == "__main__":
    sys.exit(main())
