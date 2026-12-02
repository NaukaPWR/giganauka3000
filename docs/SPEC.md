# giganauka3000 — specyfikacja v0.4

Desktopowa aplikacja do nauki na kolokwia i egzaminy (Windows + macOS, standalone).
Aplikacja to sama „powłoka”. Materiał do nauki wgrywa się jako **paczki** (`.gnpack`).

Status: zatwierdzone założenia, format paczki v1 · 30.11.2026

---

## 1. Założenia (ustalone)

| Obszar | Decyzja |
|---|---|
| Platformy | Windows + macOS, instalatory do pobrania, działa offline |
| Technologia | **Tauri 2** (Rust) + interfejs w TypeScript (React + Vite) |
| Odbiorcy | Oskar + znajomi z roku (zamknięta grupa) |
| Język interfejsu | **tylko polski** (teksty w jednym pliku, EN można dodać później) |
| Typy pytań | ABCD (jedno-/wielokrotny), fiszki, otwarte z wzorcem, wzór, liczbowe, ułóż w kolejności |
| Schematy | uzupełnij schemat, wskaż na obrazku, szkic + nakładka wzorca |
| Zawartość paczki | tekst (Markdown), wzory LaTeX, obrazki (także slajdy), notatki/teoria |
| Tryby nauki | powtórki w czasie (Leitner), symulacja kolosa, czytanie notatek |
| Dzielenie paczek | plik `.gnpack` (podwójny klik) **oraz** katalog paczek w aplikacji |
| Repo kodu aplikacji | **publiczne**, sam kod, zero materiałów |
| Repo paczek | **prywatne**, dostęp przez logowanie GitHubem |
| Edytor | pełny edytor paczek w aplikacji (łącznie ze schematami) |
| Postęp | tylko lokalnie + eksport/import do pliku |
| Wygląd | grywalizacja: XP, poziomy, serie dni, odznaki |
| Termin | bez pośpiechu, etapami |

## 2. Architektura

```
┌─────────────────────── giganauka3000 (Tauri) ───────────────────────┐
│  UI (React/TS)                                                      │
│   ├─ Biblioteka paczek   ├─ Tryby nauki    ├─ Edytor paczek         │
│   ├─ Silnik pytań (renderery typów, sprawdzanie)                    │
│   └─ Grywalizacja / statystyki                                      │
│  Rdzeń (Rust)                                                       │
│   ├─ Import/eksport .gnpack (zip), walidacja schematu               │
│   ├─ Baza lokalna SQLite: postęp, Leitner, XP, historia             │
│   ├─ Skojarzenie plików .gnpack (podwójny klik)                     │
│   ├─ Logowanie GitHub (device flow), token w pęku kluczy systemu    │
│   └─ Katalog paczek (prywatne repo przez GitHub API) + auto-update  │
└─────────────────────────────────────────────────────────────────────┘
```

Biblioteki: KaTeX (wzory), markdown-it (notatki), math.js (równoważność wzorów),
zwykły `<canvas>` (szkic), SQLite w rdzeniu Rust (`rusqlite`, plik `study.db`), `keyring` (token).

## 3. Format paczki `.gnpack`

Archiwum ZIP:

```
oze-2026.gnpack
├─ pack.json          ← metadane, działy, pytania
├─ notes/             ← teoria działów (Markdown + LaTeX)
│   └─ pv.md
└─ assets/            ← obrazki (png/jpg/svg), slajdy
    └─ falownik-schemat.png
```

### `pack.json` (szkic)

```json
{
  "format": "giganauka/1",
  "meta": {
    "id": "pwr-w5-oze-2026",
    "title": "Odnawialne źródła energii",
    "course": "PWr W5",
    "author": "Oskar",
    "version": "1.0.0",
    "language": "pl",
    "description": "Kolokwium 1: PV, wiatr, magazyny"
  },
  "exam": {
    "questions": 25,
    "timeMinutes": 40,
    "grading": [
      { "minPercent": 0,  "grade": "2.0" },
      { "minPercent": 50, "grade": "3.0" },
      { "minPercent": 60, "grade": "3.5" },
      { "minPercent": 70, "grade": "4.0" },
      { "minPercent": 80, "grade": "4.5" },
      { "minPercent": 90, "grade": "5.0" },
      { "minPercent": 97, "grade": "5.5" }
    ]
  },
  "sections": [
    { "id": "pv", "title": "Fotowoltaika", "notes": "notes/pv.md" }
  ],
  "items": []
}
```

