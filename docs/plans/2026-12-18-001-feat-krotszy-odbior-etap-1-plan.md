---
title: "feat: Krótszy odbiór po autopilocie — etap 1"
type: feat
status: active
date: 2026-12-18
origin: docs/reviews/2026-12-18-skrocenie-odbioru-po-autopilocie.md
design_md: null
figma_spec: null
figma_screens: {}
operator_prep: null
glebokosc: Głęboka
research_zewnetrzny: "nie — zmiana dotyczy maszynerii szablonu, repo ma wzorce bramek, skryptów i telemetrii, a kierunek rozstrzygnęła debata trzech modeli z 2026-12-18"
dotyka_ui: nie
---

# feat: Krótszy odbiór po autopilocie — etap 1

## Przegląd

Po autopilocie operator dostaje listę odbioru, na której każde porównanie ekranu z makietą jest jego pracą. Etap 1 oddaje
tę pracę agentowi w sesji odbioru (`/dev-smoke`) jako próbę z pomiarem, dodaje do faz autopilota dwie kontrole skryptem
(szerokości okna i teksty bez polskich znaków) i sprawia, że uwagi agentów budujących przestają ginąć w dzienniku zadania.

Wynik etapu 1 dla operatora: zamiast listy ekranów dostaje tabelę grup różnic według przyczyny, kilka decyzji i próbę
kontrolną do 18 punktów. Wynik dla etapu 2: zmierzony koszt oceny, odsetek pominięć i czas, który operator spędza w odbiorze.

## Ujęcie problemu

W projekcie aa-exam lista odbioru miała 135 punktów, z czego 117 to porównania z makietą. Autopilot przepuścił ekrany,
z których 63 różniły się od makiet (6 wspólnych przyczyn), bo tester fazy robi zrzut i nie ocenia, a agent budujący nie
ogląda swojego ekranu. Jedną z przyczyn (48 ekranów) agent budujący zapisał w dzienniku zadania i nikt jej nie podjął
(zob. źródło: docs/reviews/2026-12-18-skrocenie-odbioru-po-autopilocie.md, sekcje „Dane” i „Wynik debaty trzech modeli”).

## Śledzenie wymagań

- R1. W fazach autopilota działa przegląd szerokości 320–1440 px: przewijanie w bok, nachodzenie elementów, odstęp poniżej progu; znalezisko idzie do naprawy w tej samej fazie.
- R2. W fazach autopilota działa kontrola tekstów interfejsu bez polskich znaków; znalezisko idzie do naprawy w tej samej fazie.
- R3. Uwagi agentów budujących są podejmowane po fazie: mieszczące się w planie idą do naprawy w bieżącej fazie, wymagające decyzji poza planem stają się decyzją operatora, a niewykonane sprawdzenie trafia na listę odbioru jako pozycja do wykonania (przyjęte przez sesję 2026-12-18: pozycja do wykonania zamiast decyzji, bo sesja odbioru wykonuje ją sama). Uwaga dotycząca późniejszej fazy jest sprawdzana ponownie; przed walidacją końcową działa kontrola nierozliczonych uwag i nierozliczone trafiają na listę odbioru.
- R4. W `/dev-smoke` punkty wizualne ocenia agent; wyjątek „ocena punktów wizualnych” znika z listy czynności człowieka w wariancie web.
- R5. Ocena zaczyna się od dowodu stanu ekranu; brak stanu albo zrzutu daje wynik „niesprawdzone”, nigdy „zgodne”; oceniane są wszystkie punkty listy i wszystkie stany wymienione w punkcie.
- R6. Operator dostaje tabelę grup różnic według przyczyny w kodzie; każde odstępstwo jest w tabeli.
- R7. Agent sam naprawia tylko różnice jednoznaczne, gdy źródła są zgodne; sprzeczność albo brak źródła to decyzja operatora; każda samodzielna naprawa jest w tabeli i przechodzi krótkie review.
- R8. Próba kontrolna: operator ogląda do 18 losowych punktów uznanych przez agenta za zgodne; wynik jest alarmem, nie dowodem jakości.
- R9. Każde zatrzymanie operatora w `/dev-smoke` i `/dev-pr` jest mierzone: kategoria przyczyny i czas oczekiwania.
- R10. Koszt oceny wizualnej jest mierzony osobno od reszty sesji odbioru.
- R11. Odsetek pominięć oceny wizualnej jest mierzony podłożonymi usterkami, z podziałem na krytyczne i drobne.
- R12. Wariant Expo buduje się i przechodzi testy; ocena wyglądu zostaje tam przy operatorze.

## Granice zakresu

- Etap 2 (osobny plan, po wyniku próby): ocena wizualna w testerze każdej fazy, która buduje ekrany, razem z wcześniejszymi ekranami dotkniętymi zmianą wspólnego komponentu, z naprawą w pętli fazy.
- Etap 3 (osobny plan): czynności poza wyglądem — logowanie kontem testowym bez czytania haseł, izolacja baz dla danych testowych, lokalne sprawdzenie dokładnej wersji każdej części PR, kontrole produkcji bez zapisu.
- Wzorce zrzutów (zatwierdzony zrzut jako wzorzec dla kolejnych zadań) są odłożone.
- Przegląd szerokości działa tylko w fazie, w której startuje tester (faza ze scenariuszami w przeglądarce albo z makietami). Faza z samą zmianą interfejsu bez scenariuszy i makiet zostaje bez przeglądu do etapu 2, który i tak zmienia warunek startu testera.
- Ocena wizualna przez agenta dotyczy wariantu web. W wariancie Expo punkty wizualne nadal ocenia operator.
- Pole „Stany” punktu wizualnego zostaje wolnym tekstem; ustrukturyzowana lista stanów to etap 2.
- Narzędzie „makieta obok aplikacji” dostaje jedną zmianę: opcję startu, która pokazuje tylko punkty otwarte, żeby operator nie szukał punktów próby wśród wszystkich ekranów zadania (przyjęte przez sesję 2026-12-18). Strona, kolejka i parser punktów zostają bez zmian.
- Logowanie w ocenie wizualnej zostaje przy operatorze (jedno logowanie na konto w odbiorze); agent nie czyta haseł z plików środowiska.

## Kontekst i research

### Relevantny kod i wzorce

- `.claude/scripts/makieta/punkty.mjs` — parser punktów wizualnych: adnotacja `*(…)*` zaraz po checkboxie nie zmienia identyfikatora punktu; `[x]` bez końcówki „— zatwierdzone” czyta jako zgodny, `[x]` z tą końcówką jako odstępstwo, `[ ]` z inną adnotacją jako otwarty.
- `.claude/scripts/makieta/zapis-linii.mjs` — `zapiszDecyzje` (blokada, porównanie linii, zapis atomowy) i `adnotacjaDecyzji`; wzorzec zapisu do linii listy odbioru.
- `.claude/scripts/makieta/makieta.mjs` — polecenie `sprawdz --smoke --pola` zwraca tylko liczbę punktów i problemy (kształt przypięty testem), więc listę punktów z identyfikatorami daje nowe polecenie.
- `.claude/scripts/smoke/otwarte.mjs` — skrypt, który `/dev-smoke` i `/dev-pr` już wołają na starcie pracy z listą odbioru; miejsce na strażnika niecofniętych usterek.
- `.claude/scripts/bramki/testy-usuniete.mjs` — bramka statyczna bez zewnętrznego narzędzia; `.claude/scripts/bramki/eslint.mjs` — filtr trafień po liniach fazy.
- `.claude/scripts/e2e/adapter.mjs` (`probnyZrzut`, `NARZEDZIE_JAZDY`) — skrypt, który sam steruje przeglądarką w osobnej sesji z limitem czasu; nazwę narzędzia zna tylko adapter.
- `.claude/workflows/dev-docs-execute-wf.js` — `decyzjeBuilderow` i `wynikDomkniecia`: wzorzec czystej funkcji, która zbiera pole z wyników agentów budujących i oddaje je autopilotowi.
- `.claude/workflows/dev-autopilot-wf.js` — `zapiszDecyzje`, `wierszDecyzji` i sekcja `## Decyzje operatora` w `known-issues.md`: istniejąca droga od autopilota do „Decyzji przed PR” na liście odbioru; `pozycjeOperatora` dla pozycji z prefiksem operatora w wyniku fixa.
- `.claude/scripts/telemetria/skill.mjs` i `planowanie.mjs` — epizod skilla liczony z transkryptu sesji, bez zapisu zdarzeń przez skill.
- `.claude/scripts/pr/po-archiwum.mjs` — zbiera linie „Sprawdzone:” ze wszystkich commitów-znaczników, więc krótkie review może biec w odbiorze więcej niż raz.
- `.claude/templates/smoke-autopilot/przygotuj-kopie.sh` i `docs/reviews/2026-09-19-analiza-pipeline/skrypty/e5_21_kanarki.py` — precedensy próby z celowo wprowadzonym defektem i kryterium ustalonym przed biegiem.

### Wiedza instytucjonalna

- Repo szablonu nie ma `docs/learned-patterns.md` ani `docs/solutions/`; wiedza jest w testach kontraktu (`.claude/workflows/__tests__/`, `stacks/**/__tests__/`) i w `docs/reviews/`.
- Rdzeń `.claude/skills/dev-smoke/SKILL.md` nie może zawierać nazwy narzędzia przeglądarki ani odwołań do narzędzia makiet (testy `sloty-skilli.test.mjs` i `stacks/expo/__tests__/skille.test.mjs`); polecenia narzędzi stoją w slocie `references/stack.md`.
- Strażnik słów (`stacks/straznik.json`) zakazuje nazwy narzędzia przeglądarki web w rdzeniu poza slotami i wyjątkami; skrypt rdzenia bierze nazwę narzędzia z adaptera.
- Testy rdzenia (`.claude/**/__tests__`) biegną także na zbudowanym wariancie Expo (`stacks/testuj-wariant.mjs`), w którym plików tylko-web nie ma. Asercje o plikach tylko-web stoją w `stacks/web/__tests__/`, a o wariancie Expo w `stacks/expo/__tests__/`.
- Workflowy `.claude/workflows/*.js` są samowystarczalne: nazwy bramek i schematy są w nich kopiowane, a zgodność kopii pilnują testy.
- Hook albo skill, który zostawia nieśledzony plik w drzewie projektu, zatrzymuje autopilota i `/dev-pr`; pomiary idą do magazynu `~/.claude/telemetry/`.
- Obraz w kontekście sesji głównej kosztuje ok. 2,5 tys. tokenów w każdej kolejnej turze (`.claude/skills/makieta/SKILL.md`), więc ocenę obrazów robi podagent, a sesja dostaje tekst.

## Kluczowe decyzje techniczne

- Kolejność faz od ulgi operatora do ryzyka maszynerii: ocena w odbiorze, pomiar, kontrole skryptem, uwagi agentów budujących. Zmiana pętli faz autopilota jest ostatnia, bo ma najwięcej testów kontraktu i każda wcześniejsza faza działa bez niej.
- Ocenę robi nowa rola `oceniacz-wizualny` wołana z sesji odbioru narzędziem `Agent`: obrazy nie trafiają do kontekstu sesji głównej, koszt da się policzyć per typ podagenta, a etap 2 wywoła tę samą rolę z workflowu.
- Werdykt trafia do linii listy odbioru jako adnotacja zaraz po checkboxie, zapisywana skryptem zaraz po powrocie roli: parser punktów i narzędzie makiet czytają linię bez zmian, a przerwana sesja nie traci oceny. Punkt „niesprawdzony” i punkt z nierozstrzygniętą różnicą zostają otwarte (`[ ]`); decyzja o grupie zamyka wszystkie punkty grupy jednym poleceniem (przyjęte przez sesję 2026-12-18).
- Logowanie w ocenie: operator loguje się raz na konto w oknie sesji, jak dziś; sesja zapisuje stan przeglądarki do pliku poza repo i podaje go każdemu wywołaniu roli. Rola nie czyta plików środowiska; bez działającego stanu zwraca „niesprawdzone” (przyjęte przez sesję 2026-12-18: zgodne z dzisiejszą regułą „hasło wpisuje operator”, logowanie bez operatora to etap 3).
- Próba kontrolna działa przy każdym odbiorze z punktami wizualnymi, dopóki plan etapu 2 jej nie zmieni: do 18 punktów, bo przy zerze pominięć w próbie 18 punktów górna granica odsetka pominięć to ok. 15%, a po trzech zadaniach ok. 5%. „Odstępstwo OK” operatora na punkcie próby liczy się jako pominięcie agenta (przyjęte przez sesję 2026-12-18).
- Podłożone usterki powstają w drzewie roboczym projektu i są cofane skryptem, nie na kopii projektu. Kopia wymagałaby drugiego serwera, drugiego portu i plików środowiska, a odbiór już ma działającą aplikację. Zabezpieczenia: start tylko na plikach bez zmian w gicie, klucz z oryginalną treścią poza repo, cofnięcie sprawdzane gitem, a `/dev-smoke` i `/dev-pr` na starcie wykrywają niecofnięty klucz i cofają usterki, zanim zaproponują commit (przyjęte przez sesję 2026-12-18).
- Pomiar pominięć biegnie tylko na polecenie operatora, po próbie kontrolnej i po commicie listy odbioru; sesja sama nie zmienia kodu projektu na potrzeby pomiaru (przyjęte przez sesję 2026-12-18).
- Przyczyna zatrzymania operatora pochodzi z nagłówka pytania (`header` narzędzia `AskUserQuestion`), a czas z różnicy znaczników w transkrypcie. Skill niczego nie zapisuje do plików projektu.
- Agent budujący dostaje nowe pole `doPodjecia` na niewykonane sprawdzenia i znane, nienaprawione usterki; fragment o niewykonanych sprawdzeniach znika z opisu pola `odchylenia`. Śledzone po identyfikatorze są `doPodjecia` i `nastepneKroki`. Odchylenia nie są śledzone (w aa-exam jedna jednostka miała 5–8 odchyleń informacyjnych, czyli ok. 200 pozycji na zadanie), ale recenzent zgodności z planem czyta wpisy dziennika bieżącej fazy i może zgłosić finding z odchylenia, które opisuje usterkę (przyjęte przez sesję 2026-12-18: tak plan pokrywa uzgodnienie z dokumentu źródłowego o przeglądzie odchyleń bez śledzenia każdego z nich).
- Uwagę rozlicza recenzent zgodności z planem przez zwykły finding z prefiksem identyfikatora uwagi; schemat findingów review się nie zmienia. Uwaga bez findingu zostaje otwarta i wraca w review kolejnych faz, a przed walidacją końcową rozstrzyga ją jeden agent kontroli. Uwaga podjęta findingiem, którego fix nie naprawił, wraca do otwartych.
- Decyzje z uwag nie zmieniają bramki fazy w raporcie przebiegu (jak dzisiejsze decyzje z review); operator dostaje każdą na liście odbioru (przyjęte przez sesję 2026-12-18).
- Bramka polskich znaków stawia na pewność trafienia: słownik częstych słów interfejsu zapisanych bez znaków, sprawdzany tylko w tekstach dla człowieka. Tekst celowo zapisany bez znaków (dosłowny tekst z planu, nazwa własna) agent domknięcia dopisuje do listy wyjątków projektu i zgłasza jako decyzję autopilota, więc fałszywe trafienie nie zatrzymuje przebiegu, a operator widzi każdy wyjątek w odbiorze.
- Celowe trafienie przeglądu szerokości (np. przyciski segmentowe bez odstępu) kończy jako decyzja operatora; odpowiedź „zostaw” dopisuje wyjątek czytany przez skrypt, więc trafienie nie wraca w kolejnych zadaniach. W tym samym przebiegu agent naprawy rozpoznaje wcześniejszą decyzję o tym samym trafieniu i nie zmienia układu ani nie dopisuje drugiej decyzji.

## Rejestr stałych

| Stała | Wartość | Plik | IU-źródło | Konsumenci |
|---|---|---|---|---|
| `ROZMIAR_PROBY` | `18` | `.claude/scripts/makieta/werdykty.mjs` | IU-1 | IU-1, IU-2 |
| `WYNIKI_OCENY` | `zgodne`, `niesprawdzone`, `roznica` | `.claude/scripts/makieta/werdykty.mjs` | IU-1 | IU-1, IU-2 |
| `DECYZJE_PUNKTOW` | `zostaw`, `odloz` | `.claude/scripts/makieta/werdykty.mjs` | IU-1 | IU-1, IU-2 |
| `KATEGORIE_ZATRZYMAN` | `Decyzja`, `Wygląd`, `Urządzenie`, `Poczta`, `Hasło`, `Konsola`, `Produkcja`, `Płatność`, `PR`, `Inne` | `.claude/scripts/telemetria/zatrzymania.mjs` | IU-3 | IU-3 |
| `LIMIT_CZEKANIA_S` | `900` | `.claude/scripts/telemetria/zatrzymania.mjs` | IU-3 | IU-3 |
| `ILE_USTEREK` | `10` | `.claude/scripts/makieta/usterki.mjs` | IU-4 | IU-4 |
| `ILE_KRYTYCZNYCH` | `5` | `.claude/scripts/makieta/usterki.mjs` | IU-4 | IU-4 |
| `MIN_KRYTYCZNYCH_DO_WYNIKU` | `3` | `.claude/scripts/telemetria/raport-sekcje.mjs` | IU-4 | IU-4 |
| `SZEROKOSCI_PRZEGLADU` | `320, 375, 390, 768, 1024, 1280, 1440` | `.claude/scripts/e2e/szerokosci.mjs` | IU-6 | IU-6, IU-7 |
| `PROG_ODSTEPU_PX` | `4` | `.claude/scripts/e2e/szerokosci-ocena.mjs` | IU-6 | IU-6 |
| `ZRODLO_UWAGI` | `uwaga buildera` | `.claude/workflows/dev-autopilot-wf.js` | IU-10 | IU-10 |

## Otwarte pytania

### Rozwiązane podczas planowania

