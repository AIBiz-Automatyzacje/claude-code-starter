export const meta = {
  name: 'dev-pr-wf',
  description: "Mechanika obslugi pull requesta: bramka wejscia i utworzenie PR (etap 'start') -> zebranie i klasyfikacja nierozwiazanych watkow bota (etap 'zbierz') -> naprawa wybranych watkow + odpowiedzi + commit i push (etap 'napraw') -> bramka merge'a (etap 'merge') -> compound z petla zwrotna do reviewerow (etap 'compound'). W trybie autonomicznym odcinek od czekania na bota do bramki merge'a idzie jednym wywolaniem (etap 'tury'). Decyzje operatora naleza do skilla /dev-pr — tutaj sa wylacznie bramki liczone w JS.",
  whenToUse: "Wolany przez skill /dev-pr, jeden etap na wywolanie. Nie uruchamiaj samodzielnie — skill pyta operatora.",
  phases: [{ title: 'PR' }],
}

// ── Dlaczego ten workflow istnieje ────────────────────────────────────────
// Audyt 2026-09-02: odcinek od wyslania pull requesta do merge'a byl calkowicie poza szablonem.
// W projekcie zrodlowym to 127 komentarzy bota w 6 pull requestach i 14 commitow recznych tur —
// przy ZERZE wpisow w docs/solutions/. Najskuteczniejszy zewnetrzny reviewer nie zasilal bazy wiedzy,
// a te same klasy bledow wracaly w kolejnym PR.
//
// Podzial rol jest ten sam co w dev-docs-execute i dev-docs-review: MECHANIKA w JS, DECYZJE w skillu.
// Tylko glowna konwersacja moze zapytac operatora (AskUserQuestion) — dlatego workflow jest wolany ETAPAMI, a nie raz
// na caly przebieg. Odcinek bez pytan do operatora (tury trybu autonomicznego) idzie jednym etapem `tury`.

// ── Bloki wspolne ─────────────────────────────────────────────────────────

// Kopia zasady z dev-autopilot-wf.js (workflowy sa self-contained — przy zmianie synchronizuj recznie; zakres testow
// `test` + `test:*` bez e2e = finalValidationPrompt, rownosc pilnuje dev-pr.test.mjs).
// Dopisek, ktorym /dev-smoke zamyka wiersz sekcji „## Decyzje operatora” w known-issues (punkt 40, krok 4). Ten sam napis
// w skillu /dev-smoke — pilnuje dev-pr.test.mjs.
const ZNACZNIK_ROZSTRZYGNIETEJ = '→ ROZSTRZYGNIĘTA'
// Pozycja smoke'u dopisana z raportu /dev-pr. Zalecenie „poprawic przed wlaczeniem” znikalo z sesja, a smoke po wdrozeniu szedl prosto do
// wlaczenia automatu (dashboard, 28.12). Ten sam napis w skillu /dev-smoke — pilnuje dev-pr.test.mjs.
const ZNACZNIK_ZALECENIA = '[zalecenie z /dev-pr]'

// Stempel sprawdzenia przy commicie kodu (punkt 7 paczki usprawnien testow, 2026-12-20): przy bledzie wykrytym pozniej widac,
// jak sprawdzono commit, ktory go wprowadzil, a `git log --grep "^Sprawdzono: nie"` znajduje zmiany wpuszczone bez sprawdzenia.
// To inna linia niz `Sprawdzone: <sha>` commita-znacznika /dev-smoke (po-archiwum.mjs). Kopia stalej w dev-docs-execute-wf.js,
// dev-autopilot-wf.js i dev-pr-wf.js (workflowy sa self-contained); rownosc pilnuje stempel-sprawdzenia.test.mjs.
const BLOK_STEMPLA = `STEMPEL SPRAWDZENIA: wiadomosc tego commita ma po temacie osobny akapit (drugie \`-m\`, przed stopka) z jedna linia
\`Sprawdzono: <komendy uruchomione na kodzie tego commita i ich wynik>\`, np. \`Sprawdzono: typecheck OK, testy 142/142, build OK, bramki OK\`.
Wpisujesz tylko to, co naprawde uruchomiles w tej pracy, z liczbami z wyjscia komend. Walidacja niewykonana albo NIE-URUCHOMIONO:
\`Sprawdzono: nie (<powod>)\`. Temat commita zostaje taki, jak podaje polecenie.`

const BLOK_KOMEND_PROJEKTU = `
=== KOMENDY WALIDACYJNE (czytaj z projektu, nie zgaduj) ===
Komendy typecheck / test bierz z pola "scripts" w package.json TEGO repo. Nie zakladaj \`npm\`:
sprawdz, ktory menedzer jest uzywany (bun.lockb -> bun, pnpm-lock.yaml -> pnpm, yarn.lock -> yarn,
package-lock.json -> npm) i uzyj jego skladni. Gdy skryptu nie ma — napisz to wprost w wyniku zamiast
uruchamiac wymyslona komende. Monorepo: komendy odpalaj w tym samym miejscu, w ktorym robi to CI.
Krok build uruchamiasz wg .claude/stack/walidacja.md, sekcja „Runner testów i build”.
Testy = skrypt \`test\` ORAZ kazdy skrypt \`test:*\` bez \`e2e\` w nazwie (np. \`test:scripts\`, runnery shell) — vibersi: dwa
testy spoza \`test\` padly po zmianie, ktorej walidacja ich nie uruchomila.
=== KONIEC BLOKU KOMEND ===`

// Kopia z dev-docs-complete-wf.js (workflowy sa self-contained; test rownosci: formatowanie-koncowe.test.mjs).
function uwagaFormatowania(stdout) {
  const linia = String(stdout || '').trim().split('\n').pop() || ''
  let w = null
  try {
    w = JSON.parse(linia)
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
  }
  if (!w || !Array.isArray(w.zostalo)) return 'UWAGA: kontrola formatowania bez wyniku — sprawdz: `node .claude/scripts/bramki/formatowanie.mjs --zadanie <zadanie>`'
  if (w.status === 'blad') return `UWAGA: formatowania nie sprawdzono (${w.powod}); jesli CI projektu je sprawdza, PR moze na nim stanac`
  const czesci = [
    ...(w.zostalo.length ? [`pliki do recznej naprawy: ${w.zostalo.map((z) => `${z.plik} (${z.powod})`).join(', ')}`] : []),
    ...(w.zastane ? [`niesformatowane pliki spoza zadania: ${w.zastane} (lista: skrypt format:check projektu)`] : []),
  ]
  return czesci.length ? `UWAGA: CI projektu moze zatrzymac PR na formatowaniu — ${czesci.join('; ')}` : null
}

const BLOK_GH = `
=== PRACA Z gh (twarde reguly) ===
- Tresc pull requesta i tresc komentarza podawaj ZAWSZE przez plik albo parametr GraphQL, NIGDY przez stdin:
  \`gh pr create --body-file <plik>\` zamiast \`gh pr create --body -\`. Przy pustym stdin \`gh\` konczy sie
  kodem 0 i tworzy PR z PUSTYM opisem — bez sladu bledu, ktory dalo by sie zauwazyc.
- Nierozwiazane watki inline sa dostepne WYLACZNIE przez GraphQL (REST ich nie rozroznia). Zapytanie:
  \`\`\`
  gh api graphql -F owner=<owner> -F repo=<repo> -F pr=<numer> -f query='
    query($owner:String!, $repo:String!, $pr:Int!) {
      repository(owner:$owner, name:$repo) {
        pullRequest(number:$pr) {
          reviewThreads(first:100) {
            nodes {
              id isResolved isOutdated path line
              comments(first:20) { nodes { author { login } body createdAt url } }
            }
          }
        }
      }
    }'
  \`\`\`
  \`owner\` i \`repo\` wez z \`gh repo view --json owner,name\`.
- Odpowiedz w watku: mutacja \`addPullRequestReviewThreadReply\` z \`pullRequestReviewThreadId\`. Gdy
  mutacja zawiedzie, fallback REST: \`gh api --method POST repos/<owner>/<repo>/pulls/<pr>/comments/<id>/replies -f body=@<plik>\`.
- NIE rozwiazuj watkow (\`resolveReviewThread\`), ktorych nie zaadresowales. Rozwiazany watek znika
  operatorowi z widoku — to jest kasowanie uwagi, nie jej domkniecie.
- Kazde wywolanie \`gh\` moze zwrocic blad sieci albo limitu. Nie powtarzaj w petli: zglos blad w wyniku.
=== KONIEC BLOKU gh ===`

// Stan PR i CI czyta zbierz (rekomendacja po kazdej turze) i merge (bramka) — jedna regula dla obu.
const BLOK_STANU_PR = `
=== STAN PR I CI ===
\`gh pr view --json mergeable,mergeStateStatus,statusCheckRollup\` -> \`mergeable\`, \`mergeStateStatus\`.
\`ciZielone\`: true tylko wtedy, gdy KAZDY wymagany check ma conclusion SUCCESS (albo NEUTRAL/SKIPPED).
Check w stanie PENDING/QUEUED/IN_PROGRESS => false (nie "jeszcze zobaczymy" — false). Brak jakiegokolwiek
CI => ciZielone=true i \`ciDetal\` = "brak CI". Wypisz w \`ciDetal\` nazwy checkow z ich stanem.
=== KONIEC STANU PR ===`

// Lista padlych testow szla tylko do pola ciDetal klasyfikatora: naprawiacz i sesja jej nie dostawali, a PR stal czerwony, dopoki
// operator nie zajrzal (aa-exam PR #81, vibersi PR #59, 28.12). Checki i linie bledow z logow daje skrypt.
const KOMENDA_CI = 'node .claude/scripts/pr/ci-pr.mjs'

/** Naprawa czerwonego CI: jedna tresc dla tury z watkami i dla osobnej naprawy. @param {any[]} padle */
function blokCzerwoneCi(padle) {
  return `
=== CZERWONE CI (${padle.length}) ===
${JSON.stringify(padle, null, 2)}
Dla kazdego checku z listy:
a) PRZYCZYNA z pola linie (koniec logu padlego kroku). Pusta lista albo za malo tresci: numery run i job sa w link,
   \`gh run view <run> --job <job> --log-failed\`.
b) ODTWORZ ja lokalnie tym samym skryptem, ktory uruchamia CI. Lokalnie zielono, w CI czerwono = porownaj srodowisko: zmienne i kroki
   z .github/workflows/ (aa-exam PR #81: numer wydania ustawiany tylko w CI zmienial liczbe wysylanych zdarzen).
c) NAPRAW PRZYCZYNE. Zakaz: pominiecie albo usuniecie testu, slabsza asercja, wiecej powtorzen, dluzszy limit czasu, wylaczenie kroku CI.
   Test, ktory raz pada, a raz przechodzi bez zmiany kodu, naprawiasz tak, zeby czekal na warunek, od ktorego zalezy.
d) PRZYCZYNA POZA KODEM (siec, runner, brak sekretu albo uprawnien, limit uslugi, check anulowany): nie zmieniasz kodu, wpis
   "<check>: <przyczyna i co ma zrobic operator>" do ciNieruszone. Nie uruchamiasz CI ponownie i nie robisz pustego commita.
=== KONIEC CZERWONEGO CI ===`
}

// ── Schematy ──────────────────────────────────────────────────────────────

const START = {
  type: 'object',
  additionalProperties: false,
  properties: {
    bramka: { type: 'string', enum: ['OK', 'STOP'], description: 'STOP = ktorykolwiek warunek wejscia niespelniony' },
    powod: { type: ['string', 'null'], description: 'przy STOP: co dokladnie jest nie tak i co operator ma zrobic' },
    branch: { type: 'string' },
    prNumer: { type: ['integer', 'null'] },
    prUrl: { type: ['string', 'null'] },
    prUtworzony: { type: 'boolean', description: 'true gdy TEN etap utworzyl pull requesta' },
    headRefOid: { type: ['string', 'null'], description: 'SHA czubka galezi — po nim poznajemy, czy recenzja bota dotyczy aktualnego kodu' },
    state: { type: ['string', 'null'] },
    mergeable: { type: ['string', 'null'] },
    mergeStateStatus: { type: ['string', 'null'] },
    otwarteWatkiPoprzednich: {
      type: 'array',
      description: 'czesc N > 1: nierozwiazane watki PR czesci 1..N-1 (E5-5)',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { pr: { type: 'integer' }, plik: { type: 'string' }, streszczenie: { type: 'string' }, url: { type: 'string' } },
        required: ['pr', 'plik', 'streszczenie', 'url'],
      },
    },
    // Punkt 7 (stempel sprawdzenia): commity PR ze zmiana kodu bez linii `Sprawdzono:` z wynikiem — ze skryptu niesprawdzone.mjs.
    niesprawdzone: { type: 'array', items: { type: 'string' }, description: '"<sha> <temat> — <powod>" z niesprawdzone.mjs; pusta = kazdy commit z kodem ma wynik' },
    formatowanie: { type: 'string', description: 'ostatnia linia stdout `formatowanie.mjs --zadanie` 1:1 (JSON w jednej linii)' },
  },
  required: ['bramka', 'branch', 'prUtworzony'],
}

// Przygotowanie galezi czesci PR (P20 S2): czesc nieostatnia = galaz <feature>-czN na commicie ciecia, ostatnia = rebase
// galezi zadania na glowna. Konflikt rebase'u zostaje w drzewie — decyzje podejmuje operator w skillu.
const PRZYGOTOWANIE = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', enum: ['OK', 'KONFLIKT', 'STOP'], description: 'KONFLIKT = rebase zatrzymal sie na konflikcie; STOP = warunek niespelniony albo walidacja FAIL' },
    powod: { type: ['string', 'null'], description: 'przy STOP i KONFLIKT: co dokladnie sie stalo' },
    galaz: { type: 'string', description: 'git branch --show-current po przygotowaniu' },
    konflikty: { type: 'array', items: { type: 'string' }, description: 'pliki z konfliktem (git diff --name-only --diff-filter=U)' },
    konfliktyZTur: { type: 'array', items: { type: 'string' }, description: 'przy KONFLIKT w czesci N > 1: "<plik> <- <sha> <temat>" dla commitow tur PR czesci N-1, ktore zmienily plik z konfliktem' },
    rebase:{ type: 'string', enum: ['wykonany', 'juz-wykonany', 'nie-dotyczy'] },
    walidacja: { type: 'string', enum: ['PASS', 'FAIL', 'BRAK-KOMEND', 'nie-dotyczy'] },
    walidacjaDetal: { type: 'string' },
    push: { type: 'boolean' },
    pushDetal: { type: 'string' },
  },
  required: ['status', 'galaz', 'konflikty', 'rebase', 'walidacja', 'push', 'pushDetal'],
}

// Pliki generowane w trakcie rebase'u czesci (P22 B3, P23): docs/learned-patterns.md jest generowany z docs/solutions/ (indeks
// liczony z drzewa commitu, ktory rebase wlasnie odtwarza), supabase/migrations.sum to dopisywane wpisy obu stron (suma wpisow)
// — konflikt tylko w nich nie wymaga decyzji.
const REGENERACJA_INDEKSU = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', enum: ['OK', 'KONFLIKT', 'STOP'], description: 'OK = rebase dokonczony; KONFLIKT = konflikt w innym pliku albo suma migracji nie do scalenia; STOP = polecenie padlo' },
    konflikty: { type: 'array', items: { type: 'string' }, description: 'przy KONFLIKT: git diff --name-only --diff-filter=U' },
    regeneracje: { type: 'integer', description: 'ile commitow z konfliktem tylko w plikach generowanych zostalo rozwiazanych' },
    bramkaIndeksu: { type: 'boolean', description: 'indeks --zapisz zwrocil zapisany: false (za duzo regul dla calego projektu) — zostala wersja --theirs' },
    powod: { type: ['string', 'null'] },
  },
  required: ['status', 'konflikty', 'regeneracje', 'bramkaIndeksu', 'powod'],
}

// Tabela „## Części PR” z podsumowania zadania, ktora agent przepisuje 1:1 (stdout awk) — parsuje ja JS.
const CZESCI_TABELA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tabela: { type: 'string', description: 'stdout komendy 1:1, bez zmian (pusty, gdy sekcji nie ma)' },
    galazZadania: { type: 'boolean', description: 'czy galaz feature/<zadanie> istnieje lokalnie (git rev-parse --verify --quiet)' },
  },
  required: ['tabela', 'galazZadania'],
}

// Pomiar rozmiaru czesci PR przed przygotowaniem galezi (E5-6) — agent przepisuje stdout rozmiar.mjs, liczbe czyta JS.
const ROZMIAR_CZESCI = {
  type: 'object',
  additionalProperties: false,
  properties: {
    wynik: { type: 'string', description: 'ostatnia linia stdout rozmiar.mjs 1:1 (JSON w jednej linii)' },
    niewypchnieteGlowna: { type: ['integer', 'null'], description: 'liczba commitow glownej w PR, ktorych nie ma na origin (null = nie dalo sie policzyc)' },
    kontraktBota: { type: 'string', description: 'stdout kontrakt-bota.mjs 1:1 (JSON w jednej linii)' },
  },
  required: ['wynik', 'niewypchnieteGlowna', 'kontraktBota'],
}

const KLASY = ['napraw', 'napraw-szerzej', 'odrzuc', 'do-operatora']

// Zamkniety slownik klas BLEDU (It. 1, L12): miara jakosci „P1/P2 bota na 100 plikow per klasa i os” wymaga jednej nazwy na
// klase — historycznie 109 nazw od trzech klasyfikatorow. Zrodlo: docs/reviews/2026-09-19-analiza-pipeline/dane/it1-slownik-klas.*
// (po review subagenta). `os` = reviewer, ktory powinien byl zlapac uwage; `brak` = dzis zadna os albo nie-defekt.
// Zmiana listy = swiadoma decyzja (porownania miedzy epokami) — test __tests__/klasy-bledow.test.mjs.
const KLASY_BLEDOW = {
  'cykl-zycia-ui': { os: 'correctness', opis: 'efekt, timer albo stan UI zyje dluzej niz komponent albo przezywa zmiane propsa/identyfikatora (zmiana propsa, odmontowanie → tu; dwie rownolegle operacje → wyscig)' },
  'wyscig-i-wspolbieznosc': { os: 'correctness', opis: 'dwie rownolegle operacje albo wartosc sprzed await psuja wynik' },
  'sciezka-bledu': { os: 'correctness', opis: 'blad psuje stan dla uzytkownika albo niszczy dane zamiast byc obsluzony (skutek dla uzytkownika/danych → tu; brak sladu tylko dla operatora → polkniety-blad)' },
  'bramka-na-jednej-drodze': { os: 'correctness', opis: 'warunek chroni jedna droge do operacji, a inna go omija' },
  'dopasowanie-tekstu': { os: 'correctness', opis: 'parsowanie albo porownanie tekstu, HTML, URI lub zbiorow daje zly wynik (regex, includes, wielkosc liter, Set gubi krotnosc); gdy skutkiem jest obejscie kontroli dostepu → bramka-czarna-lista' },
  'wartosc-graniczna': { os: 'correctness', opis: 'zle zachowanie na granicy zakresu: 0, 1, limit, maksymalna dlugosc' },
  'limit-czasu-i-ponowien': { os: 'correctness', opis: 'wywolanie bez limitu czasu albo petla ponowien bez sufitu' },
  'spojnosc-dwoch-systemow': { os: 'correctness', opis: 'kod zaklada o innym systemie (baza, cudze API, drugi proces) cos, co nie jest prawda' },
  'bramka-czarna-lista': { os: 'security', opis: 'kontrola dostepu wylicza, co blokuje (albo dopasowuje niedokladnie), i domyslnie przepuszcza reszte' },
  'zaufanie-danym-klienta': { os: 'security', opis: 'decyzja (limit, dostep) oparta na danych, ktore kontroluje klient: naglowek, content-length' },
  'pii-i-sekrety': { os: 'security', opis: 'dane osobowe albo sekret trafiaja do logu, Sentry, repo albo argv' },
  'walidacja-granicy-api': { os: 'security', opis: 'dane z zewnatrz wchodza bez walidacji ksztaltu (Zod) na granicy' },
  'uprawnienia-naglowki-sql': { os: 'security', opis: 'grant bazy za szeroki albo za waski, brak naglowkow bezpieczenstwa HTTP, sklejanie SQL' },
  'test-niefalsyfikowalny': { os: 'test', opis: 'test przechodzi takze wtedy, gdy zachowanie jest zepsute' },
  'luka-pokrycia': { os: 'test', opis: 'zachowanie z planu albo sciezka bledu nie ma testu' },
  'test-kruchy': { os: 'test', opis: 'test pada od zmiany niezwiazanej z zachowaniem (twarde liczby, kolejnosc)' },
  'tekst-ui': { os: 'spec', opis: 'tekst dla uzytkownika obiecuje cos, czego kod nie robi, albo niesie zle dane' },
  'kontrakt-wspolny': { os: 'spec', opis: 'dwie warstwy (SQL, Zod, typ, dwie bramki) JUZ opisuja to samo pole inaczej (kopia na razie zgodna → duplikacja)' },
  'zgodnosc-prawna': { os: 'brak', opis: 'dokument prawny niezgodny z przepisami (np. brak elementow z art. 13 RODO)' },
  'polkniety-blad': { os: 'code-quality', opis: 'pusty catch albo blad polkniety: operator nie widzi przyczyny (kod bledu, stderr)' },
  'duplikacja': { os: 'code-quality', opis: 'ta sama logika albo stala w dwoch miejscach, na razie zgodnych, ktore moga sie rozjechac' },
  'martwy-kod-lub-komentarz': { os: 'code-quality', opis: 'nieosiagalna galaz albo komentarz, ktory nie zgadza sie z kodem' },
  'cache-i-zapytania': { os: 'performance', opis: 'zbedne zapytania, zly cache albo wspolne wiadro limitera spowalnia / blokuje klientow' },
  'seed-e2e': { os: 'e2e', opis: 'seed testow E2E niezgodny z kontraktem migracji' },
  'migracja-bazy': { os: 'brak', opis: 'migracja blokuje tabele, nie jest idempotentna albo wchodzi w zlej kolejnosci' },
  'a11y': { os: 'brak', opis: 'dostepnosc: fokus, klawiatura, kontrast, atrybuty ARIA' },
  'wada-dokumentu-sterujacego': { os: 'brak', opis: 'CLAUDE.md, plan albo instrukcja projektu kaze zrobic cos zlego albo sama sobie przeczy' },
  'prog-rozmiaru': { os: 'brak', opis: 'plik albo funkcja przekracza prog linii z konwencji' },
  'konwencja-kodu': { os: 'brak', opis: 'bot cytuje regule projektu (typowanie as/any, eksporty, importy, style, console, Act/Assert, rate limit)' },
  'preferencja-bota': { os: 'brak', opis: 'sugestia bota bez defektu i bez reguly projektu (rada, preferencja formatowania)' },
  'teza-obalona': { os: 'brak', opis: 'uwaga bota nieprawdziwa albo wycofana przez samego bota' },
  'odpowiedz-bota': { os: 'brak', opis: 'odpowiedz bota w watku (potwierdzenie poprawki), nie nowa uwaga' },
  'inna': { os: 'brak', opis: 'nic z listy nie pasuje — uzasadnienie w polu uzasadnienie' },
}
const OSIE_UWAG = ['security', 'correctness', 'spec', 'test', 'performance', 'code-quality', 'e2e', 'brak']
const WAGI_UWAG = ['P1', 'P2', 'P3', '0']

