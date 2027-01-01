# CI projektu i ochrona gałęzi

`ci.yml` to GitHub Actions dla projektu z szablonu. Sprawdza każdy PR i każdy push na `main`, niezależnie od tego, co zrobił
agent, więc łapie też zmiany zrobione poza autopilotem.

| Job | Co robi | Kiedy |
|---|---|---|
| `zakres` | sprawdza, co się zmieniło, i dzieli testy na części | zawsze, kilkanaście sekund |
| `typy, lint i build` | skrypty `typecheck`, `lint` i `build` z `package.json` (brak skryptu = krok pominięty) | pełna kontrola |
| `testy (1 z 4)`… | skrypt `test`, części naraz na osobnych maszynach | pełna kontrola |
| `bramki domknięcia` | te same bramki, co po każdej fazie autopilota, bez Strykera | pełna kontrola PR-a |
| `sprawdzenie` | zbiera wyniki; tylko on jest w ochronie gałęzi | zawsze |

Decyduje skrypt `.claude/scripts/bramki/ci.mjs`, więc poprawki zakresu przychodzą z `/sync-template` bez kopiowania pliku CI:

- **Podział testów:** jedna część na 75 plików testów, najwyżej 4. Mały projekt ma jedną. Dzielone są tylko projekty,
  w których skrypt `test` wywołuje sam runner testów z szablonu. Polecenie złożone (`a && b`), inny runner i testy
  z włączonym pokryciem biegną w całości.
- **Sama dokumentacja** (`docs/` bez plików kodu oraz pliki `.md` w korzeniu) pomija pełną kontrolę. Biegną tylko testy,
  które te dokumenty czytają. Gdy dokument czyta sama aplikacja (np. regulamin), kontrola jest pełna.
- **Same pliki szablonu** (`.claude/` i `.coderabbit.yaml`, czyli PR z `/sync-template`) też pomijają pełną kontrolę, bo aplikacja
  ich nie używa. Biegną tylko testy, które wspominają `.claude`. Kontrola jest pełna, gdy kod, `package.json` albo `tsconfig.json`
  wskazuje zmieniony plik z `.claude/`, gdy ESLint nie wyklucza `.claude/**` i po zmianie `.claude/akceptacja.json`. Własnych testów
  trzymanych w `.claude/` ten skrót nie uruchamia: trzymaj je poza tym katalogiem.
- **Po scaleniu** ten sam kod nie jest sprawdzany drugi raz. Zielony przebieg zostawia artefakt z nazwą liczoną z całej
  treści repo, a `main` go szuka. Jedna inna linia w kodzie = pełna kontrola.
- **W każdej wątpliwości biegnie wszystko:** brak zielonego wyniku z ostatnich 90 dni, błąd GitHuba, nieznana historia.

**Kontrola, która padła:** gdy w jobie `bramki domknięcia` przewróci się samo narzędzie (np. knip nie wczytał ustawień), check zostaje
zielony, bo to nie jest błąd w kodzie PR-a. Podsumowanie przebiegu pokazuje wtedy ostrzeżenie „Kontrola nie zadziałała” z nazwą
i powodem, a `/dev-pr` przepisuje je do raportu. Do naprawy narzędzia ta kontrola niczego nie sprawdza.

Powód decyzji o zakresie jest w podsumowaniu przebiegu, np. „Zakres kontroli: dokumenty (sama dokumentacja, żaden test tego nie czyta)”.

## Instalacja (raz na projekt)

W korzeniu projektu:

```bash
mkdir -p .github/workflows
cp .claude/templates/ci/ci.yml .github/workflows/ci.yml
git add .github/workflows/ci.yml && git commit -m "CI z szablonu" && git push
```

Hook `blokady-bramek` nie pozwala Claude'owi zapisać `.github/workflows/`, więc kopiujesz sam albo uruchamiasz sesję
z `CLAUDE_BLOKADY_BRAMEK=wylaczone`. Projekt z własnym CI: porównaj kroki i dopisz brakujące zamiast nadpisywać plik.
Projekt ze starszą kopią tego wzoru: najpierw `/sync-template`, potem skopiuj plik jeszcze raz.

