# Testy i orkiestracja: lista 10 ulepszeń

Źródło: raport z 20.12.2026 (porównanie szablonu z praktykami zespołu Claude Code o weryfikacji i orkiestracji pracy agentów).
Stan na 21.12.2026: z tej listy zrobione są punkty 1–9, punkt 10 jest odłożony. Wszystko, co zrobione, jest w `main`,
a do projektów trafia przez `/sync-template`.

Niżej, w części „Druga lista”, jest stan zmian z 21.12.2026 (koszt i czas autopilota oraz kontrola naprawy).
Ta druga lista ma własną numerację.

## Zrobione (PR #8, w main od 20.12.2026)

| Nr | Co | Jak działa |
|---|---|---|
| 1 | Blokada plików, które oceniają pracę | Hook `blokady-bramek`: Claude nie zmienia hooków, ustawień `.claude/`, workflowów, skryptów bramek ani istniejących konfiguracji ESLint, Strykera, knipa i size-limit, także przez terminal. Zamiast reguł „deny”, bo tych nie da się wyłączyć w repo szablonu. |
| 3 | Testy na koniec odpowiedzi | Hook `stop-testy`: po odpowiedzi z kodem biegną testy powiązane ze zmienionymi plikami (do 90 s). Start w trybie obserwacji. |
| 7 | Linia `Sprawdzono:` w commitach | Workflowy i reguły kodu każą wpisać, co uruchomiono i z jakim wynikiem. `/dev-pr` wypisuje commity z kodem bez tej linii w opisie PR. |
| 8 | Testy niestabilne | Autopilot zapisuje test, który padł w pełnym zestawie i przeszedł w izolacji. Ten sam plik w 2 różnych runach trafia do podsumowania zadania jako test do naprawy. |

## Zrobione (PR #10, w main od 20.12.2026)

| Nr | Co | Jak działa |
|---|---|---|
| 2 | CI dla projektów, bez wymaganej akceptacji | `.claude/templates/ci/ci.yml`: typecheck, lint, testy, build i bramki domknięcia na każdym PR-ze. Instrukcja w `.claude/templates/ci/README.md`: ochrona `main` wymaga tylko zielonego checka `sprawdzenie`, bez CODEOWNERS i bez wymaganej akceptacji (`/dev-pr` scala z konta operatora). Kopiujesz plik i klikasz ochronę sam. |
| 4 | Test przed poprawką także przy P2 | Fix pisze test odtwarzający defekt przed poprawką przy P1 i przy P2 typu KOD z osi correctness i security (review oddaje oś findingu). K-6 uruchamia te testy na kodzie sprzed poprawki; brak dowodu idzie do tury poprawek. Liczby w sekcji „Test przed poprawką” podsumowania zadania i w telemetrii (`fix.p2_z_testem`). |
| 9 | Ostrzeżenie przy planie UI bez `[E2E]` | `plan.mjs sprawdz` dodaje uwagę (nie błąd), gdy plan ma `dotyka_ui: tak` albo IU u buildera UI/fullstack, a nie ma żadnej linii `[E2E]`. `/dev-plan` dopisuje scenariusz albo podaje powód w handoffie. |

## Zrobione (PR #11, w main od 20.12.2026)

| Nr | Co | Jak działa |
|---|---|---|
| 6 | Skuteczność recenzentów w telemetrii | Review liczy dla każdej osi, ile uwag P1/P2 zgłosiła, ile obroniło się przed sceptykiem, ile obalił i ile obniżył. Fix zwraca numery uwag, które zostały otwarte, więc autopilot liczy naprawione per oś. Skan PR przypisuje wątki bota do osi: błąd w kodzie buildu, którego oś nie zgłosiła, to „przepuszczone”, a wątek przy zarzucie obalonym przez sceptyka to błąd sceptyka. Raport telemetrii (sekcja 4) ma zestawienie per oś i wiersz sceptyka. Liczby pojawią się dla faz i PR-ów po tej zmianie. |
| 5 | Testy własności | Nowy typ scenariusza `[Własność]`: jedno zdanie reguły dla każdego wejścia, przy migracji danych w wersji różnicowej (stara i nowa wersja dają ten sam wynik). `plan.mjs sprawdz` daje uwagę przy IU z pieniędzmi, uprawnieniami, migracją danych albo parsowaniem i datami bez `[Własność]`, wymaga pliku testu i fast-check w projekcie (albo wiersza `package.json` w IU). Builder pisze test na fast-check razem z kodem, a recenzent testów zgłasza P2 przy braku testu, generatorze bez granic albo obniżonej liczbie przebiegów. |

## Do zrobienia