- Gdzie biegnie przegląd szerokości: w testerze fazy, po scenariuszach, bo bramki domknięcia biegną przed startem serwera aplikacji, a tester ma zalogowaną sesję przeglądarki.
- Skąd przegląd bierze trasy: tester podaje trasy, które odwiedził w scenariuszach i makietach fazy; lista tras fazy nie istnieje w żadnym pliku zadania.
- Czy nowy wynik „niesprawdzone” wymaga zmiany parsera punktów: nie, zostaje linią otwartą z adnotacją.
- Czy slot Expo sesji odbioru wymaga zmiany: nie, rdzeń odsyła do sekcji „Punkty wizualne”, która w slocie Expo mówi, że ocenia operator.
- Rodzina ekranu: punkty listy odbioru o tej samej trasie.
- Zrzuty oceny: poza repo, w katalogu stanu narzędzia makiet; do repo trafiają tylko zrzuty punktów z różnicą.
- Autopilotem czy w sesji: plan zmienia pliki, z których korzysta autopilot w trakcie biegu (workflowy, role agentów), więc wykonanie idzie w sesji, jednostka po jednostce, jak poprzednie plany szablonu.

### Odroczone do implementacji

- Skład słownika bramki polskich znaków i reguła rozpoznania „tekstu dla człowieka” — dobierane na fixture'ach z realnych przypadków („Powod:”, „lacznie”), z testem braku trafień na ścieżkach, kluczach i identyfikatorach.
- Sposób wywołania stanu ładowania w przeglądarce (opóźniona odpowiedź): narzędzie nie ma gotowego polecenia; do sprawdzenia skrypt startowy strony opóźniający `fetch`. Gdy się nie uda, stan ładowania dostaje wynik „niesprawdzone” z tym powodem i idzie ścieżką punktów niesprawdzonych z IU-2.
- Czy finding testera typu E2E bez linii `checkbox:` przechodzi księgowanie review bez zmian; gdy nie, finding przeglądu szerokości dostaje typ KOD i wyjątek od weryfikacji sceptyka.
- Czy podbicie wersji rekordu telemetrii przeliczy stare epizody, których transkrypty już nie istnieją; rekordy bez transkryptu zostają w starej wersji bez nowych pól.
- Dokładna lista wzorców mutacji wyglądu w katalogu usterek — zależy od tego, które klasy Tailwinda występują w plikach ekranów projektu próbnego.

## Wymagania wstępne operatora

Brak — wykonanie może startować od razu. Próba na projekcie z makietami jest krokiem po fazach 1 i 2 (pola „Operator checklist” w IU-2 i IU-4).

## Implementation Units

### Faza 1 — Ocena wyglądu w odbiorze

**Zależy od:** Brak

- [x] **IU-1: Werdykty agenta w liniach listy odbioru i próba kontrolna**

**Cel:** Skrypt podaje listę punktów wizualnych, zapisuje werdykty oceny i decyzje o grupach do linii punktów, losuje próbę kontrolną i podaje podsumowanie.

**Wymagania:** R5, R6, R8

**Zależności:** Brak

**Pliki:**

| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |
|---|---|---|---|---|
| Stwórz | `.claude/scripts/makieta/werdykty.mjs` | 0 → 225 | — | nowy |
| Modyfikuj | `.claude/scripts/makieta/zapis-linii.mjs` | 151 → 190 | — | zostaje |
| Modyfikuj | `.claude/scripts/makieta/makieta.mjs` | 188 → 240 | — | zostaje |
| Modyfikuj | `.claude/scripts/makieta/serwer.mjs` | 260 → 272 | — | zostaje |
| Stwórz | `.claude/scripts/makieta/__tests__/tylko-otwarte.test.mjs` | 0 → 80 | — | nowy |
| Test (unit) | `.claude/scripts/makieta/__tests__/werdykty.test.mjs` | 0 → 295 | — | nowy |
| Test (unit) | `.claude/scripts/makieta/__tests__/zapis-linii.test.mjs` | 198 → 240 | — | zostaje |

**Rozmiar:** zostaje w całości (7 plików, 14 scenariuszy) — lista, zapis, decyzja grupy i próba czytają i piszą te same adnotacje jednej linii; rozdzielenie dałoby dwie jednostki zmieniające te same trzy pliki.

**Delegate to:** feature-builder-data

**Skills in play:** supabase-dev-guidelines, security, sentry-integration

**Podejście:**
- Wszystkie nowe polecenia to podkomendy `makieta.mjs werdykty --smoke <plik>`; polecenie `sprawdz` i jego wynik zostają bez zmian.
- `--lista` zwraca JSON punktów wizualnych: identyfikator, status, ostatnia adnotacja oceny (wynik, grupa, czy punkt próby), trasa, okno, makieta, ścieżka opisu ekranu (pole `spec` z istniejącego `zrodlaMakiet`) oraz pola „Wejście”, „Porównaj”, „Stany”. Sesja odbioru bierze z niej identyfikatory i opis ekranu dla roli oraz stan przy wznowieniu (przyjęte przez sesję 2026-12-18).
- Bez flagi polecenie czyta z wejścia standardowego tablicę JSON `[{punkt, wynik, grupa?, notatka?}]` i zapisuje każdą pozycję przez istniejący `zapiszDecyzje` (blokada, porównanie linii, zapis atomowy). Dozwolone wyniki to `WYNIKI_OCENY = ['zgodne', 'niesprawdzone', 'roznica']` z `.claude/scripts/makieta/werdykty.mjs` (to źródło stałej).
- `zgodne` zamyka punkt (`[x]`); `niesprawdzone` i `roznica` zostawiają punkt otwarty (`[ ]`). Adnotacja stoi zaraz po checkboxie, przed wcześniejszymi adnotacjami, więc identyfikator punktu i pola „Wejście”, „Porównaj”, „Stany” się nie zmieniają. Bieżący wynik punktu to adnotacja stojąca najbliżej checkboxa.
- `niesprawdzone` wymaga pola `notatka` z powodem; brak daje błąd wejścia (kod 2) i żadna linia nie jest zapisana. `roznica` można zapisać bez grupy (zaraz po powrocie roli) i drugi raz z polem `grupa` (`G1`, `G2`, …), gdy sesja pogrupuje różnice.
- Punkt otwarty z adnotacją próby nie przyjmuje werdyktu agenta: pozycja jest pomijana i wymieniona w wyniku w polu `pominiete` z powodem.
- `--grupa G<n> --decyzja <zostaw|odloz> [--etykieta <etap>]` oraz `--punkty <id,…> --decyzja <zostaw|odloz> [--etykieta <etap>]` zamykają wskazane punkty: `zostaw` daje `[x]` z adnotacją kończącą się „— zatwierdzone” (istniejąca decyzja odstępstwa, narzędzie makiet pokaże „odstępstwo”), `odloz` daje `[x]` z adnotacją odłożenia. Wartości z `DECYZJE_PUNKTOW = ['zostaw', 'odloz']` (stała w `werdykty.mjs`). Punkty grupy skrypt znajduje po adnotacji różnicy z numerem grupy (przyjęte przez sesję 2026-12-18).
- Skrypt zapisuje adnotację tylko z kompletem wartości i tylko na punkcie w stanie, który tekst adnotacji opisuje (przyjęte przez sesję 2026-12-18): brak `--etykieta` daje etykietę „następny etap” (jak w rdzeniu sesji odbioru); `zostaw` bierze numer grupy z bieżącej adnotacji punktu, a punkt bez grupy trafia do pola `pominiete` z powodem; `odloz` działa na każdym otwartym punkcie z adnotacją różnicy albo niesprawdzenia.
- `--proba` losuje `ROZMIAR_PROBY = 18` punktów (albo wszystkie, gdy jest ich mniej) spośród zamkniętych z adnotacją oceny agenta i otwiera je ponownie z adnotacją próby. Polecenie jest powtarzalne: gdy lista ma już punkty próby losowej, zwraca je bez nowego losowania. `--ziarno` ustala losowanie dla testu.
- `--proba --punkty <id,…>` otwiera wskazane punkty z adnotacją dogrywki (rodzina ekranu po pominięciu w próbie); punkt, który ma już adnotację próby albo dogrywki, i punkt, którego bieżący wynik to nie „zgodne — ocena agenta”, trafiają do pola `pominiete` z powodem.
- `--podsumowanie` zwraca liczby: zgodne, niesprawdzone (z powodami), różnice per grupa, punkty zatwierdzone i odłożone decyzją oraz osobno próbę losową i dogrywkę. Wynik punktu próby ma cztery wartości: czeka na operatora, potwierdzony (operator kliknął „Zgodne”), odstępstwo i błąd; odstępstwo i błąd liczą się jako pominięcia agenta, a punkty czekające nie wchodzą do odsetka pominięć. Liczy się historia adnotacji, nie bieżący status (przyjęte przez sesję 2026-12-18): punkt, który po adnotacji próby dostał kiedykolwiek adnotację zgłoszonego błędu albo odstępstwa, zostaje pominięciem także po poprawce i późniejszym „Zgodne”; punkt czeka, gdy jego najnowszą adnotacją jest adnotacja próby. Punkt próby rozpoznaje po adnotacji próby, która zostaje w linii po decyzji operatora.
- Notatka przechodzi przez istniejący `oczyscNotatke` (neutralizacja znaczników listy odbioru).
- Polecenie startu narzędzia makiet dostaje opcję `--tylko-otwarte`: serwer wysyła wtedy stronie tylko punkty o statusie otwartym, a licznik ekranów liczy tylko je. Bez opcji narzędzie działa jak dotąd.
- Parser `punkty.mjs`, strona i kolejka narzędzia makiet zostają bez zmian.

**Zmiany względem podejścia (przyjęte przez sesję 2026-12-18, po dwóch turach niezależnego review):**
- Punkt z różnicami w kilku grupach: w tablicy wejściowej stoi kilka razy, po jednej pozycji na grupę (komplet jego grup), a linia dostaje po jednej adnotacji na grupę. Decyzja o jednej grupie zostawia punkt otwarty i powtarza pozostałe przed sobą (pole `czekaja`); punkt zamyka decyzja o ostatniej. `--punkty` bez `--grupa` rozstrzyga wszystkie grupy punktu. Pole `odciete` wymienia grupy, które nowy zapis zastąpił.
- Werdykt agenta nie nadpisuje decyzji operatora: punkt zatwierdzony, odłożony, zgłoszony jako błąd, po poprawce zgłoszenia i punkt próby trafiają do `pominiete`; punkt potwierdzony przez operatora przyjmuje tylko różnicę. Otwarty punkt próby, na którym agent znalazł różnicę po „Zgodne” operatora, jest zwykłym punktem z różnicą.
- Zgłoszenie operatora dostaje decyzję poleceniem `--punkty <id> --grupa G<n> --decyzja …` (numer z tabeli grup).
- Wszystkie linie jednego polecenia zapisuje jeden zapis atomowy (`zapiszPunkty` w `zapis-linii.mjs`); `zapiszDecyzje` jest jego przypadkiem dla jednego punktu. Przerwane losowanie nie zostawia niepełnej próby.
- `--lista` przyjmuje `--punkty` i zwraca `katalogStanu` (prawa 0700, bo leży w nim zapisane logowanie), a w ocenie `grupy`, `powod`, `biezaca` (czy po ocenie nie decydował operator), `ileRazyNiesprawdzone` i `proba`. `notatka` poza wynikiem `niesprawdzone` to błąd wejścia.
- `--podsumowanie` liczy też punkty potwierdzone przez operatora, zgłoszone, czekające w próbie i nieocenione.
- `--tylko-otwarte`: punkt zamknięty w trakcie przeglądu zostaje na stronie. Bez tego strona, której ta jednostka nie zmienia, pokazałaby makietę następnego ekranu przy ramkach na starej trasie.

**Teksty (verbatim):**
- Adnotacja zgodnego: `*(RRRR-MM-DD: zgodne — ocena agenta)*`
- Adnotacja niesprawdzonego: `*(RRRR-MM-DD: niesprawdzone — <powód>)*`
- Adnotacja różnicy przed grupowaniem: `*(RRRR-MM-DD: różnica — grupa do ustalenia)*`
- Adnotacja różnicy z grupą: `*(RRRR-MM-DD: różnica → grupa G<n>)*`
- Adnotacja zatwierdzenia: `*(RRRR-MM-DD: odstępstwo G<n>, decyzja operatora — zatwierdzone)*`
- Adnotacja odłożenia: `*(RRRR-MM-DD: odłożone do <etykieta>, decyzja operatora)*`
- Adnotacja próby: `*(RRRR-MM-DD: próba kontrolna — agent ocenił jako zgodne)*`
- Adnotacja dogrywki: `*(RRRR-MM-DD: dogrywka próby — agent ocenił jako zgodne)*`

**Wzorce do naśladowania:**
- `.claude/scripts/makieta/zapis-linii.mjs`
- `.claude/scripts/makieta/__tests__/zapis-linii.test.mjs`

**Scenariusze testowe:**
- [Unit] `--lista` zwraca dla każdego punktu identyfikator zgodny z parserem, trasę, okno, ścieżkę opisu ekranu i trzy pola, a dla punktu z adnotacją różnicy numer grupy
- [Unit] werdykt `zgodne` zamyka punkt, a `statusLinii` czyta linię jako zgodną; identyfikator punktu przed zapisem i po zapisie jest ten sam
- [Unit] werdykty `niesprawdzone` i `roznica` zostawiają linię otwartą, a `sprawdz --smoke --pola` nadal zwraca wynik bez problemów
- [Unit] `niesprawdzone` bez powodu kończy się kodem 2 i plik listy odbioru jest bez zmian
- [Unit] `roznica` zapisana bez grupy i ponownie z grupą daje bieżący wynik z numerem grupy
- [Unit] `--grupa G1 --decyzja zostaw` zamyka wszystkie punkty grupy, a `statusLinii` czyta je jako odstępstwo; punkty innych grup zostają bez zmian
- [Unit] `--punkty … --decyzja odloz --etykieta etap-2` zamyka wskazane punkty z adnotacją odłożenia, a bez etykiety wpisuje „następny etap”
- [Unit] `--punkty … --decyzja zostaw` na punkcie bez grupy niczego nie zapisuje i wymienia punkt w polu `pominiete`
- [Unit] `--proba` z tym samym ziarnem wybiera te same punkty, przy 5 punktach zgodnych wybiera 5, a drugie wywołanie nie losuje kolejnych
- [Unit] werdykt agenta dla otwartego punktu próby jest pomijany i wymieniony w polu `pominiete`
- [Unit] `--proba --punkty` otwiera wskazane punkty jako dogrywkę, a `--podsumowanie` liczy próbę losową i dogrywkę osobno
- [Unit] `--podsumowanie` liczy punkt próby z decyzją odstępstwa i punkt zgłoszony jako błąd jako pominięcia, a punkt, którego najnowszą adnotacją jest adnotacja próby, jako czekający
- [Unit] punkt próby ze zgłoszonym błędem, potem poprawiony i potwierdzony przez operatora, nadal liczy się jako pominięcie
- [Unit] narzędzie uruchomione z `--tylko-otwarte` wysyła stronie tylko punkty otwarte, a bez opcji wszystkie

**Weryfikacja:**
- `node --test .claude/scripts/makieta/__tests__/werdykty.test.mjs .claude/scripts/makieta/__tests__/zapis-linii.test.mjs .claude/scripts/makieta/__tests__/tylko-otwarte.test.mjs` przechodzi
- `pnpm test` przechodzi (pozostałe testy narzędzia makiet zielone)
- `pnpm typecheck` przechodzi bez błędów

- [x] **IU-2: Rola oceniacza i procedura oceny w sesji odbioru**

**Cel:** Sesja `/dev-smoke` w wariancie web ocenia punkty wizualne rolą `oceniacz-wizualny`, grupuje różnice, naprawia jednoznaczne i oddaje operatorowi decyzje oraz próbę kontrolną.

**Wymagania:** R4, R5, R6, R7, R8, R12

**Zależności:** IU-1

**Pliki:**

| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |
|---|---|---|---|---|
| Stwórz | `.claude/agents/oceniacz-wizualny.md` | — → — | — | nowy |
| Modyfikuj | `.claude/skills/dev-smoke/SKILL.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/skills/dev-smoke/references/stack.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/skills/dev-docs-complete/references/stack.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/skills/makieta/SKILL.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/skills/dev-plan/SKILL.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/skills/dev-docs-complete/SKILL.md` | — → — | — | zostaje |
| Modyfikuj | `stacks/expo/usun.txt` | — → — | — | zostaje |
| Modyfikuj | `stacks/straznik.json` | — → — | — | zostaje |
| Stwórz | `stacks/web/__tests__/ocena-wizualna.test.mjs` | 0 → 120 | — | nowy |
| Test (unit) | `stacks/web/__tests__/makieta.test.mjs` | 52 → 60 | — | zostaje |
| Test (unit) | `stacks/expo/__tests__/skille.test.mjs` | 104 → 112 | — | zostaje |
| Test (unit) | `.claude/workflows/__tests__/sloty-skilli.test.mjs` | 75 → 85 | — | zostaje |
| Test (unit) | `.claude/scripts/plan/__tests__/skill-dev-plan.test.mjs` | 297 → 297 | — | zostaje |

**Rozmiar:** zostaje w całości (14 plików, 11 scenariuszy) — rola, rdzeń skilla i slot opisują jedną procedurę, a testy kontraktu wymagają, żeby rdzeń, slot web, slot Expo i lista „co zostaje człowiekowi” zmieniły się w tej samej zmianie.

**Delegate to:** feature-builder-data

**Skills in play:** supabase-dev-guidelines, security, sentry-integration

