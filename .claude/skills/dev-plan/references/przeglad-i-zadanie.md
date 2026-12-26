# Przegląd spójności i zadanie dla autopilota (dev-plan 6.2b–6.7)

Czytasz ten plik w sesji `/dev-plan` po kroku 6.2a albo w nowej sesji, która dostała polecenie dokończenia planu od kroku 6.2b. Wejście: plan w `docs/plans/` z zielonym `sprawdz` i commitem roboczym na gałęzi `feature/<zadanie>`.

## Start w nowej sesji

Sesja, która napisała plan, pomija tę sekcję.

1. Skilla `/dev-plan` nie wywołujesz: wszedłby do kontekstu w całości, a ten plik wystarcza. Krok spoza tego pliku (0.1, 0.3, 3.3, 3.7) otwierasz w `.claude/skills/dev-plan/SKILL.md` jako jedną sekcję (`grep -n '^#### '`, potem Read z `offset` i `limit`).
2. Gałąź: `git branch --show-current` = `feature/<zadanie>`, inaczej `git checkout feature/<zadanie>`. Niezacommitowane pliki spoza `docs/plans/`, `docs/operator/` i `docs/brainstorms/` pokazujesz operatorowi i pytasz, co z nimi zrobić.
3. Stan: `node .claude/scripts/plan/plan.mjs sprawdz docs/plans/<plik>.md` (błędy poprawiasz w planie, uwagi idą do handoffu) i `node .claude/scripts/plan/plan.mjs spojnosc docs/plans/<plik>.md`. `ok: true` i brak `docs/active/<zadanie>/` → przegląd jest skończony, zaczynasz od 6.4. W pozostałych przypadkach pole `stanFaz` mówi, co przeglądasz: fazy `czysta` nie czytasz ponownie (nowe `--czytanie` skasowałoby jej wynik i zużyło turę), `nieczytana` i `zmieniona` idą do 6.2b punkt 1, a `czytana` ma wynik w pliku niżej. Gdy polecenie wymienia fazy zadania w toku, przeglądasz tylko je. Istnieje `docs/plans/<feature-slug>-badania/przeglad-spojnosci.md` → poprzednia sesja przerwała przegląd w połowie: zaczynasz od sekcji „Przekazanie w środku przeglądu”.
4. Planu ani kodu nie czytasz w całości. Fazy bierzesz z `grep -n '^### Faza' <plan>`, a jednostkę otwierasz dopiero wtedy, gdy recenzent ma do niej pozycję.
5. Pytania zadajesz narzędziem `AskUserQuestion`, po jednym. Gdy polecenie mówi „Decydujesz sam, bez pytań”, obowiązuje tryb bez pytań: każde pytanie rozstrzygasz opcją rekomendowaną (bez rekomendacji: najbezpieczniejszą dla zakresu planu), zapisujesz decyzję w planie i wypisujesz ją w handoffie; przy czerwonej bramce gotowości kończysz turę opisem.

## Przekazanie w środku przeglądu

Hook `kontekst-sesji` pokazał w trakcie 6.2b próg 65% albo 80% → nowych recenzentów nie uruchamiasz i przekazujesz pracę:

1. Poprawki, które już rozstrzygnąłeś, są w pliku planu, a każda faza z wynikiem „brak otwartych pozycji” ma zapis `--czysta` (6.2b punkt 2).
2. Resztę zapisujesz do `docs/plans/<feature-slug>-badania/przeglad-spojnosci.md`, bo zapis czytania zużył turę, a pozycje są tylko w tej rozmowie. Jedna sekcja na fazę: `## Faza <N>, tura <T>` i pod nią nienaniesione pozycje recenzenta dosłownie albo `bez wyniku`, gdy recenzent nie wrócił.
3. Commit roboczy: plan, `docs/plans/<plik>.spojnosc.json` i ten plik, jawnymi ścieżkami (`docs: plan roboczy <zadanie>, przegląd w toku`). Zadanie w toku (istnieje `docs/active/<zadanie>/`) → przed commitem `plan.mjs odswiez docs/active/<zadanie> --zapisz` i ten katalog w commicie: skrypt porównuje plan z `HEAD`, więc poprawka zacommitowana bez niego nie trafi do pliku zadań.
4. Operatorowi podajesz `/clear` (albo nową sesję) i wiadomość:

