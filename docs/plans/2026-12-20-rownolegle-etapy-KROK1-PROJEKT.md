# Równoległe etapy z koordynatorem: projekt kroku 1 (punkt 10)

Stan: wdrożone 20.12.2026 po akceptacji Kacpra (decyzje na końcu: wszystkie według rekomendacji). Różnice wdrożenia
wobec pierwszej wersji projektu opisuje sekcja „Co wyszło przy wdrożeniu”.
Źródło: punkt 10 z `docs/plans/2026-12-20-testy-i-orkiestracja-LISTA.md` i rozmowa z 20.12 (jedna sesja-koordynator,
najwyżej dwa autopiloty, każdy w swoim worktree i na swojej gałęzi, smoke i merge po kolei robisz Ty).

## W skrócie

- Dwa etapy, które nie dotykają tych samych plików, idą naraz: dwa autopiloty w dwóch osobnych kopiach repo (git worktree),
  każdy na swojej gałęzi `feature/<zadanie>`.
- Jedna sesja-koordynator w głównym katalogu projektu sprawdza, czy etapy mogą iść razem, przygotowuje kopie, uruchamia
  autopiloty, zbiera ich stan w jedną tabelę i mówi Ci, co jest gotowe do smoke'u. Kodu nie pisze.
- O tym, czy etapy mogą iść razem, decyduje skrypt, nie ocena modelu: porównuje listy plików z obu planów.
- W kroku 1 tylko jeden etap z pary może mieć migracje bazy albo scenariusze `[E2E]`. Drugi musi być bez nich, bo baza e2e
  i port serwera są na laptopie jedne.
- Drugi PR przed merge'em sam dociąga nowy `main` i czeka na zielone CI, więc sprawdzone jest, że oba etapy działają razem.

## Jak to wygląda dla Ciebie (etapy 2 i 3 z przykładu)

1. **Roadmapa.** Przy rozpisywaniu etapów (`/dev-brainstorm`) każdy etap ma linię `Zależy od:`. Etapy 2 i 3 mają
   `Zależy od: E1`, więc od razu widać, że mogą być parą.
2. **Dwa plany.** Robisz `/dev-plan` dla etapu 2, potem w nowej sesji `/dev-plan` dla etapu 3. Drugi plan powstaje od `main`,
   nie od gałęzi etapu 2, i nie może korzystać z kodu etapu 2. Na końcu `/dev-plan` pokazuje werdykt: „może iść razem
   z etapem 2” albo „po kolei, bo oba zmieniają `src/routes.tsx`”.
3. **Start.** W sesji-koordynatorze wpisujesz `/dev-koordynator start etap-2 etap-3`. Koordynator jeszcze raz sprawdza parę,
   zakłada dwie kopie repo, instaluje zależności, sprawdza je (doctor) i uruchamia dwa autopiloty w tle.
4. **W trakcie.** `/dev-koordynator stan` daje jedną tabelę: zadanie, faza, co teraz robi, czy stoi na STOP-ie i dlaczego.
   Do każdego autopilota możesz też zajrzeć sam (`claude agents`).
5. **Smoke i merge po kolei.** Etap 2 kończy pierwszy. Koordynator mówi, gdzie zrobić smoke. Robisz `/dev-smoke` i `/dev-pr`
   w sesji etapu 2, scalasz. W tym czasie autopilot etapu 3 dalej pracuje.
6. **Drugi PR.** Gdy etap 3 jest gotowy, `/dev-pr` najpierw dociąga nowy `main` (z etapem 2), uruchamia testy, wypycha
   i czeka na CI. Dopiero zielone CI na kodzie z obu etapami pozwala scalić.
7. **Sprzątanie.** `/dev-koordynator sprzataj` usuwa scalone kopie repo.

## Kiedy dwa etapy mogą iść razem (reguły kroku 1)

Skrypt czyta tabele „Pliki” z obu planów technicznych i liczy werdykt. Para idzie razem tylko wtedy, gdy:

1. **Żaden plik nie powtarza się w obu planach.** Wyjątek to pliki wpisane w `.claude/projekt.json` jako „punkty styku”
   (np. plik tras albo menu): tam oba etapy zwykle dopisują po linii, a konflikt rozwiązuje dociągnięcie `main` w drugim PR.
2. **Najwyżej jeden etap ma migracje** (`supabase/migrations/`) albo scenariusze `[E2E]`. Ten etap dostaje „pełne miejsce”:
   bazę e2e i port serwera. Drugi etap ma tylko testy jednostkowe i komponentowe.
3. **Najwyżej jeden etap zmienia `package.json` albo lockfile.** Dwie zmiany zależności dają konflikt w lockfile, którego
   nie da się sensownie scalić.
4. **Projekt ma CI** (`.github/workflows/ci.yml` z checkiem `sprawdzenie`). Bez CI nikt nie sprawdzi, że dwa etapy działają
   razem, więc koordynator odmawia startu pary.
5. **Najwyżej dwa autopiloty naraz** (`.claude/projekt.json`, `"rownolegle": { "maks": 2 }`).