Wszystkie teksty (`q`, `explain`, opcje) to Markdown z LaTeX-em (`$...$`, `$$...$$`).
Współrzędne na obrazkach są **znormalizowane 0–1**, więc nie zależą od rozdzielczości.

### Pola wspólne każdego pytania

`id` (unikalne, stałe, bo postęp jest do niego przypięty), `section`, `type`, `q`,
opcjonalnie `image`, `explain`, `tags`, `difficulty` (1–3), `exam` (bool: czy może trafić do symulacji).

### Typy pytań

| `type` | Pola specyficzne | Sprawdzanie |
|---|---|---|
| `mcq` | `options[]`, `correct[]` (indeksy), `shuffle` | auto; >1 poprawna → wielokrotny wybór |
| `flashcard` | `front`, `back` | samoocena: umiem / prawie / nie umiem |
| `open` | `answer`, `keywords[]` | samoocena + podświetlenie słów kluczowych znalezionych w odpowiedzi |
| `formula` | `answer` (wyrażenie), `variables` (zakresy), `display` (LaTeX) | auto: równoważność przez podstawienie losowych wartości |
| `numeric` | `answer`, `unit`, `tolerance` (względna, np. 0.02), opcj. `absTolerance`, `solution` | auto |
| `order` | `steps[]` w poprawnej kolejności (aplikacja miesza) | auto: porównanie po treści kroków (identyczne kroki są wymienne) |
| `hotspot` | `image`, `regions[]` (rect/circle/polygon, `correct`) | auto: trafienie kliknięciem w obszar |
| `fill_schematic` | `image`, `palette[]`, `slots[]` (`x,y,w,h,answer`, opcj. `vertical`) | auto: każda luka osobno; wszystkie dobrze = dobrze, co najmniej połowa = prawie, mniej = źle |
| `sketch` | `reference` (obrazek wzorca), opcj. `background`, `checklist[]` | rysujesz → nakładka wzorca (przezroczystość albo obok) → samoocena; na kolosie oceniany po oddaniu, jak `open` |

Przykłady:

```json
{ "id": "pv-012", "section": "pv", "type": "formula",
  "q": "Podaj wzór na moc czynną w układzie trójfazowym.",
  "answer": "sqrt(3)*U*I*cos(phi)",
  "variables": { "U": [100, 1000], "I": [1, 100], "phi": [0, 1.5] },
  "display": "P = \\sqrt{3}\\,U I \\cos\\varphi" }

{ "id": "pv-020", "section": "pv", "type": "fill_schematic",
  "q": "Uzupełnij schemat instalacji PV on-grid.",
  "image": "assets/pv-ongrid-luki.png",
  "palette": ["falownik", "licznik_dwukier", "zabezp_dc", "zabezp_ac", "spd"],
  "slots": [
    { "id": "s1", "x": 0.31, "y": 0.42, "w": 0.10, "h": 0.12, "answer": "falownik" },
    { "id": "s2", "x": 0.62, "y": 0.42, "w": 0.10, "h": 0.12, "answer": "licznik_dwukier" }
  ] }
```

Luka z `"vertical": true` leży na pionowym przewodzie, więc aplikacja obraca w niej symbol o 90° (dotyczy symboli wbudowanych; własne obrazki paczki są pokazywane tak, jak je narysowano).

Biblioteka symboli elementów (`palette`) jest wbudowana w aplikację (rysunki w `src/symbols/builtin.ts`), a lista id i nazw jest w `schema/symbols.json`
(rezystor, cewka, kondensator, źródła, transformator, łączniki, zabezpieczenia, falownik, moduł PV…).
Paczka może dodać własne symbole w polu `symbols` (id → `label` + obrazek z `assets/`).

Dział może mieć opcjonalne pola `group` (np. „Dział 2: Fotowoltaika”, do grupowania w bibliotece) i `color`.
Pełny, wiążący opis formatu: `schema/pack.schema.json`.

