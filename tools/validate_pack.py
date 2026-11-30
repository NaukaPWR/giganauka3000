#!/usr/bin/env python3
"""Walidator paczek giganauka3000 (.gnpack lub folder z pack.json).

Użycie:
    python3 tools/validate_pack.py sciezka/do/paczki.gnpack
    python3 tools/validate_pack.py sciezka/do/folderu
    python3 tools/validate_pack.py paczka.gnpack --json     # wynik dla maszyn

Kod wyjścia: 0 = OK (mogą być ostrzeżenia), 1 = błędy, 2 = nie da się odczytać paczki.
Wymaga: pip install jsonschema
"""
from __future__ import annotations

import argparse
import json
import math
import random
import re
import sys
import zipfile
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath

try:
    from jsonschema import Draft202012Validator
except ImportError:  # pragma: no cover
    sys.exit("Brak biblioteki jsonschema: pip install jsonschema")

ROOT = Path(__file__).resolve().parent.parent
SCHEMA_PATH = ROOT / "schema" / "pack.schema.json"
SYMBOLS_PATH = ROOT / "schema" / "symbols.json"

MAX_PACK_BYTES_WARN = 200 * 1024 * 1024
DEFAULT_EXAM_TYPES = {"mcq", "open", "formula", "numeric", "order", "hotspot", "fill_schematic"}
MD_IMAGE_RE = re.compile(r"!\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)|<img[^>]+src=[\"']([^\"']+)[\"']")


@dataclass
class Report:
    unreadable: bool = False
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    stats: dict = field(default_factory=dict)

    def err(self, where: str, msg: str) -> None:
        self.errors.append(f"{where}: {msg}" if where else msg)

    def warn(self, where: str, msg: str) -> None:
        self.warnings.append(f"{where}: {msg}" if where else msg)

    @property
    def ok(self) -> bool:
        return not self.errors


# --------------------------------------------------------------------------- source

class PackSource:
    """Jednolity dostęp do plików paczki: ZIP albo folder."""

    def __init__(self, path: Path):
        self.path = path
        self.is_zip = path.is_file()
        if self.is_zip:
            self.zf = zipfile.ZipFile(path)
            self.names = {n for n in self.zf.namelist() if not n.endswith("/")}
        elif path.is_dir():
            self.names = {
                p.relative_to(path).as_posix()
                for p in path.rglob("*")
                if p.is_file() and not any(part.startswith(".") for part in p.relative_to(path).parts)
            }
        else:
            raise FileNotFoundError(path)

    def exists(self, rel: str) -> bool:
        return rel in self.names

    def read_bytes(self, rel: str) -> bytes:
        if self.is_zip:
            return self.zf.read(rel)
        return (self.path / rel).read_bytes()

    def size(self, rel: str) -> int:
        if self.is_zip:
            return self.zf.getinfo(rel).file_size
        return (self.path / rel).stat().st_size


# --------------------------------------------------------------------------- formula check

_FUNCS = {
    "sqrt": math.sqrt, "exp": math.exp, "log": math.log, "ln": math.log, "log10": math.log10,
    "sin": math.sin, "cos": math.cos, "tan": math.tan, "asin": math.asin, "acos": math.acos,
    "atan": math.atan, "sinh": math.sinh, "cosh": math.cosh, "tanh": math.tanh, "abs": abs,
    "pi": math.pi, "e": math.e,
}
_IDENT_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


def check_formula(expr: str, variables: dict) -> str | None:
    """Zgrubne sprawdzenie wyrażenia (składnia zbliżona do math.js). Zwraca opis problemu albo None."""
    if re.search(r"[^A-Za-z0-9_+\-*/^().,\s]", expr):
        return "wyrażenie zawiera niedozwolone znaki"
    unknown = {n for n in _IDENT_RE.findall(expr) if n not in variables and n not in _FUNCS}
    if unknown:
        return f"nieznane symbole: {', '.join(sorted(unknown))} (dodaj je do variables)"
    py = expr.replace("^", "**")
    rng = random.Random(1)
    finite = 0
    for _ in range(20):
        env = {name: rng.uniform(lo, hi) for name, (lo, hi) in variables.items()}
        try:
            val = eval(py, {"__builtins__": {}}, {**_FUNCS, **env})  # noqa: S307 - tylko liczby i funkcje math
        except ZeroDivisionError:
            continue
        except Exception as exc:  # noqa: BLE001
            return f"nie da się obliczyć ({exc.__class__.__name__}: {exc})"
        if isinstance(val, (int, float)) and math.isfinite(val):
            finite += 1
    if finite < 10:
        return "dla większości losowych wartości wynik nie jest skończoną liczbą (sprawdź zakresy zmiennych)"
    return None


# --------------------------------------------------------------------------- validation

def _fmt_path(err) -> str:
    parts = []
    for p in err.absolute_path:
        parts.append(f"[{p}]" if isinstance(p, int) else f".{p}")
    return "pack.json" + "".join(parts)