```text
Przeczytaj `.claude/skills/dev-plan/references/przeglad-i-zadanie.md` i dokończ plan `docs/plans/<plik>.md` (gałąź `feature/<zadanie>`) od kroku 6.2b. Nie czytasz całego planu ani kodu. <tylko przy zadaniu w toku: Zadanie jest w toku, przeglądasz fazy <numery>.> <tylko w trybie bez pytań: Decydujesz sam, bez pytań.>
```

Nowa sesja zaczyna od tego pliku, zanim zapisze kolejne czytania: pozycje rozstrzyga i nanosi wg 6.2b (punkty 3 i 4), a recenzenta fazy `bez wyniku` uruchamia ponownie z tym samym numerem tury i bez `--czytanie`. Do nagłówka obsłużonej sekcji dopisuje `— naniesione`; takich sekcji kolejna sesja nie czyta. Listę „Przyjąłem sam” do handoffu (6.7) zbierasz razem z decyzjami poprzedniej sesji: `grep -n 'przyjęte przez sesję' docs/plans/<plik>.md`.

## Kroki

#### 6.2b Przegląd spójności planu

Każdy plan, także Lekki, przechodzi przegląd spójności przed zadaniem dla autopilota (punkt 41: w aa-exam E3 test wymagał imienia w mailu logowania, makieta i teksty go nie miały, a granice zabraniały tekstów spoza makiet — faza 3 stanęła w runie, bo nikt nie zestawił źródeł przed startem). Decyzje o podziale dużych IU (`SKILL.md` 3.3, pole Rozmiar) zapadają przed tym krokiem.