const ZEBRANE = {
  type: 'object',
  additionalProperties: false,
  properties: {
    watki: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', description: 'reviewThreads.nodes[].id z GraphQL — klucz do odpowiedzi w watku' },
          plik: { type: 'string', description: 'path:line albo "(recenzja ogolna)"' },
          url: { type: 'string', description: 'url pierwszego komentarza watku (recenzja ogolna: url komentarza recenzji) — link w known-issues.md przy odlozeniu (E5-5)' },
          streszczenie: { type: 'string', description: 'jedno zdanie: co bot zarzuca' },
          klasa: { type: 'string', enum: KLASY },
          uzasadnienie: { type: 'string', description: 'dlaczego ta klasa; przy "odrzuc" nazwa dokumentu decyzji (CLAUDE.md, docs/plans/<plik>, docs/CONCEPTS.md, docs/decisions/<plik>) i uzasadnienie' },
          wplywNaProjekt: {
            type: 'string',
            description: 'wplyw na TERAZ i na DALSZY CIAG: czy to klasa bledu, ktora sie powtorzy; czy dotyka kontraktu, schematu bazy albo granicy zaufania; czy blokuje kolejne fazy. To jest to, co operator widzi przy wyborze',
          },
          klaster: { type: ['string', 'null'], description: 'identyfikator wspolnej przyczyny — watki z tym samym klastrem zamyka JEDNA naprawa' },
          klasaBledu: { type: 'string', enum: Object.keys(KLASY_BLEDOW), description: 'klasa BLEDU ze slownika (niezalezna od decyzji w polu klasa)' },
          os: { type: 'string', enum: OSIE_UWAG, description: 'ktory reviewer pipeline\'u powinien byl to zlapac; domyslnie os klasy ze slownika' },
          waga: { type: 'string', enum: WAGI_UWAG, description: 'skutek, gdy defekt zostaje (nie koszt naprawy): P1 bezpieczenstwo/utrata danych/awaria, P2 defekt zachowania, P3 drobny bez skutku dla uzytkownika i danych, 0 nie-defekt' },
          naszaOdpowiedz: { type: 'boolean', description: 'czy w watku jest komentarz autora innego niz bot (nasza odpowiedz) po pierwszym komentarzu bota' },
          nowyZarzut: { type: 'boolean', description: 'true tylko dla watku rozstrzygnietego albo czekajacego na bota, w ktorym bot po naszej odpowiedzi zglosil nowy zarzut' },
          commitRecenzji: { type: ['string', 'null'], description: 'pozycja "(recenzja ogolna)": commit_id recenzji bota, z ktorej pochodzi (pelny SHA); watek: null' },
          decyzjaKomentarzem: { type: 'boolean', description: 'pozycja "(recenzja ogolna)": true, gdy na PR jest komentarz ze znacznikiem <!-- dev-pr:{"decyzja":...,"ogolna":true} --> o tej uwadze' },
        },
        required: ['id', 'plik', 'url', 'streszczenie', 'klasa', 'uzasadnienie', 'wplywNaProjekt', 'klasaBledu', 'os', 'waga', 'naszaOdpowiedz'],
      },
    },
    stanPr: { type: 'string', description: 'stdout stan-pr.mjs 1:1 (JSON w jednej linii)' },
    prNumer: { type: ['integer', 'null'], description: 'numer pull requesta z gh pr view' },
    headRefOid: { type: ['string', 'null'], description: 'SHA czubka galezi z gh pr view — z niego JS liczy token tury' },
    mergeable: { type: ['string', 'null'] },
    mergeStateStatus: { type: ['string', 'null'] },
    ciZielone: { type: 'boolean' },
    ciDetal: { type: 'string' },
    ci: { type: 'string', description: 'stdout ci-pr.mjs 1:1 (JSON w jednej linii)' },
    plikiPr: { type: ['integer', 'null'], description: 'liczba zmienionych plikow PR (gh pr view --json changedFiles) — mianownik miary jakosci' },
    recenzjaAktualna: { type: 'boolean', description: 'czy pobrana recenzja dotyczy biezacego headRefOid' },
    potwierdzone: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { id: { type: 'string' }, plik: { type: 'string' } },
        required: ['id', 'plik'],
      },
      description: 'nierozwiazane watki naprawione w poprzedniej turze, w ktorych ostatni komentarz bota potwierdza poprawke bez nowego zarzutu — NIE ma ich w watki[]',
    },
    uwagi: { type: ['string', 'null'], description: 'cokolwiek, co operator powinien wiedziec o samym zbieraniu (np. ucieta lista watkow)' },
  },
  required: ['watki', 'stanPr', 'headRefOid', 'mergeable', 'mergeStateStatus', 'ciZielone', 'ciDetal', 'ci', 'recenzjaAktualna', 'plikiPr', 'potwierdzone'],
}

const NAPRAWA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    naprawione: { type: 'array', items: { type: 'string' }, description: 'id watkow realnie zamknietych zmiana w kodzie' },
    odrzucone: { type: 'array', items: { type: 'string' }, description: 'id watkow, na ktore odpowiedzielismy odmowa z cytatem' },
    nieruszone: { type: 'array', items: { type: 'string' }, description: 'id watkow z wyboru, ktorych NIE udalo sie zamknac' },
    walidacja: { type: 'string', enum: ['PASS', 'FAIL', 'BRAK-KOMEND'], description: 'BRAK-KOMEND = package.json nie ma odpowiednich skryptow' },
    walidacjaDetal: { type: 'string', description: 'po polsku (czyta operator): ktore komendy uruchomiono i z jakim wynikiem' },
    odpowiedziWyslane: { type: 'integer', description: 'ile watkow dostalo odpowiedz' },
    commit: { type: ['string', 'null'], description: 'krotki hash commita poprawek albo null' },
    push: { type: 'boolean' },
    plikiBinarne: { type: 'array', items: { type: 'string' }, description: 'pliki zrodlowe, ktore po naprawie git widzi jako binarne (numstat "-")' },
    ciNieruszone: { type: 'array', items: { type: 'string' }, description: '"<check>: <przyczyna i co ma zrobic operator>" dla padlych checkow z przyczyna poza kodem; bez czerwonego CI = []' },
    zamknieteWpisy: { type: 'array', items: { type: 'string' }, description: 'wpisy known-issues.md przeniesione w commicie tury do sekcji Zamkniete' },
    wpisyDoZamkniecia: { type: 'array', items: { type: 'string' }, description: 'czesc nieostatnia PR: naprawione wpisy known-issues 1:1, do zamkniecia na galezi zadania' },
  },
  required: ['naprawione', 'odrzucone', 'nieruszone', 'walidacja', 'odpowiedziWyslane', 'push', 'plikiBinarne', 'ciNieruszone', 'zamknieteWpisy', 'wpisyDoZamkniecia'],
}

const NAPRAWA_CI = {
  type: 'object',
  additionalProperties: false,
  properties: {
    naprawione: { type: 'array', items: { type: 'string' }, description: '"<check>: <przyczyna i co zmieniono>"' },
    ciNieruszone: { type: 'array', items: { type: 'string' }, description: '"<check>: <przyczyna i co ma zrobic operator>"' },
    walidacja: { type: 'string', enum: ['PASS', 'FAIL', 'BRAK-KOMEND', 'NIE-DOTYCZY'], description: 'NIE-DOTYCZY = bez zmian w kodzie' },
    walidacjaDetal: { type: 'string', description: 'po polsku: ktore komendy uruchomiono i z jakim wynikiem' },
    commit: { type: ['string', 'null'], description: 'krotki hash commita albo null (bez zmian w kodzie)' },
    push: { type: 'boolean' },
    plikiBinarne: { type: 'array', items: { type: 'string' }, description: 'pliki zrodlowe, ktore po naprawie git widzi jako binarne (numstat "-")' },
  },
  required: ['naprawione', 'ciNieruszone', 'walidacja', 'walidacjaDetal', 'commit', 'push', 'plikiBinarne'],
}

const MERGE_STAN = {
  type: 'object',
  additionalProperties: false,
  properties: {
    mergeable: { type: ['string', 'null'] },
    mergeStateStatus: { type: ['string', 'null'] },
    ciZielone: { type: 'boolean', description: 'wszystkie wymagane checki CI zakonczone sukcesem' },
    ciDetal: { type: 'string', description: 'lista checkow z ich stanem (albo "brak CI")' },
    ciBrak: { type: 'boolean', description: 'true, gdy statusCheckRollup jest pusty: PR nie ma zadnego checka' },
    ciTylkoBot: { type: 'boolean', description: 'true, gdy jedynym checkiem PR jest check bota recenzji (CodeRabbit): na GitHubie nie ma testow' },
    stanPr: { type: 'string', description: 'stdout stan-pr.mjs 1:1 (JSON w jednej linii)' },
    // Poza required: brak skryptu albo blad nie moze zatrzymac bramki — ryzyko jest informacja do pytania o merge, nie warunkiem.
    ryzyko: { type: 'string', description: 'stdout ryzyko.mjs 1:1 (JSON w jednej linii); "" gdy komenda nic nie wypisala' },
    smoke: { type: 'string', description: 'stdout otwarte.mjs 1:1 (JSON w jednej linii)' },
  },
  required: ['mergeable', 'mergeStateStatus', 'ciZielone', 'ciDetal', 'ciBrak', 'stanPr', 'smoke'],
}

const MERGE_WYNIK = {
  type: 'object',
  additionalProperties: false,
  properties: {
    zmergowany: { type: 'boolean' },
    detal: { type: 'string' },
  },
  required: ['zmergowany', 'detal'],
}

const STAN_PR_ODCZYT = {
  type: 'object',
  additionalProperties: false,
  properties: { stanPr: { type: 'string', description: 'stdout stan-pr.mjs 1:1 (JSON w jednej linii)' } },
  required: ['stanPr'],
}

const ZAPIS_DECYZJI = {
  type: 'object',
  additionalProperties: false,
  properties: {
    zapisane: { type: 'array', items: { type: 'string' }, description: 'id watkow z zapisana odpowiedzia' },
    bledy: { type: 'array', items: { type: 'string' }, description: '"<id>: <tresc bledu>"' },
  },
  required: ['zapisane', 'bledy'],
}

const UZGODNIENIE = {
  type: 'object',
  additionalProperties: false,
  properties: {
    glowna: { type: 'string', description: 'domyslna galaz repo' },
    naGlownej: { type: 'boolean', description: 'biezaca galaz = glowna, pull --ff-only bez bledu' },
    plikDecyzji: { type: ['string', 'null'], description: 'docs/decisions/<data>-<zadanie>.md na glownej; null = brak' },
    prZmergowany: { type: ['boolean', 'null'], description: 'tylko przy plikDecyzji null: czy PR galezi feature/<zadanie> (albo jej czesci -czN) jest zmergowany; null = nie sprawdzono (bez gh)' },
    poleClaudeMd: { type: ['string', 'null'], description: 'wartosc claude_md z frontmattera przed zmiana' },
    fakty: { type: 'array', items: { type: 'string' }, description: "punkty sekcji Do CLAUDE.md po merge'u (bez \"brak\")" },
    znPrzed: { type: ['integer', 'null'], description: 'git show HEAD:CLAUDE.md | wc -m' },
    znPo: { type: ['integer', 'null'], description: 'wc -m < CLAUDE.md po zmianie' },
    zmiany: { type: 'string', description: 'co dopisano, poprawiono, usunieto w CLAUDE.md' },
    rozjazdy: { type: 'array', items: { type: 'string' }, description: 'fakty z pliku decyzji sprzeczne z kodem: "<fakt> — <plik:linia>"; niewprowadzone' },
    uwagi: { type: ['string', 'null'] },
  },
  required: ['glowna', 'naGlownej', 'plikDecyzji', 'poleClaudeMd', 'fakty', 'znPrzed', 'znPo', 'zmiany'],
}

const STANY_CI_GLOWNEJ = ['success', 'failure', 'cancelled', 'w-toku', 'brak-ci', 'nie-dotyczy', 'brak-remote']
const POLE_CI_GLOWNEJ = {
  type: 'string', enum: STANY_CI_GLOWNEJ,
  description: 'wynik kroku CI GLOWNEJ: CI czubka galezi glownej przed pushem (po merge\'u — przebieg i deploy commitu merge\'a)',
}

const UZGODNIENIE_COMMIT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    pole: { type: ['string', 'null'], description: 'wartosc claude_md w HEAD po commicie' },
    commit: { type: ['string', 'null'] },
    ciGlownej: POLE_CI_GLOWNEJ,
    push: { type: 'boolean' },
    pushDetal: { type: 'string' },
  },
  required: ['pole', 'commit', 'ciGlownej', 'push', 'pushDetal'],
}

// Pola wiedzy zapisanego solution (PLAN-POPRAWY P10) — kopia z dev-compound-wf.js, nazwy jak we frontmatterze.
const WPIS_WIEDZY = {
  type: 'object',
  additionalProperties: false,
  properties: {
    plik: { type: 'string', description: 'docs/solutions/<category>/<plik>.md' },
    klasa: { type: 'string', description: 'pole klasa z frontmattera' },
    regula: { type: 'string', description: 'pole regula z frontmattera' },
    szczebel: { type: 'string', enum: ['regula', 'kod', 'lint'] },
    szczebelPowod: { type: 'string', description: 'pole szczebel_powod z frontmattera' },
    mechanizm: { type: ['string', 'null'], description: 'plik:linia na biezacym drzewie, gdy mechanizm z pola regula juz stoi w kodzie (sprawdzone grepem); inaczej null. Nie jest polem frontmattera' },
  },
  required: ['plik', 'klasa', 'regula', 'szczebel', 'szczebelPowod', 'mechanizm'],
}

const COMPOUND_PR = {
  type: 'object',
  additionalProperties: false,
  properties: {
    wpisy: { type: 'array', items: WPIS_WIEDZY, description: 'zapisane solutions z polami wiedzy (po `wiedza.mjs sprawdz` z kodem 0)' },
    odmowy: { type: 'array', items: { type: 'string' }, description: 'solutions usuniete po odmowie `wiedza.mjs sprawdz`: "<tytul>: <bledy>"' },
    indeks: {
      type: 'string',
      enum: ['zapisany', 'skrocony', 'bramka', 'bez zmian'],
      description: 'wynik `wiedza.mjs indeks --zapisz`: zapisany / skrocony (zapisany=true, pominiete niepuste) / bramka (zapisany=false, plik indeksu bez zmian) / bez zmian (brak zapisanych wpisow)',
    },
    propozycjeDoReviewerow: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          agent: { type: 'string', description: 'nazwa pliku agenta, np. security-sentinel' },
          klasa: { type: 'string', description: 'klasa uwagi, ktora bot znalazl po naszym review' },
          regula: { type: 'string', description: 'proponowany zapis do dopisania temu agentowi w repo szablonu, bez nazw plikow i pojec tego projektu' },
          podstawa: { type: 'string', description: 'w ktorych pull requestach ta klasa wystapila' },
        },
        required: ['agent', 'klasa', 'regula', 'podstawa'],
      },
      description: 'TYLKO reguly ogolne (dotycza kazdego projektu) jako propozycje do repo szablonu; klasa projektowa zostaje we wpisie z paths. Ten workflow NIE edytuje plikow agentow: sync szablonu je nadpisuje',
    },
    plikPropozycji: { type: ['string', 'null'], description: 'docs/reviews/propozycje-do-reviewerow.md, gdy dopisano sekcje' },
    odlozoneZapisane: { type: 'integer', description: 'ile watkow odlozonych dopisano do known-issues.md zadania (E5-5)' },
    zaleceniaZapisane: { type: 'integer', description: "ile zalecen z raportu PR jest w pliku smoke'u zadania" },
    commit: { type: ['string', 'null'] },
    ciGlownej: POLE_CI_GLOWNEJ,
    push: { type: 'boolean' },
    pushDetal: { type: 'string' },
  },
  required: ['wpisy', 'odmowy', 'indeks', 'propozycjeDoReviewerow', 'plikPropozycji', 'commit', 'ciGlownej', 'push', 'pushDetal'],
}

// Push commita artefaktow po etapach claude-md i compound — jedno brzmienie. P20 A4 (vibersi PR #3 i #4): compound
// commitowal na lokalnym main po \`gh pr merge --delete-branch\` i nie pushowal; nastepny PR wiozl ten commit, a po squashu
// lokalny main rozjezdzal sie z origin i \`git pull --ff-only\` kroku claude-md dawal STOP.
const KROK_PUSH = `PUSH: \`git remote\` pusty = push false, pushDetal "brak remote". ciGlownej "w-toku" = push false, pushDetal "CI commitu
   <SHA> w toku po ~36 min — push wstrzymany, zeby nie anulowac deployu". Inaczej \`git push origin "$(git branch --show-current)"\`; blad = push false i tresc bledu
   w pushDetal — bez --force i bez innej galezi. Udany push = pushDetal "OK".`

// Push na glowna zaraz po merge'u uruchamia CI od nowa, a CI z `concurrency: cancel-in-progress` anuluje wtedy przebieg (i deploy)
// commitu merge'a: dashboard PR #104 (commit compoundu) i PR #107 (commit CLAUDE.md), 02.11. Raport podawal „deploy ruszyl”
// bez sprawdzenia. Etapy po merge'u czekaja wiec na CI czubka glownej i oddaja jego wynik do raportu (POLE_CI_GLOWNEJ).
// Komenda, ktora czeka dluzej niz 2 minuty, potrzebuje parametru timeout w wywolaniu narzedzia Bash: domyslny limit to 120 s, a po nim
// Claude Code przenosi komende w tlo i agent wraca bez jej wyniku. Komendy
// `timeout` nie ma na macOS (dashboard, 30.12.2026), wiec czas trzymaja parametr narzedzia i opcje skryptow.
const LIMIT_BASH = 'Kazde takie wywolanie Bash z parametrem timeout 600000 (domyslny limit 120 s przeniesie komende w tlo, bez wyniku).'

const KROK_CI_GLOWNEJ = `CI GLOWNEJ (przed pushem, takze bez commita do wypchniecia): \`git remote\` pusty = ciGlownej "brak-remote".
   glowna = \`gh repo view --json defaultBranchRef -q .defaultBranchRef.name\`; \`git branch --show-current\` inna = ciGlownej "nie-dotyczy".
   Inaczej \`git fetch origin\`, SHA = \`git rev-parse origin/<glowna>\`, przebiegi = \`gh run list --branch <glowna> --commit <SHA>
   --json databaseId,status,conclusion\`. Pusta lista = \`sleep 30\` i ponownie, najwyzej 4 razy; dalej pusta = "brak-ci". Przebieg ze
   statusem innym niz completed = \`for i in $(seq 18); do [ "$(gh run view <databaseId> --json status -q .status)" = completed ] && break; sleep 30; done\`
   (do 9 minut), najwyzej 4 razy.
   ${LIMIT_BASH} Dalej w toku = "w-toku". Wszystkie zakonczone = ciGlownej z conclusion; kilka przebiegow — failure albo cancelled wygrywa nad success.`

/** @param {string} nazwaEtapu @param {string | undefined} ci */
function logCiGlownej(nazwaEtapu, ci) {
  if (ci === 'failure' || ci === 'cancelled') {
    log(`/dev-pr ${nazwaEtapu}: UWAGA — CI czubka glownej: ${ci}; deploy commitu merge'a NIE jest potwierdzony — sprawdz przebieg na glownej`)
  } else if (ci === 'w-toku') {
    log(`/dev-pr ${nazwaEtapu}: UWAGA — CI czubka glownej nadal w toku; commit niewypchniety, zeby nie anulowac deployu — wypchnij po przebiegu`)
  } else if (ci) {
    log(`/dev-pr ${nazwaEtapu}: CI czubka glownej: ${ci}`)
  }
}

// Szczebel kod/lint = lekcje, ktore pewniej wymusi mechanizm niz tekst (INSPIRACJE A2): operator decyduje o bramce, a do jej
// wdrozenia (pole `bramka`) lekcja idzie do indeksu i wycinka jak regula. Kopia z dev-compound-wf.js (workflowy sa self-contained; rownosc pilnuje compound-wiedza.test.mjs).
// Punkt 43 (piszemy_wirale PR #9, 09.11): raport pokazal jako „do decyzji operatora” unie typow i funkcje, ktore poprawki tur
// juz wprowadzily — compound pisze regule z poprawki, wiec przy szczeblu kod mechanizm zwykle stoi w kodzie. Agent podaje jego
// miejsce (plik:linia, nie commit: po squashu commitow tur nie ma w historii glownej), a JS dzieli wpisy na propozycje i wdrozone.
// Pola `bramka` w solution to nie ustawia: lekcja zostaje w indeksie i wycinku jak regula. Kopia z dev-compound-wf.js (rownosc: compound-wiedza.test.mjs).
const MECHANIZM_W_KODZIE = `MECHANIZM JUZ W KODZIE (pole mechanizm wpisu; tylko szczebel kod albo lint, przy szczeblu regula null):
   poprawka czesto sama wprowadza mechanizm z pola regula (typ, unia, jedno miejsce w architekturze, regula lint). Znajdz go
   na biezacym drzewie: \`git grep -n "<nazwa typu, funkcji albo reguly>"\`, potem przeczytaj trafiona linie. Mechanizm tam stoi =>
   mechanizm = "<sciezka od korzenia repo>:<numer linii>", sama sciezka i numer, bez opisu. Grep bez trafien, trafienie tylko
   w komentarzu, tescie albo docs/, albo mechanizm dopiero do napisania => mechanizm null. Nie podawaj commita: po squashu
   z --delete-branch commitow galezi nie ma w historii glownej. Wpis z mechanizmem raport pokazuje jako wdrozony, bez pytania
   do operatora — bez sprawdzenia grepem zostaw null.`
// Wartosc o innym ksztalcie niz plik:linia (opis, sam hash, sciezka bezwzgledna) = brak mechanizmu: wpis idzie do operatora.
function miejsceMechanizmu(w) {
  const m = typeof w.mechanizm === 'string' ? w.mechanizm.trim() : ''
  if (!/^[^\s:/][^\s:]*:[1-9]\d*$/.test(m)) return null
  // Weryfikacja partii, punkt 55 (43): dokument albo test to nie mechanizm w kodzie — wpis idzie do operatora (strona bezpieczna).
  const sciezka = m.slice(0, m.lastIndexOf(':'))
  return sciezka.startsWith('docs/') || sciezka.includes('__tests__/') || /\.(test|spec)\./.test(sciezka) ? null : m
}
function propozycjeBramek(wpisy) {
  return wpisy
    .filter((w) => (w.szczebel === 'kod' || w.szczebel === 'lint') && !miejsceMechanizmu(w))
    .map((w) => ({ szczebel: w.szczebel, klasa: w.klasa, propozycja: w.regula, powod: w.szczebelPowod, solution: w.plik }))
}
function bramkiWdrozone(wpisy) {
  return wpisy
    .filter((w) => (w.szczebel === 'kod' || w.szczebel === 'lint') && miejsceMechanizmu(w))
    .map((w) => ({ szczebel: w.szczebel, klasa: w.klasa, regula: w.regula, mechanizm: miejsceMechanizmu(w), solution: w.plik }))
}

// Pelny indeks wiedzy (P10, 6a pkt 60 g3a): bramka indeksu idzie do operatora zdaniem w raporcie. Kopia z dev-autopilot-wf.js
// (rownosc pilnuje indeks-pelny.test.mjs).
const INDEKS_PELNY = 'Indeks wiedzy pelny — uruchom /dev-compound-refresh (pelny przeglad)'

// ── Decyzje dev-pr (P5) ───────────────────────────────────────────────────
// Decyzje etapow zapadaja tutaj, w funkcjach czystych (__tests__/dev-pr.test.mjs); agenci zbieraja fakty i wykonuja.

// Zrodla decyzji projektowej, na ktore moze powolac sie odrzucenie uwagi bota (docs/decisions/ od P4 — tam ida decyzje zadan).
const ZRODLA_DECYZJI = /CLAUDE\.md|docs\/plans\/\S*|docs\/CONCEPTS\.md|docs\/decisions\/\S*/g
const MIN_UZASADNIENIA = 20

// Sam backtick przepuszczal odrzucenie z fragmentem kodu jako „cytat” (ETAP1B §4). Wymagamy nazwy dokumentu i uzasadnienia
// poza nia — „odrzuc” to jedyna klasa, w ktorej agent moze cicho zamknac trafna uwage bota wlasnym zdaniem.
function odrzucenieUzasadnione(uzasadnienie) {
  const tekst = uzasadnienie || ''
  const bezZrodel = tekst.replace(ZRODLA_DECYZJI, '')
  return bezZrodel !== tekst && bezZrodel.trim().length >= MIN_UZASADNIENIA
}

// Tury 2–3 szly do `napraw` z pominieciem `zbierz` (ETAP1B §4: 3 agenty zbierz, 7 napraw) — bez rubryki i bez guarda.
// `zbierz` stempluje kazdy watek tokenem tury, `napraw` przyjmuje tylko watki z tokenem swojej tury.
function tokenTury(tura, headRefOid) {
  return `tura-${tura}@${String(headRefOid || '').slice(0, 12)}`
}

function watkiTury(watki, token, tura) {
  if (!token || !token.startsWith(`tura-${tura}@`)) {
    return {
      watki: [], bezTokenu: watki.map((w) => w.id),
      blad: `brak tokenu tury ${tura} (jest: ${token || 'brak'}) — uruchom etap zbierz w tej turze i przekaz jego watki z polem token`,
    }
  }
  return { watki: watki.filter((w) => w.token === token), bezTokenu: watki.filter((w) => w.token !== token).map((w) => w.id), blad: null }
}

// Uwagi per runda bota 17,1 / 2,1 / 2,3 / 1,5 — krzywa nie zbiega do zera, a rundy 3+ maja 69% Major (ETAP1B §4).
const SUFIT_TUR = 3