1. **Decyzja o trybie „blokada” testów na koniec odpowiedzi** (ok. 3.01.2027). Po dwóch tygodniach obserwacji:
   `node .claude/hooks/stop-testy.mjs --podsumowanie` w projektach. Gdy testy rzadko padają bez powodu, w `.claude/projekt.json`
   ustawiasz `"testyNaKoniec": "blokada"`. To domknięcie punktu 3, nie nowa praca.
2. **Punkt 10: kilka zadań naraz — odłożony.** Krok 1 (koordynator, dwa etapy w osobnych kopiach repo) był w main
   w PR #12 i został wycięty 20.12.2026: plan powstaje zawsze dla jednego etapu, a plan następnego zwykle wymaga
   wykonanego poprzedniego, więc para gotowych planów w praktyce się nie zdarza. Cofnięcie to PR #13. Kod i projekt leżą
   na gałęzi `claude/archiwum-rownolegle-etapy`, do wzięcia, gdy znajdzie się zastosowanie (np. dwa tory w obrębie
   jednego etapu).

## Druga lista: koszt i czas autopilota (21.12.2026)

Źródła: analiza telemetrii z 9.10–20.12.2026 (7 projektów, 45 runów autopilota, 133 fazy) oraz notatka o zbędnych
zabezpieczeniach w harnessach agentów. Stan na 21.12.2026: punkty 1–6 i kontrola naprawy są w `main`, punkty 7 i 8
czekają na dane.

### Zrobione (w main od 21.12.2026)

| Nr | PR | Co | Jak działa |
|---|---|---|---|
| 1 | #14 | Fale budowania | Planner fazy dzieli jednostki na fale. Jednostki, które od siebie nie zależą, budują się naraz, a zależne czekają na swoją falę. |
| 3 | #15 | `/dev-pr`: tury w workflowie | Czekanie na bota i tury poprawek prowadzi workflow jednym wywołaniem (etap `tury`), a nie sesja główna. Sesja dostaje wynik na końcu. |
| 2 | #16 | Testy dopisuje builder | Builder przed oddaniem jednostki uruchamia Strykera na swoich plikach (`bramki.mjs --stryker-pliki`) i dopisuje brakujące testy. Wynik oddaje w polu `testyJednostki`. |
| 5 | #16 | Notatki między jednostkami | Builder zapisuje uwagę dla kolejnej jednostki w polu `dlaJednostek`. Workflow dokleja ją builderom późniejszych fal i zamyka. Uwaga, której nie było komu doręczyć, wraca do następnych kroków autora. |
| 6 | #16 | Blokada testów akceptacyjnych | Mały zestaw testów w `tests/akceptacja` i odcisk planu zatwierdzasz komendą w terminalu. Od tej chwili Claude nie zmieni tych plików ani manifestu `.claude/akceptacja.json`, a bramka `akceptacja` uruchamia zestaw przy domknięciu fazy i po naprawie. Opis: `/dev-plan` krok 6.6b i `.claude/skills/dev-plan/references/testy-akceptacyjne.md`. |
| 4 | #16 | Baza testowa dla builderów danych | `.claude/scripts/baza/baza-testowa.mjs` stawia tymczasową bazę (PGlite z paczek projektu i atrapy Supabase), nakłada migracje i seed, uruchamia asercje SQL. Builder podaje w polu `baza`, na czym sprawdzał. Uwaga o braku bazy powstaje raz na fazę i tylko wtedy, gdy bazy nie było. |
| — | #16 | Miary zmian | Raport telemetrii ma sekcję 10: te same liczby dla faz sprzed zmian i po zmianach, z punktami odniesienia z analizy. |
| — | #17 | Kontrola naprawy | Naprawiacz od razu poprawia opisy zmienionego kodu i szuka starej nazwy w całym repo, razem z `docs/` i `CLAUDE.md`. Tura poprawek, w której zostały same opisy, biegnie na niskim wysiłku. |

### Czeka na dane

