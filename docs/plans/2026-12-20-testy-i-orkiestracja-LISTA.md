# Testy i orkiestracja: lista 10 ulepszeń

Źródło: raport z 20.12.2026 (porównanie szablonu z praktykami zespołu Claude Code o weryfikacji i orkiestracji pracy agentów).
Stan na 20.12.2026. Kolejność w „Do zrobienia” to proponowany priorytet: najpierw rzeczy, które mocniej chronią kod
przy niskim koszcie, na końcu te, które wymagają, żeby poprzednie już działały.

## Zrobione (PR #8, w main od 20.12.2026)

| Nr | Co | Jak działa |
|---|---|---|
| 1 | Blokada plików, które oceniają pracę | Hook `blokady-bramek`: Claude nie zmienia hooków, ustawień `.claude/`, workflowów, skryptów bramek ani istniejących konfiguracji ESLint, Strykera, knipa i size-limit, także przez terminal. Zamiast reguł „deny”, bo tych nie da się wyłączyć w repo szablonu. |
| 3 | Testy na koniec odpowiedzi | Hook `stop-testy`: po odpowiedzi z kodem biegną testy powiązane ze zmienionymi plikami (do 90 s). Start w trybie obserwacji. |
| 7 | Linia `Sprawdzono:` w commitach | Workflowy i reguły kodu każą wpisać, co uruchomiono i z jakim wynikiem. `/dev-pr` wypisuje commity z kodem bez tej linii w opisie PR. |
| 8 | Testy niestabilne | Autopilot zapisuje test, który padł w pełnym zestawie i przeszedł w izolacji. Ten sam plik w 2 różnych runach trafia do podsumowania zadania jako test do naprawy. |

## Zrobione (PR z 20.12.2026, gałąź `claude/testy-p2-e2e-ci`)

| Nr | Co | Jak działa |
|---|---|---|
| 2 | CI dla projektów, bez wymaganej akceptacji | `.claude/templates/ci/ci.yml`: typecheck, lint, testy, build i bramki domknięcia na każdym PR-ze. Instrukcja w `.claude/templates/ci/README.md`: ochrona `main` wymaga tylko zielonego checka `sprawdzenie`, bez CODEOWNERS i bez wymaganej akceptacji (`/dev-pr` scala z konta operatora). Kopiujesz plik i klikasz ochronę sam. |
| 4 | Test przed poprawką także przy P2 | Fix pisze test odtwarzający defekt przed poprawką przy P1 i przy P2 typu KOD z osi correctness i security (review oddaje oś findingu). K-6 uruchamia te testy na kodzie sprzed poprawki; brak dowodu idzie do tury poprawek. Liczby w sekcji „Test przed poprawką” podsumowania zadania i w telemetrii (`fix.p2_z_testem`). |
| 9 | Ostrzeżenie przy planie UI bez `[E2E]` | `plan.mjs sprawdz` dodaje uwagę (nie błąd), gdy plan ma `dotyka_ui: tak` albo IU u buildera UI/fullstack, a nie ma żadnej linii `[E2E]`. `/dev-plan` dopisuje scenariusz albo podaje powód w handoffie. |

## Zrobione (PR z 20.12.2026, gałąź `claude/skutecznosc-recenzentow`)

| Nr | Co | Jak działa |
|---|---|---|
| 6 | Skuteczność recenzentów w telemetrii | Review liczy dla każdej osi, ile uwag P1/P2 zgłosiła, ile obroniło się przed sceptykiem, ile obalił i ile obniżył. Fix zwraca numery uwag, które zostały otwarte, więc autopilot liczy naprawione per oś. Skan PR przypisuje wątki bota do osi: błąd w kodzie buildu, którego oś nie zgłosiła, to „przepuszczone”, a wątek przy zarzucie obalonym przez sceptyka to błąd sceptyka. Raport telemetrii (sekcja 4) ma zestawienie per oś i wiersz sceptyka. Liczby pojawią się dla faz i PR-ów po tej zmianie. |
| 5 | Testy własności | Nowy typ scenariusza `[Własność]`: jedno zdanie reguły dla każdego wejścia, przy migracji danych w wersji różnicowej (stara i nowa wersja dają ten sam wynik). `plan.mjs sprawdz` daje uwagę przy IU z pieniędzmi, uprawnieniami, migracją danych albo parsowaniem i datami bez `[Własność]`, wymaga pliku testu i fast-check w projekcie (albo wiersza `package.json` w IU). Builder pisze test na fast-check razem z kodem, a recenzent testów zgłasza P2 przy braku testu, generatorze bez granic albo obniżonej liczbie przebiegów. |

## Zrobione (PR z 20.12.2026, gałąź `claude/project-thread-hwbewi`)

| Nr | Co | Jak działa |
|---|---|---|
| 10, krok 1 | Dwa etapy naraz z koordynatorem | Skrypt `.claude/scripts/rownolegle/rownolegle.mjs` liczy z tabel „Pliki” dwóch planów, czy zadania mogą iść razem (wspólne pliki poza punktami styku, migracje albo `[E2E]` w obu, zależności w obu, brak CI, wspólne commity gałęzi = po kolei). `/dev-plan` podaje werdykt w handoffie. `/dev-koordynator` zakłada kopie repo `.claude/worktrees/<zadanie>`, uruchamia autopiloty w tle (`claude --bg`), zbiera stan i sprząta. `/dev-pr` przed merge'em dociąga główną (etap `main`), a w kopii repo robi kroki po merge'u na gałęzi `po-merge/<zadanie>`. Projekt: `docs/plans/2026-12-20-rownolegle-etapy-KROK1-PROJEKT.md`. |

## Do zrobienia, w kolejności

1. **Decyzja o trybie „blokada” testów na koniec odpowiedzi** (ok. 3.01.2027). Po dwóch tygodniach obserwacji:
   `node .claude/hooks/stop-testy.mjs --podsumowanie` w projektach. Gdy testy rzadko padają bez powodu, w `.claude/projekt.json`
   ustawiasz `"testyNaKoniec": "blokada"`. To domknięcie punktu 3, nie nowa praca.
2. **Punkt 10, krok 2: dwa etapy z E2E naraz.** Osobny port i osobna baza e2e na kopię repo. Po próbie kroku 1 na co najmniej
   dwóch parach w prawdziwym projekcie (opis w `docs/plans/2026-12-20-rownolegle-etapy-KROK1-PROJEKT.md`).

## Co musisz pamiętać jako operator

- Zmiany hooków, ustawień `.claude/` i konfiguracji bramek w projekcie robisz sam albo przez `/sync-template`. Gdy chcesz,
  żeby zrobił to Claude, uruchom sesję ze zmienną `CLAUDE_BLOKADY_BRAMEK=wylaczone`.
- CI w projekcie włączasz sam: kopia `.claude/templates/ci/ci.yml` do `.github/workflows/` i ochrona gałęzi `main`
  z wymaganym checkiem `sprawdzenie` (kroki w `.claude/templates/ci/README.md`).
- Tryb testów na koniec odpowiedzi ustawiasz w `.claude/projekt.json` (`obserwacja`, `blokada`, `wylaczone`).
- Sekcje „Commity bez sprawdzenia” w opisie PR i „Niestabilne testy” w podsumowaniu zadania czytasz jak listę do decyzji:
  same niczego nie blokują.