// Kazdy warunek merge'a osobno, zeby raport mowil, KTORY nie przeszedl. Merge jest nieodwracalny z poziomu pipeline'u.
function warunkiMerge(stan) {
  return [
    { nazwa: 'mergeable = MERGEABLE', ok: stan.mergeable === 'MERGEABLE', jest: String(stan.mergeable), watki: false },
    { nazwa: 'mergeStateStatus = CLEAN', ok: stan.mergeStateStatus === 'CLEAN', jest: String(stan.mergeStateStatus), watki: false },
    { nazwa: 'zero nierozwiazanych watkow klasy napraw', ok: stan.watkiNapraw === 0, jest: `${stan.watkiNapraw}`, watki: true },
    { nazwa: 'zero watkow do-operatora', ok: stan.watkiDoOperatora === 0, jest: `${stan.watkiDoOperatora}`, watki: true },
    // Punkt 66 (vibersi PR #24): sam check bota spelnial „CI zielone”, a sesja pisala operatorowi o zielonych testach na GitHubie.
    { nazwa: 'CI zielone', ok: stan.ciZielone === true, jest: stan.ciTylkoBot === true ? `${stan.ciDetal} — na GitHubie tylko check bota, bez testow` : stan.ciDetal, watki: false },
    // Bez tego warunku poprawka ostatniej tury przechodzila bez recenzji (piszemy_wirale PR #7: NEUTRAL „Review rate limited” jako zielony).
    // Projekt bez bota recenzji (punkt 39, decyzja operatora: CodeRabbit opcjonalny) nie ma recenzji czubka. Zostaje wtedy jeden
    // sygnal spoza naszego pipeline'u, CI: PR bez zadnego checka nie dostaje MERGUJ, dopoki operator nie zdecyduje o merge'u sam.
    stan.bezBota === true
      ? { nazwa: 'CI istnieje albo zgoda operatora (tryb bez bota)', ok: stan.ciBrak === false || stan.zgodaBezCi === true, jest: stan.ciBrak === false ? 'PR ma checki CI' : stan.zgodaBezCi === true ? 'brak CI, zgoda operatora' : 'brak CI i brak bota — merge wymaga decyzji operatora', watki: false }
      : { nazwa: 'recenzja bota dla czubka', ok: stan.recenzjaCzubka?.ok !== false, jest: stan.recenzjaCzubka?.powod ?? 'nie sprawdzono', watki: false },
    { nazwa: 'krotkie review duzej ostatniej tury', ok: stan.krotkieReview?.wymagane !== true, jest: stan.krotkieReview?.powod ?? 'nie dotyczy', watki: false },
    // Pozycja smoke'u, ktora ma byc zrobiona, zanim kod trafi na glowna (vibersi PR #58: sprawdzenia poprawek decyzji czekaly z dopiskiem
    // „po deployu” az na produkcje; PR #59: migracja musiala isc przed scaleniem i pamietala o tym tylko sesja).
    { nazwa: "pozycje smoke'u (przed merge'em) zrobione", ok: stan.przedMergem?.ok !== false, jest: stan.przedMergem?.powod ?? 'nie dotyczy', watki: false },
    // Punkt 64 (vibersi PR #24): poprawka czeka na ocene bota do 10 min po recenzji czubka (decyzja operatora); potem adnotacja.
    { nazwa: 'poprawki czekajace na odpowiedz bota', ok: stan.czekanieNaBota?.czekaj !== true, jest: stan.czekanieNaBota?.powod ?? 'nie dotyczy', watki: true },
  ]
}

// Wynik stan-pr.mjs (ostatnia linia stdout agenta) albo null, gdy nieczytelny.
function odczytStanuPr(stdout) {
  try {
    const stan = JSON.parse(String(stdout || '').trim().split('\n').pop() || 'null')
    return stan && Number.isInteger(stan.pr) && Array.isArray(stan.watki) ? stan : null
  } catch {
    return null
  }
}

/** @param {unknown} stdout wynik ryzyko.mjs @returns {{ obszary: any[], cofniecie: string[] } | null} null = nie policzono */
function odczytRyzyka(stdout) {
  try {
    const r = JSON.parse(String(stdout || '').trim().split('\n').pop() || 'null')
    return r && r.ok && Array.isArray(r.obszary) && Array.isArray(r.cofniecie) ? { obszary: r.obszary, cofniecie: r.cofniecie } : null
  } catch {
    return null
  }
}

// Wynik ci-pr.mjs. Nieczytelny wynik to `nieznane`: ani zielone, ani czerwone — o bramce rozstrzyga wtedy odczyt agenta.
/** @param {unknown} stdout @returns {{ stan: string, padle: any[], wToku: string[], niesprawdzone?: string[], powod?: string }} */
function odczytCi(stdout) {
  let ci
  try {
    ci = JSON.parse(String(stdout || '').trim().split('\n').pop() || 'null')
  } catch {
    ci = null
  }
  if (!ci || !['zielone', 'czerwone', 'w-toku', 'brak'].includes(ci.stan)) {
    return { stan: 'nieznane', padle: [], wToku: [], powod: String((ci && ci.powod) || stdout || 'brak wyniku ci-pr.mjs').slice(0, 200) }
  }
  // Kontrole, ktore padly w zielonym checku: nie zatrzymuja merge'a, ale operator ma o nich przeczytac w raporcie.
  const niesprawdzone = Array.isArray(ci.niesprawdzone) && ci.niesprawdzone.length ? { niesprawdzone: ci.niesprawdzone } : {}
  return { stan: ci.stan, padle: Array.isArray(ci.padle) ? ci.padle : [], wToku: Array.isArray(ci.wToku) ? ci.wToku : [], ...niesprawdzone }
}

const nazwyPadlych = (ci) => ci.padle.map((p) => p.nazwa).join(', ')

// Pozycje „(przed merge'em)” z otwarte.mjs. Brak wyniku nie moze przejsc za brak pozycji: w trybie autonomicznym merge idzie bez pytania.
/** @param {unknown} stdout @param {boolean} zrobione odpowiedz operatora z sesji */
function bramkaPrzedMergem(stdout, zrobione) {
  if (zrobione) return { ok: true, powod: 'operator potwierdzil zrobienie', lista: [] }
  let w
  try {
    w = JSON.parse(String(stdout || '').trim().split('\n').pop() || 'null')
  } catch {
    w = null
  }
  if (!w || w.ok !== true) return { ok: false, powod: `nie sprawdzono (otwarte.mjs: ${String((w && w.wyjatek) || stdout || 'brak wyniku').slice(0, 200)})`, lista: [] }
  const lista = (w.smoke && w.smoke.przedMergemLista) || []
  return lista.length ? { ok: false, powod: `do zrobienia: ${lista.length}`, lista } : { ok: true, powod: 'brak takich pozycji', lista }
}

// Decyzje i poprawki czekajace na bota nie sa kolejna tura ani pytaniem do operatora (aa-exam PR #48, #51). Nowy zarzut bota wraca.
function watkiPoStanie(watki, stan) {
  const poza = new Map((stan?.watki || []).filter((w) => w.stan !== 'otwarty').map((w) => [w.id, w]))
  const zostaja = []
  const rozstrzygniete = []
  const czekajaNaBota = []
  for (const w of watki) {
    const zapis = poza.get(w.id)
    if (!zapis || w.nowyZarzut === true) zostaja.push(w)
    else (zapis.stan === 'rozstrzygniety' ? rozstrzygniete : czekajaNaBota).push({ id: w.id, plik: w.plik, decyzja: zapis.decyzja })
  }
  return { zostaja, rozstrzygniete, czekajaNaBota }
}

// Licznik tur skilla ginie z sesja (aa-exam PR #51): rzadzi wieksza z wartosci, a tura nie moze sie cofnac ponizej commitow PR.
// Numer tury liczymy z commitow `fix(pr): tura N`: tura z samymi odpowiedziami (bez commita) nie zuzywa sufitu (punkt 65,
// vibersi PR #24: tura 2 odpisala w jednym watku, a po turze 3 nie bylo juz zapasu). Bez czytelnego stanu — numer ze skilla.
function turaZeStanu(tura, stan) {
  return stan ? stan.tury + 1 : tura
}

// Duza albo ryzykowna ostatnia tura nie miala naszego review (aa-exam PR #51: +814 linii, cicha utrata odpowiedzi).
function krotkieReviewTury(stan, wykonane) {
  const t = stan?.ostatniaTura
  if (!t || !t.wymagaReview || wykonane === true) return { wymagane: false }
  return { wymagane: true, commit: t.sha, commity: t.commity || [t.sha], plikiKodu: t.plikiKodu, powod: `tura ${t.sha.slice(0, 8)}: +${t.dodane} linii kodu${t.ryzykowne.length ? `, pliki wrazliwe: ${t.ryzykowne.join(', ')}` : ''} — krotkie review przed bramka` }
}

// Bramka zwracala liste faktow bez werdyktu i zaden epizod nie doszedl do merge'a (ETAP1B §4). Werdykt rozroznia warunek
// naprawialny kolejna tura (watki napraw) od wymagajacego czlowieka (watki do-operatora, sufit tur, CI, konflikt).
// Watek `odrzuc` bez naszej odpowiedzi (P19, vibersi PR #2): bramka merge'a widzi go jako nierozwiazany defekt (napraw), wiec
// `zbierz` nie moze dac MERGUJ — tura z samymi odpowiedziami odblokowuje merge. `watkiOdrzucBezOdpowiedzi` liczy tylko zbierz.
const REK_CZERWONE_CI = 'KOLEJNA TURA (czerwone CI)'

function rekomendacja(stan, turyWykonane) {
  if (stan.watkiDoOperatora > 0) return `DECYZJA OPERATORA — ${stan.watkiDoOperatora} watkow wymaga decyzji produktowej`
  if (stan.watkiNapraw > 0) {
    return turyWykonane < SUFIT_TUR
      ? `KOLEJNA TURA — ${stan.watkiNapraw} watkow do naprawy (tura ${turyWykonane + 1} z ${SUFIT_TUR})${stan.ciPadle ? `; czerwone CI: ${stan.ciPadle}` : ''}`
      : `DECYZJA OPERATORA — sufit ${SUFIT_TUR} tur wyczerpany, ${stan.watkiNapraw} watkow do naprawy zostalo`
  }
  const bezOdpowiedzi = stan.watkiOdrzucBezOdpowiedzi || 0
  if (bezOdpowiedzi > 0) {
    return turyWykonane < SUFIT_TUR
      ? `KOLEJNA TURA (tylko odpowiedzi) — ${bezOdpowiedzi} watkow odrzuc bez naszej odpowiedzi; bramka merge'a liczy je jako napraw (tura ${turyWykonane + 1} z ${SUFIT_TUR})`
      : `DECYZJA OPERATORA — sufit ${SUFIT_TUR} tur wyczerpany, ${bezOdpowiedzi} watkow odrzuc bez naszej odpowiedzi — odpowiedz w nich recznie z dokumentem decyzji`
  }
  // Czerwone CI bez uwag bota tez jest do naprawy. Nie zuzywa sufitu: sufit ogranicza rundy z botem, a CI ma jednoznaczny wynik.
  if (stan.ciPadle) return `${REK_CZERWONE_CI} — ${stan.ciPadle}`
  const blokady = warunkiMerge(stan).filter((w) => !w.ok && !w.watki)
  if (blokady.length) return `NIE MERGUJ — ${blokady.map((w) => `${w.nazwa} (jest: ${w.jest})`).join('; ')}`
  if (stan.czekanieNaBota?.czekaj === true) return `CZEKAJ NA BOTA — ${stan.czekanieNaBota.powod}; po ${stan.czekanieNaBota.resztaMin} min etap merge jeszcze raz`
  return 'MERGUJ'
}

// Raport tury: dane plik:linia | zarzut | uzasadnienie sa w watki[] z etapu zbierz, a naprawa zwraca same id —
// brakowalo zlaczenia (ETAP1B §4). Tabela idzie do rozmowy, nie na dysk: commit raportu wywolalby kolejna recenzje bota.
function komorka(tekst) {
  return String(tekst || '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')
}

function decyzjaWatku(w, naprawa) {
  if (naprawa.naprawione.includes(w.id)) return 'naprawiony'
  if (naprawa.odrzucone.includes(w.id)) return 'odrzucony'
  if (naprawa.nieruszone.includes(w.id)) return 'nieruszony'
  if (w.klasa === 'do-operatora') return 'do operatora'
  return 'pominiety'
}

function tabelaTury(tura, watki, naprawa) {
  return [
    `| Tura ${tura}: plik:linia | zarzut | decyzja | uzasadnienie |`,
    '|---|---|---|---|',
    ...watki.map((w) => `| ${komorka(w.plik)} | ${komorka(w.streszczenie)} | ${decyzjaWatku(w, naprawa)} | ${komorka(w.uzasadnienie)} |`),
  ].join('\n')
}

// CLAUDE.md oferty urosl 3,4k -> 89,7k zn w 4 tygodnie (~4,3k na PR), a czyta go kazdy builder i reviewer. Prog przyrostu
// na jedno zadanie (decyzja operatora 2026-10-02: bez sufitu bezwzglednego); skrocenie zawsze przechodzi.
const PRZYROST_CLAUDE_MD = 2000

function bramkaClaudeMd(znPrzed, znPo) {
  if (!Number.isInteger(znPrzed) || !Number.isInteger(znPo)) return `brak pomiaru rozmiaru CLAUDE.md (przed: ${znPrzed}, po: ${znPo})`
  const przyrost = znPo - znPrzed
  if (przyrost <= PRZYROST_CLAUDE_MD) return null
  return `CLAUDE.md urosl o ${przyrost} zn (${znPrzed} -> ${znPo}), prog przyrostu na zadanie ${PRZYROST_CLAUDE_MD} zn`
}

// Pole zmienia skrypt, nie agent z wolnej reki: bootstrap autopilota czyta je dokladnie (`^claude_md: `). Kod 3 = pola
// `do-uzgodnienia` nie ma. Sciezka pochodzi z wyniku agenta, wiec przed wklejeniem do powloki — wylacznie nazwa pliku.
function komendaUzgodnienia(plik) {
  if (!/^docs\/decisions\/[\w.-]+\.md$/.test(plik || '')) return null
  return `node -e 'const fs=require("fs");const p=process.argv[1];const t=fs.readFileSync(p,"utf8");const n=t.replace(/^claude_md: do-uzgodnienia$/m,"claude_md: uzgodniono");if(n===t){console.error("brak pola claude_md: do-uzgodnienia w "+p);process.exit(3)}fs.writeFileSync(p,n)' ${plik}`
}
// Kalibracja (PR 2, 4, 16 oferty-online vs klasyfikacja-574.csv): 19 z 23 uwag nie-defektow dostalo od agenta P3 zamiast 0
// (12x prog-rozmiaru). Te klasy z definicji nie sa defektem — wage ustawia JS, agent ocenia wage tylko tam, gdzie jest skutek.
const KLASY_NIE_DEFEKT = ['prog-rozmiaru', 'preferencja-bota', 'teza-obalona', 'odpowiedz-bota']

function wagaWatku(w) {
  return KLASY_NIE_DEFEKT.includes(w.klasaBledu) ? '0' : w.waga
}

// PR wieloczesciowy (P20 S2). vibersi etap 3: 172 pliki do recenzji (> 150, limit bota) — podzial reczny po fazie 3:
// PR #3 z galezi od 909f669 (93), PR #4 po rebase --onto origin/main 909f669 (121). Tabela czesci powstaje w archiwizacji
// (czesci.mjs, sekcja „## Części PR” podsumowania); z niej JS liczy galaz, commity ciecia i rebase — agent je tylko wykonuje.
const SHA = /^[0-9a-f]{7,40}$/
const CZUBEK = 'czubek gałęzi'