1. **Czytanie.** Po zielonym `sprawdz` zapisz czytanie każdej fazy, którą teraz przeglądasz — po kolei, w jednym poleceniu, bo zapis idzie do jednego pliku: `for f in <fazy>; do node .claude/scripts/plan/plan.mjs spojnosc docs/plans/<plik>.md --faza $f --czytanie; done`. Wynik podaje `tura` fazy. Potem uruchom naraz, narzędziem `Agent` z typem `spojnosc-planu`, po jednym agencie na fazę planu, z poleceniem: „Przegląd spójności fazy <N> planu `docs/plans/<plik>.md`, tura <T>.” Polecenie ma tylko to zdanie: bez dopisków o sprawach rozstrzygniętych, zakresie czy głębokości — rozstrzygnięte sprawy agent rozpoznaje po oznaczeniu w planie (punkt 4), a od tury 2 sam pobiera ze skryptu różnicę fazy (`--roznica`) i sprawdza zmienione miejsca zamiast całej fazy. Agent czyta plan, wymagania, checklistę przygotowania, SPEC makiet i obecne pliki sam, ze świeżym kontekstem; planu nie zmienia.
2. **Czysty wynik.** Faza z wynikiem „Faza N: brak otwartych pozycji.” → `node .claude/scripts/plan/plan.mjs spojnosc docs/plans/<plik>.md --faza <N> --czysta`. Od tej chwili każda zmiana treści fazy wymaga kolejnego czytania albo zgody operatora na zamknięcie bez niego (punkt 7).
3. **Rozstrzyganie pozycji.** Rekomendację recenzenta nanosisz do planu sam, bez pytania, z oznaczeniem `(przyjęte przez sesję RRRR-MM-DD)` (vibersi audyt-b3: 28 pytań w 7 turach, operator za każdym razem wybrał rekomendację, a każda odpowiedź dopisywała do planu zdanie, w którym kolejna tura znajdowała następny wąski przypadek). Do operatora idzie tylko pozycja z polem `Decyduje: operator` albo taka, w której sam widzisz jeden z trzech wyjątków: (a) rozstrzygnięcie zmienia zakres, bezpieczeństwo, koszt albo dane; (b) rekomendacja odchodzi od tego, co operator zatwierdził: makiety, pola Teksty, decyzji z checklisty przygotowania, wymagania albo miejsca planu z `(decyzja operatora …)`; (c) recenzent nie ma jednej rekomendacji, bo opcje są równorzędne i wybór zależy od operatora. Pozycję-wyjątek pokazujesz operatorowi po jednej narzędziem `AskUserQuestion`: kontekst prostym językiem (co użytkownik aplikacji zobaczy), opcje ze skutkiem, rekomendacja jako pierwsza opcja z uzasadnieniem. Druga pozycja o tym samym elemencie ekranu albo tej samej czynności (wklejanie, kasowanie, fokus, ponowienie) nie dostaje osobnego rozstrzygnięcia: zapisujesz w Podejściu jedną regułę ogólną, która obejmuje oba przypadki i dalsze warianty, a gdy reguła jest wyjątkiem, pytasz o nią raz. W trybie bez pytań także wyjątki nanosisz sam według rekomendacji (bez rekomendacji: opcją najbezpieczniejszą dla zakresu planu), z oznaczeniem `(przyjęte przez sesję RRRR-MM-DD, tryb bez pytań)`.
4. **Poprawka planu.** Poprawiasz plan (pole jednostki wskazane w „Poprawce planu po wyborze”: Podejście, Teksty, scenariusz, „Znika z obecnej wersji”, Kluczowe decyzje) albo dokument wskazany w pozycji. Otwierasz jednostkę planu z pozycji, a plik kodu tylko wtedy, gdy recenzent wskazał plik i linię (Read tego zakresu). Poprawione miejsce dostaje oznaczenie: `(decyzja operatora RRRR-MM-DD)` przy pozycji, o którą pytałeś, `(przyjęte przez sesję RRRR-MM-DD)` przy pozycji naniesionej samodzielnie — dzięki temu wiadomo, które decyzje operator widział, a recenzent nie zgłasza ich ponownie. Każdą pozycję naniesioną samodzielnie dopisujesz do listy „Przyjąłem sam” w handoffie (6.7): jedna linia prostym językiem, najpierw te, które zmieniają coś na ekranie. Poprawki nanosisz w pliku w `docs/plans/`, jedynej kopii roboczej planu. Decyzja sprzeczna z wymaganiami idzie wg `SKILL.md` 0.3 (operator zgadza się na poprawkę wymagania).
5. **Kolejna tura.** Po poprawkach: `sprawdz` jeszcze raz i ponowny przegląd faz, które zmieniłeś (punkt 1 — nowe czytanie, wyższa tura), aż każda faza ma wynik „brak otwartych pozycji” albo wykorzysta limit tur (punkt 6).
6. **Limit tur.** Faza ma najwyżej trzy tury. Pozycje trzeciej tury rozstrzygasz jak w punkcie 3 i czwartego czytania nie zapisujesz (`--czytanie` zwróciłoby `poLimicie: true`): poprawki po trzeciej turze to doprecyzowania, a kolejne czytanie znajduje w nich już tylko następne warianty tych samych przypadków. Fazę zmienioną po trzeciej turze zamykasz wg punktu 7 bez czytania.
7. **Zapis.** `node .claude/scripts/plan/plan.mjs spojnosc docs/plans/<plik>.md --zapisz --fazy <wszystkie fazy po przecinku> --otwarte 0`. Skrypt porównuje bieżący odcisk każdej fazy z odciskiem jej ostatniego czystego czytania i odmawia zapisu, gdy faza zmieniła się po nim albo nie była przeczytana na czysto. Fazę, która ma mniej niż trzy tury, czytasz wtedy jeszcze raz (punkt 1). Fazę po trzeciej turze zamykasz bez pytania: dopisujesz `--bez-czytania <numery faz>`, bramka gotowości jest wtedy zielona „z zastrzeżeniem”, a zastrzeżenie idzie do handoffu. Flagi `--bez-czytania` nie używasz dla fazy, która ma mniej niż trzy tury. Plik `docs/plans/<plik>.spojnosc.json` (odcisk planu bez stanu checkboxów i bez sekcji `## Decyzje z realizacji`, do której domknięcie fazy dopisuje decyzje korygujące plan; odciski faz i pól z czytań) idzie do commitu inicjalnego. Operator świadomie zostawia pozycję otwartą → zapis z `--otwarte <N>`; bramka gotowości zostaje wtedy czerwona.

