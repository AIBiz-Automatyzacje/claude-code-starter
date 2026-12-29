# `/dev-pr` — etap `start` zatrzymany: STOP z polem i KONFLIKT

Czytasz ten plik, gdy etap `start` zwrócił `status: "STOP"` z polem `niewypchnieteGlowna`, `konfigBota` albo `rozmiar`,
`status: "KONFLIKT"`, albo gdy zadanie z tabelą „Części PR” wywołano bez `--czesc`. Zwykły `STOP` (sam `powod`) opisuje krok 1
w `SKILL.md`. „Krok 1” niżej to krok 1 z `SKILL.md`.

## STOP z polem

`status: "STOP"` z polem `niewypchnieteGlowna` → `AskUserQuestion`: „Wypchnę główną” (koniec; push to decyzja operatora, może oznaczać
deploy) albo „Jadą w tym PR” (znów krok 1 z `zGlowna: true`). `status: "STOP"` z polem `konfigBota` → pokaż `odstepstwa` i pytaj: „/coderabbit-setup”
(uruchamiasz skill, commit na tej gałęzi, znów krok 1), „Bez poprawnego configu” (krok 1 z `bezKonfigu: true`: bot działa mimo odstępstw) albo „Projekt bez bota recenzji”
(zapis wyboru i krok 1 z `bezBota: true` wg `references/bez-bota.md`; kolejne wywołania czytają wybór z `.claude/projekt.json`).

`status: "STOP"` z polem `rozmiar` (część albo jeden PR ≥ 150 plików do recenzji po przeliczeniu czubka — commity po
archiwizacji dołożyły pliki do liczby z archiwizacji) → `AskUserQuestion` z liczbą (`rozmiar.pliki`, `rozmiar.tabela`)
i opcjami „Dodatkowa część” i „Jeszcze nie”. „Dodatkowa część” = cięcie na commicie archiwizacji (pole `archiwum`
z `po-archiwum.mjs`): przy `--czesc N` wiersz części N kończy się na nim, a nowy wiersz N+1 biegnie od niego do „czubek
gałęzi” (fazy = ostatnia faza części N); przy jednym PR tabela „## Części PR” z dwoma wierszami (część 1 od
`git merge-base origin/main feature/<zadanie>` do niego, część 2 od niego do czubka). Liczby plików każdego wiersza
z `rozmiar.mjs --baza <od> --czubek <do>` (pole `doRecenzji`). Tabelę wpisujesz w podsumowanie zadania na
`feature/<zadanie>`, commit jawną ścieżką i znów krok 1 (`/dev-pr 3 --bez-merge --czesc N`, przy jednym PR `--czesc 1`). Bez decyzji
operatora nie wysyłasz PR ponad limitem bota.

Zadanie z tabelą „Części PR” wywołane bez `--czesc` → `STOP` z poleceniem `/dev-pr 3 --bez-merge --czesc <numer>` (pierwsza część do wysłania): jeden PR byłby ponad limitem bota.

## Konflikt rebase'u części

Konflikt rebase'u wyłącznie w `docs/learned-patterns.md` (indeks generowany z `docs/solutions/`) workflow rozwiązuje sam:
przelicza indeks z drzewa commitu, kontynuuje rebase i przygotowuje część od nowa (log „pliki generowane rozwiązane”).
Tak samo `supabase/migrations.sum`: workflow scala wpisy obu stron (`bramki.mjs --scal-sume`); ta sama migracja z inną sumą
po obu stronach albo suma niezgodna z migracjami to `KONFLIKT` z powodem.

`status: "KONFLIKT"` z `tylkoDokumenty: true` (wszystkie konflikty to pliki `docs/*.md`) → rozwiązujesz go sam, bez pytania. Czytasz obie wersje
każdego pliku i zachowujesz treść obu: wpisy dopisane w tym samym miejscu zostają jeden pod drugim, a pozycja odhaczona albo zamknięta po
jednej stronie zostaje odhaczona. Potem `git add <pliki>`, `git -c core.editor=true rebase --continue`, a `docs/learned-patterns.md` jak na końcu tej sekcji.
Kolejny konflikt przechodzi tę samą ocenę od nowa: `git diff --name-only --diff-filter=U` pokazuje plik spoza `docs/*.md` → pytanie jak
niżej. Pytasz też wtedy, gdy obie strony mówią co innego o tej samej decyzji i nie wiadomo, która jest nowsza. Po rebase'ie znów krok 1
z tym samym `czesc`, a operatorowi mówisz jednym zdaniem, w których dokumentach połączyłeś zmiany.

`status: "KONFLIKT"` z `tylkoDokumenty: false` (rebase części) → rebase stoi na konflikcie w plikach `konflikty`. Niepuste `konfliktyZTur` pokaż przed
pytaniem: commit tury PR poprzedniej części zmienił ten plik (np. poprawka po uwadze bota), a ta część go przebudowuje —
rozwiązanie to zwykle wersja tej części z naniesioną poprawką tury, gdy fragment przeżył. Zapytaj operatora przez
`AskUserQuestion`: „Rozwiąż w tej sesji” (czytasz oba warianty każdego pliku, proponujesz rozwiązanie, po akceptacji
`git add <pliki>` i `git rebase --continue`; kolejny konflikt — to samo, aż rebase się skończy; potem znów krok 1 z tym samym
`czesc`), „Rozwiążę sam” (koniec; operator wraca `/dev-pr 3 --bez-merge --czesc N`) albo „Przerwij” (`git rebase --abort`, koniec). Konfliktu
w kodzie nie rozwiązujesz bez tej decyzji. Gdy wśród konfliktów jest też `docs/learned-patterns.md` (plik generowany): zostaw jedną
z jego wersji, a po rebase'ie `node .claude/scripts/wiedza/wiedza.mjs indeks --zapisz` i commit indeksu. Gdy jest wśród
nich `supabase/migrations.sum`: `node .claude/scripts/bramki/bramki.mjs --scal-sume` przed `git add` (przy `scalony: false`
pokaż operatorowi `powod`).