| Nr | Co | Na co czeka |
|---|---|---|
| 7 | Recenzja na miarę fazy (jeden łączony recenzent dla małych faz) | Na ustalenie progu „małej fazy” i na powtórzenie recenzji na zakończonych fazach, żeby sprawdzić, czy łączony recenzent znajduje to samo. |
| 8 | Skład recenzentów (które osie zostają) | Na dane o skuteczności osi z telemetrii (PR #11). Pierwszy odczyt po ok. 30 fazach, decyzja o cięciu osi po ok. 10 PR-ach z botem. |

### Odpadło

- **Niższy wysiłek builderów i naprawiacza.** Zostają na `high` (decyzja z 21.12.2026: tam pracują najlepiej).

### Jak sprawdzić, czy zmiany coś dają

Po `/sync-template` i kilku fazach w projekcie:

```bash
node .claude/scripts/telemetria/raport.mjs --od <data> --do <data> [--projekt nazwa]
```

Sekcja 10 pokazuje fazy „przed” i „po” (po = planner zwrócił fale budowania). Punkty odniesienia z analizy:

| Punkt sekcji 10 | Co mierzy | Było |
|---|---|---|
| a | fale budowania | 95 z 99 faz wielojednostkowych szeregowo, budowanie 22 min z 48 min fazy |
| b | testy dopisuje builder | oś testów: 4,1 uwagi P1/P2 na fazę |
| c | notatki między jednostkami | 183 uwagi builderów w runie 11 faz, z tego 63 dla kolejnej jednostki |
| d | baza testowa | 24 uwagi o braku bazy w runie 11 faz |
| e | testy akceptacyjne | brak (nowa bramka) |
| f | `/dev-pr` | 58 tur sesji (mediana), sesja 110 M jednostek w 3 miesiące |
| g | kontrola naprawy | 1,9 pozycji K-4 i K-5 na fazę (227 z 424 pozycji) |

Żaden punkt drugiej listy nie przeszedł jeszcze prawdziwego autopilota w projekcie. Pierwsze fazy po synchronizacji
warto obejrzeć: kilku builderów naraz w jednym drzewie, Stryker builderów w falach, pełny `/dev-pr` z etapem `tury`
i przebieg z zatwierdzonym zestawem akceptacyjnym.

## Trzecia lista: weryfikacja i recenzja (22.12.2026)

Źródło: porównanie z dwoma artykułami zespołu Claude Code (weryfikacja, code review).

| Co | Jak działa | Jak sprawdzić, czy coś daje |
|---|---|---|
| Reguły z przeoczeń bota | 26 klas błędów z co najmniej 2 PR-ów (Vibersi, dashboard). Recenzent dostaje tylko pasujące do zmian fazy. | `grep -rhoE "\(regula [a-z-]+\)" docs/*/*/review-faza-*.md \| sort \| uniq -c` w projekcie i liczba nowych przeoczeń z tych klas w `przeoczenia.mjs zbierz` |
| Ten sam błąd w innych miejscach | Naprawiacz szuka kopii błędu w plikach zadania, kontrola naprawy to sprawdza. Kolejna część PR jest sprawdzana pod kątem klas z poprzednich części. | Uwagi bota o klasie znanej z wcześniejszej części: było 24 z 55 |
| Zestaw próbny | `proba-recenzji/`: faza z 20 błędami i faza czysta, porównanie szablonu przed zmianą i po niej. | Tabela wyników w `proba-recenzji/README.md` |
| Ryzyko przed merge'em | Sekcja „Ryzyko i cofnięcie” w opisie PR i w pytaniu o merge, liczona skryptem z diffu. | Czytasz ją przy pytaniu o merge |

Reguły w próbie nie dały wyraźnej różnicy, bo recenzenci bez nich też znajdowali prawie wszystko. O tym, czy zostają,
rozstrzygną PR-y w projektach.

## Co musisz pamiętać jako operator

- Zmiany hooków, ustawień `.claude/` i konfiguracji bramek w projekcie robisz sam albo przez `/sync-template`. Gdy chcesz,
  żeby zrobił to Claude, uruchom sesję ze zmienną `CLAUDE_BLOKADY_BRAMEK=wylaczone`.
- CI w projekcie włączasz sam: kopia `.claude/templates/ci/ci.yml` do `.github/workflows/` i ochrona gałęzi `main`
  z wymaganym checkiem `sprawdzenie` (kroki w `.claude/templates/ci/README.md`).
- Tryb testów na koniec odpowiedzi ustawiasz w `.claude/projekt.json` (`obserwacja`, `blokada`, `wylaczone`).
- Sekcje „Commity bez sprawdzenia” w opisie PR i „Niestabilne testy” w podsumowaniu zadania czytasz jak listę do decyzji:
  same niczego nie blokują.
- Blokada testów akceptacyjnych działa dopiero po zatwierdzeniu zestawu. Zatwierdzasz sam, w terminalu projektu:
  `node .claude/scripts/bramki/akceptacja.mjs zatwierdz --plan docs/plans/<plik>.md --komenda "<komenda zestawu>"`.
  Claude tej komendy nie uruchomi (ani `zdejmij`). Stan pokazuje `akceptacja.mjs status`.
- Baza tymczasowa dla builderów danych wymaga paczki `@electric-sql/pglite` w `devDependencies` projektu. Bez niej
  builder zgłasza brak bazy.