#### 6.4 Pliki zadania

```bash
node .claude/scripts/plan/plan.mjs generuj <docs/plans/plik-planu.md> --zapisz [--nazwa <zadanie>]
```

Skrypt zapisuje `docs/active/<zadanie>/<zadanie>-plan.md`, `-kontekst.md` i `-zadania.md` i zwraca liczniki (fazy, IU, checkboxy implementacyjne, `Test:`, `Weryfikacja:`, `[E2E]`, pozycje operatora). `--nazwa <zadanie>` jest obowiązkowe, gdy nazwa z gałęzi `feature/<zadanie>` różni się od slugu w nazwie planu; bez niej zadanie powstanie pod cudzą nazwą, a bramka będzie wymagać innej gałęzi. Plików zadania nie piszesz ani nie poprawiasz ręcznie — zmiana idzie przez plan i ponowne `generuj`. Odmowa „katalog zadania już istnieje” przy wznowieniu bez przebiegu autopilota → `--nadpisz`; odmowa z powodu przebiegu (stan autopilota, raport review, odhaczone pozycje, wpisy dziennika) → zmiana planu idzie przez `plan.mjs odswiez` (`SKILL.md` 0.1); pokaż odmowę i zapytaj, jak dalej, tylko gdy operator chce zadanie wygenerować od nowa.

#### 6.5 Commit inicjalny

`git add docs/active/<zadanie>/` plus dokładnie te ścieżki planowania, które zmieniły się od commitu roboczego (`git status --short`): plan techniczny, zapis przeglądu spójności `docs/plans/<plik>.spojnosc.json`, `docs/plans/<feature-slug>-figma/`, `docs/plans/<feature-slug>-badania/`, checklista z `operator_prep:` (dokładna ścieżka z frontmattera), zmieniony dokument źródłowy, `docs/operator/odlozone.md` (gdy zmieniło go 0.3 albo podział zadania). Bez `git add -A` i bez całego `docs/plans/`. Commit: `docs: inicjalizacja planu dla <zadanie>`.

#### 6.6 Bramka gotowości

```bash
node .claude/scripts/plan/plan.mjs gotowosc docs/active/<zadanie>
```

Wynik ma dziesięć pozycji, każdą wypisujesz w handoffie:

