# Audyt instrukcji Claude Code (prompt-audit) — 2026-12-18

## Założenia

- **Projekt i korzeń:** `/Users/kacper_trzepiecinski/Documents/Kodowanie/workspace-template` (katalog roboczy). W projekcie nie ma żadnego `CLAUDE.md`, `CLAUDE.local.md` ani `AGENTS.md` (ani w korzeniu, ani zagnieżdżonych, ani w `.claude/`). W projekcie nie ma dowiązań symbolicznych.
- **Zakres (zgodnie z prośbą):** `.claude/rules/*.md` (2), `.claude/agents/*.md` (25), `.claude/skills/*/SKILL.md` (19); przodek `~/Documents/Kodowanie/CLAUDE.md`; `~/.claude/CLAUDE.md` (pusty, 0 bajtów); `~/.claude/output-styles/` (2 pliki). `~/.claude/rules`, `skills`, `commands`, `agents` — puste. Polityki zarządzanej (`/Library/Application Support/ClaudeCode/CLAUDE.md`) nie ma. Projekt nie ma `.claude/commands/` ani `.claude/output-styles/`.
- **Pominięte (nieaudytowane):** pliki referencyjne skilli (prośba obejmowała tylko `SKILL.md`), `.claude/stack/*.md` i `.claude/workflows/*.js` (nie należą do wymienionych kategorii, choć opisy workflowów trafiają do listy skilli), pamięć automatyczna w `~/.claude/projects/…/memory/`, `~/.claude/plugins/CLAUDE.md` i `~/.claude/CLAUDE.md.bak-doctor` (Claude Code ich nie ładuje). Pliki ustawień, `.mcp.json` i `~/.claude.json` nie były czytane.
- **Wtyczki:** przeskanowane sygnałami (bez pełnej lektury) skille i komendy aktywnych wtyczek: frontend-design, skill-creator, claude-powerline, revenuecat, mobbin, figma. Tylko raport, bez propozycji zmian.
- **Model docelowy:** Claude Opus 5.5 (model tej sesji). Agenci `klasa-mechaniczny*` przypinają `model: haiku` — oceniani względem Claude Haiku 5.5 (zakładam, że alias wskazuje bieżący Haiku).
- **Historia git pominięta:** `.git/config` zawiera klucz `extensions.worktreeconfig`, przy którym przewodnik audytu każe nie uruchamiać git (git mógłby czytać dodatkowy plik konfiguracji). Kierunek ewentualnych sprzeczności nie jest więc ustalony z `git blame`.
- .env files, credential files, private keys, and a coding agent's settings and MCP files are outside this audit, so a prompt or model ID kept in one may not have been checked.
- Wyszukiwania robił shellowy `grep` (na tej maszynie ugrep); na niektórych wersjach pomija on pliki z `.gitignore`. Żaden kod projektu nie był uruchamiany.

## Podsumowanie

Konfiguracja jest w większości w dobrym stanie: reguły kodu, agenci pipeline'u (buildery, reviewerzy, `klasa-*`) i oba style odpowiedzi piszą normalnym głosem, z powodem przy każdej regule. Lista „stylów do uniknięcia” w `feature-builder-ui.md:23` to dokładnie forma, którą dla Opus 5.5 zaleca dokumentacja (nazwane domyślne style zamiast ogólnego „unikaj wyglądu AI”) — zostaje.

Najważniejsze znaleziska:

1. **Bloki `<examples>` w treści sześciu agentów-researcherów** (z upstreamu compound-engineering). Treść pliku agenta to prompt systemowy samego subagenta, a te przykłady opisują decyzję *rodzica*, kiedy go wywołać — subagent czyta fałszywe dialogi, których nie może użyć. O wywołaniu decyduje `description`, które już mówi, kiedy używać.
2. **Sprzeczność w `framework-docs-researcher.md`:** linie 56 i 81 każą czytać `cat package.json`, a linia 113 każe używać shella tylko tam, gdzie nie ma natywnego narzędzia.
3. **Przeterminowany warunek datowy w `supabase-dev-guidelines/SKILL.md:29`** („od 2026-05-30… od 2026-10-30…”) — obie daty minęły, więc to już po prostu obecny stan rzeczy.