**Podejście:**
- Rola `oceniacz-wizualny` (narzędzia: Read, Grep, Glob, Bash) dostaje plik listy odbioru, identyfikatory punktów jednej rodziny ekranu (punkty o tej samej trasie) ze ścieżkami opisu ekranu z `werdykty --lista`, adres aplikacji, katalog zrzutów i plik stanu przeglądarki z zalogowaną sesją. Narzędzia Bash używa tylko do narzędzia przeglądarki i do polecenia `werdykty --lista`; poleceń gita nie uruchamia i plików środowiska nie czyta.
- Dla każdego punktu rola ustawia rozmiar okna z punktu i dochodzi do trasy. Stan z nagłówka punktu (ten, który pokazuje makieta) ocenia zawsze, z dowodem i zrzutem; pole „Stany” dokłada kolejne stany, a wartość „brak” oznacza, że innych stanów nie ma (przyjęte przez sesję 2026-12-18). Każdy stan rola wywołuje, potwierdza tekstem albo elementem na stronie i fotografuje. Stan, który ma makietę punktu, porównuje z makietą i z polem „Porównaj”; pozostałe stany porównuje z opisem ekranu. Tam, gdzie opis ekranu podaje liczbę (font, kolor, promień, odstęp), odczytuje wartość ze strony.
- Reguła wyniku punktu: `zgodne` tylko wtedy, gdy stan z nagłówka i każdy stan z pola „Stany” ma dowód i zrzut i żaden nie ma różnicy. Stan, którego nie dało się wywołać albo potwierdzić, daje całemu punktowi wynik `niesprawdzone` z nazwą stanu i powodem. Ekran za logowaniem bez działającego pliku stanu daje `niesprawdzone` z powodem „wymaga zalogowania” (przyjęte przez sesję 2026-12-18).
- Rola zwraca wyłącznie JSON: dla każdego punktu `{punkt, wynik, stany: [{nazwa, dowodStanu, zrzut}], roznice: [{stan, element, opis, zmierzone, oczekiwane, plikKodu}]}`; wyniki z `WYNIKI_OCENY` (`zgodne`, `niesprawdzone`, `roznica`). Plików listy odbioru ani kodu nie zmienia.
- Zrzuty roli trafiają do katalogu stanu narzędzia makiet, poza repo. Do repo sesja kopiuje tylko zrzuty punktów z różnicą, do `docs/completed/<zadanie>/visual-diff/ocena/` (przyjęte przez sesję 2026-12-18).
- Rdzeń `dev-smoke/SKILL.md`: z sekcji 4 znika pozycja o ocenie punktów wizualnych; sekcja 3 dostaje punkt, że pozycje obok `visual-diff/<ekran>-figma.png` sesja przechodzi procedurą ze slotu `references/stack.md`, sekcja „Punkty wizualne”, przed pozostałymi pozycjami ekranów; sekcja 2 (krótkie review dwóch recenzentów) biegnie drugi raz po rozstrzygnięciu grup, dla commitów poprawek grup, z drugim pustym commitem-znacznikiem o tym samym temacie co pierwszy (`chore(<zadanie>): krótkie review poprawek decyzji`), bo `/dev-pr` rozpoznaje znacznik po dokładnym temacie (przyjęte przez sesję 2026-12-18); sekcja 5 dopisuje do listy commitowanych plików dokument ustaleń i katalog zrzutów oceny. Rdzeń nie wymienia narzędzia przeglądarki ani narzędzia makiet.
- `dev-plan/SKILL.md`, sekcja o scenariuszach ręcznych: z listy wyjątków dla człowieka znika „ocena punktów wizualnych”; test `skill-dev-plan.test.mjs` dostaje listę bez tej frazy. W wariancie Expo ocenę przez operatora opisuje slot Expo sesji odbioru, który zostaje bez zmian.
- `dev-docs-complete/SKILL.md`: zdanie, że punkty wizualne przegląda operator, dostaje brzmienie neutralne dla obu wariantów: punkty wizualne przechodzi sesja odbioru według slotu stacku (przyjęte przez sesję 2026-12-18).
- Slot web, sekcja „Punkty wizualne”, opisuje procedurę sesji w kolejności: (1) logowanie: w zadaniu z punktami wizualnymi sesja od początku pracuje w widocznym oknie narzędzia przeglądarki uruchamianego z wiersza poleceń (nie w przeglądarce wbudowanej w aplikację), operator loguje się w nim raz na każde konto potrzebne punktom, a sesja zapisuje stan przeglądarki do pliku w katalogu stanu narzędzia makiet; tę regułę dostaje też sekcja „Narzędzie sesji” slotu web (przyjęte przez sesję 2026-12-18); (2) lista punktów poleceniem `werdykty --lista`; (3) punkty dzielone na rodziny ekranu, do 8 wywołań roli naraz narzędziem `Agent`; (4) po powrocie każdego wywołania sesja od razu zapisuje jego werdykty poleceniem `werdykty` (różnice bez grupy); (5) różnice grupowane według przyczyny w kodzie, numery grup dopisywane do punktów, tabela grup zapisywana w dokumencie `docs/operator/<data>-<zadanie>-makiety-ustalenia.md`; (6) grupy jednoznaczne naprawiane, potem jedno zdanie podsumowania z Tekstów i pytania o pozostałe grupy; (7) punkty niesprawdzone; (8) po reszcie listy odbioru ponowna ocena i próba kontrolna.
- Ze slotu web znika dotychczasowe zdanie, że punkty wizualne przechodzi operator narzędziem makiet (z poleceniem zaproponowania narzędzia i czekania na decyzje); zostaje zdanie o zatrzymaniu narzędzia przed `/clear`. Asercja testu `stacks/web/__tests__/makieta.test.mjs`, która wymaga starego zdania, jest zastąpiona asercją nowej procedury (przyjęte przez sesję 2026-12-18).
- Podsekcja „Stany ekranu” slotu web podaje przepisy narzędzia przeglądarki: błąd przez przerwanie zapytania, pusta lista przez podmianę odpowiedzi, brak sieci, motyw ciemny, rozmiar okna, wczytanie pliku stanu, potwierdzenie stanu przez odczyt tekstu i czekanie na tekst.
- Grupa jest jednoznaczna, gdy wszystkie źródła mówiące o elemencie są zgodne (makieta i opis ekranu, katalog komponentów, plik decyzji zadania w `docs/decisions/`, sekcja decyzji operatora w `known-issues.md`, kluczowe decyzje planu) i poprawka mieści się w plikach zadania. Taką grupę sesja naprawia z testem, który bez poprawki pada, commituje jawnymi ścieżkami z tematem `fix(<zadanie>): G<n> — <co poprawione> (ocena wizualna)` i ocenia punkty grupy ponownie tą samą rolą. Każda inna grupa to pytanie do operatora z wyjściami jak w sekcji 1 rdzenia (Popraw, Zostaw jak jest, Odłóż).
- Ślad decyzji o grupie: „Popraw” to poprawka i ponowna ocena jak wyżej; „Zostaw jak jest” zamyka punkty grupy poleceniem `werdykty --grupa G<n> --decyzja zostaw` i dopisuje linię do pliku decyzji zadania jak w sekcji 1 rdzenia, z numerem `G<n>`; „Odłóż” zamyka punkty poleceniem `--decyzja odloz --etykieta <etap>` i dopisuje pozycję `G<n>` do `docs/operator/odlozone.md`. Jedna decyzja zamyka całą grupę.
- Każda grupa, także naprawiona samodzielnie i zatwierdzona jako odstępstwo, ma wiersz w tabeli grup z kolumną „Decyzja”.
- Punkty niesprawdzone: sesja ponawia ocenę raz. Dla tych, które zostały, zadaje jedno pytanie na powód (np. „stan ładowania: 23 punkty”) z wyjściami „Obejrzę sam” (punkty zostają otwarte i operator ocenia je w narzędziu makiet razem z próbą) i „Odłóż” (punkty zamyka polecenie `werdykty --punkty … --decyzja odloz`, a pozycja trafia do `docs/operator/odlozone.md`) (przyjęte przez sesję 2026-12-18).
- Ponowna ocena przed próbą: po reszcie listy odbioru i po drugiej rundzie krótkiego review sesja ocenia jeszcze raz punkty na trasach, które korzystają z plików zmienionych od pierwszej oceny; gdy zmieniony plik jest komponentem używanym na więcej niż trzech trasach, ocenia ponownie wszystkie punkty zgodne.
- Próba kontrolna jest ostatnim krokiem przed zakończeniem sesji: sesja uruchamia `werdykty --proba`, uruchamia narzędzie makiet z opcją `--tylko-otwarte` i zadaje jedno pytanie z nagłówkiem „Wygląd”. Odpowiedź „Zrobione”: sesja czyta `--podsumowanie`. Odpowiedź „Odłóż” albo „Nie udało się”: punkty próby zostają otwarte, sesja kończy z informacją o próbie niedokończonej, `/dev-pr` pokaże je jako otwarte pozycje, a kolejne `/dev-smoke` wraca do próby (przyjęte przez sesję 2026-12-18). Punkt próby z decyzją błędu albo odstępstwa to pominięcie: różnica dostaje wiersz w tabeli grup, a pozostałe punkty tej rodziny ekranu wracają do operatora poleceniem `werdykty --proba --punkty`.
- Wznowienie sesji czyta `werdykty --lista` i tabelę grup: punkt z różnicą bez rozstrzygniętej grupy czeka na decyzję i nie jest oceniany ponownie; punkt grupy z decyzją „Popraw”, który nie ma jeszcze wyniku po poprawce, jest oceniany; punkt próby czeka na operatora; punkt `niesprawdzone` bez ponowienia jest ponawiany.
- `dev-docs-complete/references/stack.md`: zdanie stawiane przed pierwszym punktem wizualnym listy odbioru dostaje nowe brzmienie (Teksty).
- `makieta/SKILL.md`: (a) narzędzie służy próbie kontrolnej, punktom oddanym operatorowi i przeglądowi na życzenie; z opisu skilla we frontmatterze znika warunek uruchomienia „lista odbioru ma punkty z makietą”, a akapit wstępny opisuje te trzy zastosowania, żeby sesja nie proponowała narzędzia, zanim agent oceni punkty (przyjęte przez sesję 2026-12-18); (b) gdy dokument ustaleń ma tabelę grup, zgłoszenie operatora z narzędzia sesja dopisuje jako nowy wiersz tej tabeli (kolejny numer grupy, w kolumnie „Źródła” zgłoszenie i zrzut operatora), zamiast osobnej tabeli; (c) zdanie, że sesja nie zmienia linii punktów, i tabela statusów dostają wyjątek dla polecenia `werdykty` i jego adnotacji.
- `stacks/expo/usun.txt`: wpis roli `oceniacz-wizualny.md` z komentarzem (rola używa narzędzia przeglądarki web). `stacks/straznik.json`: wyjątek rodzaju `usun` dla pliku roli, z polem `iu` o wartości „Etap 1” (strażnik słów przepuszcza wtedy nazwę narzędzia przeglądarki w roli, jak w roli testera) (przyjęte przez sesję 2026-12-18). Slot Expo sesji odbioru zostaje bez zmian.
- Testy: asercje o plikach tylko-web (rola, slot web, zgodność wyników z `WYNIKI_OCENY`, nagłówki tabeli grup, zdanie slotu archiwizacji) stoją w `stacks/web/__tests__/`; asercja o slocie Expo w `stacks/expo/__tests__/skille.test.mjs`; asercja o rdzeniu skilla w `sloty-skilli.test.mjs`, który biegnie na obu wariantach.

**Zmiany względem podejścia (przyjęte przez sesję 2026-12-18, po próbie roli na stronie testowej i niezależnym review):**
- Wynik roli ma pole `powod` (krótki, taki sam dla tej samej przyczyny), bo sesja zapisuje powód niesprawdzenia i pyta operatora raz na powód.
- Punkty bez trasy tworzą rodzinę według nazwy ekranu: na starszych listach nawet 17 z 21 punktów nie ma trasy.
- Stan ładowania wywołuje `--init-script` z `fetch`, który nie odpowiada (sprawdzone na agent-browser 0.31.1; polecenie `addinitscript` z jego dokumentacji nie istnieje).
- `network route --body` nie działa dla API pod innym adresem (Supabase): przeglądarka odrzuca odpowiedź i widać ekran błędu. Pustą listę i odpowiedzi 403, 429 i 503 wywołuje ten sam skrypt startowy z podmienioną odpowiedzią.
- Rodzina ekranu zostaje trasą, ale jedno wywołanie roli dostaje jedno konto i najwyżej 8 punktów (jeden plik logowania; w aa-exam największa trasa ma 28 punktów).
- Sesja zapisuje pełną odpowiedź roli do katalogu stanu narzędzia, bo linia punktu nie przechowuje opisu różnic; bez tego przerwana sesja nie miała z czego grupować.
- Odpowiedź operatora trafia do tabeli grup od razu: samo „popraw” bez sha znaczy „zdecydowane, poprawki jeszcze nie ma”. Po drugiej nieudanej poprawce grupa wraca do operatora.
- Ponowna ocena zostawia w dokumencie ustaleń linię „Ponowna ocena na commicie <sha>” (HEAD sprzed startu ról), od której liczy się następna; po trzech turach ekrany nadal zmieniane ogląda operator.
- W próbie operator wpisuje w „Other” nazwę punktu, którego stan trzeba wywołać, a sesja przygotowuje ekran. Bez tego zgłaszałby różnice, których nie ma, i fałszował wynik próby.
- Wybór „Obejrzę sam” ma ślad pod tabelą grup, żeby wznowiona sesja nie pytała drugi raz.
- Na koniec sesja zamyka okna i usuwa zapisane logowania (są w nich tokeny).

**Teksty (verbatim):**
- Zdanie przed punktami wizualnymi listy odbioru: „Punkty wizualne ocenia agent w sesji /dev-smoke: dostaniesz grupy różnic do decyzji i próbę kontrolną do 18 punktów.”
- Nagłówki tabeli grup: `| Nr | Co | Gdzie (punkty) | Przyczyna w kodzie | Źródła | Propozycja | Decyzja |`
- Wartości kolumny „Decyzja”: „poprawione przez agenta <sha>”, „popraw: <sha>”, „zostaw (odstępstwo)”, „odłożone do <etykieta>”
- Pytanie o punkty niesprawdzone: „Nie udało się sprawdzić: <powód> (<N> punktów). Co z nimi robimy?” z odpowiedziami „Obejrzę sam” i „Odłóż”
- Pytanie o próbę: „Próba kontrolna: <N> punktów czeka w narzędziu makiet. Przejdź je i po »Zakończ przegląd« odpowiedz.” z odpowiedziami „Zrobione”, „Nie udało się” i „Odłóż”
- Podsumowanie dla operatora (raz, po samodzielnych naprawach i przed pierwszym pytaniem o grupę): „Punkty wizualne: <N> zgodnych, <M> niesprawdzonych, <K> z różnicami w <G> grupach. Naprawiłem sam <A> grup, do Twojej decyzji <B>.”

**Wzorce do naśladowania:**
- `.claude/agents/feature-tester-e2e.md`
- `.claude/skills/dev-smoke/references/stack.md`
- `stacks/web/__tests__/makieta.test.mjs`

**Scenariusze testowe:**
- [Unit] rdzeń `dev-smoke/SKILL.md` nie ma pozycji o ocenie punktów wizualnych w sekcji 4, odsyła do sekcji „Punkty wizualne” slotu i nie zawiera nazwy narzędzia przeglądarki ani narzędzia makiet
- [Unit] lista wyjątków dla człowieka w `dev-plan/SKILL.md` i w `dev-smoke/SKILL.md` jest ta sama i nie ma w niej oceny punktów wizualnych
- [Unit] plik roli zawiera regułę wyniku punktu (stan z nagłówka zawsze, każdy stan z dowodem i zrzutem), zakaz poleceń gita i czytania plików środowiska, a wyniki w pliku roli są te same co `WYNIKI_OCENY` w skrypcie
- [Unit] slot web ma w sekcji „Punkty wizualne” kroki procedury w kolejności z planu (w tym zdanie podsumowania przed pytaniami o grupy), podsekcję stanów ekranu i tabelę grup z nagłówkami z planu; nie ma w nim zdania, że punkty wizualne przechodzi operator
- [Unit] strażnik słów przechodzi z rolą oceniacza na liście wyjątków
- [Unit] slot web zawiera oba pytania do operatora dosłownie, z nagłówkiem „Wygląd”
- [Unit] zdanie przed punktami wizualnymi w slocie archiwizacji ma nowe brzmienie
- [Unit] `makieta/SKILL.md` zawiera regułę wspólnej tabeli grup i wyjątek dla polecenia `werdykty`, a jego opis nie każe uruchamiać narzędzia przy każdej liście z makietami
- [Unit] slot Expo sesji odbioru nadal mówi, że punkty wizualne ocenia operator, a `usun.txt` zawiera wpis roli
- [Unit] wariant Expo buduje się i przechodzi testy rdzenia po zmianie
- [Manual] sesja odbioru na projekcie z makietami przechodzi punkty wizualne bez pytania o pojedyncze ekrany i kończy tabelą grup oraz próbą kontrolną

**Weryfikacja:**
- `node --test stacks/web/__tests__/ocena-wizualna.test.mjs stacks/web/__tests__/makieta.test.mjs stacks/expo/__tests__/skille.test.mjs .claude/workflows/__tests__/sloty-skilli.test.mjs .claude/scripts/plan/__tests__/skill-dev-plan.test.mjs stacks/__tests__/straznik.test.mjs` przechodzi
- `node stacks/testuj-wariant.mjs expo` przechodzi
- `pnpm test` przechodzi

**Operator checklist:**
- [ ] Uruchom `/sync-template` w projekcie z makietami i przejdź jeden odbiór z nową procedurą; zapisz, ile pytań dostałeś i czy tabela grup była zrozumiała

### Faza 2 — Pomiar próby

**Zależy od:** Faza 1

- [x] **IU-3: Zatrzymania operatora i koszt oceny w telemetrii**

**Cel:** Raport telemetrii podaje dla `/dev-smoke` i `/dev-pr` liczbę i przyczyny zatrzymań operatora, czas oczekiwania oraz koszt podagentów z podziałem na typ.

**Wymagania:** R9, R10

**Zależności:** IU-2

**Pliki:**

| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |
|---|---|---|---|---|
| Stwórz | `.claude/scripts/telemetria/zatrzymania.mjs` | 0 → 110 | — | nowy |
| Modyfikuj | `.claude/scripts/telemetria/skill.mjs` | 178 → 210 | — | zostaje |
| Modyfikuj | `.claude/scripts/telemetria/zbieranie.mjs` | 142 → 165 | — | zostaje |
| Modyfikuj | `.claude/scripts/telemetria/raport-sekcje.mjs` | 170 → 215 | — | zostaje |
| Modyfikuj | `.claude/scripts/telemetria/raport.mjs` | 89 → 97 | — | zostaje |
| Modyfikuj | `.claude/skills/dev-smoke/SKILL.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/skills/dev-pr/SKILL.md` | — → — | — | zostaje |
| Test (unit) | `.claude/scripts/telemetria/__tests__/zatrzymania.test.mjs` | 0 → 220 | — | nowy |
| Test (unit) | `.claude/scripts/telemetria/__tests__/raport-sekcje.test.mjs` | 174 → 215 | — | zostaje |

**Rozmiar:** zostaje w całości (9 plików, 8 scenariuszy) — zatrzymania i koszt per typ podagenta wchodzą do jednego rekordu skilla z jednym podbiciem wersji rekordu; dwie jednostki podbijałyby wersję dwa razy.

**Delegate to:** feature-builder-data

**Skills in play:** supabase-dev-guidelines, security, sentry-integration

