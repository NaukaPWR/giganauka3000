# giganauka3000

Desktopowa aplikacja do nauki na kolokwia i egzaminy (macOS + Windows).
Aplikacja to „powłoka”, a materiał wgrywa się jako paczki `.gnpack` (ZIP z `pack.json`, `notes/`, `assets/`).
Pełna specyfikacja: **`docs/SPEC.md`**. Czytaj ją przed każdym nowym etapem.

## Stack

- Tauri 2 (Rust) w `src-tauri/`
- React + TypeScript + Vite w `src/`
- KaTeX, markdown-it, math.js; szkic na zwykłym `<canvas>` (bez Konvy, którą można rozważyć dopiero przy edytorze w M6)
- SQLite przez `rusqlite` w rdzeniu Rust (od M3, plik `study.db` w katalogu danych aplikacji); interfejs nie wykonuje SQL, tylko woła komendy

## Komendy

- `npm install`: zależności
- `npm run tauri dev`: uruchomienie w trybie deweloperskim
- `npm run tauri build`: lokalny build (macOS, bez artefaktów updatera; te włącza tylko CI przez `src-tauri/tauri.updater.conf.json`)
- `npm test`: testy jednostkowe UI (vitest); `cargo test` w `src-tauri/`: testy rdzenia (import, walidacja, postęp)
- Buildy Windows robi wyłącznie GitHub Actions, lokalnie budujemy tylko na Macu.
- `python3 tools/validate_pack.py examples/demo`: walidacja paczki (wymaga `pip install -r tools/requirements.txt`)
- `python3 tools/build_pack.py examples/demo`: folder → `dist/<id>-<wersja>.gnpack`
- `python3 tools/catalog_entry.py <plik.gnpack> [--index]`: wpis do `index.json` katalogu paczek (rozmiar, sha256, tag wydania, nazwa assetu)

## Zasady

- Wygląd według makiet z `docs/makiety/` (tylko wzór, nie kopiuj ich składni; folder jest w `.gitignore`, bo makiety zawierają treść z kursu). Kolory, zaokrąglenia, cienie i fonty wyłącznie jako tokeny w `src/styles/tokens.css`; fonty Fraunces i Nunito są dołączone lokalnie (`@fontsource-variable`), bez Google Fonts.
- **Interfejs wyłącznie po polsku.** Wszystkie teksty UI trzymaj w jednym miejscu (`src/i18n/pl.ts`), nigdy nie wpisuj ich na sztywno w komponentach.
- Kod, nazwy zmiennych i komentarze po angielsku. Commity po angielsku, krótko, w trybie rozkazującym.
- **To repo jest publiczne.** Nie commituj żadnych materiałów z zajęć (slajdy, opracowania, paczki z prawdziwym materiałem). `*.gnpack` jest w `.gitignore`. Wyjątek: `examples/`, gdzie leżą tylko paczki demo z własnoręcznie napisaną treścią.
- Znajomi (M6.5): token GitHuba czytany z magazynu najwyżej raz na uruchomienie i trzymany w pamięci (zapis tylko przy logowaniu, odświeżeniu i wylogowaniu). Buildy release: pęk kluczy systemu. Buildy deweloperskie (`cfg(debug_assertions)`, także `tauri build --debug`): plik `tokens-dev.json` w katalogu danych aplikacji (uprawnienia 0600, poza repo, w `.gitignore`), żeby dev nie pytał o hasło do pęku kluczy. Całe HTTP tylko w Ruście (`src-tauri/src/social/`); udostępnianie domyślnie wyłączone i wysyła wyłącznie podsumowanie `giganauka-postep/1`. Konfiguracja GitHuba: `docs/GITHUB-SETUP.md`.
- **Żadnych kluczy API ani tokenów** w kodzie, konfiguracji, testach ani w buildzie aplikacji. Sekrety lokalnie tylko ze zmiennych środowiskowych, a u użytkowników z pęku kluczy systemu. Hook `.githooks/pre-commit` blokuje commit z sekretem (gitleaks); po sklonowaniu włącz go: `git config core.hooksPath .githooks` (wymaga `brew install gitleaks`).
- Format paczki jest kontraktem. Zmiany w `pack.json` tylko razem z aktualizacją `docs/SPEC.md`, `schema/pack.schema.json` i walidatora.
- Do testów importu używaj `examples/demo-elektrotechnika.gnpack`: ma po jednym pytaniu każdego typu (mcq jedno- i wielokrotny, flashcard, open, formula, numeric, order, hotspot, fill_schematic, sketch) i notatki z LaTeX-em, tabelami i obrazkiem SVG.
- Notatki to GitHub-flavored Markdown z LaTeX-em; mogą zawierać proste znaczniki HTML (`<sub>`, `<sup>`), więc renderer markdown-it musi mieć włączone `html: true` z sanityzacją.
- Typ `order`: kroki w pack.json są w poprawnej kolejności; sprawdzaj po treści, bo identyczne kroki są wymienne.
- `id` pytań są stałe, bo postęp nauki jest do nich przypięty. Nigdy nie generuj ich losowo przy imporcie.
- Pracujemy etapami M0–M7 (sekcja 9 w SPEC). Nie implementuj funkcji z późniejszych etapów bez prośby.
- Przed większą zmianą przedstaw plan. Po każdym kroku sprawdź, czy `npm run tauri dev` startuje bez błędów.