### Narzędzia (folder `tools/`)

| Narzędzie | Do czego |
|---|---|
| `python3 tools/validate_pack.py <paczka>` | schemat + kontrole: duplikaty id, działy, indeksy `correct`, pliki, wzory, luki, progi ocen |
| `python3 tools/build_pack.py <folder>` | walidacja i spakowanie folderu do `.gnpack` (deterministycznie) |
| `node tools/convert_kolos_app.mjs <app> <wyjście> --id .. --title ..` | konwersja starych aplikacji „Kolos” (OZE, UE2) do folderu paczki; wymaga `pandoc` |

## 4. Tryby nauki

- **Powtórki (Leitner):** 5 pudełek, interwały 1 / 2 / 4 / 8 / 16 dni. Zła odpowiedź cofa pytanie do pudełka 1. Codziennie „do powtórki: N”.
  Dobra odpowiedź przesuwa pytanie wyżej tylko wtedy, gdy minął jego termin (albo jest nowe), więc kilka dobrych odpowiedzi jednego dnia nie wrzuca go od razu do pudełka 5.
  „Prawie” zostawia pytanie w tym samym pudełku z terminem na jutro. Sesja „Powtórki na dziś” to zaległe pytania (najpierw niższe pudełka) i do 10 nowych.
  Postęp liczy się w każdym trybie (powtórki, quiz, fiszki). Opanowanie działu i paczki = średnia pozycja w pudełkach (nowe 0%, pudełko 5 = 100%).
- **Symulacja kolosa:** losowanie wg `exam` z paczki (liczba pytań, czas, opcjonalnie wagi działów), bez podpowiedzi, wynik w % i ocena w skali PWr, przegląd błędów na końcu.
  Na kolos trafiają pytania bez `exam: false`, z typów `exam.types` (domyślnie wszystkie poza flashcard i sketch), które aplikacja umie już sprawdzić.
  Z `sectionWeights` każdy dział dostaje część pytań proporcjonalną do wagi (dział bez wagi = 1), ograniczoną liczbą jego pytań; bez wag losowanie jest równe.
  Paczka bez `exam`: do 20 pytań, 1,5 minuty na pytanie, skala PWr 2.0–5.5.
  Przebieg liniowy: pytanie można pominąć (wraca na koniec), zatwierdzonej odpowiedzi nie da się zmienić; po czasie kolos oddaje się sam.
  Pytania otwarte ocenia się samemu po oddaniu. Punkty: dobrze 1, prawie ½, źle i brak odpowiedzi 0; ocena = najwyższy osiągnięty próg.
  Procent i ocenę liczy rdzeń z progów paczki. Odpowiedzi z kolosa trafiają do pudełek Leitnera i dają XP (bez premii za serię).
  Odznaki: „Kolos zdany” (ocena powyżej najniższego progu), „Celujący” (najwyższy próg).
- **Czytanie notatek:** notatki działu z wzorami i obrazkami; przycisk „przećwicz ten dział”.

## 5. Grywalizacja (lokalna)

- XP za poprawne odpowiedzi (więcej za trudniejsze typy i za serię z rzędu), poziomy.
  Fiszka 5, mcq / order / open 10, formula / numeric 15 XP; `difficulty` mnoży ×1 / ×1,5 / ×2; „prawie” daje połowę;
  +2 XP za każdą wcześniejszą dobrą odpowiedź z rzędu w sesji (maks. +10). Poziom n → n+1 wymaga 100 + 50·(n−1) XP.
- Cel dnia: 20 minut nauki; czas liczony z odstępów między odpowiedziami (przerwa dłuższa niż 2 minuty się nie liczy).
- Seria dni (streak): dzień z co najmniej jedną odpowiedzią; jeden opuszczony dzień w tygodniu (pon–niedz) nie przerywa serii, a dzisiejszy dzień bez nauki nie przerywa jej przed północą.
- Odznaki: „Dział opanowany” (wszystkie pytania w pudełku 5), „Kolos zdany”, „5.5 w symulacji”, „7 dni z rzędu”…
- Pasek opanowania na każdym dziale i paczce.

## 5a. Znajomi: wspólne postępy

