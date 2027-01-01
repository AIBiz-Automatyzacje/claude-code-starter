---
name: dev-pr
description: "Obsługa pull requesta od wysłania do merge'a: tworzy PR, czeka na recenzję bota, klasyfikuje uwagi wg wpływu na projekt, prowadzi tury poprawek i domyka je compoundem do bazy wiedzy. Bot recenzji jest opcjonalny: z `--bez-bota` skill prowadzi PR do merge'a bez niego. Używaj po `/dev-docs-complete`, gdy zadanie jest gotowe do wysłania, oraz gdy bot zostawił komentarze do obsłużenia."
argument-hint: "[liczba tur 1–3 — bez niej tryb interaktywny] [--bez-merge] [--bez-push] [--review | --bez-review] [--czesc N] [--bez-bota] | --claude-md <zadanie>"
---

# `/dev-pr` — od pull requesta do merge'a

Skill prowadzi zadanie od `/dev-docs-complete` do merge'a: wysłanie PR, tury poprawek po uwagach bota
i compound, który zamienia te uwagi we wpisy bazy wiedzy — bez niego te same klasy błędów wracają
w kolejnym pull requeście.

**Podział ról:** mechanika żyje w `.claude/workflows/dev-pr-wf.js` (bramki liczone w JS, `gh`, czekanie na bota, naprawy,
odpowiedzi w wątkach). Ty prowadzisz rozmowę i pytasz operatora. Licznik tur i decyzje o wątkach żyją na PR-ze
(commity `fix(pr): tura N`, znaczniki w odpowiedziach), więc nowa sesja może wznowić pracę. Nie wykonuj mechaniki ręcznie — wołaj
workflow etapami. Odcinek, w którym operator o nic nie jest pytany (tury trybu autonomicznego), idzie jednym wywołaniem etapu
`tury`: każde osobne wywołanie etapu to kolejna tura sesji z całą rozmową w kontekście.

## Miejsce w pipeline

```
/dev-docs-complete → /dev-pr → merge → CLAUDE.md uzgodniony
```

## Ograniczenie, o którym musisz powiedzieć operatorowi

**Bot odpowiada nieprzewidywalnie.** W zebranych danych pull request otwarty o 22:13 dostał tury
poprawek dopiero następnego dnia o 08:58. Czekanie na bota biegnie w sesji (w wywołaniu workflowu, a w trybie interaktywnym
w `Monitor`), więc **tryb autonomiczny ma sens wyłącznie w sesji, którą operator zostawia otwartą**. Powiedz to wprost przy starcie trybu
autonomicznego — jednym zdaniem, nie akapitem.

**Bot ma limit recenzji na godzinę** i do pominiętego commita sam nie wraca. Za zgodą operatora (krok 1, „Stałe odpowiedzi operatora”)
sesja odczekuje limit i sama prosi bota o recenzję.

Jeśli limit czasu minie bez recenzji, kończysz raportem „bot nie odpowiedział" i **nie ruszasz kodu**.

## Tryby

| Wywołanie | Zachowanie |
|---|---|
| `/dev-pr` | **Interaktywny.** Po każdej klasyfikacji operator wybiera przez `AskUserQuestion` (multiSelect), co naprawiamy w tej turze. Merge zawsze zostaje jego decyzją. |
| `/dev-pr 3` | **Autonomiczny, do 3 tur.** Sam wybierasz wg rubryki. Po wyczerpaniu tur albo po czystej turze przechodzisz do bramki merge'a. Krótkie review zmian po archiwizacji (krok 1) uruchamiasz sam, bez pytania, gdy po archiwizacji są pliki kodu w tej części. |
| `/dev-pr 3 --bez-merge` | Jak wyżej, ale merge'a nie robisz sam: przy zielonej bramce merge'a kończysz **jednym pytaniem o merge**, bez zielonej bramki raportem. Tę komendę podają raporty i handoffy pipeline'u: tury idą same, a merge, czyli często deploy, zostaje decyzją operatora. |
| `--review` / `--bez-review` (z każdym trybem) | Odpowiedź z góry na pytanie o krótkie review zmian po archiwizacji (krok 1): `--review` = krótkie review, potem PR; `--bez-review` = PR bez review. |
| `/dev-pr --czesc N` (z trybem jak wyżej) | **Część N PR wieloczęściowego** — zadanie ma w podsumowaniu sekcję „Części PR” (archiwizacja: więcej niż 150 plików do recenzji bota). Części wysyłasz po kolei; każda przechodzi pełny cykl do merge'a. |
| `--bez-push` (z każdym trybem) | Etapy `compound` i `claude-md` commitują lokalnie i nie wypychają głównej: w projekcie, gdzie push na główną to deploy, push zostaje operatorowi. |
| `--bez-bota` (z każdym trybem) | **Projekt bez bota recenzji** (CodeRabbit jest opcjonalny): PR, CI, krótkie review zmian po archiwizacji i merge, bez czekania na bota i bez tur. Przebieg w sekcji „Tryb bez bota”. |
| `/dev-pr --claude-md <zadanie>` | Tylko krok „uzgodnij CLAUDE.md” dla zmergowanego zadania (np. po STOP-ie bootstrapu autopilota). |

**Sufit: 3 tury** w każdym trybie (`/dev-pr 5` = 3). Workflow nie wystartuje czwartej tury napraw. Turę liczy commit
`fix(pr): tura N`: tura z samymi odpowiedziami w wątkach, bez commita, nie zużywa sufitu, a następny `zbierz` zwraca ten sam numer tury. Wyczerpany limit = domknięcie,
nawet gdy zostały otwarte wątki. Nie proponuj „jeszcze jednej tury" — zaraportuj, co zostało, i oddaj decyzję operatorowi.
Wątki otwarte po suficie i wątki odłożone „do części N+1” przekazujesz etapowi `compound` w `odlozone` — trafiają do
`known-issues.md` zadania z linkiem wątku, a start kolejnej części zbiera nierozwiązane wątki PR poprzednich części.

## Tryb bez bota

CodeRabbit jest opcjonalny: zmienia tylko to, kto recenzuje PR jako pierwszy. Projekt bez niego domyka PR tym trybem.

**Włącza go operator, nigdy Ty.** Przed krokiem 1 w każdym wywołaniu uruchamiasz `node .claude/scripts/pr/tryb-recenzji.mjs`.
Tryb bez bota obowiązuje, gdy skrypt zwraca `recenzjaPr: "bez-bota"`, gdy komenda `/dev-pr` wpisana przez operatora niesie
`--bez-bota` albo gdy operator odpowiedział „Projekt bez bota recenzji” na pytanie o config (krok 1). Wtedy przed krokiem 1 czytasz
`.claude/skills/dev-pr/references/bez-bota.md` i prowadzisz PR według niego: bez czekania na bota, bez tur i z własnymi
warunkami merge'a. Brak `.coderabbit.yaml` ani brak check-runu bota po pushu nie dowodzą, że bota nie ma. Pole `blad` w wyniku
skryptu pokazujesz operatorowi i idziesz trybem z botem.

## Przebieg

