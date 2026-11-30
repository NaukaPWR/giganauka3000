#!/usr/bin/env python3
"""Pakuje folder paczki do pliku .gnpack (po walidacji).

Użycie:
    python3 tools/build_pack.py examples/demo                # → dist/<id>-<wersja>.gnpack
    python3 tools/build_pack.py folder -o moja.gnpack

Archiwum jest deterministyczne (stała kolejność i daty plików), więc ta sama treść
daje identyczny plik – łatwo sprawdzić, czy paczka się zmieniła.
"""
from __future__ import annotations

import argparse
import json
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from validate_pack import validate  # noqa: E402

FIXED_DATE = (2020, 1, 1, 0, 0, 0)
STORED_EXT = {".png", ".jpg", ".jpeg", ".webp", ".gif"}  # już skompresowane


def build(folder: Path, out: Path | None) -> Path:
    rep = validate(folder)
    for w in rep.warnings:
        print(f"UWAGA  {w}")
    if not rep.ok:
        for e in rep.errors:
            print(f"BŁĄD   {e}")
        raise SystemExit(f"Paczka ma błędy ({len(rep.errors)}) – nie pakuję.")

    meta = json.loads((folder / "pack.json").read_text(encoding="utf-8"))["meta"]
    if out is None:
        out = Path("dist") / f"{meta['id']}-{meta['version']}.gnpack"
    out.parent.mkdir(parents=True, exist_ok=True)

    files = sorted(
        p for p in folder.rglob("*")
        if p.is_file() and not any(part.startswith(".") for part in p.relative_to(folder).parts)
    )
    with zipfile.ZipFile(out, "w") as zf:
        for p in files:
            rel = p.relative_to(folder).as_posix()
            info = zipfile.ZipInfo(rel, date_time=FIXED_DATE)
            info.compress_type = zipfile.ZIP_STORED if p.suffix.lower() in STORED_EXT else zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, p.read_bytes())

    check = validate(out)
    if not check.ok:
        raise SystemExit("Spakowana paczka nie przechodzi walidacji – zgłoś błąd narzędzia.")
    s = check.stats
    print(f"Zapisano {out} – {s['items']} pytań w {s['sections']} działach, {out.stat().st_size / 1024:.0f} KB")
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Budowanie paczki .gnpack")
    ap.add_argument("folder", type=Path)
    ap.add_argument("-o", "--out", type=Path)
    args = ap.parse_args(argv)
    build(args.folder, args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