Cel: widzieć postępy kilku znajomych z roku, bez własnego serwera. Teraz prywatnie (5–6 osób),
ale tak, żeby później dało się przejść na większą skalę bez zmiany formatu danych.

### Jak to działa
- W organizacji GitHub jest prywatne repo **`giganauka-postepy`**. Zespół „znajomi” ma w nim prawo zapisu
  (do `giganauka-paczki` tylko odczyt).
- Każdy użytkownik zapisuje **tylko swój plik** `uzytkownicy/<login>.json`: po zakończonej sesji nauki,
  najczęściej co 10 minut. Zapis przez GitHub Contents API z `sha` (konflikt → pobierz ponownie i ponów).
- Aplikacja pobiera pliki wszystkich przy starcie i co 15 minut; ostatni stan trzyma w pamięci podręcznej,
  więc ekran „Znajomi” działa też offline.
- **Udostępnianie jest dobrowolne:** przełącznik „Pokazuj mój postęp znajomym” w ustawieniach,
  domyślnie wyłączony, z podglądem tego, co zostanie wysłane, i przyciskiem „Usuń moje dane” (kasuje plik).

### Co jest w pliku (tylko podsumowanie)

```json
{
  "format": "giganauka-postep/1",
  "login": "oskar",
  "name": "Oskar",
  "updated": "2026-12-01T18:20:00Z",
  "level": 7,
  "xp": { "total": 1240, "week": 310, "weekStart": "2026-11-30" },
  "streak": { "current": 12, "best": 15 },
  "badges": ["tydzien-bez-przerwy", "setka-fiszek"],
  "packs": { "pwr-w5-oze": { "version": "1.0.0", "mastered": 0.38, "lastStudied": "2026-12-01" } },
  "recent": [ { "at": "2026-12-01T18:05:00Z", "text": "przerobił 30 fiszek z fotowoltaiki" } ]
}
```

Nigdy nie wysyłamy odpowiedzi, notatek, treści pytań ani materiałów. `recent` to maks. 5 krótkich wpisów
generowanych przez aplikację.

### Ekran „Znajomi”
- **Ranking tygodnia:** XP od poniedziałku (zeruje się co tydzień, nowa osoba ma szansę).
- **Serie dni** wszystkich.
- **Wspólne paczki:** porównanie opanowania tej samej paczki („Kuba 61%, Ty 38%”).
- **Ostatnio:** krótki feed z `recent`, w ciepłym tonie, bez wytykania nieaktywnych.

### Logowanie
- **GitHub App** (nie OAuth App) zainstalowana na organizacji, z uprawnieniem *Contents* tylko do
  `giganauka-paczki` (odczyt) i `giganauka-postepy` (zapis). Token użytkownika przez **device flow**
  (kod do wpisania w przeglądarce); OAuth App z zakresem `repo` dawałaby dostęp do wszystkich prywatnych repo
  użytkownika, a tego nie chcemy.
- `client_id` aplikacji GitHub nie jest tajny i może być w kodzie. Token trafia do pęku kluczy systemu.
- Ustalone w M6.5: organizacja **NaukaPWR**, repo `NaukaPWR/giganauka-postepy`; kroki konfiguracji z dokładnymi uprawnieniami: `docs/GITHUB-SETUP.md`.
  App ma jedno uprawnienie *Contents* (Read and write) dla obu repo, a „tylko odczyt paczek” zapewnia rola zespołu (token użytkownika = część wspólna uprawnień App i osoby).
  Device flow i odświeżanie jego tokenów (8 h, refresh 6 miesięcy, jednorazowy) nie wymagają client secret. Całe HTTP jest w rdzeniu Rust; token nigdy nie trafia do interfejsu.
- Synchronizacja: pobieranie przy starcie, przy otwarciu ekranu (najwyżej co minutę) i co 15 minut; publikacja po zakończonej sesji, najwyżej co 10 minut,
  i tylko przy włączonym udostępnianiu. Konflikt `sha` → jedno ponowienie. Odczytane pliki są sprawdzane (format, `login` = nazwa pliku) i przycinane.