**Podejście:**
- `zatrzymania.mjs` łączy w transkrypcie epizodu wywołanie `AskUserQuestion` z jego odpowiedzią po identyfikatorze wywołania i zwraca listę `{kategoria, czekanie_s}`. Kategorię bierze z nagłówka pytania; nagłówek spoza `KATEGORIE_ZATRZYMAN` (`Decyzja`, `Wygląd`, `Urządzenie`, `Poczta`, `Hasło`, `Konsola`, `Produkcja`, `Płatność`, `PR`, `Inne` — źródło stałej w tym pliku) daje `Inne`.
- Czas oczekiwania to różnica znaczników pytania i odpowiedzi. Rekord trzyma czas surowy i czas obcięty do `LIMIT_CZEKANIA_S = 900`, bo jedno pytanie potrafi czekać kilka godzin nieobecności operatora. Pytanie bez odpowiedzi w epizodzie liczy się jako zatrzymanie bez czasu.
- Rekord skilla dostaje pola `zatrzymania` (liczba, per kategoria, suma obcięta) oraz `subagenci_per_typ` (dla każdego typu podagenta liczba wywołań i koszt); typ pochodzi z parametru wywołania narzędzia `Agent`. Wersja rekordu rośnie o jeden; rekord, którego transkryptu już nie ma, zostaje w starej wersji.
- Epizod `dev-smoke` nie kończy się na uruchomieniu narzędzia makiet. Reguła jest ogólna: w otwartym epizodzie `dev-smoke` skill makiet jest krokiem bez względu na to, jak epizod otwarto (komendą operatora albo narzędziem `Skill` po zdaniu operatora) i kto uruchomił makiety (sesja narzędziem albo operator komendą). Dziś dwa z tych przypadków zamykają epizod: odbiór otwarty narzędziem `Skill` i komenda makiet wpisana przez operatora. Dzięki temu pytanie o próbę kontrolną (IU-2) i czas czekania na operatora w próbie należą do epizodu odbioru (przyjęte przez sesję 2026-12-18).
- Raport, sekcja skilli (przyjęte przez sesję 2026-12-18): wiersz zatrzymań pojawia się tylko przy `dev-smoke` i `dev-pr`, gdy w okresie raportu jest choć jedno zatrzymanie, także gdy skill nie mieści się w pierwszej piętnastce najdroższych. Wiersz podaje medianę liczby zatrzymań na epizod, medianę sumy obciętego czasu na epizod i trzy najczęstsze kategorie. Epizod bez zatrzymań liczy się jako zero; epizody ze starej wersji rekordu są pomijane.
- Wiersz kosztu typu `oceniacz-wizualny` (wywołania p50, koszt p50) pojawia się przy `dev-smoke` tylko, gdy okres ma takie wywołania.
- `dev-smoke/SKILL.md` i `dev-pr/SKILL.md` dostają regułę z Tekstów. Dotychczasowe zdania o prowadzeniu operatora krok po kroku zostają; reguła mówi, czym krok ręczny się kończy.

**Zmiany względem podejścia (przyjęte przez sesję 2026-12-18, po sprawdzeniu na prawdziwych transkryptach i niezależnym review):**
- Jedno wywołanie `AskUserQuestion` to jedno zatrzymanie, także z kilkoma pytaniami naraz; kategorią jest pierwszy konkretny nagłówek z listy („Inne” przegrywa). Wywołanie odrzucone przez walidację narzędzia nie jest zatrzymaniem (operator go nie widział), a odpowiedź dopisana po zamknięciu sesji nie daje czasu.
- Raport podaje obok czasu obciętego także medianę czasu bez limitu. Próba kontrolna to jedno pytanie, więc jej czas po obcięciu nigdy nie przekroczy 15 minut.
- Wiersz kosztu oceny liczy medianę z odbiorów, w których ocena biegła, i podaje, w ilu z nich koszt jest znany. Nieznany koszt jednego wywołania daje nieznany koszt typu, a nie zaniżony.
- Koszt podagentów wznowionej sesji zbierany jest ze wszystkich jej plików. Dotąd odbiór przerwany i wznowiony tracił koszt podagentów uruchomionych po wznowieniu (aa-exam: 10 z 14).
- Podagent wywołany z parametrem `name` nie ma w transkrypcie powiązania z wywołaniem, a nazwy się powtarzają, więc slot web każe wołać oceniacza bez tego parametru.
- Krokiem odbioru otwartego narzędziem `Skill` jest też skill pomocniczy z istniejącej listy skilli-kroków (slot odbioru sięga po skill przeglądarki).
- Raport pomija rekord skilla makiet ze starszej wersji skanu, gdy nowszy epizod odbioru już go obejmuje, także zapisany pod inną sesją.
- Odbiór połączony z dwóch sesji, z których jedna ma rekord w starej wersji, jest pomijany w medianach.
- `dev-pr/SKILL.md` rozstrzyga nagłówki swoich pytań (wysłanie, review, tury i merge: PR; konkretny wątek: Decyzja) i skutek odpowiedzi „Odłóż”. W trybie po wdrożeniu „Odłóż” zostawia pozycję odbioru otwartą. Slot Expo pyta o punkt wizualny odpowiedziami „Zgodne”, „Odstępstwo OK” i „Błąd”, bo po „Zrobione” nie byłoby werdyktu do wpisania.
- Znane ograniczenie: raport bierze epizody według daty startu, więc odbiór zaczęty przed okresem raportu do niego nie wchodzi. Każdy odbiór próby zaczyna się nową komendą `/dev-smoke`.

**Teksty (verbatim):**
- Reguła w obu skillach: „Każde zatrzymanie na operatorze zadajesz narzędziem `AskUserQuestion` z nagłówkiem (`header`) z listy: Decyzja, Wygląd, Urządzenie, Poczta, Hasło, Konsola, Produkcja, Płatność, PR, Inne. Prośbę o wykonanie kroku ręcznego też zadajesz tym narzędziem, z odpowiedziami „Zrobione”, „Nie udało się” i „Odłóż”; opis tego, co widać, operator wpisuje przez „Other”. Z nagłówka i znaczników czasu raport telemetrii liczy, ile razy i na jak długo sesja czekała na człowieka.”

**Wzorce do naśladowania:**
- `.claude/scripts/telemetria/planowanie.mjs`
- `.claude/scripts/telemetria/__tests__/skill.test.mjs`

**Scenariusze testowe:**
- [Unit] epizod z trzema pytaniami i odpowiedziami daje trzy zatrzymania z kategoriami z nagłówków i czasami z różnicy znaczników
- [Unit] pytanie czekające 576 minut ma czas obcięty 900 s
- [Unit] nagłówek spoza listy daje kategorię „Inne”, a pytanie bez odpowiedzi liczy się bez czasu
- [Unit] dwa wywołania podagenta typu `oceniacz-wizualny` i jedno innego typu dają dwa wpisy w `subagenci_per_typ` z poprawnymi sumami kosztu
- [Unit] odbiór otwarty narzędziem `Skill`: wywołanie skilla makiet nie zamyka epizodu, a pytanie zadane po nim należy do epizodu `dev-smoke`
- [Unit] odbiór otwarty komendą: komenda makiet wpisana przez operatora nie zamyka epizodu `dev-smoke`
- [Unit] oba skille zawierają każdą kategorię z `KATEGORIE_ZATRZYMAN` i zdanie o kroku ręcznym (test czyta pliki skilli)
- [Unit] raport pokazuje wiersz zatrzymań dla `dev-smoke` spoza pierwszej piętnastki i nie pokazuje go dla skilla innego niż `dev-smoke` i `dev-pr`

**Weryfikacja:**
- `node --test .claude/scripts/telemetria/__tests__/zatrzymania.test.mjs .claude/scripts/telemetria/__tests__/raport-sekcje.test.mjs` przechodzi
- `pnpm test` przechodzi (testy czytające teksty skilli zielone)
- `pnpm typecheck` przechodzi bez błędów

- [x] **IU-4: Pomiar pominięć podłożonymi usterkami**

**Cel:** Skrypt wprowadza w plikach ekranów znane usterki wyglądu, cofa je i zapisuje, ile z nich ocena wykryła, a sesje odbioru i PR nie przepuszczają niecofniętych usterek.

**Wymagania:** R11

**Zależności:** IU-2, IU-3

**Pliki:**

| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |
|---|---|---|---|---|
| Stwórz | `.claude/scripts/makieta/usterki.mjs` | 0 → 250 | — | nowy |
| Stwórz | `.claude/scripts/makieta/usterki-katalog.mjs` | 0 → 110 | — | nowy |
| Modyfikuj | `.claude/scripts/smoke/otwarte.mjs` | 74 → 100 | — | zostaje |
| Modyfikuj | `.claude/scripts/telemetria/raport-sekcje.mjs` | 215 → 245 | — | zostaje |
| Modyfikuj | `.claude/scripts/telemetria/raport.mjs` | 97 → 104 | — | zostaje |
| Modyfikuj | `.claude/skills/dev-smoke/references/stack.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/skills/dev-smoke/SKILL.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/skills/dev-pr/SKILL.md` | — → — | — | zostaje |
| Test (unit) | `.claude/scripts/makieta/__tests__/usterki.test.mjs` | 0 → 295 | — | nowy |
| Test (unit) | `.claude/scripts/telemetria/__tests__/raport-sekcje.test.mjs` | 215 → 245 | — | zostaje |
| Stwórz | `.claude/scripts/smoke/__tests__/otwarte-usterki.test.mjs` | 0 → 100 | — | nowy |

**Rozmiar:** zostaje w całości (11 plików, 14 scenariuszy) — skrypt usterek i strażnik niecofniętego klucza muszą wejść razem, bo skrypt bez strażnika pozwala wysłać celowo zepsuty kod.

**Delegate to:** feature-builder-data

**Skills in play:** supabase-dev-guidelines, security, sentry-integration

**Podejście:**
- `usterki.mjs podloz --zadanie <zadanie> --pliki <lista> [--ziarno N]` wybiera z katalogu `ILE_USTEREK = 10` mutacji, w tym `ILE_KRYTYCZNYCH = 5` krytycznych, gdy tyle pasuje do plików (stałe w tym pliku), i zapisuje je w podanych plikach. Odmawia, gdy którykolwiek plik ma zmiany w gicie albo gdy istnieje niecofnięty klucz dla tego repo.
- Klucz (plik poza repo, w katalogu telemetrii użytkownika) trzyma dla każdej mutacji numer, plik, linię, rodzaj, wagę, treść przed i po oraz pełną treść pliku przed i po podłożeniu, a także zadanie, repo i gotowe polecenie cofnięcia (przyjęte przez sesję 2026-12-18). Skrypt wypisuje liczbę podłożonych usterek (osobno krytyczne i drobne) i ścieżkę klucza, bez ich opisu.
- `usterki.mjs cofnij --klucz <plik>` przywraca oryginalną treść plików i sprawdza gitem, że ścieżki nie mają zmian. Skrypt porównuje tylko treść: plik z dokładnie tą treścią, którą sam zapisał, przywraca do oryginału także wtedy, gdy usterka trafiła już do commita, i kończy wtedy osobnym komunikatem z Tekstów (cofnięcie czeka w drzewie jako zmiana do zacommitowania) (przyjęte przez sesję 2026-12-18). Gdy bieżąca treść pliku różni się od zapisanej treści po podłożeniu (ktoś zmienił plik), skrypt niczego nie nadpisuje i kończy się błędem z listą plików i mutacji do ręcznego cofnięcia. Polecenie jest bezpieczne przy powtórzeniu.
- `usterki.mjs wynik --klucz <plik> --wykryte <numery> [--niepotwierdzone <numery>]` dopisuje do magazynu telemetrii rekord pomiaru: zadanie, data, liczba podłożonych i wykrytych osobno dla krytycznych i drobnych, pominięte z rodzajem i wagą. Usterki niepotwierdzone na stronie nie wchodzą do mianownika.
- Raport telemetrii dostaje sekcję pomiaru pominięć z pomiarami z okresu raportu, w postaci „krytyczne 5/5, drobne 3/5”. Pomiar z mniej niż `MIN_KRYTYCZNYCH_DO_WYNIKU = 3` potwierdzonymi usterkami krytycznymi raport oznacza „pomiar nie rozstrzyga”; stała stoi w `raport-sekcje.mjs`, bo raport jest jedynym miejscem, które ją stosuje, i działa też w wariancie Expo, gdzie katalogu narzędzia makiet nie ma (przyjęte przez sesję 2026-12-18).
- `usterki.mjs stan` zwraca liczbę pomiarów zapisanych dla tego repo; sesja używa go do przypomnienia o pierwszym pomiarze (przyjęte przez sesję 2026-12-18).
- Katalog mutacji (`usterki-katalog.mjs`) to lista przekształceń tekstu pliku z rodzajem i wagą. Krytyczne: element ukryty, tekst ucięty, podmieniony tekst stanu. Drobne: zmieniony odstęp, promień, grubość fontu, token koloru, podmieniona ikona. Przekształcenie, którego wzorzec nie występuje w pliku, jest pomijane; gdy pasujących jest mniej, skrypt podkłada tyle, ile się da, i podaje liczby.
- Strażnik: `otwarte.mjs` dostaje w wyniku pole `usterki` — `null` albo `{klucz, pliki, cofnij}`, gdy w katalogu telemetrii jest niecofnięty klucz tego repo; `cofnij` to polecenie przepisane bez zmian z klucza. Skrypt strażnika nie importuje katalogu narzędzia makiet i nie zawiera jego ścieżki; w wariancie Expo pole jest puste, bo klucz tam nie powstaje, a nie dlatego, że skrypt rozpoznaje wariant (przyjęte przez sesję 2026-12-18).
- `dev-smoke/SKILL.md` (sekcja 0) i `dev-pr/SKILL.md` (przed sprawdzeniem czystości drzewa i przed pytaniem o commit) dostają krok z Tekstów: niepuste pole `usterki` oznacza najpierw cofnięcie poleceniem z pola. Skille nie wymieniają ścieżki skryptu narzędzia makiet.
- Slot web sesji odbioru, podsekcja „Pomiar pominięć” (przyjęte przez sesję 2026-12-18): pomiar biegnie tylko na polecenie operatora, po próbie kontrolnej i po commicie listy odbioru; gdy `usterki.mjs stan` zwraca zero pomiarów dla tego repo, sesja przypomina o pomiarze jednym zdaniem w podsumowaniu. Przebieg: wybierz komponenty najwyżej czterech rodzin ekranu ocenionych jako zgodne, podłóż, potwierdź każdą usterkę odczytem ze strony (tekst, element albo wartość stylu; niepotwierdzona trafia do `--niepotwierdzone`), oceń te rodziny tą samą rolą i tym samym poleceniem co zwykle, porównaj zgłoszone różnice z kluczem, zapisz wynik, cofnij, sprawdź, że podłożone pliki nie mają zmian.
- Zrzuty przebiegu pomiarowego idą do osobnego podkatalogu poza repo, a werdyktów z tego przebiegu sesja nie zapisuje do listy odbioru.
- Usterka liczy się jako wykryta, gdy rola zgłosiła różnicę na tym samym elemencie i tego samego rodzaju; ocenia to sesja, która zna klucz.
- Oba skrypty usterek leżą w katalogu narzędzia makiet, który wariant Expo usuwa w całości, więc `stacks/expo/usun.txt` się nie zmienia.

**Zmiany względem podejścia (przyjęte przez sesję 2026-12-18, po próbie na kopii aa-exam i niezależnym review z odtworzonymi ciągami zdarzeń):**
- Na czas pomiaru git nie widzi zmian w podłożonych plikach (`skip-worktree`): `commit -a`, `add -A` i `stash` ich nie zabiorą, a przełączenie gałęzi na inną wersję pliku odmówi. Bez tego usterki zacommitowane na gałęzi zadania przechodziły do PR, gdy `/dev-pr` startował z innej gałęzi. `podloz` odmawia też na plikach, w których git już ma ukrywać zmiany, i w repo ze sparse-checkout, w którym git sam zdejmuje tę flagę.
- Klucz zamyka się dopiero, gdy usterek nie ma w drzewie, w indeksie, w bieżącym commicie, na gałęziach zmienionych po podłożeniu ani w schowku. Skrypt szuka ich w całym repo, bo plik mógł zmienić nazwę, z pominięciem `.claude/` (katalog usterek sam zawiera ich teksty, a projekty mają szablon w gicie). `cofnij` mówi w polu `komunikat`, co jeszcze zrobić, a oba skille powtarzają odczyt, aż pole `usterki` będzie puste. Zamknięty klucz traci treść plików projektu.
- Plik zmieniony po podłożeniu: `cofnij --recznie` zamyka sprawę po ręcznym cofnięciu. Bez tej flagi klucz nie dałby się zamknąć i blokował każdy odbiór. Skrypt szuka wtedy wstawionych fragmentów (także po formaterze i w pliku przeniesionym pod inną nazwę), a nie całych linii. `cofnij --zamknij` kończy sprawę po decyzji operatora, gdy znaleziona linia to jego kod, i wymienia miejsca, w których nadal ją widzi. `wynik` odmawia, gdy usterki cofnięto przed zapisem.
- Strażnik działa też w bramce gotowości planu (`gotowosc.mjs`, pozycja git) i na starcie autopilota (bloker z `plan.mjs blokery`, jedna gałąź w `decyzjaBlokeraFazy`), bo przy ukrytych zmianach drzewo wygląda na czyste, a autopilot budowałby na zepsutych ekranach. Nieczytelny klucz wraca w polu `usterkiBlad`.
- Procedura stoi w `.claude/skills/makieta/references/pomiar.md`, a w slocie odbioru jest tylko przypomnienie. Slot czyta też rola oceniająca, a ta nie może wiedzieć o pomiarze. Katalog zrzutów przebiegu ma neutralną nazwę `ocena-2`.
- Usterkę potwierdza skutek na stronie w oknie ocenianego punktu (przy uciętym tekście `scrollWidth` większe od `clientWidth`), nie obecność klasy. Katalog pomija klasy nadpisane wariantem (`p-4 md:p-5`), elementy bez tekstu i schowane; podmieniona ikona to alias w imporcie, więc plik się kompiluje.
- Przy mniejszej liczbie miejsc krytycznych resztę z dziesięciu wypełniają usterki drobne. Między usterkami w jednym pliku są co najmniej trzy linie.
- `stan` podaje też pomiary rozstrzygające; przypomnienie znika dopiero po takim.
- Znane ograniczenia: katalog nie zna własnych nazw tokenów koloru projektu (vibersi nie dostanie usterki koloru) ani ikon spoza `lucide-react`; po przeniesieniu katalogu projektu w trakcie pomiaru strażnik nie znajdzie klucza.