## Struktura (docelowa)

```
src/              UI (React)
src/i18n/pl.ts    teksty interfejsu
src-tauri/        rdzeń Rust, konfiguracja Tauri
schema/           pack.schema.json
tools/            validate_pack.py i inne skrypty
examples/         paczki demo (bez materiałów z zajęć)
docs/SPEC.md      specyfikacja
.github/workflows/ CI: buildy macOS (universal) + Windows
```

## Stan prac

- [x] M0 Fundament: szkielet Tauri, CI (workflow wydań jeszcze nieprzetestowany na GitHubie)
- [x] M0 Fundament: schemat `schema/pack.schema.json` + `schema/symbols.json`, walidator, build_pack, paczka demo, konwerter aplikacji Kolos
- [x] M1 Rdzeń: biblioteka, import z walidacją, ekran paczki, notatki, quiz mcq/order/open, fiszki, postęp w `progress.json`
- [x] Wygląd (między M1 a M2): ciepła paleta i fonty z makiet na wszystkich ekranach (XP, seria dni, cel dnia i odznaki działają od M3)
- [x] M2 Wzory i liczby: `formula` z równoważnością przez math.js, `numeric` z tolerancją i wykrywaniem przedrostka, kontrola wzorów przy imporcie
- [x] M3 Powtórki + grywalizacja: Leitner w SQLite, XP i poziomy, seria dni, cel dnia, odznaki, ekran „Postępy”, migracja z `progress.json`
- [x] M4 Symulacja kolosa: losowanie z wagami działów, zegar, pomijanie na koniec, samoocena otwartych, ocena PWr w rdzeniu, przegląd błędów, historia, odznaki kolosa
- [x] M5 Schematy: `hotspot`, `fill_schematic` z oceną częściową, `sketch` na canvasie, 42 symbole wbudowane, kontrole symboli i obszarów przy imporcie
- [ ] M6 Edytor: zaimplementowany (szkice w `drafts/`, formularze wszystkich typów z podglądem, edytory obszarów i luk, notatki, kolos, symbole, eksport z podbiciem wersji); czeka na ręczny test w oknie aplikacji
- [ ] M6.5 Znajomi: zaimplementowane (logowanie device flow, podsumowanie i podgląd, publikacja/pobieranie/usuwanie przez Contents API, cache offline, ekran z rankingiem, seriami, wspólnymi paczkami i feedem); logowanie i podgląd sprawdzone ręcznie, publikacja czeka na test z drugim kontem
- [ ] M7 Dystrybucja: zaimplementowane (katalog „Paczki od roku” z weryfikacją sha256, publikacja z edytora, skojarzenie `.gnpack`, kopia postępu `.gnpostep`, podpisany auto-update, workflow wydań, README); pobieranie paczki sprawdzone ręcznie, pierwsze wydanie czeka na repo `NaukaPWR/giganauka3000`, sekrety updatera i tag