- `badges` w pliku to stałe nazwy (`tydzien-bez-przerwy`, `setka-fiszek`, `tysiac-xp`, `dzial-opanowany`, `kolos-zdany`, `celujacy`), niezależne od wewnętrznych id.
  Wpisy `recent` aplikacja pisze bez form zależnych od płci („30 fiszek z „Fotowoltaika””, „kolos z „OZE”: 4.0 (72%)”).

### Gotowość na „kiedyś publicznie”
- Cała komunikacja przez interfejs `SocialBackend` (`publish(stats)`, `fetchAll()`, `deleteMine()`);
  implementacja `GitHubRepoBackend` teraz, później np. Supabase z regułami „każdy zapisuje tylko swój wiersz”
  albo własne API, bez zmian w interfejsie i formacie `giganauka-postep/1`.
- Pojęcie **grupy** (teraz jedna: repo w organizacji) zostawiamy w modelu danych, żeby później obsłużyć
  wiele grup (rok, kierunek, koło naukowe).
- Ograniczenie wersji GitHub: każdy członek może technicznie nadpisać cudzy plik (historia gita pokazuje kto).
  Przy otwarciu publicznym backend z regułami po stronie serwera jest wymagany.

## 6. Edytor paczek

- Formularz pytania dla każdego typu z podglądem na żywo (Markdown + KaTeX).
- Edytor obrazkowy: rysowanie obszarów `hotspot`, rozmieszczanie luk `fill_schematic`, wskazanie poprawnego elementu.
- Edytor notatek działu (Markdown z podglądem).
- Walidacja przed zapisem (duplikaty ID, brakujące pliki, poprawność `correct`).
- Eksport do `.gnpack`, podbicie wersji, opcjonalnie publikacja do katalogu (dla osób z prawem zapisu).

Jak to działa (M6): edytor pracuje na **szkicach** w `<dane aplikacji>/drafts/<klucz>/` (rozpakowany folder paczki),
nie na zainstalowanych paczkach. Szkic zaczyna się od nowej paczki, kopii paczki z biblioteki albo pliku `.gnpack`,
zapisuje się sam po każdej zmianie (także niekompletny) i po każdym zapisie przechodzi przez ten sam walidator co import.
Eksport odmawia przy błędach, podbija wersję (poprawka / minor / major), ustawia `meta.updated` i pakuje deterministycznie,
jak `tools/build_pack.py`; opcjonalnie od razu instaluje paczkę w bibliotece (postęp zostaje, bo jest przypięty do `id`).
Nowe pytania dostają czytelne id `<dział>-<typ>-NN`; zmiana id pytania, które istniało przy otwarciu szkicu, pokazuje ostrzeżenie o utracie postępu.
Publikacja do katalogu: §7 „Katalog paczek”.

## 7. Dystrybucja i dostęp

### Dwa repozytoria

| Repo | Widoczność | Zawartość |
|---|---|---|
| `giganauka3000` | publiczne | kod aplikacji, CI, instalatory w Releases, auto-update, paczki demo |
| `giganauka-paczki` | **prywatne** | `index.json` (katalog) + paczki `.gnpack` z prawdziwym materiałem jako assety Releases |

Paczki trzymane są jako **assety Releases**, nie jako pliki w repo. Paczki ze slajdami bywają duże: limit pliku w repo to 100 MB, a asset Release może mieć do 2 GB. Dzięki temu repo nie puchnie od historii binarek.

### Dostęp znajomych do paczek

- Prywatne repo w **darmowej organizacji GitHub** (np. `giganauka`), a znajomi są jej członkami z rolą **Read**. W repo na koncie prywatnym współpracownik zawsze dostaje prawo zapisu, a organizacja pozwala nadać sam odczyt.
- W aplikacji: „Zaloguj przez GitHub”, czyli **OAuth device flow** (pokazuje kod, potwierdzasz w przeglądarce). Bez sekretu w aplikacji, token trafia do pęku kluczy systemu (Keychain / Windows Credential Manager).
- Odebranie dostępu = usunięcie osoby z organizacji.
- Bez logowania aplikacja działa w pełni z ręcznie importowanymi plikami `.gnpack`.

### Otwieranie plików `.gnpack`