- `plan` — błędy strukturalne planu technicznego (po 6.2 zwykle puste);
- `e2e` — scenariusze `[E2E]` i makiety `figma_screens` vs środowisko: to samo sprawdzenie co bootstrap autopilota (`.env.e2e` w `.gitignore`, klucze bazy e2e, baza inna niż dev, `migrations.sum`, kontrola narzędzia jazdy z adaptera E2E), bez startu serwera. Brak `.env.e2e` przy scenariuszach albo pozycja w `bledy` zatrzyma autopilota przed fazą 1 → setup albo poprawka wg `.claude/templates/e2e-env/README.md` (jednorazowo, ~30 min); przy scenariuszach druga droga to opt-out `[E2E]` → `[Manual]` w planie i ponowne `generuj --nadpisz`. Zadanie z samymi makietami bez `.env.e2e` przechodzi (porównanie z makietą idzie bez przeglądarki do operatora), a przy błędnym `.env.e2e` naprawiasz plik. `uwagi` (brak skilla weryfikacji projektu) nie blokują startu — wypisz je z komendą `/weryfikacja-setup`;
- `przygotowanie` — `blokujace` (`[blokuje: planowanie]`, `[blokuje: faza 1]`, marker bez numeru) zatrzymują start: wypisz je z liniami i podaj drogi (odhaczyć albo świadomie usunąć marker); `odroczone` (fazy ≥ 2) generator wpisał do `## Blokery operatora per faza` w planie zadania, a autopilot zatrzyma się przed fazą N, dopóki pozycja jest nieodhaczona w checkliście — operator robi ją po fazie, która ją umożliwia, odhacza, commituje checklistę i odpala świeży run;
- `git` — branch `feature/<zadanie>` i czyste drzewo; autopilot nie przełącza brancha i zatrzymuje się na brudnym drzewie;
- `testy` — runner testów projektu (vitest, jest) nie zbiera testów maszynerii z `.claude/**`; `ok: false` = autopilot zatrzyma się na `npm test` na starcie → wpisz do configu `poprawka` i zacommituj;
- `claudeMd` — pliki decyzji na gałęzi głównej bez `claude_md: do-uzgodnienia`; `ok: false` = autopilot zatrzyma się na starcie → wypisz `naprawa` (uzgodnienie na gałęzi głównej przez `/dev-pr --claude-md <zadanie>`, potem wciągnięcie głównej do gałęzi zadania);
- `spojnosc` — przegląd spójności planu (6.2b): zapis istnieje, odcisk planu się zgadza (odhaczenia i sekcja `## Decyzje z realizacji` go nie zmieniają, zmiana treści tak), zero otwartych pozycji, każda faza przejrzana. `ok: false` zatrzymuje start → wypisz `powod` i wróć do 6.2b dla wskazanych faz. `ok: true` z niepustym `zastrzezenie` (faza zamknięta bez czytania po limicie tur, 6.2b punkt 7) nie blokuje: wypisz `powod` („OK z zastrzeżeniem: …”). Autopilot sprawdza to samo na starcie (`plan.mjs blokery`): świeże zadanie bez ważnego przeglądu kończy STOP-em, zadanie w toku dostaje uwagę;
- `higiena` — nie blokuje, ale każdą `uwagi` wypisz z komendą przed startem: stara baza wiedzy (`learned-patterns.md` w `.claude/rules/`, przed konwersją: `/dev-compound-refresh --konwersja`) albo kontekst startowy agenta ponad próg (CLAUDE.md + reguły bez `paths:`) kosztują każdego agenta każdej fazy. Operator decyduje, czy porządkuje przed autopilotem; pełna lista kontroli jest w doctorze (`bash .claude/scripts/doctor/doctor.sh`).
- `kontrole` — nie blokuje: kontrole jakości, których projekt nie ma, więc żadna faza ich nie uruchomi. Każdą `uwagi` wypisz w handoffie. Niepuste `martwyKod` → zadaj operatorowi jedno pytanie według „Pytanie o kontrolę martwego kodu” niżej;
- `odlozone` — nie blokuje: otwarte sprawy odłożone w smoke'u poprzednich zadań (`docs/operator/odlozone.md`, `otwarte`: etap, treść, linia). Wypisz każdą z etapem; sprawa z etykietą tego etapu, której nie ma w planie, to pytanie do operatora, czy wchodzi teraz (dopisanie IU), czy czeka dalej, czy rezygnujemy. Przy etykiecie `próg <liczba> <czego>` sprawdź liczbę w miejscu podanym po „liczba:”; próg osiągnięty → to samo pytanie. Odpowiedź zapisujesz w pliku wzorem z `SKILL.md` 0.3 (wchodzi / czeka / rezygnacja) i commitujesz jawną ścieżką. Pole `decyzje` (zadanie, wiersz) to decyzje poprzednich zadań, których nikt nie rozstrzygnął (smoke pominięty albo przerwany): wypisz każdą z odsyłaczem do `/dev-smoke <zadanie>`; nie blokują.

**Pytanie o kontrolę martwego kodu.** Zadaj je, zanim wypiszesz handoff, przez `AskUserQuestion`: „Projekt nie ma kontroli martwego kodu: pliki i funkcje, których aplikacja już nie używa, zostają w nim na zawsze. Dodać ją przed autopilotem?”