**Teksty (verbatim):**
- Krok w obu skillach: „Na starcie uruchom `node .claude/scripts/smoke/otwarte.mjs --zadanie <zadanie>` i przeczytaj pole `usterki`. Niepuste oznacza, że pomiar pominięć zostawił w plikach projektu celowo wprowadzone usterki: wykonaj polecenie z pola `usterki.cofnij`, zanim zrobisz cokolwiek innego, i powiedz o tym operatorowi jednym zdaniem. Plików z pola `usterki.pliki` nie commitujesz przed cofnięciem.”
- Komunikat `cofnij` po commicie: „Usterki były już w commicie. Przywróciłem pliki; cofnięcie czeka w drzewie jako zmiana do zacommitowania: <pliki>.”
- Przypomnienie w podsumowaniu odbioru: „Ten projekt nie ma jeszcze pomiaru pominięć oceny wyglądu. Napisz „zmierz pominięcia”, jeśli chcesz go teraz zrobić (ok. 10 minut).”

**Wzorce do naśladowania:**
- `.claude/scripts/smoke/otwarte.mjs`
- `.claude/templates/smoke-autopilot/przygotuj-kopie.sh`
- `.claude/scripts/telemetria/zapis.mjs`

**Scenariusze testowe:**
- [Unit] `podloz` na czystym repo testowym zmienia pliki i zapisuje klucz z treścią przed i po, zadaniem, repo i poleceniem cofnięcia; wynik na wyjściu nie zawiera opisu usterek
- [Unit] `podloz` odmawia przy pliku ze zmianami w gicie i przy niecofniętym kluczu
- [Unit] przy plikach z co najmniej pięcioma pasującymi mutacjami krytycznymi `podloz` wybiera pięć krytycznych i pięć drobnych; przy dwóch pasujących krytycznych wybiera dwie i podaje tę liczbę
- [Unit] `cofnij` przywraca treść bajt w bajt, a drugie wywołanie kończy się powodzeniem bez zmian
- [Unit] `cofnij` przy pliku zmienionym po podłożeniu niczego nie nadpisuje i zwraca błąd z listą plików
- [Unit] `cofnij` po zacommitowaniu usterek przywraca treść plików i zwraca komunikat o zmianie do zacommitowania
- [Unit] to samo ziarno daje te same mutacje
- [Unit] `wynik` zapisuje rekord z zadaniem, repo i licznikami krytycznych i drobnych i pomija usterki niepotwierdzone w mianowniku
- [Unit] `stan` zwraca 0 przed pierwszym pomiarem repo i 1 po nim
- [Unit] raport pokazuje pomiar w postaci liczników, a pomiar z dwiema krytycznymi oznacza „pomiar nie rozstrzyga”
- [Unit] każda mutacja katalogu ma rodzaj, wagę i test na przykładowym pliku komponentu
- [Unit] `otwarte.mjs` zwraca pole `usterki` z poleceniem cofnięcia przepisanym z klucza przy niecofniętym kluczu repo i `null` bez klucza; plik skryptu nie zawiera ścieżki katalogu narzędzia makiet
- [Unit] oba skille zawierają krok z Tekstów
- [Manual] pomiar na projekcie próbnym: usterki podłożone, ocena, wynik zapisany, podłożone pliki bez zmian po cofnięciu

**Weryfikacja:**
- `node --test .claude/scripts/makieta/__tests__/usterki.test.mjs .claude/scripts/smoke/__tests__/otwarte-usterki.test.mjs .claude/scripts/telemetria/__tests__/raport-sekcje.test.mjs` przechodzi
- `node stacks/testuj-wariant.mjs expo` przechodzi
- `pnpm test` przechodzi
- `pnpm typecheck` przechodzi bez błędów

**Operator checklist:**
- [ ] Po pierwszym odbiorze z nową procedurą napisz sesji „zmierz pominięcia” i zapisz wynik: ile usterek krytycznych i drobnych wykryto
- [ ] Po trzech odbiorach uruchom raport telemetrii i zdecyduj o etapie 2: warunek to wszystkie krytyczne usterki wykryte i zero pominięć w próbach kontrolnych; czas i liczbę zatrzymań oceniasz sam na podstawie raportu

### Faza 3 — Kontrole skryptem w fazach autopilota

**Zależy od:** Brak

**Równolegle z:** Faza 1

- [x] **IU-5: Bramka tekstów bez polskich znaków**

**Cel:** Domknięcie fazy zatrzymuje się na tekście interfejsu zapisanym bez polskich znaków i agent domknięcia poprawia go w tej samej fazie.

**Wymagania:** R2, R12

**Zależności:** Brak

**Pliki:**

| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |
|---|---|---|---|---|
| Stwórz | `.claude/scripts/bramki/polskie-znaki.mjs` | 0 → 135 | — | nowy |
| Stwórz | `.claude/scripts/bramki/polskie-znaki-slownik.mjs` | 0 → 90 | — | nowy |
| Modyfikuj | `.claude/scripts/bramki/bramki.mjs` | 84 → 88 | — | zostaje |
| Modyfikuj | `.claude/scripts/telemetria/faza.mjs` | 179 → 180 | — | zostaje |
| Modyfikuj | `.claude/workflows/dev-docs-execute-wf.js` | 595 → 610 | workflow samowystarczalny, bez importów; powody zmiany: 3 (lista nazw bramek, zdanie o wyjątku w poleceniu domknięcia, pole decyzji domknięcia w wyniku) | zostaje |
| Test (unit) | `.claude/scripts/bramki/__tests__/polskie-znaki.test.mjs` | 0 → 190 | — | nowy |
| Test (unit) | `.claude/scripts/bramki/__tests__/bramki-cli.test.mjs` | 111 → 114 | — | zostaje |
| Test (unit) | `.claude/scripts/telemetria/__tests__/faza.test.mjs` | 211 → 211 | — | zostaje |
| Test (unit) | `.claude/workflows/__tests__/domkniecie-bramki.test.mjs` | 108 → 125 | — | zostaje |

**Rozmiar:** zostaje w całości (9 plików, 8 scenariuszy) — nazwa nowej bramki musi dojść do bramek, kopii listy w workflowie, telemetrii i trzech testów w jednej zmianie, inaczej testy kontraktu padają między jednostkami.

**Delegate to:** feature-builder-data

**Skills in play:** supabase-dev-guidelines, security, sentry-integration

**Podejście:**
- Nowa bramka `polskieZnaki` w kolejce `bramki.mjs`, po bramce ESLint. Kontrakt wyniku jak pozostałe bramki: `status`, `sekundy`, `trafienia: [{plik, linia, regula, opis}]`.
- Zakres: pliki źródłowe zmienione w fazie (z `zmianyFazy`), pasujące do wzorca źródeł profilu stacku, bez plików testów i seedów; sprawdzane są tylko linie dodane w fazie.
- Trafienie to słowo ze słownika, występujące jako całe słowo w tekście dla człowieka: w literale tekstowym albo w tekście znacznika JSX. Tekst wyglądający na ścieżkę, klucz albo identyfikator (same małe litery, cyfry i znaki `_ - . / :`) jest pomijany.
- Słownik (`polskie-znaki-slownik.mjs`) mapuje zapis bez znaków na poprawny, np. `powod` na „powód”, `lacznie` na „łącznie”, `blad` na „błąd”, `haslo` na „hasło”, `uzytkownik` na „użytkownik”, `sprobuj` na „spróbuj”, `wyslij` na „wyślij”, `usun` na „usuń”. Opis trafienia podaje poprawną pisownię. Słowo, które bez znaków jest innym poprawnym słowem polskim albo angielskim, nie wchodzi do słownika.
- Wyjątki projektu: bramka czyta z `.claude/projekt.json` listę `polskieZnakiWyjatki` (dokładne teksty) i nie zgłasza trafień w tekście z listy. Brak pliku albo klucza to pusta lista.
- Polecenie domknięcia fazy dostaje zdanie z Tekstów: tekst celowo zapisany bez znaków agent domknięcia dopisuje do listy wyjątków i zwraca w nowym polu wyniku domknięcia `decyzjeDomkniecia`. Schemat wyniku domknięcia dostaje to pole (lista tekstów), a `wynikDomkniecia` dokleja je do decyzji agentów budujących, zamiast je nadpisywać, więc operator widzi każdy wyjątek w „Decyzjach przed PR” (przyjęte przez sesję 2026-12-18). W pozostałych przypadkach agent poprawia tekst.
- Nazwa bramki dochodzi do kopii listy nazw w `dev-docs-execute-wf.js` (`NAZWY_BRAMEK`) i w `telemetria/faza.mjs`; test domknięcia i test telemetrii fazy znają 11 nazw (przyjęte przez sesję 2026-12-18).
- Trafienie obsługuje istniejąca ścieżka: agent domknięcia naprawia i uruchamia bramki ponownie, a po fixie kontrola fixa puszcza te same bramki na plikach fixa.
- Bramka działa w obu wariantach stacku, bo czyta wzorzec źródeł z profilu.

**Zmiany względem podejścia (przyjęte przez sesję 2026-12-19, po próbie na prawdziwych projektach i niezależnym review):**
- Teksty z kodu wyjmuje osobny czytnik (`.claude/scripts/bramki/teksty-kodu.mjs`), bo projekt nie gwarantuje parsera o znanym API. Porównany z parserem TypeScriptu na 2,5 tys. plików (96 tys. tekstów); bramka na 11 projektach nie dała ani jednego trafienia na zdrowym kodzie, a w starej wersji aa-exam znalazła 10 prawdziwych usterek, w tym „Powod:” i „(lacznie …)”.
- Tekst znacznika JSX jest zawsze tekstem dla człowieka, także jedno słowo małymi literami. Reguła „małe litery bez odstępów to identyfikator” dotyczy literałów. Poza ścieżkami i kluczami pomijane są: wartość porównania, `case` i unii typów, argument zapytania do bazy, SQL, lista kolumn, nazwa pliku, atrybuty techniczne (`aria-describedby`, `value`, `path`, `download`), miejsce na wartość w tłumaczeniu (`{powod}`).
- Słownik to lista poprawnych słów, a zapis bez znaków liczy skrypt. Słowa dobrane z tekstów 14 aplikacji i sprawdzone systemowym korektorem (polski, angielski, niemiecki). Samo „sie” to niemieckie słowo, więc „się” stoi w parach („zaloguj się”).
- Trzeci rodzaj wyjątku w poleceniu domknięcia, po zdaniu z Tekstów: wartość, którą czyta kod, baza, przeglądarka albo inny system. Poprawienie pisowni trasy albo kolumny zepsułoby aplikację. To samo zdanie ma tura poprawek po kontroli fixa.
- `decyzjeDomkniecia` wymienia każdy tekst dopisany do listy od bazy fazy, także przez przerwane podejście. Bez tego wyjątek agenta, który padł po dopisaniu, nie docierał do operatora.
- Trafienie podaje dokładny tekst do przepisania na listę. Nieczytelna lista nie wyłącza bramki: trafienia zostają, a pole `powod` mówi, co poprawić.
- Monorepo: wzorzec źródeł liczony też od pakietu, a lista wyjątków czytana z korzenia projektu. Odczyt `.claude/projekt.json` ma jedno miejsce (`.claude/scripts/stack/ustawienia-projektu.mjs`), wspólne z trybem recenzji PR.
- `dev-smoke/SKILL.md`: wiersz `domkniecie:` i skutek odpowiedzi „Popraw” (poprawna pisownia i tekst zdjęty z listy).
- Poprawione przy okazji w `diff.mjs`, bo bramki tego nie widziały: ostatnia linia nowego pliku bez znaku końca linii, plik z polskimi znakami w nazwie (nieśledzony wywracał całe polecenie) i śledzony plik ze spacją w nazwie.
- Znane ograniczenia: słowa czeskie, chorwackie i niderlandzkie bywają takie same jak polskie bez znaków („byla”, „blad”). W trybie uprawnień innym niż bez pytań Claude Code pyta o zgodę na zapis w `.claude/projekt.json`, więc przebieg czeka na odpowiedź.

**Teksty (verbatim):**
- Zdanie w poleceniu domknięcia: „Trafienie bramki polskieZnaki poprawiasz w tekście. Wyjątek: tekst, który plan zadania podaje dosłownie w tej pisowni, albo nazwa własna. Wtedy dopisujesz dokładny tekst do listy `polskieZnakiWyjatki` w `.claude/projekt.json`, commitujesz plik z fazą i zwracasz pozycję w `decyzjeDomkniecia`: plik i linia, tekst, powód wyjątku.”

**Wzorce do naśladowania:**
- `.claude/scripts/bramki/testy-usuniete.mjs`
- `.claude/scripts/bramki/eslint.mjs`
- `.claude/scripts/bramki/__tests__/bramki-cli.test.mjs`

**Scenariusze testowe:**
- [Unit] dodana linia z tekstem „Powod:” w pliku komponentu daje trafienie z poprawną pisownią w opisie
- [Unit] tekst znacznika JSX „lacznie 5 pozycji” daje trafienie, a ta sama linia sprzed fazy nie daje
- [Unit] ścieżka `/blad`, klucz `haslo` w obiekcie, atrybut `data-testid` i import nie dają trafień
- [Unit] plik testu i plik seeda są pomijane, a plik spoza wzorca źródeł profilu nie jest czytany
- [Unit] tekst z listy `polskieZnakiWyjatki` nie daje trafienia, a brak pliku projektu nie jest błędem
- [Unit] faza bez plików źródłowych daje status pominięcia z powodem
- [Unit] polecenie bramek zwraca kod 1 przy trafieniu i wymienia bramkę `polskieZnaki`, a polecenie domknięcia zawiera zdanie o wyjątku
- [Unit] wynik wykonania fazy łączy decyzje domknięcia z decyzjami agentów budujących (funkcja wycięta ze źródła workflowu, wykonana na danych)

**Weryfikacja:**
- `node --test .claude/scripts/bramki/__tests__/polskie-znaki.test.mjs .claude/scripts/bramki/__tests__/bramki-cli.test.mjs .claude/scripts/telemetria/__tests__/faza.test.mjs .claude/workflows/__tests__/domkniecie-bramki.test.mjs` przechodzi
- `node stacks/testuj-wariant.mjs expo` przechodzi
- `pnpm typecheck` przechodzi bez błędów

- [x] **IU-6: Skrypt przeglądu szerokości**

**Cel:** Skrypt otwiera podane trasy w kilku szerokościach okna i zwraca listę usterek układu.

**Wymagania:** R1, R12

**Zależności:** Brak

**Pliki:**

| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |
|---|---|---|---|---|
| Stwórz | `.claude/scripts/e2e/szerokosci.mjs` | 0 → 190 | — | nowy |
| Stwórz | `.claude/scripts/e2e/szerokosci-pomiar.mjs` | 0 → 80 | — | nowy |
| Modyfikuj | `stacks/expo/usun.txt` | — → — | — | zostaje |
| Test (unit) | `.claude/scripts/e2e/__tests__/szerokosci.test.mjs` | 0 → 220 | — | nowy |

**Delegate to:** feature-builder-data

**Skills in play:** supabase-dev-guidelines, security, sentry-integration

**Podejście:**
- `szerokosci.mjs --trasy <lista> --url <adres aplikacji> [--sesja <nazwa>]` dla każdej trasy i każdej szerokości z `SZEROKOSCI_PRZEGLADU = [320, 375, 390, 768, 1024, 1280, 1440]` (stała w tym pliku) ustawia rozmiar okna, otwiera trasę, czeka na koniec ruchu sieci i wykonuje pomiar na stronie.
- Nazwę narzędzia przeglądarki skrypt bierze z adaptera (`NARZEDZIE_JAZDY`); w skrypcie i komentarzach nie ma jej literału, więc strażnik słów nie wymaga wyjątku (przyjęte przez sesję 2026-12-18).
- `--sesja` pozwala użyć zalogowanej sesji przeglądarki; bez niej skrypt używa własnej sesji i mierzy tylko trasy publiczne.
- Po nawigacji skrypt porównuje adres strony z żądaną trasą. Niezgodność (np. przekierowanie na logowanie) daje wpis „nie zmierzono” z adresem, na którym strona się zatrzymała; pomiar tej trasy nie jest wykonywany.
- Pomiar na stronie (`szerokosci-pomiar.mjs`, kod wykonywany w przeglądarce jako tekst) zbiera surowe dane: szerokość dokumentu i okna, prostokąty elementów interaktywnych z opisem (rola, tekst, selektor) oraz elementy wystające poza prawą krawędź okna (tekst, selektor) (przyjęte przez sesję 2026-12-18). Ocenę robi czysta funkcja po stronie skryptu, testowana bez przeglądarki.
- Trzy rodzaje trafień: przewijanie w bok (dokument szerszy od okna o więcej niż 1 px; pole `elementy` trafienia podaje elementy wystające), nachodzenie (dwa elementy interaktywne, z których żaden nie zawiera drugiego, mają część wspólną) i odstęp (dwa sąsiednie elementy interaktywne bliżej niż `PROG_ODSTEPU_PX = 4`).
- Wyjątki projektu: skrypt czyta z `.claude/projekt.json` listę `szerokosciWyjatki` (trasa, rodzaj, teksty elementów) i nie zgłasza pasujących trafień. Brak pliku albo klucza to pusta lista.
- Wynik to JSON: lista trafień `{trasa, szerokosc, rodzaj, opis, elementy}`, lista „nie zmierzono” z powodami i podsumowanie. Kod wyjścia 1 przy trafieniu, 2 przy złych argumentach, 3 przy wyjątku narzędzia przeglądarki (z komunikatem).
- Każde wywołanie narzędzia przeglądarki ma limit czasu jak `probnyZrzut` w adapterze; przekroczenie limitu dla trasy daje wpis „nie zmierzono” z powodem zamiast trafienia.
- Ucięty tekst nie wchodzi do etapu 1: odróżnienie celowego skrótu od usterki wymaga oceny obrazu.
- `stacks/expo/usun.txt`: wpisy obu skryptów i pliku testu z komentarzem (przegląd używa narzędzia przeglądarki web).

