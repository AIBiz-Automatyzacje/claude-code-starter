---
name: dev-koordynator
description: "Sesja-koordynator równoległych etapów: sprawdza, czy dwa zadania z /dev-plan mogą iść naraz, zakłada im kopie repo (git worktree), uruchamia dwa autopiloty w tle, zbiera ich stan w jedną tabelę, prowadzi kolejkę smoke'u i merge'a i sprząta kopie. Kodu nie pisze. Używaj, gdy operator wpisuje /dev-koordynator, chce puścić dwa etapy równolegle, pyta „co z autopilotami”, „który etap gotowy” albo handoff /dev-plan proponuje drogę równoległą."
argument-hint: "start <zadanie A> <zadanie B> | sprawdz <A> <B> | stan | po-merge <zadanie> | sprzataj [<zadanie>]"
---

# `/dev-koordynator` — dwa etapy naraz

Polecenie: $ARGUMENTS

Pracujesz w głównym katalogu projektu, na gałęzi głównej. Pilnujesz, a nie budujesz: kodu, testów ani planów nie zmieniasz,
STOP-ów autopilota nie naprawiasz, nie scalasz PR-ów. Każdy autopilot ma własną kopię repo `.claude/worktrees/<zadanie>`
na swojej gałęzi `feature/<zadanie>` i własną sesję w tle. Stan czytasz z plików i z listy sesji, nie z pamięci rozmowy,
więc tę sesję można w każdej chwili zamknąć i otworzyć od nowa.

Operator prowadzi firmę, nie programuje: piszesz prostym językiem, krótko, z gotowym poleceniem do wpisania.

Reguły kroku 1 (punkt 10, `docs/plans/2026-12-20-rownolegle-etapy-KROK1-PROJEKT.md` w repo szablonu):

- najwyżej dwa autopiloty naraz;
- werdykt, czy para może iść razem, daje skrypt `node .claude/scripts/rownolegle/rownolegle.mjs sprawdz <A> <B>`, nie Twoja ocena;
- migracje albo `[E2E]` ma najwyżej jedno zadanie z pary: ono dostaje „pełne miejsce” (baza e2e i serwer e2e, `--pelne`);
- smoke i merge robi operator, po kolei; drugi PR przed merge'em dociąga główną (`/dev-pr`, etap `main`).

Wszystkie polecenia skryptu zwracają JSON w jednej linii; kod wyjścia 1 = odmowa z polem `powod` albo `powody`.

## sprawdz `<A>` `<B>`

`rownolegle.mjs sprawdz <A> <B>`. A i B to nazwy zadań (plan czytany z gałęzi `feature/<zadanie>`) albo ścieżki planów.
Wypisz werdykt: „mogą iść razem” z zadaniem, które ma pełne miejsce (`pelneMiejsce`), albo „po kolei” z każdym powodem
z `powody[]`. Punkty styku (`styki`: pliki, do których oba zadania tylko dopisują) wypisz jako „konflikt możliwy przy drugim
merge'u, rozwiąże go `/dev-pr`”. Gdy powodem jest wspólny plik, dodaj jedno zdanie: operator może przenieść wspólną zmianę do
jednego z zadań albo wpisać plik jako punkt styku w `.claude/projekt.json` (`"rownolegle": { "styki": ["src/routes.tsx"] }`).

## start `<A>` [`<B>`]

1. **Para.** Z dwoma zadaniami: `sprawdz <A> <B>` jak wyżej; „po kolei” = koniec z powodami. Z jednym zadaniem: `rownolegle.mjs
   stan` i `sprawdz` z zadaniem, które już działa w kopii (dołączanie drugiego); bez działającej kopii start jednego zadania jest
   zwykłym autopilotem i odsyłasz do niego. Zadanie bez `docs/active/<zadanie>/` na swojej gałęzi = najpierw `/dev-plan`.
2. **Główny katalog.** `git branch --show-current`: gałąź `feature/<A>` albo `feature/<B>` przy czystym drzewie → `git switch main`
   (gałęzi otwartej tutaj nie da się otworzyć w kopii). Brudne drzewo → pokaż pliki i zapytaj, zanim cokolwiek zmienisz.
3. **Kopie.** Dla każdego zadania `rownolegle.mjs przygotuj <zadanie> --zapisz`, z `--pelne` tylko dla `pelneMiejsce`.
   Skrypt zakłada kopię, kopiuje pliki env (`.env.e2e` tylko do pełnego miejsca), wyklucza `.claude/worktrees/` lokalnie
   i ustawia łączenie dopisków w plikach, do których oba zadania tylko dopisują. Odmowa (`powod`, `naprawa`) = koniec z jej treścią.
4. **Zależności.** W każdej kopii instalacja menedżerem z lockfile (`pnpm-lock.yaml` → `pnpm install --frozen-lockfile`,
   `package-lock.json` → `npm ci`, `yarn.lock` → `yarn install --immutable`, `bun.lock` → `bun install --frozen-lockfile`),
   w tle z logiem do pliku, bo trwa dłużej niż limit jednej komendy. Błąd instalacji = koniec z ogonem logu.