- **Dodaj (rekomendowane)** — „Po każdej fazie automat usunie nieużywany kod z plików, które faza zmieniła. Resztę projektu tylko policzy.” Po wyborze:
  1. Uruchom komendę z pola `martwyKod`.
  2. Uruchom w tym samym pakiecie `node_modules/.bin/knip --no-progress`. Kontrola działa, gdy kończy się kodem 0 albo kodem 1 z listą znalezisk. Niczego z listy teraz nie usuwasz, liczbę podaj w handoffie.
  3. Zacommituj jawnymi ścieżkami konfigurację, `package.json` i plik blokady: `chore: kontrola martwego kodu`. Potem uruchom `gotowosc` ponownie.
  4. Instalacja padła, knip skończył się innym kodem albo stosem błędu → kontrola nie działa w tym projekcie. Cofnij `package.json` i plik blokady (`git restore`), a gdy powstała nowa konfiguracja, poproś operatora o usunięcie jej w terminalu (`rm <ścieżka>`; hook nie pozwala tobie). Potem zapisz odmowę jak przy „Nie dodawaj” i podaj w handoffie komunikat narzędzia, żeby pytanie nie wracało bez końca.
- **Nie dodawaj** — „Zadanie rusza bez tej kontroli, a pytanie nie wróci przy następnych planach.” Po wyborze dopisz `"kontrolaMartwegoKodu": "nie"` do `.claude/projekt.json` (brak pliku → utwórz go z samym tym kluczem), zacommituj ten plik i uruchom `gotowosc` ponownie.

Czerwona pozycja usuwana w tej sesji (odhaczenie checklisty, opt-out, `.gitignore` po setupie e2e) zmienia śledzone pliki: zacommituj je jawnymi ścieżkami (`git add <ścieżki> && git commit -m "docs(<zadanie>): przygotowanie operatora"`) i uruchom `gotowosc` ponownie. Autopilota nie uruchamiasz przy czerwonej bramce.

#### 6.6b Testy akceptacyjne operatora (opcjonalnie)

Gdy zadanie ma zachowanie sprawdzalne z zewnątrz bez przeglądarki (HTTP, baza, CLI, reguła biznesowa), zaproponuj operatorowi zestaw 3–8 testów akceptacyjnych, których autopilot nie zmieni. Po zgodzie przeczytaj `references/testy-akceptacyjne.md` i wykonaj go: piszesz testy, operator zatwierdza je komendą w terminalu. Bez zgody pomijasz krok i wpisujesz to w handoffie.

#### 6.7 Handoff

Wypisz wynik w formacie poniżej. Gdy bramka jest zielona i użytkownik wybiera start, uruchom autopilota narzędziem `Workflow` w tej sesji — chyba że ta sesja zmieniła `.claude/`.

Po zmianach w `.claude/` autopilot rusza w nowej sesji. Gdy w tej sesji zmieniono cokolwiek w `.claude/` (edycja skilla, agenta, workflowu, `/sync-template`), handoff wskazuje nową sesję i autopilota u siebie nie uruchamiasz, także gdy użytkownik wybiera start. Wyjątek: zapis w `.claude/projekt.json` (wybory operatora), bo czytają go skrypty, a nie sesja. Instrukcje i skille są buforowane w sesji, więc agenci runu działaliby według starej wersji. Skrypt tego nie wykrywa — oceniasz to po przebiegu sesji.

Start to osobna wiadomość z samym poleceniem startu. Wiadomość, która uruchamia workflow, dostaje dosłownie każdy agent runu jako głos użytkownika: warunek w rodzaju „jeśli próbny zrzut padnie, zatrzymaj się” dostają wszyscy agenci runu, a testerzy kolejnych faz przerywają przez niego E2E po pierwszej nieudanej próbie.

- Wiadomość operatora, która wybiera start, zawiera też warunki albo prośby → najpierw je obsługujesz, potem prosisz o osobną wiadomość z samym startem. Workflowu z takiej wiadomości nie uruchamiasz.
- Tekst, który podpowiadasz operatorowi do wklejenia w innej sesji, dzielisz tak samo: wymagania wobec sesji w jednej wiadomości, samo polecenie startu w następnej.

