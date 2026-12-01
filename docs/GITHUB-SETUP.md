# GitHub: organizacja i aplikacja dla „Znajomych”

Jednorazowa konfiguracja po stronie GitHuba dla funkcji „Znajomi” (SPEC §5a). Robi ją właściciel organizacji ręcznie, a aplikacja niczego na GitHubie nie zakłada.
W tym projekcie organizacja to **NaukaPWR**.

## 1. Organizacja

- Darmowa organizacja (u nas `NaukaPWR`).
- *Settings → Member privileges*:
  - **Base permissions: No permission**: członkowie widzą tylko repozytoria nadane przez zespół.
  - **Repository creation**: wyłączone dla członków (prywatne i publiczne).
  - **Repository forking**: wyłączone dla prywatnych repozytoriów.

## 2. Repozytoria

- **`giganauka-postepy`**: prywatne, z README i folderem `uzytkownicy/` (np. pusty plik `uzytkownicy/.gitkeep`). Każdy zapisuje tu tylko swój plik `uzytkownicy/<login>.json`.
- **`giganauka-paczki`**: prywatne. Katalog paczek dojdzie w M7.

Na darmowej organizacji reguły (*Rulesets*, ochrona gałęzi) nie działają dla prywatnych repozytoriów, więc ich nie ustawiamy.
Ryzyko: każdy członek zespołu może technicznie nadpisać lub usunąć cudzy plik albo przepisać historię, więc chroni nas tylko zaufanie w grupie.
Przy otwarciu dla szerszej grupy potrzebny jest backend z regułami po stronie serwera (SPEC §5a).

## 3. Zespół „znajomi”

*Teams → New team*:

| Repozytorium | Rola |
|---|---|
| `giganauka-paczki` | **Read** |
| `giganauka-postepy` | **Write** |

Właściciel organizacji nie musi być w zespole. Dostęp nadajemy przez dodanie do zespołu, a odbieramy przez usunięcie z organizacji.

## 4. GitHub App

*Organization settings → Developer settings → GitHub Apps → New GitHub App*:

- **Nazwa**: np. `giganauka3000`.
- **Homepage URL**: publiczne repozytorium aplikacji.
- **Callback URL**: puste; „Request user authorization (OAuth) during installation”: **odznaczone**.
- **Enable Device Flow**: **zaznaczone** (logowanie kodem w przeglądarce).
- **Webhook**: **Active odznaczone**.
- **Repository permissions**:
  - **Contents: Read and write**,
  - **Metadata: Read-only** (wymagane),
  - wszystko inne: **No access**.
- **Organization / Account permissions**: żadnych.
- **User-to-server token expiration**: zostaw włączone. Aplikacja sama odświeża tokeny (8 h / 6 miesięcy) i nie potrzebuje do tego sekretu.
- **Where can this GitHub App be installed?**: **Only on this account**.

Po utworzeniu zanotuj **Client ID** (u nas `Iv23lifuwtoI1nMbJgfJ`, wpisany w `src-tauri/src/social/config.rs`; nie jest tajny).
**Nie generuj** client secret ani private key. Nie są potrzebne i nie mogą trafić do aplikacji.

### Dlaczego zapis do paczek jest bezpieczny

App ma jedno ustawienie *Contents* dla wszystkich repozytoriów, na których jest zainstalowana.
Token użytkownika daje jednak tylko część wspólną uprawnień App i uprawnień tej osoby w organizacji.
Członek zespołu „znajomi” ma w `giganauka-paczki` rolę Read, więc przez aplikację tylko czyta paczki, a zapisuje wyłącznie w `giganauka-postepy`.

## 5. Instalacja App

*Install App → NaukaPWR → **Only select repositories*** → `giganauka-paczki` i `giganauka-postepy`.

## 6. Znajomi

1. Zaproszenie do organizacji NaukaPWR i dodanie do zespołu „znajomi”.
2. W aplikacji: zakładka **Znajomi → Zaloguj przez GitHub**, wpisanie kodu na `github.com/login/device` i zatwierdzenie aplikacji.
3. Udostępnianie jest domyślnie wyłączone. Każdy sam włącza „Pokazuj mój postęp znajomym” i może w każdej chwili kliknąć „Usuń moje dane”.

Autoryzację aplikacji można cofnąć w *GitHub → Settings → Applications → Authorized GitHub Apps*.