function czesciZTabeli(tekst) {
  const wiersze = []
  for (const linia of String(tekst || '').split('\n')) {
    const k = linia.trim().replace(/^\||\|$/g, '').split('|').map((x) => x.replace(/[`*]/g, '').trim())
    if (k.length < 5 || !/^\d+$/.test(k[0])) continue
    wiersze.push({ czesc: Number(k[0]), fazy: k[1], od: k[2], do: k[3] === CZUBEK ? null : k[3], pliki: k[4] })
  }
  // fazy i pliki ida do tytulu PR i logu — tylko liczby (tabele mozna tez zapisac recznie, SKILL dev-docs-complete 7a).
  const zgodne = wiersze.length > 1 && wiersze.every((w, i) => w.czesc === i + 1 && SHA.test(w.od) && /^\d+(?:[–-]\d+)?$/.test(w.fazy) && /^\d+$/.test(w.pliki)
    && (i === wiersze.length - 1 ? w.do === null : SHA.test(w.do || '')) && (!i || w.od === wiersze[i - 1].do))
  return zgodne ? wiersze.map((w) => ({ ...w, pliki: Number(w.pliki) })) : null
}

// Bot recenzuje czesc ponizej limitu planu Pro (kopia PROG_PLIKOW_PR z .claude/scripts/pr/rozmiar.mjs).
const PROG_CZESCI = 150

// E5-6 (vibersi etap 5, cz. 3): liczba w tabeli czesci pochodzi z archiwizacji, a commity smoke'u po archiwum dochodza do
// ostatniej czesci (122 -> 152) — bot pominal recenzje i poprawka bezpieczenstwa nie weszla na main. Start przelicza czubek
// czesci skryptem (filtry .coderabbit.yaml); wynik >= progu zatrzymuje start przed pushem.
function rozmiarCzesci(stdout, cz, bezBota = false) {
  const kto = cz.czesc ? `część ${cz.czesc}` : 'PR'
  let r
  try {
    r = JSON.parse(String(stdout || '').trim().split('\n').pop() || 'null')
  } catch (e) {
    r = { wyjatek: `JSON: ${e.message}` }
  }
  if (!r || !Number.isInteger(r.doRecenzji)) {
    const przyczyna = (r && r.wyjatek) || (r ? 'brak liczbowego pola doRecenzji' : 'brak JSON-a')
    return { pliki: null, blad: `pomiar rozmiaru ${cz.czesc ? `części ${cz.czesc}` : 'PR'} nieczytelny (rozmiar.mjs: ${przyczyna}) — sprawdź gałąź feature/<zadanie>${cz.czesc ? ' i commit cięcia z tabeli „Części PR”' : ''}` }
  }
  if (r.doRecenzji < PROG_CZESCI) return { pliki: r.doRecenzji, blad: null }
  // Prog to limit recenzji bota. Bez bota (punkt 39) nikt nie pominie recenzji z powodu rozmiaru, wiec start idzie dalej z uwaga.
  if (bezBota) return { pliki: r.doRecenzji, blad: null, uwaga: `${kto} ma ${r.doRecenzji} plików (próg recenzji bota ${PROG_CZESCI} nie obowiązuje w trybie bez bota)` }
  // Jedyna droga wykonalna w pipeline: cięcie na commicie archiwizacji (commity po nim = smoke) — nowa ostatnia część.
  const tabela = cz.czesc
    ? `wiersz części ${cz.czesc} kończy się na nim, nowy wiersz ${cz.czesc + 1} od niego do czubka gałęzi`
    : 'część 1 od bazy do niego, część 2 od niego do czubka gałęzi'
  return {
    pliki: r.doRecenzji,
    blad: `${kto} ma ${r.doRecenzji} plików do recenzji (${cz.pliki == null ? '' : `tabela przy archiwizacji: ${cz.pliki}, `}limit bota ${PROG_CZESCI}) — bot pominie recenzję. `
      + `Dodatkowa część z cięciem na commicie archiwizacji (pole archiwum z po-archiwum.mjs): ${tabela} w tabeli „## Części PR” podsumowania `
      + `(liczby plików z rozmiar.mjs --baza/--czubek), commit tabeli na feature/<zadanie>, potem /dev-pr 3 --bez-merge --czesc ${cz.czesc || 1}`,
  }
}

// Start przed liczeniem rozmiaru. Niewypchniety main pokazywal „500 plikow, podziel PR”, choc przyczyna byla inna (piszemy_wirale,
// 02.11), a brak albo stary config bota dawal ture szumu przed pierwszym realnym bledem (piszemy_wirale PR #7, aa-exam PR #50).
function odczytKontraktu(stdout) {
  try {
    return JSON.parse(String(stdout || '').trim().split('\n').pop() || 'null')
  } catch {
    return null
  }
}

function bramkaStartu(pomiar, opcje) {
  const kontrakt = odczytKontraktu(pomiar.kontraktBota)
  const ostrzezenia = kontrakt?.ostrzezenia || []
  if (Number.isInteger(pomiar.niewypchnieteGlowna) && pomiar.niewypchnieteGlowna > 0 && !opcje.zGlowna) {
    return {
      ostrzezenia, pola: { niewypchnieteGlowna: pomiar.niewypchnieteGlowna },
      powod: `gałąź główna ma ${pomiar.niewypchnieteGlowna} commitów bez origin, które pojadą w tym PR i zawyżą jego rozmiar`,
      naprawa: "Wypchnij główną (push może oznaczać deploy, więc to decyzja operatora) albo potwierdź, że jadą w tym PR: etap start z zGlowna: true.",
    }
  }
  // Weryfikacja partii, punkt 55 (stara dziura): nieczytelny wynik kontrakt-bota.mjs (pusty tekst, blad, JSON bez odstepstwa)
  // dawal powod: null — start szedl bez sprawdzenia configu, jak przy nieczytelnym rozmiar.mjs nie idzie. Teraz STOP z ta sama
  // droga decyzji co przy odstepstwach (pole konfigBota: /coderabbit-setup, bezKonfigu albo bezBota).
  if (!Array.isArray(kontrakt?.odstepstwa) && !opcje.bezKonfigu && !opcje.bezBota) {
    const powod = `nie udało się sprawdzić configu bota (kontrakt-bota.mjs: ${String(pomiar.kontraktBota ?? '').trim().slice(0, 200) || 'pusty wynik'})`
    return {
      ostrzezenia, pola: { konfigBota: { plik: null, odstepstwa: [powod], ostrzezenia: [] } }, powod,
      naprawa: 'Uruchom `node .claude/scripts/pr/kontrakt-bota.mjs` i usuń przyczynę błędu, albo decyzja operatora: etap start z bezKonfigu: true albo z bezBota: true.',
    }
  }
  if (kontrakt?.odstepstwa?.length && !opcje.bezKonfigu && !opcje.bezBota) {
    return {
      ostrzezenia, pola: { konfigBota: kontrakt },
      powod: `config bota niezgodny z kontraktem pipeline'u: ${kontrakt.odstepstwa.join('; ')}`,
      naprawa: '/coderabbit-setup (nadpisanie po potwierdzeniu) i commit na tej gałęzi, albo decyzja operatora: etap start z bezKonfigu: true (bot działa mimo odstępstw) albo z bezBota: true (projekt bez bota recenzji, /dev-pr --bez-bota).',
    }
  }
  return { ostrzezenia, pola: {}, powod: null, naprawa: null }
}

// Wynik agenta przygotowania sprawdzany w JS: status, galaz, walidacja po rebase'ie i push — kazdy osobno w powodzie.
const INDEKS_WIEDZY = 'docs/learned-patterns.md'
const SUMA_MIGRACJI = 'supabase/migrations.sum'
const PLIKI_GENEROWANE = [INDEKS_WIEDZY, SUMA_MIGRACJI]
// Rebase'ow z regeneracja plikow generowanych na jedno przygotowanie: kazda regeneracja dokancza caly rebase albo staje na
// innym pliku, wiec druga proba to juz nowy konflikt w nich po STOP-ie operatora — trzecia oznacza petle.
const MAKS_REGENERACJI_INDEKSU = 2

/** @param {string[]} konflikty @returns {boolean} konflikt rebase'u wylacznie w plikach generowanych (indeks wiedzy, suma migracji) */
function tylkoPlikiGenerowane(konflikty) {
  return Array.isArray(konflikty) && konflikty.length > 0 && konflikty.every((k) => PLIKI_GENEROWANE.includes(k))
}

function bladPrzygotowania(przyg, galaz) {
  if (przyg.status !== 'OK') return przyg.powod || `status ${przyg.status} bez powodu`
  if (przyg.galaz !== galaz) return `biezaca galaz ${przyg.galaz}, oczekiwana ${galaz}`
  if (przyg.rebase !== 'nie-dotyczy' && przyg.walidacja === 'FAIL') return `walidacja po rebase'ie FAIL: ${przyg.walidacjaDetal || 'bez detalu'}`
  if (!przyg.push) return `push: ${przyg.pushDetal}`
  return null
}

// Galaz i rebase czesci N z M. Czesc nieostatnia: galaz <feature>-czN na jej commicie konca; od czesci 2 — rebase jej commitow
// (od..do) na glowna. Ostatnia: rebase galezi zadania od ostatniego ciecia na glowna (po squashu poprzednich czesci).
function planCzesci(czesci, czesc, zadanie) {
  if (!czesci) return { blad: 'brak tabeli „## Części PR” w podsumowaniu zadania na gałęzi feature/' + zadanie + ' (czesci.mjs w archiwizacji) — zadanie idzie jednym PR: /dev-pr bez --czesc' }
  const c = czesci.find((x) => x.czesc === czesc)
  if (!c) return { blad: `część ${czesc} spoza tabeli (części 1–${czesci.length})` }
  const ostatnia = czesc === czesci.length
  return {
    blad: null, czesc, czesci: czesci.length, fazy: c.fazy, pliki: c.pliki, ostatnia,
    galaz: ostatnia ? `feature/${zadanie}` : `feature/${zadanie}-cz${czesc}`,
    doSha: c.do, rebaseOd: czesc > 1 ? c.od : null, poprzednia: czesc > 1 ? `feature/${zadanie}-cz${czesc - 1}` : null, od: c.od,
    // Poczatek poprzedniej czesci: bez roznic do poczatku tej = poprzednia jest juz na glownej (czesci.mjs, `scalona`).
    odPoprzedniej: czesc > 1 ? czesci[czesc - 2].od : null,
  }
}

// E5-5 (vibersi PR #9): watek odlozony „do cz. 3” zostal otwarty na zmergowanym PR — kolejna czesc go nie widziala.
// Start czesci N > 1 zbiera nierozwiazane watki PR czesci 1..N-1 do opisu PR i wyniku etapu.
function watkiPoprzednich(cz, zadanie) {
  const galezie = Array.from({ length: cz.czesc - 1 }, (_, i) => `feature/${zadanie}-cz${i + 1}`)
  return `OTWARTE WATKI POPRZEDNICH CZESCI: PR kazdej czesci = ${galezie.map((g) => `\`gh pr list --state merged --head ${g} --json number,url -q '.[0]'\``).join(', ')};
watki = zapytanie GraphQL reviewThreads z bloku gh, tylko isResolved:false. Kazdy taki watek:
otwarteWatkiPoprzednich[] = {pr, plik (path:line), streszczenie (jedno zdanie z pierwszego komentarza), url (pierwszego komentarza)},
a w opisie PR sekcja \`## Otwarte wątki poprzednich części\` z linia \`- PR #<pr> <plik> — <streszczenie> (<url>)\` na watek
(brak = sekcji nie dodajesz). Watkow nie rozwiazujesz i nie odpowiadasz w nich.\n`
}

// Punkt 63 (vibersi PR #24): uwaga z recenzji ogolnej bota nie ma watku. Decyzja operatora dla niej padala (mutacja odpowiedzi
// w watku dla id recenzji = NOT_FOUND), a pozycja wracala losowo: raz pominieta, raz „odrzuc bez odpowiedzi”, ktorej nie da sie spelnic.
// Id recenzji GraphQL ma prefiks PRR_ (watek: PRRT_); zbierz daje tez id syntetyczne „(recenzja ogolna) …”.
function czyOgolna(w) {
  const id = String(w.id || '')
  return id.startsWith('PRR_') || id.startsWith('(recenzja ogolna)') || String(w.plik || '').startsWith('(recenzja ogolna)')
}

// Pozycje ogolne poza tura: z recenzji starszego commitu (bot nie powtorzyl ich przy czubku) i z decyzja zapisana komentarzem PR.
function podzialOgolnych(watki, czubek) {
  const zostaja = []
  const stareOgolne = []
  const rozstrzygnieteOgolne = []
  for (const w of watki) {
    if (!czyOgolna(w)) zostaja.push(w)
    else if (w.decyzjaKomentarzem === true) rozstrzygnieteOgolne.push({ id: w.id, plik: w.plik, streszczenie: w.streszczenie })
    else if (czubek && w.commitRecenzji && w.commitRecenzji !== czubek) stareOgolne.push({ id: w.id, plik: w.plik, streszczenie: w.streszczenie })
    else zostaja.push(w)
  }
  return { zostaja, stareOgolne, rozstrzygnieteOgolne }
}

// Decyzja o watku idzie odpowiedzia w watku; o uwadze z recenzji ogolnej — komentarzem PR ze znacznikiem, ktory czyta zbierz.
function wpisDecyzji(d) {
  const ogolna = czyOgolna(d)
  const znacznik = ogolna ? '<!-- dev-pr:{"decyzja":"operator","ogolna":true} -->' : '<!-- dev-pr:{"decyzja":"operator"} -->'
  const tytul = ogolna ? `Decyzja operatora (uwaga z recenzji ogólnej${d.streszczenie ? `: ${String(d.streszczenie).trim()}` : ''})` : 'Decyzja operatora'
  return { id: d.id, tryb: ogolna ? 'komentarz-pr' : 'watek', body: `${tytul}: ${String(d.tresc).trim()}\n\n${znacznik}` }
}

// Krok CLAUDE.md po czesci nieostatniej nie startuje: plik decyzji zadania jedzie w ostatniej czesci (vibersi PR #3: STOP
// „brak pliku decyzji”).
function claudeMdCzesci(czesc, czesci) {
  return Number.isInteger(czesc) && Number.isInteger(czesci) && czesc < czesci
    ? `część ${czesc} z ${czesci} — CLAUDE.md uzgadnia się po merge'u ostatniej części (plik decyzji jest w niej)`
    : null
}

// Petla tur (analiza autopilota 2026-12, punkt 3). Czekanie na bota idzie oknami: komenda agenta ma twardy limit 600 s,
// wiec jedno okno to `--limit-min 8`, a limit czekania to kilka okien pod rzad.
const OKNO_CZEKANIA_MIN = 8
const LIMIT_CZEKANIA_MIN = 20
const LIMIT_CZEKANIA_NAJWYZEJ = 120

function limitCzekania(minuty) {
  return Number.isFinite(minuty) && minuty >= 1 ? Math.min(Math.round(minuty), LIMIT_CZEKANIA_NAJWYZEJ) : LIMIT_CZEKANIA_MIN
}

function oknaCzekania(limitMin) {
  return Math.max(1, Math.ceil(limitMin / OKNO_CZEKANIA_MIN))
}

// Zgoda operatora na prosby `@coderabbitai review` po limicie planu bota (28.12: trzy PR-y staly od 1 do 5 godzin, bo czekaly na czlowieka).
// Jedno wywolanie agenta to najwyzej OKNA_LIMITU okien, potem petla sprawdza CI i czeka dalej. Na jeden czubek najwyzej ok. 3 h.
const OKNA_LIMITU = 6
const MAKS_CZEKAN_NA_LIMIT = 4
// Naprawy samego czerwonego CI na jedno wywolanie petli.
const MAKS_NAPRAW_CI = 2
// Bot nie zrecenzowal czubka, ale PR jest otwarty i GitHub odpowiada: czerwone CI da sie naprawiac bez recenzji.
const STANY_CZEKANIA_NA_BOTA = ['limit', 'limit-recenzji', 'czeka-na-limit', 'pauza', 'pominieta', 'blad']

// Pierwszy wiersz raportu dla sesji. Pole trzymalo rekomendacje ostatniego zebrania, wiec przy statusie BOT raport zaczynal sie od
// „KOLEJNA TURA”, choc naprawiac nie bylo czego (vibersi PR #59).
/** @param {string} status @param {{ powod?: string, stanBota?: string | null, zZbierania: string | null, zBramki?: string | null }} fakty */
function rekomendacjaPetli(status, { powod, stanBota, zZbierania, zBramki }) {
  if (status === 'BOT' && STANY_CZEKANIA_NA_BOTA.concat('gotowa').includes(stanBota || '')) return `CZEKAJ NA BOTA — ${powod}`
  if (status !== 'OK') return `NIE MERGUJ — ${powod}`
  // Bramka liczy po zebraniu i zna wiecej (CI z tej chwili, pozycje „przed merge'em”, krotkie review); nie zna tylko watkow do operatora.
  if (String(zZbierania || '').startsWith('DECYZJA OPERATORA')) return zZbierania
  return zBramki || "NIE MERGUJ — bramka merge'a bez wyniku"
}

/** Padle checki bez tych, ktore naprawiacz uznal za przyczyne poza kodem („<check>: <przyczyna>”). @param {any[]} padle @param {string[]} nieruszone */
function padleDoNaprawy(padle, nieruszone) {
  return padle.filter((p) => !nieruszone.some((n) => n.startsWith(`${p.nazwa}:`)))
}

// Wynik czekaj-na-bota.mjs (ostatnia linia stdout agenta). Nieczytelny wynik to stan, ktory konczy petle bez zmian w kodzie.
// `limit` po kilku oknach niesie w powodzie minuty ostatniego okna, wiec JS podaje laczny czas czekania.
function odczytCzekania(stdout, limitMin) {
  let wynik
  try {
    wynik = JSON.parse(String(stdout || '').trim().split('\n').pop() || 'null')
  } catch {
    wynik = null
  }
  if (!wynik || typeof wynik.stan !== 'string') {
    return { stan: 'blad-odczytu', powod: `czekaj-na-bota.mjs bez czytelnego wyniku: ${String(stdout || '(pusto)').slice(0, 200)}`, sha: null }
  }
  if (wynik.stan === 'limit') return { ...wynik, powod: `bot nie odpowiedzial w ciagu ${oknaCzekania(limitMin) * OKNO_CZEKANIA_MIN} min (${wynik.powod || 'brak powodu'})` }
  return wynik
}

// Watki wszystkich tur jednego wywolania petli: klasyfikacja z ostatniego zebrania, token z pierwszego. Token niesie czubek PR
// z chwili, gdy bot skomentowal kod; telemetria liczy na nim blame linii watku (po turze napraw linia ma juz commit poprawki).
function dolaczWatki(zebrane, watki) {
  for (const w of watki) zebrane.set(w.id, { ...w, token: zebrane.get(w.id)?.token ?? w.token })
  return zebrane
}

// Konflikt rebase'u wylacznie w dokumentach: sesja laczy obie tresci bez pytania (dashboard 28.12: operator dostal pytanie o dwa wpisy
// dopisane w tym samym miejscu known-issues). Kod i pliki sterujace poza docs/ zostaja decyzja operatora.
/** @param {string[]} konflikty */
function tylkoDokumenty(konflikty) {
  return Array.isArray(konflikty) && konflikty.length > 0 && konflikty.every((k) => /^docs\/.+\.md$/.test(k))
}

// Skrot tury do wyniku petli: liczby zamiast list id (sesja glowna dostaje tabele tury, nie surowe wyniki agentow).
function skrotTury(tura, naprawa) {
  const ile = (pole) => (Array.isArray(naprawa[pole]) ? naprawa[pole].length : 0)
  return {
    tura, status: naprawa.status, naprawione: ile('naprawione'), odrzucone: ile('odrzucone'), nieruszone: ile('nieruszone'),
    walidacja: naprawa.walidacja ?? null, walidacjaDetal: naprawa.walidacjaDetal ?? null, commit: naprawa.commit ?? null, push: naprawa.push ?? null,
    ...(naprawa.zamknieteWpisy && naprawa.zamknieteWpisy.length ? { zamknieteWpisy: naprawa.zamknieteWpisy } : {}),
  }
}

// ── Koniec decyzji dev-pr ─────────────────────────────────────────────────

// ── Wejscie ───────────────────────────────────────────────────────────────

const etap = (args && args.etap) || 'start'
const zadanie = args && args.zadanie
const tura = (args && Number.isInteger(args.tura)) ? args.tura : 1
const auto = !!(args && args.auto)
// Lista id watkow wybranych przez operatora (tryb interaktywny). null = tryb autonomiczny,
// wybor liczy sam agent naprawy wg rubryki (napraw + napraw-szerzej).
const wybor = (args && Array.isArray(args.wybor)) ? args.wybor : null
const watkiWejsciowe = (args && Array.isArray(args.watki)) ? args.watki : []
// Etap compound: watki otwarte po suficie tur albo odlozone „do czesci N+1” — nosnik w known-issues.md zadania (E5-5).
const odlozone = (args && Array.isArray(args.odlozone)) ? args.odlozone : []
const tokenWejsciowy = (args && typeof args.token === 'string') ? args.token : null
// Etap merge: ile tur napraw juz wykonano (licznik skilla) — rekomendacja odroznia KOLEJNA TURE od sufitu.
const turyWykonane = (args && Number.isInteger(args.turyWykonane)) ? args.turyWykonane : 0
// PR wieloczesciowy: numer czesci i liczba czesci (z wyniku etapu start) — zbierz oddaje czesc do telemetrii (run.pr.czesc).
const czesc = (args && Number.isInteger(args.czesc) && args.czesc >= 1) ? args.czesc : null
const czesci = (args && Number.isInteger(args.czesci)) ? args.czesci : null
const bezPusha = !!(args && args.bezPusha)
// W35 (pilot mobile, run 4, 12.11): zakaz doklejony za krokiem PUSH nie zatrzymal agenta — `/dev-pr --claude-md --bez-push`
// wypchnal commit na glowna i zwrocil push true. W trybie bez pusha krokow CI glownej i PUSH nie ma w poleceniu, a JS
// zglasza push mimo trybu (pushMimoBezPusha), zamiast ufac jednemu zdaniu w prompcie.
const KROK_BEZ_PUSHA = `BEZ PUSHA (decyzja operatora, bo push na glowna to deploy): nie uruchamiaj \`git push\`, \`git fetch\` ani \`gh run\`;
   ciGlownej "nie-dotyczy", push false, pushDetal "bez pushu: decyzja operatora".`
/** Kroki po commicie etapow claude-md i compound: CI glownej i push, a w trybie bez pusha jeden krok bez nich. @param {number} nr */
function krokiPoCommicie(nr) {
  return bezPusha ? `${nr}. ${KROK_BEZ_PUSHA}` : `${nr}. ${KROK_CI_GLOWNEJ}\n${nr + 1}. ${KROK_PUSH}`
}
// Analiza runu 4 (13.11): samo pole push z wyniku to slowo agenta, ktory pushowal — agent, ktory wypchnie i zwroci push false,
// przeszedlby bez sladu. Osobny agent pomiaru pyta gita, czy commit jest na zdalnej galezi (push aktualizuje `origin/<galaz>`
// lokalnie, wiec bez `git fetch`).
const POMIAR_PUSHA = {
  type: 'object',
  additionalProperties: false,
  properties: { zdalne: { type: 'array', items: { type: 'string' }, description: 'linie wyjscia git branch -r --contains; puste wyjscie = []' } },
  required: ['zdalne'],
}
/** @param {string} nazwaEtapu @param {{ push?: boolean, commit?: string | null } | null} w @returns {Promise<boolean>} */
async function pushMimoBezPusha(nazwaEtapu, w) {
  if (!bezPusha || !w) return false
  /** @type {string[]} */
  let zdalne = []
  if (w.commit && /^[0-9a-f]{7,40}$/.test(w.commit)) {
    const pomiar = await agent(
      `Uruchom w korzeniu repo dokladnie jedno polecenie: \`git branch -r --contains ${w.commit}\`. zdalne = linie wyjscia bez spacji
na brzegach; puste wyjscie = []. Niczego nie zmieniaj i nie uruchamiaj \`git fetch\` ani \`git push\`. Zwroc obiekt zgodny ze schematem.`,
      { schema: POMIAR_PUSHA, agentType: 'klasa-mechaniczny-pomiar', label: `pr:${nazwaEtapu}-pomiar-pusha:${zadanie}` }
    )
    if (pomiar) zdalne = pomiar.zdalne
    else log(`/dev-pr ${nazwaEtapu}: UWAGA — pomiar pushu nie zwrocil wyniku; sprawdz recznie \`git branch -r --contains ${w.commit}\` (puste wyjscie = commit lokalny)`)
  }
  if (w.push !== true && !zdalne.length) return false
  log(`/dev-pr ${nazwaEtapu}: UWAGA — commit ${w.commit} WYPCHNIETY mimo trybu bez pusha (--bez-push)${zdalne.length ? `: jest na ${zdalne.join(', ')}` : ''}; sprawdz origin i CI glownej`)
  return true
}
// Etap start: operator swiadomie wiezie niewypchniete commity glownej w tym PR albo idzie bez poprawnego configu bota.
const zGlowna = !!(args && args.zGlowna)
const bezKonfigu = !!(args && args.bezKonfigu)
// Projekt bez bota recenzji (punkt 39): start nie sprawdza configu bota ani progu jego recenzji, bramka merge'a nie czeka na
// recenzje czubka, compound nie ma uwag bota do opisania. Tryb wlacza operator (skill: --bez-bota), nigdy wykrywanie.
const bezBota = !!(args && args.bezBota)
// Etap merge w trybie bez bota: operator zgodzil sie na merge PR bez zadnego checka CI.
const zgodaBezCi = !!(args && args.zgodaBezCi)
const reviewOstatniejTury = !!(args && args.reviewOstatniejTury)
// Etap merge i tury: operator zrobil pozycje smoke'u z dopiskiem „(przed merge'em)” i potwierdzil to w sesji.
const przedMergemZrobione = !!(args && args.przedMergemZrobione)
// Etap tury: zgoda operatora na prosby o recenzje po limicie planu bota (zapisana w .claude/projekt.json albo dana dla tego PR).
const prosby = !!(args && args.prosby)
// Etap compound: zalecenia z raportu PR („poprawic przed wlaczeniem”), ktore maja wrocic jako pozycje smoke'u.
const zalecenia = (args && Array.isArray(args.zalecenia)) ? args.zalecenia : []
const decyzje = (args && Array.isArray(args.decyzje)) ? args.decyzje : []

if (zadanie && !/^[\w.-]+$/.test(zadanie)) {
  return { status: 'BLAD', powod: `args.zadanie "${zadanie}" — nazwa katalogu zadania (litery, cyfry, . _ -); trafia do komend git w poleceniach agentow` }
}
if (!zadanie) {
  return { status: 'BLAD', powod: 'Brak args.zadanie — workflow nie wie, ktorego zadania dotyczy pull request. Wolaj go przez skill /dev-pr.' }
}

phase('PR')

const KOMENDA_STANU = `node .claude/scripts/pr/stan-pr.mjs`

// ── Etap: start (Faza 0 — bramka wejscia + utworzenie PR) ─────────────────

if (etap === 'start') {
  /** Czesc PR (args.czesc): galaz i rebase liczy JS z tabeli czesci; null = zadanie jednym PR. */
  let cz = null
  // Tabele czytamy takze bez --czesc: zadanie z czesciami wyslane jednym PR to PR ponad limitem bota (vibersi etap 3: 172).
  const t = await agent(
    `Odczytaj tabele czesci PR zadania "${zadanie}". Niczego nie zmieniaj.
1. galazZadania = czy \`git rev-parse --verify --quiet refs/heads/feature/${zadanie}\` zwraca SHA.
2. tabela = stdout 1:1 komendy (pusty stdout albo blad = pusty string):
   \`git show 'feature/${zadanie}:docs/completed/${zadanie}/${zadanie}-podsumowanie.md' | awk '/^## Części PR/{f=1;next} f&&/^## /{exit} f'\`
Zwroc obiekt zgodny ze schematem.`,
    { schema: CZESCI_TABELA, agentType: 'klasa-mechaniczny', label: `pr:czesci:${zadanie}` }
  )
  if (!t) return { status: 'BLAD', etap, powod: 'Odczyt tabeli czesci PR zwrocil null (agent padl).' }
  const tabelaCzesci = czesciZTabeli(t.tabela)
  if (!czesc && tabelaCzesci) {
    // Komendy powrotu w powodach i polach `naprawa` tego etapu to tryb autonomiczny bez merge'a: komenda bez liczby tur prowadzila
    // operatora w tryb interaktywny (piszemy_wirale 08.11), a liczba tur bez --bez-merge to merge bez pytania.
    // Numer z linii „Wysylka po smoke'u” pod tabela: czesc scalona w trakcie zadania nie jest juz do wyslania (dashboard E6).
    const pierwsza = /--czesc (\d+)/.exec(t.tabela)?.[1] ?? 1
    const powod = `zadanie ma ${tabelaCzesci.length} części PR (tabela „Części PR” w podsumowaniu) — wysyłka /dev-pr 3 --bez-merge --czesc ${pierwsza}, potem kolejne`
    log(`/dev-pr: STOP — ${powod}`)
    return { status: 'STOP', etap, powod }
  }
  if (czesc) {
    if (!t.galazZadania) return { status: 'STOP', etap, czesc, powod: `brak lokalnej gałęzi feature/${zadanie} — tabela części i commity cięcia są na niej (git fetch, git switch feature/${zadanie})` }
    cz = planCzesci(tabelaCzesci, czesc, zadanie)
    if (cz.blad) return { status: 'STOP', etap, czesc, powod: cz.blad }
  }
  // Rozmiar do recenzji bota liczy skrypt przed pushem (E5-6). Czubek czesci: ostatnia = galaz zadania (z commitami po archiwum),
  // nieostatnia = commit ciecia; galaz juz po rebase'ie (ciecie poza historia) — baza = merge-base z origin/main. Jeden PR:
  // biezaca galaz od merge-base z origin/main (commity smoke'u przesuwaja go ponad limit tak samo).
  const czubek = cz ? (cz.ostatnia ? `feature/${zadanie}` : cz.doSha) : 'HEAD'
  const krokBazy = cz
    ? `\`git merge-base --is-ancestor ${cz.od} ${czubek}\` kod 0 -> BAZA=${cz.od}; inaczej BAZA = stdout \`git merge-base origin/main ${czubek}\`.`
    : `BAZA = stdout \`git merge-base origin/main HEAD\`.`
  const pomiar = await agent(
    `Zmierz rozmiar ${cz ? `czesci ${cz.czesc} z ${cz.czesci} pull requesta` : 'pull requesta'} zadania "${zadanie}" do recenzji bota. Niczego nie zmieniaj.
1. \`git fetch --prune origin\` (blad sieci nie przerywa — licz na lokalnych refach).
2. ${krokBazy}
3. wynik = ostatnia linia stdout 1:1 (takze przy kodzie wyjscia 3): \`node .claude/scripts/pr/rozmiar.mjs --baza <BAZA> --czubek ${czubek}\`.
4. niewypchnieteGlowna = liczba z \`git rev-list --count "$(git merge-base main ${czubek})" ^origin/main\`; blad albo brak main = null.
5. kontraktBota = stdout 1:1: \`node .claude/scripts/pr/kontrakt-bota.mjs --czubek ${czubek} --galaz main\`.
Zwroc obiekt zgodny ze schematem.`,
    { schema: ROZMIAR_CZESCI, agentType: 'klasa-mechaniczny-pomiar', label: `pr:rozmiar-czesci:${cz ? cz.czesc : 'pr'}:${zadanie}` }
  )
  if (!pomiar) return { status: 'BLAD', etap, czesc, powod: 'Pomiar rozmiaru PR zwrocil null (agent padl).' }
  const stopStartu = bramkaStartu(pomiar, { zGlowna, bezKonfigu, bezBota })
  for (const u of stopStartu.ostrzezenia) log(`/dev-pr: UWAGA — ${u}`)
  if (stopStartu.powod) {
    log(`/dev-pr: STOP — ${stopStartu.powod}`)
    return { status: 'STOP', etap, ...(cz ? { czesc: cz.czesc, czesci: cz.czesci } : {}), ...stopStartu.pola, powod: stopStartu.powod, naprawa: stopStartu.naprawa }
  }
  const rozmiar = rozmiarCzesci(pomiar.wynik, cz || { czesc: null, pliki: null }, bezBota)
  if (rozmiar.uwaga) log(`/dev-pr: UWAGA — ${rozmiar.uwaga}`)
  if (rozmiar.blad) {
    log(`/dev-pr${cz ? ` czesc ${cz.czesc}` : ''}: STOP — ${rozmiar.blad}`)
    return { status: 'STOP', etap, ...(cz ? { czesc: cz.czesc, czesci: cz.czesci } : {}), powod: rozmiar.blad, rozmiar: { pliki: rozmiar.pliki, tabela: cz ? cz.pliki : null, prog: PROG_CZESCI } }
  }
  if (cz) {
    cz.pliki = rozmiar.pliki
    const scalona = `\`git diff --quiet ${cz.odPoprzedniej} ${cz.od}\` kod 0 (scalona w trakcie zadania, PR mogl isc z innej galezi)
   albo \`gh pr list --state merged --head ${cz.poprzednia} --json number -q length\` > 0, inaczej STOP
   „czesc ${cz.czesc - 1} niezmergowana — najpierw /dev-pr 3 --bez-merge --czesc ${cz.czesc - 1} (dokonczy ture i zapyta o merge)”`
    // Rebase od ciecia tylko, gdy ciecie jest jeszcze w historii galezi; galaz juz na origin/main = rebase zrobiony; galaz po
    // rebase na starszy main (operator rozwiazal konflikt i wrocil pozniej) — zwykly rebase na nowy main.
    const rebase = `REBASE: (a) \`git merge-base --is-ancestor origin/main HEAD\` kod 0 — rebase=juz-wykonany, bez rebase'u;
   (b) inaczej, gdy \`git merge-base --is-ancestor ${cz.rebaseOd} HEAD\` kod 0 — \`git rebase --onto origin/main ${cz.rebaseOd}\`, rebase=wykonany;
   (c) inaczej (galaz juz bez commitow poprzedniej czesci, na starszym main) — \`git rebase origin/main\`, rebase=wykonany.`
    const kroki = cz.ostatnia
      ? `1. \`git switch ${cz.galaz}\`, \`git fetch --prune origin\` (zdalne sciezki aktualne dla rebase'u na origin/main).
2. Czesc ${cz.czesc - 1} zmergowana: ${scalona}.
3. ${rebase}`
      : cz.rebaseOd
        ? `1. \`git fetch --prune origin\`. Czesc ${cz.czesc - 1} zmergowana: ${scalona}.
2. Galaz ${cz.galaz}: istnieje lokalnie — \`git switch ${cz.galaz}\`; nie istnieje — \`git switch -c ${cz.galaz} ${cz.doSha}\`.
3. ${rebase}`
        : `1. \`git fetch --prune origin\` (bez niego push odrzuca galaz po skasowanej zdalnej: stale info). Galaz ${cz.galaz}: istnieje lokalnie — \`git switch ${cz.galaz}\`; nie istnieje — \`git switch -c ${cz.galaz} ${cz.doSha}\`
   (commit konca czesci; galaz zadania feature/${zadanie} zostaje bez zmian). Sprawdz \`git merge-base --is-ancestor ${cz.doSha} HEAD\`
   (kod 0), inaczej STOP „galaz ${cz.galaz} nie zawiera ${cz.doSha}”. rebase=nie-dotyczy.`
    const przygotuj = () => agent(
      `Przygotowujesz galaz czesci ${cz.czesc} z ${cz.czesci} (fazy ${cz.fazy}) pull requesta zadania "${zadanie}". Nie naprawiasz kodu
i nie rozwiazujesz konfliktow.

0. Drzewo czyste (\`git status --porcelain\` puste) i brak rebase'u w toku (\`test -d "$(git rev-parse --git-path rebase-merge)"\`
   i \`test -d "$(git rev-parse --git-path rebase-apply)"\` — oba kod 1). Rebase w toku z konfliktami (\`git diff --name-only --diff-filter=U\`
   niepusty) = status KONFLIKT z ta lista; rebase w toku bez konfliktow albo brudne drzewo = STOP z powodem.
${kroki}
4. KONFLIKT rebase'u: NIE rozwiazuj go i NIE rob \`git rebase --abort\` — status KONFLIKT, konflikty = \`git diff --name-only --diff-filter=U\`,
   powod = komunikat gita (bez tresci plikow). Decyzje podejmuje operator.${cz.czesc > 1 ? `
   konfliktyZTur (kontekst dla operatora; dashboard 02.11: tura PR czesci 1 zmienila plik, ktory przebudowuje czesc 2):
   PR = \`gh pr list --state merged --head ${cz.poprzednia} --json number -q '.[0].number'\`; commity tur = \`gh pr view <PR> --json commits
   -q '.commits[] | select(.messageHeadline | startswith("fix(pr)")) | .oid'\`; dla kazdego \`gh api repos/{owner}/{repo}/commits/<oid>
   -q '[.files[].filename]'\`. Plik z konflikty na tej liscie = wpis "<plik> <- <oid 7 zn> <temat commita>". Bez gh albo blad = [].` : ''}
5. WALIDACJA (tylko gdy rebase=wykonany albo juz-wykonany): typecheck i testy projektu. FAIL = status STOP, powod z detalem, bez pushu.
   Gdy rebase=nie-dotyczy: walidacja=nie-dotyczy (koniec fazy przeszedl walidacje w autopilocie).
6. PUSH: \`git push --force-with-lease --force-if-includes -u origin ${cz.galaz}\` — nadpisuje zdalna galaz tylko wtedy, gdy jej czubek
   jest w lokalnej historii (commit dopisany zdalnie przez kogos innego = odmowa). Blad = push false, tresc bledu w pushDetal
   i status STOP. Udany = pushDetal "OK". Bez \`--force\` bez lease.
galaz = \`git branch --show-current\` na koniec. Zwroc obiekt zgodny ze schematem.${BLOK_KOMEND_PROJEKTU}`,
      { schema: PRZYGOTOWANIE, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: `pr:czesc-${cz.czesc}:${zadanie}` }
    )
    let przyg = await przygotuj()
    // Konflikt tylko w plikach generowanych (compound czesci N-1 na glownej i compound zadania; migracje obu stron): indeks
    // z drzewa commitu, suma = wpisy obu stron, `rebase --continue`, a po dokonczonym rebase'ie przygotowanie od nowa
    // (walidacja i push). Inny plik = KONFLIKT jak dotad.
    for (let proba = 0; przyg && przyg.status === 'KONFLIKT' && tylkoPlikiGenerowane(przyg.konflikty) && proba < MAKS_REGENERACJI_INDEKSU; proba++) {
      const r = await agent(
        `Rebase galezi ${cz.galaz} stoi na konflikcie wylacznie w plikach generowanych: ${INDEKS_WIEDZY} (indeks z docs/solutions/)
albo ${SUMA_MIGRACJI} (sumy migracji dopisywane przez obie strony).
Powtarzaj, dopoki rebase trwa (\`test -d "$(git rev-parse --git-path rebase-merge)"\` albo \`test -d "$(git rev-parse --git-path rebase-apply)"\` kod 0):
1. konflikty = \`git diff --name-only --diff-filter=U\`. Plik inny niz ${INDEKS_WIEDZY} i ${SUMA_MIGRACJI} na liscie = koniec: status KONFLIKT
   z ta lista, bez \`git rebase --abort\` i bez rozwiazywania tego pliku.
2. ${SUMA_MIGRACJI} na liscie: \`node .claude/scripts/bramki/bramki.mjs --scal-sume\` (wpisy obu stron) i odczytaj pole \`scalony\`
   JSON-a (nie kod wyjscia). \`scalony: false\` = koniec: status KONFLIKT z lista z kroku 1, powod = pole \`powod\` JSON-a,
   bez \`git add\` i bez \`git rebase --abort\`. Dopiero \`scalony: true\` = \`git add ${SUMA_MIGRACJI}\`.
3. ${INDEKS_WIEDZY} na liscie: \`git checkout --theirs -- ${INDEKS_WIEDZY}\`, \`node .claude/scripts/wiedza/wiedza.mjs indeks --zapisz\`
   (indeks z drzewa tego commitu; o zapisie mowi pole \`zapisany\` JSON-a, nie kod wyjscia), \`git add ${INDEKS_WIEDZY}\`.
   \`zapisany: false\` (pole \`bledy\`: za duzo regul dla calego projektu) = zostaje wersja z \`--theirs\`, rebase idzie dalej, bramkaIndeksu = true.
4. \`GIT_EDITOR=true git rebase --continue\`; regeneracje + 1.
5. Polecenie git z krokow 2–4 z kodem rozny od 0 bez nowego konfliktu = status STOP, powod = komunikat polecenia.
Rebase zakonczony = status OK. Nie zmieniasz innych plikow i nie pushujesz. Zwroc obiekt zgodny ze schematem.`,
        { schema: REGENERACJA_INDEKSU, agentType: 'klasa-mechaniczny', label: `pr:pliki-generowane:czesc-${cz.czesc}:${zadanie}` }
      )
      if (!r) return { status: 'BLAD', etap, czesc, powod: `Regeneracja plikow generowanych w trakcie rebase'u zwrocila null — rebase moze byc w toku (\`git status\`).` }
      log(`/dev-pr czesc ${cz.czesc}: konflikt rebase'u tylko w ${przyg.konflikty.join(', ')} — pliki generowane rozwiazane ${r.regeneracje}×, wynik ${r.status}`)
      if (r.bramkaIndeksu) log(`/dev-pr czesc ${cz.czesc}: UWAGA — indeks wiedzy bez zmian (za dużo reguł dla całego projektu, koszyk „zawsze”): została wersja z gałęzi; po merge'u /dev-compound-refresh`)
      if (r.status === 'STOP') {
        return {
          status: 'STOP', etap, czesc: cz.czesc, czesci: cz.czesci, powod: `regeneracja plikow generowanych: ${r.powod || 'bez powodu'}`,
          naprawa: `Rebase w toku. \`git rebase --abort\` wraca stan sprzed części; albo rozwiąż ręcznie (\`git status\`), \`git rebase --continue\` do końca, potem /dev-pr 3 --bez-merge --czesc ${cz.czesc}.`,
        }
      }
      // KONFLIKT z regeneracji (inny plik albo suma nie do scalenia) idzie do operatora — kolejna proba trafilaby na to samo.
      if (r.status === 'KONFLIKT') {
        przyg = { ...przyg, status: 'KONFLIKT', konflikty: r.konflikty, powod: r.powod || `konflikt rebase'u w ${r.konflikty.join(', ')}` }
        break
      }
      przyg = await przygotuj()
    }
    if (!przyg) return { status: 'BLAD', etap, czesc, powod: 'Przygotowanie galezi czesci zwrocilo null — sprawdz `git status` i `git log -1`.' }
    if (przyg.status === 'KONFLIKT') {
      const zTur = przyg.konfliktyZTur || []
      log(`/dev-pr czesc ${cz.czesc}: KONFLIKT rebase'u — ${przyg.konflikty.join(', ')}${zTur.length ? `; pliki zmienione przez tury PR czesci ${cz.czesc - 1}: ${zTur.join('; ')}` : ''}`)
      return {
        status: 'KONFLIKT', etap, czesc: cz.czesc, czesci: cz.czesci, konflikty: przyg.konflikty, konfliktyZTur: zTur, tylkoDokumenty: tylkoDokumenty(przyg.konflikty), powod: przyg.powod,
        naprawa: `Rebase zatrzymany na konflikcie (drzewo w trakcie rebase'u). Rozwiaz pliki, \`git add\` i \`git rebase --continue\` (do konca rebase'u), potem /dev-pr 3 --bez-merge --czesc ${cz.czesc}; albo \`git rebase --abort\`.`,
      }
    }
    const blad = bladPrzygotowania(przyg, cz.galaz)
    if (blad) {
      log(`/dev-pr czesc ${cz.czesc}: STOP — ${blad}`)
      return { status: 'STOP', etap, czesc: cz.czesc, czesci: cz.czesci, powod: blad, przygotowanie: przyg }
    }
    if (przyg.walidacja === 'BRAK-KOMEND') log(`/dev-pr czesc ${cz.czesc}: UWAGA — rebase bez walidacji (package.json bez skryptow typecheck/test)`)
    log(`/dev-pr czesc ${cz.czesc} z ${cz.czesci} (fazy ${cz.fazy}, ${cz.pliki} plikow do recenzji): galaz ${cz.galaz}, rebase ${przyg.rebase}, walidacja ${przyg.walidacja}, push ${przyg.pushDetal}`)
  }
  const zrodloOpisu = `git show 'feature/${zadanie}:docs/completed/${zadanie}`
  // Weryfikacja partii, punkt 52: decyzja rozstrzygnieta w /dev-smoke (dopisek ZNACZNIK_ROZSTRZYGNIETEJ na koncu wiersza sekcji
  // „Decyzje operatora”) trafiala do „Swiadomie nienaprawione”, bo za otwarte uchodzilo wszystko poza „## Zamkniete”.
  const otwartyWpis = `otwarte = poza sekcja "## Zamkniete" i bez dopisku "${ZNACZNIK_ROZSTRZYGNIETEJ}" (wiersz sekcji "## Decyzje operatora" rozstrzygniety w smoke'u)`
  const opisCzesci = cz
    ? `\nCZESC ${cz.czesc} Z ${cz.czesci} (fazy ${cz.fazy}) — zrodla opisu zastepuja punkt a) nizej (katalog zadania na tej galezi
moze nie miec podsumowania): tytul PR "<tytul zadania> — cz. ${cz.czesc} z ${cz.czesci} (fazy ${cz.fazy})"; podsumowanie z
\`${zrodloOpisu}/${zadanie}-podsumowanie.md'\`, otwarte P3 z \`${zrodloOpisu}/${zadanie}-zadania.md'\` (sekcje "Do poprawy po review
fazy N" dla faz ${cz.fazy}), otwarte wpisy z \`${zrodloOpisu}/known-issues.md'\` (${otwartyWpis}; brak pliku = brak wpisow). Pierwsza linia opisu:
"Część ${cz.czesc} z ${cz.czesci} — fazy ${cz.fazy}${cz.ostatnia ? '' : '; kolejne części po merge\'u tej'}."\n${cz.czesc > 1 ? watkiPoprzednich(cz, zadanie) : ''}`
    : ''
  // Czesc nieostatnia: sama lista, bo dodatkowy commit na dokumentach zadania dalby konflikt przy rebase'ie nastepnej czesci.
  const formatowanie = `node .claude/scripts/bramki/formatowanie.mjs --zadanie ${zadanie}${cz && !cz.ostatnia ? ' --sprawdz' : ''}`
  const wynik = await agent(
    `Jestes bramka wejscia skilla /dev-pr dla zadania "${zadanie}". Sprawdzasz warunki i — gdy trzeba —
tworzysz pull requesta. NIE naprawiasz kodu i NIE odpowiadasz na zadne komentarze.
${opisCzesci}
BRAMKA (wszystkie trzy warunki musza byc spelnione; ktorykolwiek niespelniony => bramka=STOP z powodem):
1. Jestesmy na galezi INNEJ niz glowna. \`git branch --show-current\` i porownaj z domyslna galezia repo
   (\`gh repo view --json defaultBranchRef\`). Praca na galezi glownej = STOP.
2. Drzewo czyste: \`git status --short\` puste. Niezacommitowane zmiany = STOP (nie commituj ich sam —
   nie wiesz, czy naleza do tego zadania).
3. Zadanie istnieje: katalog \`docs/completed/${zadanie}\` ALBO \`docs/active/${zadanie}\`. Brak obu = STOP.

FORMATOWANIE (po bramce, przed pushem; commity smoke'u powstaly po archiwizacji): \`${formatowanie}\`.
Skrypt sam poprawia pliki zadania i sam commituje, a z --sprawdz tylko podaje liste. formatowanie = ostatnia linia stdout 1:1, takze przy kodzie 1.
To nie warunek bramki.

GALAZ NA GITHUBIE (po bramce; PR i recenzja bota dotycza czubka na origin, a po archiwizacji zostaja lokalne commity smoke'u
i poprawek): \`git fetch origin\`, potem porownaj biezaca galaz z \`origin/<galaz>\` (\`git rev-list --left-right --count\`).
- brak galezi zdalnej albo lokalna przed zdalna (zdalna w historii lokalnej) => \`git push -u origin <galaz>\`, bez --force;
- zdalna ma commity, ktorych lokalna nie ma (rozjazd albo lokalna za zdalna) => bramka STOP z oboma SHA, bez pushu;
- rowne => nic. Blad pushu = bramka STOP z trescia bledu.

COMMITY BEZ SPRAWDZENIA (po kroku GALAZ NA GITHUBIE): \`node .claude/scripts/pr/niesprawdzone.mjs --baza origin/<glowna>\`.
Kazdy element listy \`niesprawdzone\` z jego stdout przepisz do pola niesprawdzone jako "<sha> <temat> — <powod>". Kod wyjscia != 0
albo stdout nie JSON => jeden element "lista niedostepna: <wyjatek albo stderr>". To informacja dla operatora, nie warunek bramki.

STAN PULL REQUESTA:
\`gh pr view --json number,state,mergeable,mergeStateStatus,headRefOid,url\` dla biezacej galezi.
- Pull request ISTNIEJE => zwroc jego dane, prUtworzony=false.
- Pull requesta NIE MA => utworz go:
  a) Zbuduj tresc opisu w pliku tymczasowym \`/tmp/dev-pr-body-${zadanie}.md\`
     (Windows: Write dostaje sciezke z \`cygpath -m /tmp/dev-pr-body-${zadanie}.md\`):
     - podsumowanie z \`<katalog zadania>/${zadanie}-podsumowanie.md\` (gdy pliku nie ma — z pliku planu zadania),
     - sekcja \`## Swiadomie nienaprawione\` zlozona z: otwartych P3 z sekcji "## Do poprawy po review fazy N"
       w \`<katalog zadania>/*-zadania.md\` (wiersze \`- [ ]\` z tokenem [P3]) ORAZ otwartych wpisow
       z \`<katalog zadania>/known-issues.md\` (${otwartyWpis}). Gdy oba zrodla puste,
       wpisz w tej sekcji jedna linie "Brak — wszystkie findingi review zamkniete."
     - sekcja \`## Commity bez sprawdzenia\` z pola niesprawdzone, po linii na element (\`- <element>\`); pusta lista =
       jedna linia "Brak — kazdy commit z kodem ma linie Sprawdzono z wynikiem."
     - na koniec sekcja \`## Ryzyko i cofnięcie\` ze skryptu, dopisana komenda, bez Twoich zmian w tresci:
       \`node .claude/scripts/pr/ryzyko.mjs --baza origin/<glowna> --opis >> /tmp/dev-pr-body-${zadanie}.md\`
     - ZADNYCH wartosci sekretow, tokenow ani hasel, takze gdy cytujesz known-issues.
  b) \`gh pr create --title "<tytul zadania>" --body-file /tmp/dev-pr-body-${zadanie}.md\`.
     NIGDY przez stdin — patrz blok gh nizej.
  c) Odczytaj stan nowego PR tym samym \`gh pr view --json ...\` i zwroc prUtworzony=true.

Poza krokiem GALAZ NA GITHUBIE nie pushujesz; nie mergeujesz i sam nie zmieniasz kodu. Zwroc obiekt zgodny ze schematem.${BLOK_GH}`,
    { schema: START, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: `pr:start:${zadanie}` }
  )
  if (!wynik) return { status: 'BLAD', etap, powod: 'Bramka wejscia zwrocila null (agent padl) — sprobuj ponownie albo sprawdz `gh auth status`.' }
  if (wynik.bramka === 'STOP') {
    log(`/dev-pr: bramka wejscia STOP — ${wynik.powod || 'bez powodu'}`)
    return { status: 'STOP', etap, ...wynik }
  }
  if (cz && wynik.otwarteWatkiPoprzednich && wynik.otwarteWatkiPoprzednich.length) {
    log(`/dev-pr czesc ${cz.czesc}: UWAGA — ${wynik.otwarteWatkiPoprzednich.length} nierozwiazanych watkow PR poprzednich czesci (w opisie PR)`)
  }
  log(`/dev-pr: PR #${wynik.prNumer} ${wynik.prUtworzony ? 'UTWORZONY' : 'istnieje'} (${wynik.prUrl || 'brak url'}), head ${String(wynik.headRefOid || '').slice(0, 8)}`)
  if (wynik.niesprawdzone && wynik.niesprawdzone.length) log(`/dev-pr: commity bez sprawdzenia (${wynik.niesprawdzone.length}): ${wynik.niesprawdzone.join('; ')}`)
  const uwagaFormatu = uwagaFormatowania(wynik.formatowanie)
  if (uwagaFormatu) log(`/dev-pr: ${uwagaFormatu}`)
  return { status: 'OK', etap, ...wynik, uwagaFormatu, ...(cz ? { czesc: cz.czesc, czesci: cz.czesci, fazy: cz.fazy } : {}) }
}