Liczby znalezisk: Grupa 1 (przestarzały tekst promptu) — 5; Grupa 2 (pliki konfiguracji) — 5; Grupa 3 (opisy narzędzi) — 1; Grupa 4 (konfiguracja żądań) — nie dotyczy (w zakresie nie ma kodu budującego żądania; podział agentów `feature-builder-*` vs `*-figma` i `klasa-*` wynika z uprawnień i modelu, więc nie jest duplikatem).

This audit did not run your code or prompts, so it has not measured what any change does on your project. Test each change before you rely on it.

## Znaleziska

### 1. Sprzeczne polecenia czytania `package.json` — wysoka pewność

- **Miejsce:** `.claude/agents/framework-docs-researcher.md:56`, `:81` wobec `:113`
- **Dowód:** „Use `npm ls <package_name>` or `cat package.json` to check installed package versions”; „Use `cat package.json` or `npm ls` to find package versions”; wobec „Only use shell for commands with no native equivalent (e.g., `npm ls`), one command at a time.”
- **Wzorzec:** Grupa 2 — instrukcje sprzeczne w jednym pliku
- **Dlaczego:** dwie linie tego samego pliku rozstrzygają ten sam punkt przeciwnie; obecne modele zwykle wybierają ostrożniejszą wersję, ale nie wiadomo którą. `cat` ma natywny odpowiednik (Read).
- **Akcja:** `rewrite` linii 56 i 81 tak, by zgadzały się z linią 113 (zmiana zawęża użycie shella, niczego nie luzuje). Tylko propozycja — do potwierdzenia.

### 2. Fałszywe dialogi `<examples>` w treści subagentów — średnia pewność

- **Miejsce:** `.claude/agents/best-practices-researcher.md:8-21`, `framework-docs-researcher.md:8-21`, `spec-flow-analyzer.md:8-27`, `repo-research-analyst.md:8-33`, `learnings-researcher.md:8-27`, `web-research-specialist.md:9-28`
- **Dowód (przykład):** „assistant: "I'll use the best-practices-researcher agent to gather comprehensive information…" `<commentary>`Since the user is asking for research on best practices, use the best-practices-researcher agent…`</commentary>`”
- **Wzorzec:** Grupa 3 — przykłady i fałszywe dialogi w miejscu, gdzie nie działają (także 1c, nadmiar przykładów)
- **Dlaczego:** Claude Code pokazuje rodzicowi tylko `name` i `description`; treść pliku trafia do subagenta jako jego prompt systemowy. Subagent czyta więc instrukcje „kiedy mnie wywołać”, które go nie dotyczą, a przykłady najsilniej kształtują styl wyniku. Mechanizm `Scope:` z przykładu 4 w `repo-research-analyst.md` jest już opisany w sekcji „Scoped Invocation”. Repo samo stosuje już tę zasadę do testera: `.claude/workflows/__tests__/tester-e2e.test.mjs:110` sprawdza, że jego plik roli nie ma `<examples>` („przykład wywołania z sesji to nie warstwa stała roli”).
- **Akcja:** `remove` bloków (opisy w `description` zostają bez zmian).

### 3. Przeterminowany warunek datowy (Supabase GRANT) — średnia pewność

- **Miejsce:** `.claude/skills/supabase-dev-guidelines/SKILL.md:29`
- **Dowód:** „od 2026-05-30 nowe projekty Supabase, a od 2026-10-30 nowe tabele także w istniejących projektach nie są wystawiane automatycznie”
- **Wzorzec:** Grupa 2 — treść zależna od czasu
- **Dlaczego:** obie daty minęły (dziś 2026-12-18), więc warunek opisuje stan obecny; daty każą modelowi liczyć, czy reguła już obowiązuje.
- **Akcja:** `rewrite` na stan obecny (poniżej). Tylko propozycja — fakt warto potwierdzić w changelogu Supabase.

### 4. „już” w regule GRANT — średnia pewność

