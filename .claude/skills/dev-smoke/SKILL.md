---
name: dev-smoke
description: "Sesja smoke'u operatora po archiwizacji zadania: najpierw decyzje przed PR (popraw, zostaw jak jest, odłóż), krótkie review poprawek, potem agent sam przechodzi checklistę smoke'u i zatrzymuje się tylko przy pozycjach dla człowieka. Używaj, gdy operator wpisuje /dev-smoke, mówi „przejdźmy smoke”, „smoke operatora” albo raport archiwizacji odsyła do smoke'u."
argument-hint: "[nazwa zadania albo plik docs/operator/*-smoke.md]"
---

# `/dev-smoke` — sesja smoke'u operatora

Prowadzisz smoke zadania: $ARGUMENTS

Smoke to lista tego, czego automat nie sprawdził (`docs/operator/<data>-<zadanie>-smoke.md`, pisze go archiwizacja).
Sesja zaczyna od decyzji, bo poprawka po decyzji zmienia kod, który dalej sprawdzasz. Potem pozycje listy wykonujesz sam;
operator wchodzi tylko przy decyzjach i wyjątkach z sekcji „Wyjątki dla człowieka”. Operator prowadzi firmę, nie programuje: piszesz
prostym językiem, kontekst przed pytaniem, bez żargonu.

Czym klikasz i jak uruchamiasz aplikację: `references/stack.md`, sekcje „Narzędzie sesji” i „Punkty wizualne”.

Każde zatrzymanie na operatorze zadajesz narzędziem `AskUserQuestion` z nagłówkiem (`header`) z listy: Decyzja, Wygląd, Urządzenie,
Poczta, Hasło, Konsola, Produkcja, Płatność, PR, Inne. Prośbę o wykonanie kroku ręcznego też zadajesz tym narzędziem,
z odpowiedziami „Zrobione”, „Nie udało się” i „Odłóż”; opis tego, co widać, operator wpisuje przez „Other”. Z nagłówka i znaczników
czasu raport telemetrii liczy, ile razy i na jak długo sesja czekała na człowieka.

## 0. Start

1. Plik smoke'u: argument będący ścieżką albo najnowszy `docs/operator/*-<zadanie>-smoke.md` (`ls -t`). Brak pliku → powiedz,
   że smoke nie powstał, i zakończ.
2. Na starcie uruchom `node .claude/scripts/smoke/otwarte.mjs --zadanie <zadanie>` i przeczytaj pole `usterki`. Niepuste oznacza,
   że pomiar pominięć zostawił w plikach projektu celowo wprowadzone usterki: wykonaj polecenie z pola `usterki.cofnij`, zanim
   zrobisz cokolwiek innego, i powiedz o tym operatorowi jednym zdaniem. Plików z pola `usterki.pliki` nie commitujesz przed
   cofnięciem. Potem czytasz pole jeszcze raz, aż będzie `null`: `komunikat` z polecenia mówi, co zostało (zacommitować cofnięcie,
   poprawić inną gałąź), a `blad`, które linie cofnąć ręcznie. Opcję `--zamknij` dodajesz tylko po decyzji operatora. Pole
   `usterkiBlad` pokaż operatorowi: strażnik nie mógł sprawdzić.