5. **Autopiloty w tle.** Dla każdego zadania, z katalogu kopii:

   ```bash
   cd .claude/worktrees/<zadanie> && claude --bg --name autopilot-<zadanie> "Uruchom autopilota dla docs/active/<zadanie>: Workflow({ scriptPath: \".claude/workflows/dev-autopilot-wf.js\", args: \"docs/active/<zadanie>\" })"
   ```

   Pierwsza wiadomość sesji to samo polecenie startu, bez warunków i próśb: dostaje ją każdy agent runu. Komenda zwraca
   błąd albo `claude --bg` nie istnieje (stara wersja Claude Code) → plan B: wypisz operatorowi dla każdego zadania dwie linie
   do wklejenia w osobnym terminalu (`cd <pełna ścieżka kopii> && claude --name autopilot-<zadanie>`, potem samo polecenie
   startu jako pierwsza wiadomość) i idź dalej.
6. **Raport.** Tabela z `stan` (niżej) i trzy zdania: jak podejrzeć sesje (`claude agents` w drugim terminalu, strzałki i Enter,
   strzałka w lewo wraca do listy), że autopiloty pracują dalej po zamknięciu tej sesji, i że `/dev-koordynator stan` pokaże,
   co dalej.

## stan

1. `rownolegle.mjs stan` — dla każdej kopii: zadanie, etap autopilota (`budowa`, `review`, `poprawki` z fazą `N/M`, `walidacja
   końcowa`, `compound`, `archiwizacja`, `gotowe do smoke'u`, `scalone, do sprzątnięcia`), niezacommitowane zmiany, commity
   niewypchnięte.
2. `claude agents --json` — sesja `autopilot-<zadanie>`: `state` (`working`, `blocked`, `done`, `failed`, `stopped`), `status`
   i `waitingFor`. Komenda niedostępna (plan B z terminalami) → kolumna sesji „nie wiem, zajrzyj do terminala”.
3. Jedna tabela: zadanie | etap | sesja | co dalej. „Co dalej” wynika z wiersza:
   - sesja `blocked` albo `done`/`failed` przed etapem „gotowe do smoke'u” → autopilot stoi: pokaż `status` sesji i powiedz,
     że naprawa i świeży run idą w tamtej sesji (`claude agents`, Enter na `autopilot-<zadanie>`); sam niczego nie naprawiasz;
   - „gotowe do smoke'u” → w sesji `autopilot-<zadanie>` (albo nowej sesji w katalogu kopii): `/dev-smoke <zadanie>`, potem
     `/dev-pr 3 --bez-merge`; gdy obie kopie są gotowe, najpierw zadanie, które skończyło wcześniej;
   - „scalone, do sprzątnięcia” → `/dev-koordynator sprzataj <zadanie>`.
4. Smoke'i jeden po drugim: serwer e2e i aplikacja do klikania są na laptopie jedne. Drugi smoke zaczyna się po raporcie
   pierwszego.

## po-merge `<zadanie>`

Operator scalił PR zadania.

1. `gh pr list --state merged --head feature/<zadanie> --json number,url` pusty → PR nie jest scalony: powiedz to i koniec.
2. W głównym katalogu `git pull --ff-only` (gałąź główna, czyste drzewo).
3. Drugie zadanie w kopii: przypomnij, że jego `/dev-pr` przed merge'em dociągnie główną (etap `main`) i poczeka na CI na kodzie
   obu zadań; konflikt w kodzie rozstrzyga operator w tamtej sesji.
4. `sprzataj <zadanie>` (niżej).

## sprzataj [`<zadanie>`]

Bez argumentu: każda kopia z etapem „scalone, do sprzątnięcia” z `stan`.

1. Scalenie sprawdzasz jak w `po-merge`, punkt 1. Niescalony PR = kopii nie ruszasz.
2. `rownolegle.mjs sprzataj <zadanie>` bez `--zapisz`: odmowa (niezacommitowane zmiany, commity bez zdalnej gałęzi) = pokaż
   powód i zapytaj operatora; kopii z niezapisaną pracą nie usuwasz.
3. `rownolegle.mjs sprzataj <zadanie> --zapisz`, potem `git branch -D po-merge/<zadanie>` (gałąź tymczasowa po merge'u, jej
   commity są już na głównej). Sesję `autopilot-<zadanie>` operator zamyka w `claude agents` (`/exit` w sesji); sam jej nie
   zatrzymujesz.

## Czego nie robisz

- Trzeciego autopilota, nawet gdy `.claude/projekt.json` ma większe `rownolegle.maks`: krok 1 ma limit 2.
- Pary z werdyktem „po kolei”, także na prośbę: powiedz powód i drogę (przeniesienie wspólnej zmiany, punkt styku, kolejność).
- Zmian w kodzie, planach i plikach zadań; `git` w kopiach tylko przez `rownolegle.mjs` i polecenia z tej instrukcji.
- Merge'a i smoke'u za operatora.
