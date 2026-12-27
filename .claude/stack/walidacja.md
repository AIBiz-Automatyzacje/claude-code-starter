# Walidacja — stack web (Vitest + Vite)

Slot stackowy (rejestr: `stacks/sloty.json`). Rdzeń odsyła tu po wszystko, co w walidacji zależy od runnera testów
i narzędzia builda. Prawa środowiska agenta (limit 600 s jednego wywołania Bash, praca w tle powyżej 10 minut)
są w rdzeniu i obowiązują niezależnie od tego pliku.

## Runner testów i build

- Runner testów: vitest. Komendy bierzesz z `scripts` w `package.json` (typecheck, lint, test, build).
- Test jednego pliku (np. pozycja `Weryfikacja` w planie): `pnpm vitest run <ścieżka>`.
- Krok build: w katalogu z `package.json` uruchom `node <korzeń repo>/.claude/scripts/bramki/build-lokalny.mjs`. Uruchamia skrypt `build` (zwykle `vite build`) bez wysyłania wydania i source map do Sentry. Skryptu `build` nie uruchamiasz wprost. Brak skryptu build → build = `n/a`.
- Domknięcie fazy sprawdza, że build (`vite build`) przechodzi.

## Zimny runner

- Zimny vitest po inwalidacji cache (Vite optimizeDeps / zmiana zależności lub configu) potrafi MILCZEĆ przez fazę
  transform/prebundle PRZED pierwszym outputem reportera — cisza to nie zwis; żaden reporter nie pomaga.
- Może przekroczyć 10 minut, więc idzie w tło: pełny suite po zmianie zależności/configu. Reszta (test pliku, ciepły suite, build)
  biegnie na pierwszym planie.
- Po zmianie `package.json` / lockfile / `vite.config` / `vitest.config` przez kogokolwiek w tym runie: pierwszy vitest
  traktuj jako ZIMNY.
- Vitest uruchamiaj z `--reporter=dot`: krótkie wyjście, a w logu z tła widać postęp.
- Jednostka dodająca nową zależność (biblioteka, config vite/vitest) → sama w swojej fali budowania: równoległe zimne vitesty
  po inwalidacji cache duplikują ~16-min pracę i ryzykują limit czasu komendy.

## Flake infrastruktury

Błąd infrastruktury workera w pełnym suicie: `[vitest-worker]: Timeout calling "fetch"`, `Timeout calling`,
`worker terminated`, `ENOMEM`, `heap out of memory`.

Vitest w projekcie z szablonem uruchamiasz z `--dir src` (albo katalogiem kodu): bez tego zbiera też pliki testów spod `.claude/**` (własne testy projektu, kopie w `.claude/.backups/` i `.claude/worktrees/`).

Katalog z `--dir` i miejsce uruchomienia komendy liczysz od katalogu pakietu z runnerem: w projekcie z `frontend/` komendę uruchamiasz w `frontend/`, nie w korzeniu, bo z korzenia `--dir src` daje „No test files found”. Komendy testów backendu w innym języku bierzesz z planu i `CLAUDE.md`.

## Rozgrzewka cache

Cel: zbudować cache transformacji vitest (`node_modules/.vite` / optimizeDeps) PRZED fazami implementacji.

1. Runner: rozgrzewka dotyczy WYŁĄCZNIE vitest. Brak vitest w `package.json` (inny runner lub brak testów) → rozgrzewka zbędna.
2. Plik: JEDEN test komponentu z najcięższym setupem — `*.test.tsx` importujący komponenty React (`src/components/`,
   `src/features/`, `src/pages/` — transform JSX + jsdom + ciężkie zależności są najdroższe). Bez żadnego testu
   komponentu w repo (projekt greenfield): tymczasowy plik `.autopilot-warmup.test.tsx` w katalogu testowym projektu
   z trywialnym renderem `<div>warmup</div>` (przez `@testing-library/react`) i 1 asercją; usuwasz go po rozgrzewce.
3. Komenda biegu: `<pm> vitest run <plik> --reporter=dot` (pm z lockfile: `bun.lockb`→bunx, pnpm→pnpm, yarn→yarn, npm→npx).