- **Miejsce:** `.claude/rules/coding-rules.md:104`
- **Dowód:** „Supabase nie wystawia już nowych obiektów automatycznie”
- **Wzorzec:** 1d — sformułowanie względem poprzedniej wersji
- **Dlaczego:** „już” odwołuje się do stanu sprzed zmiany, którego model nie zna; reguła ma brzmieć jak jedyna, jaka istnieje.
- **Akcja:** `rewrite` (usunięcie „już”).

### 5. Lustrzana lista „NIE RÓB” — średnia pewność

- **Miejsce:** `.claude/agents/learnings-researcher.md:237-245` wobec `:224-235`
- **Dowód:** „Nie czytaj frontmatter WSZYSTKICH plików — pre-filtruj Grepem…”, „Nie uruchamiaj wyszukiwań sekwencyjnie, gdy mogą być równoległe” (powtarzają linie 225, 226, 232, 233)
- **Wzorzec:** 1c — listy zakazów i powtórzenia
- **Dlaczego:** sześć z ośmiu zakazów powtarza w negacji polecenia z listy „RÓB”; zdublowane reguły model musi uzgadniać, a zakaz błędu, którego model nie popełnia, potrafi go do niego przyciągnąć. Dwie pozycje (244, 245) są nowe i zostają jako zdania twierdzące.
- **Akcja:** `rewrite` (poniżej).

### 6. Liczbowy limit długości digestu — średnia pewność

- **Miejsce:** `.claude/agents/web-research-specialist.md:122`
- **Dowód:** „Celuj w ~500 tokenów dla ubogich wyników, ~1000 dla typowych, maks. ~1500 nawet dla bogatych.”
- **Wzorzec:** 1f — liczbowe sufity długości (Boosters / Fixed process guidance)
- **Dlaczego:** liczby dostrojone do gadatliwości starszych modeli; obecne modele trzymają długość z opisu odbiorcy, a sztywny sufit tnie bogate wyniki. Powód operacyjny (digest ląduje w kontekście wywołującego) zostaje, liczby nie.
- **Akcja:** `rewrite` (poniżej).

### 7. Zamykające „Remember: You are the bridge…” — średnia pewność

- **Miejsce:** `.claude/agents/framework-docs-researcher.md:115`
- **Dowód:** „Remember: You are the bridge between complex documentation and practical implementation…”
- **Wzorzec:** 1c — wypełniacz (powtórzenie roli z linii 25)
- **Dlaczego:** powtarza tożsamość i ogólne cnoty, nie kluczowe ograniczenia, więc to nie jest celowe podsumowanie.
- **Akcja:** `remove`.

### 8. Sekcja „Special Cases: GitHub issue best practices” — średnia pewność

- **Miejsce:** `.claude/agents/best-practices-researcher.md:107-114`
- **Dowód:** „For GitHub issue best practices specifically, you will research: - Issue templates and their structure …”
- **Wzorzec:** 1c — przypadki brzegowe „na wszelki wypadek”
- **Dlaczego:** pozostałość z upstreamu; żaden skill ani workflow tego szablonu nie zleca researchu konwencji issue, a model stosuje takie wtrącenia tam, gdzie nie pasują.
- **Akcja:** `remove`.

### 9. Identyfikatory cudzych PR-ów i runów w regułach — średnia pewność