// ── Etap: zbierz (Faza 2 — zebranie i klasyfikacja watkow) ────────────────

const ROZWIAZANIE = {
  type: 'object',
  additionalProperties: false,
  properties: {
    rozwiazane: { type: 'array', items: { type: 'string' }, description: 'id watkow rozwiazanych mutacja resolveReviewThread' },
    bledy: { type: 'array', items: { type: 'string' }, description: '"<id>: <tresc bledu>" dla watkow, ktorych nie udalo sie rozwiazac' },
  },
  required: ['rozwiazane', 'bledy'],
}

/**
 * Watki potwierdzone przez bota po naszej poprawce rozwiazujemy od razu — inaczej bramka merge'a widzi je jako otwarte, a kolejna
 * tura weryfikuje je bez zmiany kodu (dashboard PR #104).
 * @param {Array<{ id: string, plik: string }>} lista
 * @returns {Promise<{ rozwiazane: string[], bledy: string[] }>}
 */
async function rozwiazPotwierdzone(lista) {
  if (!lista.length) return { rozwiazane: [], bledy: [] }
  const r = await agent(
    `Rozwiaz watki review pull requesta, w ktorych bot potwierdzil nasza poprawke (klasyfikator juz to sprawdzil). Nie odpowiadasz
w watkach i nie zmieniasz kodu. Dla kazdego id: \`gh api graphql -F id=<id> -f query='mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{isResolved}}}'\`.
isResolved true = id do rozwiazane; blad = "<id>: <tresc>" do bledy, bez ponawiania.
Watki: ${JSON.stringify(lista)}
Zwroc obiekt zgodny ze schematem.`,
    { schema: ROZWIAZANIE, agentType: 'klasa-mechaniczny', label: 'pr:rozwiaz-potwierdzone' }
  )
  const wynik = r || { rozwiazane: [], bledy: lista.map((w) => `${w.id}: agent padl`) }
  log(`/dev-pr: watki potwierdzone przez bota po poprawce — rozwiazane ${wynik.rozwiazane.length}/${lista.length}${wynik.bledy.length ? `, bledy: ${wynik.bledy.join('; ')}` : ''}`)
  return wynik
}

// Wznowienie /dev-pr w nowej sesji: tury, decyzje i recenzja czubka z PR, bez klasyfikacji modelem.
if (etap === 'stan') {
  const o = await agent(
    `stanPr = stdout 1:1 komendy \`${KOMENDA_STANU}\`. Niczego nie zmieniaj. Zwroc obiekt zgodny ze schematem.`,
    { schema: STAN_PR_ODCZYT, agentType: 'klasa-mechaniczny-pomiar', label: `pr:stan:${zadanie}` }
  )
  const stan = odczytStanuPr(o && o.stanPr)
  if (!stan) return { status: 'BLAD', etap, powod: `stan-pr.mjs nieczytelny: ${String(o && o.stanPr).slice(0, 300)}` }
  const sufit = stan.tury >= SUFIT_TUR
  log(`/dev-pr: PR #${stan.pr}, tury ${stan.tury}/${SUFIT_TUR}, watki otwarte ${stan.liczniki.otwarty}, rozstrzygniete ${stan.liczniki.rozstrzygniety}, recenzja czubka: ${stan.recenzjaCzubka.powod}`)
  return { status: 'OK', etap, ...stan, sufit, nastepnyKrok: sufit ? 'merge' : 'zbierz' }
}

// Decyzja operatora o watku zapisana odpowiedzia ze znacznikiem: przezywa sesje i zdejmuje watek z kolejnych tur (aa-exam PR #51).
if (etap === 'decyzja') {
  const wpisy = decyzje.filter((d) => d && typeof d.id === 'string' && typeof d.tresc === 'string' && d.tresc.trim())
  if (!wpisy.length) return { status: 'BLAD', etap, powod: 'Brak args.decyzje: [{ id, tresc }]' }
  const tresci = wpisy.map(wpisDecyzji)
  const zapis = await agent(
    `Zapisz decyzje operatora na pull requescie zadania "${zadanie}". Tresc kazdego wpisu to dokladnie pole body, bez zmian.
Wpis z tryb "watek": mutacja \`addPullRequestReviewThreadReply\` z bloku gh (id = id watku). Wpis z tryb "komentarz-pr" (uwaga z recenzji
ogolnej, nie ma watku): \`gh pr comment --body-file <plik z body>\` na PR biezacej galezi. Nie rozwiazuj watkow i nie zmieniaj kodu.
Sukces = id do zapisane, blad = "<id>: <tresc>" do bledy.
Wpisy: ${JSON.stringify(tresci)}
Zwroc obiekt zgodny ze schematem.${BLOK_GH}`,
    { schema: ZAPIS_DECYZJI, agentType: 'klasa-mechaniczny', label: `pr:decyzja:${zadanie}` }
  )
  if (!zapis) return { status: 'BLAD', etap, powod: 'Zapis decyzji zwrocil null (agent padl).' }
  log(`/dev-pr: decyzje operatora zapisane w watkach ${zapis.zapisane.length}/${wpisy.length}${zapis.bledy.length ? `, bledy: ${zapis.bledy.join('; ')}` : ''}`)
  return { status: zapis.bledy.length ? 'BLAD' : 'OK', etap, ...zapis }
}

