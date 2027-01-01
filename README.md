[![Akademia Automatyzacji](assets/baner-akademia-automatyzacji.png)](https://akademiaautomatyzacji.com)

> **[Dołącz do Akademii Automatyzacji →](https://akademiaautomatyzacji.com)** - 1350+ osób
> uczy się u nas automatyzacji i AI na prawdziwych wdrożeniach, nie na teorii.

# Claude Code Starter

Gotowy system pracy z Claude Code. Kopiujesz jeden folder do swojego projektu i Claude
przestaje pisać kod na ślepo - dostaje skille, agentów i reguły, dzięki którym prowadzi
projekt od pomysłu do działającej aplikacji.

## Do czego to służy

Sami na tym budujemy własne aplikacje w Akademii Automatyzacji. Po skopiowaniu folderu `.claude/` Twój Claude:

- **Pomaga doprecyzować, CO budujesz** - zanim powstanie linijka kodu, przepyta Cię o wymagania i rozpisze plan techniczny.
- **Implementuje fazami i sam sprawdza swoją robotę** - każdą fazę przegląda do 7 niezależnych agentów-reviewerów
  (bezpieczeństwo, wydajność, jakość kodu, poprawność, zgodność ze specyfikacją, testy, E2E w prawdziwej przeglądarce),
  a poważne znaleziska przechodzą przez agenta-sceptyka, który próbuje je obalić. Błędy naprawia.
- **Zapamiętuje wnioski** - rozwiązane problemy trafiają do `docs/solutions/`, a reguły z nich dostają agenci pracujący
  nad tymi samymi plikami. Im dłużej pracujesz w projekcie, tym mniej błędów Claude powtarza.

Sterowanie trzyma kod, nie model: kolejność faz, bramki jakości i limity napraw są w deterministycznych workflowach JS.
Claude wykonuje zadania, ale nie decyduje, czy może pominąć review.

Całość jest zestrojona pod stack **React 19 + TypeScript + Supabase + Vite + Tailwind v4**. Na innym stacku rdzeń
(pipeline, review, baza wiedzy) zadziała, tylko skille techniczne będą do podmiany.

## Jak to działa

```
/dev-brainstorm → /dev-prep → /dev-plan → dev-autopilot-wf → /dev-smoke → /dev-pr → merge
  co budować     co dostarcza   jak budować   fazy: kod, review,   decyzje i    PR, recenzja bota,
                 człowiek       + zadanie     naprawy, wnioski     lista smoke  tury poprawek
```

1. **`/dev-brainstorm`** *(opcjonalny)* - przepytuje Cię pytanie po pytaniu, aż będzie jasne, co ma powstać. Efekt: dokument wymagań.
2. **`/dev-prep`** *(opcjonalny)* - lista tego, co musisz dostarczyć Ty: decyzje, konta i sekrety, treści, makiety.
3. **`/dev-plan`** - plan techniczny w fazach, przegląd spójności planu (sprzeczności wychodzą jako pytania do Ciebie,
   zanim ruszy budowanie), branch `feature/<nazwa>`, zadanie w `docs/active/` i bramka gotowości.
   Zadanie ponad 6 faz albo 24 jednostki proponuje podzielić na dwa. Gdy plan jest duży albo sesja ma już zajętą połowę
   pamięci, kończy się wiadomością do wklejenia w nowej sesji, która robi przegląd i resztę kroków.
   Na końcu dostajesz gotowe polecenie autopilota. Autopilot nie ruszy z nowym zadaniem bez aktualnego przeglądu spójności.
4. **`dev-autopilot-wf`** - wykonuje fazy jedna po drugiej: implementacja, review, naprawa. Start to osobna wiadomość
   z samym poleceniem (np. `/dev-autopilot-wf docs/active/<zadanie>`): wiadomość startową dostaje każdy agent runu, więc
   warunki i prośby wysyłasz wcześniejszą wiadomością. Na koniec zapisuje wnioski,
   archiwizuje zadanie i zostawia Ci listę rzeczy do ręcznego sprawdzenia (`docs/operator/<data>-<zadanie>-smoke.md`).
5. **`/dev-smoke`** - w nowej sesji przechodzi tę listę: najpierw pyta Cię o decyzje (popraw, zostaw jak jest, odłóż),
   potem sam klika aplikację i naprawia usterki; zatrzymuje się tylko przy tym, co musisz zrobić Ty (produkcja, hasło, telefon).
   Wśród decyzji są też rzadkie błędy, które gubią dane użytkownika: recenzent daje im niską wagę, ale o poprawce decydujesz Ty.
6. **`/dev-pr`** - tworzy PR, czeka na recenzję bota, prowadzi tury poprawek i zapisuje, czego nasze review nie złapało.
   Raporty podają gotową komendę `/dev-pr 3 --bez-merge`: tury idą same, a gdy wszystkie warunki merge'a są spełnione,
   komenda kończy się jednym pytaniem, czy mergować.
   Przy pierwszym PR zapyta Cię o dwie rzeczy i zapisze odpowiedzi dla projektu: czy po limicie bota ma sama odczekać i poprosić go
   o recenzję (zwykłą prośbą, która nie kupuje recenzji ponad plan) i na jakiej stronie po wdrożeniu widać dane z bazy. Czerwone testy na GitHubie naprawia od razu,
   a przed merge'em pyta o kroki, które musisz zrobić wcześniej, np. migrację.
   Bot recenzji (CodeRabbit, konfiguruje go `/coderabbit-setup`) jest opcjonalny: `/dev-pr --bez-bota` prowadzi PR do merge'a bez niego
   (PR, CI, krótkie review zmian po archiwizacji, merge).
   Opis PR i pytanie o merge mówią, co wrażliwego zmienia PR (migracje, logowanie, płatności, reguły sprawdzania) i jak to cofnąć.

**Recenzja uczy się na przeoczeniach.** Klasy błędów, które przeszły przez nasze review co najmniej w dwóch PR-ach (znalazł je bot albo audyt), są
w `.claude/scripts/przeoczenia/reguly.json`. Recenzent dostaje tylko te, które pasują do zmian fazy, i dopisuje do zgłoszenia
`(regula <nazwa>)`. Nowe przeoczenia zbierasz w tym repo:
`node .claude/scripts/przeoczenia/przeoczenia.mjs zbierz --projekt <katalog projektu>`; listę zatwierdzasz Ty.
Zmianę recenzentów sprawdza próba z [`proba-recenzji/`](proba-recenzji/README.md).

Szczegóły każdego kroku są w plikach skilli (`.claude/skills/<nazwa>/SKILL.md`) i workflowów (`.claude/workflows/`).

## Instalacja

Wszystko instalujesz **w projekcie**, nie globalnie na koncie, więc inne Twoje projekty nie płacą za to kontekstem.

1. Sklonuj repo i skopiuj folder `.claude/` do swojego projektu. Zacommituj go (`.claude/settings.local.json` zostaje tylko Twój).
2. Zainstaluj pluginy projektu (Claude Code sam ich nie instaluje). W katalogu projektu:
   ```bash
   claude plugin marketplace add sawyerhood/dev-browser
   claude plugin install dev-browser@dev-browser-marketplace --scope project
   claude plugin install figma@claude-plugins-official --scope project
   ```
   `figma` czyta makiety (bez makiet niepotrzebny), `dev-browser` to przeglądarka do Twojej ręcznej pracy z Claude.
3. **Dynamic Workflows** włącza szablon (`"enableWorkflows": true` w `.claude/settings.json`), także na planie Pro, gdzie domyślnie są
   wyłączone. Bez nich `dev-autopilot-wf` nie istnieje. Gdy doctor pokazuje przy nich `BRAK`, podaje plik i wpis do poprawy.
   Na planie Pro licz się z limitem użycia: autopilot uruchamia wielu agentów, więc zacznij od małego zadania.
4. Sprawdź projekt doctorem:
   ```bash
   bash .claude/scripts/doctor/doctor.sh
   ```
   `WYNIK: OK` = można startować. `BRAK` = doinstaluj to, co pokazuje kolumna „Instalacja”, i uruchom ponownie.
   Projekt z vitest/jest nie może zbierać testów z `.claude/**` - doctor poda gotowy wpis `exclude`.
   Ile pamięci zajmuje start sesji i co ją zajmuje, pokazuje `node .claude/scripts/telemetria/sklad-startu.mjs`
   (uruchom w katalogu projektu po pierwszej odpowiedzi w nowej sesji).
5. Otwórz **nową** sesję Claude Code i wpisz `/dev-brainstorm` albo `/dev-plan`.

Aktualizacja szablonu w projekcie: `/sync-template` (zaciąga zmiany z tego repo, nadpisywane pliki trafiają do `.claude/.backups/`).
Po niej zacznij nową sesję - skille i instrukcje wczytują się na starcie. Gdy aktualizacja zmienia sam skrypt synchronizacji
(raport wymienia `sync-template.sh`), uruchom `/sync-template` drugi raz: pierwszy bieg idzie jeszcze starym skryptem z projektu.
Gdy w projekcie brakuje kontroli (martwy kod, rozmiar strony, siła testów, testy w CI, ochrona `main`), po aktualizacji dostaniesz jedno pytanie,
czy je dodać. Po zgodzie Claude je instaluje, dopasowuje do projektu, uruchamia i pokazuje wynik, a przy CI i ochronie `main` podaje
kroki do zrobienia przez Ciebie. „Nie dodawaj” zapisuje się w `.claude/projekt.json` i pytanie nie wraca.

### Windows

Szablon działa w **Git Bash** z pakietu [Git for Windows](https://git-scm.com/downloads/win). Claude Code na Windows domyślnie używa
PowerShella, także gdy Git Bash jest zainstalowany, więc szablon wyłącza to narzędzie (`CLAUDE_CODE_USE_POWERSHELL_TOOL` w
`.claude/settings.json`). Nie włączaj go z powrotem: skille i blokady chroniące hasła są napisane dla Basha.

1. Otwórz PowerShell i wklej:
   ```powershell
   winget install --id Git.Git -e
   winget install --id OpenJS.NodeJS.LTS -e
   winget install --id GitHub.cli -e
   ```
2. Zamknij PowerShell, żeby system zobaczył nowe programy. Otwórz **Git Bash** z menu Start i wklej:
   ```bash
   gh auth login
   npm install -g agent-browser
   agent-browser install
   ```
3. Tylko gdy projekt ma bazę Supabase: w PowerShell zainstaluj [Scoop](https://scoop.sh), a nim Supabase CLI i `psql`:
   ```powershell
   Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
   Invoke-RestMethod -Uri https://get.scoop.sh | Invoke-Expression
   scoop bucket add supabase https://github.com/supabase/scoop-bucket.git
   scoop install supabase postgresql
   ```
4. Zamknij i otwórz Claude Code, żeby widział nowe narzędzia.

Pozostałe komendy z tego README (`bash …`, `cp …`) uruchamiaj w Git Bash albo poproś o to Claude.

## Wymagania

Doctor sprawdza listę pod Twój projekt: narzędzie warunkowe tylko wtedy, gdy projekt go używa. **BRAK** blokuje start
autopilota, **UWAGA** nie blokuje.

| Element | Kiedy | macOS | Windows |
|---|---|---|---|
| git, node ≥ 22, gh (zalogowany) | zawsze | `brew install git node gh && gh auth login` | `winget install` jak wyżej, potem `gh auth login` |
| menedżer pakietów z lockfile | jest lockfile | np. `npm install -g pnpm` | tak samo |
| supabase CLI | jest katalog `supabase/` | `brew install supabase/tap/supabase` | `scoop install supabase` (najpierw `scoop bucket add` jak wyżej) |
| agent-browser (globalnie) | plan ma scenariusze `[E2E]` | `npm install -g agent-browser && agent-browser install` | te same komendy w Git Bash |
| jq | hook projektu go woła | `brew install jq` | `winget install --id jqlang.jq -e` |
| psql | scenariusze `[E2E]` i baza e2e; BRAK, gdy są już seedy | `brew install libpq && brew link --force libpq` | `scoop install postgresql` |
| Dynamic Workflows | zawsze | włącza szablon (`enableWorkflows` w `.claude/settings.json`) | tak samo |
| CodeRabbit (aplikacja GitHub) | opcjonalnie: bot recenzji PR dla `/dev-pr` | `/coderabbit-setup`; bez bota `/dev-pr --bez-bota` (wybór zapisuje się w `.claude/projekt.json`) | tak samo |

## Bramki domknięcia

Każda faza kończy się skryptem bramek zamiast agenta, który „gra lintera”: tsc, ESLint, knip, size-limit, niezmienność
migracji, formatowanie, polskie znaki w tekstach interfejsu, testy usunięte w fazie, kopie funkcji i Stryker na zmienionych liniach.
Bramka bez narzędzia w projekcie nie blokuje, więc działa tylko to, co zainstalujesz. Czego brakuje, mówi doctor (wiersze
„brak kontroli” z komendą naprawy: martwy kod, rozmiar strony, próba migracji Supabase, siła testów, ochrona `main`, testy i czas CI), a po zadaniu sekcja
podsumowania „Kontrole, które nie działały”. `/sync-template` proponuje ich dodanie przy każdej aktualizacji.

Siła testów: Stryker psuje linie zmienione w fazie i sprawdza, czy testy to zauważą. Test znajduje obok kodu (`x.test.ts` przy `x.ts`)
albo w osobnym katalogu (`tests/unit/lib/x.test.ts` dla `src/lib/x.ts`), po tej samej nazwie pliku. Pliki w katalogach z nawiasem
(`app/[id]/page.tsx`) psuje w całości, bo nie przyjmuje dla nich zakresu linii, więc trwa to dłużej, a wynik i tak dotyczy tylko zmienionych linii.

Pierwszy bieg testów w Strykerze ma limit 10 minut (domyślnie Stryker daje 5, za mało na duży zestaw). Inny limit ustawisz w
`stryker.config.json`, kluczem `dryRunTimeoutMinutes` (przy ustawieniach w pliku `.mjs` albo `.js` musisz go wpisać sam). Cały
Stryker ma najwyżej 15 minut na fazę, a przy pojedynczej jednostce 7, z tego 5 na pierwszy bieg.

Próba migracji: gdy lokalny Supabase nie działa, autopilot sprawdza migracje i uprawnienia na bazie w pamięci. Potrzebuje do tego
paczki `@electric-sql/pglite`. Sam sprawdzisz tak: `node .claude/scripts/baza/baza-testowa.mjs`.

Bramka `kopie` nie wymaga instalacji. Szuka funkcji, która ma w projekcie drugą o tej samej treści, i na razie tylko
ostrzega: trafienia są w dzienniku zadania. Listę kopii w całym projekcie pokaże `node .claude/scripts/bramki/kopie.mjs`.

Bramka `formatowanie` uruchamia skrypt `format:check` z `package.json` (Prettier albo Biome); projekt bez tego skryptu ją pomija.
W trakcie faz autopilot sam formatuje zmieniony kod i staje tylko wtedy, gdy formater nie poradzi sobie z plikiem. Dokumenty zadania formatuje dopiero archiwizacja i start `/dev-pr`, osobnym commitem
`style(<zadanie>): formatowanie`. Niesformatowanych plików spoza zadania nie rusza, tylko je zgłasza, bo CI projektu i tak na nich stanie.

W nowym projekcie, od pierwszego commita:

```bash
cp .claude/templates/bramki/eslint.config.szablon.ts eslint.config.ts
cp .claude/templates/bramki/knip.json .claude/templates/bramki/.size-limit.json .claude/templates/bramki/stryker.config.json .
pnpm add -D -E $(node -p "Object.entries(require('./.claude/templates/bramki/package.json').devDependencies).map(([n, v]) => n + '@' + v).join(' ')")
echo '.stryker-tmp/' >> .gitignore
```

Next.js: zamiast `.size-limit.json` skopiuj `cp .claude/templates/bramki/size-limit.next.mjs .size-limit.mjs`. Ten wzór mierzy każdą
stronę osobno. Aplikacja w podkatalogu (np. `frontend/`): konfiguracje i paczki idą do katalogu z jej `package.json`.

Limit rozmiaru wymaga builda, ale ten build niczego nie wysyła do Sentry, nawet gdy w projekcie jest `SENTRY_AUTH_TOKEN`. Zwykły
`build` i wdrożenie działają bez zmian. Wyjątek: skrypt `build`, który sam woła `sentry-cli`.

Kod, którego używa tylko jego własny test, też liczy się jako martwy. Kontrola nie zatrzymuje fazy, bo funkcja może czekać na
następną; ocenia go recenzent, który zna plan. Eksport zrobiony celowo dla testu oznacz komentarzem `/** @internal */`.

TypeScript musi być < 6.1 (lista instaluje 5.9.3), bo reguły typowane ESLint i Stryker nie działają z TS 7. W istniejącym
projekcie ESLint wprowadzaj osobnym zadaniem sprzątającym.

## Sprawdziany poza bramkami

- **CI na każdym PR-ze** (`.claude/templates/ci/`): typecheck, lint, testy, build i bramki domknięcia na zmianach PR-a,
  niezależnie od tego, co zrobił agent. Kontrole biegną naraz, testy dużego projektu w częściach, sama dokumentacja
  i synchronizacja szablonu pomijają pełną kontrolę, a po scaleniu ten sam kod nie jest sprawdzany drugi raz. Kopiujesz plik raz do `.github/workflows/`
  i włączasz ochronę gałęzi `main` wymagającą zielonego checka `sprawdzenie` (bez wymaganej akceptacji). Kroki: [`.claude/templates/ci/README.md`](.claude/templates/ci/README.md).
- **Test przed poprawką**: przy P1 oraz P2 z osi poprawności i bezpieczeństwa fix najpierw pisze test, który pada na kodzie
  sprzed poprawki. Kontrola fixa to sprawdza, a podsumowanie zadania podaje, ile napraw ma taki dowód.
- **Blokada plików, które oceniają pracę** (hook `blokady-bramek`): Claude nie zmienia hooków, ustawień `.claude/`,
  workflowów, skryptów bramek ani istniejących konfiguracji ESLint, Strykera, knipa i size-limit, także przez Bash.
  Zmianę robisz sam albo przez `/sync-template`. Na jedną sesję wyłączysz blokadę zmienną `CLAUDE_BLOKADY_BRAMEK=wylaczone`.
  W repo szablonu hook się nie włącza.
- **Testy na koniec odpowiedzi** (hook `stop-testy`): po każdej odpowiedzi z kodem biegną testy powiązane ze zmienionymi
  plikami (do 90 s, poza autopilotem). Tryb ustawiasz w `.claude/projekt.json`, kluczem `"testyNaKoniec"`:
  `"obserwacja"` (domyślnie, tylko zapis wyniku), `"blokada"` (czerwony test każe Claude'owi naprawić, najwyżej 3 razy)
  albo `"wylaczone"`. Po dwóch tygodniach obserwacji sprawdź wyniki: `node .claude/hooks/stop-testy.mjs --podsumowanie`.
- **Linia `Sprawdzono:` w commicie**: każdy commit z kodem mówi, co uruchomiono i z jakim wynikiem, albo `Sprawdzono: nie (powód)`.
  `/dev-pr` wypisuje commity z kodem bez tej linii albo z „nie” w opisie PR i w raporcie (skrypt `.claude/scripts/pr/niesprawdzone.mjs`).
- **Porządki na końcu zadania**: przed końcowymi testami autopilot usuwa martwy kod i kopie, które dołożyło to zadanie (z kontroli
  `knip` i `kopie` oraz z drobnych uwag recenzentów, najwyżej 10 pozycji). Każda zmiana to osobny commit, a osobny agent
  sprawdza, czy usunięty kod nie był potrzebny. Zmiana bez potwierdzenia jest cofana, a gdy końcowe testy padną także w powtórce, cofane są
  wszystkie porządki. Test, który padł tylko losowo, niczego nie cofa. Co zniknęło, co zostało i dlaczego, mówi sekcja „Porządki” w podsumowaniu zadania.
- **Testy niestabilne**: test, który w autopilocie padł w pełnym zestawie, a w powtórce przeszedł, trafia do telemetrii i do sekcji
  „Niestabilne testy” w podsumowaniu zadania.
  Test dodany albo zmieniony w tym zadaniu autopilot naprawia od razu, po zielonych testach końcowych: szuka przyczyny, a pauz i ponawiania
  nie używa. Osobny agent sprawdza, czy test nie osłabł; poprawka bez potwierdzenia jest cofana. Błąd w kodzie aplikacji trafia do „Decyzji przed PR”.
  Gdy ten sam plik zrobi tak w dwóch różnych runach, podsumowanie zadania i następne kroki podają go do naprawy przyczyny.
  Lista z całej historii projektu: `node .claude/scripts/telemetria/niestabilne.mjs`.

## Telemetria: co zbiera i jak ją wyłączyć

Po każdej odpowiedzi Claude'a hook czyta zapisy sesji Claude Code z `~/.claude/projects/`, czyli ze **wszystkich projektów na tym
komputerze**, także tych bez szablonu. Dzięki temu raport porównuje koszt, czas i jakość pracy między projektami.

- **Co zapisuje:** nazwy projektów, zadań i plików, modele, liczbę tokenów, koszt, czas, wyniki kontroli i powód zatrzymania. Treści
  rozmów ani kodu nie kopiuje. Szuka też wzorców kluczy w zapisach autopilota i zapisuje miejsce, bez wartości klucza.
- **Gdzie:** `~/.claude/telemetry/` na Twoim dysku. Skrypty telemetrii niczego nie wysyłają.

Wyłączenie działa od razu we wszystkich projektach na komputerze (projekt ze starszym szablonem najpierw potrzebuje `/sync-template`):

```bash
node .claude/scripts/telemetria/zbierz.mjs --wylacz
```

Tracisz wtedy raport kosztów, wykrywanie testów niestabilnych w kolejnych zadaniach i ostrzeżenie doctora o kluczu w zapisach sesji.
Zebrane wcześniej dane są w `~/.claude/telemetry/pipeline.jsonl`; możesz usunąć ten plik. Z powrotem włącza `--wlacz`, a następny
pełny skan obejmie też pracę z czasu, gdy telemetria była wyłączona.

## Testy E2E (opcjonalne)

Zadanie bez scenariuszy `[E2E]` i bez makiet nie uruchamia przeglądarki. Gdy chcesz testów w prawdziwej przeglądarce:

1. `.env.e2e` według [`.claude/templates/e2e-env/`](.claude/templates/e2e-env/README.md) - osobny projekt Supabase e2e
   (nigdy dev ani prod), adres i komenda startu aplikacji (domyślnie `localhost:5174`).
2. `/weryfikacja-setup` - skill weryfikacji projektu: jak uruchomić aplikację, zalogować się i gdzie są funkcje.

Autopilot sam stawia serwer, wgrywa migracje i seedy na bazę e2e, a tester odgrywa scenariusze. Scenariusz, którego
nie da się wykonać w trakcie runu, trafia do Twojej listy ręcznego sprawdzenia.

## Co jest w środku

| Katalog | Zawartość |
|---|---|
| `.claude/skills/` | pipeline `dev-*`, skille stacku (React/Tailwind, Supabase, UX/UI, bezpieczeństwo, Sentry) i narzędziowe (`agent-browser`, `makieta`, `coderabbit-setup`, `sync-template`, `weryfikacja-setup`, `coolify-manager`) |
| `.claude/agents/` | buildery warstw (z wariantami Figma), reviewerzy osi, tester E2E, research i klasy ról pipeline'u |
| `.claude/workflows/` | orkiestratory `-wf` w JS: autopilot, execute, review, compound, complete, PR |
| `.claude/scripts/` | logika deterministyczna z testami: doctor, bramki, plan, dossier review, E2E, wiedza, telemetria |
| `.claude/rules/coding-rules.md` | reguły kodu ładowane przy pracy z plikami kodu i SQL |
| `.claude/hooks/` | m.in. blokada odczytu haseł z `.env*` (komendy, `Read`, `Grep`, kod w `node -e` i `python -c`), blokada plików oceniających pracę, testy na koniec odpowiedzi, ostrzeżenie sesji przy 50%, 65% i 80% zajętego kontekstu i zbieranie telemetrii po runie |

W projekcie pipeline prowadzi `docs/`: `plans/` (plany), `active/` i `completed/` (zadania), `operator/` (listy dla
człowieka), `solutions/` i `learned-patterns.md` (wiedza), `CONCEPTS.md` (słownik domenowy).

## Najważniejsze zasady

- **Branch ustawiasz przed autopilotem** - workflow nie przełącza gałęzi (robi to `/dev-plan`).
- **Po STOP-ie bramki** (środowisko E2E, nieudana poprawka) i Twojej naprawie: **nowy run z tymi samymi `args`, bez `resumeFromRunId`**.
  Stan faz i tak wznawia się z `.autopilot-state.json`.
- **Po limicie konta albo awarii runu**: po odnowieniu limitu wznów ten sam run w tej samej sesji (`resumeFromRunId`, te same `args`).
  Ukończeni agenci wracają z zapisu. W innej sesji albo po ręcznych zmianach w plikach: nowy run.
- **Raport telemetrii** zapisuj poza repo projektu (`--wyj`): niezacommitowane pliki zatrzymują następny start autopilota.
- **Konektory claude.ai** profil wyłącza tylko w terminalowym `claude`; w aplikacji desktop wyłącz je w menu konektorów sesji.

## Bonus: Output Style „adhd"

W [`output-styles/adhd.md`](output-styles/adhd.md) jest Output Style, przy którym Claude zaczyna od konkretu zamiast
ściany tekstu (inspiracja: [i-have-adhd](https://github.com/ayghri/i-have-adhd)). Skopiuj go do `.claude/output-styles/`,
zrestartuj sesję i wybierz w `/config` → *Output style* → *adhd*.

## Historia zmian

Changelog nie jest prowadzony w README - zmiany opisują [commity na `main`](https://github.com/AIBiz-Automatyzacje/claude-code-starter/commits/main).

> Źródła inspiracji: `compound-engineering-plugin` (EveryInc) i `mattpocock/skills`, zaadaptowane i spolszczone pod nasz stack.