Werdykt „po kolei” zawsze podaje powód prostym językiem i pliki, które się pokrywają.

## Co się zmienia w szablonie

### 1. Roadmapa w `/dev-brainstorm`

Etapy w zbiorczym dokumencie wymagań dostają linię `Zależy od: E1, E2` (konwencję już czyta `/dev-prep`). `/dev-brainstorm`
przy rozpisywaniu etapów dopisuje ją do każdego etapu i na końcu wypisuje pary, które z tej linii mogą iść razem. To tylko
podpowiedź na start: ostateczny werdykt daje skrypt po napisaniu obu planów, bo dopiero plan zna pliki.

### 2. `/dev-plan`

- Gdy sesja stoi na gałęzi innego zadania w toku, `/dev-plan` przełącza się na `main` i tworzy gałąź od niej. Plan nie może
  opierać się na kodzie tamtego zadania; skrypt wykrywa wspólne commity gałęzi.
- Na koniec (po bramce gotowości) uruchamia sprawdzenie pary i wpisuje werdykt do handoffu. Przy „po kolei” podaje powód
  i proponuje: czekać albo przenieść wspólną zmianę do jednego z etapów.
- Po zakończeniu planowania przełącza główny katalog z powrotem na `main`, bo gałęzi otwartej w jednym miejscu nie da się
  otworzyć w kopii repo.

### 3. Skrypt `.claude/scripts/plan/rownolegle.mjs`

`rownolegle.mjs sprawdz <plan A> <plan B>` zwraca JSON: `razem: true|false`, wspólne pliki, punkty styku, które etap ma
migracje, `[E2E]` i zmiany zależności, stan CI i powody po polsku. Czyta tabele „Pliki” tym samym parserem, którego używa
`plan.mjs`. Ten sam skrypt wołają `/dev-plan` i koordynator.

### 4. Skill `/dev-koordynator` (nowy)

Sesja-koordynator działa w głównym katalogu projektu, na `main`. Polecenia:

| Polecenie | Co robi |
|---|---|
| `sprawdz <A> <B>` | werdykt skryptu dla pary |
| `start <A> [<B>]` | sprawdzenie pary, `git worktree add .claude/worktrees/<zadanie> feature/<zadanie>`, kopia plików `.env*` z listy `.worktreeinclude`, instalacja zależności, doctor, start autopilota w tle |
| `stan` | jedna tabela z `.autopilot-state.json` obu kopii i listy sesji w tle |
| `po-merge <zadanie>` | po Twoim merge'u: przypomina drugiej sesji, że `main` się zmienił, i mówi, co dalej |
| `sprzataj` | usuwa kopie scalonych zadań (`git worktree remove`), nigdy kopii z niescalonymi commitami |

Zasady skilla: nie pisze kodu i nie naprawia za autopilota (STOP przekazuje Tobie z poleceniem naprawy); nie scala; nie
uruchamia trzeciego autopilota; czyta stan z plików, a nie z rozmowy, więc może być uruchomiony od nowa w każdej chwili.

**Jak koordynator uruchamia autopilota.** Polecenie `claude --bg --name autopilot-<zadanie> "<polecenie startu>"` z katalogu
kopii. Autopilot to wtedy zwykła sesja w tle: widzisz ją w `claude agents`, możesz do niej wejść i coś dopisać, a koordynator
może do niej napisać przez wiadomości między sesjami. Pierwsza wiadomość sesji to samo polecenie startu workflowu, tak jak
wymaga autopilot. Plan B, gdy start w tle nie zadziała u Ciebie: koordynator podaje dwie komendy do wklejenia w dwóch
terminalach, a resztę (stan, kolejka) robi jak wyżej.

### 5. `/dev-pr`

