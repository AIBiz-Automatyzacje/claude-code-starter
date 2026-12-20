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

## Do zrobienia, w kolejności

1. **Decyzja o trybie „blokada” testów na koniec odpowiedzi** (ok. 3.01.2027). Po dwóch tygodniach obserwacji:
   `node .claude/hooks/stop-testy.mjs --podsumowanie` w projektach. Gdy testy rzadko padają bez powodu, w `.claude/projekt.json`
   ustawiasz `"testyNaKoniec": "blokada"`. To domknięcie punktu 3, nie nowa praca.
2. **Punkt 2: CI i CODEOWNERS dla projektów.** Szablon GitHub Actions (bramki, testy, build) i CODEOWNERS w `.claude/templates/`,
   plus instrukcja ochrony gałęzi (klikasz sam w ustawieniach GitHuba). Najmocniejsza ochrona: sprawdza każdy PR niezależnie
   od tego, co zrobił agent. Osobne zadanie.
3. **Punkt 4: test przed poprawką także przy P2.** Kontrola fixa (K-6) sprawdza dziś tylko P1, a P1 prawie się nie zdarzają.
   Rozszerzenie na P2 z osi poprawności i bezpieczeństwa daje dowód, że poprawka naprawdę naprawia.
4. **Punkt 9: ostrzeżenie przy planie bez scenariusza E2E.** `plan.mjs sprawdz` ostrzega, gdy plan zmienia interfejs,
   a nie ma scenariusza `[E2E]`. Mała zmiana, łapie lukę już na etapie planu.
5. **Punkt 6: skuteczność recenzentów w telemetrii.** Dla każdej z 7 osi review: ile uwag obronił sceptyk, ile naprawiono,
   ile błędów przepuściła, a znalazł je potem bot na PR. Pokaże, które osie warto wzmocnić, a które kosztują bez efektu.
6. **Punkt 5: testy własności i różnicowe.** Nowe rodzaje scenariuszy w planie (np. fast-check). `/dev-plan` proponuje je
   przy pieniądzach, uprawnieniach i migracjach, a recenzent testów pilnuje. Większa zmiana w planowaniu i review.
7. **Punkt 10: kilka zadań naraz.** Osobny worktree, autopilot i PR na zadanie. Dopiero gdy punkty 1–3 działają w projektach,
   bo równoległa praca bez CI i blokad mnoży ryzyko.

## Co musisz pamiętać jako operator

- Zmiany hooków, ustawień `.claude/` i konfiguracji bramek w projekcie robisz sam albo przez `/sync-template`. Gdy chcesz,
  żeby zrobił to Claude, uruchom sesję ze zmienną `CLAUDE_BLOKADY_BRAMEK=wylaczone`.
- Tryb testów na koniec odpowiedzi ustawiasz w `.claude/projekt.json` (`obserwacja`, `blokada`, `wylaczone`).
- Sekcje „Commity bez sprawdzenia” w opisie PR i „Niestabilne testy” w podsumowaniu zadania czytasz jak listę do decyzji:
  same niczego nie blokują.