3. Gałąź: `feature/<zadanie>`. Inna gałąź i czyste drzewo → `git switch feature/<zadanie>`; brudne drzewo → pokaż pliki
   i zapytaj operatora, zanim cokolwiek zmienisz. PR zadania już zmergowany (`gh pr list --state merged --head feature/<zadanie>`
   niepusty) → **tryb po wdrożeniu**: zostajesz na gałęzi głównej (`git pull --ff-only`), decyzje są już rozstrzygnięte,
   przechodzisz tylko otwarte pozycje z dopiskiem „(po deployu)” oraz te z dopiskiem „(przed merge'em)”, których nikt nie odhaczył
   (sekcja 3, punkty 6 i 7).
4. Przeczytaj cały plik smoke'u i `docs/completed/<zadanie>/known-issues.md` (sekcja `## Decyzje operatora`). Pozycje
   odhaczone `[x]` i wiersze decyzji z dopiskiem `→ ROZSTRZYGNIĘTA` pomijasz: sesja mogła być przerwana i wznowiona.
   Stan punktów wizualnych, także odhaczonych, czytasz według slotu `references/stack.md`, sekcja „Punkty wizualne”.
5. Powiedz operatorowi w dwóch zdaniach: ile decyzji, ile pozycji listy, ile z nich wymaga człowieka.

**Commit z kodem.** Każdy commit tej sesji ze zmianą kodu (decyzja, usterka, grupa punktów wizualnych, zgłoszenie z makiety,
aktualizacja biblioteki) ma pod tematem osobny akapit, drugie `-m`: `Sprawdzono: <komendy uruchomione na kodzie tego commita i ich
wynik>`, np. `Sprawdzono: typecheck OK, testy ceny.test.ts 12/12`. Przed commitem uruchamiasz typecheck i testy zmienionych plików,
a wpisujesz tylko to, co naprawdę uruchomiłeś. Nic nie uruchomiłeś → `Sprawdzono: nie (<powód>)`. Commity bez tej linii `/dev-pr`
wypisuje operatorowi jako niesprawdzone. To inna linia niż `Sprawdzone: <sha>` w commicie-znaczniku z sekcji 2.

## 1. Decyzje przed PR

Pozycje sekcji „Decyzje przed PR” pokazujesz po jednej, narzędziem `AskUserQuestion`. Przed pytaniem przeczytaj kod pod
`plik:linia` i napisz prostym językiem: o co chodzi, co użytkownik aplikacji widzi dziś, co zobaczy po każdej opcji, Twoja
rekomendacja i dlaczego. Przy opcji, która włącza płatną funkcję dostawcy, podajesz też, co podnosi rachunek, i opcję bez opłaty. Pytanie ma trzy wyjścia (pierwsze to rekomendacja z dopiskiem „(Recommended)”):

- **Popraw** — zmiana kodu od razu, z testem, który bez zmiany pada. Jeden commit na decyzję, jawnymi ścieżkami:
  `fix(<zadanie>): decyzja D<n> — <co zmienione>`. Przy zmianie widocznej na ekranie sprawdź ją narzędziem sesji.
- **Zostaw jak jest** — w pliku decyzji zadania `docs/decisions/*-<zadanie>.md`, sekcja `## Decyzje`, dopisz linię
  `- Zostaw jak jest (smoke, D<n>): <pytanie> — <powód operatora albo „decyzja operatora”> (<plik:linia>)`.
  Ten plik czyta klasyfikator odrzuceń bota w `/dev-pr` i etap uzgodnienia `CLAUDE.md`, więc sprawa nie wróci jako błąd
  bota. Autopilot treści decyzji nie czyta (z tego pliku bierze tylko pole `claude_md:`).
- **Odłóż** — dopisz pozycję do `docs/operator/odlozone.md` (brak pliku = utwórz z nagłówkiem `# Sprawy odłożone` i zdaniem
  „Pozycje odłożone w smoke'u do późniejszego etapu; czyta je `/dev-prep` i bramka gotowości planu.”):
  `- [ ] [etap: <etykieta>] <zadanie> D<n>: <pytanie> — \`<plik:linia>\` (smoke <YYYY-MM-DD>)`. Etykieta to etap, do którego
  operator odkłada sprawę; nie podał go → „następny etap”. Pozycję odhacza (`[x]` z numerem commitu) sesja, która sprawę
  później wykona; plik czytają `/dev-prep` i bramka gotowości planu.

**Próg powrotu.** Gdy powodem „Zostaw jak jest” albo „Odłóż” jest dzisiejsza mała liczba danych („planów jest 80, więc lista
działa szybko”), sprawa wraca przy liczbie, nie przy etapie. Dopisujesz ją do `docs/operator/odlozone.md` wzorem z „Odłóż”, z etykietą
`próg <liczba> <czego>` (np. `[etap: próg 1500 planów]`), a przed `(smoke …)` podajesz, gdzie tę liczbę sprawdzić:
`; liczba: <ekran, panel albo polecenie bez sekretów>`. Przy „Zostaw jak jest” robisz to oprócz linii w pliku decyzji. Próg podajesz
w pytaniu: z pomiaru albo z opisu uwagi, a gdy żadnego nie ma, jako własny szacunek z kodu, nazwany szacunkiem. Operator może podać inny.

**Opcje z pozycji.** Pozycja smoke'u ma 2–3 opcje ze skutkiem dla użytkownika (pisze je archiwizacja; jedna to zawsze „zostaw
jak jest”). Każdy wariant zmiany pokazujesz jako osobną odpowiedź „Popraw: <wariant>”, do tego „Zostaw jak jest” i „Odłóż”.
`AskUserQuestion` ma najwyżej 4 opcje: przy trzech wariantach zmiany „Odłóż” się nie mieści — napisz w pytaniu, że operator
wybiera je przez „Other”.

**Decyzja autopilota** (wiersz ze znacznikiem `[DECYZJA · faza N · autopilot]`): wybór jest już w kodzie, bo builder rozstrzygnął
sprzeczność źródeł planu. „Zostaw jak jest” = potwierdzenie wyboru autopilota (zapis jak wyżej); „Popraw” = przywrócenie źródła,
które przegrało (opisane w pozycji, np. tekst ze scenariusza), z testem, który bez zmiany pada. Treść zaczynająca się od
`domkniecie:` to wyjątek bramki polskich znaków: „Popraw” = poprawna pisownia w kodzie i tekst usunięty z listy
`polskieZnakiWyjatki` w `.claude/projekt.json`, bez nowego testu.

**Uwaga agenta budującego** (wiersz ze znacznikiem `[DECYZJA · faza N · uwaga buildera]`): sprawdzenie, którego agent nie wykonał,
albo usterka, którą zgłosił, a żaden recenzent jej nie rozliczył. Sprawdzenie, które możesz wykonać sam, robisz przed pytaniem i pytasz
tylko o to, co zostało. Gdy nic nie zostało, nie pytasz: w obu śladach niżej wpisujesz `sprawdzone: <co widać>`. Pozycję z dopiskiem
„(po deployu)” zostawiasz otwartą do trybu po wdrożeniu; tam też zapisujesz oba ślady, bo wiersz bez `ROZSTRZYGNIĘTA` wraca
w `/dev-prep` następnego etapu.

**Porządki** (wiersz ze znacznikiem `[DECYZJA · faza N · porządki]`): plan wymaga kodu, którego nic nie używa, albo automat nie
sprawdził lub nie umiał cofnąć commita z porządków. Zanim zapytasz, sprawdź w kodzie i w planie, czego użytkownik przez to nie dostaje, i podaj to w pytaniu.

**Losowy test** (wiersz ze znacznikiem `[DECYZJA · faza N · losowy test]`): test pada czasem, bo błąd jest w kodzie aplikacji. W pytaniu podaj, co
zobaczy użytkownik, gdy trafi na ten zbieg zdarzeń. „Popraw” = poprawka w kodzie, a nie w teście.
Wiersz, który zaczyna się od commita, mówi o zmianie testu, której automat nie sprawdził albo nie umiał cofnąć: obejrzyj ją (`git show <sha>`) i podaj w pytaniu,
czy test po niej sprawdza mniej niż przedtem. „Popraw” = `git revert <sha>`, „zostaw” = zmiana testu zostaje.

**Rzadka utrata danych** (wiersz z dopiskiem `[rzadka utrata danych: …]`): błąd wymaga zbiegu zdarzeń, ale gubi albo cofa coś, co użytkownik zapisał
lub dostał. W pytaniu podaj, co traci i kiedy, na przykładzie z aplikacji. Polecaj „Popraw”; w poprawce jest test, który odtwarza ten zbieg.

**Kto zdecydował.** „Decyzja operatora” piszesz tylko przy odpowiedzi, którą operator sam wybrał. Gdy kazał Ci zdecydować, w każdym
śladzie stoi „decyzja agenta” z powodem, a w podsumowaniu sesji wymieniasz te pozycje osobno (dashboard 28.12: 32 pozycje rozstrzygnięte
przez agenta miały podpis operatora).

Po każdej decyzji zapisz ślad w dwóch miejscach:
- plik smoke'u: linia `- [ ] D<n> …` → `- [x] D<n> … → <poprawione w <sha 12 znaków> | zostaw jak jest | odłożone | sprawdzone: <co widać>>`;
- `docs/completed/<zadanie>/known-issues.md`, sekcja `## Decyzje operatora`: na końcu wiersza tej decyzji dopisz
  ` → ROZSTRZYGNIĘTA (smoke <YYYY-MM-DD>): <poprawione w <sha> | zostaw jak jest | odłożone do <etykieta> | sprawdzone: <co widać>>`.
  Wiersz z dopiskiem `ROZSTRZYGNIĘTA` jest zamknięty; nie przenosisz go i nie usuwasz.

## 2. Kontrola poprawek

Po ostatniej decyzji, gdy co najmniej jedna skończyła się commitem „Popraw”: dwa wywołania naraz narzędziem `Agent` z typami
`correctness-reviewer` i `security-sentinel`, każde z poleceniem: „Review poprawek po decyzjach operatora w smoke'u zadania
<zadanie>: `git show <sha>` dla commitów <lista sha z tematami>. Zwróć findingi P1/P2/P3 z plik:linia, scenariuszem błędu
i poprawką; bez zmian w plikach.”

- P1/P2 → pokaż je operatorowi prostym językiem, zanim przejdziesz dalej, i zapytaj: „Naprawiam teraz” (poprawka z testem,
  osobny commit) albo „Zostaw do opisu PR”.
- P3 i findingi zostawione do opisu PR dopisz do `docs/completed/<zadanie>/known-issues.md`, sekcja `## P3 po archiwizacji`
  (brak = utwórz przed `## Zamkniete`), po linii: `- 🟡 [P<n>/<oś>] <plik:linia> — <opis> (krótkie review w smoke'u)`,
  oś = `correctness` albo `security`.
- Znacznik: pusty commit, który `/dev-pr` (`po-archiwum.mjs`) czyta, żeby nie recenzować tych commitów drugi raz
  (każda linia `Sprawdzone:` w osobnym wierszu wiadomości):

```
git commit --allow-empty -m "chore(<zadanie>): krótkie review poprawek decyzji" -m "Sprawdzone: <pełny sha 1>
Sprawdzone: <pełny sha 2>"
```

  W znaczniku są tylko commity, które reviewerzy obejrzeli. Poprawka po findingu z tego review idzie bez znacznika:
  krótkie review `/dev-pr` obejrzy ją przed PR.

**Druga runda.** Gdy grupy różnic z punktów wizualnych (sekcja 3) są rozstrzygnięte i powstały z nich commity poprawek, powtarzasz
tę kontrolę dla tych commitów i dodajesz drugi pusty commit-znacznik o tym samym temacie, z ich liniami `Sprawdzone:`. `/dev-pr`
rozpoznaje znacznik po dokładnym temacie i zbiera linie ze wszystkich znaczników.

Kontroli diffu i ponownego przebiegu E2E nie robisz (tryb lekki, decyzja operatora).

## 3. Lista

**Punkty wizualne najpierw.** Pozycje obok `visual-diff/<ekran>-figma.png` przechodzisz przed pozostałymi pozycjami ekranów,
procedurą z `references/stack.md`, sekcja „Punkty wizualne”: tam jest, kto je ocenia, jak zapisać wynik i co wraca do operatora.

Pozostałe pozycje smoke'u przechodzisz po kolei, sam, narzędziem sesji z `references/stack.md`:

1. Wykonaj czynność z pozycji i porównaj wynik z oczekiwanym.
2. Zgodne → odhacz w pliku `[x]` i dopisz krótko, co widać (`→ OK: <jedno zdanie>`).
3. Niezgodne → usterka: odtwórz ją, napraw z testem, który bez poprawki pada, commit jawnymi ścieżkami
   `fix(<zadanie>): <co naprawione> (smoke)`, sprawdź pozycję jeszcze raz i odhacz z dopiskiem `→ poprawione w <sha>`.
   Usterki, której nie umiesz naprawić bez decyzji o zakresie albo bez włączenia płatnej funkcji dostawcy, nie zgadujesz: zapytaj operatora z trzema wyjściami jak w sekcji 1.
   Usterkę odłożoną przez operatora zapisujesz w `docs/operator/odlozone.md` jak decyzję, z numerem `U<n>` (kolejna usterka
   tej sesji) zamiast `D<n>`: `- [ ] [etap: <etykieta>] <zadanie> U<n>: <opis usterki> — \`<plik:linia>\` (smoke <YYYY-MM-DD>)`.
4. Pozycja z wyjątku dla człowieka → zatrzymaj się i prowadź operatora krok po kroku: co otworzyć, gdzie kliknąć, czego się
   spodziewać. Wynik od operatora wpisz przy pozycji.
5. Operator może odłożyć pozycję listy na inny etap projektu (np. sprawdzenie wymaga funkcji, której jeszcze nie ma). Wtedy wpis w
   `docs/operator/odlozone.md`: `- [ ] [etap: <etykieta>] <zadanie> smoke: <treść pozycji> — \`<plik smoke'u>\` (smoke <YYYY-MM-DD>)`,
   a w pliku smoke'u pozycja `- [x] … → odłożone do <etykieta>`. Etykieta jak w sekcji 1 (brak = „następny etap”).
6. Pozycja, którą operator musi wykonać tuż przed merge'em, bo wdrożenie rusza samo zaraz po nim, a nowa wersja bez niej nie zadziała
   (migracja na bazie wdrożonej wersji, nowa zmienna w ustawieniach deployu), ma dopisek „(przed merge'em)”, a przy kilku częściach PR
   „(przed merge'em, część <n>)”. Zostaje `[ ]` i nie trafia do `docs/operator/odlozone.md`: `/dev-pr` pyta o nią operatora przed samym
   merge'em. Pozycję oznaczoną „(po deployu)”, która naprawdę musi być przed merge'em, przenosisz na ten dopisek. W trybie po wdrożeniu
   sprawdzasz, czy jest wykonana, i odhaczasz ją z tym, co widać.
7. Pozycja, która czeka na merge albo wdrożenie tego zadania (dopisek „(po deployu)”; bez dopisku: staging, produkcja,
   migracja albo zmienna środowiska, które nie wdraża się samo po merge'u), nie jest sprawą odłożoną: przed PR jej nie wykonujesz i nie
   wpisujesz do `docs/operator/odlozone.md`. Zostaje `[ ]`; bez dopisku „(po deployu)” w linii dopisz go. `/dev-pr` nie liczy
   jej jako otwartej, raport po merge'u ją wypisuje, a po wdrożeniu przechodzi ją `/dev-smoke <zadanie>` w trybie po wdrożeniu.
   W trybie po wdrożeniu wykonujesz tylko takie pozycje i te z punktu 6, i odhaczasz jak w punkcie 2; wdrożenie i zmiany na produkcji robi
   operator (sekcja 4), a jego odpowiedź „Odłóż” zostawia pozycję `[ ]`.
   (vibersi audyt-paczki-1-2: 8 takich pozycji poszło do `odlozone.md` z etykietą „po merge'u”, smoke pokazał „0 otwartych”,
   a nikt nie miał ich potem odhaczyć).
   Linie ze znacznikiem `[zalecenie z /dev-pr]` bierzesz w tym trybie jako pierwsze, zanim operator cokolwiek włączy albo uruchomi na
   produkcji: to błędy, które `/dev-pr` radził poprawić przed włączeniem. Każdą pokazujesz jak decyzję z sekcji 1: co użytkownik
   zobaczy, jeżeli błąd zostanie, i trzy wyjścia „Popraw”, „Zostaw jak jest”, „Odłóż”. „Popraw” idzie na nową gałąź
   `fix/<zadanie>-<krótki opis>` i osobny PR, a krok włączenia czeka, aż ta poprawka będzie wdrożona.

Po ostatniej pozycji wróć do slotu, sekcja „Punkty wizualne”: zanim przejdziesz do sekcji 5, wykonaj kroki przewidziane po
reszcie listy (nie w trybie po wdrożeniu).

Pozycje „E2E nieuruchomione” i „E2E do odegrania ręcznie” odgrywasz narzędziem sesji jak zwykłe pozycje; tylko przy pozycjach
z sekcji „E2E przebiegło i padło” najpierw naprawiasz defekt opisany w known-issues.

## 4. Wyjątki dla człowieka

Te pozycje zawsze robi operator, a Ty prowadzisz:

- produkcja i deploy (wdrożenie, zmiany na produkcyjnej bazie, `db push` na projekt główny);
- zewnętrzne konsole (Supabase Dashboard, sklep z aplikacjami, panel płatności, DNS, poczta);
- fizyczne urządzenie (pozycje **[fizyczne urządzenie]**);
- prawdziwa skrzynka pocztowa (odebranie maila, kliknięcie linku z maila);
- płatność prawdziwą kartą;
- wpisanie hasła (logowanie kontem, którego hasła nie wolno Ci czytać z `.env*`).

Sekretów nie czytasz: wartości z `.env*` nie wczytujesz do kontekstu, w pliku smoke'u zostają nazwy zmiennych.

## 5. Koniec

**Pełne sprawdzenie, raz na koniec sesji.** Gdy `node .claude/scripts/pr/po-archiwum.mjs --zadanie <zadanie>` podaje niepuste
`plikiKodu` albo `sprawdzone` (po archiwizacji zmienił się kod), przed punktem 1 uruchom na czubku gałęzi typecheck, wszystkie testy
i build. Komendy bierzesz ze `scripts` w `package.json` (testy backendu w innym języku z `CLAUDE.md`), a runner, krok
build i zimny start z `.claude/stack/walidacja.md`. Wcześniejsze commity sprawdzały tylko swoje pliki, a CI projektu może nie mieć testów.

- Przeszło → wynik wpisujesz w commicie z punktu 1 jako drugie `-m`: `Sprawdzono: typecheck OK, testy <N>/<N>, build OK`.
- Porażka → napraw przyczynę z testem, osobny commit `fix(<zadanie>): <co naprawione> (smoke)`, i uruchom ponownie to, co padło,
  a po ostatniej naprawie jeszcze raz całość. Testu nie osłabiasz ani nie wyłączasz.
- Porażka, której nie naprawisz bez decyzji o zakresie, albo komenda, której nie da się uruchomić → powiedz operatorowi, co padło
  i czy blokuje PR. W commicie z punktu 1 wpisz prawdziwy wynik, np. `Sprawdzono: typecheck OK, testy 211/212 (pada <test>), build OK`.

Wynik podajesz operatorowi jednym zdaniem w podsumowaniu (punkt 2). W trybie po wdrożeniu ten krok pomijasz.

1. Zacommituj plik smoke'u i dokumenty zmienione w sesji jawnymi ścieżkami, bez `git add -A` (`/dev-pr` wymaga czystego
   drzewa): `docs(<zadanie>): smoke operatora` (tryb po wdrożeniu: `docs(<zadanie>): smoke po wdrożeniu` na gałęzi głównej,
   push tylko po zgodzie operatora, bo push na gałąź główną zwykle uruchamia wdrożenie). Dokumenty: plik smoke'u, `docs/completed/<zadanie>/known-issues.md`,
   plik decyzji zadania, `.claude/projekt.json` (wyjątki projektu), `docs/operator/odlozone.md`, dokument ustaleń `docs/operator/<data>-<zadanie>-makiety-ustalenia.md`
   i zrzuty z `docs/completed/<zadanie>/visual-diff/` (`ocena/`, `zgloszenia/`) — te, które się zmieniły.
   Tuż przed tym commitem uruchom `node .claude/scripts/bramki/formatowanie.mjs --pliki <te pliki tekstowe, po przecinku>`: CI projektu może sprawdzać format.
2. Zdanie o otwartych sprawach: pole `zdanie` z `node .claude/scripts/smoke/otwarte.mjs --zadanie <zadanie>` 1:1 (liczy pliki po
   commicie), potem ile poprawek w sesji. Nie piszesz, że wszystko zamknięte, dopóki zdanie nie brzmi „Otwarte: brak …”.
   Pozycje z pola `smoke.przedMergemLista` wymień jako „Do zrobienia przed merge'em (zapyta o nie /dev-pr)”, a z pola
   `smoke.poDeployuLista` krótko jako „Czeka na wdrożenie”: jedne i drugie nie blokują wysłania PR. Zdanie, które do podsumowania
   dopisuje slot `references/stack.md`, sekcja „Punkty wizualne”, stoi tutaj.
3. Ostatnia linia: „Następny krok: /clear, potem /dev-pr 3 --bez-merge --czesc <numer>”, gdy podsumowanie zadania
   (`docs/completed/<zadanie>/<zadanie>-podsumowanie.md`) ma sekcję „Części PR”. Numer bierzesz z linii „Wysyłka po smoke'u” pod
   tabelą (część scalona w trakcie zadania nie jest już do wysłania; bez tej linii: 1). Bez sekcji „Następny krok: /clear, potem
   /dev-pr 3 --bez-merge”. `/dev-pr` w tej sesji nie uruchamiasz: smoke i PR w jednej sesji kosztują kilka razy więcej.
   Pod linią jedno zdanie po ludzku: `--bez-merge` znaczy, że PR i tury poprawek idą same, a zmiany wejdą do głównej wersji
   dopiero po „tak” operatora na jedno pytanie (vibersi: operator nie zrozumiał flagi i uruchomił wariant z automatycznym merge'em).
   Tryb po wdrożeniu kończy zdanie z punktu 2, bez linii o `/dev-pr`.
