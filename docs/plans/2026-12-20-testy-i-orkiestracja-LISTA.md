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

## Do zrobienia, w kolejności

1. **Decyzja o trybie „blokada” testów na koniec odpowiedzi** (ok. 3.01.2027). Po dwóch tygodniach obserwacji:
   `node .claude/hooks/stop-testy.mjs --podsumowanie` w projektach. Gdy testy rzadko padają bez powodu, w `.claude/projekt.json`
   ustawiasz `"testyNaKoniec": "blokada"`. To domknięcie punktu 3, nie nowa praca.
2. **Punkt 6: skuteczność recenzentów w telemetrii.** Dla każdej z 7 osi review: ile uwag obronił sceptyk, ile naprawiono,
   ile błędów przepuściła, a znalazł je potem bot na PR. Pokaże, które osie warto wzmocnić, a które kosztują bez efektu.
3. **Punkt 5: testy własności i różnicowe.** Nowe rodzaje scenariuszy w planie (np. fast-check). `/dev-plan` proponuje je
   przy pieniądzach, uprawnieniach i migracjach, a recenzent testów pilnuje. Większa zmiana w planowaniu i review.
4. **Punkt 10: kilka zadań naraz.** Osobny worktree, autopilot i PR na zadanie. Dopiero gdy blokady, testy na koniec odpowiedzi i CI działają w projektach,
   bo równoległa praca bez CI i blokad mnoży ryzyko.

## Co musisz pamiętać jako operator

- Zmiany hooków, ustawień `.claude/` i konfiguracji bramek w projekcie robisz sam albo przez `/sync-template`. Gdy chcesz,
  żeby zrobił to Claude, uruchom sesję ze zmienną `CLAUDE_BLOKADY_BRAMEK=wylaczone`.
- CI w projekcie włączasz sam: kopia `.claude/templates/ci/ci.yml` do `.github/workflows/` i ochrona gałęzi `main`
  z wymaganym checkiem `sprawdzenie` (kroki w `.claude/templates/ci/README.md`).
- Tryb testów na koniec odpowiedzi ustawiasz w `.claude/projekt.json` (`obserwacja`, `blokada`, `wylaczone`).
- Sekcje „Commity bez sprawdzenia” w opisie PR i „Niestabilne testy” w podsumowaniu zadania czytasz jak listę do decyzji:
  same niczego nie blokują.