Instalator rejestruje rozszerzenie `.gnpack` („Paczka giganauka”, typ `com.giganauka.gnpack` na macOS).
Podwójne kliknięcie albo „Otwórz za pomocą” uruchamia zwykły import z walidacją. macOS przekazuje plik zdarzeniem (także do działającej aplikacji);
Windows jako argument startowy, a gdy aplikacja już działa, `tauri-plugin-single-instance` przekazuje go do otwartego okna.

### Instalatory i aktualizacje

- **Buildy:** GitHub Actions → `.dmg` (macOS, universal) i `.exe` (Windows, NSIS) w Releases publicznego repo.
- **Bez płatnego podpisu (na start):** jednorazowe obejście ostrzeżenia (macOS: Ustawienia → Prywatność → „Otwórz mimo to”; Windows: SmartScreen → „Więcej informacji → Uruchom”). Instrukcja w README.
- **Auto-update aplikacji:** updater Tauri z publicznych Releases (aktualizacje podpisane kluczem updatera, który jest darmowy i niezależny od Apple).
  Klucz publiczny jest w `tauri.conf.json` (`plugins.updater.pubkey`), prywatny i hasło tylko w sekretach repo (`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`).
  Aplikacja (tylko build release) kilka sekund po starcie czyta `releases/latest/download/latest.json`; gdy jest nowsza wersja, pokazuje kartę „Zainstaluj teraz / Później”,
  pobiera z kontrolą podpisu i uruchamia się ponownie. Sprawdzanie i pobieranie są w Ruście (`src-tauri/src/updates.rs`).
- **Wydanie:** podbij wersję w `tauri.conf.json`, `Cargo.toml` i `package.json`, wypchnij tag `v<wersja>`. Workflow `release.yml` buduje `.dmg` (universal, podpis ad hoc)
  i instalator NSIS dla Windows, podpisuje artefakty updatera (`tauri.updater.conf.json` włącza je tylko w CI) i wrzuca wszystko z `latest.json` do **szkicu** Release.
  Updater widzi wydanie dopiero po ręcznym opublikowaniu szkicu.
- **Aktualizacje paczek:** aplikacja porównuje wersje z `index.json` i proponuje pobranie nowszych. Postęp zostaje, bo jest przypięty do `id` pytań.
- **Kopia postępu** (ekran „Postępy” → „Kopia postępu”): plik `.gnpostep` to kopia `study.db` (`VACUUM INTO`) z pudełkami, historią, XP, odznakami i kolosami,
  bez tożsamości GitHuba (login, imię, czas publikacji). Wczytanie sprawdza, czy plik to kopia z tej lub starszej wersji bazy,
  zachowuje dotychczasową bazę jako `study.db.przed-importem-<czas>` i podmienia dane; lokalne logowanie zostaje bez zmian. Paczki (`packs/`) nie wchodzą do kopii.

### Katalog paczek (M7)

`index.json` w głównym folderze `NaukaPWR/giganauka-paczki`:

```json
{ "format": "giganauka-katalog/1",
  "packs": [ { "id": "pwr-w5-oze", "title": "Odnawialne źródła energii", "course": "PWr W5", "version": "1.0.0",
               "description": "…", "size": 15400000, "sha256": "<64 znaki hex>",
               "release": "pwr-w5-oze-v1.0.0", "asset": "pwr-w5-oze-1.0.0.gnpack", "updated": "2026-12-02" } ] }
```