**Zmiany względem podejścia (przyjęte przez sesję 2026-12-19, po próbach w prawdziwej przeglądarce i dwóch turach niezależnego review):**
- Odstęp poniżej progu jest usterką, gdy ta sama para ma przy innej szerokości normalny odstęp. Na zdrowych stronach (GitHub, shadcn) menu, zakładki i przyciski segmentowe stykają się zawsze, po kilka par na ekran i na każdej trasie: każda byłaby decyzją operatora. W pionie liczy się tylko para, którą kontener zawija; lista `flex-col md:flex-row md:gap-4` (stopka vibersi) styka się na telefonie celowo. Odstęp za mały na każdej szerokości zostaje ocenie wyglądu.
- Zamiast `wait --load networkidle` skrypt czeka, aż strona dostanie odpowiedzi na swoje zapytania. Tamto polecenie nie widzi zapytań zaczętych przed jego wywołaniem, więc ekran z danymi dłuższymi niż 1,7 s był mierzony jako szkielet i dawał „bez usterek”. Po limicie trasa idzie do „nie zmierzono”. Tak samo strona z kodem 404 albo 500.
- Przewijanie w bok wskazuje element, który pierwszy wychodzi poza okno, bez pozycji przewijanych pasków i schowanych menu. Gdy strona blokuje przewijanie (`overflow-x: hidden`), usterką są przyciski poza oknem: opis „treść ucięta o N px”, rodzaj bez zmian. Wykrywane jest też przewijanie wewnątrz panelu z własnym przewijaniem.
- Nachodzenie: pomijane są linki w ciągu tekstu, elementy niewidoczne i przycięte, pary z różnych warstw przyklejonych i element leżący w całości na drugim (ikona w polu hasła). Zgłaszany jest element zakryty w całości, element leżący na napisie większego i przycisk zasłonięty przyklejonym paskiem na początku albo na końcu strony.
- Jeden układ to jedno trafienie: pozostałe trasy i szerokości stoją w polu `takze`, a `finding` i `findingNiezmierzonych` to gotowe opisy dla testera. Wspólny nagłówek na ośmiu trasach i siedmiu szerokościach dawałby 56 findingów.
- Wyjątek dopuszcza trasę `*` i gwiazdkę w miejscu członu (`/oferty/*`), nie patrzy na parametry i porównuje najwyżej sześć tekstów, które widać w opisie. Zły wpis listy wraca w polu `uwaga`.
- Serwer jest sprawdzany przed otwarciem trasy w przeglądarce, a po przekroczonym limicie skrypt bierze nową własną sesję: trasa bez odpowiedzi blokowała sesję na ok. 150 s i psuła pomiar następnych.
- Trzy pliki zamiast dwóch: ocena pomiarów stoi w `szerokosci-ocena.mjs`. Dochodzi opcja `--limit-s` i test w prawdziwej przeglądarce, uruchamiany na żądanie po zmianie pomiaru (`TEST_PRZEGLADARKI=1`), bo kodu wykonywanego na stronie nie sprawdzi test bez przeglądarki.
- Znane ograniczenia: shadow DOM, wnętrze iframe, leniwe obrazy niżej na stronie i przekierowanie opóźnione samym zegarem. Nakładające się awatary, uchwyty suwaka zakresu, widoczny komunikat nad ostatnim przyciskiem i tablica kanban w przewijanym panelu są zgłaszane: kończą jako wyjątek projektu.

**Wzorce do naśladowania:**
- `.claude/scripts/e2e/adapter.mjs`
- `.claude/scripts/e2e/__tests__/adapter.test.mjs`

**Scenariusze testowe:**
- [Unit] pomiar z dokumentem 392 px w oknie 390 px daje trafienie przewijania z elementem wystającym w polu `elementy`, a 391 px nie daje
- [Unit] dwa przyciski z częścią wspólną dają trafienie nachodzenia; przycisk wewnątrz linku nie daje
- [Unit] dwa sąsiednie przyciski w odstępie 2 px dają trafienie odstępu, w odstępie 4 px nie dają
- [Unit] atrapa narzędzia przeglądarki: skrypt wywołuje ustawienie rozmiaru dla każdej z siedmiu szerokości i każdej trasy
- [Unit] strona, która po nawigacji ma inny adres niż żądana trasa, daje wpis „nie zmierzono” z tym adresem i brak trafień dla trasy
- [Unit] trafienie pasujące do wpisu `szerokosciWyjatki` nie jest zgłaszane
- [Unit] przekroczony limit czasu dla jednej trasy daje wpis „nie zmierzono”, a pozostałe trasy są zmierzone; wynik bez trafień ma kod 0, z trafieniem kod 1, a złe argumenty kod 2

**Weryfikacja:**
- `node --test .claude/scripts/e2e/__tests__/szerokosci.test.mjs` przechodzi
- `node stacks/testuj-wariant.mjs expo` przechodzi
- `pnpm typecheck` przechodzi bez błędów
- `pnpm test` przechodzi (strażnik słów zielony)

- [x] **IU-7: Przegląd szerokości w testerze fazy i w naprawie**

**Cel:** Tester fazy uruchamia przegląd szerokości na trasach fazy, a trafienie trafia do naprawy w tej samej fazie i jest sprawdzane ponownie po poprawce.

**Wymagania:** R1, R12

**Zależności:** IU-6

**Pliki:**

| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |
|---|---|---|---|---|
| Modyfikuj | `.claude/agents/feature-tester-e2e.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/stack/fix-e2e.md` | — → — | — | zostaje |
| Modyfikuj | `stacks/expo/nakladka/.claude/stack/fix-e2e.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/skills/dev-smoke/references/stack.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/workflows/dev-autopilot-wf.js` | 2089 → 2104 | workflow samowystarczalny, bez importów; powody zmiany: 1 (blok polecenia naprawy) | zostaje |
| Stwórz | `.claude/workflows/__tests__/przeglad-szerokosci.test.mjs` | 0 → 90 | — | nowy |
| Test (unit) | `stacks/web/__tests__/role.test.mjs` | 81 → 100 | — | zostaje |
| Test (unit) | `stacks/expo/__tests__/tester.test.mjs` | 188 → 192 | — | zostaje |
| Test (unit) | `.claude/workflows/__tests__/sloty-stacku.test.mjs` | 112 → 114 | — | zostaje |

**Delegate to:** feature-builder-data

**Skills in play:** supabase-dev-guidelines, security, sentry-integration

**Podejście:**
- Tester web dostaje sekcję „Przegląd szerokości”: po scenariuszach i makietach fazy uruchamia `szerokosci.mjs` na trasach, które odwiedził w tej fazie, podając swoją sesję przeglądarki w `--sesja`. Przegląd biegnie w trybie interaktywnym; w trybie bez przeglądarki go nie ma. Szerokości to `SZEROKOSCI_PRZEGLADU` (320, 375, 390, 768, 1024, 1280, 1440) ze skryptu; tester ich nie podaje.
- Każde trafienie to finding P2 typu E2E, którego opis zaczyna się od prefiksu z Tekstów i podaje trasę, szerokość, rodzaj i elementy. W polu pliku findingu tester podaje plik komponentu, który renderuje element (znaleziony po tekście albo selektorze elementu; przy przewijaniu w bok po elementach wystających, a gdy pomiar ich nie podał, plik strony tej trasy), bo kontrola fixa cofa zmiany w plikach spoza listy findingów (przyjęte przez sesję 2026-12-18). Finding nie ma linii `checkbox:` i nie zmienia wyniku żadnego scenariusza.
- Wpisy „nie zmierzono” i wyjątek narzędzia (kod 3) tester zbiera w jeden finding typu OPERATOR o wadze P3 z listą tras i powodów (Teksty); trafia on istniejącą drogą na listę odbioru (przyjęte przez sesję 2026-12-18: brak pomiaru nie może wyglądać jak brak usterek). Ten sam finding tester zgłasza, gdy faza miała trasy do przeglądu (scenariusze z krokami w przeglądarce albo ekrany makiet), a przegląd się nie odbył (tryb bez przeglądarki, scenariusze odegrane przez runner): z powodem i trasami ze scenariuszy fazy albo ze słowami „trasy fazy”, gdy tras nie zna. Faza bez scenariuszy w przeglądarce i bez ekranów nie dostaje tego findingu (przyjęte przez sesję 2026-12-18).
- Polecenie naprawy w autopilocie dostaje blok dla findingu z tym prefiksem: popraw układ; zaloguj się kontem testowym środowiska E2E we własnej sesji przeglądarki i uruchom przegląd ponownie według slotu `fix-e2e.md`, sekcja „Przegląd szerokości po poprawce”, podając tę sesję; żadnego scenariusza nie odznaczaj. Gdy przeglądu nie da się powtórzyć (serwer nie odpowiada, logowanie się nie udało), finding zostaje w nierozwiązanych P2 z powodem i nie jest przenoszony na ręczne poleceniem dla scenariuszy.
- Trafienie, które agent naprawy uzna za celowy układ, zwraca w pozycjach nienaprawionych z prefiksem operatora (istniejąca droga decyzji operatora), w formacie z Tekstów: pozycja niesie pełny opis findingu z prefiksem przeglądu, żeby sesja odbioru mogła zapisać wyjątek z danych wiersza (przyjęte przez sesję 2026-12-18). Jeden układ to jedna pozycja: trafienia o tej samej trasie, rodzaju i elementach, różniące się tylko szerokością, agent zwraca raz, z listą pozostałych szerokości w opisie, a pozostałe zamyka bez nowego wiersza.
- Przed zmianą układu agent naprawy czyta sekcję decyzji operatora w `known-issues.md` zadania: trafienie o tej samej trasie, rodzaju i elementach, które ma już wiersz decyzji z wcześniejszej fazy, zamyka bez zmiany kodu i bez nowego wiersza (przyjęte przez sesję 2026-12-18).
- Slot web `fix-e2e.md` dostaje sekcję „Przegląd szerokości po poprawce” z poleceniem skryptu dla jednej trasy i sesji. Slot Expo dostaje sekcję o tej samej nazwie ze zdaniem, że przegląd nie dotyczy aplikacji natywnej, bo rdzeń odsyła do sekcji po nazwie; nazwa sekcji dochodzi do listy w `sloty-stacku.test.mjs`.
- Slot web sesji odbioru dostaje zdanie: decyzja „Zostaw jak jest” przy wierszu z prefiksem przeglądu szerokości dopisuje wpis do `szerokosciWyjatki` w `.claude/projekt.json` (trasa, rodzaj, teksty elementów) i dodaje ten plik jawną ścieżką do commitu kończącego sesję odbioru, bo `/dev-pr` wymaga czystego drzewa (przyjęte przez sesję 2026-12-18).
- Tester wariantu Expo (własny plik w nakładce) zostaje bez zmian; początki nowych linii roli web dochodzą do listy linii tylko-web w `stacks/expo/__tests__/tester.test.mjs`.
- Testy: asercje o roli testera web stoją w `stacks/web/__tests__/role.test.mjs`; w teście rdzenia zostają blok polecenia naprawy, filtr findingów i parsowanie workflowu (przyjęte przez sesję 2026-12-18).

**Zmiany względem podejścia (przyjęte przez sesję 2026-12-19, po niezależnym review z odegraniem całej drogi od testera do wyjątku):**
- Opis findingu tester przepisuje z pola `finding` skryptu, więc wzór z Tekstów nie stoi w pliku roli. Dochodzą w nim „treść ucięta o N px, bo strona blokuje przewijanie w bok” i dopisek „; to samo przy … oraz na trasie …”, z którego powstaje wyjątek.
- Przegląd obejmuje trasy scenariuszy i ekranów fazy, także nieotwarte, a nie tylko odwiedzone. Trasy dla niezalogowanych idą osobnym wywołaniem bez sesji, a po scenariuszu z wylogowaniem tester loguje się ponownie: inaczej zdrowe trasy trafiały do operatora jako niezmierzone.
- Scenariusze odegrane przez runner nie wykluczają przeglądu: tester ma działającą przeglądarkę, więc loguje się i mierzy trasy fazy, zamiast oddawać je operatorowi. Do powodów „przegląd się nie odbył” dochodzi niesprawne narzędzie przeglądarki (doctor `fail`).
- `dev-docs-review-wf.js`: dedup semantyczny nie usuwa findingu testera. Połączony z uwagą reviewera kodu znikał, a sceptyk obalał to, co zostało: zmierzona usterka kończyła się zerem findingów.
- Blok w poleceniu naprawy pojawia się tylko przy findingu przeglądu, więc wariant Expo go nie dostaje. Jedna pozycja dla operatora to ten sam rodzaj i te same teksty; inne teksty to osobna pozycja, bo wyjątek dopasowuje się po tekstach.
- Slot odbioru: trasa i teksty wyjątku pochodzą z wiersza `known-issues.md`, każda trasa dostaje osobny wpis, a `*` tylko wspólny nagłówek, menu i stopka. `.claude/projekt.json` doszedł do plików commitowanych na koniec sesji (`dev-smoke/SKILL.md`).
- Usterka na ekranie sprzed zadania, który faza tylko odwiedza, też idzie do naprawy w tej fazie (zgodnie z R1). W istniejącym projekcie pierwsze zadanie po wdrożeniu może więc poprawiać układ starych ekranów.
- Znane ograniczenie: gdy tester fazy padnie dwa razy albo środowisko przerwie jego porcje, scenariusze idą na ręczne z powodem, a brak przeglądu nie ma osobnego śladu.
**Teksty (verbatim):**
- Prefiks opisu findingu: „przegląd szerokości:”
- Wzór opisu: „przegląd szerokości: `<trasa>` przy <szerokość> px — <przewijanie w bok o N px (wystaje: A) | nachodzenie: A na B | odstęp N px między A i B>”
- Pozycja celowego układu w wyniku naprawy: `OPERATOR: <plik:linia> — <pełny opis findingu z prefiksem> — <dlaczego układ wygląda na celowy>`
- Finding, gdy przegląd się nie odbył: „Operator: przegląd szerokości nie odbył się w fazie <N> (<powód>). Otwórz <trasy ze scenariuszy fazy | trasy fazy> w kilku szerokościach okna i sprawdź, czy nic się nie nakłada i strona nie przewija się w bok.”
- Finding o braku pomiaru: „Operator: przegląd szerokości nie zmierzył tras: <trasa — powód; …>. Otwórz je w kilku szerokościach okna i sprawdź, czy nic się nie nakłada i strona nie przewija się w bok.”

**Wzorce do naśladowania:**
- `.claude/workflows/__tests__/tester-e2e.test.mjs`
- `.claude/stack/fix-e2e.md`
- `stacks/web/__tests__/role.test.mjs`

**Scenariusze testowe:**
- [Unit] plik roli testera web ma sekcję przeglądu z poleceniem skryptu, parametrem sesji, prefiksem opisu, regułą pliku komponentu i regułą trybu interaktywnego
- [Unit] plik roli testera web zawiera oba teksty findingu o braku pomiaru i reguły, kiedy je zgłasza (trasy niezmierzone, przegląd się nie odbył mimo tras) oraz regułę, że faza bez tras do przeglądu findingu nie dostaje
- [Unit] polecenie naprawy autopilota zawiera blok dla prefiksu z regułą własnej sesji, regułą „nie da się powtórzyć”, formatem pozycji celowego układu, regułą jednej pozycji na układ i regułą wcześniejszej decyzji, a sekcja slotu, do której odsyła, istnieje w slocie web i w slocie Expo
- [Unit] finding przeglądu przechodzi przez filtr otwartych findingów po review do listy naprawy (funkcja wycięta ze źródła workflowu, wykonana na danych)
- [Unit] test linii roli w wariancie Expo przechodzi z nowymi liniami roli web na liście linii tylko-web
- [Unit] workflow autopilota parsuje się po zmianie (brak nieescapowanego grawisu w szablonie polecenia)

**Weryfikacja:**
- `node --test .claude/workflows/__tests__/przeglad-szerokosci.test.mjs .claude/workflows/__tests__/sloty-stacku.test.mjs stacks/web/__tests__/role.test.mjs stacks/expo/__tests__/tester.test.mjs` przechodzi
- `node stacks/testuj-wariant.mjs expo` przechodzi
- `pnpm test` przechodzi

### Faza 4 — Uwagi agentów budujących

**Zależy od:** Faza 3

- [x] **IU-8: Pole uwag do podjęcia i lista uwag z wykonania fazy**

**Cel:** Agent budujący oddziela uwagi do podjęcia od opisu odchyleń, a wykonanie fazy zwraca autopilotowi ponumerowaną listę uwag.

**Wymagania:** R3, R12

**Zależności:** IU-5

**Pliki:**

| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |
|---|---|---|---|---|
| Modyfikuj | `.claude/agents/feature-builder-ui.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/agents/feature-builder-ui-figma.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/agents/feature-builder-data.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/agents/feature-builder-fullstack.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/agents/feature-builder-fullstack-figma.md` | — → — | — | zostaje |
| Modyfikuj | `stacks/expo/nakladka/.claude/agents/feature-builder-ui.md` | — → — | — | zostaje |
| Modyfikuj | `stacks/expo/nakladka/.claude/agents/feature-builder-ui-figma.md` | — → — | — | zostaje |
| Modyfikuj | `stacks/expo/nakladka/.claude/agents/feature-builder-data.md` | — → — | — | zostaje |
| Modyfikuj | `stacks/expo/nakladka/.claude/agents/feature-builder-fullstack.md` | — → — | — | zostaje |
| Modyfikuj | `stacks/expo/nakladka/.claude/agents/feature-builder-fullstack-figma.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/workflows/dev-docs-execute-wf.js` | 610 → 645 | workflow samowystarczalny, bez importów; powody zmiany: 2 (schemat wyniku agenta, wynik wykonania fazy) | zostaje |
| Stwórz | `.claude/workflows/__tests__/uwagi-builderow.test.mjs` | 0 → 150 | — | nowy |
| Test (unit) | `.claude/workflows/__tests__/szkielet-buildera.test.mjs` | 135 → 142 | — | zostaje |
| Test (unit) | `.claude/workflows/__tests__/wznowienie-execute.test.mjs` | 177 → 200 | — | zostaje |
| Test (unit) | `.claude/workflows/__tests__/domkniecie-bramki.test.mjs` | 125 → 129 | — | zostaje |

**Rozmiar:** zostaje w całości (15 plików, 7 scenariuszy) — dziesięć plików ról dostaje tę samą zmianę jednego zdania, a test szkieletu wymaga, żeby każde pole schematu miało polecenie w każdym pliku roli w tej samej zmianie.

**Delegate to:** feature-builder-data

**Skills in play:** supabase-dev-guidelines, security, sentry-integration

