#!/usr/bin/env node
/**
 * Konwerter: aplikacja „Kolos …” (OZE, UE2 – ten sam silnik) → folder paczki giganauka3000.
 *
 * Użycie:
 *   node tools/convert_kolos_app.mjs <folder_aplikacji> <folder_wyjściowy> \
 *        --id pwr-w5-oze --title "Odnawialne źródła energii" [--course "PWr W5"] [--author "Oskar"] [--version 1.0.0]
 *   python3 tools/build_pack.py <folder_wyjściowy>
 *
 * Czyta js/data-*.js (PYTANIA, FISZKI, QUIZ, KOLEJNOSC, DLACZEGO, ZNAJDZ, OTWARTE),
 * nazwy działów z js/app.js (EFN) i kolory działów z index.html (--efN).
 * Notatki (HTML) zamienia na Markdown przez pandoc (brew install pandoc).
 *
 * Mapowanie:
 *   jednostka (PYTANIA)   → dział + notes/uN.md (na kolosa, kluczowe punkty, rozwinięcie)
 *   FISZKI                → flashcard
 *   QUIZ                  → mcq
 *   OTWARTE               → open (wzorzec + kluczowe punkty)
 *   KOLEJNOSC             → order
 *   ZNAJDZ („znajdź błąd”)→ mcq bez mieszania: „który krok jest błędny?”
 *   DLACZEGO              → flashcard z tagiem „dlaczego”
 * Laboratorium i konstruktor są interaktywne i nie mają odpowiednika w formacie paczki.
 *
 * Id pytań wynikają z jednostki i kolejności w pliku źródłowym (np. f-u3-07). Przy dopisywaniu
 * nowych fiszek dopisuj je na końcu jednostki, żeby nie przesunąć postępu nauki.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

// ------------------------------------------------------------------ argumenty
const args = process.argv.slice(2);
const pos = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
if (pos.length < 2 || !opt("id") || !opt("title")) {
  console.error("Użycie: node tools/convert_kolos_app.mjs <folder_aplikacji> <folder_wyjściowy> --id <id> --title <tytuł> [--course ..] [--author ..] [--version 1.0.0]");
  process.exit(2);
}
const [appDir, outDir] = pos.map((p) => path.resolve(p));

// ------------------------------------------------------------------ wczytanie danych aplikacji
const ctx = { window: {} };
vm.createContext(ctx);
const dataFiles = fs.readdirSync(path.join(appDir, "js")).filter((f) => /^data-.*\.js$/.test(f)).sort();
if (!dataFiles.length) throw new Error(`Brak plików js/data-*.js w ${appDir}`);
for (const f of dataFiles) {
  vm.runInContext(fs.readFileSync(path.join(appDir, "js", f), "utf8"), ctx, { filename: f, timeout: 2000 });
}
const W = ctx.window;
const PYTANIA = W.PYTANIA || [];
if (!PYTANIA.length) throw new Error("Brak window.PYTANIA – to nie wygląda na aplikację Kolos.");

const appJs = fs.readFileSync(path.join(appDir, "js", "app.js"), "utf8");
const efnMatch = appJs.match(/const EFN\s*=\s*(\{[^}]*\})/);
const EFN = efnMatch ? vm.runInNewContext(`(${efnMatch[1]})`) : {};
const indexHtml = fs.existsSync(path.join(appDir, "index.html")) ? fs.readFileSync(path.join(appDir, "index.html"), "utf8") : "";
const EFCOLOR = Object.fromEntries([...indexHtml.matchAll(/--ef(\d+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2].toLowerCase()]));

// ------------------------------------------------------------------ HTML → Markdown
function prepHtml(html) {
  return String(html)
    // wzory w ramce → cytat (w aplikacji wyróżniony blok)
    .replace(/<div class="eq">([\s\S]*?)<\/div>/g, "<blockquote><p>$1</p></blockquote>")
    .replace(/<p class="note">([\s\S]*?)<\/p>/g, "<blockquote><p><strong>Uwaga:</strong> $1</p></blockquote>")
    // kontenery tylko układu strony
    .replace(/<div class="(?:tw|two)">/g, "<div>")
    .replace(/<ol class="steps">/g, "<ol>")
    .replace(/<table class="t">/g, "<table>")
    .replace(/<p class="small[^"]*">/g, "<p>");
}
function toMarkdown(html, shift = 0) {
  const out = execFileSync("pandoc", ["-f", "html", "-t", "gfm", "--wrap=none", `--shift-heading-level-by=${shift}`], { input: prepHtml(html), encoding: "utf8" });
  return out.replace(/<\/?div>\n?/g, "").replace(/\n{3,}/g, "\n\n").trim();
}
const inline = (html) => toMarkdown(`<p>${html}</p>`);

// ------------------------------------------------------------------ budowa paczki
const units = [...PYTANIA].sort((a, b) => (a.ef - b.ef) || (a.id - b.id));
const unitById = Object.fromEntries(units.map((u) => [u.id, u]));
const sid = (unitId) => `u${unitId}`;
const pad = (n) => String(n).padStart(2, "0");

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, "notes"), { recursive: true });

const sections = units.map((u) => {
  const md = [
    `# ${u.title}`,
    "",
    "## Na kolosa",
    "",
    ...(u.tldr || []).map((t) => `- ${inline(t)}`),
    "",
    ...(u.keys?.length ? ["## Kluczowe punkty odpowiedzi", "", ...u.keys.map((k) => `- [ ] ${k}`), ""] : []),
    ...(u.body ? ["## Rozwinięcie", "", toMarkdown(u.body, -1), ""] : []),
    ...(u.src ? [`*Źródło: ${u.src}*`, ""] : []),
  ].join("\n");
  fs.writeFileSync(path.join(outDir, "notes", `${sid(u.id)}.md`), md);
  const s = { id: sid(u.id), title: u.short || u.title, notes: `notes/${sid(u.id)}.md` };
  if (u.ef) s.group = EFN[u.ef] ? `Dział ${u.ef}: ${EFN[u.ef]}` : `Dział ${u.ef}`;
  if (u.ef && EFCOLOR[u.ef]) s.color = EFCOLOR[u.ef];
  return s;
});

const items = [];
const counters = {};
const nextId = (prefix, unit) => {
  const k = `${prefix}-${unit}`;
  counters[k] = (counters[k] || 0) + 1;
  return `${prefix}-${sid(unit)}-${pad(counters[k])}`;
};
const checkUnit = (q, what) => {
  if (!unitById[q]) throw new Error(`${what}: nieznana jednostka ${q}`);
  return sid(q);
};

for (const u of units) {
  for (const f of (W.FISZKI || []).filter((x) => x.q === u.id)) {
    items.push({ id: nextId("f", u.id), section: checkUnit(f.q, "FISZKI"), type: "flashcard", front: f.f, back: f.b });
  }
  for (const [front, back] of (W.DLACZEGO || {})[u.id] || []) {
    items.push({ id: nextId("dl", u.id), section: sid(u.id), type: "flashcard", front, back, tags: ["dlaczego"] });
  }
  for (const z of (W.QUIZ || []).filter((x) => x.q === u.id)) {
    const it = { id: nextId("q", u.id), section: checkUnit(z.q, "QUIZ"), type: "mcq", q: z.t, options: z.o, correct: [z.c] };
    if (z.e) it.explain = z.e;
    items.push(it);
  }
  for (const k of (W.KOLEJNOSC || []).filter((x) => x.q === u.id)) {
    items.push({ id: `kol-${k.id}`, section: checkUnit(k.q, "KOLEJNOSC"), type: "order", q: `Ułóż w kolejności: ${k.title}`, steps: k.steps, tags: ["kolejność"] });
  }
  for (const z of (W.ZNAJDZ || []).filter((x) => x.q === u.id)) {
    items.push({
      id: nextId("zb", u.id), section: checkUnit(z.q, "ZNAJDZ"), type: "mcq",
      q: `**${z.title}** – który krok jest błędny?`, options: z.steps, correct: [z.bad], shuffle: false,
      explain: z.why, tags: ["znajdź błąd"],
    });
  }
  for (const o of (W.OTWARTE || []).filter((x) => x.q === u.id)) {
    items.push({
      id: `otw-${o.id}`, section: checkUnit(o.q, "OTWARTE"), type: "open", q: o.t,
      answer: (Array.isArray(o.m) ? o.m : [o.m]).join("\n\n"), keywords: o.k || [], difficulty: 3,
    });
  }
}

const today = new Date().toISOString().slice(0, 10);
const pack = {
  format: "giganauka/1",
  meta: {
    id: opt("id"),
    title: opt("title"),
    ...(opt("course") ? { course: opt("course") } : {}),
    ...(opt("author") ? { author: opt("author") } : {}),
    version: opt("version", "1.0.0"),
    language: "pl",
    description: `${units.length} zagadnień, przeniesione z aplikacji „${path.basename(appDir)}”.`,
    created: today,
    updated: today,
    source: "Konwersja aplikacji Kolos (convert_kolos_app.mjs). Treści ogólne – porównaj z wykładem.",
  },
  exam: {
    questions: 20,
    timeMinutes: 40,
    grading: [
      { minPercent: 0, grade: "2.0" },
      { minPercent: 50, grade: "3.0" },
      { minPercent: 60, grade: "3.5" },
      { minPercent: 70, grade: "4.0" },
      { minPercent: 80, grade: "4.5" },
      { minPercent: 90, grade: "5.0" },
      { minPercent: 97, grade: "5.5" },
    ],
  },
  sections,
  items,
};
fs.writeFileSync(path.join(outDir, "pack.json"), JSON.stringify(pack, null, 2) + "\n");

const byType = items.reduce((a, it) => ((a[it.type] = (a[it.type] || 0) + 1), a), {});
console.log(`Zapisano ${outDir}: ${sections.length} działów, ${items.length} pytań`, byType);