Ustal `zadanie` (nazwa folderu w `docs/completed/` lub `docs/active/` — z argumentu, z nazwy gałęzi
`feature/<nazwa>` albo `feature/<nazwa>-czN`, albo zapytaj), `tury` (liczba z argumentu, najwyżej 3, brak = tryb interaktywny),
`bezMerge`, `czesc` (liczba z `--czesc`; brak = zadanie jednym PR) i odpowiedź o review (`--review` albo `--bez-review`; brak = wg trybu, krok 1).
`--claude-md <zadanie>` → od razu krok „Uzgodnienie CLAUDE.md” z punktu 6, bez kroków 1–5.

Każde zatrzymanie na operatorze zadajesz narzędziem `AskUserQuestion` z nagłówkiem (`header`) z listy: Decyzja, Wygląd, Urządzenie,
Poczta, Hasło, Konsola, Produkcja, Płatność, PR, Inne. Prośbę o wykonanie kroku ręcznego też zadajesz tym narzędziem,
z odpowiedziami „Zrobione”, „Nie udało się” i „Odłóż”; opis tego, co widać, operator wpisuje przez „Other”. Z nagłówka i znaczników
czasu raport telemetrii liczy, ile razy i na jak długo sesja czekała na człowieka.
W tym skillu pytania o wysłanie, review, tury i merge mają nagłówek PR, a pytanie o to, co zrobić z konkretnym wątkiem, Decyzja.
„Odłóż” przy kroku ręcznym znaczy tyle co „Jeszcze nie”: kończysz raportem.

**Celowe usterki.** Na starcie uruchom `node .claude/scripts/smoke/otwarte.mjs --zadanie <zadanie>` i przeczytaj pole `usterki`.
Niepuste oznacza, że pomiar pominięć zostawił w plikach projektu celowo wprowadzone usterki: wykonaj polecenie z pola
`usterki.cofnij`, zanim zrobisz cokolwiek innego, i powiedz o tym operatorowi jednym zdaniem. Plików z pola `usterki.pliki`
nie commitujesz przed cofnięciem. Potem czytasz pole jeszcze raz, aż będzie `null`: `komunikat` z polecenia mówi, co zostało
(zacommitować cofnięcie, poprawić inną gałąź), a `blad`, które linie cofnąć ręcznie. Opcję `--zamknij` dodajesz tylko po decyzji
operatora. Dopóki pole nie jest `null`, niczego nie wysyłasz. Pole `usterkiBlad` pokaż operatorowi i zapytaj, czy wysyłać: strażnik
nie mógł sprawdzić.

**Wznowienie.** Tryb autonomiczny: etapu `stan` nie wołasz, bo pętla `tury` (kroki 2–5) sama czyta stan PR, a przy wyczerpanym
suficie kończy na bramce merge'a. Tryb interaktywny: gdy PR gałęzi już istnieje (`gh pr view --json number`), przed krokiem 1 wołasz etap `stan` i pokazujesz jego wynik: tury,
wątki otwarte, rozstrzygnięte i czekające na bota, recenzję czubka. `tura` = `tury` + 1. `sufit: true` → od razu krok 6, bez nowej tury
napraw. Przy tabeli części bierzesz `--czesc`, którego PR jest otwarty. Gdy kontekst sesji się kończy, kończysz raportem z gotowym
poleceniem dla nowej sesji (`/dev-pr 3 --bez-merge --czesc N`, przy jednym PR `/dev-pr 3 --bez-merge`; stan: `etap stan`), zamiast prowadzić merge ręcznie.
Przerwanie sesji (Esc, zmiana modelu) nie zatrzymuje etapu, który już działa w tle: zanim uruchomisz go drugi raz, sprawdź
`gh pr view` i wynik zadania w tle, i nie pisz operatorowi „nic nie trafiło na GitHub” bez tego sprawdzenia (przerwany
`start` potrafi utworzyć PR już po przerwaniu, a drugi go tylko znajduje).
Powrót tą komendą do PR bez otwartych wątków (np. po odpowiedzi „Jeszcze nie” albo po zielonym CI) przechodzi kroki 2–3 bez
tury napraw i dochodzi do kroku 6: przy zielonej bramce kończy się tym samym pytaniem o merge.

### 1. Start — bramka wejścia i pull request

**Czyste drzewo.** Krok 1 zaczynasz od `git status --porcelain`, w każdym trybie i także wtedy, gdy pytanie o wysłanie
pomijasz: etap `start` przełącza gałęzie i przy brudnym drzewie kończy STOP-em, przy części dopiero po pomiarze rozmiaru.
Niepusty wynik → pokazujesz pliki i pytasz przez `AskUserQuestion`: „Commit wskazanych plików” (pierwsza opcja, z listą
ścieżek) albo „Jeszcze nie” (koniec bez etapu `start`). Commit robisz jawnymi ścieżkami i tylko plików z pytania. Plik
smoke'u i dokumenty zadania commitujesz na `feature/<zadanie>`, nie na `feature/<zadanie>-czN`: plik smoke'u leży na gałęzi
zadania, a jej commity po cięciu jadą z ostatnią częścią. Stasha nie używasz: `start` przełącza gałęzie i nikt go potem
nie zdejmie. Po commicie sprawdzasz drzewo jeszcze raz; czyste → dalsza część kroku 1, do pytania o wysłanie.