- **Dociągnięcie `main` przed merge'em.** Gdy `origin/main` ma commity, których gałąź zadania nie ma, `/dev-pr` robi
  `git merge origin/main` (bez rebase'u i bez force-pusha), uruchamia typecheck i testy, wypycha i czeka na CI. Konflikty
  tylko w plikach generowanych (indeks `docs/learned-patterns.md`, `supabase/migrations.sum`) rozwiązuje istniejąca logika
  PR-ów wieloczęściowych. Inny konflikt = STOP z listą plików do Twojej decyzji.
- **Kroki po merge'u w kopii repo.** Compound i uzgodnienie `CLAUDE.md` pushują na `main`, a w kopii repo nie da się
  przełączyć na `main` (jest otwarty w głównym katalogu). W kopii te kroki idą na tymczasowej gałęzi z `origin/main`
  z pushem `HEAD:main`.

Ochrona gałęzi zostaje bez zmian („Require branches to be up to date” dalej odznaczone): `/dev-pr` sam pilnuje aktualności.

### 6. Drobne

- Wykluczenie `.claude/worktrees/` i łączenie dopisków (`merge=union`) dla `docs/operator/odlozone.md`
  i `.claude/skills/weryfikacja/mapa-funkcji.md` skrypt wpisuje lokalnie (`.git/info/exclude`, `.git/info/attributes`), bez
  zmiany plików projektu.
- Pliki env skrypt kopiuje sam według profilu stacku (`.env`, `.env.local`, przy pełnym miejscu `.env.e2e`), bo
  `.worktreeinclude` działa tylko dla kopii zakładanych przez Claude Code.
- Nakładka mobilna nie potrzebuje zmian: skrypt czyta pliki env z profilu stacku.

## Co wyszło przy wdrożeniu

- **Merge w kopii repo.** `gh pr merge --delete-branch` próbuje przełączyć kopię na główną, a ta jest otwarta w głównym
  katalogu. W kopii `/dev-pr` scala bez kasowania gałęzi lokalnej, kasuje gałąź zdalną i przełącza kopię na `po-merge/<zadanie>`.
- **Dociągnięcie tylko przy nowym kodzie.** Etap `main` w `/dev-pr` dociąga główną tylko wtedy, gdy od rozejścia doszły pliki
  spoza `docs/` i `CLAUDE.md`. Same commity compoundu poprzedniego zadania nie wymuszają kolejnego CI.
- **`/dev-smoke` po wdrożeniu** (pozycje „po deployu”) idzie w głównym katalogu, bo kopia nie otworzy głównej gałęzi.
- **Roadmapa.** `/dev-brainstorm` zapisuje `Zależy od:` przy każdym etapie i sekcję „Kolejność etapów” z grupami, które
  mogą iść naraz.

## Czego krok 1 nie robi i na co uważać

- **Zysk tylko przy niezależnych etapach.** Jeśli każdy etap stoi na poprzednim, wszystko idzie po kolei jak dziś.
- **Większość etapów z ekranami ma `[E2E]`.** W kroku 1 para „dwa etapy z ekranami i E2E” pójdzie po kolei. Realne pary
  w kroku 1 to etap z ekranami + etap bez E2E (logika, maile, raporty liczone w funkcjach, poprawki). Pełny zysk daje krok 2.
- **Limit konta.** Dwa autopiloty zużywają limit dwa razy szybciej. Autopilot zatrzymany limitem wznawia się jak dziś.
- **Dwa smoke'i blisko siebie.** Robisz je po kolei. Smoke drugiego etapu zaczynasz po merge'u pierwszego albo w jego kopii,
  ale nigdy dwa serwery e2e naraz.
- **Tylko dwa.** Trzeci autopilot w kroku 1 nie ruszy.

## Krok 2 (przyszły, tylko opis)

Cel: para „dwa etapy z ekranami i E2E” też idzie razem.

- **Osobny port na kopię.** Koordynator wpisuje do `.env.e2e` kopii inny port (`E2E_URL`, `--port` w `E2E_START`).
  Skrypt e2e już wykrywa obcy serwer na porcie, więc kolizja da STOP, a nie złe wyniki.
- **Osobna baza e2e na kopię.** Druga lokalna instancja Supabase z innymi portami albo drugi projekt e2e w chmurze,
  z własnymi kluczami w `.env.e2e` tej kopii. Migracje każdego etapu idą tylko do jego bazy.
- **Migracje w obu etapach.** Kolejność numerów migracji ustala dociągnięcie `main` w drugim PR, a suma migracji ma już
  scalanie obu stron. Do sprawdzenia: czy migracja drugiego etapu przechodzi na bazie z migracjami pierwszego (CI z bazą).
- Warunek wejścia: krok 1 przeszedł co najmniej dwie pary w prawdziwym projekcie.

## Testy wdrożenia

- `rownolegle.mjs`: testy jednostkowe na parach planów (rozłączne pliki, wspólny plik, punkt styku, dwie migracje,
  dwa `[E2E]`, dwa `package.json`, brak CI).
- `/dev-pr`: test workflowu dla dociągnięcia `main` (bez zmian na `main`, czysty merge, konflikt w pliku generowanym,
  konflikt w kodzie) i dla kroków po merge'u w kopii repo.
- Próba na żywo w Vibersi albo w projekcie testowym: dwa małe zadania naraz, od planu do obu merge'y.

## Kolejność wdrożenia

1. Skrypt `rownolegle.mjs` z testami i wpięcie w `/dev-plan` (od razu daje werdykt, nawet bez koordynatora).
2. `/dev-pr`: dociągnięcie `main` i kroki po merge'u w kopii repo.
3. Skill `/dev-koordynator` i drobne zmiany (gitignore, `.worktreeinclude`, `.gitattributes`, `projekt.json`).
4. Linia `Zależy od:` w roadmapie `/dev-brainstorm`.
5. Próba na żywo.

Szacunek: jeden PR na punkty 1–4, podobnej wielkości jak PR #10.

## Decyzje dla Ciebie

1. **Start autopilotów:** koordynator sam w tle (rekomendacja), czy Ty w dwóch terminalach?
2. **E2E w kroku 1:** jeden etap z pary może mieć migracje i `[E2E]` (rekomendacja), czy żaden z pary?
3. **Dociągnięcie `main`:** merge bez force-pusha (rekomendacja), czy rebase jak w PR-ach wieloczęściowych?