/** Krok 3: zebranie i klasyfikacja watkow jednej tury. Wola go etap `zbierz` i petla `tury`. @param {number} tura */
async function etapZbierz(tura) {
  const wynik = await agent(
    `Jestes klasyfikatorem uwag z code review bota dla pull requesta zadania "${zadanie}" (tura ${tura}).
Czytasz i klasyfikujesz. NIE naprawiasz kodu, NIE odpowiadasz w watkach, NIE commitujesz.

0. stanPr = stdout 1:1 komendy \`${KOMENDA_STANU}\`. Watek ze stanem \`rozstrzygniety\` albo \`naprawiony-czeka-na-bota\` ma juz decyzje:
   nie oceniasz jej od nowa. Zapisz go w watki[] z dowolna klasa i \`nowyZarzut\` = true tylko wtedy, gdy bot po naszej odpowiedzi zglosil
   NOWY zarzut (zwykle potwierdzenie albo uprzejma odpowiedz to false). Orkiestrator usunie pozostale z tury.
1. Ustal numer PR, czubek galezi i liczbe zmienionych plikow (\`gh pr view --json number,headRefOid,changedFiles\` → \`prNumer\`, \`headRefOid\`, \`plikiPr\`)
   i pobierz WSZYSTKIE watki review przez GraphQL
   (zapytanie w bloku gh nizej). Wez tylko te z \`isResolved: false\`. Dolacz tresc recenzji ogolnych
   (\`gh pr view --json reviews\`) jako pozycje z plikiem "(recenzja ogolna)", id recenzji i \`commitRecenzji\` = commit_id tej recenzji
   (\`gh api repos/{owner}/{repo}/pulls/<nr>/reviews\`). \`decyzjaKomentarzem\` = true, gdy w komentarzach PR (\`gh pr view --json comments\`)
   jest komentarz ze znacznikiem \`"ogolna":true\`, ktorego tresc dotyczy tej samej uwagi. Watek review: \`commitRecenzji\` null.
2. Ustal \`recenzjaAktualna\`: czy najnowsza recenzja bota dotyczy biezacego \`headRefOid\`. Gdy recenzja jest
   starsza od czubka galezi, ustaw false — skill zdecyduje, czy czekac na recenzje przyrostowa.
3. Dla KAZDEGO watku ustal klase wg rubryki:

| Klasa | Kryterium |
|---|---|
| \`napraw\` | realny defekt: bezpieczenstwo, poprawnosc, utrata danych, zlamany kontrakt — ALBO drobiazg tanszy do naprawy niz do dyskusji |
| \`napraw-szerzej\` | uwaga trafna i dotyczaca REGULY, ktora obowiazuje cala klase plikow (seedy, migracje, trasy API), nie jedno miejsce; naprawa ma objac regule na wszystkich plikach klasy. W uzasadnieniu podaj glob plikow klasy (np. e2e/seeds/*-seed.sql) i regule jednym zdaniem; blizniacze miejsca znalezione grepem wymien |
| \`odrzuc\` | bot nie zna decyzji projektowej. **Wymaga nazwy dokumentu** (CLAUDE.md, docs/plans/<plik>, docs/CONCEPTS.md, docs/decisions/<plik>) i uzasadnienia poza nia (min. 20 znakow). Sam fragment kodu w backtickach nie jest zrodlem decyzji — wtedy \`do-operatora\` |
| \`do-operatora\` | wymaga decyzji produktowej, naprawa wlacza platna funkcje dostawcy albo ryzyka nie da sie ograniczyc w tej turze |

Platna funkcja dostawcy = funkcja zewnetrznej uslugi niedostepna w planie darmowym, platna od uzycia albo wymagajaca wyzszego planu
(np. transformacje obrazow Supabase), ktorej nie ma ani w planie zadania, ani w kodzie sprzed zadania; uzycie dodane w tym zadaniu nie jest
zgoda operatora. Zwykle uzycie uslugi, ktora projekt juz ma (tabela, plik w Storage, Edge Function, kolejny mail), nia nie jest.
Nie wiesz, czy funkcja jest platna: traktujesz ja jak platna.
Co podnosi rachunek i rozwiazanie bez oplaty wpisujesz w \`wplywNaProjekt\`. Defekt, ktory da sie naprawic bez oplaty, zostaje \`napraw\`,
a te naprawe opisujesz w uzasadnieniu, takze gdy bot proponuje platna.

   Przeczytaj ostatni komentarz bota w watku: gdy po naszej odpowiedzi podtrzymuje zarzut, nie klasyfikuj watku jako \`odrzuc\`.
   \`naszaOdpowiedz\` = true, gdy w watku po pierwszym komentarzu bota jest komentarz autora innego niz bot.
   POTWIERDZONE: watek z nasza odpowiedzia o poprawce („Naprawione w <sha>”), po ktorej OSTATNI komentarz jest bota i potwierdza
   poprawke bez nowego zarzutu, pytania ani prosby — bot czesto potwierdza, ale watku nie rozwiazuje. Taki watek NIE trafia do
   watki[], tylko do potwierdzone[] (id, plik): klasyfikowany jako \`napraw\` dawal zbedna ture (dashboard PR #104, tura 2).
   Bot cos dopytuje albo czesciowo podtrzymuje zarzut = zwykla klasyfikacja w watki[].
4. Dla kazdego watku wypelnij \`wplywNaProjekt\` — to jest pole, ktore operator czyta przy wyborze.
   Odpowiedz w nim na trzy pytania, konkretnie, nie ogolnikami:
   - czy to KLASA bledu, ktora sie powtorzy (czy zobaczymy to samo w kolejnym pull requescie)?
   - czy dotyka kontraktu API, schematu bazy albo granicy zaufania (walidacja, autoryzacja, wejscie z zewnatrz)?
   - czy blokuje kolejne fazy z mapy faz zadania?
   Uwaga dotyczaca nazwy zmiennej i uwaga o braku walidacji na endpointcie NIE moga miec tego samego wpisu.
5. Dla KAZDEGO watku przypisz \`klasaBledu\` — DOKLADNIE jedna nazwe z listy (opis rozstrzyga; nic nie pasuje → \`inna\`
   i powod w uzasadnieniu), \`os\` (ktory nasz reviewer powinien byl to zlapac; domyslnie os podana przy klasie) i \`waga\`
   (P1 bezpieczenstwo / utrata danych / awaria, P2 defekt zachowania, P3 drobny, 0 nie-defekt: prog rozmiaru, preferencja,
   konwencja bez skutku, teza obalona). Waga opisuje skutek, gdy defekt zostaje — nie koszt naprawy i nie to, ze poprawka juz jest.
   Test, ktory przechodzi przy zepsutym zachowaniu, i bramka, ktora przepuszcza zly tekst, maja wage zachowania, ktorego pilnuja
   (zwykle P2). Klasa bledu opisuje CO jest zle; decyzja z punktu 3 — co z tym robimy. To dwa niezalezne pola.
${Object.entries(KLASY_BLEDOW).map(([k, v]) => `   - \`${k}\` [os: ${v.os}] — ${v.opis}`).join('\n')}
6. KLASTRUJ watki o wspolnej przyczynie: nadaj im ten sam \`klaster\` (krotki identyfikator, np.
   "brak-limitu-czasu-http"). Jedna naprawa zamyka wtedy kilka komentarzy i tak tez zostana policzone.
7. Odczytaj stan PR i CI wg bloku stanu nizej (\`mergeable\`, \`mergeStateStatus\`, \`ciZielone\`, \`ciDetal\`) — z niego
   i z klas orkiestrator liczy rekomendacje tury. ci = stdout 1:1 komendy \`${KOMENDA_CI}\` (z niej ida do naprawy padle checki).

Nie zgaduj tresci watku z samego tytulu — przeczytaj komentarze i zajrzyj do wskazanego pliku.
Zwroc obiekt zgodny ze schematem.${BLOK_STANU_PR}${BLOK_GH}`,
    { schema: ZEBRANE, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: `pr:zbierz:tura-${tura}` }
  )
  if (!wynik) return { status: 'BLAD', etap: 'zbierz', powod: 'Zbieranie watkow zwrocilo null (agent padl).' }
  const ogolne = podzialOgolnych(wynik.watki || [], wynik.headRefOid)
  if (ogolne.stareOgolne.length || ogolne.rozstrzygnieteOgolne.length) log(`/dev-pr tura ${tura}: uwagi z recenzji ogolnej poza tura — starszy commit ${ogolne.stareOgolne.length}, z decyzja ${ogolne.rozstrzygnieteOgolne.length}`)
  const potwierdzone = await rozwiazPotwierdzone(wynik.potwierdzone || [])
  const stanPr = odczytStanuPr(wynik.stanPr)
  if (!stanPr) log(`/dev-pr tura ${tura}: UWAGA — stan-pr.mjs nieczytelny; decyzje i licznik tur tylko z argumentow skilla`)
  const turaBiezaca = turaZeStanu(tura, stanPr)
  if (turaBiezaca !== tura) log(`/dev-pr: PR ma juz ${stanPr.tury} tur napraw — tura ${tura} z argumentu zastapiona tura ${turaBiezaca}`)
  const poStanie = watkiPoStanie(ogolne.zostaja, stanPr)
  if (poStanie.rozstrzygniete.length || poStanie.czekajaNaBota.length) log(`/dev-pr tura ${turaBiezaca}: poza tura — rozstrzygniete ${poStanie.rozstrzygniete.length}, poprawki czekajace na bota ${poStanie.czekajaNaBota.length}`)

  // Liczniki w JS (Filar 3: agent nigdy nie liczy tego, co JS wie na pewno).
  const token = tokenTury(turaBiezaca, wynik.headRefOid)
  const watki = poStanie.zostaja.map((w) => ({ ...w, waga: wagaWatku(w), token }))
  const wagiPoprawione = poStanie.zostaja.filter((w) => wagaWatku(w) !== w.waga).length
  if (wagiPoprawione) log(`/dev-pr: ${wagiPoprawione}x waga klasy nie-defektu ustawiona na 0`)
  const licznik = {}
  for (const k of KLASY) licznik[k] = watki.filter((w) => w.klasa === k).length
  const klastry = [...new Set(watki.map((w) => w.klaster).filter(Boolean))]
  // "odrzuc" bez zrodla decyzji jest niedozwolone — pilnujemy tego w kodzie, nie tylko w prompcie.
  const odrzuconeBezCytatu = watki.filter((w) => w.klasa === 'odrzuc' && !odrzucenieUzasadnione(w.uzasadnienie))
  for (const w of odrzuconeBezCytatu) {
    w.klasa = 'do-operatora'
    w.uzasadnienie = `[PRZEKLASYFIKOWANE z "odrzuc": brak cytatu ze zrodla decyzji] ${w.uzasadnienie || ''}`
  }
  if (odrzuconeBezCytatu.length) {
    licznik['odrzuc'] -= odrzuconeBezCytatu.length
    licznik['do-operatora'] += odrzuconeBezCytatu.length
    log(`/dev-pr: ${odrzuconeBezCytatu.length}x klasa "odrzuc" bez cytatu ze zrodla decyzji -> przeklasyfikowane na "do-operatora"`)
  }
  const ci = odczytCi(wynik.ci)
  if (ci.stan === 'czerwone') log(`/dev-pr tura ${turaBiezaca}: czerwone CI — ${ci.padle.map((p) => `${p.nazwa}${p.linie?.length ? ` (${p.linie.slice(0, 3).join(' | ')})` : ''}`).join('; ')}`)
  const rek = rekomendacja({
    mergeable: wynik.mergeable, mergeStateStatus: wynik.mergeStateStatus, ciZielone: wynik.ciZielone, ciDetal: wynik.ciDetal, ciPadle: nazwyPadlych(ci),
    watkiNapraw: licznik['napraw'] + licznik['napraw-szerzej'], watkiDoOperatora: licznik['do-operatora'],
    // Uwaga z recenzji ogolnej nie ma watku, wiec odpowiedzi nie dostanie: nie liczy sie jako „odrzuc bez odpowiedzi” (punkt 63).
    watkiOdrzucBezOdpowiedzi: watki.filter((w) => w.klasa === 'odrzuc' && w.naszaOdpowiedz !== true && !czyOgolna(w)).length,
    // Punkt 55 (stara dziura): nieczytelny stan-pr dawal recenzjaCzubka: undefined, a `ok !== false` przepuszczal MERGUJ.
    recenzjaCzubka: stanPr ? stanPr.recenzjaCzubka : { ok: false, powod: 'stan PR nieczytelny' },
  }, turaBiezaca - 1)
  log(`/dev-pr tura ${turaBiezaca}: rekomendacja ${rek}`)
  log(`/dev-pr tura ${turaBiezaca}: ${watki.length} nierozwiazanych watkow (napraw ${licznik['napraw']}, szerzej ${licznik['napraw-szerzej']}, odrzuc ${licznik['odrzuc']}, do-operatora ${licznik['do-operatora']}), klastrow: ${klastry.length}${wynik.recenzjaAktualna ? '' : ' — UWAGA: recenzja NIE dotyczy biezacego czubka galezi'}`)
  // plikiPr i prNumer ida do wyniku runu — z niego telemetria buduje run.pr (miara: P1/P2 bota na 100 plikow PR);
  // headRefOid — czubek, na ktorym telemetria liczy blame linii watku (ucieczki do bota, E5-20).
  return { status: 'OK', etap: 'zbierz', tura: turaBiezaca, rekomendacja: rek, token, watki, ci, licznik, klastry, potwierdzone, rozstrzygniete: poStanie.rozstrzygniete, czekajaNaBota: poStanie.czekajaNaBota, stareOgolne: ogolne.stareOgolne, rozstrzygnieteOgolne: ogolne.rozstrzygnieteOgolne, recenzjaAktualna: wynik.recenzjaAktualna, plikiPr: wynik.plikiPr, prNumer: wynik.prNumer ?? null, czesc, uwagi: wynik.uwagi || null, headRefOid: wynik.headRefOid ?? null }
}
if (etap === 'zbierz') return etapZbierz(tura)

// ── Etap: napraw (Faza 4 — naprawa, odpowiedzi, commit, push) ─────────────

/**
 * Krok 5: naprawa watkow tury, odpowiedzi, commit i push. Wola go etap `napraw` i petla `tury`.
 * @param {number} tura @param {string | null} tokenZbierz @param {any[]} watkiZbierz @param {string[] | null} wybor
 * @param {any[]} [padleCi] padle checki CI z etapu zbierz: ida do tego samego commita co watki
 */
async function etapNapraw(tura, tokenZbierz, watkiZbierz, wybor, padleCi = []) {
  const nieostatnia = Boolean(czesc && czesci && czesc < czesci)
  if (tura > SUFIT_TUR) {
    return { status: 'STOP', etap: 'napraw', tura, powod: `sufit ${SUFIT_TUR} tur — tura ${tura} nie startuje`, naprawa: "Zamknij PR bramka merge'a (etap merge) i oddaj decyzje operatorowi." }
  }
  const zTury = watkiTury(watkiZbierz, tokenZbierz, tura)
  if (zTury.blad) {
    log(`/dev-pr tura ${tura}: STOP — ${zTury.blad}`)
    return { status: 'STOP', etap: 'napraw', tura, powod: zTury.blad, naprawa: `Wywolaj etap zbierz z tura ${tura}, potem napraw z jego watkami i tokenem.` }
  }
  if (zTury.bezTokenu.length) log(`/dev-pr tura ${tura}: ${zTury.bezTokenu.length} watkow bez tokenu tej tury pominietych (${zTury.bezTokenu.join(', ')})`)
  // Wybor liczy JS, nie agent: w trybie autonomicznym rubryka jest deterministyczna (napraw +
  // napraw-szerzej), a w interaktywnym decyzja nalezy do operatora i przychodzi w args.wybor.
  const doNaprawy = wybor
    ? zTury.watki.filter((w) => wybor.includes(w.id))
    : zTury.watki.filter((w) => w.klasa === 'napraw' || w.klasa === 'napraw-szerzej')
  // Watek z nasza odpowiedzia juz jej nie dostaje drugi raz (P19: tura „tylko odpowiedzi” odpisywalaby we wszystkich `odrzuc`).
  const doOdrzucenia = zTury.watki.filter((w) => w.klasa === 'odrzuc' && w.naszaOdpowiedz !== true && !doNaprawy.includes(w))
  const doOperatora = zTury.watki.filter((w) => w.klasa === 'do-operatora')

  if (!doNaprawy.length && !doOdrzucenia.length) {
    log(`/dev-pr tura ${tura}: nic do naprawy i nic do odrzucenia — tura pusta`)
    const tabela = tabelaTury(tura, zTury.watki, { naprawione: [], odrzucone: [], nieruszone: [] })
    return { status: 'OK', etap: 'napraw', tura, pusta: true, tabela, doOperatora: doOperatora.map((w) => w.id) }
  }

  const wynik = await agent(
    `Jestes agentem naprawczym tury ${tura} pull requesta zadania "${zadanie}". Naprawiasz DOKLADNIE to,
co jest na listach ponizej${padleCi.length ? ' i w bloku CZERWONE CI' : ''} — ani mniej, ani wiecej. Rozszerzanie zakresu poza te listy jest zabronione:
kazda dodatkowa zmiana wraca do Ciebie jako kolejny komentarz bota w nastepnej turze.

DO NAPRAWY (${doNaprawy.length}):
${JSON.stringify(doNaprawy, null, 2)}

DO ODRZUCENIA — odpowiadasz w watku, NIE zmieniasz kodu (${doOdrzucenia.length}):
${JSON.stringify(doOdrzucenia, null, 2)}

REGULY PROJEKTU dla poprawianych plikow, przed naprawa: \`node .claude/scripts/wiedza/wiedza.mjs wycinek --pliki <pliki z watkow DO NAPRAWY i wszystkie pliki klas z napraw-szerzej, bez :linia, po przecinku>\`
(pole tresc; pusta — brak regul dla tych plikow). To reguly z poprzednich zadan tego projektu, ktore builder dostal w prompcie;
poprawka lamiaca ktorakolwiek z nich wraca jako kolejny komentarz bota albo jako defekt po merge'u.

1. NAPRAWA. Idz po klastrach: watki z tym samym \`klaster\` maja WSPOLNA przyczyne i zamyka je jedna
   zmiana — nie lataj kazdego osobno.
   Klasa \`napraw-szerzej\` (vibersi PR #9: seedy w 4 rundach, bo kazda naprawa lapala tylko zarzut w plikach PR):
   a) lista kontrolna calej reguly klasy — zarzut bota plus reguly z wycinka wiedzy dla tej klasy plikow, punkt po punkcie;
   b) wszystkie pliki klasy w repo, nie tylko z PR: \`git ls-files '<glob>'\` z globem z uzasadnienia (brak globu — wyprowadz
      go z plikow watku i wpisz do odpowiedzi);
   c) kazdy plik z (b) sprawdzony wg (a) i poprawiony tam, gdzie lamie regule;
   d) odpowiedz w watku wymienia sprawdzone pliki (glob, liczba i lista poprawionych) — bot widzi, ze regula objeta w calosci.
   ZAKAZ TEST-WEAKENINGU (twardy): nie osłabiaj asercji zachowania, zeby przeszly — napraw implementacje. Testy mozesz DODAWAC.
   Gdy uwaga bota dotyczy brakujacego przypadku brzegowego, najpierw znajdz istniejacy test tego zachowania (grep nazwy funkcji,
   trasy albo komponentu w plikach testow repo) i rozszerz go o ten przypadek; nowy plik testu zakladasz tylko dla modulu bez pliku
   testow. Wyjatki, wszystkie nazwane w commicie: atrapa odtwarzajaca sekwencje wywolan, gdy watek wymaga zmiany tej sekwencji;
   test, ktory opisuje zachowanie zmieniane przez watek; zielony test, ktory reguly kodu (sekcja Testowanie) pozwalaja
   usunac, gdy watek dotyczy tego testu; przy powtorce commit podaje plik i nazwe testu, ktory zostaje.
   Platnej funkcji dostawcy nie wlaczasz, takze gdy proponuje ja bot: naprawiasz bez oplaty albo wpisujesz watek do nieruszone[].
   Platna funkcja dostawcy = funkcja zewnetrznej uslugi niedostepna w planie darmowym, platna od uzycia albo wymagajaca wyzszego planu
   (np. transformacje obrazow Supabase), ktorej nie ma ani w planie zadania, ani w kodzie sprzed zadania; uzycie dodane w tym zadaniu nie jest
   zgoda operatora. Zwykle uzycie uslugi, ktora projekt juz ma (tabela, plik w Storage, Edge Function, kolejny mail), nia nie jest.
   Nie wiesz, czy funkcja jest platna: traktujesz ja jak platna.
${nieostatnia ? `1a. KNOWN-ISSUES: pliku w tej czesci PR NIE zmieniasz, takze gdy lezy w drzewie (zmiana daje konflikt przy starcie nastepnej czesci). Czytasz go przez
   \`git show 'feature/${zadanie}:docs/completed/${zadanie}/known-issues.md'\` i sprawdzasz otwarte wpisy \`- 🟡\` i \`- 🟠\` spoza sekcji "## Zamkniete"
   i "## Decyzje operatora", ktore wskazuja pliki zmienione w tej turze. Linie, ktorych usterki po Twojej zmianie nie ma juz w kodzie (sprawdz w pliku,
   nie z pamieci), wpisujesz 1:1 do wpisyDoZamkniecia: przeniesie je sesja. zamknieteWpisy = [].` : `1a. KNOWN-ISSUES (\`docs/completed/${zadanie}/known-issues.md\`, brak = \`docs/active/${zadanie}/known-issues.md\`): otwarte wpisy
   \`- 🟡\` i \`- 🟠\` spoza sekcji "## Zamkniete" i "## Decyzje operatora", ktore wskazuja pliki zmienione w tej turze. Wpis, ktorego
   usterki po Twojej zmianie nie ma juz w kodzie (sprawdz w pliku, nie z pamieci): przenies linie do "## Zamkniete" (brak sekcji = dodaj ja na koncu
   pliku) z dopiskiem \` — naprawione w /dev-pr, tura ${tura}\` i wpisz ja do zamknieteWpisy. Plik jedzie w commicie tury. Naprawiony
   czesciowo zostaje otwarty. wpisyDoZamkniecia = []. Otwarty wpis o usterce, ktorej juz nie ma, trafial do opisu PR i do przegladu nastepnych
   zadan (aa-exam: 4 takie).`}
2. WALIDACJA przed commitem: typecheck, testy, build. Wynik zapisz w \`walidacjaDetal\` (ktore komendy,
   z jakim skutkiem). Walidacja FAIL => NIE commituj i NIE pushuj, zwroc walidacja="FAIL" z detalem.
3. COMMIT: przed nim \`node .claude/scripts/bramki/formatowanie.mjs --pliki <zmienione pliki po przecinku>\` (CI projektu sprawdza format jako
   pierwsze; projekt bez format:check = status pominieta). Potem commit jawnym pathspec zmienionych plikow (ZAKAZ \`git add -A\` i \`git add .\`), komunikat
   \`fix(pr): tura ${tura} — poprawki po review bota\`. ${BLOK_STEMPLA}
   Potem \`git push origin "$(git branch --show-current)"\`.
4. ODPOWIEDZI W WATKACH, po pushu. Kazdy watek z obu list dostaje odpowiedz po polsku, zakonczona osobna linia ze znacznikiem:
   - naprawiony: co konkretnie zmienilismy i gdzie (plik:linia), jednym-dwoma zdaniami, „Naprawione w <sha>”, znacznik
     \`<!-- dev-pr:{"decyzja":"naprawione","tura":${tura},"sha":"<pelny SHA commita>"} -->\`,
   - odrzucony: dlaczego — dokument decyzji i uzasadnienie z pola \`uzasadnienie\`, znacznik \`<!-- dev-pr:{"decyzja":"odrzucone","tura":${tura}} -->\`.
     Odmowa bez dokumentu decyzji jest niedopuszczalna — wtedy NIE odpowiadaj odmowa, tylko zostaw watek nieruszony.
   NIE rozwiazuj watkow — rozwiazany watek znika operatorowi z widoku.
5. GUARD PLIKOW BINARNYCH: po commicie \`git diff --numstat HEAD~1..HEAD\`; plik z "-" zamiast liczb,
   ktory NIE jest legalnym binarium (.png .jpg .jpeg .gif .webp .avif .ico .bmp, .woff .woff2 .ttf .otf,
   .pdf .zip .gz .mp4 .mp3, bun.lockb), wpisz do plikiBinarne[]. Typowa przyczyna: surowe bajty sterujace
   wpisane do pliku zrodlowego zamiast sekwencji ucieczki — kazdy kolejny agent padnie na jego Read.

Watek, ktorego nie zamknales, wpisz do nieruszone[] — nie udawaj, ze zostal zaadresowany.
${padleCi.length ? `${blokCzerwoneCi(padleCi)}\n` : ''}${BLOK_KOMEND_PROJEKTU}${BLOK_GH}`,
    { schema: NAPRAWA, agentType: 'klasa-naprawiacz', effort: 'high', label: `pr:napraw:tura-${tura}` }
  )
  if (!wynik) return { status: 'BLAD', etap: 'napraw', tura, powod: 'Agent naprawczy zwrocil null — zmiany moga byc czesciowo na dysku, sprawdz `git status`.' }
  const tabela = tabelaTury(tura, zTury.watki, wynik)

  const plikiBinarne = wynik.plikiBinarne || []
  if (plikiBinarne.length) {
    log(`/dev-pr tura ${tura}: STOP — git widzi jako binarne pliki, ktore powinny byc tekstem: ${plikiBinarne.join(', ')}`)
    return {
      status: 'STOP', etap: 'napraw', tura, plikiBinarne,
      powod: `Po naprawie git widzi jako BINARNE pliki, ktore powinny byc tekstem: ${plikiBinarne.join(', ')}. Najprawdopodobniej wpisano do nich surowe bajty sterujace zamiast sekwencji ucieczki. Kazdy kolejny agent, ktory zrobi Read takiego pliku, rozlaczy sie na APIError.`,
      naprawa: 'Napraw te pliki POZA pipelinem i NIE otwieraj ich Readem: cofnij zmiane (`git checkout HEAD~1 -- <plik>`) albo przepisz plik z sekwencjami ucieczki. Potwierdz `file <plik>` = "... text", zacommituj, wypchnij i wroc do /dev-pr.',
    }
  }
  if (wynik.walidacja === 'FAIL') {
    log(`/dev-pr tura ${tura}: walidacja FAIL — bez commita i bez pusha (${wynik.walidacjaDetal || 'brak detalu'})`)
    return {
      status: 'STOP', etap: 'napraw', tura, ...wynik, tabela,
      powod: `Tura ${tura}: walidacja po naprawach zakonczyla sie FAIL, wiec nic nie zostalo zacommitowane ani wypchniete. ${wynik.walidacjaDetal || ''}`,
      naprawa: 'Doprowadz walidacje do zieleni recznie (zmiany sa w drzewie roboczym), zacommituj, wypchnij — i wroc do /dev-pr po kolejna recenzje przyrostowa.',
    }
  }
  if (wynik.walidacja === 'BRAK-KOMEND') {
    log(`/dev-pr tura ${tura}: package.json nie ma skryptow walidacyjnych — poprawki poszly BEZ bramki jakosci (${wynik.walidacjaDetal || ''})`)
  }
  log(`/dev-pr tura ${tura}: naprawiono ${wynik.naprawione.length}, odrzucono ${wynik.odrzucone.length}, nieruszone ${wynik.nieruszone.length}, odpowiedzi ${wynik.odpowiedziWyslane}, commit ${wynik.commit || 'brak'}, push ${wynik.push ? 'tak' : 'NIE'}`)
  return { status: 'OK', etap: 'napraw', tura, ...wynik, tabela, doOperatora: doOperatora.map((w) => w.id) }
}
const ciWejsciowe = (args && args.ci && Array.isArray(args.ci.padle)) ? args.ci.padle : []
if (etap === 'napraw') return etapNapraw(tura, tokenWejsciowy, watkiWejsciowe, wybor, ciWejsciowe)

