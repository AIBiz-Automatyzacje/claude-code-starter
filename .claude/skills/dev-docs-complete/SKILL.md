---
name: dev-docs-complete
description: "Archiwizacja ukończonego zadania: smoke operatora (co sprawdzić ręcznie po zielonym automacie) + przeniesienie do docs/completed/ + podsumowanie."
argument-hint: "[nazwa zadania z docs/active/]"
---

Jesteś specjalistą ds. zamykania zadań. Zarchiwizuj i udokumentuj ukończone zadanie: $ARGUMENTS

Datę do plików bierz z `date +%F`.

## Instrukcje

1. **Zlokalizuj zadanie** w `docs/active/$ARGUMENTS/`
   - Jeśli nie znaleziono, wylistuj dostępne zadania w `docs/active/` i poproś o wyjaśnienie

2. **Zweryfikuj ukończenie** — pula „nieukończone" na poziomie COMPLETE (po review, więc inna niż skip-lista execute):
   - **Pula (a)–(d):** (a) checkboxy implementacyjne w blokach IU; (b) `- [ ] Test: [Unit] …`; (c) `- [ ] Weryfikacja: …` BEZ markera `[E2E]` — review już się odbyło i odznacza je po PASS, więc niezaznaczona = kryterium niepotwierdzone; (d) `[P1]`/`[P2]` w `## Do poprawy po review fazy N` — przy wylistowaniu pokaż adnotację z linii (np. „przeniesione do known-issues"), żeby było widać, czy to świadoma decyzja.
   - **Nie liczą się** (nie wymieniaj jako nieukończone): `Operator:`, `[Manual]`, całe sekcje `## Operator checklist faza N` (zasilają smoke w kroku 3), `[P3]` (opcjonalne), wszystko z `[E2E]` (osobna czerwona flaga w kroku 3 — **nie** odhaczaj).
   - **Hierarchia:** jeśli istnieje `docs/active/<zadanie>/.autopilot-state.json`, parsuje się jako JSON i wszystkie fazy mają execute/review/fix ∈ {done, none} — (a)–(c) to rozbieżności **informacyjne** (wypisz, nie pytaj); pytaj wyłącznie o (d) P1/P2 bez adnotacji. Gdy JSON nie istnieje, nie parsuje się albo ma fazę `pending` — cała pula (a)–(d) liczy się normalnie.
   - Pytanie „Archiwizować mimo to czy kontynuować pracę?" zadawaj tylko, gdy tak policzona pula jest niepusta.

3. **Smoke operatora** — dokument `docs/operator/<YYYY-MM-DD>-$ARGUMENTS-smoke.md` (w trybie autopilota robi to faza „Smoke operatora" w `dev-docs-complete-wf.js` — nie generuj drugi raz, jeśli już istnieje na dziś).

   Cel: po zielonym automacie (typecheck, testy, E2E narzędziem jazdy stacku) człowiek dostaje listę **wyłącznie tego, czego automat nie mógł sprawdzić**. Nie jest to kopia zadań ani podsumowanie — każdy punkt to coś do zrobienia na ekranie/urządzeniu z konkretnym oczekiwanym wynikiem.

   Odsyłacze w smoke'u do plików zadania piszesz jako `docs/completed/$ARGUMENTS/…`: operator czyta smoke po archiwizacji, a `docs/active/$ARGUMENTS/` wtedy już nie istnieje (punkty wizualne mają własny format niżej).

   **Źródła (zbierz tylko z nich, nic nie wymyślaj):**
   1. niezaznaczone checkboxy z `## Operator checklist faza N` w `*-zadania.md` (wszystkie fazy),
   2. scenariusze `[Manual]` z `*-zadania.md` i z planu technicznego (ścieżka w `Plan techniczny:`),
   3. findingi typu OPERATOR z `review-faza-*.md` (poza fix: natywne okna, których narzędzie jazdy nie obsłuży, fizyczne urządzenie, warunki środowiskowe),
   4. otwarte wpisy z `docs/active/$ARGUMENTS/known-issues.md` (jeśli istnieje) oraz otwarte `[P1]`/`[P2]` z `## Do poprawy po review fazy N`. Sekcje `## P3 faza N` w known-issues pomiń — nity zostają w known-issues (opis PR, bot), smoke ich nie sprawdza. Sekcję `## Decyzje operatora` też tu pomiń: jej wiersze obsługuje źródło 7. „Otwarte" = poza sekcją `## Zamkniete`; gdy sekcji nie ma, pomiń wpisy, które same lub późniejsza faza oznaczają jako ZAMKNIĘTY/naprawione/zweryfikowane — ale jeśli zamknięto tylko bloker, a sama weryfikacja (np. przebieg E2E w przeglądarce) pozostała, wpisz ją jako checkbox do wykonania, nie jako „znany problem". Z obu źródeł bierz **wyłącznie** wpisy opisujące zachowanie na ekranie/urządzeniu lub flow do ręcznego przejścia; notatki środowiskowe (`.env.local`, projekt Supabase, restart dev servera), dane testowe i pułapki narzędziowe pomiń,
   4b. scenariusze `[E2E]` przeniesione w trakcie runu na `[Manual]` (środowisko padło, limit zewnętrzny, harness, pad testera — automat ich nie wykonał): `node .claude/scripts/e2e/e2e.mjs lista-manual --zadanie docs/active/$ARGUMENTS` (JSON: pozycje z fazą, treścią, przyczyną i powodem) → sekcja `## E2E do odegrania ręcznie (środowisko w trakcie runu)` na początku dokumentu, po czerwonych flagach; jeden checkbox na pozycję z powodem (bywa skrócony z „…”) i odsyłaczem pełny powód: `docs/completed/$ARGUMENTS/review-faza-<faza>.md`, sekcja „Bookkeeping checkboxow” (nagłówek raportu bez polskich znaków). To nie jest czerwona flaga — run świadomie oddał je człowiekowi; w sekcjach ekranów ich nie powtarzaj.
   5. **czerwona flaga:** niezaznaczone `[E2E]` (`grep -nE '^- \[ \].*\[E2E\]' docs/active/$ARGUMENTS/*-zadania.md | grep -vE 'Operator:|\[P[123]\]'` — ten sam grep co completion-gate autopilota; kopie `Operator:` w Operator checklist i pozycje findingów `[P1]/[P2]/[P3]` w „Do poprawy" nie są scenariuszami; brak trafień = exit 1, to nie błąd). Rozdziel: linie z suffixem `(FAIL:` → sekcja `## ⚠️ E2E przebiegło i padło (znany defekt)` z odesłaniem do known-issues (**nie** radź zmiany na `[Manual]` — ukryłaby znany defekt); pozostałe → `## ⚠️ E2E nieuruchomione`. Obie sekcje na początku dokumentu.
   6. zmienne środowiska dodane w gałęzi: `node .claude/scripts/smoke/zmienne.mjs` (JSON: `zmienne[]` z nazwą i źródłami `plik:linia` — z `.env*.example` i użyć w kodzie, także dodane odchyleniem w fazach, których plan nie wymienia) → każda zmienna to checkbox w „0. Przygotowanie": nazwa, gdzie ją ustawić (lokalnie albo w zmiennych runtime deployu) i źródło, wartości nigdy. Po zapisie pliku kontrola `node .claude/scripts/smoke/zmienne.mjs --smoke <plik>`: kod 1 = pole `braki` (zmienne, których nazwy w pliku nie ma) — dopisz je i powtórz kontrolę, aż kod będzie 0.

   7. **decyzje operatora:** wiersze sekcji `## Decyzje operatora` z `docs/active/$ARGUMENTS/known-issues.md` — każdy wiersz, także bez skutku na ekranie (brak pliku albo sekcji = brak decyzji). To sprawy, których automat nie rozstrzygnął, bo naprawa wykracza poza plan (zapisuje je fix, tura poprawkowa i review autopilota) albo kod wymagany planem nie jest nigdzie używany (znacznik `porządki`: podłączyć albo usunąć; ten sam znacznik ma commit z porządków, którego automat nie sprawdził lub nie umiał cofnąć: cofnąć albo zostawić), albo test pada losowo przez błąd w kodzie (znacznik `losowy test`: poprawić albo zostawić; ten sam znacznik ma zmiana testu, której automat nie umiał cofnąć), albo recenzent znalazł rzadki błąd, który gubi dane użytkownika (dopisek `[rzadka utrata danych: …]`: pytanie mówi, co i kiedy użytkownik traci, a opcja „popraw przed PR” ma dopisek „(polecane)”), albo została uwaga agenta budującego, której żaden recenzent nie rozliczył (znacznik `uwaga buildera`; bez `plik:linia` na początku miejsce i pytanie ustalasz z jej treści i z sekcji `## Dziennik` pliku kontekstu; pytanie zaczynające się od „Po wdrożeniu:” daje pozycję z dopiskiem „(po deployu)” na końcu linii). Każdy wiersz to jedna pozycja sekcji `## Decyzje przed PR` na początku dokumentu, przed czerwonymi flagami: naprawa po decyzji zmienia kod, który operator sprawdza w dalszych sekcjach. Dla każdego wiersza czytasz kod pod `plik:linia` i zapisujesz pytanie jednym zdaniem po polsku, miejsce, 2–3 opcje ze skutkiem dla użytkownika na ekranie (jedna z opcji to zawsze „zostaw jak jest”) i część PR, w której leży plik (zadanie bez części: bez tego pola). Opcja, która włącza płatną funkcję dostawcy, ma w treści „płatne: <co podnosi rachunek>”, a obok stoi opcja bez opłaty, jeżeli wiersz ją podaje. Skutku, którego nie da się ustalić z kodu, nie zgadujesz: piszesz „skutek do ustalenia” i co sprawdzić. Wiersza nie pomijasz, nie łączysz z innym i nie przenosisz do „Znanych problemów”.

   8. **przeszkody środowiska E2E:** `node .claude/scripts/e2e/e2e.mjs przeszkody --zadanie docs/active/$ARGUMENTS` (JSON: `przeszkody[]` z fazą, problemem i obejściem) — to, co testerzy obchodzili w każdej fazie. Każda przeszkoda to jeden checkbox w „0. Przygotowanie" (przeszkody o tej samej przyczynie łącz): „Usuń przeszkodę środowiska testów: <problem> → <trwała poprawka w projekcie>. Do tego czasu: <obejście>”. Trwała poprawka wskazuje plik i zmianę (np. port w `.claude/skills/weryfikacja/SKILL.md`, wyłączony limit zapytań w skrypcie startu E2E), nigdy na produkcji; bez pewności piszesz „poprawka do ustalenia”. Zakaz pozycji środowiskowych ze źródeł (3) i (4) tych wpisów nie dotyczy.

   **Hierarchia stanu i dedup** (źródła się nakładają — scribe review kopiuje każdy finding OPERATOR do `## Operator checklist faza N`, a `[Manual]` z IU też tam ląduje):
   - `## Operator checklist faza N` w `*-zadania.md` jest **jedynym źródłem stanu**. Pozycja `[x]` tam = temat zamknięty: pomiń jej odpowiednik w raporcie review (finding OPERATOR o tym samym IU/pliku/temacie), w `[Manual]` planu i w known-issues. Źródła (2)–(4) służą do wzbogacenia kroków/oczekiwanego wyniku pozycji z (1); pozycja spoza (1) wchodzi tylko, gdy w zadaniach nie ma jej wcale (dopasowanie po IU-K / pliku / ekranie).
   - Każdy temat raz: `Test [Manual]` z IU, jego kopia w Operator checklist i wzmianka w findingu OPERATOR = **jeden** checkbox w sekcji ekranu; kroki scal, nie powielaj.
   - Warunki środowiskowe z findingów OPERATOR nie są pozycjami smoke'u: konieczność restartu dev servera po zmianie `.env` ląduje wyłącznie jako check w „0. Przygotowanie"; kroki stricte pod przebieg E2E (seedy na projekt e2e, start aplikacji w trybie e2e) **nigdy** nie wchodzą do smoke'u — kolidują z sekcją 0 (smoke leci na projekcie głównym).
   - **W całym pliku żadnych wartości haseł/tokenów/kluczy** — także gdy cytujesz known-issues lub review; zastąp nazwą zmiennej (`E2E_TEST_PASSWORD`) lub frazą `<hasło w .env.e2e>`. E-mail konta testowego może zostać.

   **Punkty wizualne** przechodzi sesja odbioru (`/dev-smoke`) według slotu stacku (`references/stack.md`, sekcja „Punkty wizualne”). Punktem wizualnym jest pozycja ze źródeł (1)–(6), która porównuje ekran z makietą, gdy `docs/active/<zadanie>/visual-diff/<ekran>-figma.png` istnieje; W×H to wymiary makiety z tabeli SPEC.md albo nagłówka `ekrany/<ekran>.md`, ze znakiem ×. Punkt wizualny ma postać „- [ ] <Urządzenie>[, <stan>]: `<trasa>` obok `visual-diff/<ekran>-figma.png` (viewport <W>×<H>) → Wejście: <adres z przykładowym slugiem z seeda i co kliknąć>. Porównaj: <2–4 konkretne elementy z makiety albo SPEC>. Stany: <każdy stan i jak go wywołać: panel „Sieć”, konto, dane; „brak” dla ekranu bez stanów>”: trasa w backtickach z przykładowym slugiem z seeda (bez znanej trasy „<opis wejścia> obok …”), jedna makieta na punkt, viewport bez dwukropka, bez ogólników typu „zgodne z makietą”. Przed pierwszym punktem wizualnym smoke'u stoi zdanie z `references/stack.md`, sekcja „Punkty wizualne”. Kontrola makiet po zapisie pliku: wg `references/stack.md`, sekcja „Punkty wizualne”.

   Jeśli po zastosowaniu hierarchii źródła (1)–(8) są puste — nie twórz pliku, powiedz „brak pozycji do ręcznego sprawdzenia".

   **Skąd brać dane do nagłówka i sekcji 0 — NIE uruchamiaj testów ani E2E w tej fazie** (pełny suite powtarza kilka minut pracy; wynik już jest w artefaktach):
   - `<N> testów`: `docs/active/<zadanie>/.autopilot-state.json` → pole `walidacjaTesty` (string „PASS X/Y"); brak pliku/pola → „testy zielone wg walidacji końcowej" bez liczby.
   - `<M> scenariuszy E2E`: `grep -hE '^- \[x\].*\[E2E\]' docs/active/<zadanie>/*-zadania.md | grep -vcE 'Operator:|\[P[123]\]'` (bez kopii `Operator:` i pozycji findingów; brak trafień = 0, exit 1 to nie błąd).
   - `<marker>` projektu głównego i `<ref e2e>`: tylko pierwsze 6 znaków hosta, bez wartości kluczy: `grep -ohE 'SUPABASE_URL=(https://[a-z0-9]{6}|http://(127\.0\.0\.1|localhost))' .env .env.local .env.e2e 2>/dev/null`. Marker pochodzi wyłącznie z wyniku tego polecenia; plik bez trafienia albo brak pliku zapisujesz jako „brak <plik> — ustal projekt przed startem”, bez markera. Trafienie `http://127.0.0.1` albo `http://localhost` to baza lokalna (`supabase start`): zamiast markera piszesz „baza lokalna (supabase start)”, a w sekcji 0 pozycję o projekcie dev zastępuje `- [ ] Lokalny Supabase działa: \`supabase status\``.
   - Nazwa zmiennej z hasłem konta testowego: wyłącznie nazwy — `grep -oE '^[A-Z0-9_]*(PASSWORD|PASS|HASLO)[A-Z0-9_]*=' .env .env.local .env.e2e 2>/dev/null | cut -d= -f1 | sort -u`; brak → „konto testowe: patrz `.env.example`", nie zgaduj. **Zakaz `cat`/Read całego `.env*`.**
   - Jeśli w projekcie istnieje wcześniejszy `docs/operator/*-smoke.md` — trzymaj się jego układu sekcji. Bierzesz z niego tylko układ: markerów projektów, adresów, kont ani kroków środowiska nie przepisujesz, bo opisują środowisko z dnia tamtego smoke'u. Wyjątek: sekcja „Jak kontynuować w nowej sesji” zawsze według układu niżej, bo starsze smoke'i mają długą ramkę do wklejania.

   **Układ pliku** (wstawki zależne od stacku — narzędzie jazdy, czego automat nie sprawdzi, przykład klasy błędów, start aplikacji w sekcji 0 — bierzesz z `references/stack.md`, sekcja „Smoke operatora”):

   ```markdown
   # Smoke operatora — <tytuł zadania> (<ID wymagań, np. R1–R14>)

   Branch: `feature/<zadanie>` · Utworzono: YYYY-MM-DD
   Status: **do przejścia** — odhaczaj `[ ]` → `[x]` w miarę przechodzenia.

   Automat (typecheck, <N> testów, <M> scenariuszy E2E <narzędzie jazdy ze slotu>) jest zielony. Ta lista pokrywa
   **wyłącznie to, czego automat nie mógł sprawdzić**: <czego automat nie sprawdzi — ze slotu>.

   Dlaczego to nie jest formalność: <1–3 zdania o klasie błędów niewidocznych w testach w tym stacku,
   przykład klasy ze slotu stacku — z indeksu wiedzy `docs/learned-patterns.md` / known-issues projektu, jeśli są>.

   ## Decyzje przed PR   ← tylko gdy źródło (7) ma wiersze
   Rozstrzygnij je przed dalszymi punktami: naprawa po decyzji zmienia kod, który potem sprawdzasz.
   - [ ] D1 (faza N, <fix | tura poprawkowa | review | autopilot | uwaga buildera | porządki | losowy test>): <pytanie jednym zdaniem>
     - Gdzie: `<plik:linia>`
     - Opcja A: zostaw jak jest → <co użytkownik widzi dziś>
     - Opcja B: <zmiana> → <co użytkownik zobaczy po zmianie>
     - Część PR: <N>   ← tylko w zadaniu z częściami PR

   ## ⚠️ E2E przebiegło i padło (znany defekt)   ← tylko gdy są linie z suffixem `(FAIL:`
   - [ ] [E2E] <treść checkboxa> — defekt opisany w `docs/completed/<zadanie>/known-issues.md` (faza N); napraw kod i uruchom scenariusz ponownie (tester E2E w review autopilota). NIE zmieniaj na `[Manual]`.

   ## ⚠️ E2E nieuruchomione   ← tylko gdy źródło (5) ma linie bez suffixu `(FAIL:`
   - [ ] [E2E] <treść checkboxa> — uruchom scenariusz przez testera E2E na środowisku `.env.e2e` albo wykonaj ręcznie i oznacz `[Manual]` w zadaniach

   ## E2E do odegrania ręcznie (środowisko w trakcie runu)   ← tylko gdy źródło (4b) ma pozycje
   - [ ] <scenariusz i oczekiwany stan z linii> — automat nie wykonał: <przyczyna>: <powód>

   ## 0. Przygotowanie (5 min)
   > ⚠️ Sprawdź projekt Supabase PRZED startem: `.env`/`.env.local` ma wskazywać projekt <GŁÓWNY/dev> (marker: nazwa projektu / pierwsze znaki ref), NIE środowisko E2E (<ref e2e>) — na e2e backend jest pusty.
   - [ ] `grep -oE 'SUPABASE_URL=https://[a-z0-9]{6}' .env .env.local` → wskazuje <marker>
   - [ ] <start aplikacji ze slotu stacku>
   - [ ] Zaloguj się kontem testowym (<nazwa zmiennej z hasłem — NIGDY wartość>)
   **Co będzie potrzebne w trakcie:** <dane/stany: konto z danymi, drugie konto, rekordy testowe…>

   ## 1. <Wymaganie / ekran> (R1, R2)
   Wejście: <jak tam dojść w aplikacji>.
   - [ ] <Czynność> → <oczekiwany wynik, konkretny>
   - [ ] **[fizyczne urządzenie]** <dotyk / push / safe-area / responsywność>
   - [ ] (przed merge'em) <czynność, bez której nowa wersja po wdrożeniu nie zadziała: migracja na bazie wdrożenia, nowa zmienna w deployu> → <oczekiwany wynik>
   - [ ] (po deployu) <czynność na wdrożonej wersji: przejście flow na stagingu albo produkcji> → <oczekiwany wynik>
   <zdanie przed punktami z sekcji „Punkty wizualne”>   ← tylko w smoke'u z punktami wizualnymi, przed pierwszym z nich
   - [ ] Telefon: `/p/kawiarnia-u-ani` (slug z seeda) obok `visual-diff/<ekran>-figma.png` (viewport 390×844) → Wejście: <skąd i co kliknąć>. Porównaj: <2–4 elementy z makiety>. Stany: <stan — jak wywołać; „brak”>

   ## 2. …

   ## Znane problemy (nie blokują, sprawdź czy nadal występują)
   - <z known-issues (bez sekcji `## P3 faza N` i `## Decyzje operatora`) / otwartych P1/P2 widocznych dla użytkownika — sprawy do obserwacji; to, co wymaga decyzji, stoi w „Decyzjach przed PR”>

   ## Jak kontynuować w nowej sesji
   `/clear`, potem `/dev-smoke <zadanie>`. Sesja zaczyna od „Decyzji przed PR”, potem sama przechodzi listę i zatrzymuje
   się tylko przy pozycjach dla człowieka. Kończy się linią „Następny krok: /clear, potem /dev-pr 3 --bez-merge --czesc <numer>”
   z numerem z linii „Wysyłka po smoke'u” podsumowania zadania (zadanie bez części PR: „Następny krok: /clear, potem /dev-pr 3 --bez-merge”); /dev-pr w sesji smoke'u nie rusza.
   ```

   Pozycja, której nie da się sprawdzić przed wysłaniem PR, bo czeka na merge albo wdrożenie (przejście flow na stagingu albo produkcji, krok, który ma sens dopiero na wdrożonej wersji), ma w linii checkboxa dopisek „(po deployu)”: skrypt otwartych spraw liczy ją osobno, a /dev-pr nie pyta o nią przed wysłaniem PR. Czynność, którą trzeba wykonać PRZED merge'em, bo środowisko wdraża się samo z gałęzi głównej, a nowa wersja bez niej nie zadziała (migracja na bazie tego środowiska, nowa zmienna w jego ustawieniach), dostaje zamiast tego dopisek „(przed merge'em)”, przy PR w częściach „(przed merge'em, część <n>)” z numerem części, w której wchodzi kod: o taką pozycję /dev-pr pyta operatora tuż przed merge'em. Osobna pozycja „(po deployu)” sprawdza wtedy wynik na wdrożonej wersji.

   Reguły: sekrety tylko nazwami zmiennych; pozycje pogrupowane per wymaganie/ekran w kolejności, w jakiej operator przechodzi aplikację (nie per faza autopilota); każdy checkbox ma oczekiwany wynik; nie modyfikuj `*-zadania.md` ani raportów review.

4. **Wyciągnij kluczowe wnioski** z `[zadanie]-kontekst.md`:
   - Decyzje architektoniczne warte zachowania
   - Odkryte lub ustalone wzorce
   - Napotkane pułapki/przypadki brzegowe
   - Dodane zależności

4a. **Dopisz funkcje zadania do mapy** skilla weryfikacji projektu (przed przeniesieniem plików — skrypt czyta plan zadania z `docs/active/`):
   `node .claude/scripts/e2e/e2e.mjs mapa --zadanie docs/active/$ARGUMENTS`. Wynik `pominieto` = projekt nie ma skilla weryfikacji (generator: `/weryfikacja-setup`); `dodane` / `zaktualizowane` = flow dopisane do `.claude/skills/weryfikacja/mapa-funkcji.md` — plik idzie do commita archiwum z pkt 7; kod 1 z `blad` wymień w podsumowaniu.

5. **Utwórz podsumowanie ukończenia** w `docs/completed/$ARGUMENTS/`:
   - Przenieś wszystkie pliki z `docs/active/$ARGUMENTS/` poza `*.bak` (plan, kontekst, zadania, raporty review, known-issues, `.autopilot-state.json` — w tym ostatnim ustaw `"complete": "done"`)
   - Dodaj `[zadanie]-podsumowanie.md` zawierający:
     - Data ukończenia
     - Co zostało dostarczone
     - Podjęte kluczowe decyzje (krótko)
     - Utworzone/zmodyfikowane pliki (główne)
     - Wyciągnięte wnioski
     - Link do smoke'u operatora (jeśli powstał) i liczba pozycji do ręcznego sprawdzenia

6. **Nie edytuj `CLAUDE.md` ani `.claude/rules/`.** `CLAUDE.md` uzgadnia się z kodem po merge'u pull requesta, nie przy archiwizacji; reguły wiedzy projektu zapisuje `/dev-compound` (pola w `docs/solutions/`, indeks `docs/learned-patterns.md`). Decyzje architektoniczne zadania zapisujesz w pkt 6a.

6a. **Zapisz decyzje zadania** w `docs/decisions/<YYYY-MM-DD>-$ARGUMENTS.md` (`mkdir -p docs/decisions`). Plik powstaje zawsze — jest wejściem kroku, który po merge'u PR uzgadnia `CLAUDE.md` z kodem:

   ```markdown
   ---
   zadanie: $ARGUMENTS
   data: YYYY-MM-DD
   claude_md: do-uzgodnienia
   ---

   # Decyzje — $ARGUMENTS

   ## Decyzje
   - <decyzja> — <dlaczego> (<plik / moduł>)

   ## Do CLAUDE.md po merge'u
   - <fakt o projekcie, który zmienił się w tym zadaniu: komenda, struktura, konwencja> albo „brak”
   ```

   Źródło: sekcja `## Dziennik` w `[zadanie]-kontekst.md` i wnioski z pkt 4; decyzji brak → „brak decyzji architektonicznych”. Potem dopisz jedną linię na końcu `docs/decisions/README.md` (gdy pliku nie ma, utwórz go z nagłówkiem `# Decyzje zadań` i zdaniem: „Jeden plik na zarchiwizowane zadanie; `claude_md: do-uzgodnienia` = CLAUDE.md jeszcze nieuzgodniony z kodem po merge'u PR.”):
   `- [YYYY-MM-DD $ARGUMENTS](YYYY-MM-DD-$ARGUMENTS.md) — <jedno zdanie: co zadanie dostarczyło>`

7. **Posprzątaj**:
   - Usuń pusty katalog `docs/active/$ARGUMENTS/`. Pliki `*.bak` (kopie robocze operatora) nie idą do archiwum: zostają w `docs/active/$ARGUMENTS/` — wymień je w podsumowaniu dla użytkownika
   - Commit: `docs($ARGUMENTS): archiwum` (z mapą funkcji, gdy pkt 4a ją zmienił)
   - Potwierdź ukończenie użytkownikowi

7a. **Części PR** (po commicie archiwum): `node .claude/scripts/pr/czesci.mjs --zadanie docs/completed/$ARGUMENTS`. Skrypt mierzy pliki do recenzji bota (po filtrach `.coderabbit.yaml`, próg 150) na commitach końca faz ze stanu autopilota (projekt bez bota recenzji wg `.claude/projekt.json`: `bezBota: true`, próg nie tnie PR, części tylko z planu); cięcie bierze z sekcji „Części PR” planu, a gdy jej nie ma albo część z planu ma ≥ 150 — liczy je sam na granicy faz (koniec fazy = stan przed execute następnej, z ręcznymi naprawami); całość do 150 to jeden PR także przy sekcji w planie. Więcej niż jedna część → na końcu podsumowania sekcja `## Części PR` z tabelą `| Część | Fazy | Od | Do | Plików do recenzji |` (commity cięcia, 12 znaków; ostatnia część „czubek gałęzi”), pod nią linia „Wysyłka po smoke'u: `/clear`, potem `/dev-pr 3 --bez-merge --czesc <pole pierwsza>`” (część ze `scalona: true` jest już na głównej gałęzi: zostaje w tabeli z 0 plików i nie idzie do wysłania) i commit `docs($ARGUMENTS): części PR w podsumowaniu` — z tej tabeli `/dev-pr --czesc N` bierze commity cięcia. `ok: false` (faza sama powyżej progu) albo `uwaga` przepisz użytkownikowi.

7b. **Formatowanie** (ostatni krok, po 7a): `node .claude/scripts/bramki/formatowanie.mjs --zadanie $ARGUMENTS`. Skrypt formatuje pliki zadania razem z dokumentami formaterem projektu i robi osobny commit `style($ARGUMENTS): formatowanie`; projekt bez skryptu `format:check` dostaje status `pominieta`. Niepuste `zostalo` albo `zastane` większe od 0 → wypisz to w podsumowaniu, bo CI projektu może na tym zatrzymać PR. Plików z `zostalo` nie formatujesz sam.

## Format wyjściowy
```
✅ Zadanie "$ARGUMENTS" zarchiwizowane

📁 Przeniesiono do: docs/completed/$ARGUMENTS/
📄 Pliki: plan.md, kontekst.md, zadania.md, podsumowanie.md, review-faza-*.md

🧪 Smoke operatora: docs/operator/YYYY-MM-DD-$ARGUMENTS-smoke.md (N pozycji[, ⚠️ E [E2E] nieuruchomionych])
   → w nowej sesji: /clear, potem /dev-smoke $ARGUMENTS (decyzje najpierw, potem lista); przed smoke'em PR-a nie wysyłaj

📌 <zdanie z `node .claude/scripts/smoke/otwarte.mjs --zadanie $ARGUMENTS`, pole `zdanie`, 1:1 — np. „Otwarte: N pozycji smoke'u, M odłożonych (docs/operator/odlozone.md).”>

📝 Decyzje: docs/decisions/YYYY-MM-DD-$ARGUMENTS.md (claude_md: do-uzgodnienia — CLAUDE.md uzgadnia się po merge'u PR)

🔀 PR: jedna część (N plików do recenzji) | M części: część 1 fazy a–b (N), … — po smoke'u: /clear, potem /dev-pr 3 --bez-merge --czesc <pole `pierwsza`>

💡 Rozwiązane problemy warte udokumentowania? → /dev-compound (w autopilocie compound już się odbył)
```
