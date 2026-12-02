# giganauka3000

Aplikacja do nauki na kolokwia i egzaminy (macOS i Windows): notatki, quizy, fiszki, wzory, schematy,
powtórki w pudełkach Leitnera, symulacja kolosa i wspólne postępy ze znajomymi.
Sama aplikacja jest pusta, a materiał wgrywa się jako paczki `.gnpack`.

## Instalacja

Najnowsza wersja jest w [Releases](https://github.com/NaukaPWR/giganauka3000/releases/latest).
Aplikacja nie ma płatnego podpisu Apple ani Microsoftu, więc przy pierwszym uruchomieniu system ostrzega. To jednorazowe.

### macOS

1. Pobierz plik `giganauka3000_<wersja>_universal.dmg`, otwórz go i przeciągnij aplikację do folderu **Aplikacje**.
2. Uruchom ją. macOS pokaże komunikat, że nie może sprawdzić aplikacji. Kliknij **Gotowe** (nie „Przenieś do kosza”).
3. Otwórz **Ustawienia systemowe → Prywatność i ochrona**, przewiń na dół do sekcji „Ochrona”
   i przy „giganauka3000 zostało zablokowane” kliknij **Otwórz mimo to**. Potwierdź hasłem albo Touch ID.
4. Od teraz aplikacja otwiera się normalnie, także po aktualizacjach.

Gdyby przycisku nie było, w Terminalu wystarczy:

```bash
xattr -dr com.apple.quarantine /Applications/giganauka3000.app
```

### Windows

1. Pobierz `giganauka3000_<wersja>_x64-setup.exe` i uruchom.
2. Gdy pojawi się niebieskie okno **„System Windows ochronił ten komputer”** (SmartScreen),
   kliknij **Więcej informacji**, a potem **Uruchom mimo to**.
3. Instalator nie wymaga uprawnień administratora (instaluje tylko dla Twojego konta).

## Aktualizacje

Aplikacja sama sprawdza po starcie, czy jest nowa wersja, i pokazuje kartę **„Zainstaluj teraz”**.
Aktualizacja jest podpisana, a postęp i paczki zostają. Na Windowsie na chwilę mignie okno instalatora.

Paczki aktualizujesz w **Biblioteka → Paczki od roku** przyciskiem **Aktualizuj**. Postęp jest przypięty do pytań, więc też zostaje.

## Logowanie (znajomi i paczki od roku)

Bez logowania wszystko działa z plikami `.gnpack` (podwójne kliknięcie albo „Dodaj paczkę”).
Logowanie przez GitHub daje dwie rzeczy: zakładkę **Paczki od roku** (pobieranie paczek z katalogu) i ekran **Znajomi**.

1. Załóż konto na [github.com](https://github.com), jeśli go nie masz, i podaj login osobie prowadzącej grupę.
   Dostaniesz zaproszenie do organizacji **NaukaPWR**; przyjmij je (mail od GitHuba albo [github.com/orgs/NaukaPWR/invitation](https://github.com/orgs/NaukaPWR/invitation)).
2. W aplikacji otwórz **Znajomi → Zaloguj przez GitHub**. Pojawi się kod.
3. Kliknij **Otwórz github.com/login/device**, wklej kod i zatwierdź dostęp dla aplikacji **NaukaPWR**.
4. Gotowe. Aplikacja nie zna Twojego hasła; trzyma tylko token logowania w pęku kluczy systemu
   (macOS: Pęk kluczy, Windows: Menedżer poświadczeń, wpis `giganauka3000`).

Udostępnianie postępów jest domyślnie **wyłączone**. Po włączeniu (Znajomi → Twoje udostępnianie) wysyłane jest tylko
podsumowanie: poziom, XP, seria dni, odznaki, procent opanowania paczek i kilka ostatnich wydarzeń. Podgląd dokładnie tego,
co wyjdzie, jest na tym samym ekranie, a „Usuń moje dane” kasuje Twój plik u znajomych.

## Gdzie są dane

| System  | Folder |
|---------|--------|
| macOS   | `~/Library/Application Support/com.giganauka.giganauka3000/` |
| Windows | `%APPDATA%\com.giganauka.giganauka3000\` |

W środku:

- `study.db`: cały postęp (pudełka, historia odpowiedzi, XP, odznaki, kolosy),
- `packs/`: zainstalowane paczki, `drafts/`: szkice z edytora,
- `catalog-cache.json`, `social-cache.json`: ostatnia lista paczek i znajomych do pracy offline,
- `study.db.przed-importem-<czas>`: poprzednia baza, zachowana przy wczytaniu kopii postępu.

**Przed reinstalacją albo zmianą komputera** zrób kopię: **Postępy → Kopia postępu → Zapisz kopię…** (plik `.gnpostep`).
Na nowym komputerze: ta sama sekcja, **Wczytaj kopię…**. Paczki pobierzesz ponownie z „Paczek od roku” albo z plików `.gnpack`.

---

## Dla programistów

Tauri 2 (Rust) + React + TypeScript. Specyfikacja: [`docs/SPEC.md`](docs/SPEC.md), konfiguracja GitHuba: [`docs/GITHUB-SETUP.md`](docs/GITHUB-SETUP.md).

```bash
npm install
npm run tauri dev
```

```bash
npm test && (cd src-tauri && cargo test)
```

Po sklonowaniu włącz hook blokujący sekrety (wymaga `brew install gitleaks`):

```bash
git config core.hooksPath .githooks
```

Wydanie: podbij wersję w `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` i `package.json`, wypchnij tag `v<wersja>`,
sprawdź szkic Release utworzony przez GitHub Actions i opublikuj go. Szczegóły w SPEC, sekcja 7.

To repo jest publiczne: nie wrzucaj materiałów z zajęć. Paczki z prawdziwą treścią trafiają do prywatnego katalogu, nie tutaj.