/**
 * Czerwone CI bez watkow do naprawy (albo bez recenzji bota). Commit nie ma tematu „tura N”, wiec nie zuzywa sufitu tur.
 * @param {any[]} padle
 */
async function etapNaprawCi(padle) {
  if (!padle.length) return { status: 'STOP', etap: 'napraw-ci', powod: 'brak args.ci.padle — przekaz pole ci z etapu zbierz', naprawa: 'Wywolaj etap zbierz, potem napraw-ci z jego polem ci.' }
  const wynik = await agent(
    `Jestes agentem naprawczym czerwonego CI pull requesta zadania "${zadanie}". Naprawiasz tylko to, przez co padly checki z listy:
kazda dodatkowa zmiana wraca jako kolejny komentarz bota. W watkach nie odpowiadasz.
${blokCzerwoneCi(padle)}

REGULY PROJEKTU przed naprawa: \`node .claude/scripts/wiedza/wiedza.mjs wycinek --pliki <pliki, ktore zmienisz, po przecinku>\` (pole tresc).
1. WALIDACJA przed commitem: skrypty, ktore padly w CI, oraz typecheck i testy. FAIL => NIE commituj i NIE pushuj, walidacja "FAIL" z detalem.
   Bez zmian w kodzie (wszystko w ciNieruszone) => walidacja "NIE-DOTYCZY", commit null, push false.
2. COMMIT: przed nim \`node .claude/scripts/bramki/formatowanie.mjs --pliki <zmienione pliki po przecinku>\`. Potem commit jawnym pathspec
   (ZAKAZ \`git add -A\` i \`git add .\`), komunikat \`fix(pr): CI — <co naprawiono, kilka slow>\`. ${BLOK_STEMPLA}
   Potem \`git push origin "$(git branch --show-current)"\`.
3. GUARD PLIKOW BINARNYCH: \`git diff --numstat HEAD~1..HEAD\`; plik tekstowy z "-" zamiast liczb wpisz do plikiBinarne[].
Zwroc obiekt zgodny ze schematem.
${BLOK_KOMEND_PROJEKTU}${BLOK_GH}`,
    { schema: NAPRAWA_CI, agentType: 'klasa-naprawiacz', effort: 'high', label: `pr:napraw-ci:${zadanie}` }
  )
  if (!wynik) return { status: 'BLAD', etap: 'napraw-ci', powod: 'Agent naprawy CI zwrocil null — zmiany moga byc czesciowo na dysku, sprawdz `git status`.' }
  if ((wynik.plikiBinarne || []).length) {
    return { status: 'STOP', etap: 'napraw-ci', ...wynik, powod: `Po naprawie CI git widzi jako BINARNE pliki, ktore powinny byc tekstem: ${wynik.plikiBinarne.join(', ')}`, naprawa: 'Cofnij zmiane tych plikow (`git checkout HEAD~1 -- <plik>`) i nie otwieraj ich Readem.' }
  }
  if (wynik.walidacja === 'FAIL') {
    return { status: 'STOP', etap: 'napraw-ci', ...wynik, powod: `Naprawa czerwonego CI: walidacja FAIL, nic nie zostalo wypchniete. ${wynik.walidacjaDetal || ''}`, naprawa: 'Doprowadz walidacje do zieleni (zmiany sa w drzewie roboczym), zacommituj, wypchnij i wroc do /dev-pr.' }
  }
  log(`/dev-pr: naprawa CI — naprawione ${wynik.naprawione.length}, poza kodem ${wynik.ciNieruszone.length}, commit ${wynik.commit || 'brak'}, push ${wynik.push ? 'tak' : 'NIE'}`)
  return { status: 'OK', etap: 'napraw-ci', ...wynik }
}
if (etap === 'napraw-ci') return etapNaprawCi(ciWejsciowe)

// ── Etap: merge (Faza 6 — bramka merge'a) ─────────────────────────────────

/** Krok 6: bramka merge'a liczona w JS; merge tylko przy `auto`. Wola ja etap `merge` i petla `tury`. @param {boolean} auto */
async function etapMerge(auto) {
  const stan = await agent(
    `Zbierz stan pull requesta zadania "${zadanie}" na potrzeby bramki merge'a. NICZEGO nie mergeuj,
nie zmieniaj kodu i nie odpowiadaj w watkach — masz TYLKO odczytac fakty.

1. Stan PR i CI wg bloku stanu nizej. ciBrak = true, gdy \`statusCheckRollup\` jest pusty (PR nie ma zadnego checka), inaczej false.
   ciTylkoBot = true, gdy jedynym checkiem PR jest check bota recenzji (CodeRabbit), inaczej false.
2. stanPr = stdout 1:1 komendy \`${KOMENDA_STANU}\`. Watkow nie liczysz i nie oceniasz: robi to orkiestrator.
3. ryzyko = stdout 1:1: \`node .claude/scripts/pr/ryzyko.mjs --baza origin/<glowna>\` (glowna = galaz bazowa PR).
4. smoke = stdout 1:1: \`node .claude/scripts/smoke/otwarte.mjs --zadanie ${zadanie}${czesc ? ` --czesc ${czesc}` : ''}\`.

Zwroc obiekt zgodny ze schematem.${BLOK_STANU_PR}${BLOK_GH}`,
    { schema: MERGE_STAN, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: `pr:merge-stan:${zadanie}` }
  )
  if (!stan) return { status: 'BLAD', etap: 'merge', powod: 'Odczyt stanu PR zwrocil null (agent padl).' }

  const stanPr = odczytStanuPr(stan.stanPr)
  const tury = stanPr ? stanPr.tury : turyWykonane
  const krotkieReview = krotkieReviewTury(stanPr, reviewOstatniejTury)
  const przedMergem = bramkaPrzedMergem(stan.smoke, przedMergemZrobione)
  const faktyBramki = {
    mergeable: stan.mergeable, mergeStateStatus: stan.mergeStateStatus, ciZielone: stan.ciZielone, ciDetal: stan.ciDetal,
    // Nieznany stan nie moze dac MERGUJ: otwarty watek bez naszej decyzji liczy sie jak defekt do naprawy.
    watkiNapraw: stanPr ? stanPr.liczniki.otwarty : 1, watkiDoOperatora: 0,
    recenzjaCzubka: stanPr ? stanPr.recenzjaCzubka : { ok: false, powod: `stan-pr.mjs nieczytelny: ${String(stan.stanPr).slice(0, 200)}` },
    czekanieNaBota: stanPr?.czekanieNaBota ?? null,
    krotkieReview, przedMergem,
    bezBota, ciBrak: stan.ciBrak, ciTylkoBot: stan.ciTylkoBot === true, zgodaBezCi,
  }
  const informacje = stanPr ? {
    rozstrzygniete: stanPr.watki.filter((w) => w.stan === 'rozstrzygniety').map((w) => w.plik),
    czekajaNaBota: stanPr.watki.filter((w) => w.stan === 'naprawiony-czeka-na-bota').map((w) => w.plik),
    poLimicieBota: stanPr.czekanieNaBota?.poLimicie ? stanPr.czekanieNaBota.watki : [],
    reviewDecision: stanPr.reviewDecision,
  } : null

  // BRAMKA LICZONA W JS: MERGUJ wtedy i tylko wtedy, gdy wszystkie warunki z warunkiMerge sa spelnione.
  const warunki = warunkiMerge(faktyBramki).map(({ nazwa, ok, jest }) => ({ nazwa, ok, jest }))
  const rek = rekomendacja(faktyBramki, tury)
  log(`/dev-pr: rekomendacja ${rek}`)
  // Zielona bramka mowi, ze kod przeszedl sprawdzenie. Ryzyko mowi, co boli, gdy mimo to jest zly — operator widzi je w pytaniu o merge.
  const ryzyko = odczytRyzyka(stan.ryzyko)
  log(`/dev-pr: ryzyko — ${ryzyko ? ryzyko.obszary.map((o) => o.obszar).join(', ') || 'bez wrazliwych obszarow' : 'NIE POLICZONO'}`)
  if (rek !== 'MERGUJ') {
    const niespelnione = warunki.filter((w) => !w.ok)
    return { status: 'GOTOWY-DO-DECYZJI', etap: 'merge', rekomendacja: rek, stan: faktyBramki, niespelnione, warunki, informacje, krotkieReview, ryzyko }
  }
  if (!auto) {
    log("/dev-pr: wszystkie warunki merge'a spelnione — merge zostaje decyzja operatora (tryb interaktywny albo --bez-merge)")
    return { status: 'GOTOWY-DO-MERGE', etap: 'merge', rekomendacja: rek, stan: faktyBramki, warunki, informacje, ryzyko }
  }
  const merge = await agent(
    `Decyzje o merge'u pull requesta zadania "${zadanie}" podjal operator, a warunki bramki zweryfikowal kod orkiestratora
(mergeable, mergeStateStatus, watki, CI${bezBota ? '' : ', recenzja czubka'}). Nie oceniasz tej decyzji i nie sprawdzasz jej z dokumentami projektu.
Wykonaj: \`gh pr merge --squash --delete-branch\`. Gdy komenda zwroci blad — NIE probuj innych strategii
ani \`--admin\`: zwroc zmergowany=false z trescia bledu. Zwroc obiekt zgodny ze schematem.${BLOK_GH}`,
    // Klasa bez CLAUDE.md: agent z dokumentami projektu odmowil merge'a po decyzji operatora (aa-exam PR #48).
    { schema: MERGE_WYNIK, agentType: 'klasa-mechaniczny', label: `pr:merge:${zadanie}` }
  )
  if (!merge) return { status: 'BLAD', etap: 'merge', stan, powod: 'Merge zwrocil null — sprawdz stan PR recznie przed ponowieniem.' }
  log(`/dev-pr: merge ${merge.zmergowany ? 'wykonany' : 'NIE wykonany'} — ${merge.detal}`)
  return { status: merge.zmergowany ? 'ZMERGOWANY' : 'MERGE-NIEUDANY', etap: 'merge', rekomendacja: rek, stan: faktyBramki, merge, warunki, informacje, ryzyko }
}
if (etap === 'merge') return etapMerge(auto)

// ── Etap: tury (petla trybu autonomicznego: czekanie na bota -> zbierz -> napraw, az do bramki merge'a) ──
// Analiza autopilota 2026-12, punkt 3 (telemetria 9.10–20.12): sesja glowna /dev-pr kosztowala 110 M jedn. przy 62 M workflowu,
// ktory robi wlasciwa robote. Powod: sesja wolala kazdy etap osobno i sama czekala na bota (58 tur p50, rozmowa 106 -> 260 tys.
// tokenow), a po kazdym czekaniu dluzszym niz kilka minut cala rozmowa liczyla sie od nowa po pelnej cenie. W trybie autonomicznym
// operator o nic nie jest pytany miedzy startem a bramka merge'a, wiec caly ten odcinek idzie jednym wywolaniem. Czekanie w agencie
// workflowu dziala juz w etapach po merge'u (KROK_CI_GLOWNEJ czeka na CI do ~36 min). Tryb interaktywny zostaje przy etapach.

const CZEKANIE = {
  type: 'object',
  additionalProperties: false,
  properties: {
    wynik: { type: 'string', description: 'ostatnia linia stdout ostatniego uruchomienia czekaj-na-bota.mjs 1:1 (JSON w jednej linii); "" gdy skrypt nic nie wypisal' },
    wywolan: { type: 'integer', description: 'ile razy komenda zostala uruchomiona' },
    ci: { type: 'string', description: 'ostatnia linia stdout ostatniego uruchomienia ci-pr.mjs 1:1 (JSON w jednej linii)' },
  },
  required: ['wynik', 'wywolan', 'ci'],
}
const ODCZEKANIE = {
  type: 'object',
  additionalProperties: false,
  properties: { sekundy: { type: 'integer', description: 'laczny czas wykonanych komend sleep' } },
  required: ['sekundy'],
}
// Dwa powroty z bramki „CZEKAJ NA BOTA” mieszcza sie w 10 minutach, po ktorych bramka przepuszcza merge (punkt 64).
const MAKS_POWROTOW_Z_BRAMKI = 2
// Bezpiecznik petli: 3 tury z commitem, 2 naprawy CI, tury z samymi odpowiedziami, powroty na ten sam czubek i z bramki, czekanie na limit bota.
const MAKS_OBROTOW_PETLI = 24

/** Krok 2: czekanie na recenzje bota dla czubka galezi, oknami po OKNO_CZEKANIA_MIN. @param {number} limitMin */
async function czekajNaRecenzje(limitMin) {
  const okna = oknaCzekania(limitMin)
  const o = await agent(
    `Czekasz na recenzje bota dla czubka pull requesta biezacej galezi (zadanie "${zadanie}"), potem na jego CI. Niczego nie zmieniasz i sam nie piszesz na PR.
1. Komenda, w korzeniu repo, na pierwszym planie (nie w tle):
\`node .claude/scripts/pr/czekaj-na-bota.mjs --sha "$(git rev-parse HEAD)" --limit-min ${OKNO_CZEKANIA_MIN}${prosby ? ' --popros' : ''}\`
${LIMIT_BASH}
Komenda milczy do konca, nawet ${OKNO_CZEKANIA_MIN} minut, i wypisuje jedna linie JSON z polem stan. To nie zwis: nie przerywaj jej i nie
uruchamiaj drugiej obok. stan "limit" = uruchom te sama komende jeszcze raz, lacznie najwyzej ${okna} razy.${prosby ? `
stan "czeka-na-limit" = bot ma limit planu, a skrypt sam poprosi o recenzje, gdy limit minie (operator sie zgodzil): ta sama komenda jeszcze raz,
lacznie najwyzej ${OKNA_LIMITU} razy. Oba stany liczysz osobno: po "czeka-na-limit" wyniki "limit" licza sie od zera, bo bot dopiero zaczal recenzje.` : ''} Kazdy inny stan konczy
czekanie od razu. Komenda bez linii JSON (przerwana limitem czasu) = wynik "" i koniec tego kroku.
wynik = ostatnia linia stdout ostatniego uruchomienia 1:1; wywolan = ile razy uruchomiles komende.
2. Potem, takze gdy bot nie zrecenzowal: \`${KOMENDA_CI} --czekaj-min 9\`, tak samo na pierwszym planie i z tym samym parametrem timeout.
stan "w-toku" = jeszcze raz, lacznie najwyzej 3 razy. ci = ostatnia linia stdout ostatniego uruchomienia 1:1. Zwroc obiekt zgodny ze schematem.`,
    { schema: CZEKANIE, agentType: 'klasa-mechaniczny-pomiar', label: `pr:czekaj:${zadanie}` }
  )
  const czekanie = { ...odczytCzekania(o && o.wynik, limitMin), wywolan: (o && o.wywolan) || 0, ci: odczytCi(o && o.ci) }
  log(`/dev-pr: czekanie na bota — ${czekanie.stan}${czekanie.recenzja ? `, recenzja czubka: ${czekanie.recenzja}` : ''} (${czekanie.powod || 'bez powodu'}); CI: ${czekanie.ci.stan}${czekanie.ci.padle.length ? ` (${nazwyPadlych(czekanie.ci)})` : ''}`)
  return czekanie
}

/** Bramka „CZEKAJ NA BOTA”: reszta 10 minut po recenzji czubka, w komendach po najwyzej 5 minut. @param {number} minuty */
async function odczekaj(minuty) {
  const sekundy = Math.min(Math.max(Math.ceil((Number.isFinite(minuty) ? minuty : 1) * 60), 30), 600)
  const kroki = sekundy > 300 ? [300, sekundy - 300] : [sekundy]
  await agent(
    `Odczekaj ${sekundy} s: uruchom po kolei, na pierwszym planie, ${kroki.map((k) => `\`sleep ${k}\``).join(', potem ')}. Komendy milcza do konca, to nie zwis.
${LIMIT_BASH}
Niczego innego nie uruchamiaj. sekundy = suma wykonanych. Zwroc obiekt zgodny ze schematem.`,
    { schema: ODCZEKANIE, agentType: 'klasa-mechaniczny-pomiar', label: `pr:odczekaj:${zadanie}` }
  )
}

if (etap === 'tury') {
  if (bezBota) return { status: 'BLAD', etap, powod: 'Tryb bez bota nie ma tur: wolaj etap merge z bezBota: true.' }
  const limitTur = Math.min(args && Number.isInteger(args.tury) && args.tury >= 1 ? args.tury : SUFIT_TUR, SUFIT_TUR)
  const limitMin = limitCzekania(args && args.limitMin)
  /** @type {Map<string, any>} */
  const zebrane = new Map()
  /** @type {any[]} */
  const rundy = []
  /** @type {string[]} */
  const tabele = []
  /** @type {any} */
  let ostatnie = null
  /** @type {any} */
  let czekanie = null
  let turyZCommitem = 0
  // Numer tury dla klasyfikatora; rzadzi i tak stan PR (turaZeStanu liczy commity `fix(pr): tura N`).
  let nastepnaTura = tura
  let pominCzekanie = false
  let powrotyZBramki = 0
  /** @type {Set<string>} */
  const czubkiPowtorzone = new Set()
  /** @type {any} */
  let ci = null
  /** @type {any[]} */
  const naprawyCi = []
  /** @type {string[]} */
  const ciNieruszone = []
  /** @type {string[]} */
  const wpisyDoZamkniecia = []
  /** @type {Map<string, number>} */
  const czekaniaNaLimit = new Map()
  /** @type {Set<string>} */
  const ponowionePoLimicie = new Set()
  /** @param {string} status @param {Record<string, any>} pola */
  const wynikPetli = (status, pola) => ({
    status, etap, tura: ostatnie ? ostatnie.tura : tura,
    rekomendacja: rekomendacjaPetli(status, { powod: pola.powod, stanBota: czekanie && czekanie.stan, zZbierania: ostatnie ? ostatnie.rekomendacja : null, zBramki: pola.merge && pola.merge.rekomendacja }),
    rundy, tabele, watki: [...zebrane.values()],
    // Stan CI trafia do sesji przy kazdym statusie, takze gdy bot nie zrecenzowal czubka: padle checki z liniami bledow i co zrobiono.
    ci: { ...(ci || { stan: 'nieznane', padle: [], wToku: [] }), naprawy: naprawyCi, nieruszone: ciNieruszone },
    wpisyDoZamkniecia,
    doOperatora: ostatnie ? ostatnie.watki.filter((/** @type {any} */ w) => w.klasa === 'do-operatora').map((/** @type {any} */ w) => ({ id: w.id, plik: w.plik, wplywNaProjekt: w.wplywNaProjekt, url: w.url })) : [],
    licznik: ostatnie ? ostatnie.licznik : null,
    pozaTura: ostatnie ? { rozstrzygniete: ostatnie.rozstrzygniete.length, czekajaNaBota: ostatnie.czekajaNaBota.length, stareOgolne: ostatnie.stareOgolne.length, rozstrzygnieteOgolne: ostatnie.rozstrzygnieteOgolne.length, bledyPotwierdzonych: ostatnie.potwierdzone.bledy } : null,
    bot: czekanie,
    // Pola telemetrii run.pr (jak w etapie zbierz): numer PR, liczba plikow, czubek i czesc.
    prNumer: ostatnie ? ostatnie.prNumer : null, plikiPr: ostatnie ? ostatnie.plikiPr : null, headRefOid: ostatnie ? ostatnie.headRefOid : null, czesc,
    ...pola,
  })

  /**
   * Naprawa samego czerwonego CI. `dalej: true` = nowy commit na GitHubie, petla czeka na bota i CI od nowa.
   * @returns {Promise<{ dalej: boolean, wynik?: Record<string, unknown> }>}
   */
  const naprawCi = async () => {
    // Przyczyna poza kodem nie zniknie po kolejnej probie; pozostale padle checki naprawiamy dalej.
    const padle = ci && ci.stan === 'czerwone' ? padleDoNaprawy(ci.padle, ciNieruszone) : []
    if (!padle.length || naprawyCi.length >= MAKS_NAPRAW_CI) return { dalej: false }
    const n = await etapNaprawCi(padle)
    naprawyCi.push({ checki: padle.map((/** @type {any} */ p) => p.nazwa), status: n.status, naprawione: n.naprawione || [], walidacjaDetal: n.walidacjaDetal ?? null, commit: n.commit ?? null, push: n.push ?? null })
    ciNieruszone.push(...(n.ciNieruszone || []))
    if (n.status !== 'OK') return { dalej: false, wynik: wynikPetli(n.status, { powod: n.powod, naprawa: n.naprawa || null, plikiBinarne: n.plikiBinarne || [] }) }
    if (!n.commit) return { dalej: false }
    if (n.push !== true) return { dalej: false, wynik: wynikPetli('NIEWYPCHNIETA', { powod: `naprawa CI niewypchnieta: commit ${n.commit} nie dotarl na GitHub`, naprawa: 'Wypchnij galaz i wroc do /dev-pr.' }) }
    return { dalej: true }
  }

  for (let obrot = 0; obrot < MAKS_OBROTOW_PETLI; obrot += 1) {
    // Krok 2. Tura bez commita (same odpowiedzi w watkach) nie ma czego recenzowac, wiec petla od razu zbiera.
    if (!pominCzekanie) {
      czekanie = await czekajNaRecenzje(limitMin)
      ci = czekanie.ci
      if (czekanie.stan !== 'gotowa') {
        // Czerwone CI nie czeka na bota: nowy commit i tak wymaga recenzji, a limit planu mija w tym samym czasie.
        if (STANY_CZEKANIA_NA_BOTA.includes(czekanie.stan)) {
          const n = await naprawCi()
          if (n.wynik) return n.wynik
          if (n.dalej) continue
        }
        const czekan = (czekaniaNaLimit.get(String(czekanie.sha)) || 0) + 1
        if (czekanie.stan === 'czeka-na-limit' && czekan < MAKS_CZEKAN_NA_LIMIT) {
          czekaniaNaLimit.set(String(czekanie.sha), czekan)
          continue
        }
        // Bot przyjal prosbe i recenzuje, a okna zuzylo czekanie na limit: jeszcze jedno czekanie na ten czubek, zamiast oddac PR czlowiekowi.
        const poLimicie = czekan > 1 || czekanie.wywolan > oknaCzekania(limitMin)
        if (prosby && czekanie.stan === 'limit' && poLimicie && !ponowionePoLimicie.has(String(czekanie.sha))) {
          ponowionePoLimicie.add(String(czekanie.sha))
          continue
        }
        return wynikPetli('BOT', { powod: `bot nie zrecenzowal czubka: ${czekanie.stan} — ${czekanie.powod}`, naprawa: 'Kodu nie zmieniamy bez recenzji czubka. Po odpowiedzi bota: /dev-pr od nowa (stan PR jest na GitHubie).' })
      }
    }
    pominCzekanie = false

    // Krok 3.
    const z = await etapZbierz(nastepnaTura)
    if (z.status !== 'OK') return wynikPetli('BLAD', { powod: z.powod })
    ostatnie = z
    if (z.ci.stan !== 'nieznane') ci = z.ci
    nastepnaTura = z.tura
    dolaczWatki(zebrane, z.watki)
    // Recenzja nie dotyczy czubka: czekamy na przyrostowa, na ten sam czubek najwyzej raz. `recenzja: brak` nie odsyla do czekania
    // (bot bez uwag do czubka recenzji nie publikuje).
    if (z.recenzjaAktualna === false && czekanie && czekanie.recenzja === 'jest') {
      const czubek = String(czekanie.sha)
      if (czubkiPowtorzone.has(czubek)) {
        return wynikPetli('BOT', { powod: `status bota i recenzja sie nie zgadzaja (czubek ${czubek.slice(0, 8)}: ${czekanie.powod})`, naprawa: 'Kodu nie zmieniamy na podstawie nieaktualnych uwag. Sprawdz recenzje bota na PR.' })
      }
      czubkiPowtorzone.add(czubek)
      continue
    }

    // Kroki 4–5: tryb autonomiczny bierze `napraw` i `napraw-szerzej`; watek `do-operatora` daje rekomendacje DECYZJA OPERATORA
    // i konczy petle na bramce. Limit tur wywolania liczy tury z commitem, jak sufit.
    const samoCi = String(z.rekomendacja).startsWith(REK_CZERWONE_CI)
    if (String(z.rekomendacja).startsWith('KOLEJNA TURA') && !samoCi && turyZCommitem < limitTur) {
      const n = await etapNapraw(z.tura, z.token, z.watki, null, padleDoNaprawy(z.ci.padle, ciNieruszone))
      if (n.tabela) tabele.push(n.tabela)
      rundy.push(skrotTury(z.tura, n))
      ciNieruszone.push(...(n.ciNieruszone || []))
      wpisyDoZamkniecia.push(...(n.wpisyDoZamkniecia || []))
      if (n.status !== 'OK') return wynikPetli(n.status, { powod: n.powod, naprawa: n.naprawa || null, plikiBinarne: n.plikiBinarne || [] })
      // Tura bez commita i bez odpowiedzi niczego nie zmienila: drugie zebranie daloby to samo, wiec idziemy do bramki.
      if (!n.pusta && (n.commit || n.odpowiedziWyslane > 0)) {
        if (!n.commit) {
          pominCzekanie = true
          continue
        }
        turyZCommitem += 1
        nastepnaTura = z.tura + 1
        if (n.push !== true) {
          return wynikPetli('NIEWYPCHNIETA', { powod: `tura ${z.tura} niewypchnieta: commit ${n.commit} nie dotarl na GitHub, wiec bot go nie zrecenzuje`, naprawa: 'Wypchnij galaz i wroc do /dev-pr.' })
        }
        continue
      }
    }

    // Watki nie wymagaja tury albo wymagaja operatora, a CI jest czerwone: naprawa idzie przed bramka, zeby operator dostal zielony PR.
    const poCi = await naprawCi()
    if (poCi.wynik) return poCi.wynik
    if (poCi.dalej) continue

    // Krok 6: bramka merge'a. „CZEKAJ NA BOTA” = poprawka czeka na ocene bota do 10 min po recenzji czubka; potem zbierz jeszcze raz.
    const m = await etapMerge(auto)
    const reszta = m && m.stan && m.stan.czekanieNaBota ? m.stan.czekanieNaBota.resztaMin : null
    if (String(m.rekomendacja || '').startsWith('CZEKAJ NA BOTA') && powrotyZBramki < MAKS_POWROTOW_Z_BRAMKI) {
      powrotyZBramki += 1
      await odczekaj(reszta)
      pominCzekanie = true
      continue
    }
    log(`/dev-pr tury: ${turyZCommitem} tur z commitem w tym wywolaniu, watkow zebranych ${zebrane.size}, bramka: ${m.status}`)
    return wynikPetli('OK', { merge: m })
  }
  return wynikPetli('BLAD', { powod: `petla tur nie doszla do bramki merge'a w ${MAKS_OBROTOW_PETLI} obrotach — sprawdz stan PR (etap stan)` })
}

