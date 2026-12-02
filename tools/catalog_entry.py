#!/usr/bin/env python3
"""Prints a catalog entry (index.json of NaukaPWR/giganauka-paczki) for a .gnpack file.

Usage:
    python3 tools/catalog_entry.py dist/pwr-w5-oze-1.0.0.gnpack            # one entry
    python3 tools/catalog_entry.py dist/pwr-w5-oze-1.0.0.gnpack --index    # whole index.json with this entry

The release tag is <id>-v<version> and the asset name is the file name; upload the file with
exactly that name as an asset of a release with that tag.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import zipfile
from datetime import date
from pathlib import Path

FORMAT = "giganauka-katalog/1"


def entry_for(path: Path) -> dict:
    with zipfile.ZipFile(path) as z:
        meta = json.loads(z.read("pack.json"))["meta"]
    data = path.read_bytes()
    e = {
        "id": meta["id"],
        "title": meta["title"],
        "version": meta["version"],
        "size": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "release": f"{meta['id']}-v{meta['version']}",
        "asset": path.name,
        "updated": date.today().isoformat(),
    }
    for key in ("course", "description"):
        if meta.get(key):
            e[key] = meta[key]
    return e


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pack", type=Path)
    ap.add_argument("--index", action="store_true", help="print a whole index.json with this entry")
    args = ap.parse_args()
    if not args.pack.name.endswith(".gnpack"):
        sys.exit("To nie jest plik .gnpack")
    e = entry_for(args.pack)
    out = {"format": FORMAT, "packs": [e]} if args.index else e
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