## Format wyjściowy

```
✅ Zadanie "<zadanie>" gotowe dla autopilota

📄 Plan techniczny: docs/plans/<plik>.md (głębokość: <glebokosc>, research: <research_zewnetrzny>, UI: <dotyka_ui> — z frontmattera)
🔀 Branch: feature/<zadanie>
📁 docs/active/<zadanie>/ (wygenerowane plan.mjs)
   - <N> faz, <K> IU
   - <X> checkboxów impl., <Y> Test:, <Z> Weryfikacja:, <E> [E2E], <M> operator
📝 Commit: docs: inicjalizacja planu dla <zadanie>
🔎 Uwagi skryptu: <lista albo brak>
✂️ Drugie zadanie (tylko gdy istnieje szkic z podziału): <nazwa> — po zakończeniu tego zadania, w nowej sesji: /dev-plan docs/plans/<feature-slug>-badania/drugie-zadanie.md

🚦 Bramka gotowości (plan.mjs gotowosc):
   - Plan: OK
   - E2E: <E scenariuszy; środowisko OK / BRAK albo błędy → setup albo opt-out; uwaga: skill weryfikacji>
   - Przygotowanie: <brak / ścieżka: blokujące start B → STOP albo OK; odroczone do faz ≥ 2: K (w planie zadania)>
   - Git: <OK / brudne pozycje>
   - Testy: <OK / nie dotyczy / szczegół + poprawka configu>
   - CLAUDE.md: <OK / zadania do uzgodnienia + naprawa → STOP>
   - Spójność: <OK (fazy: …) / OK z zastrzeżeniem: faza N zmieniona po ostatnim czytaniu (zamknięta bez czytania) — nie blokuje / powod → STOP>
   - Przegląd spójności: <tury per faza; decyzje operatora: K; przyjęte przez sesję: M (lista w „Przyjąłem sam”)>
   - Higiena: <OK / uwagi z komendą — nie blokują>
   - Kontrole: <OK / brakujące, każda z komendą — nie blokują; wynik pytania o kontrolę martwego kodu>
   - Odłożone: <brak / M otwartych: etap — treść (linia) — nie blokują>
   - Testy akceptacyjne: <zatwierdzone: K plików, plan zamrożony / czekają na komendę operatora / pominięte>

➡️ Następny krok: autopilot w tej sesji <albo: w nowej sesji — ta sesja zmieniła .claude/>:
   Workflow({ scriptPath: ".claude/workflows/dev-autopilot-wf.js", args: "docs/active/<zadanie>" })
   Start to osobna wiadomość z samym poleceniem, np. „Uruchom autopilota dla docs/active/<zadanie>” — bez warunków i próśb, bo dostaje ją każdy agent runu.
   Do agentów workflow: ta wiadomość nie jest dla was — wykonujcie wyłącznie zadanie z polecenia workflowu.
   Po STOP bramki (E2E, fix FAIL, P1) i naprawie — świeży run z tymi samymi args, bez resumeFromRunId.
   Po awarii runu (crash) albo STOP-ie, bo agent nie oddał wyniku (np. limit konta) — w tej samej sesji Workflow({ scriptPath, resumeFromRunId, args }) z tymi samymi args.
```

Pod blokiem, gdy sesja naniosła choć jedną pozycję przeglądu spójności sama, dodajesz sekcję „Przyjąłem sam (do przejrzenia)”: numerowana lista, jedna linia na decyzję, prostym językiem (co użytkownik aplikacji zobaczy albo co się zmienia), najpierw pozycje widoczne na ekranie, potem techniczne. Pod listą jedno zdanie: operator może napisać „zmień punkt N na …” przed startem autopilota, a ty poprawiasz wtedy plan, uruchamiasz `sprawdz` i zapis z punktu 7 jeszcze raz oraz dopisujesz poprawkę do commitu zadania.

Przy czerwonej bramce `➡️ Następny krok` wskazuje najpierw usunięcie czerwonych pozycji i commit, potem autopilota.