Po pushu otwórz zakładkę **Actions** i sprawdź, że przebieg `ci` jest zielony. Czerwony na czystym `main` znaczy, że
projekt już ma czerwony test albo lint: najpierw to napraw, inaczej ochrona gałęzi zablokuje każdy PR.

## Ochrona gałęzi: tylko zielone CI

Ustawienie wymaga zielonego CI przed merge'em PR-a i niczego więcej: bez wymaganej akceptacji i bez CODEOWNERS, bo
`/dev-pr` scala PR z Twojego konta.

1. W repozytorium na GitHubie: **Settings** → w sekcji „Code, planning, and automation” **Branches**.
2. **Add classic branch protection rule**, w polu „Branch name pattern” wpisz `main`.
3. Zaznacz **Require status checks to pass before merging**, w wyszukiwarce wpisz `sprawdzenie` i wybierz ten check.
   Check pojawia się na liście dopiero po pierwszym przebiegu `ci`, dlatego najpierw instalacja i push.
4. **Require branches to be up to date before merging** zostaw odznaczone: przy jednym zadaniu naraz to tylko dodatkowe
   przebiegi CI.
5. **Require a pull request before merging** i **Do not allow bypassing the above settings** zostaw odznaczone.
   `/dev-pr` po merge'u wypycha na `main` commit compoundu i `CLAUDE.md`; jako administrator możesz to robić tylko wtedy,
   gdy reguła Cię nie obejmuje.
6. **Create**.

Jak to działa w praktyce: `/dev-pr` scala przez `gh pr merge` bez `--admin`, więc przy czerwonym albo trwającym CI merge
się nie uda i raport poda powód. Ty w przeglądarce zobaczysz przy czerwonym CI przycisk scalenia mimo wymagań (jesteś
administratorem). Używaj go tylko świadomie.

## Czas i koszt

Czas zależy głównie od liczby testów. Zmierzone w projektach z szablonu (listopad i grudzień 2026, typowy PR):

| Projekt | Wszystko po kolei | Po podziale |
|---|---|---|
| ok. 300 plików testów | 12 min 19 s | 2 min 59 s (4 części, jeden pomiar na osobnej konfiguracji) |
| ok. 140 plików testów | 4 min 58 s | niezmierzone |

Czas we własnym projekcie (typowy z ostatnich 20 zielonych PR-ów) pokaże:

```bash
gh run list --workflow ci.yml --event pull_request --status success --limit 20 --json startedAt,updatedAt \
  --jq 'map((.updatedAt|fromdate)-(.startedAt|fromdate)) | sort | .[length/2|floor] | "\(./60|floor) min \(.%60) s"'
```

Ponad 5 minut: otwórz przebieg w zakładce **Actions** i zobacz, który job trwa najdłużej. Gdy to testy w jednej części,
uprość skrypt `test` do samego runnera, a resztę przenieś do osobnego skryptu.

Repo prywatne zużywa minuty Actions z planu GitHuba, a każdy job zaokrągla się w górę do pełnej minuty. Pełna kontrola małego
projektu to więc co najmniej 5 płatnych minut, a zmiana dokumentacji i `main` po scaleniu po 2.

## Zasady, gdy rozbudowujesz CI

- **Biblioteki instaluj tylko z pliku blokady** (`--frozen-lockfile`, w Pythonie `uv sync --locked`), a akcje przypinaj do
  dokładnej wersji. Inaczej PR czerwienieje przez cudzą aktualizację, a nie przez zmianę w kodzie.
- **Pamięć podręczną obrazów Dockera zapisuj tylko z `main`.** Limit to 10 GB na repo; zapis z każdego PR-a wypycha
  potrzebne wpisy i budowanie trwa dłużej.
- **Raport pokrycia włączaj tylko z progiem, którego pilnuje.** Bez progu nikt go nie czyta, a testy trwają dłużej.
- **Alerty i zadania cykliczne trzymaj poza GitHub Actions** (np. `pg_cron` w Supabase albo cron na serwerze). Zadanie ustawione
  „co godzinę” GitHub uruchamiał w jednym z projektów typowo co 7,8 godziny.
- **Nie dodawaj `paths-ignore`.** PR pominięty w ten sposób czeka bez końca na wymagany check `sprawdzenie`.
- **Nowy job dopisz do `needs` w `sprawdzenie`.** Bez tego jego porażka nie zatrzyma scalenia.