- **Miejsce:** `.claude/skills/coderabbit-setup/SKILL.md:52`, `:81`; `.claude/skills/dev-pr/SKILL.md:95-96`, `:328`; `.claude/skills/sync-template/SKILL.md:133-134`; `.claude/skills/dev-plan/SKILL.md:358`, `:360`
- **Dowód (przykład):** „(vibersi PR #24: bot odrzucił poprawkę 4 min po swojej recenzji, bramka sprawdzała stan kilkanaście sekund później)”
- **Wzorzec:** Grupa 2 — narracje historyczne
- **Dlaczego:** autorytet reguły to zachowanie, które opisuje; nazwy innych projektów, numery PR i ID runów nic nie mówią modelowi w projekcie, do którego `/sync-template` kopiuje te pliki. Mechanizm awarii (powód) to cenny kontekst i zostaje.
- **Akcja:** `rewrite` — zostaje powód, znika archeologia (poniżej).

### 10. Przestarzały blok claude-mem w `CLAUDE.md` przodka — średnia pewność ⚠️ dotyczy wszystkich projektów w `~/Documents/Kodowanie/`

- **Miejsce:** `/Users/kacper_trzepiecinski/Documents/Kodowanie/CLAUDE.md:1-14`
- **Dowód:** „<!-- This section is auto-generated by claude-mem. --> ### Feb 9, 2026 | #19841 | 4:49 PM | 🟣 | Project Restructuring Completed Successfully |”
- **Wzorzec:** Grupa 2 — narracja historyczna / nieaktualne szczegóły
- **Dlaczego:** dziennik aktywności sprzed 10 miesięcy z innej pracy, bez żadnej instrukcji; ładuje się w każdej sesji w każdym projekcie pod `Kodowanie/`. Wtyczki claude-mem nie ma na liście zainstalowanych (jeśli działa inną drogą, np. hookiem, może blok odtworzyć).
- **Akcja:** `remove` całej zawartości (plik zostaje pusty albo do usunięcia — decyzja należy do Ciebie).

### 11. Bramka zgody na kategorię zmian — flaga

- **Miejsce:** `.claude/rules/coding-rules.md:66`
- **Dowód:** „Zmianę szerszą niż zadanie (refaktor wielu plików) najpierw uzgadniasz z operatorem”
- **Wzorzec:** Grupa 2 — bramka zgody na kategorię (Blanket approval requirements)
- **Dlaczego flaga, nie zmiana:** bramkę świadomie ustawił autor szablonu. Kategoria „szersza niż zadanie” jest rozmyta, więc model może zatrzymywać się na drobnych, odwracalnych poprawkach. Węższa forma do rozważenia: „Zmianę plików spoza zakresu zadania (refaktor, przeniesienie modułu, zmiana kontraktu) najpierw uzgadniasz z operatorem; poprawki w plikach zadania robisz bez pytania.” Jeśli coś ma *nigdy* nie przejść bez zgody człowieka, potrzebuje egzekwowania w kodzie (hook, reguła uprawnień), nie tylko zdania w regule.

### 12. Narastające szczegółowe przypadki w reviewerach — flaga, niska pewność

- **Miejsce:** np. `.claude/agents/correctness-reviewer.md:23-24` (strażniki `jq -se …`, „× 12 B”), podobnie inne osie review
- **Wzorzec:** 1d — narastanie łatek
- **Dlaczego flaga:** każda pozycja ma powód i wygląda na wyuczoną z realnych runów, więc nie proponuję usunięć. Warto okresowo testować, czy wąskie pozycje nadal coś łapią (telemetria pipeline'u to pozwala), zamiast tylko dopisywać nowe.

## Wtyczki (tylko raport, bez zmian)

- **figma — `figma-design-to-code/SKILL.md` (21 znaczników MUST/NEVER/ALWAYS w treści), `figma-use/SKILL.md` (10):** gęste wykrzykniki w treści skilla (1a). Opisy „MANDATORY prerequisite” to tekst wyzwalający — tam stanowczość jest dopuszczalna.
- **claude-powerline — `commands/powerline.md:25`:** „IMPORTANT: After running any Bash or Read tool, repeat the key output as text” plus kilka bloków `[!IMPORTANT] … You MUST run …` (1a; obejście zwiniętego interfejsu).
- **revenuecat — `revenuecat-paywall-design/SKILL.md`:** 4 znaczniki; reszta skilli spokojna.
- **mobbin, frontend-design, skill-creator:** bez uwag.

## Proponowany diff

Zmiany są tylko propozycją — nic nie zostało zastosowane. Edycje z punktów 1, 3 i 9 (Grupa 2) wymagają Twojego potwierdzenia. Edycja w pliku przodka (punkt 10) działa na wszystkie projekty w `~/Documents/Kodowanie/`. Po zmianach w `.claude/` uruchom nową sesję (instrukcje są buforowane w sesji).

### Hunk 1 — sprzeczność `cat package.json` (znalezisko 1)

```diff
--- a/.claude/agents/framework-docs-researcher.md
+++ b/.claude/agents/framework-docs-researcher.md
@@ -56 +56 @@
-   - Use `npm ls <package_name>` or `cat package.json` to check installed package versions
+   - Read `package.json` (or run `npm ls <package_name>`) to check installed package versions
@@ -81 +81 @@
-   - Use `cat package.json` or `npm ls` to find package versions
+   - Read `package.json` or run `npm ls` to find package versions
```

### Hunk 2 — bloki `<examples>` (znalezisko 2)

Usuń w całości blok od `<examples>` do `</examples>` włącznie (oraz pustą linię po nim) w każdym z plików:

```diff
--- a/.claude/agents/best-practices-researcher.md        @@ -8,15 +7,0 @@   (linie 8-22)
--- a/.claude/agents/framework-docs-researcher.md        @@ -8,15 +7,0 @@   (linie 8-22)
--- a/.claude/agents/spec-flow-analyzer.md               @@ -8,21 +7,0 @@   (linie 8-28)
--- a/.claude/agents/repo-research-analyst.md            @@ -8,27 +7,0 @@   (linie 8-34)
--- a/.claude/agents/learnings-researcher.md             @@ -8,21 +7,0 @@   (linie 8-28)
--- a/.claude/agents/web-research-specialist.md          @@ -9,21 +8,0 @@   (linie 9-29)
-<examples>
-<example>
-…
-</example>
-</examples>
-
```

### Hunk 3 — warunek datowy Supabase (znalezisko 3)

```diff
--- a/.claude/skills/supabase-dev-guidelines/SKILL.md
+++ b/.claude/skills/supabase-dev-guidelines/SKILL.md
@@ -29 +29 @@
-- [ ] `GRANT` w tej samej migracji dla ról Data API, które czytają albo piszą tabelę (zwykle `authenticated`, `anon` tylko świadomie): od 2026-05-30 nowe projekty Supabase, a od 2026-10-30 nowe tabele także w istniejących projektach nie są wystawiane automatycznie — bez `GRANT` klient dostaje 403 mimo poprawnego RLS (Supabase changelog #45329)
+- [ ] `GRANT` w tej samej migracji dla ról Data API, które czytają albo piszą tabelę (zwykle `authenticated`, `anon` tylko świadomie): Supabase nie wystawia nowych tabel automatycznie, także w istniejących projektach — bez `GRANT` klient dostaje 403 mimo poprawnego RLS (Supabase changelog #45329)
```

### Hunk 4 — „już” (znalezisko 4)

```diff
--- a/.claude/rules/coding-rules.md
+++ b/.claude/rules/coding-rules.md
@@ -104 +104 @@
-… — Supabase nie wystawia już nowych obiektów automatycznie, a bez `GRANT` klient dostaje 403 mimo poprawnego RLS.
+… — Supabase nie wystawia nowych obiektów automatycznie, a bez `GRANT` klient dostaje 403 mimo poprawnego RLS.
```

### Hunk 5 — lustrzana lista „NIE RÓB” (znalezisko 5)

```diff
--- a/.claude/agents/learnings-researcher.md
+++ b/.claude/agents/learnings-researcher.md
@@ -235,11 +235,4 @@
 - Wyciągaj aktionowalne wnioski, nie streszczenia
-
-**NIE RÓB:**
-- Nie czytaj frontmatter WSZYSTKICH plików — pre-filtruj Grepem, potem czytaj shortlistę
-- Nie czytaj pełnej treści każdego kandydata — tylko tych po ocenie trafności
-- Nie uruchamiaj wyszukiwań sekwencyjnie, gdy mogą być równoległe
-- Nie używaj tylko dokładnych dopasowań (dołącz synonimy); nie pomijaj `title:`; nie procceduj z >25 kandydatami bez zawężenia
-- Nie zwracaj surowej treści dokumentów zamiast destylacji
-- Nie dołączaj każdego stycznego dopasowania — 1-2 sąsiednie z zastrzeżeniem OK; długi ogon słabych = szum
-- **Nie odrzucaj kandydata za brak pól wiedzy** — starsze wpisy ich nie mają; dopasuj je po `title`, `tags` i treści
-- Nie zakładaj, że `docs/solutions/patterns/critical-patterns.md` istnieje — czytaj tylko gdy obecny
+- Do wyniku bierzesz trafne wnioski i najwyżej 1-2 sąsiednie z zastrzeżeniem; długi ogon słabych dopasowań to szum
+- Kandydata bez pól wiedzy dopasowujesz po `title`, `tags` i treści — starsze wpisy tych pól nie mają
+- `docs/solutions/patterns/critical-patterns.md` czytasz tylko, gdy istnieje
```

### Hunk 6 — liczbowy limit digestu (znalezisko 6)

```diff
--- a/.claude/agents/web-research-specialist.md
+++ b/.claude/agents/web-research-specialist.md
@@ -122 +122 @@
-**Budżet tokenów:** Ten digest jest niesiony w oknie kontekstu wywołującego obok innego researchu. Celuj w ~500 tokenów dla ubogich wyników, ~1000 dla typowych, maks. ~1500 nawet dla bogatych. Kompresuj przez zacieśnianie streszczeń, nie przez wyrzucanie wyników.
+**Długość:** Ten digest jest niesiony w oknie kontekstu wywołującego obok innego researchu, więc ma tyle treści, ile wnoszą wyniki — ubogi temat to krótki digest. Kompresuj przez zacieśnianie streszczeń, nie przez wyrzucanie wyników.
```

### Hunk 7 — „Remember: You are the bridge” (znalezisko 7)

```diff
--- a/.claude/agents/framework-docs-researcher.md
+++ b/.claude/agents/framework-docs-researcher.md
@@ -114,2 +113,0 @@
-
-Remember: You are the bridge between complex documentation and practical implementation. Your goal is to provide developers with exactly what they need to implement features correctly and efficiently, following established best practices for their specific framework versions.
```

### Hunk 8 — sekcja GitHub issues (znalezisko 8)

```diff
--- a/.claude/agents/best-practices-researcher.md
+++ b/.claude/agents/best-practices-researcher.md
@@ -107,9 +106,0 @@
-## Special Cases
-
-For GitHub issue best practices specifically, you will research:
-- Issue templates and their structure
-- Labeling conventions and categorization
-- Writing clear titles and descriptions
-- Providing reproducible examples
-- Community engagement practices
-
```

### Hunk 9 — identyfikatory incydentów (znalezisko 9)

```diff
--- a/.claude/skills/coderabbit-setup/SKILL.md
+++ b/.claude/skills/coderabbit-setup/SKILL.md
@@ -52 +52 @@
-     kandydatów do `path_filters` (piszemy_wirale PR #7: 26 z 27 wątków tury 1 dotyczyło notatek w `dev/`),
+     kandydatów do `path_filters` (bez filtra bot potrafi poświęcić prawie całą pierwszą turę notatkom zamiast kodowi),
@@ -81 +81 @@
-   z configiem pada na `format:check` (aa-exam PR #52). Projekt bez Prettiera: pomiń krok.
+   z configiem pada na `format:check`. Projekt bez Prettiera: pomiń krok.

--- a/.claude/skills/dev-pr/SKILL.md
+++ b/.claude/skills/dev-pr/SKILL.md
@@ -95,2 +95,2 @@
-`gh pr view` i wynik zadania w tle, i nie pisz operatorowi „nic nie trafiło na GitHub” bez tego sprawdzenia (vibersi PR #24:
-pierwszy `start` utworzył PR po przerwaniu, drugi go tylko znalazł).
+`gh pr view` i wynik zadania w tle, i nie pisz operatorowi „nic nie trafiło na GitHub” bez tego sprawdzenia (przerwany
+`start` potrafi utworzyć PR już po przerwaniu, a drugi go tylko znajduje).
@@ -328 +328 @@
-  (vibersi PR #24: bot odrzucił poprawkę 4 min po swojej recenzji, bramka sprawdzała stan kilkanaście sekund później).
+  (bot potrafi odrzucić poprawkę kilka minut po swojej recenzji, a bramka sprawdza stan po kilkunastu sekundach).

--- a/.claude/skills/sync-template/SKILL.md
+++ b/.claude/skills/sync-template/SKILL.md
@@ -133,2 +133,2 @@
-Zmiany z synca idą na gałąź główną własnym PR-em, bez czekania na recenzję bota. W aa-exam (PR #52) i dashboardzie (PR #127)
-PR z samą maszynerią przeszedł pełny proces: bot pominął filtrami 146 ze 147 plików albo nie zgłosił żadnej uwagi.
+Zmiany z synca idą na gałąź główną własnym PR-em, bez czekania na recenzję bota: PR z samą maszynerią bot prawie w całości
+pomija filtrami albo nie zgłasza do niego uwag.

--- a/.claude/skills/dev-plan/SKILL.md
+++ b/.claude/skills/dev-plan/SKILL.md
@@ -358 +358 @@
-… Instrukcje i skille są buforowane w sesji, więc agenci runu działaliby według starej wersji (dashboard E2: sesja planowania zmieniła `.claude/agents/feature-tester-e2e.md`, a handoff mówił „autopilot w tej sesji”). Skrypt tego nie wykrywa — oceniasz to po przebiegu sesji.
+… Instrukcje i skille są buforowane w sesji, więc agenci runu działaliby według starej wersji. Skrypt tego nie wykrywa — oceniasz to po przebiegu sesji.
@@ -360 +360 @@
-Start to osobna wiadomość z samym poleceniem startu. Wiadomość, która uruchamia workflow, dostaje dosłownie każdy agent runu jako głos użytkownika (dashboard, run `wf_a495d97e-47b`: warunek „jeśli próbny zrzut padnie, zatrzymaj się” z wiadomości startowej dostało 166 agentów, a testerzy faz 7–11 przerwali E2E po pierwszej nieudanej próbie).
+Start to osobna wiadomość z samym poleceniem startu. Wiadomość, która uruchamia workflow, dostaje dosłownie każdy agent runu jako głos użytkownika: warunek w rodzaju „jeśli próbny zrzut padnie, zatrzymaj się” dostają wszyscy agenci runu, a testerzy kolejnych faz przerywają przez niego E2E po pierwszej nieudanej próbie.
```

### Hunk 10 — blok claude-mem w pliku przodka (znalezisko 10) ⚠️ wszystkie projekty w `~/Documents/Kodowanie/`

```diff
--- a/Users/kacper_trzepiecinski/Documents/Kodowanie/CLAUDE.md
+++ b/Users/kacper_trzepiecinski/Documents/Kodowanie/CLAUDE.md
@@ -1,14 +0,0 @@
-<claude-mem-context>
-# Recent Activity
-
-<!-- This section is auto-generated by claude-mem. Edit content outside the tags. -->
-
-### Feb 9, 2026
-
-| ID | Time | T | Title | Read |
-|----|------|---|-------|------|
-| #19841 | 4:49 PM | 🟣 | Project Restructuring Completed Successfully | ~517 |
-| #19831 | 4:47 PM | ✅ | Project Restructuring Successfully Completed | ~365 |
-| #19810 | 4:01 PM | 🔵 | Detailed Project Root Structure Analysis | ~297 |
-| #19809 | " | 🔵 | Project Structure Investigation | ~256 |
-</claude-mem-context>
```

## Sprawdzenie po zmianach

- Punkty 2, 5–8 (agenci-researcherzy): uruchom każdego agenta na jednym-dwóch realnych zadaniach z niedawnych planów przed i po zmianie i porównaj raporty — oczekiwany efekt to ten sam wynik przy mniejszym koszcie.
- Punkty 3, 4, 9: wystarczy przeczytać zmienione zdania; fakt o Supabase potwierdź w ich changelogu.
- Sprawdzone w ramach audytu: testy szablonu dopasowują treść skilli dosłownie (`.claude/scripts/plan/__tests__/skill-dev-plan.test.mjs:133` i `:156-158`, `.claude/skills/coderabbit-setup/__tests__/generator.test.mjs:96`). Proponowane hunki zostawiają wszystkie dopasowywane fragmenty („Start to osobna wiadomość z samym poleceniem startu. Wiadomość, która uruchamia workflow, dostaje dosłownie każdy agent runu”, „Instrukcje i skille są buforowane w sesji”, „format:check”). Identyfikatory incydentów zostają w komentarzach kodu i testów, gdzie są na miejscu. Po zastosowaniu zmian i tak uruchom testy szablonu (audyt ich nie uruchamiał).