**Podejście:**
- Schemat wyniku agenta budującego dostaje opcjonalne pole `doPodjecia` (lista tekstów).
- W każdym z dziesięciu plików ról: ze zdania o polu `odchylenia` znika wyliczenie sprawdzeń, których agent nie wykonał (z przykładami), i końcówka o tym, że wpis z dziennika mówi review i operatorowi, czego nie sprawdzono; dochodzi zdanie z Tekstów o polu `doPodjecia`. Reguła statusu zostaje dosłownie: brak środowiska nie zmienia statusu jednostki, bo autopilot zatrzymuje przebieg przy każdym statusie innym niż ukończony. Linie o samosprawdzeniu i statusie zostają bez zmian. Niewykonane sprawdzenie ma odtąd jedno miejsce w wyniku. `odchylenia` zostają opisem tego, co agent zrobił inaczej niż w planie; `nastepneKroki` bez zmian (przyjęte przez sesję 2026-12-18).
- Każda pozycja `doPodjecia` podaje plik, którego dotyczy, i jednym zdaniem to, czego agent nie sprawdził albo nie naprawił.
- Nowa czysta funkcja `uwagiBuilderow(wyniki, faza, tylkoUkonczone, odNumeru)` zwraca listę `{id, iu, rodzaj, tresc}`: `id` w formacie `U<faza>.<n>`, `rodzaj` to `do-podjecia` albo `nastepny-krok`. Numeracja zaczyna się od `odNumeru` — pierwszego numeru wolnego w stanie fazy, który autopilot podaje wykonaniu razem z listą jednostek ukończonych; pierwsze podejście dostaje 1. Identyfikator jest więc unikalny także po przerwanym i wznowionym wykonaniu. Wzorzec: `decyzjeBuilderow`.
- Wynik wykonania fazy niesie pole `uwagiBuilderow` w trzech drogach: po domknięciu, przy domknięciu bez wyniku i przy przerwaniu (wtedy tylko uwagi jednostek ukończonych, jak decyzje).
- Polecenie domknięcia fazy dostaje pozycje `doPodjecia` obok odchyleń i następnych kroków i przenosi je do dziennika zadania osobnym zdaniem; test domknięcia, który przypina brzmienie o dzienniku, dostaje to zdanie.

**Zmiany względem podejścia (przyjęte przez sesję 2026-12-19, po odczycie 606 wyników agentów budujących z dawnych przebiegów i niezależnym review):**
- `nastepneKroki` jest listą, jedna sprawa na pozycję (tekst i `null` nadal przechodzą). Pole było wypełnione prawie zawsze, a w jednym tekście stało po kilka spraw: jako jedna uwaga rozliczenie pierwszej zamykałoby pozostałe. Tablicę JSON zapisaną jako tekst kod rozbija sam; wpisy „brak” i puste odpadają.
- Linia roli o `doPodjecia` ma dwa zdania więcej. Pierwsze wyłącza scenariusze, porównanie z makietą, budowanie, pełny zestaw testów i bramki: to praca testera, odbioru i domknięcia, a stanowiła 22% niewykonanych sprawdzeń w dawnych wynikach. Drugie mówi, że jedna sprawa stoi w jednym polu.
- Błąd, który zostaje po samosprawdzeniu poza plikami jednostki, idzie do `doPodjecia` zamiast do `odchylenia`. Plan zostawiał tę linię bez zmian, ale wtedy znana usterka omijałaby śledzenie.
- Wynik wykonania ma też pole `iuZbudowane`, liczone w kodzie: po nim autopilot zdejmie stare uwagi jednostki zbudowanej od nowa, także gdy nowych nie ma. Numer jednostki ma jedną postać („IU-7”).
- Domknięcie częściowe dostaje raport jednostek ukończonych i przepisuje go do dziennika. Dotąd ich odchylenia ginęły, bo świeży przebieg tych jednostek nie buduje.
- Test uruchamia całe wykonanie fazy na atrapach agentów, więc sprawdza wynik, który dostaje autopilot, a nie tekst źródła. Zmienione testy: pięć asercji, które przypinały wywołanie `wynikDomkniecia`, i kształt planu domknięcia częściowego.
- Znane ograniczenie: sprawy ponumerowane wewnątrz jednego tekstu zostają jedną uwagą, bo numeracja bywa też wyliczeniem w jednej sprawie.

**Teksty (verbatim):**
- Zdanie w plikach ról: „W `doPodjecia` wpisujesz każde sprawdzenie, którego nie wykonałeś, i każdą znaną usterkę, której nie naprawiłeś: plik i jedno zdanie, co zostało. Po fazie recenzent rozlicza każdą taką pozycję: naprawa, pozycja na liście odbioru albo decyzja operatora.”
- Zdanie w poleceniu domknięcia: „Pozycje `doPodjecia` przepisz do dziennika zadania pod jednostką, z dopiskiem „do podjęcia”.”

**Wzorce do naśladowania:**
- `.claude/workflows/dev-docs-execute-wf.js` (funkcje `decyzjeBuilderow`, `wynikDomkniecia`)
- `.claude/workflows/__tests__/wznowienie-execute.test.mjs`

**Scenariusze testowe:**
- [Unit] dwa wyniki agentów z trzema pozycjami `doPodjecia` i jednym `nastepneKroki` dają cztery uwagi z identyfikatorami `U2.1`–`U2.4` w fazie 2
- [Unit] drugie podejście z `odNumeru` równym 5 numeruje uwagi od `U2.5`
- [Unit] agent zablokowany nie daje uwag, a przy przerwaniu liczą się tylko jednostki ukończone
- [Unit] wynik domknięcia bez odpowiedzi agenta nadal niesie uwagi
- [Unit] każdy z dziesięciu plików ról (rdzeń i nakładka Expo) zawiera polecenie dla pola `doPodjecia` nie zawiera już wyliczenia niewykonanych sprawdzeń w zdaniu o `odchylenia` i nadal zawiera regułę, że brak środowiska nie zmienia statusu
- [Unit] schemat wyniku agenta przyjmuje wynik bez pola `doPodjecia`, a polecenie domknięcia zawiera zdanie o dzienniku
- [Unit] workflow wykonania parsuje się po zmianie

**Weryfikacja:**
- `node --test .claude/workflows/__tests__/uwagi-builderow.test.mjs .claude/workflows/__tests__/szkielet-buildera.test.mjs .claude/workflows/__tests__/wznowienie-execute.test.mjs .claude/workflows/__tests__/domkniecie-bramki.test.mjs` przechodzi
- `node stacks/testuj-wariant.mjs expo` przechodzi
- `pnpm test` przechodzi

- [x] **IU-9: Uwagi w stanie autopilota i w review fazy**

**Cel:** Autopilot pamięta uwagi między fazami i wznowieniami, a recenzent zgodności z planem rozlicza otwarte uwagi w review każdej fazy.

**Wymagania:** R3

**Zależności:** IU-7, IU-8

**Pliki:**

| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |
|---|---|---|---|---|
| Modyfikuj | `.claude/workflows/dev-autopilot-wf.js` | 2104 → 2165 | workflow samowystarczalny, bez importów; powody zmiany: 3 (stan faz, przekazanie uwag do review, linia w poleceniu naprawy) | zostaje |
| Modyfikuj | `.claude/workflows/dev-docs-review-wf.js` | 1068 → 1100 | workflow samowystarczalny, bez importów; powody zmiany: 1 (blok uwag w poleceniu recenzenta) | zostaje |
| Modyfikuj | `.claude/agents/spec-compliance-reviewer.md` | — → — | — | zostaje |
| Test (unit) | `.claude/workflows/__tests__/uwagi-builderow.test.mjs` | 150 → 270 | — | zostaje |
| Test (unit) | `.claude/workflows/__tests__/stan-fazy.test.mjs` | 251 → 270 | — | zostaje |
| Test (unit) | `.claude/workflows/__tests__/reviewer-prompt.test.mjs` | 178 → 200 | — | zostaje |
| Test (unit) | `.claude/workflows/__tests__/fix-p1-p2.test.mjs` | 82 → 92 | — | zostaje |

**Rozmiar:** zostaje w całości (7 plików, 10 scenariuszy) — stan, przekazanie do review i rozliczenie po review to jeden cykl życia uwagi; podział zostawiłby stan z uwagami, których nic nie rozlicza.

**Delegate to:** feature-builder-data

**Skills in play:** supabase-dev-guidelines, security, sentry-integration

**Podejście:**
- Stan autopilota: każda faza dostaje pole `uwagi` (lista `{id, iu, rodzaj, tresc, status}`), statusy `otwarta`, `podjeta`, `operator`, `decyzja`, `zamknieta`. Polecenie startowe, które przepisuje stan, dostaje linię o przepisaniu pola bez zmian; bez niej schemat stanu wymazałby je przy wznowieniu. Brak pola w stanie zadania sprzed zmiany czyta się jak pustą listę.
- Po wykonaniu fazy autopilot zapisuje uwagi z pola `uwagiBuilderow` (IU-8) ze statusem `otwarta`, także wtedy, gdy wykonanie nie skończyło się powodzeniem: zapis uwag stoi przed zatrzymaniem przebiegu. Uwagi jednostki zbudowanej ponownie zastępują jej wcześniejsze uwagi otwarte.
- Wykonanie fazy dostaje od autopilota pierwszy wolny numer uwagi w fazie (o jeden większy od najwyższego w stanie).
- Review fazy dostaje argument z otwartymi uwagami tej fazy i faz wcześniejszych (wzorzec przekazania: wynik doradcy bazy). Blok „Uwagi agentów budujących” trafia tylko do polecenia recenzenta zgodności z planem.
- Recenzent rozlicza każdą uwagę jedną z czterech reguł (przyjęte przez sesję 2026-12-18): (1) uwaga opisuje brak albo usterkę w zakresie planu zadania, także w pliku z wcześniejszej fazy, i recenzent potwierdzi ją w kodzie — finding P2 typu KOD z plikiem do zmiany; (2) uwaga opisuje sprawdzenie, którego nie dało się wykonać bez środowiska, urządzenia albo usługi — finding typu OPERATOR, który istniejącą drogą trafia na listę odbioru jako pozycja do wykonania; (3) uwaga wymaga decyzji poza planem — finding typu DECYZJA; (4) uwaga jest wykonana, nieaktualna albo czeka na późniejszą fazę — bez findingu. Opis findingu zaczyna się od identyfikatora uwagi (Teksty). Zdanie roli o cytowaniu w findingu linii z diffu fazy dostaje wyjątek: finding z uwagi albo z dziennika cytuje identyfikator uwagi i `plik:linia` miejsca, którego dotyczy, także spoza diffu bieżącej fazy (przyjęte przez sesję 2026-12-18).
- Recenzent zgodności czyta też wpisy dziennika zadania dla jednostek bieżącej fazy. Odchylenie, które opisuje usterkę albo niewykonane sprawdzenie, zgłasza tymi samymi regułami z prefiksem dziennika (Teksty); odchylenia informacyjne pomija. Odchylenia nie trafiają do stanu.
- Autopilot po review oznacza uwagi, których identyfikator wystąpił w findingach: `podjeta` dla findingu do naprawy, `operator` dla findingu typu OPERATOR, `decyzja` dla findingu typu DECYZJA. Pozostałe zostają `otwarta` i wracają w review następnej fazy; tak uwaga dotycząca późniejszej fazy jest sprawdzana ponownie.
- Po fixie fazy autopilot rozlicza uwagi podjęte po wpisach w liście pozycji nienaprawionych z wyniku naprawy (przyjęte przez sesję 2026-12-18): polecenie naprawy dostaje linię z Tekstów, która każe dodać wpis z prefiksem uwagi dla każdego findingu z uwagi, którego naprawa nie zamknęła, także gdy sprawa idzie do znanych problemów jako nierozwiązane P2 (dziś taki finding nie ma wpisu na liście pozycji nienaprawionych). Uwaga z wpisem zaczynającym się od prefiksu operatora dostaje status `decyzja` (wiersz decyzji zapisuje istniejąca droga ze źródłem naprawy, więc sprawa nie trafia na listę odbioru drugi raz); uwaga z innym wpisem wraca do `otwarta`; uwaga bez wpisu dostaje `zamknieta`. Schemat wyniku naprawy się nie zmienia.
- Schemat findingów review się nie zmienia. Finding ma plik do zmiany, bo kontrola fixa cofa zmiany w plikach spoza listy findingów.
- Faza bez review albo review bez recenzenta zgodności zostawia uwagi otwarte.
- Decyzje i pozycje operatora z uwag nie zmieniają bramki fazy w raporcie przebiegu.

**Zmiany względem podejścia (przyjęte przez sesję 2026-12-19, po niezależnym review z odegraniem 3000 losowych zadań na atrapach agentów):**
- Recenzent zgodności może zamknąć uwagę wpisem `uwagiZamkniete` z powodem (osobny schemat tego recenzenta, schemat findingów bez zmian). W dawnych przebiegach jedno zadanie dawało do 85 następnych kroków, w większości informacyjnych: bez zamknięcia wracałyby w review każdej fazy i na końcu jako decyzje operatora. Powód i treść zamkniętej uwagi stoją w raporcie `review-faza-N.md`, a gdy review fazy się powtórzy, w historii gita.
- Treść rozliczonej uwagi znika ze stanu. Agent przepisuje ten plik około 20 razy na przebieg, a same następne kroki miały do 34 tys. znaków.
- Statusy liczy kod review z potwierdzonych findingów (pole `uwagi` wyniku), a nie autopilot z opisów przepisanych przez agenta raportu. Początek opisu zapisany inaczej („**uwaga U2.1:**”, „U2.1 —”, „uwaga U2.1, U2.3:”) kod sprowadza do jednej postaci. Wcześniej zgubiony początek dawał operatorowi tę samą pozycję po każdej fazie. Gdy zgubi go agent raportu, kod oddaje go temu samemu findingowi (plik, typ i początek treści).
- Finding z uwagi usunięty jako duplikat oddaje identyfikator temu, który został. Nie dotyczy to findingu testera ani przejścia ze sprawdzenia operatora na finding do naprawy: wtedy uwaga zostaje otwarta. Usterka scalona z pytaniem do operatora czeka na jego odpowiedź.
- Po naprawie uwaga jest zamknięta tylko wtedy, gdy nic nie wskazuje inaczej. Wpis operatora z jej numerem daje decyzję, a każda inna wzmianka w pozycjach nienaprawionych, nierozwiązane P2 bez wskazania uwagi i nieudany zapis decyzji zostawiają ją otwartą.
- Uwagi trafiają do stanu już w zapisie domknięcia fazy. Wcześniej limit konta tuż po wykonaniu zostawiał na dysku fazę „wykonaną” bez jej uwag.
- Walidacja fixa, której nie dało się uruchomić, zapisuje decyzje fixa przed zatrzymaniem; dotąd przepadały.
- Agent raportu zostawia na liście operatora pozycje z uwag, gdy review fazy się powtarza, bo rozliczonej uwagi nikt drugi raz nie zgłosi. Pozycje uwag, które to review ocenia od nowa, usuwa, gdy nie ma ich w findingach.
- Reguły roli: waga P1 przy danych, uprawnieniach i płatnościach; czynność człowieka (konto, zakup, sekret) jak sprawdzenie operatora; trzy rodzaje uwag zostają otwarte, w tym sprawa zapisana już jako nierozwiązane P2, żeby naprawa nie biegła w każdej fazie. Sprawdzenie zamyka tylko linia odhaczona albo taka, która trafia do operatora. W dzienniku recenzent pomija pozycje „do podjęcia” i następne kroki, bo rozlicza je blok uwag. Gdy migracje są wgrane na bazę e2e, recenzent wie o tym z polecenia.
- Testy cyklu życia uwagi stoją w `uwagi-autopilot.test.mjs` (cały autopilot i całe review na atrapach, wspólny pomocnik `atrapy-workflowow.mjs`), więc `reviewer-prompt.test.mjs` i `fix-p1-p2.test.mjs` zostały bez zmian.

**Teksty (verbatim):**
- Prefiks opisu findingu z uwagi: „uwaga U<faza>.<n>:”
- Prefiks opisu findingu z dziennika: „dziennik IU-<n>:”
- Nagłówek bloku w poleceniu recenzenta: „=== UWAGI AGENTÓW BUDUJĄCYCH ===”
- Linia w poleceniu naprawy: „Dla każdego findingu, którego opis zaczyna się od „uwaga U”, a którego nie naprawiłeś (także gdy zapisujesz go w known-issues jako nierozwiązane P2), dodaj wpis w `nienaprawione` z tym prefiksem i numerem (także po prefiksie OPERATOR:), bo po nim orkiestrator rozlicza uwagę.”

**Wzorce do naśladowania:**
- `.claude/workflows/dev-docs-review-wf.js` (funkcja `blokAdvisors`)
- `.claude/workflows/__tests__/stan-fazy.test.mjs`

**Scenariusze testowe:**
- [Unit] uwagi z wykonania fazy 2 lądują w stanie fazy 2 jako otwarte i przechodzą bez zmian przez zapis i odczyt stanu; stan bez pola uwag czyta się jak pustą listę
- [Unit] wykonanie fazy zakończone bez powodzenia zapisuje uwagi przed zatrzymaniem, a kolejne podejście dostaje pierwszy wolny numer
- [Unit] finding P2 z prefiksem `uwaga U2.1:` zmienia status na podjętą, finding typu OPERATOR z prefiksem `uwaga U2.2:` na status operatora, finding typu DECYZJA z prefiksem `uwaga U2.3:` na decyzję, a uwaga bez findingu zostaje otwarta
- [Unit] po fixie uwaga bez wpisu w pozycjach nienaprawionych jest zamknięta, uwaga z wpisem wraca do otwartych, a uwaga z wpisem z prefiksem operatora dostaje status decyzji
- [Unit] polecenie naprawy zawiera linię o wpisie z prefiksem uwagi dla każdego nienaprawionego findingu z uwagi
- [Unit] review fazy 4 dostaje otwarte uwagi z faz 2 i 3, a nie dostaje podjętych ani zamkniętych
- [Unit] blok uwag jest w poleceniu recenzenta zgodności z planem i nie ma go w poleceniach pozostałych recenzentów
- [Unit] plik roli recenzenta zawiera cztery reguły rozliczenia, regułę o dzienniku, oba prefiksy i wyjątek od cytowania linii z diffu fazy
- [Unit] uwagi jednostki zbudowanej ponownie zastępują jej wcześniejsze uwagi otwarte
- [Unit] oba workflowy parsują się po zmianie