// ── Etap: claude-md (po potwierdzonym merge'u — CLAUDE.md uzgodniony z kodem) ─

// Potwierdzeniem merge'u jest plik decyzji zadania na glownej: trafia tam tylko z commitem archiwizacji zmergowanego PR.
// Bootstrap autopilota zatrzymuje kolejne zadanie, dopoki pole claude_md nie jest `uzgodniono`.
if (etap === 'claude-md') {
  const pominiecie = claudeMdCzesci(czesc, czesci)
  if (pominiecie) {
    log(`/dev-pr: krok CLAUDE.md pominiety — ${pominiecie}`)
    return { status: 'OK', etap, pominiety: true, powod: pominiecie }
  }
  const u = await agent(
    `Uzgadniasz CLAUDE.md z kodem po merge'u pull requesta zadania "${zadanie}". NIE commitujesz — commit robi
nastepny krok, po bramce rozmiaru liczonej w orkiestratorze.

1. GALAZ: glowna = \`gh repo view --json defaultBranchRef -q .defaultBranchRef.name\`; bez remote albo bez gh: main, gdy
   \`git rev-parse --verify --quiet refs/heads/main\` zwraca SHA, inaczej master. naGlownej = false (i koniec, nic nie zmieniaj),
   gdy \`git branch --show-current\` to inna galaz. Inne zmienione pliki w drzewie nie blokuja, bo commit idzie jawnymi sciezkami: wymien je w uwagi.
   Gdy \`git remote\` jest niepusty: \`git pull --ff-only\`; blad = naGlownej false i tresc bledu w uwagi.
2. PLIK DECYZJI: \`ls docs/decisions/*-${zadanie}.md\`. Brak = plikDecyzji null, prZmergowany = \`gh pr list --state merged --limit 200
   --json headRefName -q '[.[] | select(.headRefName == "feature/${zadanie}" or (.headRefName | startswith("feature/${zadanie}-cz")))] | length'\`
   wieksze od 0 (bez gh albo blad = null) i koniec. Przy pliku decyzji prZmergowany = null. poleClaudeMd = wartosc linii
   \`claude_md:\` z frontmattera. Wartosc "uzgodniono" = koniec bez zmian (krok juz wykonany).
3. FAKTY: punkty sekcji "## Do CLAUDE.md po merge'u" do fakty[] (punkt "brak" pomin).
4. znPrzed = \`git show HEAD:CLAUDE.md | wc -m\` (brak CLAUDE.md w HEAD = 0).
5. Gdy fakty[] niepuste, wprowadz je do CLAUDE.md: kazdy fakt raz, w sekcji, ktorej dotyczy. Zdanie, ktoremu fakt przeczy,
   popraw albo usun zamiast dopisywac obok. Bez historii zadania, dat i uzasadnien — te zostaja w pliku decyzji. Fakt, ktory
   CLAUDE.md juz zawiera, pomin. Innych zmian w CLAUDE.md nie rob.
   Fakt sprzeczny z kodem (sprawdz grepem to, co twierdzi o kodzie; aa-exam: plik decyzji kazal usunac proxy, a next.config je ustawia):
   nie wprowadzaj go, wpisz do rozjazdy[] jako "<fakt> — <plik:linia>".
   Fakt o zmiennej srodowiska (vibersi: zmienna wymagana w trybie produkcyjnym opisana jako opcjonalna): wymagalnosc bierzesz
   z walidatora konfiguracji (plik:linia) — np. schemat Zod env albo funkcja sprawdzajaca konfiguracje (\`grep -rn <NAZWA> src\`),
   nie z brzmienia pliku decyzji. Zmienna wymagana warunkowo opisujesz z warunkiem trybu ("wymagana gdy <warunek>"); bez
   walidatora piszesz to wprost ("brak walidacji w kodzie").
6. znPo = \`wc -m < CLAUDE.md\`. W zmiany jednym-dwoma zdaniami: co dopisano, poprawiono, usunieto (albo "bez zmian").

Zwroc obiekt zgodny ze schematem.`,
    { schema: UZGODNIENIE, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: `pr:claude-md:${zadanie}` }
  )
  if (!u) return { status: 'BLAD', etap, powod: 'Uzgodnienie CLAUDE.md zwrocilo null (agent padl) — sprawdz `git status` przed ponowieniem.' }
  const ponow = `/dev-pr --claude-md ${zadanie}`
  if (!u.naGlownej) {
    return { status: 'STOP', etap, powod: `krok CLAUDE.md wymaga galezi ${u.glowna} z czystym drzewem${u.uwagi ? ` (${u.uwagi})` : ''}`, naprawa: `\`git switch ${u.glowna} && git pull --ff-only\`, potem ${ponow}` }
  }
  // Zadanie zrobione poza archiwizacja /dev-docs-complete (vibersi poczta-monitoring-limitow, 01.11) nie ma pliku decyzji, a PR
  // jest zmergowany: STOP z rada „po merge'u ponow” prowadzil w petle. Nie ma faktow do uzgodnienia — krok pominiety.
  if (!u.plikDecyzji && u.prZmergowany === true) {
    const powod = `zadanie bez pliku docs/decisions/ (PR zmergowany, zadanie poza archiwizacja /dev-docs-complete) — brak faktow do uzgodnienia`
    log(`/dev-pr: krok CLAUDE.md pominiety — ${powod}`)
    return { status: 'OK', etap, pominiety: true, powod }
  }
  if (!u.plikDecyzji) {
    return { status: 'STOP', etap, powod: `brak pliku docs/decisions/<data>-${zadanie}.md na ${u.glowna} — PR zadania niezmergowany${u.prZmergowany === null ? ' albo nie dalo sie tego sprawdzic (gh)' : ''}`, naprawa: `Po merge'u PR: ${ponow}` }
  }
  if (u.poleClaudeMd === 'uzgodniono') {
    log(`/dev-pr: ${u.plikDecyzji} juz ma claude_md: uzgodniono — bez zmian`)
    return { status: 'OK', etap, plikDecyzji: u.plikDecyzji, juzUzgodniono: true }
  }
  const bramka = bramkaClaudeMd(u.znPrzed, u.znPo)
  if (bramka) {
    log(`/dev-pr: bramka CLAUDE.md STOP — ${bramka}`)
    return {
      status: 'STOP', etap, ...u, powod: bramka,
      naprawa: `Zmiana CLAUDE.md jest w drzewie bez commita (\`git diff CLAUDE.md\`). Przytnij ja do przyrostu <= ${PRZYROST_CLAUDE_MD} zn albo cofnij (\`git checkout -- CLAUDE.md\`), potem ${ponow}`,
    }
  }
  const komenda = komendaUzgodnienia(u.plikDecyzji)
  if (!komenda) return { status: 'BLAD', etap, powod: `nieoczekiwana sciezka pliku decyzji: ${u.plikDecyzji}` }
  const c = await agent(
    `Zamknij uzgodnienie CLAUDE.md zadania "${zadanie}" na galezi ${u.glowna}.
1. \`${komenda}\` — zmienia pole claude_md na "uzgodniono". Kod 3 = pola do-uzgodnienia nie ma: nie commituj, przejdz do pkt 3.
2. \`node .claude/scripts/bramki/formatowanie.mjs --pliki CLAUDE.md,${u.plikDecyzji}\` (kod 1 nie przerywa), potem \`git add -- ${u.plikDecyzji}\` oraz \`git add -- CLAUDE.md\`, gdy plik istnieje (zadnych innych sciezek), potem
   \`git commit -m "docs(${zadanie}): CLAUDE.md uzgodniony po merge'u"\` — temat w jednej linii, stopka wylacznie drugim \`-m\`.
   commit = krotki hash.
3. pole = sama wartosc (bez "claude_md: ") z \`git show HEAD:${u.plikDecyzji} | grep -m1 '^claude_md:'\`.
${krokiPoCommicie(4)}
Zwroc obiekt zgodny ze schematem.`,
    { schema: UZGODNIENIE_COMMIT, agentType: 'klasa-mechaniczny', label: `pr:claude-md-commit:${zadanie}` }
  )
  if (!c || c.pole !== 'uzgodniono') {
    return { status: 'BLAD', etap, powod: `pole claude_md po commicie: ${c ? c.pole : 'brak wyniku agenta'} — sprawdz ${u.plikDecyzji} i \`git log -1\`` }
  }
  const naruszenie = await pushMimoBezPusha('claude-md', c)
  if (!c.push) log(`/dev-pr: UWAGA — commit ${c.commit} bez pusha (${c.pushDetal}); pojedzie z nastepna galezia`)
  logCiGlownej('claude-md', c.ciGlownej)
  log(`/dev-pr: CLAUDE.md uzgodniony (${u.znPrzed} -> ${u.znPo} zn), ${u.plikDecyzji}: claude_md: uzgodniono, commit ${c.commit}`)
  if (u.rozjazdy?.length) log(`/dev-pr: UWAGA — fakty sprzeczne z kodem, niewprowadzone: ${u.rozjazdy.join('; ')}`)
  return { status: 'OK', etap, plikDecyzji: u.plikDecyzji, fakty: u.fakty, rozjazdy: u.rozjazdy || [], zmiany: u.zmiany, znPrzed: u.znPrzed, znPo: u.znPo, commit: c.commit, ciGlownej: c.ciGlownej, push: c.push, pushDetal: c.pushDetal, pushMimoBezPusha: naruszenie }
}

// ── Etap: compound (Faza 7 — baza wiedzy + petla zwrotna do reviewerow) ───
// Petla zwrotna (pkt 3 promptu) proponuje reviewerowi tylko regule ogolna. piszemy_wirale: 4 propozycje dla correctness-reviewer
// (03.11 i 09.11) bez decyzji, bo .claude/agents/ nalezy do szablonu i sync je nadpisuje — w projekcie nie bylo jak ich wdrozyc.
// Klasa projektowa wraca jako wpis z paths i ocena wyzszego szczebla; propozycji nie wysylamy poza projekt (prywatny kod).

if (etap === 'compound') {
  // Compound PR dokumentuje klasy bledow, ktore bot znalazl PO naszym review (pole ucieczki). Bez bota nie ma tego materialu.
  if (bezBota) {
    log('/dev-pr: compound pominiety — tryb bez bota, brak uwag bota do zapisania w bazie wiedzy')
    return { status: 'POMINIETY', etap, powod: 'tryb bez bota: compound PR opisuje uwagi bota, a tych nie ma', wpisy: [], propozycjeBramek: [], bramkiWdrozone: [], propozycjeDoReviewerow: [] }
  }
  const wynik = await agent(
    `Jestes czescia pipeline'u /dev-pr. Ten etap zamienia uwagi bota z tego pull requesta we wpisy bazy wiedzy,
bo bez nich te same klasy bledow wracaja w kolejnym PR.

Zadanie: "${zadanie}". Material: diff wszystkich tur poprawek tego pull requesta
(\`git log --oneline --grep="^fix(pr)"\` -> \`git diff <pierwszy>^..HEAD\`) oraz lista watkow bota:
${JSON.stringify(watkiWejsciowe, null, 2)}

1. Wykonaj procedure ze skilla .claude/skills/dev-compound/SKILL.md w TRYBIE COMPACT (autonomiczny, bez pytan),
   ale z jednym zawezeniem: dokumentujesz KLASY BLEDOW, ktore bot znalazl PO naszym wlasnym review.
   To jest najcenniejszy material, jaki ten pipeline produkuje — dowod, czego nasze review nie widzi.
   Pojedyncza literowka albo uwaga o stylu NIE jest klasa bledu i nie zasluguje na wpis.
   Kazdy solution ma pola wiedzy (sekcja "Pola wiedzy" skilla): klasa = klasaBledu watku, ucieczki co najmniej 1
   (bot znalazl te klase po naszym review).
2. Pola kazdego zapisanego solution: \`node .claude/scripts/wiedza/wiedza.mjs sprawdz <plik>\`. Kod 1 = popraw pola wg
   \`bledy\` i sprawdz drugi raz; dalej kod 1 — usun plik i dopisz "<tytul>: <bledy>" do odmowy.
   Po zapisie wpisow: \`node .claude/scripts/wiedza/wiedza.mjs indeks --zapisz\` (wpisy regula oraz kod/lint bez pola bramka;
   generuje docs/learned-patterns.md; \`zapisany: true\` = indeks=zapisany, a przy niepustym \`pominiete\` indeks=skrocony; \`zapisany: false\` = bramka indeksu, plik bez zmian, indeks=bramka). Pola bramka nie ustawiasz.
2a. ${MECHANIZM_W_KODZIE}
3. PETLA ZWROTNA DO REVIEWEROW. Sprawdz, czy ktoras klasa uwagi wystepuje w tym pull requescie
   NIE PIERWSZY RAZ — porownaj z wpisami w docs/solutions/ i z indeksem docs/learned-patterns.md. Dla klasy, ktora
   pojawia sie po raz DRUGI albo kolejny, rozstrzygnij, czy jej regula dotyczy KAZDEGO projektu, czy tylko tego.
   Kryterium to "dotyczy kazdego projektu", nie "nie da sie przypiac do sciezek": paths "**" przypina kazda regule.
   a) Regula PROJEKTOWA (wynika z plikow, domeny albo bibliotek tego projektu): BEZ propozycji do reviewera. Regula zostaje
      we wpisie z pkt 1 z polem paths i dociera do builderow i reviewerow przez wycinek wiedzy. Klasa wrocila mimo reguly,
      wiec ocen szczebel tego wpisu od nowa, od kod, potem lint: wpis kod albo lint wraca jako propozycja bramki (pkt 2a).
      Szczebel regula zostaje tylko wtedy, gdy lekcja wymaga osadu; szczebel_powod mowi, dlaczego nie wyzej. Prog doBramki
      indeksu (suma ucieczek co najmniej 3, skill dev-compound) dziala osobno: drugiej propozycji bramki dla tej klasy nie dopisujesz.
   b) Regula OGOLNA (dotyczy kazdego projektu, bez wzgledu na jego pliki, domene i biblioteki): zaproponuj ja KONKRETNEMU
      agentowi-reviewerowi (.claude/agents/<nazwa>.md), np. brakujacy naglowek bezpieczenstwa -> security-sentinel,
      brak limitu czasu w kliencie HTTP -> correctness-reviewer, rozjazd z wymaganiem -> spec-compliance-reviewer.
      Tresc reguly pisz bez nazw plikow, tabel i pojec tego projektu.
   **NIE EDYTUJ plikow agentow.** Pliki .claude/agents/ naleza do szablonu i sync-template je nadpisuje, wiec propozycja
   ogolna to propozycja do repo szablonu, nie zmiana w tym projekcie. Niczego nie wysylaj poza ten projekt (zadnego issue,
   pull requesta ani commita w innym repo): propozycje przenosi operator, recznie.
4. Gdy propozycje sa niepuste, dopisz na koncu docs/reviews/propozycje-do-reviewerow.md sekcje
   \`## <data z \`date +%F\`> ${zadanie}\`, pod naglowkiem linie "Do repo szablonu: reguly ogolne, do przeniesienia recznie przez operatora."
   i jedna linie na propozycje: \`- <agent> ← <klasa>: <regula> (wystapila w: <podstawa>)\`.
   Gdy pliku nie ma, utworz go z naglowkiem \`# Propozycje do reviewerow\` i zdaniem: "Propozycje regul ogolnych z compoundu /dev-pr,
   do przeniesienia do repo szablonu. Plikow .claude/agents/ w projekcie nie edytujemy: sync szablonu je nadpisuje."
   Sciezke zwroc w plikPropozycji (bez propozycji: null).
${odlozone.length ? `4a. WATKI ODLOZONE (otwarte po suficie tur albo odlozone do kolejnej czesci — bez nosnika gina po merge'u):
${JSON.stringify(odlozone, null, 2)}
   Gdy katalog docs/completed/${zadanie}/ istnieje w drzewie: dopisz do docs/completed/${zadanie}/known-issues.md (brak pliku = utworz
   z naglowkiem \`# Known issues — ${zadanie}\`) po jednej linii na watek: \`- 🟡 [bot] <plik> — <streszczenie> (watek: <url>)\`,
   powyzej sekcji "## Zamkniete", i dolacz plik do commitu w pkt 5. odlozoneZapisane = liczba dopisanych linii. Katalogu nie ma
   (czesc nieostatnia) = odlozoneZapisane 0 — start kolejnej czesci zbierze je z PR.
` : ''}${zalecenia.length ? `4b. ZALECENIA Z RAPORTU PR (do zrobienia przed wlaczeniem funkcji albo przed kolejnym krokiem operatora):
${JSON.stringify(zalecenia, null, 2)}
   Plik = najnowszy \`docs/operator/<data>-${zadanie}-smoke.md\` w drzewie. Dla kazdego zalecenia jedna linia
   \`- [ ] (po deployu) ${ZNACZNIK_ZALECENIA} <tresc> (PR #<numer>)\`, wstawiona bezposrednio PRZED nieodhaczona pozycja, ktorej dotyczy
   (pole przedPozycja; brak takiej pozycji = na poczatku sekcji z pozycjami po deployu, bez tej sekcji na koncu pliku). Zalecenie, ktore plik juz ma,
   pomijasz, ale liczysz. Dolacz plik do commitu w pkt 5. zaleceniaZapisane = ile zalecen jest w pliku. Pliku nie ma w drzewie = zaleceniaZapisane 0,
   niczego nie tworzysz: zapisze je sesja na galezi zadania.
` : ''}5. Zacommituj artefakty bazy wiedzy jawnym pathspec (docs/solutions/, docs/learned-patterns.md,
   docs/CONCEPTS.md, docs/reviews/propozycje-do-reviewerow.md, docs/completed/${zadanie}/known-issues.md, plik smoke'u z pkt 4b — te, ktore realnie zmieniles), bez \`git add -A\` i \`git add .\`.
   Przed commitem uruchom na tych plikach \`node .claude/scripts/bramki/formatowanie.mjs --pliki <pliki po przecinku>\`.
   commit = krotki hash; bez zmian do zacommitowania commit null, push false, pushDetal "brak commita"${bezPusha ? '' : ' i pomin pkt 7 (pkt 6 robisz)'}.
${krokiPoCommicie(6)}${bezPusha ? '' : `
   Po merge'u z \`--delete-branch\` biezaca galaz to glowna, wiec push wysyla commit compoundu na glowna — bez niego
   nastepny pull request wiozlby ten commit, a krok CLAUDE.md zatrzymalby sie na rozjechanej galezi glownej.`}

Zwroc obiekt zgodny ze schematem.`,
    { schema: COMPOUND_PR, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: `pr:compound:${zadanie}` }
  )
  if (!wynik) return { status: 'BLAD', etap, powod: 'Compound zwrocil null — baza wiedzy nie zostala zasilona.' }
  const bramki = propozycjeBramek(wynik.wpisy)
  const wdrozone = bramkiWdrozone(wynik.wpisy)
  log(`/dev-pr compound: ${wynik.wpisy.length} wpisow w docs/solutions/, indeks: ${wynik.indeks}, odmow: ${wynik.odmowy.length}, propozycji bramek: ${bramki.length}, bramek juz w kodzie: ${wdrozone.length}, propozycji do reviewerow (reguly ogolne, do repo szablonu): ${wynik.propozycjeDoReviewerow.length}`)
  // Propozycje mialy zero artefaktow w repo mimo 19 compoundow (ETAP1B §4) — brak pliku przy niepustej liscie widac w logu.
  if (wynik.propozycjeDoReviewerow.length && !wynik.plikPropozycji) log('/dev-pr compound: UWAGA — propozycje bez zapisu do docs/reviews/propozycje-do-reviewerow.md')
  const uwagaIndeksu = ['bramka', 'skrocony'].includes(wynik.indeks) ? INDEKS_PELNY : ''
  if (uwagaIndeksu) log(`/dev-pr compound: ${uwagaIndeksu}`)
  if (odlozone.length) log(`/dev-pr compound: watki odlozone ${odlozone.length}, w known-issues.md: ${wynik.odlozoneZapisane || 0}`)
  const zaleceniaDoZapisu = zalecenia.length > (wynik.zaleceniaZapisane || 0)
  if (zaleceniaDoZapisu) log(`/dev-pr compound: UWAGA — zalecenia ${zalecenia.length}, w pliku smoke'u: ${wynik.zaleceniaZapisane || 0}; dopisz brakujace na galezi feature/${zadanie}`)
  if (wynik.commit && !wynik.push) log(`/dev-pr compound: UWAGA — commit ${wynik.commit} bez pusha (${wynik.pushDetal}); wypchnij go przed kolejnym PR i krokiem CLAUDE.md`)
  logCiGlownej('compound', wynik.ciGlownej)
  const naruszenie = await pushMimoBezPusha('compound', wynik)
  return { status: 'OK', etap, ...wynik, propozycjeBramek: bramki, bramkiWdrozone: wdrozone, uwagaIndeksu, pushMimoBezPusha: naruszenie, zaleceniaDoZapisu }
}

return { status: 'BLAD', powod: `Nieznany etap "${etap}". Dozwolone: start, stan, decyzja, tury, zbierz, napraw, napraw-ci, merge, claude-md, compound.` }