**Smoke przed PR.** Na czystym drzewie: `node .claude/scripts/smoke/otwarte.mjs --zadanie <zadanie>`. Otwarte pozycje smoke'u
to `smoke.otwarte − smoke.poDeployu − smoke.przedMergem` (pozycje z dopiskiem „(po deployu)” czekają na wdrożenie, a o te z dopiskiem
„(przed merge'em)” pytasz w kroku 6, przed samym merge'em). Liczba większa od
zera → przed pytaniem o zgodę podajesz ją i pytasz, czy wysyłać mimo to. To miękka bramka: decyduje operator. `smoke: null`
(zadanie bez pliku smoke'u) → bez pytania; `ok: false` albo nieczytelny wynik → podajesz błąd i pytasz jak przy otwartych pozycjach.

**Zmiany po archiwizacji.** Najpierw `node .claude/scripts/pr/po-archiwum.mjs --zadanie <zadanie>` (z `--czesc N` przy części).
Skrypt wylicza commity `<archiwum>..feature/<zadanie>` bez tematów pipeline'u, czyli zmiany ze smoke'u operatora, których
żaden reviewer fazy nie widział. Poprawki po decyzjach, które sesja `/dev-smoke` już pokazała dwóm reviewerom
(pusty commit-znacznik z liniami `Sprawdzone: <sha>`), skrypt pomija i podaje w polu `sprawdzone`. `wTejCzesci: true` i niepuste `plikiKodu` (pliki poza `docs/` i `.claude/`) → krótkie
review wg akapitów „Zgoda na wysłanie” i „Review bez pytania” niżej. `archiwum: null`, puste `plikiKodu` albo `wTejCzesci: false` → bez pytania o review
i bez review, także z `--review` (commity po archiwum jadą w ostatniej części). PR gałęzi już istnieje (`gh pr view --json number` zwraca numer) → oba pytania
pomijasz i krótkiego review nie uruchamiasz: zmiany są już na zewnątrz, a bot je recenzuje. Kod wyjścia skryptu 3 (`wyjatek`) → podaj operatorowi błąd
i zapytaj o review w każdym trybie, chyba że komenda niesie `--bez-review`.

**P3 z realnym scenariuszem.** P3 osi correctness i security wracały od bota jako P2 (vibersi: co najmniej jeden na etap).
Przed pytaniem o zgodę: `git show feature/<zadanie>:docs/completed/<zadanie>/known-issues.md | grep -E '^- 🟡 \[P3/(correctness|security)\]'`
— przy `--czesc N` tylko sekcje `## P3 faza K` dla faz tej części (kolumna „Fazy” tabeli „Części PR”) oraz, przy części
ostatniej, sekcja `## P3 po archiwizacji`; bez części wszystkie.
Niepusta lista (N pozycji) → pytanie o zgodę dostaje opcję „Naprawić przed PR (N)” z listą (plik:linia, oś, opis).
Wybór → poprawka z testem dla wybranych pozycji, commit jawnymi ścieżkami, linia przeniesiona do sekcji `## Zamkniete`,
potem krok zgody od nowa. Bez wyboru operatora niczego nie naprawiasz — P3 idą do opisu PR jak dotąd.

**Otwarte wątki poprzednich części.** `--czesc N` > 1: przed pytaniem o zgodę pobierz PR części 1..N−1
(`gh pr list --state merged --head feature/<zadanie>-czK --json number,url`) i ich wątki zapytaniem GraphQL `reviewThreads`
(jak w bloku gh workflowu), tylko isResolved:false. Wypisz je w pytaniu o zgodę (PR, plik:linia, zarzut, link) — operator
decyduje, czy naprawić je przed wysłaniem części. Etap `start` dopisuje je też do opisu PR (`otwarteWatkiPoprzednich`).

**Klasy błędów z poprzednich części.** `--czesc N` > 1 i PR tej części jeszcze nie istnieje:
`node .claude/scripts/pr/klasy-czesci.mjs --zadanie <zadanie> --czesc N`. Kod tej części powstał, zanim bot zrecenzował poprzednie,
więc ich reguł nikt w nim nie sprawdzał. `sprawdz: true` → przed pytaniem o zgodę jedno wywołanie `Agent` z typem
`correctness-reviewer` i poleceniem: „Część N zadania <zadanie>, zakres `git diff <zakres> -- <plikiKodu>`. Sprawdź tylko poniższe
klasy błędów, które bot PR znalazł w poprzednich częściach: <reguly, po linii: klasa, regula, wpis>. Dla każdej wypisz miejsca,
w których może wystąpić, i zwróć finding P1/P2/P3 tylko tam, gdzie kod ją łamie: plik:linia, scenariusz błędu, poprawka. Bez zmian
w plikach.” Wynik obsługujesz jak findingi krótkiego review niżej. `sprawdz: false` → bez wywołania. Kod wyjścia 3 → podaj `wyjatek`
jednym zdaniem i idź dalej.

**Stałe odpowiedzi operatora.** Uruchom `node .claude/scripts/pr/tryb-recenzji.mjs --zadanie <zadanie>`. Puste (`null`) pole
`prosbyDoBota` albo `stronaPoWdrozeniu` = operator jeszcze nie odpowiedział: pytasz go teraz, jednym wywołaniem `AskUserQuestion`
razem z pytaniem o wysłanie (gdy zgoda na wysłanie już jest, samymi tymi pytaniami), z nagłówkiem PR:

- `prosbyDoBota: null`, projekt z botem → „Bot ma limit recenzji na godzinę. Gdy go wyczerpie, mam odczekać i sam poprosić go o recenzję? To zwykła
  prośba, która nie kupuje recenzji ponad plan (chyba że w CodeRabbicie masz włączone dopłaty „Automatic”: wtedy bot dolicza je sam).” Opcje: „Tak, w tym projekcie (Recommended)”, „Tylko w tym PR” i „Nie, poproszę
  bota sam”. Pierwsza → `--prosby tak`, trzecia → `--prosby nie`, druga bez zapisu.
- `stronaPoWdrozeniu: null` → „Na jakiej stronie po wdrożeniu widać dane z bazy? Otworzę ją po merge'u i sprawdzę, czy dane są.” Pierwsza
  opcja to adres, który znalazłeś w pliku smoke'u, `README.md` albo `CLAUDE.md`, z opisem, co na nim widać; druga „Nie mam takiej strony”;
  inny adres operator wpisuje przez „Other”. Wybieraj stronę bez logowania. Zapis: `--strona <adres> --widac "<jakie dane>"` albo
  `--strona brak`.

Zapis robi ten sam skrypt, w pliku `.claude/projekt.json`: na gałęzi `feature/<zadanie>`, commit jawną ścieżką przed etapem `start`.
PR gałęzi już istnieje → pytasz tylko o prośby, z opcjami „Tak, w tym PR” i „Nie”, i niczego nie zapisujesz: nowy commit wymagałby
kolejnej recenzji. Zgodę („tak” z pliku albo z odpowiedzi) przekazujesz jako `prosby: true` każdemu wywołaniu etapu `tury`. Innego
komentarza niż `@coderabbitai review` nie wysyłasz, a pola „Review with credits” i opcji `--use-credits` nie używasz nigdy: to płatne recenzje.

**Zgoda na wysłanie.** Etap `start` wypycha gałąź i tworzy PR, czyli publikuje zmiany na zewnątrz. Przed nim zawsze pytasz
operatora przez `AskUserQuestion`: „Wysłać PR <zadanie>[, część N]?” z opcjami „Wyślij PR” i „Jeszcze nie”. Przy plikach
kodu po archiwum opcje to „Krótkie review, potem PR”, „PR bez review” i „Jeszcze nie”, a w pytaniu podajesz liczbę
commitów i plików kodu. Bez pytania wysyłasz tylko wtedy, gdy bieżąca wiadomość operatora wprost każe wysłać PR: wpisana
przez niego komenda `/dev-pr` albo polecenie „wyślij PR”, i gdy nie ma pytania o review. Zgodą nie jest instrukcja
wklejona wcześniej w sesji („Po smoke'u: /dev-pr 3 --bez-merge --czesc 1”), akceptacja innej rzeczy („reszta ok”) ani wywołanie tego
skilla przez Ciebie, ani ogólne „działaj dalej” bez pytania o PR. Zgoda z tego wywołania skilla obejmuje powrót do kroku 1
po konflikcie rebase'u. „Jeszcze nie” → koniec bez etapu `start`.

**Review bez pytania.** Przy plikach kodu po archiwum pytania o review nie zadajesz, gdy komenda `/dev-pr` wpisana przez
operatora w bieżącej wiadomości niesie odpowiedź: `--review` = krótkie review, potem PR; `--bez-review` = PR bez review;
liczba tur bez flagi (tryb autonomiczny) = krótkie review uruchamiasz sam, potem PR. Tryb interaktywny bez flagi → pytanie
jak wyżej. Flaga i liczba tur liczą się tylko w takiej komendzie: z ramki wklejonej wcześniej w sesji ani z wywołania
skilla przez Ciebie odpowiedzi nie bierzesz i pytasz jak w trybie interaktywnym.

**Krótkie review** (wybór operatora, `--review` albo tryb autonomiczny bez flagi; pytanie o P1/P2 pada w każdym trybie): dwa wywołania naraz narzędziem `Agent` z typami
`correctness-reviewer` i `security-sentinel`, każde z poleceniem: „Review commitów po archiwizacji zadania <zadanie>: `git show <sha> -- <plikiKodu>`
dla każdego commitu z `commity` (sha i tematy). Reguły z przeoczeń do sprawdzenia: <wynik `node .claude/scripts/przeoczenia/przeoczenia.mjs
dobierz --baza <archiwum> --czubek feature/<zadanie> --os <correctness albo security>`>. Zwróć findingi P1/P2/P3 z plik:linia, scenariuszem
błędu i poprawką; bez zmian w plikach.” Pokaż findingi. P1/P2 → `AskUserQuestion`: „Naprawiam przed PR” (poprawka z testem,
commit jawnymi ścieżkami, potem krok zgody od nowa) albo „PR z findingami w opisie” (wpisz je operatorowi do raportu). Bez
P1/P2 → etap `start`. P3 (i findingi zostawione przy „PR z findingami w opisie”) dopisujesz do
`docs/completed/<zadanie>/known-issues.md` (brak pliku = utwórz z nagłówkiem `# Known issues — <zadanie>`), po linii na finding:
`- 🟡 [P3/<oś>] <plik:linia> — <opis> (krótkie review po archiwizacji)`, oś = `correctness` albo `security` (reviewer,
który go zgłosił), w sekcji `## P3 po archiwizacji` (brak = utwórz przed `## Zamkniete`); commit tego pliku jawną ścieżką przed etapem `start`. Opis PR bierze je
z known-issues, a etap 6 widzi je w archiwum zadania.

```
Workflow({scriptPath: ".claude/workflows/dev-pr-wf.js", args: {etap: "start", zadanie, czesc}})
```

Etap wypycha bieżącą gałąź przed utworzeniem PR (`git push -u`, bez `--force`), gdy na origin jej nie ma albo jest za
lokalną — commity smoke'u i poprawek po archiwizacji trafiają do PR. Origin z commitami, których lokalna gałąź nie ma = STOP.

`czesc` przekazujesz tylko z `--czesc`. Workflow czyta tabelę „Części PR” z podsumowania na gałęzi `feature/<zadanie>`
i przygotowuje gałąź części: część nieostatnia = gałąź `feature/<zadanie>-czN` od commitu cięcia (od części 2 jej commity
idą rebase'em na `origin/main`), część ostatnia = `git rebase --onto origin/main <cięcie>` gałęzi zadania, typecheck i testy,
`git push --force-with-lease`. Część N > 1 startuje dopiero po merge'u części N−1. Wynik `OK` niesie `czesc` i `czesci` —
przekazujesz je **w każdym** kolejnym etapie (`tury`, `zbierz`, `napraw`, `merge`, `compound`, `claude-md`).

`status: "STOP"` z polem `niewypchnieteGlowna`, `konfigBota` albo `rozmiar`, `status: "KONFLIKT"` (rebase części) albo zadanie
z tabelą „Części PR” wywołane bez `--czesc` → czytasz `.claude/skills/dev-pr/references/start-stop.md` i idziesz według niego:
każdy z tych przypadków ma tam swoje pytanie do operatora. Konfliktu nie rozwiązujesz i niczego nie wysyłasz bez tej decyzji.

Wyjątek: `KONFLIKT` z `tylkoDokumenty: true` (konflikt tylko w plikach `docs/*.md`) rozwiązujesz sam, według tego samego pliku.

`status: "STOP"` → wypisz `powod` i **zakończ**. Nie obchodź bramki: po STOP-ie nie commituj zmian na własną rękę, nie
przełączaj gałęzi, nie twórz PR z gałęzi głównej. Brudne drzewo ma drogę przed startem (akapit „Czyste drzewo”): commit
plików pokazanych operatorowi, za jego zgodą. Po STOP-ie z tego powodu operator wraca `/dev-pr 3 --bez-merge` (z `--czesc N` przy części) i przechodzi ją od początku.

`status: "OK"` → powiedz jednym zdaniem, czy PR został utworzony, czy już istniał, i podaj URL. Niepuste `niesprawdzone`
(commity z kodem bez linii `Sprawdzono:` z wynikiem) wypisz pod spodem, po linii na commit, i powtórz w raporcie końcowym:
operator wie wtedy, którego kodu nic nie sprawdziło. To informacja, nie bramka: PR idzie dalej. Tak samo wypisz niepuste `uwagaFormatu`.

### 2–5. Tury — od recenzji bota do bramki merge'a

**Tryb autonomiczny** (liczba tur w komendzie): cały odcinek idzie jednym wywołaniem. Workflow sam czeka na recenzję bota,
zbiera i klasyfikuje wątki, naprawia `napraw` i `napraw-szerzej`, odpowiada w wątkach `odrzuć`, czeka na recenzję przyrostową
i powtarza to do limitu tur, a na końcu liczy bramkę merge'a. Wątek `do-operatora` **zatrzymuje tury** i trafia do raportu —
nie zgaduj decyzji produktowej.

```
Workflow({scriptPath: ".claude/workflows/dev-pr-wf.js", args: {etap: "tury", zadanie, tury, auto, prosby, czesc, czesci}})
```

`tury` = liczba z komendy. `auto: true` tylko bez `--bez-merge`. `limitMin` dodajesz tylko wtedy, gdy operator podał inny limit
czekania na bota niż 20 minut. `prosby: true` tylko za zgodą operatora z kroku 1. Wywołanie trwa tyle, ile bot recenzuje, zwykle
kilkanaście minut na turę, a przy limicie bota do ok. 3 godzin na jeden commit (po turze napraw nowy commit może czekać od nowa): nie przerywasz go,
nie wołasz obok innych etapów i nie odpytujesz PR w tym czasie. Kroków 2–5 nie prowadzisz w tym trybie etapami `zbierz`
i `napraw` ani nie czekasz na bota przez `Monitor`: w telemetrii sesja prowadząca tury etapami kosztowała prawie dwa razy
tyle co workflow, który robił właściwą robotę.

**Pierwszy wiersz** Twojej wiadomości po wyniku to `rekomendacja` 1:1 (MERGUJ / NIE MERGUJ — warunek / CZEKAJ NA BOTA /
KOLEJNA TURA / DECYZJA OPERATORA — liczy ją JS). Pod nim `tabele` (po jednej na turę), liczby z `pozaTura` jednym zdaniem
(`bledyPotwierdzonych` w całości) i wątki `doOperatora`, po wierszu na wątek z `wplywNaProjekt`. `watki` to wszystkie wątki
wszystkich tur: przekazujesz je bez zmian etapowi `compound`.

**CI PR** (pole `ci`) opisujesz przy każdym statusie, zaraz pod rekomendacją. Workflow sam przekazuje listę padłych checków naprawie, także
wtedy, gdy bot nie zrecenzował czubka. `stan: "czerwone"` → wymień każdy check z `padle` (nazwa, padły test z `linie`, link) i co z nim
zrobiono (`naprawy`). `nieruszone` to przyczyny poza kodem z tym, co ma zrobić operator: podajesz je w całości. `w-toku` → napisz, które
checki trwają. `nieznane` → napisz, że stanu CI nie udało się odczytać. Czerwonego CI nigdy nie zostawiasz do odkrycia operatorowi.
`niesprawdzone` (przy każdym stanie, także zielonym) → wypisz każdą pozycję: ta kontrola padła i niczego nie sprawdziła, więc zielony
check o niej nie mówi. Merge'a nie zatrzymuje.

- `status: "OK"` → pole `merge` jest wynikiem bramki merge'a. Idziesz do kroku 6 i czytasz je jak wynik etapu `merge`;
  samego etapu `merge` nie wołasz przed pytaniem operatora drugi raz.
- `status: "BOT"` → bot nie zrecenzował czubka (`bot.stan`: `limit`, `limit-recenzji`, `czeka-na-limit`, `pauza`, `pominieta`, `blad`,
  `pr-zamkniety`, `blad-gh`) albo status bota i recenzja się nie zgadzają. Raport z `powod` i stanem PR, **koniec bez zmian
  w kodzie**. Nie zgaduj, co bot by powiedział. Przy stanach czekania (`limit`, `limit-recenzji`, `czeka-na-limit`, `pauza`,
  `pominieta`, `blad`) rekomendacja brzmi „CZEKAJ NA BOTA”, przy `pr-zamkniety`, `blad-gh` i `blad-odczytu` „NIE MERGUJ”. Obie kończą sesję:
  etapu `tury` drugi raz nie wołasz. Przy `pominieta` samo czekanie nic nie da: operator prosi bota komentarzem `@coderabbitai review`.
  Przy `limit-recenzji` i `czeka-na-limit` podaj `bot.czekajMin`, a przy zgodzie na prośby także `bot.prosby` (ile razy sesja prosiła).
  Operator wraca po resecie limitu (`/dev-pr 3 --bez-merge`, z `--czesc N` przy części). Bez zgody na prośby dopisz, że może też sam
  napisać na PR komentarz `@coderabbitai review`. Przy `pauza` ten sam komentarz wznawia bota. Poza prośbami, które wysyła skrypt
  z `prosby: true`, nie piszesz tego komentarza sam.
- `status: "STOP"` (walidacja FAIL albo plik binarny) → wypisz `powod` i `naprawa`, **zakończ**. Nic nie zostało wypchnięte;
  kolejna tura na zepsutym drzewie tylko pogłębi problem.
- `status: "NIEWYPCHNIETA"` → commit tury nie dotarł na GitHub, więc bot go nie zrecenzuje. Raport „tura <N> niewypchnięta”
  z commitem tury (`rundy`), **koniec bez zmian w kodzie**.
- `status: "BLAD"` → wypisz `powod`. Zanim cokolwiek powtórzysz, sprawdź `git status` i stan PR (etap `stan`): agent mógł
  zostawić zmiany na dysku.

Limit tur z komendy i sufit 3 tur pilnuje workflow. Po ich wyczerpaniu pętla nie robi kolejnej naprawy, tylko kończy na bramce:
uwagi trafiają do raportu i do `odlozone`.

**Decyzja operatora o wątku** („zostaje”, „odkładamy”, „nie naprawiamy”) trafia od razu na PR, żeby nie wracała w kolejnych turach ani w nowej sesji:
`Workflow({scriptPath: ".claude/workflows/dev-pr-wf.js", args: {etap: "decyzja", zadanie, decyzje: [{id, tresc, plik, streszczenie}]}})`. Nie pytaj drugi raz o wątek, który ma zapisaną decyzję.
Uwaga z recenzji ogólnej (`plik` „(recenzja ogolna)”) nie ma wątku: etap zapisuje decyzję komentarzem PR ze znacznikiem, a `zbierz`
zwraca ją potem w `rozstrzygnieteOgolne`, poza turą. Uwagi ogólne z recenzji starszego commitu, których bot nie powtórzył przy
czubku, `zbierz` zwraca w `stareOgolne`: nie wracają do tury ani do pytań, wymieniasz je w raporcie jednym zdaniem (punkt 63).

**Tryb interaktywny** (`/dev-pr` bez liczby tur): operator wybiera wątki po każdej klasyfikacji, więc tury prowadzisz etapami.
Przed krokiem 2 czytasz `.claude/skills/dev-pr/references/tury-interaktywne.md` i idziesz według niego: czekanie na bota,
`zbierz`, pytanie o wybór, `napraw`, aż do kroku 6.

### 6. Domknięcie

**Bramka merge'a** (JS liczy warunki, nie Ty):

```
Workflow({scriptPath: ".claude/workflows/dev-pr-wf.js", args: {etap: "merge", zadanie, auto, turyWykonane, czesc, czesci,
  bezBota, reviewOstatniejTury, przedMergemZrobione, zgodaBezCi}})
```

Pola z drugiego wiersza dodajesz, gdy już obowiązują, i od tej chwili przekazujesz je w **każdym** następnym wywołaniu etapu `merge`, także z `auto: true`:
workflow nie pamięta poprzednich odpowiedzi, więc pominięte pole cofa warunek do niespełnionego. `czesc` i `czesci` tylko przy PR w częściach.

Tryb autonomiczny: pierwszy wynik bramki masz już w polu `merge` wyniku etapu `tury` (`auto` poszło tam z komendy), więc etap
`merge` wołasz dopiero po odpowiedzi operatora albo po krótkim review ostatniej tury.
Pierwsze wywołanie etapu: `auto: true` tylko w trybie autonomicznym **i** bez `--bez-merge`; po odpowiedzi „Merguj” na pytanie
przy `GOTOWY-DO-MERGE` etap idzie drugi raz z `auto: true`. `turyWykonane` = liczba tur z etapu `zbierz` (workflow bierze liczbę z commitów PR, gdy stan PR jest czytelny).
Merge wykonuje się wyłącznie przy `rekomendacja: "MERGUJ"`: `mergeable = MERGEABLE`, `mergeStateStatus = CLEAN`, zero otwartych wątków bez naszej decyzji,
CI zielone, recenzja bota dotyczy czubka i krótkie review dużej ostatniej tury za nami. Liczy to JS ze stanu PR. `informacje` (wątki rozstrzygnięte, `reviewDecision`) pokaż w raporcie: nie blokują.

- `GOTOWY-DO-DECYZJI` → raport z `rekomendacja` i listą `niespelnione` (co nie przeszło, jaka jest aktualna wartość).
- `rekomendacja` zaczyna się od „CZEKAJ NA BOTA” → nasza poprawka czeka na ocenę bota, a od jego recenzji czubka minęło mniej
  niż 10 minut (decyzja operatora, punkt 64). Pętla `tury` odczekuje ten czas sama i zbiera wątki jeszcze raz; gdy jej wynik
  ze `status: "OK"` mimo to niesie tę rekomendację, wołasz etap `tury` jeszcze raz, bez pytania. Tryb interaktywny: `Monitor` z poleceniem
  `sleep <resztaMin × 60>; echo koniec` (`resztaMin` z `stan.czekanieNaBota`), potem etap `zbierz` tej samej tury i dalej jak
  w kroku 3. Bot odrzucił poprawkę → wątek wraca do tury; odpowiedział potwierdzeniem albo milczy → etap `merge` jeszcze raz. Po 10 minutach bez odpowiedzi bramka
  przepuszcza merge, a `informacje.poLimicieBota` wymieniasz w raporcie w linii `Merge:` („bot nie ocenił poprawki w <plik> w 10 min”).
  (bot potrafi odrzucić poprawkę kilka minut po swojej recenzji, a bramka sprawdza stan po kilkunastu sekundach).
- `niespelnione` zawiera krótkie review (pole `krotkieReview`: `commit`, `plikiKodu`) → dwa wywołania `Agent` (`correctness-reviewer`, `security-sentinel`) na `git show <commit> -- <plikiKodu>`, jak w kroku 1.
  P1/P2 → `AskUserQuestion`: naprawa poza turami bota albo decyzja o merge'u mimo to. Potem etap `merge` z `reviewOstatniejTury: true`. Zmiany, których nie dało się sprawdzić testem (współbieżność na prawdziwej bazie, przeglądarka),
  podajesz w raporcie jako gotowe polecenie dla sesji: przejście lokalnie przed merge'em, a nie samą uwagę.
- `niespelnione` zawiera „pozycje smoke'u (przed merge'em) zrobione” → pytasz o nie dopiero wtedy, gdy to jedyny niespełniony warunek: przy
  czerwonym CI albo otwartym wątku najpierw domykasz tamto, bo operator zmieniłby bazę pod wersję, która jeszcze nie wchodzi. Pytasz w każdym
  trybie, zanim cokolwiek zmergujesz: wdrożenie rusza samo po merge'u, a nowa wersja bez tych kroków nie zadziała. Każda pozycja z `stan.przedMergem.lista` to osobne pytanie `AskUserQuestion`:
  po ludzku, co trzeba zrobić i co się zepsuje bez tego, pełna komenda albo miejsce do kliknięcia, odpowiedzi „Zrobione”, „Nie udało się”
  i „Odłóż”. Wszystkie „Zrobione” → etap `merge` jeszcze raz z `przedMergemZrobione: true`. „Nie udało się” → pomóż operatorowi i zapytaj ponownie.
  „Odłóż” → raport bez merge'a. Pusta lista z powodem „nie sprawdzono” → pokaż powód i przeczytaj plik smoke'u sam. Odhaczanie:
  przy części nieostatniej od razu po „Zrobione” oznaczasz pozycję `[x]` z dopiskiem „ → zrobione (część <N>, <data>)” na gałęzi `feature/<zadanie>`
  (`git switch`, commit jawną ścieżką, bez pushu, powrót na gałąź części), bo inaczej następna część zapyta o nią drugi raz. Przy jednym PR
  i przy części ostatniej pozycji nie odhaczasz: commit na gałęzi PR wymagałby nowej recenzji, a odhaczy je `/dev-smoke` po wdrożeniu.
- `stan.ciTylkoBot: true` → na GitHubie działa tylko check bota recenzji, testów tam nie ma: tak to mówisz operatorowi i w raporcie,
  nigdy „zielone testy na GitHubie”. Testy uruchamiały tylko tury napraw lokalnie (`walidacjaDetal`).
- `MERGE-NIEUDANY` → komenda merge'a zawiodła (`merge.detal`): raport z treścią błędu, bez innej strategii. Bramka przeszła, więc to nie jest pytanie o warunki.
- `GOTOWY-DO-MERGE` (tryb interaktywny i `--bez-merge`) → pokaż warunki i zapytaj przez `AskUserQuestion`: „Wszystkie warunki
  merge'a spełnione. <ryzyko> Mergować teraz?”. `<ryzyko>` to jedno albo dwa zdania z pola `ryzyko`: obszary z `obszary` z najważniejszym
  plikiem („Zmienia migracje bazy (…) i logowanie”) i to, czego nie cofnie sam revert (`cofniecie`); puste `obszary` = „Bez zmian
  w migracjach, logowaniu, płatnościach i regułach sprawdzania.”; `null` = „Ryzyka nie policzono.”. Pytanie
  ma opcje „Merguj” (ten sam etap z `auto: true`) i „Jeszcze nie” (raport końcowy; merge zostaje operatorowi).
- `ZMERGOWANY` → idź dalej.

**Zalecenia.** Przed compoundem zbierz każde zdanie, w którym radzisz operatorowi coś poprawić albo sprawdzić, zanim włączy funkcję lub
zrobi kolejny krok (z krótkiego review, wątków, `ci.nieruszone`, własnych ustaleń). Przekazujesz je compoundowi jako `zalecenia`:
`[{tresc, przedPozycja}]`, gdzie `tresc` mówi, co jest źle, w którym pliku i co zobaczy użytkownik, a `przedPozycja` to początek pozycji
smoke'u, przed którą trzeba to zrobić (np. włączenie automatu), albo `null`. Raport zostaje w rozmowie, a kolejną sesję prowadzi plik smoke'u:
zalecenie, którego w nim nie ma, przepada (dashboard 28.12).

**Compound** — uruchom **zawsze**, także gdy merge nie doszedł do skutku. To jest część, która zamienia
komentarze bota w wiedzę projektu, i jest niezależna od tego, czy PR wylądował na głównej gałęzi:

```
Workflow({scriptPath: ".claude/workflows/dev-pr-wf.js",
          args: {etap: "compound", zadanie, watki: <wszystkie wątki ze wszystkich tur; tryb autonomiczny: `watki` z etapu tury>,
                 odlozone: <wątki otwarte po suficie albo odłożone do kolejnej części: {plik, streszczenie, url}>,
                 zalecenia: <lista z akapitu „Zalecenia”>}})
```

Workflow zapisuje do `docs/solutions/` **klasy błędów**, które bot znalazł po naszym własnym review, z polami wiedzy
(klasa, reguła, wzorce plików, szczebel). Wpisy trafiają do indeksu `docs/learned-patterns.md`; wpisy `kod` i `lint`
wracają też jako `propozycjeBramek[]` (mechanizmu nie ma w kodzie) albo `bramkiWdrozone[]` (poprawka już go wprowadziła,
pole `mechanizm` = `plik:linia`); obok nich `propozycjeDoReviewerow[]`. Commit compoundu workflow pushuje na bieżącą
gałąź (po merge'u to gałąź główna); `push: false` przy niepustym `commit` → wypchnij go przed kolejnym PR i krokiem CLAUDE.md.
Bez merge'u bieżąca gałąź to gałąź PR: commit compoundu trafia do PR i bot robi recenzję przyrostową samych plików wiedzy.
Chroniona gałąź główna odrzuca push — wtedy `pushDetal` ma błąd, a commit wypychasz przez PR albo ręcznie.

`--bez-push` → przekazujesz `bezPusha: true` etapom `compound` i `claude-md`; commit zostaje lokalnie, a w raporcie podajesz polecenie pushu i listę commitów. Po commicie osobny agent pomiaru sprawdza, czy commit jest na zdalnej gałęzi (`git branch -r --contains`). Wynik etapu z `pushMimoBezPusha: true` znaczy, że commit mimo to trafił na zdalną główną: piszesz to w raporcie jako pierwszą UWAGĘ (commit, `git log origin/<główna> -1`), bez cofania pushem.

Przed pushem na gałąź główną compound i krok CLAUDE.md **czekają na CI czubka głównej** (do ~36 min): push zaraz po merge'u
uruchamia CI od nowa, a CI z `concurrency: cancel-in-progress` anulowałby przebieg i deploy commitu merge'a. Wynik wraca jako
`ciGlownej` i to jedyne źródło linii o CI i deployu w raporcie: `success` = przebieg (z deployem, jeśli projekt go ma) przeszedł;
`failure` / `cancelled` = deploy commitu merge'a NIE jest potwierdzony — napisz to wprost; `w-toku` = commit niewypchnięty, wypchnij
po zakończeniu przebiegu; `brak-ci` = repo nie ma CI na push. Nie pisz „deploy ruszył”, gdy `ciGlownej` tego nie mówi.

**Po merge'u.** Po compoundzie, a przed krokiem CLAUDE.md, czytasz `.claude/skills/dev-pr/references/po-mergu.md` i wykonujesz jego kroki:
odczyt danych na stronie po wdrożeniu, zalecenia, których compound nie zapisał, i zamknięcie naprawionych wpisów known-issues.

**Propozycji bramek nie wdrażasz.** Typ albo reguła lint to zmiana kodu projektu — decyzja operatora; zapis zostaje
w samym solution (`szczebel`, `szczebel_powod`). Do wdrożenia bramki lekcja działa jak reguła (indeks, wycinek); po wdrożeniu
solution dostaje pole `bramka` (gdzie wdrożona) i wypada z indeksu.

**Bramki już w kodzie to nie propozycje.** `bramkiWdrozone[]` niesie wpisy `kod` i `lint`, których mechanizm compound znalazł
grepem na bieżącym drzewie. W raporcie podajesz je jako „wdrożone w `<plik:linia>`” i o nic nie pytasz. Pola `bramka`
w solution compound przy tym nie ustawia, więc lekcja zostaje w indeksie i wycinku jak reguła.

**Plików agentów w projekcie nie edytujesz.** `.claude/agents/` należy do szablonu i `/sync-template` je nadpisuje, więc
zmiana w projekcie zniknie przy najbliższym syncu. `propozycjeDoReviewerow[]` niesie tylko reguły ogólne, czyli takie,
które dotyczą każdego projektu. Workflow dopisuje je do `docs/reviews/propozycje-do-reviewerow.md` (commit compoundu),
gdzie czekają na przeniesienie do repo szablonu. Przenosi je operator, ręcznie: niczego nie wysyłasz poza projekt, bo
propozycja może nieść szczegóły prywatnego kodu. W raporcie podaj agenta, klasę uwagi, regułę i pull requesty, w których
klasa wystąpiła. Klasa projektowa, która wróciła, nie daje propozycji do reviewera: jej reguła zostaje w solution
z `paths` i działa przez wycinek wiedzy, a compound ocenia dla niej wyższy szczebel (`kod` albo `lint`), czyli propozycję bramki.

**Uzgodnienie CLAUDE.md** — tylko po `ZMERGOWANY` (albo w trybie `--claude-md`, gdy operator zmergował sam), po compoundzie:

```
Workflow({scriptPath: ".claude/workflows/dev-pr-wf.js", args: {etap: "claude-md", zadanie}})
```

Wejście: sekcja „Do CLAUDE.md po merge'u” z `docs/decisions/<data>-<zadanie>.md` na gałęzi głównej (plik jest tam tylko po
merge'u). Workflow wprowadza fakty do CLAUDE.md, liczy przyrost w JS (próg 2000 zn na zadanie), zmienia pole na
`claude_md: uzgodniono`, commituje jawnymi ścieżkami na gałęzi głównej i pushuje (`--bez-push`: bez pushu). Niezacommitowane pliki obok nie blokują kroku. `rozjazdy` to fakty sprzeczne
z kodem, których nie wprowadzono: podaj je operatorowi. Bootstrap autopilota zatrzymuje kolejne zadanie, dopóki
któryś plik decyzji na gałęzi głównej ma `do-uzgodnienia`. `STOP` → wypisz `powod` i `naprawa`; nie przycinaj CLAUDE.md sam.
Zadanie zrobione poza `/dev-docs-complete` nie ma pliku decyzji: przy zmergowanym PR workflow zwraca `pominiety: true` — w raporcie
„CLAUDE.md: nie dotyczy — zadanie bez pliku decyzji”.

**Wątki poprzednich części.** Po merge'u części, która naprawiła wątek odłożony z wcześniejszego PR, odpowiedz w nim („Naprawione w PR #N”) i rozwiąż go. `CHANGES_REQUESTED`
na zmergowanym PR nic nie blokuje, ale otwarty wątek nikt inny nie zamknie. Przed merge'em każdej części z wdrożeniem podajesz w raporcie gotowe polecenie przejścia kluczowego flow
na stanie tej części, lokalnie: części wdrażają stany pośrednie, których smoke całej gałęzi nie sprawdza.

**Część nieostatnia** (`czesc` < `czesci`): po merge'u i compoundzie (commit compoundu wypchnięty na główną) kończysz raportem,
którego ostatnia linia to „Następny krok: /clear, potem /dev-pr 3 --bez-merge --czesc <N+1>”. Kolejnej części nie uruchamiasz w tej sesji:
świeża sesja nie niesie kontekstu poprzedniej części, a operator wpisuje komendę sam. Krok CLAUDE.md workflow pomija
(`pominiety: true`) — plik decyzji jedzie w ostatniej części; uzgodnienie robisz po merge'u ostatniej.

**Część albo PR niezmergowany** (odpowiedź „Jeszcze nie” albo niespełnione warunki bramki): ostatnia linia raportu to
„Następny krok: <co ma się wydarzyć, np. zielone CI>, potem /clear i /dev-pr 3 --bez-merge --czesc <N> — dokończy i zapyta o merge”;
przy jednym PR ta sama linia bez `--czesc <N>`. Linii z `--czesc <N+1>` przed merge'em części N nie podajesz: start części
N+1 zatrzyma się na niezmergowanej części N.

## Raport końcowy

Po `ZMERGOWANY` pierwsza linia raportu to „ZMERGOWANY”, nie rekomendacja sprzed merge'a.

```text
Rekomendacja: <rekomendacja z ostatniego etapu zbierz albo merge, 1:1; po merge'u: ZMERGOWANY>
🔀 PR #<numer> — <url> [część N z M, fazy a–b]
   Tury: <N wykonanych> / <limit albo "interaktywnie"> (sufit 3)
   Wątki: naprawione <a> · odrzucone z dokumentem decyzji <b> · do operatora <c> · nieruszone <d>
   Walidacja ostatniej tury: PASS/FAIL/BRAK-KOMEND
   CI PR: <zielone / czerwone: check i padły test, co zrobiono / w toku: które / nie odczytano> [· nie sprawdzono: <pozycje `niesprawdzone`>]
   Merge: <zmergowany / gotowy do decyzji: lista niespełnionych warunków / warunki spełnione, operator: „Jeszcze nie”>
   CI po merge'u: <ciGlownej z compoundu albo kroku CLAUDE.md, 1:1; failure/cancelled = „deploy commitu merge'a niepotwierdzony”>
   Strona po wdrożeniu: <wynik z `references/po-mergu.md`; bez merge'a „nie dotyczy”>
   CLAUDE.md: <uzgodniony (przed → po zn, commit, push) / STOP: powód / nie dotyczy — PR niezmergowany>
   Otwarte sprawy: <pole `zdanie` z `node .claude/scripts/smoke/otwarte.mjs --zadanie <zadanie>`, 1:1>
   Zalecenia: <każde w jednym wierszu z dopiskiem „w pliku smoke'u”; „brak”>
   Po wdrożeniu: <pole `smoke.poDeployuLista` tego skryptu, jedna pozycja na wiersz; puste = „brak”>

<tabela każdej tury, w kolejności tur: pole `tabele` etapu tury, a w trybie interaktywnym `tabela` każdego etapu napraw>

📚 Baza wiedzy: <N wpisów w docs/solutions/>, indeks: <indeks>, odmowy: <odmowy albo „brak”>, commit: <commit albo „brak”> (push: <pushDetal>)
   <uwagaIndeksu z etapu compound, gdy niepusta: „Indeks wiedzy pełny — uruchom `/dev-compound-refresh` (pełny przegląd)”>

🧱 Propozycje bramek (do Twojej decyzji, NIE wdrożone; zapis: solution ze szczeblem kod/lint):
   - [<szczebel>] <klasa>: <propozycja> — <powod> (<solution>)
   Już w kodzie (z `bramkiWdrozone`, bez decyzji):
   - [<szczebel>] <klasa>: <regula> — wdrożone w <mechanizm> (<solution>)

🔁 Propozycje do reviewerów (reguły ogólne, czekają na przeniesienie do repo szablonu; zapis: docs/reviews/propozycje-do-reviewerow.md):
   Plików agentów w projekcie nie edytujemy: sync szablonu je nadpisze. Przeniesienie: w repo szablonu
   `node .claude/scripts/przeoczenia/przeoczenia.mjs zbierz --projekt <ścieżka tego projektu>`, potem zatwierdzasz zmianę listy reguł.
   - <agent> ← <klasa uwagi> (wystąpiła w: <PR-y>)
     Proponowana reguła: <treść>

⚠️ Do Twojej decyzji: <wątki do-operatora, jeden wiersz na wątek z wplywNaProjekt>
```

Przy zmergowanej części nieostatniej raport kończy linia „Następny krok: /clear, potem /dev-pr 3 --bez-merge --czesc <N+1>”: tury idą same, a merge, czyli
często deploy, zostaje decyzją operatora. Część albo PR niezmergowany kończy linia z akapitu „Część albo PR niezmergowany”
(krok 6): ta sama komenda z `--czesc <N>`, która dokończy i zapyta o merge. Tryb interaktywny (`/dev-pr --czesc <N+1>`) wspomnij tylko wtedy, gdy są wątki `do-operatora`.

Zmergowany PR (bez części albo część ostatnia) z niepustą `smoke.poDeployuLista` albo `smoke.przedMergemLista` kończy linia „Następny krok: po wdrożeniu
/clear, potem /dev-smoke <zadanie>”: sesja smoke'u w trybie po wdrożeniu przechodzi te pozycje i je odhacza. Nie wypisujesz
ich z `docs/operator/odlozone.md`: tam są sprawy na inny etap projektu, nie sprawdzenia tego zadania.

Linię „Otwarte sprawy” bierzesz ze skryptu, nie z pamięci sesji: dopóki zdanie nie brzmi „Otwarte: brak …”, nie piszesz, że zadanie
jest zamknięte w całości (punkt 45: raport mówił „zamknięte w całości” przy otwartych pozycjach smoke'u).

Gdy któraś sekcja jest pusta — napisz to jednym słowem zamiast pomijać nagłówek. „Brak propozycji do
reviewerów" to informacja; brak sekcji to luka, której operator nie zauważy.

## Zasady twarde

- **Nigdy nie rozwiązuj wątku, którego nie zaadresowałeś.** Rozwiązany wątek znika operatorowi z widoku —
  to kasowanie uwagi, nie jej domknięcie.
- **Odmowa wymaga dokumentu decyzji** (`CLAUDE.md`, plan w `docs/plans/`, `docs/CONCEPTS.md`, `docs/decisions/`) i uzasadnienia
  poza jego nazwą; sam fragment kodu nie wystarcza. Workflow sam przeklasyfikowuje takie `odrzuć` na `do-operatora` — nie
  obchodź tego własnym uzasadnieniem w rozmowie.
- **Zakaz `git add -A` i `git add .`** — commit jawnym pathspec zmienionych plików.
- **Nie osłabiaj asercji zachowania, żeby test przeszedł.** Uwaga bota o brakującym przypadku brzegowym = rozszerz
  istniejący test, a nowy plik tylko według reguł kodu (sekcja Testowanie). Atrapę odtwarzającą
  sekwencję wywołań i test opisujący zmieniane zachowanie można zmienić, gdy wątek tego wymaga, z uzasadnieniem w commicie.
- **Znalezisko spoza zakresu PR** zgłaszasz operatorowi przed merge'em, nie w raporcie po nim.
- **Nie rozszerzaj zakresu poza wybrane wątki.** Każda dodatkowa zmiana wraca jako kolejny komentarz
  bota w następnej turze.

## Referencje kontekstowe

- `.claude/scripts/pr/ci-pr.mjs` — checki CI PR i linie błędów z logów; `.claude/scripts/pr/tryb-recenzji.mjs` — tryb z botem albo bez i stałe odpowiedzi operatora
- `.claude/scripts/pr/stan-pr.mjs` — tury, decyzje o wątkach i recenzja czubka z PR; `.claude/scripts/pr/kontrakt-bota.mjs` — kontrakt `.coderabbit.yaml`
- `.claude/workflows/dev-pr-wf.js` — mechanika; etapy `start` / `stan` / `decyzja` / `tury` / `zbierz` / `napraw` / `napraw-ci` / `merge` / `claude-md` / `compound`
- `.claude/skills/dev-pr/references/bez-bota.md` — projekt bez bota recenzji; `references/start-stop.md` — etap `start` zatrzymany
  (STOP z polem, konflikt rebase'u części); `references/po-mergu.md` — strona po wdrożeniu, zalecenia i known-issues; `references/tury-interaktywne.md` — kroki 2–5 etapami w trybie interaktywnym
- `.claude/rules/coding-rules.md` i `.claude/rules/stack.md` — reguły kodu i mechanizmy stacku, których naprawy muszą przestrzegać
- `.claude/skills/dev-compound/SKILL.md` — procedura bazy wiedzy używana przez etap `compound`
- `.coderabbit.yaml` w repo projektu — gdy ma `auto_incremental_review: true`, każda tura poprawek
  dostaje recenzję automatycznie i krok 2 ma sens; bez tego operator musi poprosić bota ręcznie