**Weryfikacja:**
- `node --test .claude/workflows/__tests__/uwagi-autopilot.test.mjs .claude/workflows/__tests__/uwagi-builderow.test.mjs .claude/workflows/__tests__/stan-fazy.test.mjs .claude/workflows/__tests__/reviewer-prompt.test.mjs .claude/workflows/__tests__/fix-p1-p2.test.mjs` przechodzi
- `pnpm test` przechodzi

- [x] **IU-10: Kontrola nierozliczonych uwag przed walidacją końcową**

**Cel:** Przed walidacją końcową jeden agent rozstrzyga uwagi, które zostały otwarte, a nierozliczone trafiają do decyzji operatora i na listę odbioru.

**Wymagania:** R3

**Zależności:** IU-9

**Pliki:**

| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |
|---|---|---|---|---|
| Modyfikuj | `.claude/workflows/dev-autopilot-wf.js` | 2165 → 2215 | workflow samowystarczalny, bez importów; powody zmiany: 1 (krok przed walidacją końcową) | zostaje |
| Modyfikuj | `.claude/workflows/dev-docs-complete-wf.js` | 332 → 336 | bez wydzielenia 336; powody zmiany: 1 (opis źródeł decyzji); workflow samowystarczalny, bez importów | zostaje |
| Modyfikuj | `.claude/skills/dev-docs-complete/SKILL.md` | — → — | — | zostaje |
| Modyfikuj | `.claude/skills/dev-smoke/SKILL.md` | — → — | — | zostaje |
| Test (unit) | `.claude/workflows/__tests__/uwagi-builderow.test.mjs` | 270 → 340 | bez wydzielenia 340; powody zmiany: 1 (cykl życia uwagi agenta budującego); eksporty 0; importy z 1 domeny; test-lustro tak; reguła 5 s tak | zostaje |
| Test (unit) | `.claude/workflows/__tests__/decyzje-operatora.test.mjs` | 254 → 275 | — | zostaje |
| Test (unit) | `.claude/workflows/__tests__/wywolania-agentow.test.mjs` | 110 → 114 | — | zostaje |

**Delegate to:** feature-builder-data

**Skills in play:** supabase-dev-guidelines, security, sentry-integration

**Podejście:**
- Między końcem pętli faz a walidacją końcową autopilot zbiera uwagi ze statusem `otwarta` ze wszystkich faz. Pusta lista: krok się nie uruchamia.
- Niepusta lista: jeden agent kontroli (klasa sceptyka, tylko odczyt) dostaje uwagi i zakres zmian zadania i dla każdej zwraca wynik: `zrobiona` z dowodem `plik:linia`, `nieaktualna` z powodem albo `otwarta` z `plik:linia` miejsca, którego dotyczy, i pytaniem jednym zdaniem.
- Uwagi z wynikiem `otwarta` autopilot zapisuje istniejącą funkcją zapisu decyzji ze źródłem `ZRODLO_UWAGI = 'uwaga buildera'` (stała w `dev-autopilot-wf.js`), w fazie, z której uwaga pochodzi. Wiersz trafia do sekcji decyzji operatora w `known-issues.md`, więc lista odbioru pokazuje go w „Decyzjach przed PR” bez zmian w generatorze listy.
- Agent, który nie zwrócił wyniku, nie zamyka uwag: wszystkie otwarte idą do decyzji operatora drugim wzorem wiersza z Tekstów, bez miejsca i pytania (przyjęte przez sesję 2026-12-18).
- Statusy po kontroli (`zamknieta` albo `decyzja`) trafiają do stanu, więc wznowiony przebieg nie powtarza kroku.
- Opisy źródeł znacznika decyzji w poleceniu zapisu autopilota, w `dev-docs-complete-wf.js`, w `dev-docs-complete/SKILL.md` (źródło 7) i w `dev-smoke/SKILL.md` (sekcja 1) dostają nowe źródło z jednym zdaniem: uwaga agenta budującego, której żaden recenzent nie rozliczył. Wzór pozycji listy odbioru w `dev-docs-complete/SKILL.md` (zamknięta lista źródeł w nawiasie) dostaje piąte źródło z Tekstów, a asercja w `decyzje-operatora.test.mjs`, która przypina ten wzór, jego nowe brzmienie (przyjęte przez sesję 2026-12-18).
- Nowe wywołanie agenta dostaje wpis w mapie klas i w tabeli wysiłku, których pilnuje test wywołań agentów.

**Zmiany względem podejścia (przyjęte przez sesję 2026-12-19, po niezależnym review, które przepuściło przez zapis decyzji 1376 prawdziwych uwag z dawnych przebiegów):**
- Treść zamkniętej uwagi zostaje w stanie razem z dowodem, a każde rozstrzygnięcie jest w logu. Stan idzie do archiwum zadania; bez tego błędnego „zrobiona” nikt by nie odnalazł.
- Wiersz decyzji powstaje z tego, co agent podał: miejsce, pytanie albo oba. Czynność człowieka (konto, zmienna, powtórzony test) nie ma miejsca w kodzie, a plan odsyłał ją wtedy do wzoru „nie rozstrzygnęła”, więc pytanie przepadało.
- Dwa wpisy o jednej uwadze zamykają ją tylko wtedy, gdy oba zamykają. Uwaga z kilkoma sprawami jest otwarta, dopóki zostaje choć jedna, a pytanie dotyczy tylko tej.
- Polecenie kontroli nie zamyka uwagi na podstawie nieodhaczonej linii „Test:” albo „Weryfikacja:” bez znacznika, bo taka linia nie trafia na listę odbioru. Informacje, porządki i usterki istniejących testów nie idą do operatora, a brak testu danych, uprawnień albo płatności idzie.
- Brak wyniku agenta kontroli: jedno ponowienie, dopiero potem wszystkie uwagi do decyzji. Nieudany zapis wierszy zostawia uwagi otwarte, więc wznowiony przebieg zapisze je jeszcze raz. Kontrola bierze też uwagi `podjeta`, które mogły zostać po ręcznej zmianie stanu.
- Stan ostatniej fazy idzie na dysk przed kontrolą: przebieg zatrzymany w jej trakcie nie powtarza naprawy.
- Zapis decyzji usuwa powtórzone P2 także z sekcji innej fazy, bo uwaga z fazy 1 bywa zgłoszona w review fazy 3.
- Sesja odbioru wykonuje sprawdzenie sama, a gdy nic nie zostało, nie pyta i zapisuje wynik `sprawdzone: …`. Pytanie zaczynające się od „Po wdrożeniu:” staje się pozycją „(po deployu)”.
- Telemetria liczy nową kontrolę w klasie sceptyka. Testy kontroli stoją w `uwagi-autopilot.test.mjs`.

**Teksty (verbatim):**
- Wiersz decyzji: `- [DECYZJA · faza <N> · uwaga buildera] <plik:linia> — <pytanie jednym zdaniem> (uwaga U<N>.<n>: <treść uwagi>)`
- Wzór pozycji listy odbioru: `- [ ] D1 (faza N, <fix | tura poprawkowa | review | autopilot | uwaga buildera>): <pytanie jednym zdaniem>`
- Wiersz decyzji bez wyniku kontroli: `- [DECYZJA · faza <N> · uwaga buildera] uwaga U<N>.<n>: <treść uwagi> — kontrola końcowa uwag nie rozstrzygnęła`

**Wzorce do naśladowania:**
- `.claude/workflows/dev-autopilot-wf.js` (funkcje `zapiszDecyzje`, `wierszDecyzji`)
- `.claude/workflows/__tests__/decyzje-operatora.test.mjs`

**Scenariusze testowe:**
- [Unit] zero otwartych uwag: krok kontroli nie wywołuje agenta
- [Unit] wynik `zrobiona` i `nieaktualna` zamyka uwagę, wynik `otwarta` daje wiersz decyzji ze źródłem `uwaga buildera` w fazie pochodzenia
- [Unit] brak wyniku agenta kontroli zamienia wszystkie otwarte uwagi na wiersze drugiego wzoru
- [Unit] wiersz decyzji z nowym źródłem jest liczony przez skrypt otwartych spraw listy odbioru jak pozostałe decyzje, a wzór pozycji w skillu archiwizacji wymienia pięć źródeł
- [Unit] wznowiony przebieg ze stanem po kontroli nie uruchamia kroku drugi raz
- [Unit] nowe wywołanie agenta ma klasę i wysiłek w mapach, a workflow parsuje się po zmianie

**Weryfikacja:**
- `node --test .claude/workflows/__tests__/uwagi-autopilot.test.mjs .claude/workflows/__tests__/uwagi-builderow.test.mjs .claude/workflows/__tests__/decyzje-operatora.test.mjs .claude/workflows/__tests__/wywolania-agentow.test.mjs` przechodzi
- `pnpm test` przechodzi
- `pnpm lint` przechodzi bez błędów

## Wpływ systemowy

- **Sesja odbioru.** Kolejność pracy: strażnik niecofniętych usterek, decyzje przed PR z krótkim review, logowanie i ocena wyglądu przez agenta z decyzjami o grupach i drugą rundą krótkiego review, reszta listy, ponowna ocena punktów dotkniętych zmianami, próba kontrolna, a pomiar pominięć tylko na polecenie operatora. Liczba otwartych pozycji czytana przez `/dev-pr` nadal pochodzi z checkboxów: punkt niesprawdzony zostawiony operatorowi i punkt z nierozstrzygniętą grupą blokują wysłanie PR miękką bramką jak dotąd; decyzja o grupie zamyka jej punkty.
- **Narzędzie makiet.** Punkty próby, dogrywki i punkty niesprawdzone zostawione operatorowi są dla narzędzia zwykłymi punktami otwartymi. Operator widzi w nim tylko to, co sesja zostawiła otwarte.
- **Autopilot.** Fazy dostają jedną nową bramkę domknięcia i jeden krok testera. Review dostaje krótki blok tekstu dla jednego recenzenta. Gdy po fazach zostały otwarte uwagi, przed walidacją końcową dochodzi kontrola (jeden agent, przy braku wyniku drugi raz), zapis stanu i jeden zapis decyzji na fazę, która je ma. Decyzje i pozycje operatora z uwag są widoczne na liście odbioru i nie zmieniają bramki fazy w raporcie przebiegu.
- **Stan autopilota.** Zadanie rozpoczęte przed zmianą nie ma pola uwag: odczyt traktuje brak pola jak pustą listę.
- **Plik projektu.** `.claude/projekt.json` dostaje dwa opcjonalne klucze wyjątków (teksty bez polskich znaków, trafienia przeglądu szerokości). Szablon tego pliku nie dostarcza, więc synchronizacja szablonu go nie nadpisuje.
- **Telemetria.** Nowa wersja rekordu skilla przelicza epizody, których transkrypty istnieją. Raport pokazuje nowe wiersze tylko dla skilli z danymi z okresu.
- **Wariant Expo.** Dostaje bramkę polskich znaków, pole uwag u agentów budujących, kontrolę uwag i strażnika w skrypcie otwartych spraw (zawsze pusty). Nie dostaje roli oceniacza, przeglądu szerokości ani podłożonych usterek.

## Ryzyka i zależności

- **Agent uznaje za zgodne coś, co się różni.** Badanie DiffSpot (arXiv 2605.29615) podaje 40,7% wykrytych drobnych zmian dla najlepszego modelu na parach zrzutów tej samej strony; to inny rodzaj zadania niż makieta kontra aplikacja, ale uzasadnia pomiar. Mitygacja: dowód stanu, wartości odczytane ze strony, próba kontrolna, podłożone usterki, a warunek etapu 2 opiera się na wyniku pomiaru.
- **Samodzielna naprawa psuje świadome odstępstwo.** W aa-exam ten sam przełącznik był błędem w nagłówkach uczestnika i świadomym wyborem w panelu admina. Mitygacja: reguła zgodnych źródeł, wiersz w tabeli grup dla każdej naprawy, druga runda krótkiego review, ponowna ocena punktów dotkniętych zmianą.
- **Podłożone usterki zostają w kodzie.** Mitygacja: odmowa startu na zmienionych plikach, klucz z treścią przed i po, cofnięcie sprawdzane gitem, strażnik na starcie `/dev-smoke` i `/dev-pr`, odmowa nadpisania pliku zmienionego po podłożeniu.
- **Pomiar pominięć zawyża wynik.** Rola ma dostęp do plików projektu, a usterki leżą w drzewie roboczym jako niezacommitowana zmiana. Mitygacja: zakaz poleceń gita w pliku roli i to samo polecenie co przy zwykłej ocenie (rola nie wie, że to pomiar); ryzyko zostaje i jest wymienione przy wyniku.
- **Koszt oceniacza w pierwszym odbiorze obejmuje przebieg pomiarowy.** Raport liczy koszt typu podagenta na epizod; przy odbiorze z pomiarem liczba jest wyższa. Do odczytu kosztu samej oceny służą odbiory bez pomiaru.
- **Fałszywe trafienia bramki polskich znaków.** Mitygacja: słownik pewnych słów, pomijanie ścieżek i kluczy, lista wyjątków projektu z decyzją widoczną dla operatora.
- **Agent domknięcia nadużywa listy wyjątków.** Każdy wpis jest decyzją autopilota na liście odbioru; operator może go cofnąć odpowiedzią „Popraw”.
- **Przegląd szerokości wydłuża review.** Siedem szerokości na trasę i limit czasu na wywołanie; koszt w tokenach jest mały (skrypt, nie ocena obrazu), ale czas fazy rośnie. Zawieszanie się zrzutów w testerze nie dotyczy przeglądu, bo przegląd nie robi zrzutów.
- **Agenci budujący nadal wpisują uwagi w odchylenia.** Mitygacja: zmienione zdanie w pliku roli i recenzent zgodności, który czyta dziennik fazy. Do sprawdzenia na pierwszym zadaniu po wdrożeniu.
- **Testy kontraktu przypięte do brzmienia skilli i poleceń.** Każda jednostka uruchamia pełny `pnpm test`, a jednostki zmieniające rdzeń także testy wariantu Expo; zmiana brzmienia poza zakresem jednostki jest błędem jednostki.
- **Kontroler planu zgłasza workflowy jako za długie.** `plan.mjs sprawdz` stosuje próg 360 linii do plików `.js` workflowów, które z założenia są jednym plikiem bez importów (dziś 595–2089 linii). Sześć błędów tego rodzaju w tym planie to znane ograniczenie kontrolera, nie wada planu; wydzielenie modułu z workflowu jest poza zakresem.
- **Kolejność.** Faza 2 wymaga fazy 1 (rola i werdykty). Faza 4 zmienia te same workflowy co IU-5 i IU-7, więc idzie po fazie 3. Fazy 1–2 i 3–4 są od siebie niezależne.

## Dokumentacja / Notatki operacyjne

- Projekty dostają zmianę przez `/sync-template`. Po synchronizacji sesja odbioru i autopilot startują w nowej sesji, bo instrukcje są buforowane.
- Próba: pierwsze trzy odbiory zadań z makietami po fazach 1 i 2. Po każdym: wynik próby kontrolnej z podsumowania, a po pierwszym także pomiar pominięć na polecenie operatora.
- Decyzja o etapie 2 zapada po raporcie telemetrii z trzech odbiorów (pole „Operator checklist” w IU-4). Dawnych odbiorów nie da się policzyć tą samą miarą (zatrzymywały się zwykłym tekstem), więc czas zatrzymań jest liczbą do oceny operatora, a nie warunkiem.

## Rozważane alternatywy

- **Ocena wizualna od razu w testerze każdej fazy.** Docelowy kształt (decyzja operatora z 2026-12-18), odłożony do etapu 2: koszt i odsetek pominięć są nieznane, a błąd procedury w autopilocie zmieniałby kod bez nadzoru.
- **Algorytmiczne porównanie pikseli.** Odrzucone w szablonie od maja 2026: fonty i antyaliasing dają fałszywe różnice między makietą a aplikacją.
- **Śledzenie wszystkich odchyleń zamiast nowego pola.** Odrzucone: ok. 200 pozycji informacyjnych na zadanie. Zamiast tego recenzent czyta dziennik fazy raz.
- **Rola loguje się sama kontem testowym z pliku środowiska.** Odłożone do etapu 3: zmienia regułę, że hasła nie czyta agent sesji odbioru, i wymaga odbioru na serwerze testowym.
- **Podłożone usterki na kopii projektu.** Odrzucone na etap 1: drugi serwer, port i pliki środowiska; do powrotu, gdy pomiar miałby biec bez sesji odbioru.
- **Pomiar pominięć uruchamiany przez sesję automatycznie.** Odrzucony: sesja zmieniałaby kod projektu bez prośby operatora.
- **Plik zdarzeń zapisywany przez skill.** Odrzucony: plik w drzewie projektu zatrzymuje autopilota i `/dev-pr`, a transkrypt już ma pytania i znaczniki czasu.
- **Bramka polskich znaków jako ostrzeżenie dla recenzentów.** Odrzucona: recenzent może ostrzeżenie pominąć, a bramka domknięcia daje pewną naprawę w fazie.

## Metryki sukcesu

- Odbiór zadania z makietami: operator nie ocenia pojedynczych ekranów poza próbą kontrolną i punktami, które sam wybrał do obejrzenia; liczba jego decyzji o wyglądzie równa się liczbie grup niejednoznacznych i powodów niesprawdzenia.
- Pomiar pominięć: wszystkie krytyczne podłożone usterki wykryte, przy co najmniej trzech potwierdzonych.
- Próba kontrolna: zero pominięć w trzech kolejnych odbiorach.
- Telemetria: raport podaje liczbę i czas zatrzymań w `/dev-smoke` i `/dev-pr`; liczby służą ocenie operatora, bez porównania z odbiorami sprzed zmiany.
- Autopilot: w zadaniu po wdrożeniu żadna pozycja `doPodjecia` nie kończy bez findingu, zamknięcia z dowodem albo wiersza decyzji.

## Źródła i referencje

- **Dokument źródłowy:** docs/reviews/2026-12-18-skrocenie-odbioru-po-autopilocie.md
- Powiązany kod: `.claude/skills/dev-smoke/SKILL.md`, `.claude/scripts/makieta/`, `.claude/scripts/bramki/`, `.claude/scripts/telemetria/`, `.claude/workflows/dev-autopilot-wf.js`, `.claude/workflows/dev-docs-execute-wf.js`, `.claude/workflows/dev-docs-review-wf.js`
- Wcześniejsze plany szablonu: `docs/plans/2026-10-20-001-feat-makieta-obok-aplikacji-plan.md`
- Badanie: DiffSpot, https://arxiv.org/abs/2605.29615 (abstrakt i fragmenty)