- `release` to tag opublikowanego (nie szkicu) Release, a `asset` to nazwa pliku `.gnpack` w nim. Wpis dla pliku drukuje `python3 tools/catalog_entry.py <plik.gnpack> [--index]`.
- Aplikacja czyta `index.json` przez Contents API (token z logowania, rola Read w zespole). Wpisy z błędami (id, wersja, sha256, rozmiar, nazwy) są pomijane.
- Pobranie: `GET /releases/tags/<release>` → id assetu → `GET /releases/assets/<id>` z `Accept: application/octet-stream`. GitHub odpowiada przekierowaniem do podpisanego adresu pliku; to drugie żądanie idzie **bez tokenu**.
- Plik zapisuje się strumieniowo z liczeniem sha256 i limitem rozmiaru; niezgodny rozmiar, sha256 albo `meta.id`/`meta.version` w środku = odrzucenie (nic nie jest instalowane). Potem zwykły import z walidacją.
- Ostatnia lista jest w `catalog-cache.json`, więc zakładka „Paczki od roku” pokazuje ją też bez sieci.
- **Publikacja z edytora** (okno eksportu, tylko gdy użytkownik ma zapis do `giganauka-paczki`; reszta nie widzi przycisku):
  eksport z podbiciem wersji → Release z tagiem `<id>-v<wersja>` (tworzony, jeśli go nie ma) → asset `<id>-<wersja>.gnpack`
  (pomijany, jeśli identyczny już jest; uszkodzony jest usuwany i wgrywany ponownie) → wpis w `index.json` (podmiana po `id`, ponowienie przy konflikcie).
  Ta sama wersja z inną treścią jest odrzucana („podbij wersję”). Po błędzie ponowna publikacja z „bez zmiany” dokańcza brakujące kroki.
- **Wycofanie z katalogu** (zakładka „Paczki od roku”, tylko z zapisem do `giganauka-paczki`, z potwierdzeniem): najpierw usunięcie wpisu z `index.json`,
  potem wszystkich wydań tej paczki (tagi `<id>-v<x.y.z>`, wszystkie wersje) razem z tagami. Ponowienie po błędzie dokańcza brakujące kroki.
  Zainstalowane kopie u znajomych i ich postęp zostają.
- **Usunięcie paczki z biblioteki** (dół ekranu paczki, z potwierdzeniem): usuwa folder paczki tylko z tego komputera.
  Opcjonalnie (domyślnie wyłączone) usuwa też jej postęp: pudełka Leitnera i historię kolosów. Historia odpowiedzi zostaje, więc XP, seria dni
  i odznaki się nie zmieniają.

## 8. Pipeline: materiał → paczka

1. Oskar wysyła materiał (opracowania, slajdy, zdjęcia, listę zagadnień, stare kolosy).
2. Claude generuje `.gnpack` wg tej specyfikacji (pytania, notatki, wzory, obrazki/luki).
3. Walidator (skrypt w Pythonie lub `giganauka validate`) sprawdza paczkę.
4. Poprawki w edytorze w aplikacji → publikacja w prywatnym katalogu.

Stałe reguły konwersji (styl pytań, dystraktory, poziom trudności) warto zapisać jako skill, żeby każda paczka powstawała tak samo.

## 9. Plan etapów

| Etap | Zakres | Efekt |
|---|---|---|
| **M0 Fundament** | repo, szkielet Tauri 2, CI buildy Win/Mac, schemat JSON v1 + walidator, paczka demo (publiczna) + paczka OZE (prywatna, poza tym repo) | instalator, który się uruchamia |
| **M1 Rdzeń** | biblioteka paczek, import `.gnpack`, typy `mcq` / `flashcard` / `open` / `order`, notatki, KaTeX, obrazki | da się realnie uczyć |
| **M2 Wzory i liczby** | `formula`, `numeric` | zadania obliczeniowe |
| **M3 Powtórki + grywalizacja** | Leitner, XP, serie, odznaki, statystyki | codzienna nauka |
| **M4 Symulacja kolosa** | losowanie, czas, ocena PWr, przegląd błędów | test generalny |
| **M5 Schematy** | `hotspot`, `fill_schematic`, `sketch`, biblioteka symboli | schematy |
| **M6 Edytor** | pełny edytor paczek, w tym edytory obrazkowe | znajomi tworzą paczki |
| **M6.5 Znajomi** | organizacja GitHub, GitHub App + device flow, `giganauka-postepy`, `SocialBackend`, ekran „Znajomi” (sekcja 5a) | widzimy swoje postępy |
| **M7 Dystrybucja** | organizacja GitHub, logowanie device flow, katalog paczek, auto-update, eksport postępu | gotowe dla roku |

## 10. Otwarte kwestie

- Nazwa organizacji GitHub i repozytoriów (robocze: `giganauka`, `giganauka3000`, `giganauka-paczki`).
- Docelowo edytor schematów z klocków ze sprawdzaniem topologii (odłożony, nie w v1).