def _best_schema_errors(validator, data):
    """Dla oneOf pokazuje najtrafniejsze błędy zamiast ogólnego 'is not valid under any of the given schemas'."""
    out = []
    item_types = set(validator.schema["$defs"]["itemType"]["enum"])
    for e in sorted(validator.iter_errors(data), key=lambda e: list(e.absolute_path)):
        if (e.validator == "unevaluatedProperties" and isinstance(e.instance, dict)
                and e.instance.get("type") not in item_types):
            continue  # skutek nieznanego typu, zgłoszonego osobno
        if e.validator == "oneOf" and e.context:
            # wybierz gałąź z tym samym 'type' co pytanie
            item_type = e.instance.get("type") if isinstance(e.instance, dict) else None
            branch = [c for c in e.context if item_type and f"/{item_type}" in "/".join(map(str, c.schema_path))]
            if not branch:
                continue  # nieznany typ – zgłasza go już reguła enum w polach wspólnych
            chosen = [c for c in branch if c.validator != "const"] or branch
            for c in chosen:
                out.append((_fmt_path(c), c.message))
        else:
            out.append((_fmt_path(e), e.message))
    return out


def validate(path: Path) -> Report:
    rep = Report()
    try:
        src = PackSource(path)
    except (FileNotFoundError, zipfile.BadZipFile) as exc:
        rep.err("", f"nie można otworzyć paczki: {exc}")
        rep.unreadable = True
        return rep

    # --- bezpieczeństwo ZIP
    if src.is_zip:
        for n in src.names:
            pp = PurePosixPath(n)
            if pp.is_absolute() or ".." in pp.parts or "\\" in n:
                rep.err(n, "niebezpieczna ścieżka w archiwum")
        total = sum(src.size(n) for n in src.names)
        rep.stats["bytes"] = total
        if total > MAX_PACK_BYTES_WARN:
            rep.warn("", f"paczka ma {total / 1e6:.0f} MB po rozpakowaniu – rozważ kompresję obrazków")

    if not src.exists("pack.json"):
        rep.err("", "brak pliku pack.json w katalogu głównym paczki")
        rep.unreadable = True
        return rep
    try:
        data = json.loads(src.read_bytes("pack.json").decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        rep.err("pack.json", f"niepoprawny JSON/UTF-8: {exc}")
        rep.unreadable = True
        return rep

    # --- schemat
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    validator = Draft202012Validator(schema, format_checker=Draft202012Validator.FORMAT_CHECKER)
    for where, msg in _best_schema_errors(validator, data):
        rep.err(where, msg)
    if rep.errors:
        # dalsze kontrole zakładają poprawną strukturę
        return rep

    builtin_symbols = set(json.loads(SYMBOLS_PATH.read_text(encoding="utf-8"))["symbols"])
    pack_symbols = set(data.get("symbols", {}))
    referenced: set[str] = set()

    def need_file(where: str, rel: str) -> None:
        referenced.add(rel)
        if not src.exists(rel):
            rep.err(where, f"brak pliku '{rel}' w paczce")

    meta = data["meta"]
    if "cover" in meta:
        need_file("meta.cover", meta["cover"])

    # --- działy
    section_ids: set[str] = set()
    for i, s in enumerate(data["sections"]):
        w = f"sections[{i}] ({s['id']})"
        if s["id"] in section_ids:
            rep.err(w, "powtórzone id działu")
        section_ids.add(s["id"])
        if "notes" in s:
            need_file(w + ".notes", s["notes"])
            if src.exists(s["notes"]):
                try:
                    md = src.read_bytes(s["notes"]).decode("utf-8")
                except UnicodeDecodeError:
                    rep.err(s["notes"], "plik notatek nie jest w UTF-8")
                    md = ""
                for m in MD_IMAGE_RE.finditer(md):
                    ref = m.group(1) or m.group(2)
                    if re.match(r"^[a-z]+:", ref):
                        rep.warn(s["notes"], f"zewnętrzny obrazek '{ref}' nie zadziała offline")
                        continue
                    need_file(s["notes"], ref)

    for sym_id, sym in data.get("symbols", {}).items():
        need_file(f"symbols.{sym_id}", sym["image"])
        if sym_id in builtin_symbols:
            rep.warn(f"symbols.{sym_id}", "nadpisuje wbudowany symbol")

    # --- pytania
    item_ids: set[str] = set()
    per_type: dict[str, int] = {}
    per_section: dict[str, int] = {}
    exam_types = set(data.get("exam", {}).get("types", DEFAULT_EXAM_TYPES))
    exam_eligible = 0

    for i, it in enumerate(data["items"]):
        w = f"items[{i}] ({it['id']})"
        t = it["type"]
        per_type[t] = per_type.get(t, 0) + 1
        per_section[it["section"]] = per_section.get(it["section"], 0) + 1
        if it["id"] in item_ids:
            rep.err(w, "powtórzone id pytania (postęp nauki byłby pomieszany)")
        item_ids.add(it["id"])
        if it["section"] not in section_ids:
            rep.err(w, f"nieznany dział '{it['section']}'")
        if it.get("exam", True) and t in exam_types:
            exam_eligible += 1
        if "image" in it:
            need_file(w + ".image", it["image"])

        if t == "mcq":
            n = len(it["options"])
            bad = [c for c in it["correct"] if c >= n]
            if bad:
                rep.err(w, f"correct wskazuje nieistniejące opcje {bad} (opcji: {n})")
            if len(set(o.strip().lower() for o in it["options"])) != n:
                rep.warn(w, "powtórzone treści opcji")
            if len(it["correct"]) == n:
                rep.warn(w, "wszystkie opcje są poprawne")
        elif t == "formula":
            for name, (lo, hi) in it["variables"].items():
                if not lo < hi:
                    rep.err(w, f"zmienna {name}: zakres [{lo}, {hi}] jest pusty")
            problem = check_formula(it["answer"], it["variables"])
            if problem:
                rep.err(w, f"answer: {problem}")
        elif t == "order":
            if len(set(it["steps"])) != len(it["steps"]):
                rep.warn(w, "powtórzone kroki – są wymienne, aplikacja sprawdza kolejność po treści")
        elif t == "hotspot":
            if not any(r["correct"] for r in it["regions"]):
                rep.err(w, "żaden obszar nie jest oznaczony jako poprawny")
            for j, r in enumerate(it["regions"]):
                if r["shape"] == "rect" and (r["x"] + r["w"] > 1.0001 or r["y"] + r["h"] > 1.0001):
                    rep.err(w, f"regions[{j}] wychodzi poza obrazek")
        elif t == "fill_schematic":
            known = builtin_symbols | pack_symbols
            for p in it["palette"]:
                if p not in known:
                    rep.err(w, f"symbol '{p}' nie istnieje (ani wbudowany, ani w symbols paczki)")
            slot_ids = [s["id"] for s in it["slots"]]
            if len(set(slot_ids)) != len(slot_ids):
                rep.err(w, "powtórzone id luk")
            for s in it["slots"]:
                if s["answer"] not in it["palette"]:
                    rep.err(w, f"luka {s['id']}: odpowiedź '{s['answer']}' nie jest w palecie")
                if s["x"] + s["w"] > 1.0001 or s["y"] + s["h"] > 1.0001:
                    rep.err(w, f"luka {s['id']} wychodzi poza obrazek")
        elif t == "sketch":
            need_file(w + ".reference", it["reference"])
            if "background" in it:
                need_file(w + ".background", it["background"])

    for sid in section_ids - set(per_section):
        rep.warn(f"dział {sid}", "nie ma żadnych pytań")

    # --- symulacja kolosa
    exam = data.get("exam")
    if exam:
        g = exam["grading"]
        if g[0]["minPercent"] != 0:
            rep.err("exam.grading", "pierwszy próg musi mieć minPercent = 0")
        if any(b["minPercent"] <= a["minPercent"] for a, b in zip(g, g[1:])):
            rep.err("exam.grading", "progi muszą rosnąć")
        if exam["questions"] > exam_eligible:
            rep.warn("exam.questions", f"symulacja chce {exam['questions']} pytań, a kwalifikuje się tylko {exam_eligible}")
        for sid in exam.get("sectionWeights", {}):
            if sid not in section_ids:
                rep.err("exam.sectionWeights", f"nieznany dział '{sid}'")

    # --- nieużywane pliki
    for n in sorted(src.names - referenced - {"pack.json"}):
        if n.startswith(("assets/", "notes/")):
            rep.warn(n, "plik nie jest nigdzie używany")

    rep.stats.update({
        "id": meta["id"], "version": meta["version"], "title": meta["title"],
        "sections": len(section_ids), "items": len(data["items"]),
        "by_type": dict(sorted(per_type.items())), "exam_eligible": exam_eligible,
    })
    return rep


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Walidacja paczki giganauka3000")
    ap.add_argument("pack", type=Path, help="plik .gnpack albo folder z pack.json")
    ap.add_argument("--json", action="store_true", help="wynik w JSON")
    args = ap.parse_args(argv)

    rep = validate(args.pack)
    if args.json:
        print(json.dumps({"ok": rep.ok, "errors": rep.errors, "warnings": rep.warnings, "stats": rep.stats}, ensure_ascii=False, indent=2))
    else:
        s = rep.stats
        if "items" in s:
            types = ", ".join(f"{k}: {v}" for k, v in s["by_type"].items())
            print(f"{s['title']} ({s['id']} v{s['version']}) – działy: {s['sections']}, pytania: {s['items']} [{types}]")
        for e in rep.errors:
            print(f"BŁĄD   {e}")
        for w in rep.warnings:
            print(f"UWAGA  {w}")
        print("OK" if rep.ok else f"Błędów: {len(rep.errors)}", f"(ostrzeżeń: {len(rep.warnings)})")
    if rep.unreadable:
        return 2
    return 0 if rep.ok else 1


if __name__ == "__main__":
    sys.exit(main())
