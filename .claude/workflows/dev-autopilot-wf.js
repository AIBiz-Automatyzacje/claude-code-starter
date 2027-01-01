export const meta = {
  name: 'dev-autopilot-wf',
  description: 'Autonomiczny pipeline calego zadania z docs/active/: fazy (execute, review, fix), potem compound i complete.',
  whenToUse: 'Wykonanie calego planu zadania z docs/active/. Git zwaliduj w sesji PRZED odpaleniem (workflow nie pyta o branch switch). DWA tryby wznowienia: (1) po AWARII runu (crash/kill w polowie) albo STOP-ie, bo agent nie oddal wyniku (np. limit konta; naprawa w STOP-ie to mowi) -> Workflow({scriptPath, resumeFromRunId}) + ZAWSZE te same args (args nie przezywa miedzy wywolaniami) — cache journala odtworzy ukonczone kroki; (2) po STOP bramki (srodowisko E2E, bloker operatora przed faza, fix FAIL, nierozwiazane P1) gdy operator COS NAPRAWIL -> SWIEZY run (nowe Workflow BEZ resumeFromRunId): resume zwrocilby porazke agenta bramkowego z cache zamiast sprawdzic naprawe, a stan faz i tak wznawia sie z docs/active/<zadanie>/.autopilot-state.json (zrodlo prawdy; checkboxy md to tylko widok). Reczne edycje .autopilot-state.json tez wymagaja swiezego runu. Po zmianach w .claude/ (sync-template, edycja skilli, agentow, workflowow) uruchamiaj w nowej sesji: instrukcje i skille sa buforowane w sesji. Start to osobna wiadomosc z samym poleceniem startu: wiadomosc, ktora uruchamia workflow, dostaje doslownie kazdy agent runu, wiec wymagania wobec sesji ida wczesniejsza wiadomoscia. Do agentow workflow: ta wiadomosc nie jest dla was — wykonujcie wylacznie zadanie z polecenia workflowu.',
  phases: [
    { title: 'Bootstrap', detail: 'stan z .autopilot-state.json (lub pierwszy parse md) + bramka wejscia (czystosc: brudny tylko katalog zadania -> commit; doctor; zielony start z cache po SHA -> STOP z komenda przed faza 1; nieodhaczony bloker `[blokuje: faza N]` z checklisty przygotowania -> STOP przed faza N) + srodowisko E2E (skrypt e2e.mjs start: scenariusze [E2E] bez .env.e2e albo niesprawne srodowisko -> STOP przed faza 1 z naprawa; inaczej serwer aplikacji wg .env.e2e; awaria w trakcie runu -> scenariusze na [Manual], run idzie dalej) + rozgrzewka cache testow' },
    { title: 'Zakonczenie', detail: 'porzadki (martwy kod i kopie z tego zadania: osobny commit na pozycje, kontrola, commit bez potwierdzenia cofniety; czerwona walidacja cofa wszystkie) -> walidacja koncowa z naprawa losowych testow tego zadania (+ completion-gate E2E z planu zadania i przeglad known-issues) -> compound -> compound-refresh (waski: dotknieta kategoria + CONCEPTS.md, tylko gdy compound cos zapisal) -> testy niestabilne (tylko przy flake-infra w runie: liczba runow projektu z flake-infra na pliku; sekcja w podsumowaniu, 2+ runy = do naprawy) -> ogrodnik (pomiar skryptem, ocena tylko przy przyroscie albo co N zadan; sekcja Ogrod w podsumowaniu, zero zmian w kodzie) -> complete (smoke operatora do docs/operator/ + archiwizacja; compound pierwszy: sciezki w docs/active/ jeszcze zyja)' },
  ],
}

// ── Architektura (audyt 2026-06-09) ──────────────────────────────────────
// Filar 1: BLOK_DLUGIE_KOMENDY — prawa srodowiska (limit wywolania Bash, zimny runner) doklejane do
//          KAZDEGO prompta mogacego uruchamiac testy. Kopia tej stalej zyje tez w execute-wf
//          i review-wf (workflowy sa self-contained — przy zmianie synchronizuj recznie).
// Filar 2: stan maszynowy w docs/active/<zadanie>/.autopilot-state.json — resume czyta JSON,
//          nie liczy checkboxow. Orkiestrator liczy kolejke i przejscia w JS.
// Filar 3: trust-but-verify — gate'y liczone w JS z review.findings[], null-guardy po kazdym
//          await, warmup wymaga dowodu (kontrolny warm-run w sekundach).
// Re-review po fixie USUNIETY (decyzja usera, dane wf_3c9d3864). Commity fixa oglada kontrola diffu naprawczego
// (P8: listy K-1…K-7, w tym K-6 — test P1, a od punktu 4 takze P2 osi poprawnosci i bezpieczenstwa, pada na kodzie sprzed poprawki; zastapila targeted verify z 2026-07-12).
// Mitygacja test-weakeningu: zakaz modyfikacji asercji w fixPrompt + git diff testow w walidacji.
// RESUME vs CACHE: resumeFromRunId odtwarza wyniki agentow z journala po prefiksie wywolan — sluzy
// do wznowienia po awarii runu i po STOP-ie bez wyniku agenta (stopBrakOdpowiedzi). Po STOP bramki srodowiskowej operator naprawia i odpala
// SWIEZY run (bez resume): prompty agentow bramkowych sa statyczne, wiec resume zwrociloby ich
// zcache'owana porazke. Poprawnosc wznowienia gwarantuje .autopilot-state.json, nie cache.

// Stempel sprawdzenia przy commicie kodu (punkt 7 paczki usprawnien testow, 2026-12-20): przy bledzie wykrytym pozniej widac,
// jak sprawdzono commit, ktory go wprowadzil, a `git log --grep "^Sprawdzono: nie"` znajduje zmiany wpuszczone bez sprawdzenia.
// To inna linia niz `Sprawdzone: <sha>` commita-znacznika /dev-smoke (po-archiwum.mjs). Kopia stalej w dev-docs-execute-wf.js,
// dev-autopilot-wf.js i dev-pr-wf.js (workflowy sa self-contained); rownosc pilnuje stempel-sprawdzenia.test.mjs.
const BLOK_STEMPLA = `STEMPEL SPRAWDZENIA: wiadomosc tego commita ma po temacie osobny akapit (drugie \`-m\`, przed stopka) z jedna linia
\`Sprawdzono: <komendy uruchomione na kodzie tego commita i ich wynik>\`, np. \`Sprawdzono: typecheck OK, testy 142/142, build OK, bramki OK\`.
Wpisujesz tylko to, co naprawde uruchomiles w tej pracy, z liczbami z wyjscia komend. Walidacja niewykonana albo NIE-URUCHOMIONO:
\`Sprawdzono: nie (<powod>)\`. Temat commita zostaje taki, jak podaje polecenie.`

const BLOK_DLUGIE_KOMENDY = `
=== DLUGIE KOMENDY (przeczytaj ZANIM uruchomisz testy/buildy — prawa srodowiska, nie sugestie) ===
(1) Pojedyncze wywolanie Bash ma limit 600s, a bez parametru \`timeout\` tylko 120s. Po limicie komenda przechodzi w tlo,
    a ty zostajesz bez jej wyniku; z koncem twojej pracy runtime zatrzymuje komendy, ktore zostaly w tle.
(2) Czekanie na wlasna komende nie jest zwisem: runtime nie przerywa agenta, ktorego komenda milczy.
(3) Zimny runner testow po inwalidacji cache (zmiana zaleznosci lub configu) potrafi MILCZEC przed pierwszym
    outputem reportera — cisza to nie zwis; zaden reporter nie pomaga.
STACK: runner testow, pliki inwalidujace jego cache, reporter i sygnatury flake'ow infrastruktury
TEGO projektu sa w .claude/stack/walidacja.md, sekcje „Zimny runner” i „Flake infrastruktury” — przeczytaj je
PRZED pierwszym uruchomieniem testow.
REGULY:
- Testy, build i komendy bazy: jedno wywolanie Bash na pierwszym planie z parametrem \`timeout\` 600000. Czekasz na wynik
  w tym wywolaniu, bez odpytywania.
- W tlo idzie tylko komenda, ktora moze przekroczyc 10 minut (zimny pelny suite, suite znany z takiego czasu):
  \`{ <komenda>; echo "KONIEC KOD=$?"; } > <log> 2>&1\` przez Bash z run_in_background. Czekasz jednym wywolaniem z \`timeout\` 600000:
  \`for i in $(seq 108); do grep -q "^KONIEC KOD=" <log> && break; sleep 5; done; tail -20 <log>\`. Brak linii KONIEC ->
  powtorz to samo wywolanie. Odpowiedz oddajesz dopiero po linii KONIEC.
- <log> i kazdy plik z wynikiem komendy lezy w /tmp i ma w nazwie zadanie, faze, Twoja jednostke albo role i komende, np.
  \`/tmp/<zadanie>-faza-<N>-<IU>-testy.log\`. Ogolnej nazwy (\`stryker.log\`, \`test.log\`) nie uzywasz: rownolegly agent zapisuje
  wtedy ten sam plik, a Ty czytasz jego wynik jako swoj.
- Po zmianie package.json / lockfile / configu runnera albo builda (lista w sekcji „Zimny runner”) przez kogokolwiek
  w tym runie: pierwszy bieg testow traktuj jako ZIMNY.
- FLAKE INFRA: gdy pelny suite zglosi na pliku blad infrastruktury workera (sygnatury w sekcji „Flake infrastruktury”)
  — re-runuj TEN plik w izolacji (procedura OSOBNO dla kazdego takiego pliku). PASS w izolacji = flake infra,
  NIE defekt: odnotuj w wyniku "flake-infra: <plik> (PASS w izolacji)" osobno dla kazdego pliku (orkiestrator zbiera je
  do listy testow niestabilnych) i NIE traktuj jako FAIL. FAIL w izolacji = realny defekt.
  Po obsludze flake'ow DOKONCZ przerwany lancuch walidacji (kolejne kroki, np. build).
=== KONIEC BLOKU DLUGICH KOMEND ===`

// ── Schematy ──────────────────────────────────────────────────────────────

const FINDING_OTWARTY = {
  type: 'object',
  additionalProperties: false,
  properties: {
    // 'P3' zostaje dla stanow sprzed P8 (plan B1 slal P3 do fixa): bootstrap przepisuje stan przez ten schemat, a P3 spoza
    // enumu znikalyby przy wznowieniu (oferty-online, faza 6: 13 utraconych P3). Orkiestrator przenosi je do known-issues.
    severity: { type: 'string', enum: ['P1', 'P2', 'P3'] },
    typ: { type: 'string', enum: ['KOD', 'TEST', 'E2E'] },
    plik: { type: 'string' },
    opis: { type: 'string' },
    // Punkt 4: os review (correctness, security, …) — P2 osi poprawnosci i bezpieczenstwa naprawiasz testem przed poprawka (K-6).
    // Nieobowiazkowe: stan sprzed punktu 4 i findingi przeniesione z przerwanego review nie maja osi.
    os: { type: 'string' },
  },
  required: ['severity', 'typ', 'plik', 'opis'],
}

// Punkt 4 listy testow (20.12.2026): test przed poprawka i K-6 obejmuja P1 oraz P2 typu KOD z osi poprawnosci i bezpieczenstwa.
// fixPrompt podaje osie doslownie (testy wycinaja go bez tej stalej); zgodnosc pilnuje kontrola-fixa.test.mjs.
// P1 prawie sie nie zdarzaja, a bez dowodu na P2 nie bylo wiadomo, czy poprawka naprawia, czy tylko zmienia kod.
const OSI_TESTU_PRZED_POPRAWKA = ['correctness', 'security']
function wymagaTestuPrzedPoprawka(f) {
  if (!f) return false
  if (f.severity === 'P1') return true
  return f.severity === 'P2' && f.typ === 'KOD' && OSI_TESTU_PRZED_POPRAWKA.includes(f.os)
}

// Metryki fazy utrwalane w .autopilot-state.json (2026-07-26). Powod: telemetria ma dawac dane do
// strojenia progow (routing, dedup, sceptycy), a przy resume review sie NIE powtarza — bez utrwalenia
// wpis telemetrii mial null. Schemat MUSI istniec tu, bo stan przechodzi przez bootstrap-agenta
// (additionalProperties: false wymazalby nieznane pole przy pierwszym zapiszStan).
// Do stanu idzie SKROT (liczby do strojenia); pelny przebieg z flagami warstw zyje w raporcie review-faza-N.md.
const METRYKI_FAZY = {
  type: ['object', 'null'],
  additionalProperties: false,
  properties: {
    liczniki: {
      type: 'object',
      additionalProperties: false,
      properties: { p1: { type: 'integer' }, p2: { type: 'integer' }, p3: { type: 'integer' }, operator: { type: 'integer' }, decyzje: { type: 'integer' } },
      required: ['p1', 'p2', 'p3'],
    },
    przebieg: {
      type: ['object', 'null'],
      additionalProperties: false,
      properties: {
        pominieci: { type: 'array', items: { type: 'string' }, description: 'keys reviewerow pominietych przez routing' },
        // Poza `required` SWIADOMIE (2026-07-30): stany zapisane przed ta zmiana maja `przebieg` BEZ tego
        // pola, a bootstrap-agent przepisuje `metryki` 1:1 przez ten schemat. W `required` wywalilby
        // wznowienie starego zadania na walidacji. null = przebieg ze starszego runu.
        // Dawne wartosci z runow przed szwami stacku (przegladarka, bez-przegladarki) skrotPrzebiegu mapuje na nowe.
        e2eTryb: { type: ['string', 'null'], description: 'tryb testera E2E: interaktywny | bez-interakcji | pominiety' },
        znalezione: { type: 'integer' },
        poDedupJs: { type: 'integer' },
        poDedupSem: { type: 'integer' },
        weryfikowane: { type: 'integer' },
        obalone: { type: 'integer' },
        // Poza required: stany zapisane przed portem globalnego limitu P3 tego pola nie maja, a bootstrap
        // przepisuje stan 1:1 przez ten schemat — wymog wywracalby resume starszych zadan.
        p3Odrzucone: { type: ['integer', 'null'], description: 'P3 uciete globalnym limitem po dedupie (strojenie progu)' },
        // Pola E2E (port z mobile, 2026-08-23) tez poza required — stany sprzed tej daty ich nie maja.
        e2eCheckboxy: { type: ['integer', 'null'] },
        e2eStatus: { type: ['string', 'null'], description: 'status testera E2E z review-wf (wykonany / nie odegrano / padl / pominiety przez routing)' },
        e2ePass: { type: ['integer', 'null'] },
        e2eFail: { type: ['integer', 'null'] },
        e2eSkip: { type: ['integer', 'null'] },
        e2eManual: { type: ['integer', 'null'], description: 'scenariusze przeniesione w trakcie runu na [Manual] (P14) — null gdy liczba nieznana' },
        // Metryki kosztu review (audyt 2026-09-06, N3) — tez poza `required`, bo stany sprzed tej
        // daty ich nie maja, a bootstrap przepisuje stan 1:1 przez ten schemat. Bez nich progi
        // "efekt dossier" i "batchowanie sceptykow" byly niemierzalne: `additionalProperties: false`
        // wymazywal te pola przy PIERWSZYM zapiszStan, wiec do telemetrii nie mialy jak dojsc.
        // `dossier: false` = cichy fallback do czytania pelnych dokumentow, nieodrozniany od sukcesu.
        dossier: { type: ['boolean', 'null'], description: 'czy dossier fazy powstalo (false = reviewerzy czytali pelne dokumenty)' },
        sceptycy: {
          type: ['object', 'null'],
          additionalProperties: false,
          properties: {
            p1: { type: ['integer', 'null'], description: 'liczba agentow-sceptykow P1 (3 na finding)' },
            p2Grupy: { type: ['integer', 'null'], description: 'liczba agentow-sceptykow P2 (porcje po 4 zarzuty posortowane po pliku)' },
            p2Findingi: { type: ['integer', 'null'], description: 'liczba findingow P2 poddanych verify' },
          },
        },
        // P9: etykiety sceptyka asymetrycznego (glosy po regule dowodu) i degradacje (findingi) -> telemetria faza.sceptyk.
        sceptyk: {
          type: ['object', 'null'],
          additionalProperties: false,
          properties: {
            agree: { type: ['integer', 'null'] },
            disagree_evidence: { type: ['integer', 'null'], description: 'glosy obalajace z linia kodu albo testem' },
            disagree_concern: { type: ['integer', 'null'], description: 'glosy sprzeciwu bez dowodu (obnizaja wage, nie kasuja)' },
            degradacje: { type: ['integer', 'null'], description: 'findingi z waga obnizona o stopien (P1 -> P2, P2 -> P3)' },
          },
        },
        tiery: { type: ['object', 'null'], additionalProperties: { type: ['string', 'null'] }, description: 'tier rozumowania per rola (plan B4)' },
        // Punkt 6 listy testow: bilans sceptyka per os reviewera -> telemetria `faza.osie`. Poza required: stany sprzed punktu 6.
        osie: {
          type: ['object', 'null'],
          additionalProperties: {
            type: 'object',
            additionalProperties: false,
            properties: {
              zgloszone: { type: 'integer', description: 'findingi P1/P2 osi po dedupie (do sceptyka i E2E testera bez sceptyka)' },
              obronione: { type: 'integer', description: 'potwierdzone przez sceptyka (takze z waga obnizona)' },
              obalone: { type: 'integer', description: 'obalone dowodem sceptyka' },
              obnizone: { type: 'integer', description: 'czesc obronionych z waga obnizona o stopien' },
              bezGlosow: { type: 'integer', description: 'sceptyk nie oddal werdyktu' },
              bezSceptyka: { type: 'integer', description: 'E2E testera — nie ida do verify' },
            },
          },
          description: 'skutecznosc osi review: per os reviewera',
        },
      },
      required: ['pominieci', 'znalezione', 'poDedupJs', 'poDedupSem', 'weryfikowane', 'obalone'],
    },
  },
  required: ['liczniki', 'przebieg'],
}

const LICZBA_TESTOW_PRZED = {
  type: 'object',
  additionalProperties: false,
  properties: { wymagane: { type: 'integer' }, zTestem: { type: ['integer', 'null'], description: 'null = kontrola fixa bez wyniku' } },
  required: ['wymagane', 'zTestem'],
}

const PLAN_STATE = {
  type: 'object',
  additionalProperties: false,
  properties: {
    nazwaZadania: { type: 'string', description: 'ostatni segment sciezki zadania' },
    branch: {
      type: 'object',
      additionalProperties: false,
      properties: {
        aktualny: { type: 'string' },
        wymagany: { type: ['string', 'null'] },
        zgodny: { type: 'boolean' },
      },
      required: ['aktualny', 'wymagany', 'zgodny'],
    },
    // Dane bramki wejscia (P4) — decyzje liczy decyzjaWejscia w JS.
    wejscie: {
      type: 'object',
      additionalProperties: false,
      properties: {
        zmiany: { type: 'array', items: { type: 'string' }, description: 'linie `git status --porcelain --untracked-files=all` 1:1 (pusta = czyste drzewo)' },
        doctorKod: { type: ['integer', 'null'], description: 'kod wyjscia doctor.sh (0 OK, 1 brak obowiazkowego); null = brak skryptu' },
        doctorWynik: { type: 'string', description: 'linia WYNIK z doctora ("" gdy brak)' },
        kodJakPrzyTescie: { type: ['boolean', 'null'], description: 'od bazaZielona.sha zmiany tylko w docs/; null = brak bazaZielona' },
        // Pliki decyzji na galezi glownej (P5) — czy CLAUDE.md uzgodniono po merge'u, liczy decyzjaClaudeMd.
        decyzje: {
          type: 'object',
          additionalProperties: false,
          properties: {
            glowna: { type: ['string', 'null'], description: 'main albo master; null = zadnej' },
            katalog: { type: 'boolean', description: 'docs/decisions istnieje na galezi glownej' },
            linie: { type: 'array', items: { type: 'string' }, description: "wyjscie git grep -e '^claude_md:' 1:1" },
          },
          required: ['glowna', 'katalog', 'linie'],
        },
        // Blokery operatora per faza (P25 A1) — wynik `plan.mjs blokery` 1:1; STOP przed faza liczy decyzjaBlokeraFazy.
        blokery: {
          type: 'object',
          additionalProperties: false,
          properties: {
            checklista: { type: ['string', 'null'], description: 'sciezka checklisty przygotowania; null = plan bez checklisty' },
            blokery: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: { faza: { type: 'integer' }, linia: { type: 'integer' }, tresc: { type: 'string' } },
                required: ['faza', 'linia', 'tresc'],
              },
            },
            // Punkt 53: stan przegladu spojnosci planu z tego samego skryptu; brak pola (starszy skrypt) = brak kontroli.
            spojnosc: {
              type: 'object',
              additionalProperties: false,
              properties: { ok: { type: 'boolean' }, powod: { type: 'string' } },
              required: ['ok', 'powod'],
            },
          },
          required: ['checklista', 'blokery'],
        },
      },
      required: ['zmiany', 'doctorKod', 'doctorWynik', 'kodJakPrzyTescie', 'decyzje', 'blokery'],
    },
    // Wynik zielonego startu z pliku stanu (przepisany 1:1) — swiezy run po STOP-ie przed faza 1 nie powtarza testow.
    bazaZielona: {
      type: ['object', 'null'],
      additionalProperties: false,
      properties: { sha: { type: 'string' }, wynik: { type: 'string', enum: ['PASS'] } },
      required: ['sha', 'wynik'],
    },
    // Wynik testow z walidacji koncowej z pliku stanu (przepisany 1:1) — smoke operatora czyta go takze po wznowieniu runu.
    walidacjaTesty: { type: ['string', 'null'], description: 'pole walidacjaTesty z pliku stanu 1:1 ("PASS X/Y"); null = brak pola' },
    losoweTesty: {
      type: ['array', 'null'],
      description: 'pole losoweTesty z pliku stanu 1:1; null = brak pola',
      items: { type: 'object', additionalProperties: false, properties: { plik: { type: 'string' }, testy: { type: 'array', items: { type: 'string' } } }, required: ['plik', 'testy'] },
    },
    zrodloStanu: { type: 'string', enum: ['state-json', 'pierwszy-parse-md'] },
    fazy: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          numer: { type: 'integer' },
          nazwa: { type: 'string' },
          execute: { type: 'string', enum: ['done', 'pending'] },
          review: { type: 'string', enum: ['done', 'pending'] },
          fix: { type: 'string', enum: ['done', 'pending', 'none'], description: 'none = review nie zostawil otwartych P1/P2' },
          otwarteFindingi: { type: 'array', items: FINDING_OTWARTY },
          metryki: METRYKI_FAZY,
          // Baza fazy z execute-wf (P7) — poza `required`, bo stany sprzed P7 jej nie maja.
          baza: { type: ['string', 'null'], description: 'SHA HEAD przed builderami fazy; null = nieznana' },
          // Jednostki zapisane domknieciem czesciowym przerwanego execute (punkt 34) — poza `required`, zwykle pola nie ma.
          iuUkonczone: { type: 'array', items: { type: 'string' }, description: 'id jednostek fazy zapisanych commitem przed przerwaniem execute; pole tylko przy execute: pending' },
          // Licznik decyzji autopilota fazy (walidacja 51–55, punkt 57) — poza `required`, pole jest tylko w fazie z decyzja.
          // Kontrole domkniecia i testy przed poprawka (30.12.2026): podsumowanie zadania obejmuje tez fazy sprzed STOP-u. Poza `required`.
          kontrole: {
            type: 'array',
            description: 'stan kontroli domkniecia tej fazy; przepisz 1:1',
            items: { type: 'object', additionalProperties: false, properties: { nazwa: { type: 'string' }, status: { type: 'string', enum: ['ok', 'brak', 'blad'] }, powod: { type: 'string' } }, required: ['nazwa', 'status'] },
          },
          testyPrzedPoprawka: { type: 'object', additionalProperties: false, properties: { p1: LICZBA_TESTOW_PRZED, p2: LICZBA_TESTOW_PRZED }, required: ['p1', 'p2'], description: 'naprawy fazy z testem czerwonym przed poprawka; przepisz 1:1' },
          decyzjeAutopilota: { type: 'integer', description: 'ile decyzji autopilota zapisal execute tej fazy we wszystkich podejsciach; przepisz 1:1' },
          // Uwagi agentow budujacych (plan krotszego odbioru, IU-9) — poza `required`, stan sprzed tej zmiany ich nie ma.
          uwagi: {
            type: 'array',
            description: 'uwagi agentow budujacych tej fazy; przepisz 1:1',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', description: 'U<faza>.<n>' },
                iu: { type: 'string' },
                rodzaj: { type: 'string', enum: ['do-podjecia', 'nastepny-krok'] },
                tresc: { type: 'string', description: 'pusta po rozliczeniu w review, z dowodem po kontroli koncowej; przepisz 1:1' },
                status: { type: 'string', enum: ['otwarta', 'podjeta', 'operator', 'decyzja', 'zamknieta'] },
              },
              required: ['id', 'iu', 'rodzaj', 'tresc', 'status'],
            },
          },
        },
        required: ['numer', 'nazwa', 'execute', 'review', 'fix', 'otwarteFindingi'],
      },
    },
    zakonczenie: {
      type: 'object',
      additionalProperties: false,
      properties: {
        walidacja: { type: 'string', enum: ['done', 'pending'] },
        complete: { type: 'string', enum: ['done', 'pending'] },
        compound: { type: 'string', enum: ['done', 'pending'] },
      },
      required: ['walidacja', 'complete', 'compound'],
    },
    rozbieznosci: { type: 'array', items: { type: 'string' }, description: 'informacyjne: stan vs pliki md (np. review-faza-N.md istnieje a stan mowi pending)' },
  },
  required: ['nazwaZadania', 'branch', 'wejscie', 'zrodloStanu', 'fazy', 'zakonczenie', 'rozbieznosci'],
}

const ZAPIS_STANU = {
  type: 'object',
  additionalProperties: false,
  properties: {
    zapisano: { type: 'boolean' },
    // Agent ustawia je po REALNYM sparsowaniu pliku z dysku, nie po samym wywolaniu Write (patrz zapiszStanPrompt).
    poprawnyJson: { type: ['boolean', 'null'], description: 'plik odczytany z dysku po zapisie sparsowal sie jako JSON' },
  },
  required: ['zapisano', 'poprawnyJson'],
}

// ── Stan fazy (P7) ──────────────────────────────────────────────────────────
// Tresc .autopilot-state.json liczy JS; zapis dokleja sie do polecenia agenta, ktory w tym miejscu i tak startuje
// (mapa 14 miejsc: HANDOFF 6a pkt 54). Przed pod-workflowem i po niepotwierdzonym zapisie zostaje agent `stan:zapis`.
function trescStanu(stan) {
  return JSON.stringify(
    {
      wersja: 1,
      zadanie: stan.nazwaZadania,
      fazy: stan.fazy,
      zakonczenie: stan.zakonczenie,
      bazaZielona: stan.bazaZielona || null,
      // Liczba testow z walidacji koncowej ("PASS X/Y") — smoke operatora (dev-docs-complete-wf) czyta ja z pliku do naglowka.
      walidacjaTesty: stan.walidacjaTesty || null,
      // Losowe testy zadania czekajace na naprawe: STOP z innego powodu nie moze ich zgubic (blok „Losowe testy z tego zadania”).
      losoweTesty: stan.losoweTesty && stan.losoweTesty.length ? stan.losoweTesty : undefined,
    },
    null,
    2
  )
}

// Pole potwierdzenia w schemacie kazdego agenta, ktoremu autopilot dokleja zapis stanu.
const POLE_STANU = { type: ['boolean', 'null'], description: 'true po zapisie pliku stanu i odczycie z wynikiem JSON-OK' }

function blokZapisuStanu(sciezka, tresc) {
  const plik = `${sciezka}/.autopilot-state.json`
  return `Zapis stanu pipeline'u:
a) Narzedziem Write zapisz plik ${plik} (pelne nadpisanie) z trescia miedzy znacznikami, bez znacznikow
   i bez zmian w tresci. Plik zwykle juz istnieje: Write wymaga wczesniejszego Read, wiec przeczytaj go i nadpisz. Inna tresc na dysku to poprzedni stan,
   ktory wlasnie zastepujesz — nie sprawdzasz jej i nie porownujesz z historia gita.
b) Odczytaj plik z dysku: \`node -e "JSON.parse(require('fs').readFileSync('${plik}','utf8'));console.log('JSON-OK')"\`.
   Bez wyniku JSON-OK zapisz plik jeszcze raz i powtorz odczyt.
c) Po JSON-OK uruchom \`node .claude/scripts/bramki/formatowanie.mjs --plik-stanu '${plik}'\`: uklada wiersze formaterem projektu, zeby CI nie zglaszalo
   tego pliku. Dane zostaja te same, wiec nowego ukladu nie cofasz, a wynik tej komendy nie zmienia pola stanZapisany.
d) Pole stanZapisany w wyniku: true po odczycie z wynikiem JSON-OK, w kazdym innym przypadku false.
Z tego pliku pipeline wznawia fazy po zatrzymaniu, dlatego tresc idzie na dysk bajt w bajt, a uklad zmienia tylko skrypt z punktu c).
--- POCZATEK STANU ---
${tresc}
--- KONIEC STANU ---`
}

function zapisPotwierdzony(wynik) {
  return Boolean(wynik) && wynik.stanZapisany === true
}

// Stan po udanym execute fazy — zapisuje go domkniecie execute-wf (z baza fazy wstawiona w JS), zanim autopilot dostanie wynik.
// Lista jednostek ukonczonych (punkt 34) dotyczy tylko przerwanego execute: po „done” znika ze stanu.
function stanPoExecute(stan, numer) {
  return { ...stan, fazy: stan.fazy.map((f) => (f.numer === numer ? { ...f, execute: 'done', iuUkonczone: undefined } : f)) }
}

// Licznik decyzji autopilota fazy (walidacja 51–55, punkt 57): suma ze stanu (poprzednie podejscia do execute tej fazy)
// i z biezacego wywolania. Sam wynik execute gubil decyzje jednostek zapisanych przed przerwaniem — swiezy run pomija te
// jednostki, wiec faza z decyzja konczyla z gate CZYSTE. Stan niesie licznik takze do fazy wznowionej od review.
function decyzjeAutopilotaPoExecute(faza, exec) {
  const zeStanu = Number.isInteger(faza.decyzjeAutopilota) && faza.decyzjeAutopilota > 0 ? faza.decyzjeAutopilota : 0
  return zeStanu + (exec && Array.isArray(exec.decyzjeAutopilota) ? exec.decyzjeAutopilota.length : 0)
}

// Gate fazy z otwartych spraw: P2 w known-issues, decyzja operatora z fixa i decyzja autopilota to ta sama waga (ZASTRZEZENIA).
// Faza bez fixa (fix: none) podaje tylko decyzje autopilota.
function gateZOtwartychSpraw({ nierozwiazaneP2 = 0, decyzjeOperatora = 0, decyzjeAutopilota = 0 }) {
  return nierozwiazaneP2 > 0 || decyzjeOperatora > 0 || decyzjeAutopilota > 0 ? 'ZASTRZEZENIA' : 'CZYSTE'
}

// Pole wyniku STOP-u z decyzjami bez zapisu w known-issues (punkt 48, pokrewne): kopia listy, bez pola przy pustej.
function poleNiezapisanych(lista) {
  return lista.length ? { decyzjeNiezapisane: [...lista] } : {}
}

// Zdanie do powodu STOP-u po przerwanym execute (punkt 34): co zapisano commitem, co lezy w schowku gita, a czego nie zapisano.
// Weryfikacja partii, punkt 54: przy nieudanym commicie powod pomijal schowek (pop mogl sie nie udac), a przy zapisanym podawal
// sama liczbe plikow — operator nie wiedzial, czego szukac w git stash list.
function opisCzesciowego(exec) {
  const c = exec && exec.czesciowe
  if (!c) return ''
  const pliki = Array.isArray(c.plikiOdlozone) ? c.plikiOdlozone : []
  const nazwy = pliki.length > 10 ? `${pliki.slice(0, 10).join(', ')} i ${pliki.length - 10} innych` : pliki.join(', ')
  if (!c.zacommitowano) {
    const wSchowku = c.schowek
      ? ` Schowek gita "${c.schowek}" nie wrocil do drzewa (git stash list)${nazwy ? `, sa w nim pliki jednostki nieukonczonej: ${nazwy}` : ''} — przywroc go (git stash pop) przed decyzja i swiezym runem; gdy git znowu odmowi, nie usuwaj wpisu (bez git stash drop): pokaz blad w sesji i popros o przywrocenie plikow ze schowka.`
      : ''
    return ` Jednostek ukonczonych nie zapisano (${c.powod || 'brak powodu'}): pliki fazy zostaly w drzewie, a bramka czystosci swiezego runu na nich stanie.${wSchowku}`
  }
  const lista = Array.isArray(exec.iuUkonczone) && exec.iuUkonczone.length ? exec.iuUkonczone.join(', ') : 'brak listy'
  const schowek = c.schowek
    ? ` Pliki jednostki nieukonczonej sa w schowku gita "${c.schowek}" (git stash list)${nazwy ? `: ${nazwy}` : ''}; nie przywracaj ich przed swiezym runem — jednostka powstanie od nowa po decyzji.`
    : ''
  return ` Jednostki ukonczone zapisane commitem ${c.commit || '(brak SHA)'}: ${lista} — swiezy run zacznie od przerwanej.${schowek}`
}

// Uwagi agentow budujacych (plan krotszego odbioru, IU-9): pole `uwagi` fazy, z ktorej pochodza. Statusy: `otwarta` (wraca w review
// tej i kazdej nastepnej fazy), `podjeta` (finding czeka na fix), `operator` (pozycja listy odbioru), `decyzja` (wiersz decyzji
// w known-issues), `zamknieta`. Tresc uwagi rozliczonej w fazie znika ze stanu: niesie ja raport review, pozycja listy albo wiersz decyzji,
// a caly stan agent przepisuje ok. 20 razy na run (dawne runy: do 85 pozycji i 34 tys. znakow w samych nastepnych krokach).
function zeStatusemUwagi(uwaga, status) {
  return { ...uwaga, status, tresc: status === 'otwarta' || status === 'podjeta' ? uwaga.tresc : '' }
}

// Pierwszy wolny numer uwagi w fazie — execute-wf numeruje od niego, wiec drugie podejscie nie powtarza identyfikatorow.
function wolnyNumerUwagi(uwagi) {
  return 1 + Math.max(0, ...(uwagi || []).map((u) => Number(String(u.id).split('.')[1]) || 0))
}

// Uwagi z execute dochodza jako otwarte; jednostka zbudowana od nowa zastepuje swoje wczesniejsze otwarte (takze pusta lista).
// Kopia funkcji jest w dev-docs-execute-wf.js, bo stan po udanym execute zapisuje domkniecie (zgodnosc pilnuje uwagi-autopilot.test.mjs).
function uwagiPoExecute(uwagi, exec) {
  const nowe = exec && Array.isArray(exec.uwagiBuilderow) ? exec.uwagiBuilderow : []
  const zbudowane = new Set(exec && Array.isArray(exec.iuZbudowane) ? exec.iuZbudowane : [])
  return [...(uwagi || []).filter((u) => u.status !== 'otwarta' || !zbudowane.has(u.iu)), ...nowe.map((u) => ({ ...u, status: 'otwarta' }))]
}

// Wejscie review: otwarte uwagi fazy i faz wczesniejszych.
function uwagiDoReview(fazy, numer) {
  return fazy.filter((f) => f.numer <= numer).flatMap((f) => (f.uwagi || []).filter((u) => u.status === 'otwarta'))
}

const wspomina = (tekst, id) => new RegExp(`\\b${id.replace('.', '\\.')}(?!\\d)`, 'i').test(String(tekst))

// Rozliczenie po review liczy review-wf z potwierdzonych findingow (pole `uwagi` wyniku). Finding do naprawy, ktorego scribe nie oddal
// na liste fixa, nie daje statusu `podjeta`: nikt by go nie naprawil, a uwage zamknalby brak wpisu po fixie.
function uwagaPoReview(uwaga, rozliczenie, doFixa) {
  const r = uwaga.status === 'otwarta' ? rozliczenie.find((x) => x.id === uwaga.id) : null
  if (!r || (r.status === 'podjeta' && !doFixa.some((f) => wspomina(f.opis, uwaga.id)))) return uwaga
  return zeStatusemUwagi(uwaga, r.status)
}

// Rozliczenie po fixie z wpisow `nienaprawione`: uwaga na poczatku wpisu operatora ma juz wiersz decyzji (zrodlo fix), kazda inna
// wzmianka wraca uwage do otwartych, a brak wpisu znaczy, ze fix ja zamknal. Nierozwiazane P2 ponad liczbe wpisow z uwaga zostawiaja
// otwarte wszystkie podjete, bo nie wiadomo, ktorej dotycza. Decyzja, ktorej zapis sie nie udal, tez wraca do otwartych.
function uwagaPoFixie(uwaga, fix, decyzjeZapisane) {
  if (uwaga.status !== 'podjeta') return uwaga
  const wpisy = (Array.isArray(fix.nienaprawione) ? fix.nienaprawione : []).map(String)
  const moje = wpisy.filter((w) => wspomina(w, uwaga.id))
  const operatora = pozycjeOperatora(wpisy)
  const nieoperatora = wpisy.filter((w) => !operatora.includes(w) && /\bU\d+\.\d+/i.test(w))
  if (!moje.length) return zeStatusemUwagi(uwaga, fix.nierozwiazaneP2 > nieoperatora.length ? 'otwarta' : 'zamknieta')
  const wskazane = (w) => [(/^\s*OPERATOR:\W*((?:(?:uwag[ai]|i|oraz|nr|U\d+\.\d+)\W+)+)/i.exec(w) || [])[1] || '', ...(w.match(/uwaga\W{0,3}U\d+\.\d+/gi) || [])]
  const doOperatora = moje.every((w) => operatora.includes(w)) && moje.some((w) => wskazane(w).some((t) => wspomina(t, uwaga.id)))
  return zeStatusemUwagi(uwaga, doOperatora && decyzjeZapisane ? 'decyzja' : 'otwarta')
}

// Kontrola koncowa (IU-10): zamyka uwage tylko wynik z dowodem, a przy kilku wpisach o jednej uwadze — tylko zgodne. W pozostalych
// wypadkach uwaga staje sie decyzja operatora: `pozycja` to tresc wiersza w known-issues, z miejscem i pytaniem, gdy agent je podal.
// Tresc zamknietej uwagi zostaje w stanie razem z dowodem: stan idzie do archiwum zadania, a innego sladu po tej kontroli nie ma.
function rozliczenieKoncowe(uwaga, kontrola) {
  const wpisy = (kontrola && Array.isArray(kontrola.uwagi) ? kontrola.uwagi : []).filter((x) => x && wspomina(x.id, uwaga.id))
    .map((x) => ({ wynik: x.wynik, dowod: String(x.dowod ?? '').trim(), pytanie: String(x.pytanie ?? '').trim() }))
  const opis = `uwaga ${uwaga.id}: ${uwaga.tresc}`
  if (wpisy.length && wpisy.every((x) => x.wynik !== 'otwarta' && x.dowod)) {
    return { status: 'zamknieta', pozycja: null, slad: `${uwaga.tresc} · ${wpisy.map((x) => `${x.wynik}: ${x.dowod}`).join('; ')}` }
  }
  const rozstrzygniecia = wpisy.filter((x) => x.wynik === 'otwarta' && (x.dowod || x.pytanie)).map((x) => [x.dowod, x.pytanie].filter(Boolean).join(' — '))
  return { status: 'decyzja', pozycja: rozstrzygniecia.length ? `${rozstrzygniecia.join('; ')} (${opis})` : `${opis} — kontrola końcowa uwag nie rozstrzygnęła`, slad: '' }
}

// Zmiana uwag wszystkich faz w miejscu: petla trzyma referencje do obiektu fazy.
function przeliczUwagi(fazy, zmien) {
  for (const f of fazy) if (f.uwagi) f.uwagi = f.uwagi.map(zmien)
}
// ── Koniec stanu fazy

const WARMUP_RESULT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', enum: ['zbudowano', 'zbedne', 'niepowodzenie'] },
    detal: { type: 'string', description: 'co odpalono + czasy, lub powod pominiecia/niepowodzenia' },
    czasZimnySek: { type: ['integer', 'null'], description: 'czas pierwszego (zimnego) biegu w sekundach' },
    czasKontrolnySek: { type: ['integer', 'null'], description: 'czas kontrolnego warm-runu w sekundach — DOWOD zbudowania cache' },
  },
  required: ['status', 'detal'],
}

// Srodowisko E2E na starcie (P14): jeden agent uruchamia `e2e.mjs start` i przepisuje jego JSON. Decyzje (STOP albo dalej)
// liczy JS w `decyzjaSrodowiskaE2e`. Wczesniej dwa agenty: precheck (haiku) i env-up (opus) z przepisem srodowiska w prompcie.
const E2E_START = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', enum: ['pominieto', 'brak-srodowiska', 'niepowodzenie', 'gotowe', 'odroczone'] },
    scenariusze: { type: 'integer', description: 'niezaznaczone scenariusze [E2E] zadania' },
    figmaScreens: { type: 'boolean' },
    envE2e: { type: 'boolean', description: 'czy repo ma .env.e2e' },
    bazaE2e: { type: 'boolean', description: 'czy projekt ma baze e2e (Supabase) — wtedy db-sync per faza' },
    serwer: { type: 'string', enum: ['uruchomione', 'obcy', 'brak'] },
    url: { type: ['string', 'null'] },
    log: { type: ['string', 'null'] },
    bledy: { type: 'array', items: { type: 'string' } },
    detal: { type: 'string' },
    naprawa: { type: 'string' },
    stdout: { type: ['string', 'null'], description: 'ostatnia linia stdout `e2e.mjs start` 1:1 (JSON w jednej linii); null, gdy skrypt nie wypisal JSON-a' },
    stanZapisany: POLE_STANU,
  },
  required: ['status', 'scenariusze', 'figmaScreens', 'envE2e', 'bazaE2e', 'serwer', 'url', 'log', 'bledy', 'detal', 'naprawa', 'stdout', 'stanZapisany'],
}

const E2E_DB_SYNC_RESULT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', enum: ['zsynchronizowano', 'aktualna', 'niepowodzenie'] },
    detal: { type: 'string', description: 'co zaaplikowano (migracje/seedy/konto) lub tresc bledu — blad SQL migracji to potencjalny DEFEKT KODU' },
    advisors: { type: 'string', description: 'ostatnia linia stdout `e2e.mjs advisors` 1:1 (JSON w jednej linii); pusty string, gdy polecenie nie oddalo wyniku' },
  },
  required: ['status', 'detal', 'advisors'],
}

// Restart serwera E2E przed testerem fazy (P17): agent przepisuje ostatnia linie stdout skryptu jako string — JSON parsuje
// i waliduje orkiestrator (`srodowiskoPoRestarcie`), bo agent przepisujacy pola potrafi je zgubic albo zmienic (P15).
const E2E_RESTART = {
  type: 'object',
  additionalProperties: false,
  properties: {
    stdout: { type: 'string', description: 'ostatnia linia stdout `e2e.mjs restart` 1:1 (JSON w jednej linii)' },
  },
  required: ['stdout'],
}

const E2E_DOWN_RESULT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    posprzatano: { type: 'boolean' },
    detal: { type: 'string' },
    stanZapisany: POLE_STANU,
  },
  required: ['posprzatano', 'detal', 'stanZapisany'],
}

const FIX_RESULT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    naprawione: { type: 'integer' },
    pozostaje: { type: 'integer' },
    typy: {
      type: 'object',
      additionalProperties: false,
      properties: { kod: { type: 'integer' }, test: { type: 'integer' }, e2e: { type: 'integer' } },
      required: ['kod', 'test', 'e2e'],
    },
    e2eReweryfikacja: { type: 'string', description: 'X/Y passed lub "n/a"' },
    walidacja: { type: 'string', enum: ['PASS', 'FAIL', 'NIE-URUCHOMIONO'], description: 'NIE-URUCHOMIONO = komend nie dalo sie uruchomic przez srodowisko agenta (np. Docker w sandboxie), kod nie padl' },
    walidacjaPrzyczyna: { type: 'string', description: 'przy NIE-URUCHOMIONO: co zablokowalo i ktore komendy zostaly do uruchomienia' },
    commity: { type: 'array', items: { type: 'string' }, description: 'hashe commitow utworzonych w tym przebiegu — zakres kontroli fixa' },
    nienaprawione: { type: 'array', items: { type: 'string' } },
    // Punkt 6 listy testow: numery `nr` findingow z listy fixa, ktorych przebieg nie zamknal — JS liczy z nich naprawione per os reviewera.
    // Poza required: wyniki sprzed punktu 6 i tura poprawkowa (jej lista nie ma numerow).
    zostaly: { type: 'array', items: { type: 'integer' }, description: 'nr findingow z listy, ktore zostaja otwarte: P1 nierozwiazane, P2 do known-issues, OPERATOR; zamkniete jako nieaktualne i przeniesione na reczne nie wchodza' },
    zamknieteBezZmiany: { type: 'array', items: { type: 'integer' }, description: 'nr findingow zamknietych bez zmiany kodu: nieaktualne albo przeniesione na reczne; kontrola nie wymaga dla nich testu' },
    // Ta sama przyczyna w innych miejscach: bot PR zglaszal w kolejnych plikach i czesciach klase, ktora review raz juz znalazlo.
    // Poza required: starsze wyniki i tura poprawkowa (naprawia pozycje kontroli, nie findingi).
    blizniaki: {
      type: 'array',
      description: 'po jednym wpisie na finding KOD, dla ktorego szukano tego samego defektu w plikach zadania; takze gdy nic nie znaleziono',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          nr: { type: 'integer', description: 'nr findingu z listy' },
          wzorzec: { type: 'string', description: 'przyczyna jednym zdaniem i komenda, ktora szukales' },
          poprawione: { type: 'array', items: { type: 'string' }, description: 'plik:linia innych miejsc z tym samym defektem, naprawionych w tym przebiegu' },
          pozaZadaniem: { type: 'array', items: { type: 'string' }, description: 'plik:linia miejsc z tym samym defektem w plikach, ktorych zadanie nie zmienialo (tylko wpis w known-issues)' },
        },
        required: ['nr', 'wzorzec', 'poprawione', 'pozaZadaniem'],
      },
    },
    nierozwiazaneP1: { type: 'integer', description: 'P1 ktorych fix NIE zamknal (krytyczne -> STOP)' },
    nierozwiazaneP2: { type: 'integer', description: 'P2 przeniesione do known-issues (graceful)' },
    // Guard plikow binarnych (run team-os-onboarding-instalatory, 2026-07-26): fix wpisal do
    // scripts/inbox/invite.mjs regex z SUROWYMI bajtami sterujacymi zamiast sekwencji \x.. — plik
    // przestal byc tekstem (git: "Bin 9804 -> 15506 bytes") i KAZDY kolejny agent padal na jego Read
    // (APIError), 6 prob z rzedu, run martwy po 2h47min. W required, bo pusta lista MUSI znaczyc
    // "sprawdzilem i czysto"; pole opcjonalne = agent moze pominac sprawdzenie i cicho wylaczyc guard.
    // P14: wynik ponownego startu serwera po findingu „serwer aplikacji padl” — „martwy” przelacza faze bez przegladarki;
    // nastepna faza zaczyna od restartu serwera (P17), wiec ten sam pad nie wraca jako FAIL w kazdej fazie. Poza required: stany i odpowiedzi sprzed P14.
    serwerE2e: { type: 'string', enum: ['dziala', 'martwy', 'nie-dotyczy'], description: 'stan serwera E2E po fixie: dziala / martwy (start po padzie nieudany) / nie-dotyczy' },
    plikiBinarne: {
      type: 'array',
      items: { type: 'string' },
      description: 'pliki zmienione w tej fazie, ktore git widzi jako binarne (numstat "-"), a NIE sa legalnymi binariami — typowa przyczyna: surowe bajty sterujace w pliku zrodlowym',
    },
    // Punkt 8: fix nie ma pola tekstowego testow, a jego walidacja tez trafia na flake infrastruktury. Poza required: wyniki sprzed punktu 8.
    flakeInfra: { type: 'array', items: { type: 'string' }, description: 'adnotacje "flake-infra: <plik> (PASS w izolacji)" z walidacji tego przebiegu, po jednej na plik; pusta = bez flake\'ow' },
    stanZapisany: POLE_STANU,
  },
  required: ['naprawione', 'pozostaje', 'walidacja', 'nierozwiazaneP1', 'nierozwiazaneP2', 'plikiBinarne', 'stanZapisany'],
}

const KONTROLA_UWAG = {
  type: 'object',
  additionalProperties: false,
  properties: {
    uwagi: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', description: 'identyfikator uwagi z listy, np. U2.1' },
          wynik: { type: 'string', enum: ['zrobiona', 'nieaktualna', 'otwarta'] },
          dowod: { type: 'string', description: 'zrobiona: plik:linia, w ktorej praca jest wykonana; nieaktualna: powod jednym zdaniem; otwarta: plik:linia miejsca, ktorego uwaga dotyczy, albo pusty tekst' },
          pytanie: { type: ['string', 'null'], description: 'otwarta: pytanie do operatora jednym zdaniem, po polsku, prostym jezykiem; w pozostalych wynikach null' },
        },
        required: ['id', 'wynik', 'dowod', 'pytanie'],
      },
    },
  },
  required: ['uwagi'],
}

const VALIDATION_RESULT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    wykryteKomendy: { type: 'array', items: { type: 'string' } },
    typecheck: { type: 'string', enum: ['PASS', 'FAIL', 'SKIPPED'] },
    lint: { type: 'string', enum: ['PASS', 'FAIL', 'SKIPPED'] },
    testy: { type: 'string', description: 'zaczyna sie od PASS albo FAIL, potem liczby X/Y (+ adnotacje flake-infra); gdy padly tylko testy losowe (krok 2a): PASS' },
    testyPadniete: {
      type: 'array',
      description: 'kazdy test, ktory padl w pelnym biegu, z wynikiem powtorki z kroku 2a, takze przy wynik=PASS; flake infrastruktury tylko, gdy padl tez w izolacji; pusta = nic nie padlo',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          plik: { type: 'string', description: 'sama sciezka pliku testu wzgledem korzenia repo' },
          test: { type: 'string', description: 'pelna nazwa testu z wyjscia runnera' },
          powtorka: { type: 'string', enum: ['przeszedl', 'padl', 'nie-sprawdzono', 'naprawiony'], description: 'wedlug kroku 2a; przeszedl = test losowy; naprawiony = padl takze w powtorce, a po naprawie z kroku 4 przechodzi' },
        },
        required: ['plik', 'test', 'powtorka'],
      },
    },
    build: { type: 'string', enum: ['PASS', 'FAIL', 'n/a'], description: 'krok build wg .claude/stack/walidacja.md' },
    testyZmodyfikowane: { type: 'array', items: { type: 'string' }, description: 'pliki *.test.* ze ZMIENIONYMI istniejacymi asercjami w commitach fixa (poprawki po review / kontrola diffu naprawczego) — sygnal test-weakeningu' },
    e2eNieuruchomione: { type: 'array', items: { type: 'string' }, description: 'tresci checkboxow [E2E] wciaz NIEZAZNACZONYCH w planie zadania, ktore NIGDY nie przebiegly (bez suffixu "(FAIL:") — wymusza wynik=FAIL (completion-gate). Nie zalezy od istnienia .env.e2e: zrodlem prawdy o wymaganiu E2E jest plan, nie repo' },
    e2eFail: { type: 'array', items: { type: 'string' }, description: 'tresci checkboxow [E2E] z suffixem "(FAIL:" — flow przebiegl i padl na znanym defekcie (known-issues); wymusza wynik=FAIL, ale z inna instrukcja dla operatora (napraw kod, NIE zmieniaj na [Manual])' },
    e2eFazy: { type: 'array', items: { type: 'integer' }, description: 'numery faz (z naglowka "## Faza N"), w ktorych lezy co najmniej jeden niezaznaczony [E2E] z e2eNieuruchomione/e2eFail — orkiestrator cofa im review do pending' },
    knownIssuesZamkniete: { type: ['integer', 'null'], description: 'ile wpisow known-issues.md przeniesiono do sekcji "Zamkniete" (higiena, NIE wplywa na wynik)' },
    decyzjeOtwarte: { type: 'array', items: { type: 'string' }, description: 'wiersze sekcji "## Decyzje operatora" z known-issues.md przepisane 1:1 (bez "- " na poczatku); pusta lista = brak sekcji albo brak wierszy' },
    wynik: { type: 'string', enum: ['PASS', 'FAIL'] },
    bledy: { type: 'array', items: { type: 'string' } },
    stanZapisany: POLE_STANU,
  },
  required: ['typecheck', 'lint', 'testy', 'build', 'wynik', 'stanZapisany'],
}

// ── Prompty leaf-agentow ──────────────────────────────────────────────────

function bootstrapPrompt(sciezka) {
  return `Jestes bootstrapem pipeline'u dev-autopilot. Zbuduj jawny stan orkiestratora.

Folder zadania: ${sciezka}

1. GIT: uruchom \`git branch --show-current\` i \`git status --porcelain --untracked-files=all\`.
   Przeczytaj wymagany branch z dokumentacji w ${sciezka}/ (szukaj "Branch:").
   Ustaw branch.zgodny (aktualny == wymagany lub wymagany == null). Linie statusu wpisz 1:1 do wejscie.zmiany
   (bez interpretacji — czy zmiany blokuja run, liczy orkiestrator).

1a. DOCTOR: \`bash .claude/scripts/doctor/doctor.sh; echo "KOD=$?"\` (timeout Bash 300000). wejscie.doctorKod = liczba
   z linii KOD=, wejscie.doctorWynik = linia zaczynajaca sie od "WYNIK:". Brak pliku skryptu -> doctorKod null, doctorWynik "".

1b. DECYZJE NA GALEZI GLOWNEJ: wejscie.decyzje.glowna = "main", gdy \`git rev-parse --verify --quiet refs/heads/main\` zwraca SHA,
   inaczej "master" przy tym samym sprawdzeniu, inaczej null (wtedy katalog false, linie []).
   katalog: \`git cat-file -e <glowna>:docs/decisions && echo TAK || echo NIE\` -> TAK = true.
   linie: \`git grep -e '^claude_md:' <glowna> -- 'docs/decisions/*.md'\` — kazda linia wyjscia 1:1 (brak trafien = []).

1c. BLOKERY OPERATORA: \`node .claude/scripts/plan/plan.mjs blokery ${sciezka}\` — z JSON-u na stdout przepisz pola
   checklista, blokery i spojnosc (gdy wynik je ma) 1:1 do wejscie.blokery (bez oceny, czy pozycja jest juz zrobiona
   ani czy przeglad jest aktualny — liczy orkiestrator). Wynik bez pola spojnosc -> pomin je w wejscie.blokery.
   Brak pliku skryptu -> wejscie.blokery = { checklista: null, blokery: [] }. Skrypt jest, ale kod wyjscia inny niz 0 albo
   stdout to nie JSON -> wejscie.blokery = { checklista: null, blokery: [], spojnosc: { ok: false, powod: "plan.mjs blokery
   zakonczyl sie bledem: <pierwsza linia stderr>" } } — awaria skryptu nie moze wylaczyc kontroli po cichu.

2. STAN — najpierw sprawdz czy istnieje ${sciezka}/.autopilot-state.json:

   A) PLIK ISTNIEJE (resume): NAJPIERW zwaliduj, ze to poprawny JSON:
      \`node -e "JSON.parse(require('fs').readFileSync('${sciezka}/.autopilot-state.json','utf8'));console.log('JSON-OK')"\`
      Blad parsowania -> NIE PROBUJ go odczytac ani zrekonstruowac. Model potrafi "odczytac" uszkodzony JSON
      i zmyslic stan faz, a to znaczy albo powtorzenie kilku godzin pracy, albo pominiecie fazy, ktorej nikt
      nie wykonal. Zamiast tego zbuduj stan z plikow md jak w wariancie B, ustaw
      zrodloStanu:"pierwszy-parse-md" i dopisz do rozbieznosci[] wpis:
      "USZKODZONY .autopilot-state.json (nie parsuje sie) — stan odtworzony z md; operator powinien go
      sprawdzic lub usunac przed kolejnym runem". Nie modyfikuj tego pliku.
      JSON-OK -> przeczytaj go i zwroc jego fazy/zakonczenie BEZ reinterpretacji
      checkboxow md — plik stanu jest ZRODLEM PRAWDY, checkboxy to tylko widok dla czlowieka.
      Pole "metryki" fazy (jesli obecne) PRZEPISZ 1:1 — nie licz go sam, nie uzupelniaj, nie zeruj;
      to zapis telemetrii z runu, w ktorym review sie odbylo. Gdy pola nie ma, pomin je (null).
      Pole "baza" fazy (jesli obecne) przepisz 1:1 — od niej review liczy diff fazy po wznowieniu. Gdy pola nie ma, pomin je.
      Pole "iuUkonczone" fazy (jesli obecne) przepisz 1:1 — to jednostki zapisane commitem przed przerwaniem execute, od nich
      zalezy, od ktorej jednostki faza ruszy. Gdy pola nie ma, pomin je.
      Pole "decyzjeAutopilota" fazy (jesli obecne) przepisz 1:1 — liczba decyzji autopilota tej fazy. Gdy pola nie ma, pomin je.
      Pola "kontrole" i "testyPrzedPoprawka" fazy (jesli obecne) przepisz 1:1 — z nich powstaje podsumowanie zadania. Gdy pol nie ma, pomin je.
      Pole "uwagi" fazy (jesli obecne) przepisz 1:1, z kazda pozycja i jej statusem — to uwagi agentow budujacych, ktore rozlicza
      review kolejnych faz; pominieta pozycja przepada bez sladu. Gdy pola nie ma, pomin je.
      Pole "bazaZielona" (jesli obecne i nie null) przepisz 1:1 i ustaw wejscie.kodJakPrzyTescie:
      \`git diff --quiet <bazaZielona.sha> HEAD -- . ':(exclude)docs' && echo TAK || echo NIE\` -> TAK = true, NIE = false.
      Pole "walidacjaTesty" (jesli obecne i nie null) przepisz 1:1 — wynik testow walidacji koncowej dla smoke'u. Gdy pola nie ma, pomin je.
      Pole "losoweTesty" (jesli obecne) przepisz 1:1 — testy, ktore ten autopilot ma jeszcze naprawic. Gdy pola nie ma, pomin je.
      zrodloStanu = "state-json". Dodatkowo porownaj informacyjnie z plikami (np. istnieje
      ${sciezka}/review-faza-N.md a stan mowi review=pending) i wpisz różnice do rozbieznosci[]
      (NIE koryguj stanu samodzielnie).

   B) PLIKU NIE MA (pierwszy run): zbuduj stan z plikow, zrodloStanu = "pierwszy-parse-md":
      - ${sciezka}/*-plan.md -> lista faz [(numer, nazwa)].
      - ${sciezka}/*-zadania.md -> per faza execute:
        execute = "done" gdy wszystkie checkboxy fazy sa [x], LICZAC WYLACZNIE checkboxy
        implementacyjne. POMIN CALKOWICIE: checkboxy z prefiksem "Weryfikacja:", "Operator:",
        oznaczone "[E2E]" lub "[Manual]", ORAZ wszystkie checkboxy w sekcjach
        "## Do poprawy po review fazy N" i "## Operator checklist faza N" (te sekcje obsluguje
        review/fix, nie execute). Dowolny INNY [ ] => execute = "pending".
      - review = "done" gdy istnieje ${sciezka}/review-faza-{numer}.md, inaczej "pending".
        UWAGA: faza z execute="done" i review="pending" to NORMALNY stan po awarii — taka faza
        MUSI miec review (nie pomijaj jej).
      - sekcja "## Do poprawy po review fazy {numer}" w zadaniach: niezaznaczone checkboxy P1/P2
        -> sparsuj kazdy do otwarteFindingi (severity z [P1]/[P2], typ KOD/TEST/E2E z kontekstu,
        plik i opis z tresci linii) i ustaw fix = "pending". Wszystkie zaznaczone lub sekcji brak
        przy review="done" -> fix = "done" lub "none" (none gdy sekcji nigdy nie bylo).
        Gdy review="pending" -> fix = "pending" tylko jesli sa otwarte findingi, inaczej "none"
        (review je ustali).

3. zakonczenie: przy pierwszym parse ustaw walidacja/complete/compound = "pending"
   (chyba ze zadanie jest juz w docs/completed/ — wtedy "done").
4. nazwaZadania = ostatni segment sciezki ${sciezka}.
5. Bez pliku stanu albo bez pola bazaZielona: bazaZielona = null, wejscie.kodJakPrzyTescie = null. Bez pliku stanu: walidacjaTesty = null.

Zwroc obiekt zgodny ze schematem. Nie modyfikuj zadnych plikow — to read-only bootstrap.`
}

function zapiszStanPrompt(sciezka, trescJson) {
  return `Zapisz plik stanu pipeline'u dev-autopilot: ${sciezka}/.autopilot-state.json (pelne nadpisanie).

Tresc ponizej jest juz POPRAWNYM JSON-em wygenerowanym maszynowo. Twoje zadanie to przeniesc ja
na dysk BAJT W BAJT. Nie formatuj jej sam (uklad zmienia tylko skrypt z punktu 3), nie poprawiaj, nie skracaj, nie dodawaj komentarzy ani pol.

--- POCZATEK TRESCI ---
${trescJson}
--- KONIEC TRESCI ---

1. ZAPIS: uzyj narzedzia Write z dokladnie ta trescia (bez linii "--- POCZATEK/KONIEC TRESCI ---").
   Plik zwykle juz istnieje: Write wymaga wczesniejszego Read, wiec przeczytaj go i nadpisz. Inna tresc na dysku to poprzedni stan,
   ktory wlasnie zastepujesz — nie sprawdzasz jej i nie porownujesz z historia gita.
2. WALIDACJA (obowiazkowa, nie pomijaj): odczytaj plik Z DYSKU i sprawdz, ze parsuje sie jako JSON:
   \`node -e "JSON.parse(require('fs').readFileSync('${sciezka}/.autopilot-state.json','utf8'));console.log('JSON-OK')"\`
   (brak node -> \`python3 -c "import json;json.load(open('${sciezka}/.autopilot-state.json'));print('JSON-OK')"\`).
   Wynik "JSON-OK" -> zwroc {zapisano:true, poprawnyJson:true}.
   Blad parsowania -> ZAPISZ PONOWNIE (raz) i zwaliduj jeszcze raz. Nadal blad -> {zapisano:false, poprawnyJson:false}.
3. UKLAD WIERSZY, po JSON-OK: \`node .claude/scripts/bramki/formatowanie.mjs --plik-stanu '${sciezka}/.autopilot-state.json'\` formatuje plik
   formaterem projektu, zeby CI go nie zglaszalo. Dane zostaja te same: nowego ukladu nie cofasz, a wynik tej komendy nie zmienia
   zwracanych pol.
4. POWOD walidacji z punktu 2: przepisujac tresc, agent potrafi wstawic do opisu findingu niezaescapowany cudzyslow
   i plik przestaje byc JSON-em. To jest plik,
   z ktorego pipeline odtwarza stan po awarii: uszkodzony albo wywroci nastepny bootstrap, albo cicho skasuje
   dowod, ze cala faza zostala wykonana, i pipeline powtorzy kilka godzin pracy. Zapis bez odczytu = brak dowodu.

Nie modyfikuj ZADNYCH innych plikow.`
}

const TESTY_STARTU = {
  type: 'object',
  additionalProperties: false,
  properties: {
    wynik: { type: 'string', enum: ['PASS', 'FAIL', 'BRAK-TESTOW'] },
    sha: { type: 'string', description: 'krotki hash HEAD, na ktorym biegly testy' },
    komenda: { type: 'string', description: 'komenda do odtworzenia, np. "pnpm typecheck && pnpm test"' },
    bledy: { type: 'array', items: { type: 'string' }, description: 'przy FAIL: plik testu albo typecheck + jednozdaniowy objaw' },
  },
  required: ['wynik', 'sha', 'komenda', 'bledy'],
}

// Zielony start (P4): testy na drzewie, od ktorego run zaczyna prace. Drzewo jest czyste (bramka czystosci wyzej),
// wiec HEAD = kod startu; galaz moze juz niesc poprawke zastanego czerwonego testu z main.
function testyStartuPrompt() {
  return `Sprawdzasz, czy run dev-autopilot startuje z zielonego kodu: typecheck i pelne testy projektu na biezacym HEAD.
${BLOK_DLUGIE_KOMENDY}

1. \`git rev-parse --short HEAD\` -> sha.
2. Komendy z package.json scripts (pm z lockfile: pnpm-lock -> pnpm, bun.lock/bun.lockb -> bun, yarn.lock -> yarn,
   package-lock -> npm): typecheck (brak skryptu -> \`tsc --noEmit\` przy tsconfig.json, inaczej pomin) i test.
   Brak skryptu test -> wynik "BRAK-TESTOW", komenda "", bledy [] i koniec.
3. Uruchom typecheck, potem test wg BLOKU DLUGICH KOMEND (timeout 600000, flake infra wg procedury z bloku).
   komenda = to, co uruchomiles, w jednej linii (np. "pnpm typecheck && pnpm test").
4. Realny FAIL -> wynik "FAIL" i do bledy[] plik testu (albo "typecheck") z jednozdaniowym objawem. Nic nie naprawiaj:
   decyzje o STOP-ie podejmuje orkiestrator, a operator naprawia kod sam.

Nie modyfikuj plikow i nie commituj. Zwroc {wynik, sha, komenda, bledy}.`
}

function warmupPrompt(sciezka) {
  return `Jestes rozgrzewka cache testowego pipeline'u dev-autopilot (folder zadania: ${sciezka}).
CEL: zbudowac cache transformacji runnera testow PRZED fazami implementacji,
zeby zaden pozniejszy agent nie trafil na zimny, milczacy bieg transform/prebundle.
${BLOK_DLUGIE_KOMENDY}

Runner, plik testu i komende biegu tego stacku podaje .claude/stack/walidacja.md, sekcja „Rozgrzewka cache” —
przeczytaj ja przed krokiem 1.
1. Wykryj runner: przeczytaj package.json. Rozgrzewka dotyczy WYLACZNIE runnera z sekcji „Rozgrzewka cache”. Brak tego
   runnera (inny runner lub brak testow) -> zwroc {status:"zbedne", detal:"<powod>"} i ZAKONCZ.
2. Wybierz JEDEN test z najciezszym setupem wg sekcji „Rozgrzewka cache”. Jesli W CALYM repo nie ma zadnego takiego testu
   (projekt greenfield): utworz TYMCZASOWY test wg tej sekcji — to JEDYNY wyjatek od zakazu modyfikacji plikow;
   USUN go w kroku 5.
3. BIEG ZIMNY — OBOWIAZKOWO przez tlo (na zimnym cache komenda moze przekroczyc limit 600s wywolania Bash):
   uruchom komende biegu z sekcji „Rozgrzewka cache” wg reguly tla z BLOKU DLUGICH KOMEND, log /tmp/autopilot-warmup.log,
   i czekaj na linie KONIEC petla z tej reguly (budzet ~25 min, czyli najwyzej 3 wywolania). Zanotuj laczny czas jako czasZimnySek.
   WYNIK testu (pass/fail asercji) jest NIEISTOTNY — liczy sie ukonczenie procesu (= zapis cache).
4. DOWOD — bieg kontrolny foreground: uruchom TEN SAM test zwyklym Bash (timeout 120s wystarczy).
   Zanotuj czas jako czasKontrolnySek. Cache zbudowany = czas rzedu SEKUND.
   czasKontrolnySek < 60 -> status "zbudowano". Wiecej lub timeout -> status "niepowodzenie"
   (cache NIE dziala — nie raportuj sukcesu ktorego nie ma).
5. Sprzatanie: usun /tmp/autopilot-warmup.log i ewentualny tymczasowy test z kroku 2.

Poza wyjatkiem z kroku 2 NIE modyfikuj zadnych plikow. Zwroc {status, detal, czasZimnySek, czasKontrolnySek}.`
}

// Naprawa, gdy skrypt startu nie zwrocil wyniku. Wskazuje `start`, nie `sprawdz`: tylko start przechodzi krok stacku przed
// serwerem (Expo: urzadzenie i swiezosc dev-clienta), a `sprawdz` przy starym dev-cliencie odpowiada „gotowe” (pilot Nawykometr, run 2).
const NAPRAWA_ZAPASOWA_STARTU = (sciezka) => `Uruchom recznie: node .claude/scripts/e2e/e2e.mjs start --zadanie ${sciezka} (pole naprawa w ostatniej linii stdout; po udanym starcie zatrzymaj serwer: node .claude/scripts/e2e/e2e.mjs stop)`

// Repo bez aplikacji (projekt od zera, P17) skrypt rozpoznaje sam i zwraca status odroczone zamiast STOP-u.
function e2eStartPrompt(sciezka) {
  return `Uruchom w korzeniu repo dokladnie jedno polecenie i przepisz jego wynik:
\`node .claude/scripts/e2e/e2e.mjs start --zadanie ${sciezka}\`
Narzedzie Bash wywolaj z timeout 600000 (start serwera czeka do 500 s) i uruchom polecenie jeden raz: powtorka postawilaby
drugi serwer obok pierwszego. Skrypt sprawdza, czy zadanie potrzebuje przegladarki, sprawdza .env.e2e i uruchamia serwer aplikacji
w tle. Kod wyjscia 0 albo 1 to wynik (STOP liczy orkiestrator): ostatnia linia stdout to JSON — zwroc jego pola 1:1, a cala
te linie bez zmian w polu stdout (orkiestrator czyta z niej pola skryptu, wiec pole naprawa przy kodzie 1 pochodzi ze skryptu,
nie od ciebie). Kod 3 (JSON z polem "wyjatek") albo brak JSON-a: status "niepowodzenie", bledy = [tresc wyjatku albo ostatnie
linie wyjscia], detal = to samo, naprawa = "${NAPRAWA_ZAPASOWA_STARTU(sciezka)}", scenariusze 0,
figmaScreens false, envE2e i bazaE2e false, serwer "brak", url i log null, stdout = ostatnia linia stdout albo null. Plikow
repo nie zmieniasz (poza zapisem stanu, jesli polecenie go zawiera).`
}

function e2eRestartPrompt(sciezka, numerFazy) {
  return `Uruchom w korzeniu repo dokladnie jedno polecenie (Bash z timeout 600000 — start serwera czeka do 500 s; jedno wywolanie):
\`node .claude/scripts/e2e/e2e.mjs restart --zadanie ${sciezka} --faza ${numerFazy}\`
Skrypt zatrzymuje serwer aplikacji uruchomiony przez pipeline i uruchamia go od nowa; faza bez scenariuszy [E2E] i makiet — nic nie robi.
Zwroc {stdout}: ostatnia linie stdout 1:1 (JSON w jednej linii), bez zmian. Brak JSON-a: stdout = ostatnie linie wyjscia.
Plikow repo nie zmieniasz.`
}

function e2eDbSyncPrompt(sciezka, numerFazy, baza) {
  return `Jestes agentem synchronizacji bazy e2e pipeline'u dev-autopilot (zadanie: ${sciezka}, faza ${numerFazy}).
Cel: dedykowany projekt Supabase e2e ma miec migracje i seedy tej fazy PRZED testami E2E w przegladarce.
Ten projekt wolno modyfikowac autonomicznie — to nie jest baza dev/prod (guard tozsamosci zrobil start srodowiska).
NIGDY nie loguj wartosci sekretow z .env.e2e.
${BLOK_DLUGIE_KOMENDY}

1. Wczytaj SUPABASE_E2E_DB_URL i SUPABASE_E2E_SERVICE_ROLE_KEY z .env.e2e (do uzycia, nie do logu).
2. MIGRACJE — najpierw \`node .claude/scripts/e2e/e2e.mjs suma\`: kod 1 = migracja z sumy zmieniona albo usunieta ->
   status "niepowodzenie" z trafieniami w detal, bez db push (zmieniona wypchnieta migracja nie trafia do bazy e2e). Potem realny apply: \`supabase db push --db-url "$SUPABASE_E2E_DB_URL" --include-all --yes\`
   (\`--yes\` obowiazkowe: CLI 3 bez terminala odrzuca zmiane hostowanej bazy bez niego, odpowiedz podana potokiem nic nie potwierdza; w v2 to ta sama flaga globalna). To pierwsza PRAWDZIWA
   weryfikacja SQL migracji w pipeline (testy migracji w repo to regex na pliku). Blad SQL ->
   status "niepowodzenie" z pelna trescia bledu w detal — to moze byc DEFEKT KODU migracji, nie infra.
3. SEED: znajdz seedy powiazane z flow tej fazy — pliki *-seed.sql w katalogu seedow stacku (\`e2e.katalogSeedow\`
   w .claude/stack/profil.json, dalej <seedy>). Zrodla nazw flow/seedow
   fazy ${numerFazy} w ${sciezka}/*-zadania.md (WSZYSTKIE, nie tylko "Weryfikacja:"): (a) kazda linia z markerem
   [E2E] (prefiks Test: i Weryfikacja:) — identyfikator flow (pierwszy backtick w linii) i ewentualne jawne
   "(seed: <seedy>/<x>-seed.sql)"; (b) checkboxy implementacyjne "Stwórz (e2e seed):" tej fazy (niosa dokladne
   sciezki); (c) fallback: kazdy <seedy>/*-seed.sql dodany lub zmieniony w commitach tej fazy.
   Jawny "(seed: …)" WYGRYWA (scenariusz moze uzywac cudzego seeda); konwencje <flow>-seed.sql dobieraj
   po identyfikatorze flow tylko gdy linia nie wskazuje seeda jawnie. Aplikuj kazdy
   WYLACZNIE przez \`psql "$SUPABASE_E2E_DB_URL" -v ON_ERROR_STOP=1 -f <plik>\`.
   ZAKAZ \`supabase db query -f\` jako fallbacku: CLI wysyla plik jako JEDNO prepared statement, wiec
   seed z \`begin; do $$ ... $$; commit;\` pada na "cannot insert multiple commands into a prepared
   statement" (42601) — to narzedzie do jednozdaniowych sprawdzen, nie do seedow. Brak psql ->
   status "niepowodzenie" z instrukcja instalacji w detal (brew install libpq && brew link --force libpq / apt install postgresql-client / Windows: scoop install postgresql).
   Bledy duplikatow przy nieidempotentnym seedzie odnotuj, nie failuj.
4. KONTO TESTOWE: sprawdz czy user E2E_TEST_EMAIL istnieje (GET /auth/v1/admin/users przez
   service_role). Brak -> utworz (POST /auth/v1/admin/users, email_confirm:true, haslo E2E_TEST_PASSWORD).

5. ADVISORS — lint bazy e2e po migracjach fazy, tylko gdy krok 2 przeszedl (db push bez bledu):
   \`node .claude/scripts/e2e/e2e.mjs advisors${baza ? ` --baza ${baza}` : ''}\`. Ostatnia linie stdout (JSON w jednej linii)
   zwroc 1:1 w polu advisors. Kod 1 (bledy ERROR albo blad API) to wynik lintu, nie niepowodzenie synchronizacji — status
   ustalasz z krokow 2–4. Po bledzie kroku 2 advisors = "" (baza bez migracji fazy dalaby falszywe „ok”). Tokenu nie wypisujesz.

Zwroc {status, detal, advisors}: "zsynchronizowano" (cos zaaplikowano), "aktualna" (nic do zrobienia),
"niepowodzenie" (+ co dokladnie padlo).`
}

function e2eEnvDownPrompt(sciezka) {
  return `Sprzatanie srodowiska E2E dev-autopilot: \`node .claude/scripts/e2e/e2e.mjs stop --zadanie "${sciezka}"\` (zatrzymuje wylacznie
serwer uruchomiony przez start — plik PID; serwer zastany zostaje; niesledzone zrzuty z korzenia repo przenosi do katalogu zadania).
Zwroc {posprzatano, detal} z JSON-a skryptu.`
}

// Zwiniecie sekcji "Do poprawy" robi fix, ktory i tak edytuje plik zadan (P7; wczesniej osobny agent po fixie, plan B8).
// Plik zadan czytaja planner, tester E2E i scribe kazdej nastepnej fazy; pelna tresc findingow zostaje w review-faza-N.md.
function blokZwinieciaDoPoprawy(sciezka, numerFazy) {
  return `ZWINIECIE SEKCJI "Do poprawy" (po naprawach, przed commitem): w sekcji "## Do poprawy po review fazy ${numerFazy}" pliku ${sciezka}/*-zadania.md
usun wiersze zaznaczone (\`- [x]\`) i wstaw w ich miejsce jedna linie:
\`Zamkniete cyklem fix: <liczba usunietych wierszy> pozycji — pelna tresc findingow i uzasadnienia w \`review-faza-${numerFazy}.md\`.\`
Wiersze niezaznaczone (\`- [ ]\`) zostaja doslownie, razem z adnotacjami: dev-docs-complete zbiera z nich otwarte [P1]/[P2]
do domkniecia zadania i do smoke'u operatora. Pozostale sekcje pliku, w tym "## Operator checklist faza ${numerFazy}", zostaja bez zmian.
Plik zadan czytaja kolejne fazy, a pelna tresc findingow jest w raporcie review — w pliku zadan wystarczy slad cyklu fix.`
}

// Naprawione per os reviewera z listy fixa i zostaly[] wyniku. Finding bez osi (E2E z przerwanego review, stan sprzed punktu 4) idzie
// pod `bez-osi`. Wynik bez zostaly[] (agent sprzed punktu 6 albo pominal pole) = null: brak danych, nie „wszystko naprawione”.
function naprawionePerOs(otwarteFindingi, zostaly) {
  if (!Array.isArray(zostaly)) return null
  const otwarte = new Set(zostaly)
  const perOs = {}
  // Numer `nr` = pozycja na liscie fixa od 1, ten sam, ktory fixPrompt dopisuje do findingu.
  for (const [i, f] of (otwarteFindingi || []).entries()) {
    const s = (perOs[typeof f.os === 'string' && f.os ? f.os : 'bez-osi'] ??= { doNaprawy: 0, naprawione: 0 })
    s.doNaprawy++
    if (!otwarte.has(i + 1)) s.naprawione++
  }
  return perOs
}

function fixPrompt(sciezka, numerFazy, otwarteFindingi, srodowiskoE2E) {
  // Usterka szerokosci okna (przeglad w testerze E2E) nie ma scenariusza [E2E], wiec ma wlasne reguly sprawdzenia i zamkniecia. Blok
  // tylko przy takim findingu: wariant stacku bez przegladu go nie dostaje.
  const PREFIKS_PRZEGLADU = 'przegląd szerokości:'
  const przegladSzerokosci = !(otwarteFindingi || []).some((f) => String(f && f.opis).includes(PREFIKS_PRZEGLADU)) ? '' : `PRZEGLAD SZEROKOSCI (opis findingu zawiera "${PREFIKS_PRZEGLADU}"): usterka ukladu strony w podanych szerokosciach okna, bez scenariusza.
Regul o linii zrodlowej [E2E], suffixach (takze w KNOWN-ISSUES nizej) i e2e.mjs manual do niej nie stosujesz. Jej pozycje w "Do poprawy"
odznaczasz po poprawce, po zamknieciu wczesniejsza decyzja i po wpisaniu do nienaprawione[] z prefiksem "OPERATOR: ".
1. Najpierw sekcja "## Decyzje operatora" w ${sciezka}/known-issues.md (gdy jest): wiersz o tym samym rodzaju i elementach z wczesniejszej
   fazy (trasa ta sama albo to wspolny naglowek lub stopka) znaczy, ze uklad czeka na decyzje operatora — zamykasz finding bez zmiany
   kodu i bez nowego wiersza.
2. Uklad wyglada na celowy (przyciski segmentowe, nakladajace sie awatary): kod zostaje, a do nienaprawione[] wpisujesz
   "OPERATOR: <plik:linia> — <pelny opis findingu z prefiksem> — <dlaczego uklad wyglada na celowy>" i nie liczysz go
   w nierozwiazaneP2. Opisu nie skracasz, bo sesja odbioru zapisuje z niego wyjatek. Ten sam rodzaj i te same teksty na roznych trasach
   albo szerokosciach to jedna pozycja ze wszystkimi trasami; inne teksty to osobna pozycja, bo wyjatek dopasowuje sie po tekstach.
3. W pozostalych przypadkach popraw uklad i uruchom przeglad ponownie wg .claude/stack/fix-e2e.md,
   sekcja „Przegląd szerokości po poprawce” (wlasna sesja przegladarki zalogowana kontem testowym srodowiska E2E). Zamykasz finding,
   gdy usterki nie ma w wyniku.
4. Przegladu nie da sie powtorzyc (serwer nie odpowiada, logowanie sie nie udalo, srodowisko E2E niedostepne): poprawka zostaje, a finding
   liczysz w nierozwiazaneP2 z powodem w known-issues ("poprawione, niesprawdzone: <powod>").

`
  return `Jestes czescia pipeline'u dev-autopilot. Naprawiasz problemy z review fazy ${numerFazy}.
WAZNE: to JEDYNY przebieg fix tej fazy — po nim NIE ma ponownego review. Twoj raport jest
OSTATECZNYM zrodlem prawdy o stanie findingow, wiec klasyfikuj uczciwie czego nie zamknales.

Folder zadania: ${sciezka}
Numer fazy: ${numerFazy}

OTWARTE FINDINGI DO NAPRAWY (lista autorytatywna — przekazana przez orkiestratora):
${JSON.stringify((otwarteFindingi || []).map((f, i) => ({ nr: i + 1, ...f })), null, 2)}

Kazdy finding ma numer \`nr\`. W polu zostaly[] wyniku podajesz numery findingow, ktore po tym przebiegu zostaja otwarte: P1 nierozwiazane,
P2 przeniesione do known-issues i pozycje wpisane do nienaprawione[] z prefiksem OPERATOR. Finding naprawiony, zamkniety jako nieaktualny
albo przeniesiony na reczne poleceniem e2e.mjs manual nie trafia do zostaly[]; numery dwoch ostatnich (bez zmiany kodu) podajesz w zamknieteBezZmiany[]. Z listy zostaly[] orkiestrator liczy, ile uwag kazdej osi review naprawiono.

FINDINGI Z PREFIKSEM "[z przerwanego review tej fazy — potwierdz, czy nadal aktualny]": to findingi
z POPRZEDNIEGO podejscia do tej fazy, ktore zatrzymalo sie na awarii srodowiska (nie na jakosci kodu).
Biezacy przebieg reviewerow ich NIE potwierdzil — mogl ich nie znalezc, ale kod mogl tez zostac
w miedzyczasie zmieniony. Przy kazdym takim findingu NAJPIERW otworz wskazany plik i sprawdz, czy
defekt nadal tam jest. Jesli JEST — napraw normalnie, wg klasyfikacji nizej. Jesli GO NIE MA (kod
juz poprawiony, plik usuniety, opis nieaktualny) — NIE wymuszaj zmiany: policz go jako zamkniety
i napisz w raporcie jednym zdaniem, ze defekt nie wystepuje. Nigdy nie zgaduj — sprawdz w pliku.

Pelny kontekst kazdego findingu: ${sciezka}/review-faza-${numerFazy}.md — czytasz tylko wpisy swoich findingow
(\`grep -n '<plik findingu>' ${sciezka}/review-faza-${numerFazy}.md\`, potem zakres \`sed -n\`), nie caly raport
(uwaga: findingi przeniesione opisano w raporcie z POPRZEDNIEGO podejscia, wiec ich pelnej tresci
moze tam nie byc — wtedy zrodlem jest opis z listy powyzej).
Checkboxy w sekcji "Do poprawy po review fazy ${numerFazy}" w ${sciezka}/*-zadania.md odznaczaj
w miare napraw (to widok dla czlowieka).

KOLEJNOSC PRACY (lista zawiera P1 i P2; P3 z tej fazy sa w ${sciezka}/known-issues.md i nie sa do naprawy):
1. NAJPIERW wszystkie P1 (blocking). Kazdy musi zostac zamkniety albo policzony w nierozwiazaneP1.
2. POTEM wszystkie P2 (important).

MIEJSCE ZMIAN: zmieniasz kod wskazany przez findingi, inne miejsca z tym samym defektem (blok nizej) i testy do nich. Inna zmiana
w pliku, ktorego nie wskazuje zaden finding, wraca do cofniecia — kontrola fixa porownuje pliki commitow z lista findingow (K-7);
pliki w ${sciezka}/ to ksiegowosc.
TA SAMA PRZYCZYNA W INNYCH MIEJSCACH (kazdy finding typu KOD, po jego naprawie): recenzent wskazal jedno miejsce, a ten sam blad
bywa skopiowany w sasiednich plikach i wraca dopiero od bota PR.
1. Nazwij przyczyne jednym zdaniem, bez nazwy pliku (np. „odpowiedz API trafia do bazy bez sprawdzenia ksztaltu”).
2. Szukaj jej w plikach kodu zmienionych przez zadanie: \`git diff --name-only $(git merge-base HEAD origin/main 2>/dev/null || git merge-base HEAD main) -- ':!docs' ':!.claude'\`.
   Szukasz po wywolaniu albo konstrukcji, ktora byla zrodlem bledu, i kazde trafienie czytasz w kodzie: podobny zapis bez tego bledu zostaje bez zmian.
3. Miejsce z tym samym bledem naprawiasz w tym samym commicie ta sama metoda, z testem, ktory pada bez poprawki (gdy finding go wymagal).
4. Miejsce w pliku, ktorego zadanie nie zmienialo, zostawiasz. Dopisujesz je do ${sciezka}/known-issues.md w sekcji "## P3 faza ${numerFazy}"
   (brak = utworz): \`- 🟡 [P3/<os findingu>] <plik:linia> — ten sam blad co w <plik:linia findingu>: <opis> (kod sprzed zadania)\`.
Do blizniaki[] wpisujesz kazdy taki finding, takze z pustymi listami: brak wpisu znaczy, ze nie szukales. Miejsc z blizniaki[] nie liczysz w naprawione.
OPISY I STARE NAZWY (przed commitem, dla kazdej poprawki; kontrola fixa sprawdza to samo listami K-4 i K-5, a pominiecie wraca do tury poprawek):
- Funkcja albo blok, ktory zmieniles: przeczytaj komentarz nad nim, JSDoc i akapit dokumentacji, ktory go opisuje
  (\`git grep -n '<nazwa funkcji>' -- '*.md'\`), i popraw opis niezgodny z kodem po poprawce.
- Nazwa, ktora zmieniles albo usunales (funkcja, stala, pole, trasa, klucz tekstu): \`git grep -n '<stara nazwa>'\` w calym repo,
  w tym docs/ i CLAUDE.md. Kazde trafienie aktualizujesz w tym samym commicie.
  W pliku, ktorego nie wskazuje finding, zmieniasz wtedy tylko linie z opisem albo ze stara nazwa.
REGULY PROJEKTU dla poprawianych plikow, przed naprawa: \`node .claude/scripts/wiedza/wiedza.mjs wycinek --pliki <pliki z pola plik findingow, bez :linia, po przecinku>\`
(pole tresc; pusta — brak regul dla tych plikow). To reguly z poprzednich zadan tego projektu, ktore builder dostal w prompcie;
poprawka lamiaca ktorakolwiek z nich to nowy defekt w miejscu, ktorego po fixie nie przeglada zaden reviewer.
NAPRAWA P1 oraz P2 typu KOD z osia (pole os) correctness albo security: najpierw test, ktory odtwarza defekt
i pada na obecnym kodzie, potem poprawka. Kontrola fixa uruchamia ten test na kodzie sprzed poprawki (K-6); test zielony
przed poprawka albo jego brak wraca do tury poprawek.

KLASYFIKUJ kazdy finding przed naprawa:
- Typ KOD (blad implementacji/security/perf/architektury): napraw kod -> uruchom unit testy -> odznacz checkbox.
- Typ TEST: NIE ruszaj kodu produkcyjnego.
  Brakujacy albo slaby test: najpierw znajdz istniejacy test tego zachowania (grep nazwy funkcji, trasy albo komponentu w plikach
  testow repo) i rozszerz go; nowy plik zakladasz tylko dla modulu bez pliku testow. Konkretne wejscie i doslowny wynik, zgodnie
  z planem w docs/plans/ -> uruchom -> odznacz.
  Test do usuniecia (powtorka, test, ze usunieta rzecz nie wrocila, sam wyglad): przeczytaj wskazany test, a przy powtorce takze
  ten, ktory zostaje. Zostajacy ma biec w zwyklym zestawie i sprawdzac te sama galaz i ten sam skutek, a Ty nie umiesz wskazac
  zmiany kodu, po ktorej padlby tylko usuwany. Zgadza sie -> usun test (gdy ma tez asercje zachowania: sama zbedna asercje), uruchom
  zostajacy, wpisz do commita powod, a przy powtorce plik i nazwe testu, ktory zostaje -> odznacz. Nie zgadza sie -> test zostaje,
  odznacz z dopiskiem, co tylko on sprawdza. Dwoch testow wskazujacych na siebie nawzajem nie usuwasz obu.
- Typ E2E (weryfikacja E2E): napraw przyczyne (takze: NAPISZ brakujacy seed <flow>-seed.sql w katalogu \`e2e.katalogSeedow\` z .claude/stack/profil.json wg IU,
  gdy finding mowi "brak seeda") -> re-uruchom scenariusz narzedziem jazdy wg .claude/stack/fix-e2e.md, sekcja
  „Ponowne odegranie scenariusza” (przed odegraniem zaaplikuj seed flow przez psql na "$SUPABASE_E2E_DB_URL" i przeczytaj obejscia
  przeszkod srodowiska: \`node .claude/scripts/e2e/e2e.mjs przeszkody --zadanie ${sciezka}\`) -> odznacz
  DOPIERO po PASS (nie na "naprawilem kod"). Zrodlowy checkbox identyfikuj TOLERANCYJNIE: NAJPIERW po
  identyfikatorze flow (pierwszy backtick w linii = ten z linii "checkbox:" opisu findingu), FALLBACK po tresci
  po normalizacji (bez markera, bez suffixow) dla linii bez identyfikatora — nie po literalnym "[E2E]".
  JEDEN FLOW = WIELE LINII: po PASS odznacz KAZDA
  niezaznaczona linie "Test:/Weryfikacja: … [E2E]" tej fazy wskazujaca ten sam flow (nie tylko te z "checkbox:"),
  usun z nich suffix "(SKIP — …)"/"(FAIL: …)" i odhacz/usun odpowiadajace kopie "Operator: …"
  w "## Operator checklist faza ${numerFazy}". Po PASS odznacz TAKZE zrodlowy checkbox tej fazy
  w ${sciezka}/*-zadania.md — "- [ ] Test: [E2E] ..." lub "- [ ] Weryfikacja: [E2E] ..." — nie tylko pozycje
  w "Do poprawy". Po fix NIE ma re-review, wiec nikt inny go nie odznaczy, a completion-gate
  (grep niezaznaczonych [E2E]) zatrzymalby run mimo realnego PASS.
  ${srodowiskoE2E === 'gotowe'
    ? `Finding "serwer aplikacji padl" (kod fazy polozyl serwer): po probie naprawy — takze gdy naprawa sie nie udala — uruchom
  serwer od nowa: \`node .claude/scripts/e2e/e2e.mjs start --zadanie ${sciezka}\` (Bash z timeout 600000, jedno wywolanie).
  Status "gotowe" -> odegraj scenariusz i zwroc serwerE2e: "dziala". Inny status -> przenies scenariusze tej fazy na reczne
  poleceniem nizej z przyczyna srodowisko i zwroc serwerE2e: "martwy" (orkiestrator puszcza faze bez przegladarki, nastepna zaczyna od restartu).
  Bez findingu "serwer aplikacji padl" zwroc serwerE2e: "nie-dotyczy".
  Ponowne odegranie niewykonalne nie z winy kodu (aplikacja nie odpowiada, limit uslugi zewnetrznej, popup OAuth) ->`
    : `SRODOWISKO E2E NIEDOSTEPNE W TYM RUNIE (${srodowiskoE2E}): przyczyne napraw (kod, seed), ale scenariusza nie odgrywaj ->`}
  przenies flow do recznego sprawdzenia: \`node .claude/scripts/e2e/e2e.mjs manual --zadanie ${sciezka} --faza ${numerFazy} --flow <identyfikator> --przyczyna <srodowisko|limit-zewnetrzny|harness> --powod "<co naprawiles i dlaczego recznie>"\`
  (identyfikator = pierwszy backtick linii "checkbox:" findingu). Odznacz pozycje w "Do poprawy"; nie licz jej w nierozwiazaneP2.

FINDING WIZUALNY (rozjazd z makieta: opis wskazuje ekran makiety, np. „z makiety <ekran>” albo visual-diff/<ekran>-figma.png):
wyglad docelowy bierzesz z opisu ekranu w planie tego zadania. Katalog makiet = katalog pliku z linii SPEC.md planu zadania
(\`grep -m1 'SPEC.md' ${sciezka}/*-plan.md\`); opis ekranu = \`<katalog>/ekrany/<ekran>.md\` (wymiary, odstepy, kolory, tokeny,
teksty), a bez tego pliku — sekcja ekranu w \`<katalog>/SPEC.md\` (\`grep -n '<ekran>'\`, potem \`sed -n\`). PNG makiety i zrzutu
podajesz w raporcie tylko jako sciezke i nie otwierasz ich narzedziem Read: obraz zostaje w kontekscie kazdej kolejnej tury
(rzad 1–3 tys. tokenow na obraz), a opis ekranu ma te same wymiary i teksty. Poprawke sprawdzasz w aplikacji bez zrzutu
wg .claude/stack/fix-e2e.md, sekcja „Sprawdzenie poprawki wizualnej” (elementy, teksty, wymiary, kolory).

${przegladSzerokosci}ZAKAZ TEST-WEAKENINGU (twardy): NIE oslabiaj asercji zachowania, zeby test przeszedl — napraw IMPLEMENTACJE. Mozesz testy
DODAWAC. Oslabienie/usuniecie asercji = niedopuszczalne poza lista nizej; walidacja koncowa audytuje git diff testow fixa i zglosi kazda taka zmiane.
Dozwolone, z uzasadnieniem w commicie: atrape odtwarzajaca sekwencje wywolan przepisujesz, gdy finding wymaga zmiany tej sekwencji
(aa-exam: P2 zostal nienaprawiony, bo atrapa znala dokladne 4 zapytania); test opisujacy zachowanie, ktore finding kaze zmienic;
zielony test, ktorego usuniecia zada finding typu TEST, po sprawdzeniu z punktu „Test do usuniecia”. Czerwonego testu nie usuwasz.

GRANICE PLANU: finding, ktorego naprawa przekracza sekcje „Granice zakresu” planu, dodaje zaleznosc albo runner (npm install),
wlacza platna funkcje dostawcy albo zmienia zachowanie dla uzytkownika w sposob, ktorego nie ma w planie, NIE jest do automatycznej naprawy: zostaw kod, wpisz do nienaprawione[]
z prefiksem "OPERATOR: <plik:linia> — <co trzeba rozstrzygnac>". Do known-issues jej nie dopisujesz i nie liczysz jej w nierozwiazaneP2:
orkiestrator zapisuje ja w sekcji "## Decyzje operatora" pliku known-issues, skad czyta ja operator. Zmiany bez findingu kontrola diffu cofa,
wiec ich nie dokladaj (aa-exam: oslabiony limit magic-linkow, usuniete zdarzenie Sentry).
Platna funkcja dostawcy = funkcja zewnetrznej uslugi niedostepna w planie darmowym, platna od uzycia albo wymagajaca wyzszego planu
(np. transformacje obrazow Supabase), ktorej nie ma ani w planie zadania, ani w kodzie sprzed zadania; uzycie dodane w tym zadaniu nie jest
zgoda operatora. Zwykle uzycie uslugi, ktora projekt juz ma (tabela, plik w Storage, Edge Function, kolejny mail), nia nie jest.
Nie wiesz, czy funkcja jest platna: traktujesz ja jak platna.
Opis takiej pozycji podaje, co podnosi rachunek, i rozwiazanie bez oplaty, jezeli istnieje.
Dla każdego findingu, którego opis zaczyna się od „uwaga U”, a którego nie naprawiłeś (także gdy zapisujesz go w known-issues jako nierozwiązane P2), dodaj wpis w \`nienaprawione\` z tym prefiksem i numerem (także po prefiksie OPERATOR:), bo po nim orkiestrator rozlicza uwagę.
Adnotacja w nawiasie kwadratowym przed „uwaga U” niczego tu nie zmienia. Finding zamkniety bez zmiany kodu (nieaktualny) albo przeniesiony na reczne
poleceniem e2e.mjs manual nie dostaje wpisu; przy dwoch identyfikatorach na poczatku opisu wpis ma oba.
Komendy walidacji, ktorych nie da sie uruchomic przez srodowisko agenta (sandbox blokuje Dockera albo port, brak uslugi), to nie FAIL:
zwroc walidacja "NIE-URUCHOMIONO" z walidacjaPrzyczyna (co zablokowalo, ktore komendy zostaly), zacommituj zmiany jak zwykle. FAIL oznacza, ze kod albo test padl.

${blokZwinieciaDoPoprawy(sciezka, numerFazy)}

Kolejnosc: KOD -> TEST -> E2E. Po naprawach: pelna walidacja (typecheck, test —
komendy z package.json; build — krok build wg .claude/stack/walidacja.md), commit \`fix(${sciezka.split('/').pop()}): poprawki po review fazy ${numerFazy}\` (temat dokladnie taki — walidacja koncowa po nim rozpoznaje commity fixa),
staguj tylko zmienione pliki.
${BLOK_STEMPLA}
${BLOK_DLUGIE_KOMENDY}

GUARD PLIKOW BINARNYCH (po naprawach i commicie, ZANIM zwrocisz wynik — obowiazkowy):
zakres = commity fix tej fazy, ktore wlasnie utworzyles (te same, ktore raportujesz w commity[];
znajdziesz je tak jak walidacja koncowa: \`git log --oneline --grep="^fix("\`) —
uruchom \`git diff --numstat <pierwszy-commit-fixa>^..HEAD\`; gdy nic nie zacommitowales: \`git diff --numstat HEAD\`.
Plik, ktory git widzi jako binarny, ma w numstat "-" zamiast liczb dodanych/usunietych linii.
Do plikiBinarne[] wpisz KAZDY taki plik POZA legalnymi binariami (.png .jpg .jpeg .gif .webp .avif
.ico .bmp, .woff .woff2 .ttf .otf, .pdf .zip .gz .mp4 .mp3, bun.lockb) — plik zrodlowy lub tekstowy
na tej liscie to AWARIA pipeline'u, nie znalezisko.
POWOD: regex albo string z SUROWYMI bajtami sterujacymi (literalne U+0000, U+001F, U+007F) zamiast sekwencji
ucieczki \\x00-\\x1f\\x7f-\\x9f robi z pliku zrodlowego plik binarny, a kazdy kolejny agent rozlacza sie
przy jego Read (APIError) — run staje. Zapisujac regexy/stringi z bajtami sterujacymi
uzywaj WYLACZNIE sekwencji ucieczki.
NIE probuj naprawiac takiego pliku w tym przebiegu — jego Read zabije rowniez CIEBIE. Zwroc go na liscie.
Gdy nic nie znalazles, zwroc pusta liste (pole jest obowiazkowe: brak listy = orkiestrator nie wie, czy sprawdziles).

KNOWN-ISSUES (graceful — bez osobnego agenta): jesli ZOSTAJA P2 ktorych NIE udalo sie naprawic
(a zero nierozwiazanych P1), zapisz je do ${sciezka}/known-issues.md. Dedup: jesli sekcja
"## Faza ${numerFazy}" juz istnieje — ZASTAP jej cala tresc (od naglowka do nastepnego "## " lub konca pliku),
NIE dopisuj duplikatu. Format: "## Faza ${numerFazy}\\nPozostaje N problemow P2 po fixie. Review: review-faza-${numerFazy}.md\\n- 🟠 [P2] plik — opis".
Po zapisie upewnij sie ze jest DOKLADNIE jeden naglowek "## Faza ${numerFazy}".
Jesli nierozwiazany P2 jest typu E2E: w KAZDEJ zrodlowej linii "- [ ] Test: [E2E] ..." / "- [ ] Weryfikacja: [E2E] ..."
tej fazy wskazujacej ten flow ZASTAP istniejacy suffix "(SKIP — …)"/"(FAIL: …)" (jesli jest) JEDNYM nowym
" (FAIL: <skrot bledu z przebiegu> — known-issues faza ${numerFazy})" — na linii ma byc dokladnie jeden suffix; NIE odznaczaj jej.
Completion-gate rozroznia po tym suffixie "przebiegl i padl na defekcie" od "nigdy nie uruchomiony"; bez
niego operator dostalby falszywa instrukcje "odpal lub zmien na [Manual]" dla znanego defektu.

Dzialaj autonomicznie, nie pytaj usera. Zwroc obiekt FixResult — KRYTYCZNE pola (orkiestrator gate'uje
z nich, bez re-review): nierozwiazaneP1 (P1 ktorych NIE zamknales -> orkiestrator zrobi STOP),
nierozwiazaneP2 (P2 przeniesione do known-issues), walidacja (PASS/FAIL pelnej walidacji),
plikiBinarne (pliki zrodlowe, ktore przestaly byc tekstem -> orkiestrator zrobi STOP).`
}

// ── Kontrola diffu naprawczego (P8: listy K-1…K-7 katalogu A) ─────────────
// Po fixie nie ma re-review, wiec commity fixa oglada jeden agent kontroli. Dawna kontrola (regresje + nowe bramki)
// zlapala 0 z 30 defektow urodzonych w fixie (test review), pre-skan haiku dal 199 trafien bez defektu, a verify-fix
// sprawdzal sama deklaracje naprawy P1. Listy K daja polecenie per klasa defektu, K-6 zastepuje verify-fix (test P1
// pada na kodzie sprzed poprawki), bramki P6 biegna na plikach fixa (w tym niezmiennosc migracji). Pole kazdej listy
// jest wymagane: pusta lista ma wpis, czego i czym szukano.

const WYNIK_LISTY_KONTROLI = {
  type: 'object',
  additionalProperties: false,
  properties: {
    sprawdzono: { type: 'string', description: 'co i jaka komenda sprawdzono — takze przy zerze pozycji albo gdy warunek listy nie zachodzi' },
    pozycje: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          plik: { type: 'string', description: 'plik:linia' },
          opis: { type: 'string', description: 'co commity fixa zmienily albo pominely i co poprawic' },
        },
        required: ['plik', 'opis'],
      },
    },
  },
  required: ['sprawdzono', 'pozycje'],
}

// K-6: agent podaje wyniki testow P1 i P2 osi poprawnosci i bezpieczenstwa (punkt 4), pozycje liczy JS (pozycjeKontroliFixa).
const WYNIK_K6 = {
  type: 'object',
  additionalProperties: false,
  properties: {
    sprawdzono: WYNIK_LISTY_KONTROLI.properties.sprawdzono,
    testy: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          nr: { type: 'integer', description: 'nr findingu z listy K-6, przepisany bez zmian' },
          finding: { type: 'string', description: 'plik:linia findingu P1 albo P2' },
          waga: { type: 'string', enum: ['P1', 'P2'], description: 'waga findingu z listy K-6' },
          test: { type: ['string', 'null'], description: 'plik testu dodanego przez fix dla tego findingu; null = fix nie dodal testu' },
          czerwonyPrzedPoprawka: { type: 'boolean', description: 'true = test pada na rodzicu najstarszego commita fixa' },
        },
        required: ['nr', 'finding', 'waga', 'test', 'czerwonyPrzedPoprawka'],
      },
    },
  },
  required: ['sprawdzono', 'testy'],
}

const KONTROLA_FIXA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    listy: {
      type: 'object',
      additionalProperties: false,
      properties: {
        'K-1': WYNIK_LISTY_KONTROLI, 'K-2': WYNIK_LISTY_KONTROLI, 'K-3': WYNIK_LISTY_KONTROLI, 'K-4': WYNIK_LISTY_KONTROLI,
        'K-5': WYNIK_LISTY_KONTROLI, 'K-6': WYNIK_K6, 'K-7': WYNIK_LISTY_KONTROLI,
      },
      required: ['K-1', 'K-2', 'K-3', 'K-4', 'K-5', 'K-6', 'K-7'],
    },
    bramki: WYNIK_LISTY_KONTROLI,
  },
  required: ['listy', 'bramki'],
}

// Zakres diffu fixa podany wprost z FixResult.commity — bez tego agent szukal "pierwszego commita fixa tej fazy"
// grepem po calej historii zadania (pre-skan: mediana 20 wywolan narzedzi na jeden diff). Gdy fix nie podal hashy,
// zostaje grep po komunikacie commita fixa tej fazy.
// `pliki` (tura poprawkowa, P20 A9): diff tylko plikow z pozycji kontroli zamiast pelnego diffu fixa — w etapie 3 vibersi
// pelny `git diff` to 51% wejscia agenta fix:poprawka (50k zn).
function zakresFixa(numerFazy, commity, pliki = []) {
  const hashe = (Array.isArray(commity) ? commity : [])
    .map((c) => String(c).trim().split(/\s+/)[0])
    .filter((h) => /^[0-9a-f]{7,40}$/i.test(h))
  const odKogo = hashe.length ? '<najstarszy>' : '<pierwszy-commit-fixa>'
  const diff = pliki.length
    ? `Diff do poprawek (tylko pliki z pozycji): \`git diff ${odKogo}^ -- ${pliki.map((p) => `'${p}'`).join(' ')}\`. Pelnego diffu fixa nie czytasz; plik spoza tej listy czytasz zakresami, gdy pozycja tego wymaga.`
    : `Diff fixa: \`git diff ${odKogo}^..HEAD\`.`
  return hashe.length
    ? `Zakres: commity fixa tej fazy (z raportu agenta fixa): ${hashe.join(' ')}.
Najstarszy: ostatni wiersz \`git log --no-walk --format=%h ${hashe.join(' ')}\`. ${diff}`
    : `Zakres: \`git log --oneline --grep="^fix("\` -> pierwszy commit fixa fazy ${numerFazy} (komunikat konczy sie "fazy ${numerFazy}"); ten commit jest najstarszym commitem fixa.
${diff}`
}

// Sciezki plikow z pozycji kontroli fixa ("plik:linia" -> plik), bez duplikatow. Polecenie git dostaje je w apostrofach,
// wiec `[id]`, `(grupa)` i `$id` z tras Next/TanStack przechodza; wpis z odstepem, apostrofem albo znakiem sterujacym
// i "?" pomijany.
function plikiPozycji(pozycje) {
  const sciezki = (Array.isArray(pozycje) ? pozycje : []).map((p) => String((p && p.plik) || '').replace(/:\d.*$/, '').trim())
  return [...new Set(sciezki.filter((s) => /^[^\s'"`\\?]+$/.test(s) && !/[\p{Cc}]/u.test(s) && !s.startsWith('-')))]
}

// Naprawy, ktore musza miec test czerwony przed poprawka, z numerem `nr` z listy fixa. Bez zmiany w kodzie nie ma czego testowac, wiec
// wypadaja findingi zostawione otwarte (operator, P2 do known-issues) i zamkniete bez zmiany (nieaktualne, przeniesione na reczne).
function naprawyZTestem(findingi, fix) {
  const bezZmiany = new Set([...(fix.zostaly || []), ...(fix.zamknieteBezZmiany || [])])
  const wymienia = (tekst, plik) => {
    const i = tekst.indexOf(plik)
    return i >= 0 && !/\d/.test(tekst[i + plik.length] || '') // `a.ts:1` to nie `a.ts:14`
  }
  const nienaprawione = (fix.nienaprawione || []).map(String)
  return (findingi || []).map((f, i) => ({ nr: i + 1, ...f }))
    .filter((f) => wymagaTestuPrzedPoprawka(f) && !bezZmiany.has(f.nr) && !nienaprawione.some((x) => wymienia(x, f.plik)))
}

// Pozycje do tury poprawkowej z wyniku fix:kontrola: pozycje list K-1…K-7 i bramek ze zrodlem. K-6 liczy JS z testow P1:
// test brakujacy albo zielony na kodzie sprzed poprawki nie odtwarza defektu (zastepuje dawny verify-fix).
// `naprawy` (naprawyZTestem) rozliczamy po numerze: naprawa, o ktorej kontrola nic nie napisala, to pozycja, bo pusta lista znaczyla dotad
// „wszystko w porzadku” (ocena zewnetrzna 1.01.2027, A4), a wpis o findingu bez naprawy odpada. Kontrola null = brak danych, faza idzie dalej.
function pozycjeKontroliFixa(kontrola, naprawy = null) {
  if (!kontrola) return []
  const listy = kontrola.listy || {}
  const zList = Object.keys(listy).sort().flatMap((id) => {
    if (id !== 'K-6') return (listy[id].pozycje || []).map((p) => ({ zrodlo: id, plik: p.plik, opis: p.opis }))
    return (listy[id].testy || []).filter((t) => t.czerwonyPrzedPoprawka !== true && (!naprawy || naprawy.some((f) => f.nr === t.nr))).map((t) => {
      const waga = t.waga === 'P2' ? 'P2' : 'P1'
      return {
        zrodlo: 'K-6',
        plik: t.finding,
        opis: t.test
          ? `test ${t.test} przechodzi na kodzie sprzed poprawki — nie odtwarza defektu ${waga}; popraw test tak, zeby padal przed poprawka`
          : `naprawa ${waga} bez testu — dopisz test, ktory pada na kodzie sprzed poprawki`,
      }
    })
  })
  const opisane = new Set(((listy['K-6'] && listy['K-6'].testy) || []).map((t) => t.nr))
  const bezWyniku = (naprawy || []).filter((f) => !opisane.has(f.nr)).map((f) => ({
    zrodlo: 'K-6',
    plik: f.plik,
    opis: `naprawa ${f.severity} bez wyniku kontroli testu — wskaz albo dopisz test, ktory pada na kodzie sprzed poprawki; gdy testu nie da sie napisac, wpisz powod do nienaprawione`,
  }))
  const zBramek = ((kontrola.bramki && kontrola.bramki.pozycje) || []).map((p) => ({ zrodlo: 'bramki', plik: p.plik, opis: p.opis }))
  return [...zList, ...bezWyniku, ...zBramek]
}

// Lista wdrozen 2026-12-21 (kontrola naprawy): z 424 pozycji kontroli fixa 227 to K-4 i K-5, czyli stare nazwy, komentarze
// i opisy. Tura poprawek z samymi opisami (K-5 oraz stara nazwa w pliku dokumentacji) idzie na niskim eforcie; stara nazwa
// w kodzie moze zmieniac zachowanie, wiec zostaje przy wysokim.
const PLIK_DOKUMENTACJI = /\.mdx?(?::\d+)?$/i
function tylkoOpisy(pozycje) {
  return pozycje.length > 0 && pozycje.every((p) => p.zrodlo === 'K-5' || (p.zrodlo === 'K-4' && PLIK_DOKUMENTACJI.test(String(p.plik).trim())))
}

// Punkt 4: ile napraw z listy K-6 ma test czerwony przed poprawka, osobno P1 i P2 — do raportu fazy, podsumowania zadania
// i telemetrii. Wymagane = findingi z listy K-6 (P1 i P2 osi poprawnosci i bezpieczenstwa); kontrola null = brak danych.
function testyPrzedPoprawka(findingi, kontrola) {
  const wymagane = (findingi || []).filter(wymagaTestuPrzedPoprawka)
  const testy = (kontrola && kontrola.listy && kontrola.listy['K-6'] && kontrola.listy['K-6'].testy) || null
  const licz = (waga) => ({
    wymagane: wymagane.filter((f) => f.severity === waga).length,
    zTestem: testy ? testy.filter((t) => (t.waga === 'P2' ? 'P2' : 'P1') === waga && t.czerwonyPrzedPoprawka === true).length : null,
  })
  return { p1: licz('P1'), p2: licz('P2') }
}

// Druga naprawa fazy nie gubi liczb pierwszej. Po nowym review (walidacja koncowa cofnela faze) findingi sa inne, wiec liczby sie dodaja.
// Fix wznowiony po STOP-ie ma te same findingi, a jego kontrola moze nie widziec testow z przerwanego podejscia: zostaje wieksza liczba.
function polaczTestyPrzed(poprzednie, nowe, noweFindingi) {
  if (!poprzednie) return nowe
  const waga = (a, b) => ({
    wymagane: noweFindingi ? a.wymagane + b.wymagane : Math.max(a.wymagane, b.wymagane),
    zTestem: a.zTestem === null && b.zTestem === null ? null : noweFindingi ? (a.zTestem || 0) + (b.zTestem || 0) : Math.max(a.zTestem || 0, b.zTestem || 0),
  })
  return { p1: waga(poprzednie.p1, nowe.p1), p2: waga(poprzednie.p2, nowe.p2) }
}

function kontrolaFixaPrompt(sciezka, numerFazy, commity, findingi, zastrzezone = [], blizniaki = [], naprawy = null) {
  const zNumerem = findingi.map((f, i) => ({ nr: i + 1, ...f }))
  const doK6 = (naprawy || zNumerem.filter(wymagaTestuPrzedPoprawka)).map((f) => `nr ${f.nr}: ${f.plik} (${f.severity})`)
  const worktree = `/tmp/kontrola-fixa-faza-${numerFazy}`
  const plikBramek = `/tmp/bramki-fix-${String(sciezka).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}-faza-${numerFazy}.json`
  return `Kontrola commitow fixa fazy ${numerFazy} (zadanie: ${sciezka}). Po fixie nie ma re-review: oceniasz to, co commity
fixa zmienily albo pominely, wg list K-1…K-7 i bramek mechanicznych. Kodu nie poprawiasz — pozycje z wyniku dostaje
jedna tura poprawek.

${zakresFixa(numerFazy, commity)}

Findingi, ktore fix naprawial (lista orkiestratora):
${JSON.stringify(zNumerem, null, 2)}
${zastrzezone.length ? `
ZASTRZEZONE DLA OPERATORA (fix celowo tego nie ruszyl; to nie sa pozycje do poprawy, nawet gdy ryzyko jest realne, opisz je tylko w sprawdzono):
${JSON.stringify(zastrzezone, null, 2)}
` : ''}${blizniaki.length ? `
TEN SAM DEFEKT W INNYCH MIEJSCACH (raport fixa; fix mial zlecone szukanie w plikach zadania):
${JSON.stringify(blizniaki, null, 2)}
Dla kazdego miejsca z \`poprawione\` obejrzyj kod sprzed fixa (\`git show <najstarszy>^:<plik>\`): defekt tam byl = zmiana dozwolona i nie jest
pozycja K-1 ani K-7; defektu nie bylo = pozycja K-7 do cofniecia. Powtorz szukanie z \`wzorzec\` w plikach kodu zadania: miejsce z tym
samym defektem, ktorego fix nie poprawil ani nie wymienil, to pozycja K-3 z numerem findingu w opisie.
` : findingi.some((f) => f.typ === 'KOD') ? `
TEN SAM DEFEKT W INNYCH MIEJSCACH (fix nie podal, czy go szukal): dla kazdego findingu typu KOD szukasz Ty, w plikach kodu zmienionych
przez zadanie (\`git diff --name-only $(git merge-base HEAD origin/main 2>/dev/null || git merge-base HEAD main) -- ':!docs' ':!.claude'\`).
Miejsce z tym samym defektem, ktory w kodzie potwierdziles, to pozycja K-3 z numerem findingu w opisie.
` : ''}
Wynik kazdej listy ma pole sprawdzono: co i jaka komenda sprawdziles, takze przy zerze pozycji i gdy warunek listy
nie zachodzi. Pozycja = {plik: "plik:linia", opis: co commity fixa zmienily albo pominely i co poprawic}. Problemy kodu
sprzed fixa nie sa pozycjami — ocenialo je review fazy.

K-1 (regresja, zmiana kontraktu): dla kazdej zmienionej linii commitow fixa wypisz zachowanie przed i po oraz finding,
ktory tego wymagal. Zmiana zachowania bez findingu (nowe pole odpowiedzi, dolozony sygnal, zmieniony kontrakt) to pozycja.
K-2 (gdy diff fixa dodaje albo zmienia bramke walidacyjna: wyrazenie regularne, allowlista, limit rozmiaru, porownanie
originu, sprawdzenie roli, parsowanie wejscia): dla kazdej bramki wypisz trzy konkretne wejscia obejscia i test odmowy,
czyli test, ze zle wejscie zostaje odrzucone. Bramka bez testu odmowy to pozycja z wejsciami obejscia w opisie.
K-3 (defekt urodzony w fixie): wykonaj na diffie fixa piec list correctness; kazdy defekt to pozycja.
  L-COR-1: kazda operacja zmieniajaca stan (zapis do bazy, wywolanie z efektem, wysylka) ze wszystkimi drogami do niej
  (handler, trasa, retry, job, inny modul) i plikiem:linia bramki na kazdej drodze. Droga bez bramki, ktora maja inne
  drogi do tej operacji, to defekt.
  L-COR-2: dla kazdego await w sciezce zapisu: co widzi uzytkownik przy odrzuceniu obietnicy i jaki stan zostaje zapisany
  czesciowo. Odpowiedz "nic", "wyjatek bez obslugi" albo "stan rozjechany" to defekt.
  L-COR-3 (gdy diff fixa ma await): kazda wartosc odczytana przed await i uzyta po nim oraz kazdy sygnal zatrzymania
  petli lub ponowien, z informacja, czy po await jest porownanie numeru generacji albo AbortSignal. Uzycie bez porownania
  i petla ponowien bez sufitu to defekt.
  L-COR-4: kazdy useEffect, subskrypcja, timer, listener, jednorazowy znacznik (ref "juz zrobione") i stan wyliczany
  z propsow, ktore fix dodal albo zmienil: cleanup, skutek podwojnego wywolania w StrictMode, chwila zdjecia znacznika
  i zrodlo prawdy stanu wyliczanego. Brak cleanupu, znacznik zdejmowany za wczesnie albo za pozno i kopia stanu, ktora
  rozjezdza sie ze zrodlem, to defekt.
  L-COR-5: kazda galaz bledu, ktora fix dodal albo zmienil (catch, wynik odmowy, komunikat bledu, stan po nieudanym zapisie):
  droga, ktora do niej prowadzi, i co widzi uzytkownik w kazdym stanie widoku po bledzie (pusta lista, inny uklad, wznowienie).
  Galaz nieosiagalna, komunikat, ktory w ktoryms stanie sie nie renderuje, i blad znikajacy bez sladu to defekt.
K-4 (gdy fix zmienil albo usunal nazwe: funkcja, stala, pole, trasa, klucz tekstu): dla kazdej starej nazwy uruchom
\`git grep -n '<stara nazwa>'\` w calym repo, w tym docs/ i CLAUDE.md. Trafienie poza diffem fixa to pozycja.
K-5: dla kazdej funkcji i bloku zmienionego przez fix wypisz komentarz, JSDoc i akapit dokumentacji, ktory go opisuje,
z ocena zgodnosci. Opis niezgodny z kodem po fixie to pozycja.
K-6 (P1 oraz P2 osi ${OSI_TESTU_PRZED_POPRAWKA.join(' i ')} naprawiane przez fix: ${doK6.length ? doK6.join(', ') : 'brak — zwroc testy: [] i wpisz to w sprawdzono'}):
dla kazdego findingu z tej listy wskaz test dodany przez fix i uruchom go na rodzicu najstarszego commita fixa. Worktree: \`git worktree add --detach ${worktree} <najstarszy>^\`
(gdy katalog zostal z poprzedniego przebiegu, najpierw \`git worktree remove --force ${worktree}\`), skopiuj do niego plik testu
z HEAD, dowiaz zaleznosci (\`ln -s "$(git rev-parse --show-toplevel)/node_modules" ${worktree}/node_modules\`, w monorepo takze
node_modules pakietu z testem; Windows: \`ln -s\` kopiuje caly katalog, wiec worktree zakladasz w
.git/kontrola-fixa-faza-${numerFazy} zamiast w /tmp i nic nie dowiazujesz, node znajdzie node_modules repo), uruchom sam ten plik testu komenda testow z package.json, na koniec
\`git worktree remove --force ${worktree}\`. Kazdy numer z tej listy ma wlasny wpis, takze bez testu. Wpis: {nr: numer findingu z listy, finding: plik:linia findingu, waga: P1 albo P2 z listy, test: plik testu albo null,
czerwonyPrzedPoprawka: czy test padl na kodzie sprzed poprawki}. Czy wpis jest pozycja, liczy orkiestrator.
K-7: wypisz pliki commitow fixa, ktorych nie wskazuje zaden finding z listy ani test do niego. Zmiana w takim pliku to
pozycja do cofniecia. Pliki w ${sciezka}/ pomin: checkboxy, zwiniecie "Do poprawy" i known-issues to ksiegowosc zlecona fixowi.
Pomin plik wymieniony w \`poprawione\` bloku TEN SAM DEFEKT, gdy defekt w nim byl. Pomin tez plik, w ktorym fix zmienil tylko odwolania do nazwy zmienionej przez fix albo opis kodu zmienionego przez fix
(fix robi to sam wg list K-4 i K-5). Kazda inna zmiana w takim pliku zostaje pozycja.

Bramki mechaniczne na plikach fixa (drzewo robocze = stan po fixie):
\`node .claude/scripts/bramki/bramki.mjs --baza <najstarszy>^ --faza ${Number(numerFazy) || 0} > ${plikBramek}\`, potem Read ${plikBramek}
(Windows: Read dostaje sciezke z \`cygpath -m ${plikBramek}\`). Bramki moga trwac ponad 10 minut (sam Stryker do 15), wiec ida w tle
wedlug reguly tla z bloku DLUGIE KOMENDY; plik czytasz dopiero po linii KONIEC KOD=<kod>.
Kazde trafienie bramki ze statusem porazka to pozycja w bramki.pozycje, opis "<bramka>: <regula> — <opis>" (migracje
i migracjeSuma = edycja wypchnietej migracji; akceptacja = fix zmienil zatwierdzony test akceptacyjny albo plan, albo test
akceptacyjny fazy przestal przechodzic). Status blad, brak i pominieta wpisz w bramki.sprawdzono; ostrzezenia
eslint oraz trafienia strykera i bramki kopie pomijasz.
Trafienia bramki testyUsuniete sprawdzasz mimo statusu ok: usuniecie testu ma w commicie fixa powod z regul kodu (sekcja Testowanie),
a przy powtorce plik i nazwe testu, ktory zostaje. Otworz ten test w HEAD: ma istniec, biec w zwyklym zestawie i sprawdzac te sama
galaz i ten sam skutek. Usuniecie bez powodu albo bez takiego testu to pozycja "testyUsuniete: przywroc „<nazwa>”".

Repo zostaje bez zmian: piszesz jedynie worktree K-6 i plik wyniku bramek w /tmp, nie commitujesz.
${BLOK_DLUGIE_KOMENDY}`
}

function fixPoprawkaPrompt(sciezka, numerFazy, pozycje, commity) {
  return `Jestes czescia pipeline'u dev-autopilot. To JEDYNA tura poprawek po kontroli commita fix fazy ${numerFazy}.
Kontrola diffu naprawczego znalazla ponizsze pozycje — to rzeczy, ktore wprowadzil albo pominal
sam fix, nie nowe findingi z review.

Folder zadania: ${sciezka}
${zakresFixa(numerFazy, commity, plikiPozycji(pozycje))}

DO POPRAWY (lista autorytatywna):
${JSON.stringify(pozycje, null, 2)}

Zasady wg pola zrodlo:
- K-1, K-3: cofnij zmiane zachowania, o ktora nie prosil zaden finding, albo napraw defekt wprowadzony przez fix. K-3 z numerem
  findingu w opisie = to samo miejsce bledu pominiete przez fix: napraw je tak jak tamten finding, z testem.
- K-2: dopisz test odmowy w istniejacym tescie tej bramki — wejscia obejscia z opisu jako wiersze jednej tabeli przypadkow;
  test sprawdza, ze bramka odrzuca zle wejscie.
- K-4: zaktualizuj odwolania do starej nazwy wskazane w opisie (kod, docs/, CLAUDE.md).
- K-5: popraw komentarz, JSDoc albo akapit dokumentacji, zeby opisywal kod po fixie.
- K-6: test P1 albo P2 ma padac na kodzie sprzed poprawki — dopisz brakujacy test albo przerob test dodany przez fix,
  zeby odtwarzal defekt.
- K-7: cofnij zmiane w pliku, ktorego nie wskazuje zaden finding (\`git diff <najstarszy commit fixa>^ -- <plik>\`).
- bramki: trafienie testyUsuniete = przywroc test z rodzica najstarszego commita fixa. Pozostale: napraw trafienie w kodzie wg reguly; edycja wypchnietej migracji = przywroc plik z rodzica najstarszego
  commita fixa, a zmiane schematu zapisz nowa migracja. Reguly nie wylaczasz (eslint-disable, zmiana konfiguracji).
  Trafienie polskieZnaki poprawiasz w tekscie. Gdy tekst plan podaje doslownie w tej pisowni, jest nazwa wlasna albo czyta go kod,
  baza lub przegladarka (trasa, kolumna, identyfikator, nazwa pliku): zostawiasz go, dopisujesz dokladny tekst do listy
  \`polskieZnakiWyjatki\` w \`.claude/projekt.json\` i zwracasz w nienaprawione[] z prefiksem "OPERATOR: " i powodem wyjatku.
Testow sprzed fixa nie oslabiasz i nie zmieniasz, zeby przeszly (reguly kodu, sekcja Testowanie).
Pozycja, ktorej zamkniecie zmienia zachowanie dla uzytkownika spoza planu, wlacza platna funkcje dostawcy albo przekracza „Granice zakresu”, zostaje niezrobiona:
wpis w nienaprawione[] z prefiksem "OPERATOR: " (piszemy_wirale T1: odpinanie Facebooka weszlo tu bez decyzji, w konflikcie z R11).
Platna funkcja dostawcy = funkcja zewnetrznej uslugi niedostepna w planie darmowym, platna od uzycia albo wymagajaca wyzszego planu
(np. transformacje obrazow Supabase), ktorej nie ma ani w planie zadania, ani w kodzie sprzed zadania; uzycie dodane w tym zadaniu nie jest
zgoda operatora. Zwykle uzycie uslugi, ktora projekt juz ma (tabela, plik w Storage, Edge Function, kolejny mail), nia nie jest.
Nie wiesz, czy funkcja jest platna: traktujesz ja jak platna.
Opis takiej pozycji podaje, co podnosi rachunek, i rozwiazanie bez oplaty, jezeli istnieje.
Komendy walidacji, ktorych nie da sie uruchomic przez srodowisko agenta (sandbox blokuje Dockera albo port, brak uslugi), to nie FAIL:
zwroc walidacja "NIE-URUCHOMIONO" z walidacjaPrzyczyna (co zablokowalo, ktore komendy zostaly), zacommituj zmiany jak zwykle. FAIL oznacza, ze kod albo test padl.

Przed commitem \`node .claude/scripts/bramki/formatowanie.mjs --pliki <zmienione pliki po przecinku>\` (projekt bez format:check = status pominieta).
Po poprawkach: pelna walidacja (typecheck, test — komendy z package.json; build — krok build wg .claude/stack/walidacja.md), commit
\`fix(${sciezka.split('/').pop()}): kontrola diffu naprawczego fazy ${numerFazy}\` (temat dokladnie taki) z jawnym pathspec zmienionych plikow
(ZAKAZ \`git add -A\` i \`git add .\`). ${BLOK_STEMPLA}
Gdy ktorejs pozycji NIE da sie zamknac bez ruszania kodu spoza tej
fazy — zostaw ja i opisz w nienaprawione[]; to nie jest bramka blokujaca faze.
BILANS MUSI SIE ZGADZAC: naprawione + liczba wpisow w nienaprawione[] == liczba pozycji z listy. Kazda
pozycja, ktorej nie naprawiles, MA swoj wpis w nienaprawione[] w formacie "<plik:linia> — <jedno zdanie,
co stoi na przeszkodzie>" (np. "rzutowanie na granicy zewnetrznego SDK, dubler klienta Supabase").
Orkiestrator liczy roznice i pozycje bez sladu wypisuje jako ostrzezenie — "PASS" walidacji nie
zastepuje uzasadnienia.
${BLOK_DLUGIE_KOMENDY}

Zwroc {naprawione, pozostaje, walidacja, nierozwiazaneP1: 0, nierozwiazaneP2: 0, plikiBinarne, nienaprawione}.`
}

// Baza galezi zadania w poleceniach: najblizszy wspolny przodek z galezia glowna, zdalna albo lokalna (git merge-base z kilkoma
// refami). Sam lokalny main bywa za GitHubem, gdy czesc zadania scalono w trakcie (dashboard E6), i zakres obejmowal cudze commity.
const BAZA_GALEZI = "$(git merge-base HEAD $(git for-each-ref --format='%(refname)' refs/heads/main refs/heads/master refs/remotes/origin/main refs/remotes/origin/master))"

// Commity fixa zadania po tresci tematu (P19), nie po prefiksie `fix(`: builder nadaje `fix(` takze implementacji (vibersi
// etap-2-poprawki: execute 3184223 „fix(...): licznik wyswietlen…”) i walidacja zglaszala jego zmiany testow jako test-weakening
// fixa. Tematy z polecen fixa (`fixPrompt`) i kontroli diffu naprawczego z nazwa zadania w zakresie (galaz bywa wspolna dla
// zadania i jego poprawek); zakres = galaz od main.
function komendaCommitowFixa(sciezka) {
  const zadanie = sciezka.split('/').pop()
  return `git log --format=%h --fixed-strings --grep="fix(${zadanie}): poprawki po review fazy " --grep="fix(${zadanie}): kontrola diffu naprawczego fazy " "${BAZA_GALEZI}"..HEAD`
}

// Kontrola uwag, ktorych zaden recenzent nie rozliczyl (plan krotszego odbioru, IU-10). Biegnie raz, przed walidacja koncowa.
function kontrolaUwagPrompt(sciezka, uwagi) {
  return `Kontrola nierozliczonych uwag agentow budujacych w zadaniu ${sciezka}, po wszystkich fazach. Uwagi przeszly przez review faz
bez rozstrzygniecia; to ostatnie miejsce, w ktorym ktos je sprawdza, zanim trafia do operatora. Plikow nie zmieniasz.

Zakres zmian zadania: \`git diff --stat "${BAZA_GALEZI}"..HEAD\`.
Zamowienie: plan techniczny z linii "Plan techniczny:" w ${sciezka}/*-plan.md. Otwarte sprawy: ${sciezka}/known-issues.md i ${sciezka}/*-zadania.md.
Wczesniejsze oceny: \`grep -n 'uwaga U' ${sciezka}/review-faza-*.md\` (takze findingi obalone z dowodem).

Uwagi:
${uwagi.map((u) => `- ${u.id} (${u.iu}, ${u.rodzaj === 'do-podjecia' ? 'do podjecia' : 'nastepny krok'}): ${String(u.tresc).replace(/\s*\n\s*/g, ' ')}`).join('\n')}

Dla kazdej uwagi sprawdz kod na HEAD i zwroc jeden wpis:
- zrobiona — praca albo sprawdzenie jest wykonane; dowod = plik:linia.
- nieaktualna — nie ma czego robic; dowod = powod jednym zdaniem. Tak konczy sie uwaga, gdy: kodu juz nie ma; sprawa ma wiersz w sekcji
  "## Decyzje operatora" pliku known-issues.md; jej linia w pliku zadan jest odhaczona albo ma "Operator:", "[Manual]" lub "[E2E]"
  (nieodhaczona linia "Test:" albo "Weryfikacja:" bez znacznika nie trafia do operatora, wiec na niej nie zamykasz); to informacja,
  propozycja porzadkowa albo usterka istniejacego testu (atrapa, data, nazwa), gdy zachowanie jest sprawdzone. Brak testu danych,
  uprawnien albo platnosci i niewykonane sprawdzenie zachowania to otwarta.
- otwarta — praca albo sprawdzenie zostaje, takze gdy usterka jest w known-issues.md jako nierozwiazane P2; dowod = plik:linia miejsca
  (pusty, gdy sprawa nie ma miejsca w kodzie), pytanie = co operator ma rozstrzygnac albo zrobic, jednym zdaniem, bez skrotow z pracy
  agentow. Czynnosc czlowieka (konto, zmienna, retest): pytanie mowi, co i kiedy zrobic. Sprawa mozliwa dopiero po wdrozeniu: pytanie
  zaczyna sie od "Po wdrożeniu: ".
Uwaga z kilkoma sprawami ma jeden wpis: otwarta, gdy zostaje choc jedna, a pytanie dotyczy tylko tych, ktore zostaly.
Uwagi, ktorej nie potrafisz rozstrzygnac, nie zamykasz: wynik otwarta. Zamknieta bez powodu znika bez sladu, a otwarta kosztuje operatora jedno pytanie.`
}

function finalValidationPrompt(sciezka) {
  return `Wykonaj pelna walidacje calego projektu po autopilocie (folder zadania: ${sciezka}).
${BLOK_DLUGIE_KOMENDY}

KROK 1 — odkryj komendy (NIE zgaduj): przeczytaj package.json scripts (typecheck/lint/test/build/check),
wykryj package manager (bun.lockb->bun, pnpm-lock->pnpm, yarn.lock->yarn, package-lock->npm).
Brak skryptu typecheck -> sprobuj tsc --noEmit jesli jest tsconfig.json. Build: krok build wg .claude/stack/walidacja.md,
sekcja „Runner testów i build”. Brak kroku build wg tej sekcji -> ustaw build="n/a".

KROK 2 — uruchom w kolejnosci: typecheck -> lint (jesli jest) -> test (pelny suite, wg BLOKU
DLUGICH KOMEND: timeout 600000; flake infra obsluz wg procedury z bloku, inny padniety test wg KROKU 2a, i DOKONCZ lancuch) -> build.
Test = skrypt \`test\` ORAZ kazdy skrypt \`test:*\` bez \`e2e\` w nazwie (np. \`test:scripts\`, runnery shell) — kazdy osobno,
wynik kazdego w detalu testu (kopia zasady w BLOK_KOMEND_PROJEKTU dev-pr-wf.js).
Zatrzymaj sie dopiero na REALNYM FAIL (flake infra PASS-w-izolacji i test losowy z KROKU 2a nie sa FAIL).

KROK 2a — PADNIETY TEST: ZAWSZE CZY LOSOWO (kazdy test, ktory padl w pelnym biegu na czyms innym niz flake infra):
1. Uruchom sam plik tego testu, kazdy padniety plik osobna komenda. Test pada takze sam: powtorka = "padl", REALNY FAIL, dalszych powtorek
   nie robisz (testy, do ktorych nie doszedles: "nie-sprawdzono").
2. Wszystkie pliki przeszly same: uruchom jeszcze raz caly zestaw, w ktorym padly. Test, ktory pada i w tym biegu: powtorka = "padl", REALNY FAIL,
   takze gdy sam przechodzi, bo psuje go cos innego w zestawie. Test, ktory tym razem przeszedl: powtorka = "przeszedl". Test, ktory padl dopiero w drugim
   biegu, sprawdzasz tylko wedlug punktu 1 (przeszedl sam: "przeszedl"). Trzeciego pelnego biegu nie ma.
3. Test z powtorka "przeszedl" jest losowy: nie jest FAIL, nie trafia do bledy[], a kodu ani testu przez niego nie zmieniasz: test z tego zadania
   naprawia osobny krok po walidacji. Orkiestrator wpisuje go na liste testow niestabilnych.
Kazdy padniety test wpisz do testyPadniete[], takze gdy wynik=PASS. Plik, ktory w ogole sie nie laduje (brak nazwy testu), wpisz z test = "(plik sie nie laduje)";
flake infra, ktory pada tez w izolacji, z powtorka = "padl".

KROK 3 — AUDYT TESTOW PO FIXACH: commity fixa tego zadania wylacznie z \`${komendaCommitowFixa(sciezka)}\`
(tematy fixa i kontroli diffu naprawczego; prefiks \`fix(\` maja tez commity implementacji — te nie sa fixem). Pogrupuj je po fazie (koncowka tematu „fazy N”).
Dla kazdej fazy diff NETTO testow: \`git diff <najstarszy commit fixa fazy>^ <najnowszy commit fixa fazy> -- '*.test.*' '*.spec.*'\` (zmiana cofnieta przez kontrole diffu znika,
aa-exam: fad2ed6 i bc36900 wygladaly jak oslabienie). Szukaj ZMIAN W ISTNIEJACYCH testach. Nowe testy sa OK. Pusta lista commitow = testyZmodyfikowane: [].
Kazda zmiane wpisz do testyZmodyfikowane[] jako "<plik> — asercja: <co oslabiono lub usunieto>" albo "<plik> — atrapa/setup: <co przepisano>" (sygnal do raportu, nie auto-FAIL).
Usuniecia zielonego testu, ktore dopuszczaja reguly kodu (sekcja Testowanie), z powodem w commicie, a przy powtorce z testem, ktory zostaje, nie wpisujesz.

KROK 4 — jesli REALNY FAIL i potrafisz naprawic prosty problem (import, typ) — napraw, commituj (${BLOK_STEMPLA}),
uruchom ponownie; test, ktory po Twojej naprawie przechodzi, dostaje w testyPadniete[] powtorka = "naprawiony". Pola typecheck, lint, testy i build
podaja wynik OSTATNIEGO uruchomienia; FAIL w ktorymkolwiek z nich oznacza wynik=FAIL. Jak nie potrafisz — zapisz liste bledow z lokalizacjami i ustaw wynik=FAIL,
ale NIE KONCZ pracy: kroki 5 i 6 wykonaj ZAWSZE, takze na sciezce FAIL. Krok 5 tylko raportuje,
a krok 6 jest higiena, ktorej pominiecie zostawia operatorowi nieaktualny obraz stanu projektu
dokladnie wtedy, gdy najbardziej go potrzebuje (przy zatrzymanym runie).

KROK 5 — COMPLETION-GATE E2E (krytyczny — chroni przed cichym zamknieciem sprintu z pominietym E2E):
Grepnij zadanie: \`grep -nE '^- \\[ \\].*\\[E2E\\]' ${sciezka}/*-zadania.md | grep -vE 'Operator:|\\[P[123]\\]'\` (brak trafien
= exit 1, to NIE blad; kopie "Operator:" w Operator checklist i pozycje findingow [P1]/[P2]/[P3] w "Do poprawy" nie sa
scenariuszami — liczy sie wylacznie linia zrodlowa Test:/Weryfikacja: w sekcji fazy). Dla kazdego trafienia ustal numer fazy
z najblizszego naglowka "## Faza N" powyzej i wpisz go do e2eFazy[] (unikalne numery) — orkiestrator cofnie
review tych faz do "pending", zeby swiezy run powtorzyl tester zamiast zatrzymywac sie w petli na tym samym gate.
Rozdziel trafienia na DWIE listy:
- linie z suffixem "(FAIL:" -> e2eFail[] — flow PRZEBIEGL i padl na znanym defekcie (fix nie domknal P2, wpis jest
  w known-issues.md). wynik=FAIL, bledy[] += "N scenariuszy [E2E] przebieglo i padlo na defekcie — patrz
  known-issues.md (faza N). NIE zmieniaj ich na [Manual]: to ukryloby znany defekt; napraw kod i odpal flow ponownie."
- pozostale -> e2eNieuruchomione[] — scenariusz NIGDY nie przebiegl. wynik=FAIL, bledy[] += "N scenariuszy [E2E]
  nieuruchomionych — sprint NIE moze sie zamknac z cicho pominietym E2E. Operator musi je
  odpalic LUB przeniesc do Operator checklist ze zmiana markera [E2E] -> [Manual], jesli scenariusz ma byc
  swiadomie wykonany recznie."
UWAGA: ten gate NIE zalezy od istnienia \`.env.e2e\`. Gdyby brak pliku wylaczal bramke, zadanie pelne
scenariuszy [E2E] mogloby zamknac sie cicho jako "OPERATOR" — dokladnie ten scenariusz, przed ktorym
gate ma chronic (regresja e3-core-loop, mobile). Zrodlem prawdy o tym, czy E2E jest wymagane,
jest PLAN ZADANIA, a nie zawartosc repo.
NIE probuj sam odpalac scenariuszy w przegladarce — to gate raportujacy, blokuje archiwizacje.

KROK 6 — PRZEGLAD known-issues.md (higiena, nie bramka — nie zmienia wyniku PASS/FAIL):
Jesli ${sciezka}/known-issues.md istnieje, zweryfikuj KAZDY wpis wzgledem AKTUALNEGO kodu (nie wzgledem tego,
co pisal fix w swojej fazie): przeczytaj wskazany plik/flow i rozstrzygnij, czy problem nadal zachodzi.
- Nadal otwarty -> zostaw w swojej sekcji bez zmian.
- Zamkniety (naprawiony pozniejsza faza, fixem innego findingu albo recznie przez operatora) -> PRZENIES go
  na koniec pliku, do sekcji "## Zamkniete", z jednolinijkowa adnotacja CZYM zostal zamkniety
  (commit / faza / "operator recznie"). NIE kasuj wpisow — historia problemu bywa cenniejsza niz sam wpis.
Sekcja "## Decyzje operatora" jest poza tym przegladem: jej wierszy nie oceniasz, nie zmieniasz i nie przenosisz do "## Zamkniete"
(decyzje zamyka operator, nie stan kodu). Przepisz je 1:1 do pola decyzjeOtwarte, kazdy wiersz jako osobny element bez "- " na poczatku;
brak sekcji albo pusta sekcja = pusta lista. Raport runu bierze decyzje z tego pola, wiec obejmuje tez fazy sprzed tego runu.
Liczbe przeniesionych wpisow zwroc w polu knownIssuesZamkniete (NIE w bledy[] — to pole jest dla realnych
FAIL-i z krokow 4/5 i mieszanie tam informacji higienicznej grozi tym, ze ustawisz wynik=FAIL bez powodu).
COMMIT (obowiazkowy, gdy cokolwiek zmieniles w known-issues.md): \`git add <sciezka known-issues.md> &&
git commit -m "docs(known-issues): przenies zamkniete wpisy"\`. Bez commita zostawiasz BRUDNE DRZEWO,
a kolejny run autopilota zatrzyma sie w bootstrapie na bramce czystosci brancha ("niezacommitowane zmiany") —
poprawka higieniczna zablokowalaby wznowienie. Na sciezce FAIL jest to szczegolnie istotne, bo archiwizacja
(dev-docs-complete-wf), ktora normalnie commituje docs/active + docs/completed + smoke operatora + wyjscia compound
(pathspec jawny, nie blanket docs/), w ogole sie nie wykona.
POWOD (run feedback-marcin-poprawki, mobile): wpisy z faz 2 i 3 byly domkniete w pozniejszych fazach, ale plik
dalej prezentowal je jako otwarte problemy — operator czytal miedzy runami nieprawdziwy obraz stanu projektu.

Zwroc obiekt zgodny ze schematem ValidationResult.`
}

// ── Helpery orkiestratora (deterministycznie, w JS) ───────────────────────

// Filar 3: liczniki i gate liczone z findings[], nie z self-reportu scribe'a.
// Efort kazdego agent() jest jawny w opcjach (tabela D6, pilnuje __tests__/klasy-rol.test.mjs); haiku bez efortu.

function policzFindingi(findings) {
  const wszystkie = findings || []
  const istotne = wszystkie.filter((f) => f.typ !== 'OPERATOR' && f.typ !== 'DECYZJA')
  return {
    p1: istotne.filter((f) => f.severity === 'P1').length,
    p2: istotne.filter((f) => f.severity === 'P2').length,
    p3: istotne.filter((f) => f.severity === 'P3').length,
    operator: wszystkie.filter((f) => f.typ === 'OPERATOR').length,
    decyzje: wszystkie.filter((f) => f.typ === 'DECYZJA').length,
  }
}

// Fix naprawia tylko P1/P2 (P8; odwraca plan B1 z 2026-09-03). Fix naprawial 98% findingow lacznie z P3 (138 z 225),
// a kazda zmiana w kodzie to nowa powierzchnia dla defektow urodzonych w fixie — po fixie nie ma re-review. P3 zapisuje
// scribe do known-issues (sekcja "## P3 faza N"), skad ida do opisu PR i bota.
// OPERATOR zostaje poza fixem — to warunki srodowiskowe, ida do "## Operator checklist faza N" i smoke'u operatora.
// DECYZJA (punkt 40) tez: naprawa wykracza poza plan, scribe review zapisuje ja w sekcji decyzji known-issues.
function otwartePoReview(findings) {
  return (findings || [])
    .filter((f) => f.typ !== 'OPERATOR' && f.typ !== 'DECYZJA' && (f.severity === 'P1' || f.severity === 'P2'))
    .map((f) => ({ severity: f.severity, typ: f.typ, plik: f.plik, opis: f.opis, ...(typeof f.os === 'string' && f.os ? { os: f.os } : {}) }))
}

// Stan sprzed P8 trzyma P3 w otwarteFindingi (plan B1 slal je do fixa). Przy wznowieniu P3 wychodza z listy fixa
// do known-issues; faza po review bez P1/P2 nie ma czego naprawiac. Funkcja nie zmienia wejscia — orkiestrator
// podmienia stan dopiero po potwierdzonym zapisie known-issues, zeby P3 nie zniknely przy padzie agenta.
function odlozP3ZeStanu(fazy) {
  const odlozone = []
  const po = fazy.map((f) => {
    const p3 = f.otwarteFindingi.filter((x) => x.severity === 'P3')
    if (!p3.length) return f
    odlozone.push({ faza: f.numer, findingi: p3 })
    const otwarteFindingi = f.otwarteFindingi.filter((x) => x.severity !== 'P3')
    const fix = f.review === 'done' && f.fix === 'pending' && !otwarteFindingi.length ? 'none' : f.fix
    return { ...f, otwarteFindingi, fix }
  })
  return { fazy: po, odlozone }
}

// Sekcja "## P3 faza N" ma ten sam format co u scribe'a w dev-docs-review-wf.js — walidacja koncowa przeglada ja
// jak kazdy wpis known-issues, smoke operatora ja pomija, opis PR bierze ja do "Swiadomie nienaprawione".
function p3KnownIssuesPrompt(sciezka, odlozone) {
  const sekcje = odlozone.map(({ faza, findingi }) => `## P3 faza ${faza}\n${findingi.map((f) => `- 🟡 [P3] ${f.plik} — ${f.opis}`).join('\n')}`).join('\n\n')
  return `Zapisz nity P3 do ${sciezka}/known-issues.md. Stan pipeline'u sprzed zmiany trzymal je na liscie fixa; fix naprawia
teraz P1 i P2, a P3 zostaja w known-issues.

Sekcje (tresc gotowa, przenies wiersze bez zmian):
--- POCZATEK SEKCJI ---
${sekcje}
--- KONIEC SEKCJI ---

1. Plik nie istnieje: utworz go z ta trescia (bez linii POCZATEK/KONIEC SEKCJI).
2. Plik istnieje: dla kazdej sekcji "## P3 faza N" — naglowek juz jest: dopisz pod nim wiersze, ktorych tam nie ma
   (ten sam plik:linia i ten sam opis = ten sam wiersz), bez duplikatow i bez usuwania istniejacych; naglowka nie ma:
   wstaw cala sekcje przed "## Zamkniete" (gdy jest), inaczej na koncu pliku. Pozostale sekcje zostaja bez zmian.
3. \`git add ${sciezka}/known-issues.md\` i ${instrukcjaCommita('docs(known-issues): P3 ze stanu sprzed zmiany fixa')}
   Gdy plik juz mial wszystkie wiersze, nie commituj.
Zwroc zapisano=true, gdy wszystkie wiersze sa w pliku (dopisane teraz albo juz byly), i hash commita albo null.`
}

// Scalenie findingow, gdy faza jest reviewowana PONOWNIE (audyt 2026-09-06, N2).
//
// Bloker srodowiska i pad testera E2E zostawiaja `faza.review = 'pending'` CELOWO: findingi E2E
// powstaly na zepsutym srodowisku i po naprawie wymagaja swiezego werdyktu. Ale powtorka nadpisywala
// cala liste, wiec razem z ocena E2E przepadala ocena KODU — a ta z awaria srodowiska nie miala nic
// wspolnego. W oferty-online (faza 6) kosztowalo to 11 findingow P3 typu KOD/TEST przy jednym STOP-ie.
//
// Zasada: powtarzamy ocene SRODOWISKA, nie ocene kodu. Findingi typu E2E z poprzedniego podejscia
// odpadaja (tester wystawi nowe), reszta wraca na liste oznaczona jako przeniesiona.
function polaczFindingiPoPowtorce(nowe, poprzednie) {
  const swieze = nowe || []
  // DECYZJA z przerwanego podejscia jest juz w sekcji decyzji known-issues; przeniesiona z dopiskiem dalaby tam drugi wiersz.
  const doPrzeniesienia = (poprzednie || []).filter((f) => f.typ !== 'E2E' && f.typ !== 'DECYZJA')
  if (!doPrzeniesienia.length) return swieze

  // Dedup po pliku ORAZ tresci: w jednym pliku bywa wiele osobnych defektow, wiec sam plik to za
  // grube sito. Poczatek opisu wystarcza — reviewer opisujacy ten sam defekt zaczyna tak samo,
  // a rozne defekty rozjezdzaja sie w pierwszym zdaniu.
  const kluczem = (f) => `${f.plik}|${(f.opis || '').slice(0, 60).toLowerCase()}`
  const juzJest = new Set(swieze.map(kluczem))

  const przeniesione = doPrzeniesienia
    .filter((f) => !juzJest.has(kluczem(f)))
    .map((f) => ({
      severity: f.severity,
      typ: f.typ,
      plik: f.plik,
      // Oznaczenie jest istotne dla fixa i dla raportu: agent ma wiedziec, ze tego findingu NIE
      // potwierdzil biezacy przebieg reviewerow, wiec najpierw sprawdza, czy defekt nadal istnieje.
      opis: `[z przerwanego review tej fazy — potwierdz, czy nadal aktualny] ${f.opis}`,
    }))
  if (przeniesione.length) {
    log(`Powtorka review: przenosze ${przeniesione.length} finding(ow) z przerwanego podejscia (E2E pominiete — tester wystawil swiezy werdykt)`)
  }
  return [...swieze, ...przeniesione]
}

// ── Bramka wejscia (P4) ───────────────────────────────────────────────────
// Przed pierwsza faza: czystosc drzewa, doctor, zielony start. Agenci zbieraja dane (bootstrap) i wykonuja (commit,
// testy); decyzja zapada tutaj, w funkcjach czystych (__tests__/start-koniec.test.mjs). Brak srodowiska ma wyjsc przed
// startem, nie w domknieciu fazy: zastany czerwony test zatrzymywal run dopiero po zaplaceniu za execute (smoke P0).

// Sciezki z linii `git status --porcelain` (rename `a -> b` daje obie strony, cudzyslow przy spacjach zdjety).
function sciezkiZmian(linie) {
  return linie.flatMap((l) => l.slice(3).split(' -> ')).map((s) => s.replace(/^"(.*)"$/, '$1'))
}

// Punkt 55 (36): komenda dla operatora niesie zasade osobnej wiadomosci — wiadomosc startowa dostaje kazdy agent runu.
// Zasada stoi przed komenda (walidacja 51–55, punkt 61): dopisek w nawiasie za sciezka wklejony razem z nia stawal sie
// czescia argumentu, a komenda konczy teraz tekst naprawy i daje sie skopiowac w calosci.
function komendaSwiezegoRunu(sciezka) {
  return `w osobnej wiadomosci z samym poleceniem (bez warunkow i prosb): /dev-autopilot-wf ${sciezka}`
}

// Zielony start sprawdzamy przed pierwsza faza. Gdy faza ma execute=done, kod faz testuje juz domkniecie execute.
function decyzjaWejscia(sciezka, wejscie, fazy, cache) {
  const uwagi = []
  const poza = sciezkiZmian(wejscie.zmiany).filter((s) => s !== sciezka && !s.startsWith(`${sciezka}/`))
  if (poza.length) {
    // Same gotowe fazy: run mogl zostac ubity w trakcie porzadkow, a wtedy te zmiany to polowa pracy ich agenta, nie operatora.
    const poPorzadkach = fazy.length > 0 && fazy.every((f) => f.execute === 'done' && f.review === 'done')
      ? ` Jesli to nie Twoje zmiany, tylko poprzedni run urwal sie w trakcie porzadkow: \`node .claude/scripts/porzadki/porzadki.mjs domknij --zadanie ${sciezka} --od-nowa\` cofa je i zostawia ich kopie (sciezka w wyniku).`
      : ''
    return {
      stop: {
        powod: `niezacommitowane zmiany poza katalogiem zadania: ${poza.join(', ')}`,
        naprawa: `Sprawdz \`git status --short\`, zacommituj albo odloz te zmiany (\`git stash -u\`), potem swiezy run: ${komendaSwiezegoRunu(sciezka)}${poPorzadkach}`,
      },
      commitZadania: false, testyStartu: false, uwagi,
    }
  }
  if (wejscie.doctorKod === 1) {
    return {
      stop: {
        powod: `start: doctor — ${wejscie.doctorWynik || 'brak obowiazkowego narzedzia'}`,
        naprawa: `Usun braki wg kolumny Instalacja (\`bash .claude/scripts/doctor/doctor.sh\` pokazuje tabele; runner testow: wpis do configu), potem swiezy run: ${komendaSwiezegoRunu(sciezka)}`,
      },
      commitZadania: false, testyStartu: false, uwagi,
    }
  }
  if (wejscie.doctorKod !== 0) uwagi.push(`doctor bez wyniku (kod ${wejscie.doctorKod ?? 'brak'}) — sprawdzenie narzedzi pominiete`)
  let testyStartu = true
  if (fazy.some((f) => f.execute === 'done')) {
    testyStartu = false
    uwagi.push('zielony start pominiety: zadanie w toku, kod faz testuje domkniecie execute')
  } else if (cache && cache.wynik === 'PASS' && wejscie.kodJakPrzyTescie === true) {
    testyStartu = false
    uwagi.push(`zielony start z cache: testy PASS na ${cache.sha}, od tego czasu zmiany tylko w docs/`)
  }
  return { stop: null, commitZadania: wejscie.zmiany.length > 0, testyStartu, uwagi }
}

// Czerwony wynik nie trafia do cache: po naprawie testy ida jeszcze raz. Brak wyniku nie zatrzymuje runu (padniety agent
// to nie dowod czerwonego kodu) — wtedy run zachowuje sie jak przed P4, a domkniecie fazy i tak uruchomi testy.
function decyzjaTestowStartu(wynik, sciezka) {
  if (!wynik) return { stop: null, cache: null, uwaga: 'testy startu bez wyniku (agent null) — zielony start niepotwierdzony' }
  if (wynik.wynik === 'BRAK-TESTOW') return { stop: null, cache: null, uwaga: 'projekt bez skryptu testow — zielony start nie dotyczy' }
  if (wynik.wynik === 'FAIL') {
    return {
      stop: {
        powod: `start: testy na starcie galezi czerwone (${wynik.sha}): ${(wynik.bledy || []).join(' | ') || 'brak szczegolow'}`,
        naprawa: `Odtworz: \`${wynik.komenda}\`. Czerwony test zastany na main napraw na main i wciagnij do galezi (\`git merge main\`) albo commitem na galezi zadania. Potem swiezy run: ${komendaSwiezegoRunu(sciezka)}`,
      },
      cache: null, uwaga: null,
    }
  }
  return { stop: null, cache: { sha: wynik.sha, wynik: 'PASS' }, uwaga: null }
}

// CLAUDE.md uzgadnia sie z kodem po merge'u PR (/dev-pr --claude-md), nie przy archiwizacji (P4). Kazdy plik decyzji na
// galezi glownej z `do-uzgodnienia` zatrzymuje kolejne zadanie: wg reguly „tylko ostatni” pominiete uzgodnienie zostaloby
// nieuzgodnione na zawsze (decyzja operatora 2026-10-02). Linie z `git grep -e '^claude_md:' <glowna> -- 'docs/decisions/*.md'`.
function decyzjaClaudeMd(decyzje, sciezka) {
  if (!decyzje.glowna || !decyzje.katalog) {
    return { stop: null, uwaga: `brak docs/decisions/ na galezi glownej (${decyzje.glowna || 'nie ustalono'}) — warunek CLAUDE.md po merge'u pominiety` }
  }
  const pliki = decyzje.linie
    .map((l) => l.slice(decyzje.glowna.length + 1).match(/^(docs\/decisions\/([^:]+)\.md):claude_md:\s*(\S+)/))
    .filter((m) => m && m[3] === 'do-uzgodnienia')
    .map((m) => ({ plik: m[1], zadanie: m[2].replace(/^\d{4}-\d{2}-\d{2}-/, '') }))
  if (!pliki.length) return { stop: null, uwaga: null }
  return {
    stop: {
      powod: `start: CLAUDE.md nieuzgodniony po merge'u — ${pliki.map((p) => p.plik).join(', ')} (claude_md: do-uzgodnienia)`,
      naprawa: `\`git switch ${decyzje.glowna}\` (z remote takze \`git pull --ff-only\`), potem ${pliki.map((p) => `/dev-pr --claude-md ${p.zadanie}`).join(', ')} (albo recznie claude_md: uzgodniono i commit na ${decyzje.glowna}), wroc na galaz zadania, wciagnij uzgodniony CLAUDE.md (\`git merge ${decyzje.glowna}\`) i swiezy run: ${komendaSwiezegoRunu(sciezka)}`,
    },
    uwaga: null,
  }
}

// Blokery operatora per faza (P25 A1). Pozycja `[blokuje: faza N]` z checklisty przygotowania byla tylko widokiem w planie
// zadania, wiec vibersi etap 5 przeszedl fazy 3–6 bez serwera Hono w E2E. Teraz nieodhaczona pozycja fazy N albo wczesniejszej
// (wznowienie po STOP-ie) zatrzymuje run przed faza N. `blokery` = wynik `plan.mjs blokery` z bootstrapu; odhaczenie to zmiana
// poza katalogiem zadania, wiec naprawa ma commit checklisty (inaczej bramka czystosci swiezego runu na nim stanie).
function decyzjaBlokeraFazy(numerFazy, blokery, sciezka) {
  const otwarte = blokery.blokery.filter((b) => b.faza <= numerFazy)
  if (!otwarte.length) return null
  // Linia 0 = bloker spoza checklisty: celowe usterki pomiaru wygladu, ukryte przed gitem. Tresc niesie polecenie, nie ma czego odhaczac.
  const pozaChecklista = otwarte.find((b) => b.linia === 0)
  if (pozaChecklista) {
    return { powod: `Faza ${numerFazy}: ${pozaChecklista.tresc}`, naprawa: `${pozaChecklista.tresc}. Potem swiezy run (te same args, BEZ resumeFromRunId): ${komendaSwiezegoRunu(sciezka)}` }
  }
  const lista = otwarte.map((b) => `${blokery.checklista}:${b.linia} — ${b.tresc}`).join('; ')
  return {
    powod: `Faza ${numerFazy}: nieodhaczony bloker operatora w checkliscie przygotowania — ${otwarte.map((b) => b.tresc).join('; ')}`,
    naprawa: `Wykonaj pozycje i odhacz je ([x]): ${lista}. Zacommituj checkliste: \`git add ${blokery.checklista} && git commit -m "docs: przygotowanie operatora przed faza ${numerFazy}"\`, potem swiezy run (te same args, BEZ resumeFromRunId): ${komendaSwiezegoRunu(sciezka)}`,
  }
}

// Przeglad spojnosci planu (weryfikacja partii 26–45, punkt 53, decyzja 3 planu poprawek): bootstrap bral tylko blokery, wiec
// plan bez aktualnego przegladu szedl do runu. Swieze zadanie (zadna faza nie zbudowana ani zaczeta) bez waznego przegladu = STOP
// na starcie; zadanie w toku (np. zaplanowane przed ta bramka) dostaje tylko uwage — STOP zatrzymalby je bez potrzeby.
// Brak pola (starszy plan.mjs w projekcie) = brak kontroli. Przeglad zamkniety bez czytania fazy za zgoda operatora (ok z powodem
// „OK z zastrzezeniem: …”, analiza vibersi audyt-paczki-1-2) nie zatrzymuje runu, ale idzie do wyniku jako uwaga.
function decyzjaSpojnosci(fazy, spojnosc, sciezka) {
  if (spojnosc && spojnosc.ok === true && spojnosc.powod) return { stop: null, uwaga: `przeglad spojnosci planu: ${spojnosc.powod}` }
  if (!spojnosc || spojnosc.ok !== false) return { stop: null, uwaga: null }
  const wToku = fazy.some((f) => f.execute === 'done' || (Array.isArray(f.iuUkonczone) && f.iuUkonczone.length > 0))
  if (wToku) return { stop: null, uwaga: `przeglad spojnosci planu nieaktualny, zadanie w toku — run idzie dalej: ${spojnosc.powod}` }
  return {
    stop: {
      powod: `start: przeglad spojnosci planu — ${spojnosc.powod}`,
      naprawa: `/dev-plan krok 6.2b (przeglad spojnosci), potem swiezy run: ${komendaSwiezegoRunu(sciezka)}`,
    },
    uwaga: null,
  }
}

function fazyUkonczone(fazy) {
  return fazy.filter((f) => f.execute === 'done' && f.review === 'done' && (f.fix === 'done' || f.fix === 'none')).length
}

// Srodowisko E2E (P14, PANEL-WEJSCIE §2 pkt 6). Na starcie niesprawne srodowisko = STOP przed faza 1 z naprawa ze skryptu
// (wtedy jest najtaniej); w trakcie runu awaria srodowiska nie zatrzymuje runu — scenariusze ida na [Manual] z powodem,
// a nastepna faza zaczyna od restartu serwera (P17). Baza e2e (db-sync, advisors) dziala niezaleznie od przegladarki:
// zadanie bez scenariuszy tez ja dostaje, gdy start przepuscil guard tozsamosci.
// `wynik` = JSON `e2e.mjs start` od agenta albo null po dwoch probach.
function decyzjaSrodowiskaE2e(wynik, sciezka) {
  const swiezy = `Po naprawie swiezy run (te same args, BEZ resumeFromRunId): ${komendaSwiezegoRunu(sciezka)}`
  if (!wynik) {
    return {
      stop: {
        powod: 'start: agent e2e:start zwrocil null 2x — wynik sprawdzenia srodowiska nieznany',
        naprawa: `Sprawdz recznie: \`node .claude/scripts/e2e/e2e.mjs sprawdz --zadanie ${sciezka}\`. Dwa nulle bez wywolan narzedzi to zwykle przeciazenie API (529), nie srodowisko — odczekaj kilkanascie minut. ${swiezy}`,
      },
      aktywne: false, srodowisko: 'brak', bazaE2e: false,
    }
  }
  if (wynik.status === 'brak-srodowiska' || wynik.status === 'niepowodzenie') {
    return { stop: { powod: `start: srodowisko E2E — ${wynik.detal}`, naprawa: `${wynik.naprawa} ${swiezy}` }, aktywne: false, srodowisko: wynik.status, bazaE2e: false }
  }
  // Projekt od zera (P17): przed faza 1 nie ma aplikacji — srodowisko sprawdzone, serwer wystartuje restart fazy.
  if (wynik.status === 'odroczone') return { stop: null, aktywne: true, srodowisko: 'odroczone', bazaE2e: wynik.bazaE2e }
  const aktywne = wynik.status === 'gotowe' && wynik.serwer !== 'brak'
  return { stop: null, aktywne, srodowisko: aktywne ? 'gotowe' : 'pominieto', bazaE2e: Boolean(wynik.bazaE2e) }
}

/** @param {unknown} tekst ostatnia linia stdout skryptu od agenta @returns {Record<string, unknown> | null} */
function jsonZeStdout(tekst) {
  const linia = String(tekst || '').trim().split('\n').pop() || ''
  try {
    const w = JSON.parse(linia)
    return w && typeof w === 'object' && !Array.isArray(w) ? w : null
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return null
  }
}

// Pola startu ze skryptu wygrywaja z przepisaniem agenta (pilot Nawykometr, run 2: agent podmienil `naprawa` skryptu na tekst
// zapasowy i STOP bramki natywnej stracil komende przebudowy). Linia nieczytelna, z wyjatkiem albo z nieznanym statusem: pola agenta.
const POLA_STARTU = ['status', 'scenariusze', 'figmaScreens', 'envE2e', 'bazaE2e', 'serwer', 'url', 'log', 'bledy', 'detal', 'naprawa']
const STATUSY_STARTU = ['pominieto', 'brak-srodowiska', 'niepowodzenie', 'gotowe', 'odroczone']
function startZeSkryptu(wynik) {
  if (!wynik) return wynik
  const s = jsonZeStdout(wynik.stdout)
  if (!s || 'wyjatek' in s || !STATUSY_STARTU.includes(String(s.status))) return wynik
  return { ...wynik, ...Object.fromEntries(POLA_STARTU.filter((p) => s[p] !== undefined).map((p) => [p, s[p]])) }
}

// Restart serwera przed testerem fazy (P17), wynik `e2e.mjs restart`: gotowe -> przegladarka w tej fazie; pominieto -> faza
// bez scenariuszy i makiet; niepowodzenie -> 'martwe' w tej fazie, a ogon logu idzie do review (serwer polozony kodem fazy to
// defekt do fixa, nie awaria srodowiska). Do konca runu tylko brak odpowiedzi w limicie startu: kazda nastepna proba to znowu
// do 500 s czekania. Nieczytelny wynik = srodowisko bez zmian (pad agenta to nie awaria srodowiska).
// Obcy serwer na porcie (P19, pole `obcy`): faza bez przegladarki z przyczyna dla testera, bez logu dla correctness (przyczyna
// poza kodem); nastepna faza sprawdza port od nowa.
function srodowiskoPoRestarcie(stdout) {
  const w = jsonZeStdout(stdout)
  const detal = w ? String(w.detal || '') : `wynik restartu nieczytelny: ${String(stdout || '').slice(0, 200)}`
  const nasz = Boolean(w) && w.serwer === 'uruchomione'
  const obcy = Boolean(w) && w.serwer === 'obcy'
  if (w && w.status === 'gotowe') return { srodowisko: 'gotowe', trwale: false, nasz, obcy, detal }
  if (w && w.status === 'pominieto') return { srodowisko: 'pominieto', trwale: false, nasz, obcy, detal }
  if (w && w.status === 'niepowodzenie') {
    // Krok stacku przed serwerem (Expo: urzadzenie, plik env) padl jeszcze przed startem: jak przy obcym serwerze przyczyna poza kodem fazy.
    const pozaKodem = obcy || w.krokStacku === true
    return { srodowisko: 'martwe', trwale: !pozaKodem && /nie odpowiada po \d+ s/.test(detal), nasz, obcy, detal: pozaKodem && w.naprawa ? `${detal}. ${w.naprawa}` : detal, przyczyna: pozaKodem ? detal : null, przebudowa: w.przebudowa === true ? { detal, naprawa: String(w.naprawa || '') } : null }
  }
  return { srodowisko: null, trwale: false, nasz, obcy, detal }
}

// Bramka po fazie (`.claude/stack/po-fazie.md`, sekcja „Przebudowa”): faza zmienila warstwe natywna, a restart serwera tego nie usunie.
// STOP przed testerem, zamiast SKIP-ow w tej i kazdej nastepnej fazie. Execute jest juz zapisany, wiec swiezy run wchodzi prosto w review.
function decyzjaPrzebudowy(po, numerFazy, sciezka) {
  if (!po.przebudowa) return null
  return {
    powod: `Faza ${numerFazy}: ${po.przebudowa.detal}. Tester padlby na brakujacym module natywnym w tej i kazdej nastepnej fazie.`,
    naprawa: `${po.przebudowa.naprawa} Opis: .claude/stack/po-fazie.md, sekcja „Przebudowa”. Sprawdzenie: node .claude/scripts/e2e/e2e.mjs restart --zadanie ${sciezka} --faza ${numerFazy}. Potem swiezy run (te same args, BEZ resumeFromRunId): execute tej fazy jest zapisany jako done, wiec run wejdzie prosto w review.`,
  }
}

// Advisors bazy e2e po db-sync (P17): JSON `e2e.mjs advisors` od agenta -> wejscie security w review. Pola walidowane, bo
// przepisuje je agent; brak albo nieczytelny wynik = null (security sprawdza migracje recznie, jak przy statusie brak).
const STATUSY_ADVISORS = ['ok', 'porazka', 'blad', 'brak', 'pominieta']
function advisorsZWyniku(tekst) {
  const w = jsonZeStdout(tekst)
  if (!w || !STATUSY_ADVISORS.includes(String(w.status))) return null
  const lista = (x) => (Array.isArray(x) ? x.filter((t) => t && typeof t.regula === 'string').map((t) => ({ regula: t.regula, opis: String(t.opis || '') })) : [])
  return { status: String(w.status), ref: typeof w.ref === 'string' ? w.ref : null, bledy: lista(w.bledy), ostrzezenia: lista(w.ostrzezenia), detal: String(w.detal || ''), naprawa: String(w.naprawa || '') }
}

// Bloker srodowiska wykryty w review (dev server, DNS bazy) przelacza srodowisko na `martwe` do konca fazy: fix przenosi
// scenariusze na [Manual] zamiast je odgrywac. Nastepna faza zaczyna od restartu serwera (P17) — serwer starszy niz kod
// (vibersi: brak vite.config.ts przy starcie) to najczestsza przyczyna blokera i restart ja usuwa.
function srodowiskoPoReview(srodowisko, review) {
  return review && review.blokerSrodowiska && review.blokerSrodowiska.wykryty ? 'martwe' : srodowisko
}

// Sygnatury blokera srodowiska stacku (D12) z JSON-u `e2e.mjs restart` (adapter): tylko wpisy z wzorcem, klasa i znana polityka
// — review-wf kompiluje je i sprawdza przed sygnaturami rdzenia. Brak albo nieczytelny wynik = [] (zostaja sygnatury rdzenia).
function sygnaturyZRestartu(stdout) {
  const w = jsonZeStdout(stdout)
  const lista = w && Array.isArray(w.sygnaturyBlokera) ? w.sygnaturyBlokera : []
  return lista.filter((s) => s && typeof s === 'object' && typeof s.wzorzec === 'string' && typeof s.klasa === 'string'
    && ['manual-restart', 'stop-rebuild', 'stop-srodowisko'].includes(s.polityka))
}

// Bloker z polityka stop-rebuild (D12, mobile: brak modulu natywnego, entitlements): restart serwera go nie usunie, a faza
// na zepsutej binarce dalaby SKIP-y w kazdej nastepnej. STOP z naprawa adaptera; review zostaje pending, linie [E2E] bez zmian
// (scribe ich nie ksiegowal) — swiezy run po przebudowie powtarza review fazy z testerem.
function decyzjaBlokeraSrodowiska(review, numerFazy, sciezka) {
  const b = review && review.blokerSrodowiska
  if (!b || !b.wykryty) return null
  if (b.polityka === 'stop-rebuild') {
    return {
      powod: `Faza ${numerFazy}: srodowisko E2E wymaga przebudowy (${b.klasa}): "${b.dowod}". Review pozostaje pending, linie [E2E] bez zmian.`,
      naprawa: `${b.naprawa} Po przebudowie swiezy run (te same args, BEZ resumeFromRunId): ${komendaSwiezegoRunu(sciezka)}`,
    }
  }
  // Polityka stop-srodowisko (seed nie wszedl na baze e2e): scenariusz bez danych nie idzie po cichu na [Manual] — operator
  // naprawia srodowisko, a swiezy run powtarza review fazy z testerem (pilot Nawykometr, run 1: archiwum przy 0 PASS).
  if (b.polityka !== 'stop-srodowisko') return null
  return {
    powod: `Faza ${numerFazy}: srodowisko E2E wymaga naprawy (${b.klasa}): "${b.dowod}". Review pozostaje pending, linie [E2E] bez zmian.`,
    naprawa: `${b.naprawa} Po naprawie swiezy run (te same args, BEZ resumeFromRunId): ${komendaSwiezegoRunu(sciezka)}`,
  }
}

// Agent haiku wpisal raz Co-Authored-By w druga linie tematu (commit 2c97286, przeglad runow 19.09) — stopka bez pustej linii.
// `pathspec`: commit bierze tylko te sciezki, takze gdy w indeksie czekaja cudze zmiany (agent ubity miedzy `git add` a commitem).
function instrukcjaCommita(temat, pathspec = '') {
  return `\`git commit -m "${temat}"${pathspec && ` -- ${pathspec}`}\` — temat w jednej linii. Stopke (np. Co-Authored-By) dopisujesz wylacznie drugim \`-m\`${pathspec && ', przed `--`'}: git oddziela ja wtedy pusta linia.`
}
// ── Koniec bramki wejscia ─────────────────────────────────────────────────

// ── Orkiestracja ──────────────────────────────────────────────────────────

// Sanityzacja args — UI wstrzykuje prefix '@' (mention) i czesto trailing '/'.
const sciezkaRaw = typeof args === 'string' ? args : args && args.sciezka
const sciezka = sciezkaRaw && sciezkaRaw.replace(/^@/, '').replace(/\/+$/, '')
if (!sciezka) {
  return {
    status: 'STOP',
    powod: 'brak sciezki zadania. Przy starcie: args:"docs/active/<zadanie>". Przy RESUME (scriptPath+resumeFromRunId): przekaz args PONOWNIE — nie przenosi sie z poprzedniego runu.',
  }
}

// Stan runu zadeklarowany PRZED pierwsza bramka (port z mobile, 2026-08-08): stopRun czyta `raporty`, a kazda zmienna,
// ktora czyta, musi istniec, zanim jakikolwiek STOP bedzie mogl zapasc.
// Telemetria (It. 1): zapis i koszt robi skrypt po runie (.claude/scripts/telemetria/zbierz.mjs z hooka Stop) z pliku
// harnessu i transkryptow — workflow nie wola agenta telemetrii i nie liczy tokenow z budzetu runu (tylko output, ~11% kosztu).
const historia = {}
const raporty = []
// Weryfikacja partii, punkt 48 (pokrewne): decyzje, ktorych zapis do known-issues sie nie udal. Log mowil „zostaja w raporcie”,
// a nie wchodzily nigdzie; teraz ida do nastepneKroki i do wyniku runu, takze przy STOP-ie.
const decyzjeNiezapisane = []
// Punkt 8: pliki testow, ktore w tym runie padly i przeszly w powtorce: flake-infra z wynikow agentow i testy losowe z walidacji (blok „Testy niestabilne”); wynik runu niesie je
// takze przy STOP-ie, bo flake w runie zatrzymanym liczy sie do historii pliku tak samo.
const flakiRunu = new Set()
// Testy losowe z walidacji koncowej: plik → nazwy testow (sekcja „Niestabilne testy” podaje je operatorowi).
const losoweRunu = new Map()
// Kroku naprawy losowych testow juz nie trzeba: lista znika z pliku stanu.
let losoweRozliczone = false
let kolejka
let stan = null
// Stan fazy do zapisu (P7): tresc czekajaca na nastepnego agenta i tresc doklejona do jego polecenia.
let stanDoZapisu = null
let stanDoklejony = null
let compound = null

// Normalizacja metryk przebiegu do SKROTU (schemat METRYKI_FAZY + telemetria): review-wf zwraca
// pelny obiekt (pominieci = [{key,powod}]), a stan po resume trzyma juz skrot (pominieci = ['key']).
// Jedna funkcja, zeby stan i telemetria mialy IDENTYCZNY kształt niezaleznie od zrodla.
function skrotPrzebiegu(p) {
  if (!p) return null
  // Tryb testera E2E do szwow stacku (IU-1.2) nazywal narzedzie jazdy; stan wznowionego zadania moze miec dawne nazwy.
  const TRYB_E2E_DAWNY = { przegladarka: 'interaktywny', 'bez-przegladarki': 'bez-interakcji' }
  return {
    pominieci: (p.pominieci || []).map((x) => (typeof x === 'string' ? x : x.key)),
    // null = przebieg ze STARSZEGO stanu, ktory tego pola nie zna (patrz METRYKI_FAZY) — konsument
    // telemetrii ma widziec brak danych, nie zgadywany tryb.
    e2eTryb: TRYB_E2E_DAWNY[p.e2eTryb] || p.e2eTryb || null,
    znalezione: p.znalezione,
    poDedupJs: p.poDedupJs,
    poDedupSem: p.poDedupSem,
    weryfikowane: p.weryfikowane,
    obalone: p.obalone,
    p3Odrzucone: p.p3Odrzucone ?? null,
    // E2E: faza, w ktorej wszystkie [E2E] spadly do SKIP, musi byc odroznialna w stanie i telemetrii od fazy 100% PASS.
    e2eCheckboxy: p.e2eCheckboxy ?? null,
    e2eStatus: p.e2eStatus ?? null,
    e2ePass: p.e2ePass ?? null,
    e2eFail: p.e2eFail ?? null,
    e2eSkip: p.e2eSkip ?? null,
    e2eManual: p.e2eManual ?? null,
    // Metryki kosztu review (audyt 2026-09-06, N3). Do tej pory review-wf je liczyl, ale ta funkcja
    // ich NIE przepisywala — a to ona decyduje, co wchodzi do stanu i do wpisu JSONL. Bez nich
    // telemetria pokazywala `dossier: undefined` we wszystkich fazach i progi 2 oraz pozycje A7/B4
    // planu naprawy nie mialy na czym stanac. null = przebieg ze starszego runu, ktory tego nie zna.
    dossier: p.dossier ?? null,
    sceptycy: p.sceptycy
      ? { p1: p.sceptycy.p1 ?? null, p2Grupy: p.sceptycy.p2Grupy ?? null, p2Findingi: p.sceptycy.p2Findingi ?? null }
      : null,
    sceptyk: p.sceptyk
      ? {
          agree: p.sceptyk.agree ?? null,
          disagree_evidence: p.sceptyk.disagree_evidence ?? null,
          disagree_concern: p.sceptyk.disagree_concern ?? null,
          degradacje: p.sceptyk.degradacje ?? null,
        }
      : null,
    tiery: p.tiery || null,
    // Punkt 6: bilans sceptyka per os; null = przebieg sprzed punktu 6.
    osie: p.osie && typeof p.osie === 'object' ? p.osie : null,
  }
}

// ── Kontrole fazy w stanie ───────────────────────────────────────────────
// Tylko te bramki przy statusie `brak` znacza dziure w kontrolach: pozostale maja `brak` takze w zdrowym projekcie (np. bez testow akceptacyjnych).
const KONTROLE_Z_NARZEDZIEM = ['typecheck', 'eslint', 'knip', 'sizeLimit', 'stryker']
const ZNAKOW_POWODU_KONTROLI = 300

/**
 * Skrot bramek fazy do pliku stanu: awarie, a przy kontrolach z narzedziem takze brak i to, ze pobiegly. Liczy sie drugi przebieg, gdy byl.
 * @returns {{ nazwa: string, status: 'ok' | 'brak' | 'blad', powod?: string }[]}
 */
function kontroleDoStanu(bramki) {
  return Object.entries(bramki || {}).flatMap(([nazwa, b]) => {
    if (!b) return []
    const status = b.poNaprawie || b.status
    const powod = String(b.powod || '').replace(/\s+/g, ' ').trim().slice(0, ZNAKOW_POWODU_KONTROLI)
    if (status === 'blad' || (status === 'brak' && KONTROLE_Z_NARZEDZIEM.includes(nazwa))) return [{ nazwa, status, ...(powod ? { powod } : {}) }]
    return KONTROLE_Z_NARZEDZIEM.includes(nazwa) && (status === 'ok' || status === 'porazka') ? [{ nazwa, status: 'ok' }] : []
  })
}
// ── Koniec kontroli fazy w stanie ────────────────────────────────────────

// Punkt 35 (dashboard E2, run wf_a495d97e-47b): fazy 7–11 mialy same SKIP testera w trybie interaktywnym, gate CZYSTE i wynik
// runu OK, a raport koncowy tego nie pokazywal. Faze rozpoznajemy po poczatku statusu z review-wf (statusTesteraE2e), ktory
// jest tez w stanie fazy (metryki.przebieg.e2eStatus). Liczba = scenariusze fazy: linia [E2E] bez wpisu testera tez nie
// zostala odegrana, stad wieksza z liczb checkboxow i wpisow SKIP.
const STATUS_E2E_NIE_ODEGRANO = 'nie odegrano'
function fazyNieOdegrane(raporty) {
  return raporty
    .filter((r) => r && r.przebieg && typeof r.przebieg.e2eStatus === 'string' && r.przebieg.e2eStatus.startsWith(STATUS_E2E_NIE_ODEGRANO))
    .map((r) => ({ faza: r.faza, scenariusze: Math.max(r.przebieg.e2eCheckboxy ?? 0, r.przebieg.e2eSkip ?? 0) }))
}

// Podsumowanie tury poprawkowej po kontroli diffu naprawczego (audyt 2026-09-06, N9).
// Do tej pory do stanu i telemetrii szlo tylko {pozycje, naprawione, walidacja} — a agent poprawki
// podaje w nienaprawione[] uzasadnienia pozycji, ktorych nie ruszyl, i orkiestrator je WYRZUCAL.
// Dowod: oferty-online faza 5 — 61 pozycji, 55 naprawionych, walidacja PASS; commit opisuje 4 swiadome
// wyjatki (granica zewnetrznego SDK), wiec 2 pozycje nie mialy zadnego sladu. `bezSladu` to dokladnie
// ta luka: policzona deterministycznie, zeby PASS przy 55/61 nie udawal PASS przy 61/61.
// Kolejnosc po autopilocie w jednym polu: raport sesji konczyl sie gotowa komenda PR, a smoke byl tylko sciezka (aa-exam, 03.11).
function nastepneKroki({ smoke, raporty, propozycjeBramek, czesc, zadanie, decyzjeZPliku, otwarte, smokeStatus, niezapisane, nieOdegraneZeStanu, niestabilne, kontrole }) {
  const kroki = []
  // Pad autora smoke'u albo calej archiwizacji (weryfikacja partii 2026-11-11, punkt 49): brak pliku nie znaczy „brak pozycji”.
  // Raport konczyl sie wtedy komenda PR, a ostrzezenie bylo tylko w logu; pozycje „Operator checklist” i [Manual] nie trafily nigdzie.
  const bezListy = smokeStatus === 'agent-null' || smokeStatus === 'complete-null'
  // Punkt 40, krok 6 (punkt 45): zdanie o otwartych sprawach z otwarte.mjs (przez archiwizacje), nie ze slow modelu.
  if (typeof otwarte === 'string' && otwarte) kroki.push(`Automat zamkniety. ${otwarte}`)
  // Punkt 40: zrodlem decyzji jest sekcja w known-issues (odczyt walidacji koncowej), bo `raporty` nie maja faz sprzed tego runu.
  // Bez odczytu (walidacja w poprzednim runie) zostaje lista z pamieci runu.
  const decyzje = Array.isArray(decyzjeZPliku) ? decyzjeZPliku : raporty.flatMap((r) => r?.doDecyzjiOperatora || [])
  // Punkt 40, krok 3: przy smoke'u raport prowadzi jedna droga. Decyzje stoja na poczatku smoke'u, a komende PR podaje koniec sesji /dev-smoke (krok 4) —
  // lista decyzji i komenda w raporcie dawaly druga droge, z pominieciem smoke'u (aa-exam 03.11: raport konczyl sie gotowa komenda PR).
  if (bezListy) kroki.push(`Lista smoke'u NIE powstala (${smokeStatus === 'agent-null' ? 'autor smoke\'u padl' : 'archiwizacja nie zwrocila wyniku — sprawdz docs/active/ i git status'}): pozycje „Operator checklist” i [Manual] nie zostaly przeniesione. Najpierw \`/clear\` i \`/dev-docs-complete ${zadanie}\`, potem \`/dev-smoke ${zadanie}\`. Przed smoke'em PR-a nie wysylaj.`)
  if (smoke) kroki.push(`Smoke w nowej sesji: \`/clear\`, potem \`/dev-smoke ${zadanie}\` (checklista ${smoke}).${decyzje.length ? ` Smoke zaczyna sie od sekcji „Decyzje przed PR” (decyzji: ${decyzje.length}).` : ''} Komende PR podaje koniec sesji smoke'u; przed smoke'em PR-a nie wysylaj.`)
  const akcje = []
  // Punkt 55 (35): kroki liczyly „nie odegrano” z `raporty` (fazy tego runu), a log koncowy ze stanu zadania — faza z review
  // w poprzednim runie znikala z krokow. Koniec runu podaje liste ze stanu; bez niej (wywolania sprzed tej zmiany) — z raportow.
  const nieOdegrane = Array.isArray(nieOdegraneZeStanu) ? nieOdegraneZeStanu : fazyNieOdegrane(raporty)
  if (nieOdegrane.length) akcje.push(`E2E nie odegrano — do odegrania recznie albo ponownie: ${nieOdegrane.map((f) => `faza ${f.faza} (scenariuszy: ${f.scenariusze})`).join(', ')}`)
  const operator = raporty.reduce((s, r) => s + (r?.liczniki?.operator || 0), 0)
  if (operator) akcje.push(`${operator} findingow OPERATOR w sekcjach „Operator checklist”`)
  // Bez pliku smoke'u (brak pozycji albo pad autora) lista decyzji w raporcie jest jedynym miejscem, w ktorym operator je zobaczy.
  if (decyzje.length && !smoke) akcje.push(`zmiany spoza planu do decyzji (${decyzje.length}, sekcja „Decyzje operatora” w known-issues): ${decyzje.join('; ')}`)
  // Decyzje bez zapisu w known-issues (punkt 48, pokrewne): smoke ich nie pokaze, wiec raport jest jedynym ich miejscem.
  if (Array.isArray(niezapisane) && niezapisane.length) akcje.push(`decyzje niezapisane w known-issues (${niezapisane.length}): ${niezapisane.join('; ')}`)
  // Pozycja kontroli fixa zostawiona bez prefiksu OPERATOR: nie trafia do doDecyzjiOperatora i bez tej linii ginela w JSON-ie (pilot Nawykometr, run 3).
  const kontrola = raporty.map((r) => ({ faza: r?.faza, ile: (r?.kontrolaFixa?.pominiete || []).filter((x) => !/^OPERATOR:/i.test(String(x).trim())).length + (r?.kontrolaFixa?.bezSladu || 0) })).filter((k) => k.ile > 0)
  if (kontrola.length) akcje.push(`pozycje kontroli fixa bez naprawy: ${kontrola.map((k) => `faza ${k.faza} (${k.ile})`).join(', ')} — uzasadnienia w kontrolaFixa.pominiete wyniku runu`)
  const p2 =raporty.reduce((s, r) => s + (r?.fix?.nierozwiazaneP2 || 0), 0)
  if (p2) akcje.push(`${p2} nierozwiazanych P2 w known-issues`)
  if (propozycjeBramek.length) akcje.push(`${propozycjeBramek.length} propozycji bramek z compoundu`)
  // Punkt 8: test z flake'iem w dwoch i wiecej runach to zadanie naprawy przyczyny, nie ponawiania (sekcja „Niestabilne testy” podsumowania).
  if (Array.isArray(niestabilne) && niestabilne.length) akcje.push(`testy niestabilne do naprawy (${niestabilne.length}): ${niestabilne.map((t) => `${t.plik} (runow z flake'iem: ${t.runy})`).join(', ')} — napraw przyczyne albo usun test z zapisanym powodem, bez sleepow i ponawiania`)
  if (Array.isArray(kontrole) && kontrole.length) akcje.push(`kontrole, ktore nie dzialaly (${kontrole.length}): ${kontrole.map((k) => k.nazwa).join(', ')} — powody i naprawa w podsumowaniu zadania`)
  if (akcje.length) kroki.push(`Akcje operatora: ${akcje.join(', ')}.`)
  // Tryb autonomiczny bez merge'a: samo `/dev-pr` to pytanie po kazdej turze (piszemy_wirale 08.11: 5 pytan w jednej czesci),
  // a liczba tur bez --bez-merge to merge, czesto deploy, bez pytania.
  if (!smoke && !bezListy) kroki.push(`Po smoke'u: \`/clear\`, potem \`/dev-pr 3 --bez-merge${czesc ? ` --czesc ${czesc}` : ''}\` (zadanie ${zadanie}).`)
  return kroki
}

// Pozycje zostawione operatorowi: fix i tura poprawkowa oznaczaja je prefiksem, a orkiestrator pilnuje, ze kontrola ich nie zawraca.
function pozycjeOperatora(nienaprawione) {
  return (Array.isArray(nienaprawione) ? nienaprawione : []).filter((x) => typeof x === 'string' && /^OPERATOR:/i.test(x.trim()))
}

// Punkt 40: jeden nosnik decyzji operatora. Lista z fixa i tury poprawkowej zyla tylko w pamieci runu: pozycje fixa szly do
// known-issues jako zwykle P2 bez znacznika, pozycje tury poprawkowej nie trafialy na dysk, a swiezy run po STOP-ie gubil
// decyzje wczesniejszych faz. Wiersz ma ten sam format co u scribe'a review (typ DECYZJA) — pilnuje decyzje-operatora.test.mjs.
function wierszDecyzji(faza, zrodlo, pozycja) {
  const tresc = String(pozycja).trim().replace(/^OPERATOR:\s*/i, '').replace(/\s*\n\s*/g, ' ')
  return `- [DECYZJA · faza ${faza} · ${zrodlo}] ${tresc}`
}

// Zrodlo decyzji z uwagi agenta budujacego, ktorej zaden recenzent nie rozliczyl (znacznik w known-issues i na liscie odbioru).
const ZRODLO_UWAGI = 'uwaga buildera'

function decyzjeKnownIssuesPrompt(sciezka, faza, wiersze) {
  return `Zapisz decyzje dla operatora do ${sciezka}/known-issues.md. To pozycje fazy ${faza} do rozstrzygniecia przez operatora:
przy znacznikach fix, tura poprawkowa i review naprawa wykracza poza plan i kod zostal bez zmian; przy znaczniku autopilot builder
rozstrzygnal sprzecznosc zrodel planu (wybor zgodny z wyzszym zrodlem, odwracalny), a operator go potwierdza albo zmienia;
przy znaczniku uwaga buildera zostala uwaga agenta budujacego, ktorej zaden recenzent nie rozliczyl; przy znaczniku porządki kod wymagany planem
nie jest nigdzie uzyty albo commita z porzadkow nie sprawdzono lub nie udalo sie cofnac; przy znaczniku losowy test blad
w kodzie aplikacji sprawia, ze test pada losowo, albo zmiany testu bez potwierdzenia nie udalo sie cofnac.

Wiersze (tresc gotowa, przenies bez zmian):
--- POCZATEK WIERSZY ---
${wiersze.join('\n')}
--- KONIEC WIERSZY ---

1. Plik nie istnieje: utworz go z naglowkiem "${SEKCJA_DECYZJI}" i wierszami (bez linii POCZATEK/KONIEC WIERSZY).
2. Plik istnieje, a sekcji "${SEKCJA_DECYZJI}" nie ma: wstaw ja na poczatku pliku, pod naglowkiem pierwszego poziomu (gdy jest),
   przed pierwsza sekcja "## ". Sekcja jest: dopisz pod nia wiersze, ktorych tam nie ma (ta sama tresc po znaczniku w nawiasie
   kwadratowym, a przy znaczniku uwaga buildera takze ten sam numer "uwaga U…" = ten sam wiersz), bez duplikatow i bez usuwania istniejacych. Naglowek ma wystapic w pliku dokladnie raz.
3. Ta sama pozycja zapisana wczesniej jako P2 w sekcji "## Faza ${faza}" albo innej fazy (ten sam plik:linia albo numer "uwaga U…" i ta sama sprawa): usun ja stamtad —
   pozycja ma byc w pliku raz, w sekcji decyzji. Pozostale sekcje zostaja bez zmian.
4. \`git add ${sciezka}/known-issues.md\` i ${instrukcjaCommita(`docs(known-issues): decyzje operatora fazy ${faza}`)}
   Gdy plik juz mial wszystkie wiersze, nie commituj.
Zwroc zapisano=true, gdy wszystkie wiersze sa w pliku (dopisane teraz albo juz byly), i hash commita albo null.`
}

// STOP, bo agent nie oddal wyniku (limit konta, przeciazenie API, zabity agent). JS widzi tylko null, wiec przyczyne podaje jako
// najczestsza, nie jako fakt. Nic nie wymaga naprawy w kodzie: wznowienie tego samego runu oddaje ukonczonych agentow z zapisu
// i powtarza tych bez wyniku; swiezy run powtorzylby cala przerwana faze (wf_4931f66f-ecb: STOP po limicie kazal isc od nowa).
function stopBrakOdpowiedzi(powod, sciezka) {
  return {
    powod: `${powod.replace(/\.+$/, '')}. Najczestsza przyczyna to limit konta albo przeciazenie API (log runu, wpis „failed”); to nie dowod, ze kod jest zepsuty.`,
    naprawa: `Po odnowieniu limitu wznow TEN SAM run w tej samej sesji, bez zmian w plikach: Workflow({ scriptPath: ".claude/workflows/dev-autopilot-wf.js", resumeFromRunId: "<runId tego runu>", args: "${sciezka}" }) — ukonczeni agenci wroca z zapisu, ruszaja tylko ci bez wyniku. Gdy to inna sesja, wznowienie zwraca „nothing to resume” albo pliki zmieniono recznie: swiezy run ${komendaSwiezegoRunu(sciezka)}`,
  }
}

// Agent bez dostepu do walidacji to nie zepsuty kod (piszemy_wirale T1, faza 6: sesja uruchomila te same testy, 1010/1010).
function stopBezWalidacji(numerFazy, kto, przyczyna) {
  return {
    powod: `Faza ${numerFazy}: ${kto} nie mogl uruchomic walidacji (${przyczyna || 'bez przyczyny'}). Kod jest zacommitowany, ale niesprawdzony; to nie dowod, ze jest zepsuty.`,
    naprawa: 'Uruchom w sesji typecheck, testy i build. Zielone = SWIEZY run (te same args, BEZ resumeFromRunId): naprawy sie nie powtorza, faza pojdzie dalej. Czerwone = napraw, zacommituj, potem swiezy run.',
  }
}

function podsumujKontroleFixa(pozycje, poprawka) {
  const pominiete = Array.isArray(poprawka.nienaprawione) ? poprawka.nienaprawione.filter((x) => typeof x === 'string' && x.trim()) : []
  const naprawione = Number.isInteger(poprawka.naprawione) ? poprawka.naprawione : 0
  return {
    pozycje,
    naprawione,
    walidacja: poprawka.walidacja,
    pominiete,
    bezSladu: Math.max(0, pozycje - naprawione - pominiete.length),
  }
}

// Wynik sprzatania artefaktow przy STOP-ie (plan B2).
const SEKCJA_DECYZJI = '## Decyzje operatora'

const P3_KNOWN_ISSUES = {
  type: 'object',
  additionalProperties: false,
  properties: {
    zapisano: { type: 'boolean', description: 'true, gdy kazdy wiersz P3 jest w known-issues.md (dopisany teraz albo juz byl)' },
    commit: { type: ['string', 'null'], description: 'krotki hash nowego commita albo null' },
  },
  required: ['zapisano', 'commit'],
}

const COMMIT_ARTEFAKTOW = {
  type: 'object',
  additionalProperties: false,
  properties: {
    zacommitowano: { type: 'boolean', description: 'true tylko gdy powstal NOWY commit; false takze wtedy, gdy nie bylo czego commitowac' },
    commit: { type: ['string', 'null'], description: 'krotki hash nowego commita albo null' },
    brudnePozaZadaniem: {
      type: 'array',
      items: { type: 'string' },
      description: 'sciezki z `git status --short` SPOZA katalogu zadania — nietkniete, ida do komunikatu STOP',
    },
    stanZapisany: POLE_STANU,
  },
  required: ['zacommitowano', 'brudnePozaZadaniem', 'stanZapisany'],
}

// Najczestszy STOP w telemetrii (6 na 39 runow) to "niezacommitowane zmiany" — i ZAWSZE bezposrednio
// po innym zatrzymaniu. Mechanizm: zapis stanu tworzy .autopilot-state.json, scribe zapisuje
// review-faza-N.md, po czym run staje na bramce i NIKT tego nie commituje. Bootstrap nastepnego runu
// widzi brudne drzewo i zatrzymuje sie na bramce czystosci — operator dostaje falszywy STOP o cudzych
// zmianach, ktorych nie ma, i musi recznie zacommitowac artefakty pipeline'u.
//
// Sprzatamy WYLACZNIE `docs/active/<zadanie>/` (plan B2, wariant rekomendowany). Kod fazy zostaje
// nietkniety, a semantyka bramki czystosci sie nie zmienia: ona dalej chroni przed uruchomieniem
// autopilota na cudzych zmianach — tyle ze te zmiany to juz NIE sa nasze wlasne artefakty.
async function zacommitujArtefaktyStop(faza) {
  // Przed bootstrapem nie znamy ani zadania, ani sciezki — nie ma czego i gdzie commitowac.
  if (!sciezka || !stan || !stan.nazwaZadania) return null
  // Bramka brancha jest WCZESNIEJ niz ten commit i nie wolno jej ominac: przy STOP-ie "branch mismatch"
  // siedzimy na cudzej galezi (typowo main), a artefakty zadania naleza do feature/<zadanie>. Commit
  // tutaj wsadzilby dokumentacje zadania do niewlasciwej historii — gorzej niz brudne drzewo.
  if (stan.branch && stan.branch.zgodny === false) {
    log('Commit artefaktow przy STOP pominiety — jestesmy na niewlasciwym branchu, artefakty zostaja w drzewie')
    return null
  }
  const opisFazy = Number.isInteger(faza) ? ` (faza ${faza})` : ''
  return await zacommitujKatalogZadania(`docs(${stan.nazwaZadania}): stan pipeline'u po STOP${opisFazy}`, 'stop:commit-artefaktow')
}

// Commit WYLACZNIE katalogu zadania: przy STOP-ie (artefakty pipeline'u) i na starcie (zmiany operatora w katalogu
// zadania, rek. 4 przegladu runow — wczesniej falszywy STOP "niezacommitowane zmiany" po edycji zadan).
async function zacommitujKatalogZadania(temat, etykieta) {
  // Przy STOP-ie zrzuty testera z korzenia repo (sciezka wzgledna liczona od katalogu demona agent-browser) idzie
  // najpierw do katalogu zadania — inaczej zostaja poza commitem i bramka czystosci nastepnego runu na nich staje (P22 A3).
  const zrzuty = etykieta === 'stop:commit-artefaktow'
    ? `0. \`node .claude/scripts/e2e/e2e.mjs zrzuty --zadanie "${sciezka}"\` — skrypt przenosi niesledzone zrzuty z korzenia repo
   do katalogu zadania; to jedyna zmiana plikow w tym kroku.\n`
    : ''
  const polecenie = `Zacommituj tylko zmiany w katalogu zadania \`${sciezka}/\` — to pliki zadania i artefakty pipeline'u,
a brudne drzewo zatrzymuje bootstrap kolejnego runu na bramce czystosci.

${zrzuty}1. \`git status --short\` — zapamietaj pelna liste.
2. Z tej listy wyodrebnij sciezki SPOZA \`${sciezka}/\`. Nie dotykaj ich w zaden sposob: nie dodawaj,
   nie stashuj, nie cofaj. Zwroc je w brudnePozaZadaniem[] — ida do komunikatu dla operatora.
3. Jesli w \`${sciezka}/\` sa jakiekolwiek zmiany (zmodyfikowane, nowe lub usuniete):
   \`git add ${sciezka}/\` — dokladnie ten pathspec, bez \`git add -A\` i \`git add .\` — a potem
   ${instrukcjaCommita(temat, `${sciezka}/`)}
   Zwroc zacommitowano=true i krotki hash z \`git rev-parse --short HEAD\`.
4. Jesli w \`${sciezka}/\` nie ma zmian — nic nie commituj, zwroc zacommitowano=false i commit=null.
5. Gdy \`git commit\` zwroci blad (np. hook odrzucil), nie obchodz go flagami (\`--no-verify\`,
   \`-f\`): zwroc zacommitowano=false i commit=null. Falszywy commit jest gorszy niz brudne drzewo.

Nie modyfikuj plikow, nie uruchamiaj testow, nie przelaczaj brancha.`
  // Przy STOP-ie agent najpierw zapisuje zalegly stan (P7), wiec plik stanu trafia do tego samego commita.
  return etykieta === 'stop:commit-artefaktow'
    ? await agent(zeStanem(polecenie), { schema: COMMIT_ARTEFAKTOW, agentType: 'klasa-mechaniczny', label: 'stop:commit-artefaktow' })
    : await agent(polecenie, { schema: COMMIT_ARTEFAKTOW, agentType: 'klasa-mechaniczny', label: 'start:commit-zadania' })
}

// Pilot mobile W26 (run 2) i run 4: STOP celowo zostawia zywe srodowisko E2E (serwer z pliku PID, plik env klienta), ale komunikat
// STOP-u o tym nie mowil. Operator naprawial recznie (`expo install --fix`) przy dzialajacym Metro — instalacja padla w polowie
// i zostawila `node_modules` w stanie czesciowym. Ustawiane, gdy start albo restart fazy podniosl serwer; zerowane po env-down.
let srodowiskoZostawione = false
const UWAGA_SRODOWISKA = (sciezka) => ` UWAGA: srodowisko E2E dziala dalej (serwer aplikacji uruchomiony przez pipeline, plik env klienta) — swiezy run je przejmie.`
  + ` Przed reczna naprawa, ktora instaluje paczki albo przebudowuje aplikacje, zatrzymaj je: \`node .claude/scripts/e2e/e2e.mjs stop --zadanie "${sciezka}"\`.`

// Kazde zatrzymanie runu przechodzi TEDY — inaczej bramka, ktora zadziala, nie zostawia po sobie danych.
async function stopRun(obj) {
  // try/catch, bo to wywolanie wola agenta, a najczestsza przyczyna STOP-u bywa przeciazenie API (529).
  // Rzucony wyjatek zabralby operatorowi komunikat bramki (`powod`, `naprawa`).
  let artefakty = null
  if (stan) oznaczLosowe()
  try {
    artefakty = await zacommitujArtefaktyStop(obj.faza)
  } catch (e) {
    log(`Commit artefaktow przy STOP nie powiodl sie (${e && e.message ? e.message : e}) — best-effort, komunikat STOP wraca normalnie`)
  }
  // Stan oznaczony przed STOP-em zapisuje agent commita; gdy go pominieto, padl albo nie potwierdzil — zapis zapasowy.
  try {
    await potwierdzStan(artefakty)
    await zapiszZaleglyStan()
  } catch (e) {
    log(`Zapis stanu przy STOP nie powiodl sie (${e && e.message ? e.message : e}) — sprawdz .autopilot-state.json przed swiezym runem`)
  }
  let powod = obj.powod
  if (artefakty) {
    if (artefakty.zacommitowano) {
      log(`Artefakty pipeline'u zacommitowane przed STOP-em: ${artefakty.commit || '(brak hasha)'} — bootstrap nastepnego runu nie stanie na bramce czystosci`)
    }
    const brudne = artefakty.brudnePozaZadaniem || []
    if (brudne.length) {
      powod = `${powod} UWAGA: poza katalogiem zadania zostaly niezacommitowane zmiany (${brudne.join(', ')}) — NIE tknelismy ich, ale bramka czystosci nastepnego runu na nich stanie.`
    }
  }
  if (srodowiskoZostawione) powod = `${powod}${UWAGA_SRODOWISKA(sciezka)}`
  // Fazy domkniete w zadaniu (nie w tym runie): STOP na fazie 3 z 3 po dwoch zielonych to nie porazka calego zadania.
  const ukonczone = stan && Array.isArray(stan.fazy) ? fazyUkonczone(stan.fazy) : null
  return { status: 'STOP', ...obj, powod, fazyUkonczone: ukonczone, artefaktyStop: artefakty, ...poleNiezapisanych(decyzjeNiezapisane), niestabilneTesty: [...flakiRunu] }
}

phase('Bootstrap')
stan = await agent(bootstrapPrompt(sciezka), { schema: PLAN_STATE, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: 'bootstrap' })
if (!stan) {
  return await stopRun(stopBrakOdpowiedzi('bootstrap nie zwrocil stanu (agent null)', sciezka))
}

// Decyzja A: git zwalidowany w sesji przed odpaleniem; tu tylko bezpiecznik.
if (!stan.branch.zgodny) {
  return await stopRun({ powod: `branch mismatch: jestes na "${stan.branch.aktualny}", wymagany "${stan.branch.wymagany}"`, stan })
}
for (const r of stan.rozbieznosci || []) log(`Bootstrap rozbieznosc (informacyjna): ${r}`)

// Bramka wejscia (P4): STOP z gotowa komenda przed pierwsza faza, decyzja w decyzjaWejscia.
const wejscie = decyzjaWejscia(sciezka, stan.wejscie, stan.fazy, stan.bazaZielona || null)
for (const u of wejscie.uwagi) log(`Bramka wejscia: ${u}`)
if (wejscie.stop) {
  return await stopRun({ ...wejscie.stop, stan })
}
const claudeMd = decyzjaClaudeMd(stan.wejscie.decyzje, sciezka)
if (claudeMd.uwaga) log(`Bramka wejscia: ${claudeMd.uwaga}`)
if (claudeMd.stop) {
  return await stopRun({ ...claudeMd.stop, stan })
}
const bramkaSpojnosci = decyzjaSpojnosci(stan.fazy, stan.wejscie.blokery && stan.wejscie.blokery.spojnosc, sciezka)
if (bramkaSpojnosci.uwaga) log(`Bramka wejscia: UWAGA — ${bramkaSpojnosci.uwaga}`)
if (bramkaSpojnosci.stop) {
  return await stopRun({ ...bramkaSpojnosci.stop, stan })
}
if (wejscie.commitZadania) {
  const commitZadania = await zacommitujKatalogZadania(`docs(${stan.nazwaZadania}): zmiany w katalogu zadania przed runem`, 'start:commit-zadania')
  if (!commitZadania || !commitZadania.zacommitowano || commitZadania.brudnePozaZadaniem.length) {
    return await stopRun({
      powod: `niezacommitowane zmiany w katalogu zadania — commit na starcie sie nie udal${commitZadania && commitZadania.brudnePozaZadaniem.length ? ` (poza zadaniem: ${commitZadania.brudnePozaZadaniem.join(', ')})` : ''}`,
      naprawa: `Zacommituj recznie: \`git add ${sciezka}/ && git commit -m "docs(${stan.nazwaZadania}): zmiany w katalogu zadania"\`, potem swiezy run: ${komendaSwiezegoRunu(sciezka)}`,
      stan,
    })
  }
  log(`Bramka wejscia: zmiany w katalogu zadania zacommitowane (${commitZadania.commit || 'brak hasha'})`)
}
// Bloker pierwszej fazy kolejki (P25 A1) przed testami startu, srodowiskiem E2E i rozgrzewka — STOP tani i z dokladnym
// powodem; fazy dalsze sprawdza petla przed kazda faza.
const pierwszaFaza = stan.fazy.find((f) => f.execute === 'pending' || f.review === 'pending' || f.fix === 'pending')
const blokerStartu = pierwszaFaza ? decyzjaBlokeraFazy(pierwszaFaza.numer, stan.wejscie.blokery, sciezka) : null
if (blokerStartu) {
  return await stopRun({ ...blokerStartu, faza: pierwszaFaza.numer, stan })
}
if (wejscie.testyStartu) {
  const testy = await agent(testyStartuPrompt(), { schema: TESTY_STARTU, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: 'start:testy' })
  const d = decyzjaTestowStartu(testy, sciezka)
  if (d.stop) return await stopRun({ ...d.stop, stan })
  if (d.uwaga) log(`Bramka wejscia: ${d.uwaga}`)
  if (d.cache) {
    stan.bazaZielona = d.cache
    log(`Bramka wejscia: zielony start (${testy.komenda}) na ${d.cache.sha}`)
    // Zapisuje e2e:start (nastepny agent); STOP srodowiska E2E commituje katalog zadania, wiec swiezy run wezmie wynik z cache.
    oznaczStan()
  }
}

// Stan sprzed P8 (P3 na liscie fixa): P3 do known-issues, potem stan bez nich. Bez zapisu P3 zniknelyby przy wznowieniu.
const p3ZeStanu = odlozP3ZeStanu(stan.fazy)
if (p3ZeStanu.odlozone.length) {
  const zapisP3 = await agent(p3KnownIssuesPrompt(sciezka, p3ZeStanu.odlozone), { schema: P3_KNOWN_ISSUES, agentType: 'klasa-mechaniczny', label: 'start:p3-known-issues' })
  if (!zapisP3 || !zapisP3.zapisano) {
    return await stopRun({
      powod: `stan sprzed zmiany fixa trzyma P3 na liscie fixa (fazy ${p3ZeStanu.odlozone.map((o) => o.faza).join(', ')}), a zapis do known-issues.md sie nie udal`,
      naprawa: `Sprawdz ${sciezka}/known-issues.md i odpal swiezy run: ${komendaSwiezegoRunu(sciezka)}`,
      stan,
    })
  }
  stan.fazy = p3ZeStanu.fazy
  oznaczStan()
  log(`Stan sprzed zmiany fixa: ${p3ZeStanu.odlozone.reduce((n, o) => n + o.findingi.length, 0)}x P3 przeniesione do known-issues (fix naprawia P1/P2)`)
}

// Filar 2: kolejka liczona w JS ze stanu — zero interpretacji LLM.
kolejka = stan.fazy
  .filter((f) => f.execute === 'pending' || f.review === 'pending' || f.fix === 'pending')
  .map((f) => f.numer)

log(`Autopilot: ${stan.nazwaZadania} (stan: ${stan.zrodloStanu}) — fazy do wykonania: ${kolejka.join(', ') || 'brak'}`)

// Zapis zapasowy: tani leaf-agent (haiku) przed pod-workflowem i po niepotwierdzonym zapisie nastepcy. Best-effort z ostrzezeniem.
async function zapiszStan(tresc) {
  let w = await agent(zapiszStanPrompt(sciezka, tresc), { schema: ZAPIS_STANU, agentType: 'klasa-mechaniczny', label: 'stan:zapis' })
  // Nieudany zapis LUB plik, ktory nie sparsowal sie z dysku, to ten sam problem: stanu na dysku NIE MA.
  // Jedna ponowna proba (na modelu glownym — haiku wlasnie pokazal, ze nie uniosl przepisania tresci).
  if (!w || !w.zapisano || w.poprawnyJson === false) {
    log(`Zapis .autopilot-state.json nieudany (${!w ? 'agent null' : w.poprawnyJson === false ? 'plik nie parsuje sie jako JSON' : 'zapisano=false'}) — ponawiam raz`)
    w = await agent(zapiszStanPrompt(sciezka, tresc), { schema: ZAPIS_STANU, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: 'stan:zapis:retry' })
  }
  if (!w || !w.zapisano || w.poprawnyJson === false) {
    log('OSTRZEZENIE: .autopilot-state.json NIE zostal poprawnie zapisany po 2 probach — resume bedzie polegac na parse md, a uszkodzony plik moze wywrocic nastepny bootstrap. Sprawdz go recznie przed kolejnym runem.')
  }
}

// Stan fazy (P7): oznaczStan() liczy tresc w JS po kazdej zmianie stanu; zapisuje ja nastepny agent z doklejonym blokiem
// (zeStanem + potwierdzStan). Przed pod-workflowem zalegly stan idzie do agenta stan:zapis; po complete-wf zapisu nie ma.
function oznaczStan() {
  stan.losoweTesty = losoweDoStanu()
  stanDoZapisu = trescStanu(stan)
}

/** Losowe testy zadania: z pliku stanu (runy zatrzymane wczesniej) i z tego runu. @returns {{ plik: string, testy: string[] }[]} */
function losoweDoStanu() {
  if (losoweRozliczone) return []
  const zebrane = new Map((stan.losoweTesty || []).filter((t) => sciezkaTestu(t.plik)).map((t) => [t.plik, t.testy]))
  for (const plik of flakiRunu) zebrane.set(plik, [...new Set([...(zebrane.get(plik) || []), ...(losoweRunu.get(plik) || [])])])
  return [...zebrane].map(([plik, testy]) => ({ plik, testy }))
}

function oznaczLosowe() {
  if (JSON.stringify(losoweDoStanu()) !== JSON.stringify(stan.losoweTesty || [])) oznaczStan()
}

// Punkt 40: decyzje operatora ida na dysk w chwili powstania. Nieudany zapis nie zatrzymuje runu (pozycja zostaje w raporcie
// runu), ale wychodzi w logu, bo smoke i swiezy run czytaja decyzje z pliku.
// Zwraca true, gdy wiersze sa w pliku (albo nie bylo czego zapisac). Nieudany zapis dopisuje wiersze do decyzjeNiezapisane.
async function zapiszDecyzje(numerFazy, zrodlo, pozycje) {
  if (!pozycje.length) return true
  const wiersze = pozycje.map((p) => wierszDecyzji(numerFazy, zrodlo, p))
  const zapis = await agent(decyzjeKnownIssuesPrompt(sciezka, numerFazy, wiersze), { schema: P3_KNOWN_ISSUES, agentType: 'klasa-mechaniczny', label: `decyzje:zapis:faza-${numerFazy}` })
  if (!zapis || !zapis.zapisano) {
    decyzjeNiezapisane.push(...wiersze.map((w) => w.replace(/^- /, '')))
    log(`Faza ${numerFazy}: UWAGA — ${pozycje.length} decyzji operatora (${zrodlo}) nie zapisano w ${sciezka}/known-issues.md; zostaja tylko w raporcie tego runu (nastepneKroki, decyzjeNiezapisane)`)
    return false
  }
  log(`Faza ${numerFazy}: ${pozycje.length} decyzji operatora (${zrodlo}) w sekcji „Decyzje operatora” known-issues${zapis.commit ? ` (${zapis.commit})` : ''}`)
  return true
}

function zeStanem(polecenie) {
  if (!stanDoZapisu) return polecenie
  stanDoklejony = stanDoZapisu
  stanDoZapisu = null
  return `${polecenie}\n\nPrzed zadaniem opisanym wyzej wykonaj zapis stanu. Ten zapis jest czescia zadania, takze gdy polecenie wyzej zabrania zmian w plikach.\n${blokZapisuStanu(sciezka, stanDoklejony)}`
}

async function potwierdzStan(wynik) {
  const tresc = stanDoklejony
  stanDoklejony = null
  if (!tresc || zapisPotwierdzony(wynik)) return
  log(`Zapis stanu doklejony do agenta niepotwierdzony (${wynik ? `stanZapisany=${wynik.stanZapisany}` : 'agent null'}) — zapis zapasowy`)
  await zapiszStan(tresc)
}

async function zapiszZaleglyStan() {
  if (!stanDoZapisu) return
  const tresc = stanDoZapisu
  stanDoZapisu = null
  await zapiszStan(tresc)
}

// Srodowisko E2E PRZED warmupem (P14): jedno polecenie skryptu — czy zadanie potrzebuje przegladarki, sprawdzenie .env.e2e
// (sekcja Doctor) i start serwera aplikacji. Scenariusze [E2E] przy niesprawnym srodowisku = STOP przed faza 1 z naprawa ze skryptu,
// nigdy cicha degradacja do recznego. Agent zapisuje tez stan zalegly po bramce wejscia.
// Projekt od zera (P17, vibersi): repo bez aplikacji = start odroczony zamiast STOP-u (rozpoznanie po strukturze repo w skrypcie).
let e2eStart = await agent(zeStanem(e2eStartPrompt(sciezka)), { schema: E2E_START, agentType: 'klasa-mechaniczny', label: 'e2e:start', phase: 'Bootstrap' })
await potwierdzStan(e2eStart)
if (!e2eStart) {
  log('E2E start: agent zwrocil null — retry raz')
  e2eStart = await agent(e2eStartPrompt(sciezka), { schema: E2E_START, agentType: 'klasa-mechaniczny', label: 'e2e:start:retry', phase: 'Bootstrap' })
}
e2eStart = startZeSkryptu(e2eStart)
const srodowiskoStartu = decyzjaSrodowiskaE2e(e2eStart, sciezka)
// Takze przy STOP-ie startu: canary pada PO podniesieniu serwera (start.mjs zwraca wtedy serwer 'uruchomione').
if (e2eStart && e2eStart.serwer === 'uruchomione') srodowiskoZostawione = true
log(`E2E start: ${e2eStart ? `${e2eStart.status} (serwer: ${e2eStart.serwer}, scenariusze: ${e2eStart.scenariusze}) — ${e2eStart.detal}` : 'agent zwrocil null 2x'}`)
if (srodowiskoStartu.stop) {
  return await stopRun({ ...srodowiskoStartu.stop, e2eStart, stan })
}
// Srodowisko w runie: 'gotowe' | 'pominieto' | 'odroczone' (projekt od zera) | 'martwe' (awaria — srodowiskoPoReview, restart);
// review-wf daje testerowi przegladarke tylko przy 'gotowe'. Przy srodowisku w runie kazda faza zaczyna review od restartu
// serwera (P17): serwer z bootstrapu nie widzial plikow konfiguracji powstalych w fazach (vibersi: 500 w fazie 4). Awaria
// z review albo fixa trwa do nastepnej fazy (restart ja zdejmuje); serwer, ktory nie wstal po restarcie — do konca runu.
let srodowiskoE2E = srodowiskoStartu.srodowisko
const bazaE2e = srodowiskoStartu.bazaE2e
const e2eWRunie = srodowiskoStartu.aktywne
let e2eTrwaleMartwe = false
let serwerNasz = Boolean(e2eStart) && e2eStart.serwer === 'uruchomione'
// Telemetria run.e2eSrodowisko: czy ktoras faza miala przegladarke (stan ostatniej fazy mowi tylko o niej).
let e2eBylaPrzegladarka = srodowiskoE2E === 'gotowe'

// Filar 1: rozgrzewka cache vitest — PO bramce E2E (tani gate first). Self-skip gdy brak vitest; warm = sekundy.
// Chroni tez walidacje koncowa przy pustej kolejce (np. resume po ukonczonych fazach na zimnej maszynie).
const warmup = await agent(warmupPrompt(sciezka), { schema: WARMUP_RESULT, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: 'warmup:vitest', phase: 'Bootstrap' })
if (!warmup) {
  return await stopRun({ ...stopBrakOdpowiedzi('rozgrzewka nie zwrocila wyniku (agent null)', sciezka), stan })
}
log(`Rozgrzewka: ${warmup.status} — ${warmup.detal} (zimny: ${warmup.czasZimnySek ?? 'n/a'}s, kontrolny: ${warmup.czasKontrolnySek ?? 'n/a'}s)`)
// Warmup to OPTYMALIZACJA, nie warunek poprawnosci — 'niepowodzenie' degraduje z ostrzezeniem,
// nie zatrzymuje runu (prog <60s kontrolnego biegu jest maszyno-zalezny; na wolnym sprzecie
// poprawny cache potrafi go przekroczyc). Agenci faz i tak maja BLOK_DLUGIE_KOMENDY (zimny bieg w tle).
if (warmup.status === 'niepowodzenie') {
  log(`OSTRZEZENIE: rozgrzewka cache niepotwierdzona (${warmup.detal}) — kontynuuje; agenci faz musza scisle stosowac procedure tla dla zimnych biegow`)
}

for (const numerFazy of kolejka) {
  const faza = stan.fazy.find((f) => f.numer === numerFazy)
  if (!faza) {
    return await stopRun({ powod: `kolejka zawiera faze ${numerFazy} nieobecna w fazy[] — niespojny stan bootstrapu`, raporty })
  }
  phase(`Faza ${numerFazy}`)
  const bloker = decyzjaBlokeraFazy(numerFazy, stan.wejscie.blokery, sciezka)
  if (bloker) {
    return await stopRun({ ...bloker, faza: numerFazy, raporty })
  }
  let gateFazy = 'CZYSTE'
  let cykle = 0
  let e2eSync = null
  let advisorsFazy = null
  // Ogon logu restartu, po ktorym serwer nie wstal (P17) — wejscie correctness: serwer polozony kodem fazy to defekt.
  let restartBlad = null
  // Obcy serwer na porcie E2E po restarcie (P19) — przyczyna trybu bez przegladarki dla testera (powod linii [Manual]).
  let przyczynaBezPrzegladarki = null
  // Sygnatury blokera srodowiska stacku z adaptera (D12) — z JSON-u restartu do detekcji w review fazy.
  let sygnaturyBlokera = []
  // Metryki fazy: przy resume review moze byc juz 'done' i review-wf sie NIE odpali — wtedy liczniki
  // i przebieg czytamy z faza.metryki utrwalonych w stanie (bez tego telemetria dostawala null).
  const metrykiZeStanu = faza.metryki || {}
  let licznikiFazy = metrykiZeStanu.liczniki || null
  let przebiegFazy = metrykiZeStanu.przebieg || null
  let fixInfo = null
  // Wynik kontroli diffu naprawczego (plan B5) — do raportu fazy i telemetrii.
  let kontrolaFixa = null
  // Punkt 4: naprawy z testem czerwonym przed poprawka (P1 i P2 osi poprawnosci i bezpieczenstwa) — raport fazy, podsumowanie, telemetria.
  let testyPrzed = null
  // Nowe review = nowe findingi; bez niego fix wznawia te same, co przerwane podejscie (polaczTestyPrzed).
  const reviewWTymRunie = faza.review === 'pending'
  // Paczka 4: wynik bramek domkniecia do raportu fazy i telemetrii. Faza wznowiona po execute go nie ma (null); skrot do podsumowania
  // zadania (sekcja „Kontrole, które nie działały”) lezy w stanie: faza.kontrole.
  let bramkiFazy = null
  let doDecyzjiOperatora = []
  // Weryfikacja partii, punkt 48 (pokrewne; decyzja 4 planu poprawek): decyzja autopilota to otwarta sprawa fazy jak decyzja fixa,
  // a faza z nia miala gate CZYSTE. `exec` zyje tylko w galezi execute, wiec liczbe trzymamy tu i w stanie fazy (punkt 57):
  // faza wznowiona od review albo po przerwanym execute bierze licznik ze stanu.
  let decyzjeAutopilotaFazy = decyzjeAutopilotaPoExecute(faza, null)

  // 1) EXECUTE — tylko gdy pending (resume nigdy nie powtarza ukonczonego execute, w tym migracji).
  // Dossier fazy z domkniecia (P7) idzie do review; faza wznowiona z execute: done go nie ma — review-wf odtwarza je
  // zapasowym agentem (kod mogl sie zmienic po STOP-ie, plik w /tmp bylby nieaktualny) z baza fazy utrwalona w stanie.
  // Stan „execute done” z baza zapisuje domkniecie execute-wf (args.stanPoExecute); bez potwierdzenia — zapis zapasowy.
  let dossierZExecute = null
  if (faza.execute === 'pending') {
    await zapiszZaleglyStan()
    // Baza ze stanu (execute przerwany po czesci pracy) idzie do execute-wf: wznowienie nie liczy bramek i dossier od HEAD-u po zmianach fazy.
    const exec = await workflow('dev-docs-execute-wf', { sciezka, faza: numerFazy, baza: faza.baza || null, iuUkonczone: faza.iuUkonczone || [], stanPoExecute: trescStanu(stanPoExecute(stan, numerFazy)), uwagaOdNumeru: wolnyNumerUwagi(faza.uwagi) })
    odnotujFlaki(flakiRunu, exec, `execute fazy ${numerFazy}`)
    // Punkt 41, krok 6: wybory builderow przy sprzecznosci zrodel (HIERARCHIA ZRODEL) ida do known-issues zaraz po execute,
    // takze przed STOP-em — swiezy run i smoke czytaja je z pliku, a review traktuje opisane odstepstwo jako decyzje, nie blad.
    await zapiszDecyzje(numerFazy, 'autopilot', exec && Array.isArray(exec.decyzjeAutopilota) ? exec.decyzjeAutopilota : [])
    decyzjeAutopilotaFazy = decyzjeAutopilotaPoExecute(faza, exec)
    const licznikDecyzjiZmieniony = decyzjeAutopilotaFazy !== (faza.decyzjeAutopilota || 0)
    if (licznikDecyzjiZmieniony) faza.decyzjeAutopilota = decyzjeAutopilotaFazy
    // Uwagi builderow ida do stanu takze przed STOP-em execute: jednostki ukonczone przed przerwaniem swiezy run pomija.
    const uwagiPo = uwagiPoExecute(faza.uwagi, exec)
    const uwagiZmienione = JSON.stringify(uwagiPo) !== JSON.stringify(faza.uwagi || [])
    if (uwagiZmienione) faza.uwagi = uwagiPo
    if (!exec || exec.status !== 'completed') {
      // Baza fazy zostaje w stanie takze przy execute bez „completed”: domkniecie moglo juz zacommitowac faze (porazka bramki po
      // commicie), a swiezy run bez bazy dalby review diff od galezi glownej (pilot Nawykometr, run 2: 585 plikow zamiast 8).
      const bazaZExecute = Boolean(exec && exec.baza && !faza.baza)
      if (bazaZExecute) faza.baza = exec.baza
      // Jednostki zapisane domknieciem czesciowym (punkt 34): swiezy run pomija je i zaczyna od przerwanej.
      const ukonczoneZExecute = Boolean(exec && Array.isArray(exec.iuUkonczone) && exec.iuUkonczone.length > (faza.iuUkonczone || []).length)
      if (ukonczoneZExecute) faza.iuUkonczone = exec.iuUkonczone
      // Domkniecie mialo zapisac stan tylko przy completed; gdy mimo to potwierdzilo zapis, STOP nadpisuje go stanem z pamieci.
      if (bazaZExecute || ukonczoneZExecute || licznikDecyzjiZmieniony || uwagiZmienione || (exec && exec.stanZapisany)) oznaczStan()
      const powodExecute = `execute fazy ${numerFazy} zwrocil "${exec ? exec.status : 'null'}"${exec && exec.problem ? `: ${exec.problem}` : ''}${opisCzesciowego(exec)}`
      // Po zapisanym domknieciu czesciowym zostaje swiezy run (opisCzesciowego): jednostki ukonczone sa juz w commicie i w stanie.
      const doWznowienia = !exec || (exec.brakOdpowiedzi && !(exec.czesciowe && exec.czesciowe.zacommitowano))
      return await stopRun({ ...(doWznowienia ? stopBrakOdpowiedzi(powodExecute, sciezka) : { powod: powodExecute }), faza: numerFazy, exec, raporty })
    }
    faza.execute = 'done'
    delete faza.iuUkonczone
    bramkiFazy = exec.bramki || null
    faza.kontrole = kontroleDoStanu(bramkiFazy)
    if (!faza.kontrole.length) delete faza.kontrole
    // Planner bez pracy (`poza`, faza zrobiona przed STOP-em) nie zna bazy: zostaje ta ze stanu.
    faza.baza = exec.baza || faza.baza || null
    dossierZExecute = exec.dossier || null
    if (!zapisPotwierdzony(exec)) {
      log(`Faza ${numerFazy}: domkniecie nie potwierdzilo zapisu stanu — zapis zapasowy`)
      await zapiszStan(trescStanu(stan))
    }
    // Domkniecie zapisalo stan sprzed execute (bez licznika decyzji tej fazy, uwagi dolozylo): dopisuje go nastepny agent. Samych kontroli
    // tu nie oznaczamy: sa w kazdej fazie, wiec przed review ruszalby osobny agent. Zapisuje je review albo STOP przed jego wynikiem.
    if (licznikDecyzjiZmieniony) oznaczStan()
    log(`Faza ${numerFazy}: Execute OK (${exec.iu.length} IU)`)
  }

  // 2) REVIEW — tylko gdy pending. Faza ukonczona z otwartymi findingami idzie PROSTO do fix (Bug 1).
  if (faza.review === 'pending') {
    // Findingi z PRZERWANEGO podejscia do tej fazy (STOP na blokerze srodowiska albo padzie testera
    // E2E zostawia review=pending z niepusta lista). Zapamietane PRZED review, bo `faza.otwarteFindingi`
    // zaraz zostanie nadpisane wynikiem nowego przebiegu — patrz polaczFindingiPoPowtorce (audyt N2).
    const findingiPrzedPowtorka = faza.otwarteFindingi.slice()
    // Sync bazy e2e per faza PO execute (migracje fazy powstaja w execute, db push jest
    // przyrostowy — brak nowych migracji = no-op). Niepowodzenie nie blokuje review:
    // tester E2E trafi na brak danych i sklasyfikuje OPERATOR, a detal (np. blad SQL
    // migracji = potencjalny defekt kodu!) zostaje w logu i raporcie fazy dla operatora.
    if (e2eWRunie && !e2eTrwaleMartwe) {
      let restart = await agent(e2eRestartPrompt(sciezka, numerFazy), { schema: E2E_RESTART, agentType: 'klasa-mechaniczny', label: `e2e:restart:faza-${numerFazy}` })
      if (!restart) {
        log(`E2E restart fazy ${numerFazy}: agent zwrocil null — retry raz`)
        restart = await agent(e2eRestartPrompt(sciezka, numerFazy), { schema: E2E_RESTART, agentType: 'klasa-mechaniczny', label: `e2e:restart:faza-${numerFazy}` })
      }
      const po = srodowiskoPoRestarcie(restart && restart.stdout)
      const stopPrzebudowy = decyzjaPrzebudowy(po, numerFazy, sciezka)
      if (stopPrzebudowy) {
        oznaczStan()
        return await stopRun({ ...stopPrzebudowy, faza: numerFazy, raporty })
      }
      sygnaturyBlokera = sygnaturyZRestartu(restart && restart.stdout)
      if (po.srodowisko) srodowiskoE2E = po.srodowisko
      if (po.srodowisko === 'gotowe') e2eBylaPrzegladarka = true
      if (po.srodowisko === 'martwe' && po.przyczyna) przyczynaBezPrzegladarki = po.przyczyna
      else if (po.srodowisko === 'martwe') restartBlad = po.detal
      if (po.trwale) e2eTrwaleMartwe = true
      if (po.nasz) { serwerNasz = true; srodowiskoZostawione = true }
      log(`E2E restart fazy ${numerFazy}: ${po.srodowisko || 'bez zmian'} — ${po.detal}${po.trwale ? ' (serwer nie odpowiada w limicie startu — do konca runu tester bez przegladarki)' : ''}`)
    }
    // db-sync zalezy od bazy e2e, nie od serwera: migracje i advisors biegna takze w zadaniu bez scenariuszy i po awarii serwera.
    // Advisors od bazy poprzedniej fazy: migracje dodane przez jej fix wchodza do bazy e2e dopiero teraz (db push --include-all).
    if (bazaE2e) {
      const poprzednia = stan.fazy.find((f) => f.numer === numerFazy - 1)
      e2eSync = await agent(e2eDbSyncPrompt(sciezka, numerFazy, (poprzednia && poprzednia.baza) || faza.baza || null), { schema: E2E_DB_SYNC_RESULT, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: `e2e:db-sync:faza-${numerFazy}` })
      log(`E2E db-sync fazy ${numerFazy}: ${e2eSync ? `${e2eSync.status} — ${e2eSync.detal}` : 'agent zwrocil null'}`)
      // Po nieudanym db push baza nie ma migracji fazy — lint takiej bazy dalby „ok”, a security pominelby RLS (recenzja P17).
      advisorsFazy = e2eSync && e2eSync.status !== 'niepowodzenie' ? advisorsZWyniku(e2eSync.advisors) : null
      log(`Advisors bazy e2e fazy ${numerFazy}: ${advisorsFazy ? `${advisorsFazy.status} — ${advisorsFazy.detal}` : 'brak wyniku (db-sync nieudany albo advisors nie biegl) — security sprawdza migracje recznie'}`)
    }
    await zapiszZaleglyStan()
    const review = await workflow('dev-docs-review-wf', {
      sciezka,
      faza: numerFazy,
      poprzednieFindingi: faza.otwarteFindingi.length ? faza.otwarteFindingi : null,
      dossier: dossierZExecute,
      // Baza fazy ze stanu (P7): zapasowy agent dossier po STOP-ie miedzy execute a review liczy diff od niej, nie od main.
      baza: faza.baza || null,
      // Status srodowiska przegladarkowego (2026-07-30): routing v2 sam z diffu NIE wie, czy przegladarka
      // stoi, wiec w runie rownolegle-joby (faza 1) przywolal testera przy e2eSrodowisko: "pominieto"
      // — wynik 1 passed / 1 failed / 3 skipped. Z tym sygnalem review-wf da mu tryb bez przegladarki.
      srodowiskoE2E,
      // Lint bazy e2e po migracjach fazy (P17) — wejscie security; null = advisors nie biegl (security sprawdza recznie).
      advisors: advisorsFazy,
      // Serwer nie wstal po restarcie przed testerem (P17) — ogon logu dla correctness; null = restart udany albo nie biegl.
      restartE2e: restartBlad,
      // Obcy serwer na porcie E2E (P19) — tester wpisuje te przyczyne w powod SKIP-ow; null = brak obcego serwera.
      przyczynaBezPrzegladarki,
      // Sygnatury blokera srodowiska stacku (D12) — polityka stop-rebuild zatrzymuje run po review; [] = sygnatury rdzenia.
      sygnaturyBlokera,
      // Otwarte uwagi agentow budujacych tej fazy i faz wczesniejszych — rozlicza je recenzent zgodnosci z planem.
      uwagi: uwagiDoReview(stan.fazy, numerFazy),
    })
    odnotujFlaki(flakiRunu, review, `review fazy ${numerFazy}`)
    if (!review) {
      oznaczStan()
      return await stopRun({ ...stopBrakOdpowiedzi(`review fazy ${numerFazy} zwrocil null`, sciezka), faza: numerFazy, raporty })
    }
    // Reviewerzy bez wyniku mimo ponowienia: osie niesprawdzone. Review zostaje pending, nic nie idzie do fixa ani known-issues.
    if (review.brakReviewerow) {
      const { osie, zIlu } = review.brakReviewerow
      oznaczStan()
      return await stopRun({
        ...stopBrakOdpowiedzi(`Faza ${numerFazy}: kod NIE jest sprawdzony — ${osie.length} z ${zIlu} reviewerow nie oddalo wyniku mimo ponowienia (${osie.join(', ')}); review pozostaje pending`, sciezka),
        faza: numerFazy, raporty,
      })
    }
    // Scribe padl 2x: raport review-faza-N.md i sekcja "Do poprawy" NIE powstaly. Nie oznaczamy
    // review=done (utrwalone done nigdy juz nie odtworzy raportu) — STOP; kolejny run powtorzy review.
    if (review.scribeFail) {
      oznaczStan()
      return await stopRun({
        ...stopBrakOdpowiedzi(`Faza ${numerFazy}: scribe padl 2x — kod sprawdzony (findingi w wyniku), ale raport review-faza-${numerFazy}.md nie zostal zapisany; review pozostaje pending`, sciezka),
        faza: numerFazy, findings: review.findings, raporty,
      })
    }
    // Bloker srodowiska z polityka stop-rebuild (D12): restart serwera nie przebuduje binarki — STOP przed zamknieciem review.
    const stopBlokera = decyzjaBlokeraSrodowiska(review, numerFazy, sciezka)
    if (stopBlokera) {
      oznaczStan()
      return await stopRun({ ...stopBlokera, faza: numerFazy, findings: review.findings, raporty })
    }
    // Awaria E2E w trakcie runu (P14, PANEL-WEJSCIE §2 pkt 6) nie zatrzymuje runu. Review-wf przeniosl juz scenariusze fazy
    // na [Manual] z powodem (skrypt ksiegowania): bloker srodowiska -> przyczyna srodowisko, pad testera -> tester-padl.
    // Po blokerze faza idzie bez przegladarki do fixa; nastepna faza zaczyna od restartu serwera (P17).
    srodowiskoE2E = srodowiskoPoReview(srodowiskoE2E, review)
    if (review.blokerSrodowiska && review.blokerSrodowiska.wykryty) {
      log(`Faza ${numerFazy}: srodowisko E2E padlo w trakcie runu (${review.blokerSrodowiska.klasa}): "${review.blokerSrodowiska.dowod}". Scenariusze fazy na [Manual] z powodem; do nastepnej fazy (restart) tester bez przegladarki.`)
    }
    if (review.e2eTesterFail) {
      log(`Faza ${numerFazy}: tester E2E ${(review.przebieg && review.przebieg.e2eStatus) || 'padl 2x'} — scenariusze fazy na [Manual] (tester-padl), run idzie dalej`)
    }
    // Filar 3: liczniki/gate w JS z findings[].
    const liczniki = policzFindingi(review.findings)
    log(`Review fazy ${numerFazy}: P1=${liczniki.p1} P2=${liczniki.p2} P3=${liczniki.p3} OPERATOR=${liczniki.operator} DECYZJA=${liczniki.decyzje}`)
    licznikiFazy = liczniki
    przebiegFazy = review.przebieg || null
    if (przebiegFazy) {
      const skrot = skrotPrzebiegu(przebiegFazy)
      const pom = skrot.pominieci.length ? skrot.pominieci.join(',') : 'brak'
      log(`Routing fazy ${numerFazy}: pominieci=${pom}; tester E2E=${skrot.e2eTryb || 'n/a'}; findingi ${przebiegFazy.znalezione}->${przebiegFazy.poDedupSem} po dedupie, obalone ${przebiegFazy.obalone}/${przebiegFazy.weryfikowane}; E2E: ${przebiegFazy.e2eStatus || 'n/a'} (${przebiegFazy.e2eCheckboxy ?? '?'} checkboxow, PASS/FAIL/SKIP ${przebiegFazy.e2ePass ?? 0}/${przebiegFazy.e2eFail ?? 0}/${przebiegFazy.e2eSkip ?? 0})`)
    }
    faza.review = 'done'
    // Metryki utrwalone w stanie — zrodlo dla telemetrii po resume (review sie wtedy nie powtarza).
    // Skrot zgodny z METRYKI_FAZY: same liczby do strojenia progow. Pelny przebieg (flagi warstw,
    // lista aktywnych) zostaje w raporcie review-faza-N.md, zeby nie puchl plik stanu.
    faza.metryki = { liczniki, przebieg: skrotPrzebiegu(przebiegFazy) }
    faza.otwarteFindingi = polaczFindingiPoPowtorce(otwartePoReview(review.findings), findingiPrzedPowtorka)
    faza.fix = faza.otwarteFindingi.length ? 'pending' : 'none'
    const rozliczenieUwag = review.uwagi || []
    przeliczUwagi(stan.fazy, (u) => uwagaPoReview(u, rozliczenieUwag, faza.otwarteFindingi))
    if (rozliczenieUwag.length) log(`Faza ${numerFazy}: uwagi agentow budujacych po review: ${rozliczenieUwag.map((u) => `${u.id} ${u.status}${u.powod ? ` (${u.powod})` : ''}`).join('; ')}`)
    oznaczStan()
  }

  // 3) FIX — bez re-review; gate z self-reportu + lista findingow przekazana wprost (md tylko jako widok).
  if (faza.fix === 'pending') {
    // Stan po review (fix pending) zapisuje agent fixa (P7).
    const fix = await agent(zeStanem(fixPrompt(sciezka, numerFazy, faza.otwarteFindingi, srodowiskoE2E)), { schema: FIX_RESULT, agentType: 'klasa-naprawiacz', effort: 'high', label: `fix:faza-${numerFazy}` })
    odnotujFlaki(flakiRunu, fix, `fix fazy ${numerFazy}`)
    await potwierdzStan(fix)
    if (!fix) {
      return await stopRun({ ...stopBrakOdpowiedzi(`fix fazy ${numerFazy} zwrocil null`, sciezka), faza: numerFazy, raporty })
    }
    cykle = 1
    fixInfo = { naprawione: fix.naprawione, nierozwiazaneP2: fix.nierozwiazaneP2, perOs: naprawionePerOs(faza.otwarteFindingi, fix.zostaly), blizniaki: (fix.blizniaki || []).reduce((n, b) => n + b.poprawione.length, 0) }
    log(`Fix fazy ${numerFazy}: naprawiono ${fix.naprawione}, nierozwiazane P1=${fix.nierozwiazaneP1} P2=${fix.nierozwiazaneP2}, walidacja ${fix.walidacja}`)
    const blizniaki = Array.isArray(fix.blizniaki) ? fix.blizniaki : []
    if (blizniaki.length) {
      const poprawione = blizniaki.flatMap((b) => b.poprawione)
      const poza = blizniaki.flatMap((b) => b.pozaZadaniem)
      log(`Fix fazy ${numerFazy}: ten sam blad w innych miejscach — poprawione ${poprawione.length}${poprawione.length ? ` (${poprawione.join(', ')})` : ''}, poza zadaniem ${poza.length}`)
    } else if (faza.otwarteFindingi.some((f) => f.typ === 'KOD')) {
      log(`Fix fazy ${numerFazy}: UWAGA — fix nie podal, czy szukal tego samego bledu w innych plikach zadania (blizniaki[] puste)`)
    }
    if (fix.serwerE2e === 'martwy') {
      srodowiskoE2E = 'martwe'
      log(`Faza ${numerFazy}: serwer E2E nie wstal po padzie (fix) — scenariusze na [Manual], do nastepnej fazy (restart) tester bez przegladarki`)
    }

    // Guard plikow binarnych PRZED gate'em walidacji: uszkodzony plik zrodlowy jest PRZYCZYNA,
    // a typecheck/testy failuja wtornie — na "walidacja FAIL" operator szuka defektu logiki zamiast
    // uszkodzonego pliku. Run team-os-onboarding-instalatory (2026-07-26): surowe bajty sterujace
    // wpisane do scripts/inbox/invite.mjs zabily 6 kolejnych agentow na Read (APIError) i caly run.
    // Semantyka jak w sasiednich STOP-ach: fix zostaje 'pending', wiec swiezy run wraca wprost do fixa.
    const plikiBinarne = fix.plikiBinarne || []
    if (plikiBinarne.length) {
      oznaczStan()
      return await stopRun({
        powod: `Faza ${numerFazy}: po fixie git widzi jako BINARNE pliki, ktore powinny byc tekstem: ${plikiBinarne.join(', ')}. Najprawdopodobniej wpisano do nich SUROWE bajty sterujace zamiast sekwencji ucieczki (np. literalny U+001F zamiast \\x1f w regexie). Kazdy kolejny agent, ktory zrobi Read takiego pliku, rozlaczy sie na APIError — pipeline bedzie umieral w kolko, dopoki plik nie zostanie naprawiony.`,
        naprawa: `Napraw ${plikiBinarne.join(', ')} POZA pipelinem i NIE otwieraj ich Readem (to samo rozlaczenie dotyczy kazdej sesji): albo cofnij zmiane (\`git checkout <commit-sprzed-fixa> -- <plik>\`), albo przepisz plik od nowa z sekwencjami ucieczki (\\x00-\\x1f\\x7f-\\x9f zamiast literalnych bajtow). Potwierdz \`file <plik>\` = "... text" i \`git diff --numstat\` = liczby zamiast "-", zacommituj, potem odpal SWIEZY run (te same args, BEZ resumeFromRunId).`,
        faza: numerFazy, fix, plikiBinarne, raporty,
      })
    }

    if (fix.walidacja === 'NIE-URUCHOMIONO') {
      // Kod jest zacommitowany, tylko niesprawdzony: pusta lista przy fix=pending to dla swiezego runu faza bez pracy (fix none), wiec naprawa sie nie powtarza.
      faza.otwarteFindingi = []
      // Naprawa sie nie powtorzy, wiec jej wynik ksiegujemy przed STOP-em: decyzje do known-issues i rozliczenie uwag.
      const zapisane = await zapiszDecyzje(numerFazy, 'fix', pozycjeOperatora(fix.nienaprawione))
      przeliczUwagi(stan.fazy, (u) => uwagaPoFixie(u, fix, zapisane))
      oznaczStan()
      return await stopRun({ ...stopBezWalidacji(numerFazy, 'fix', fix.walidacjaPrzyczyna), faza: numerFazy, fix, raporty })
    }

    if (fix.walidacja === 'FAIL' || fix.nierozwiazaneP1 > 0) {
      // Stan NIE oznacza fix=done — resume wroci wprost do fixa z ta sama lista.
      oznaczStan()
      return await stopRun({
        powod: fix.nierozwiazaneP1 > 0
          ? `Faza ${numerFazy}: ${fix.nierozwiazaneP1}x P1 nierozwiazane po fixie — wymagana reczna interwencja`
          : `Faza ${numerFazy}: walidacja fixa FAIL — wymagana reczna interwencja`,
        naprawa: 'Po recznej naprawie odpal SWIEZY run (te same args, BEZ resumeFromRunId) — stan wroci wprost do tej fazy z .autopilot-state.json; resume odtworzyloby zcache\'owany FAIL fixa.',
        faza: numerFazy, fix, raporty,
      })
    }

    // KONTROLA DIFFU NAPRAWCZEGO (P8): jeden agent z listami K-1…K-7 katalogu A i bramkami P6 na plikach fixa,
    // zakres z hashy FixResult.commity. Pozycje liczy JS (K-6 z wynikow testow P1 — zastepuje dawny verify-fix).
    // Agent padl = faza idzie dalej bez kontroli (best-effort, jak dotad).
    const zastrzezoneFixa = pozycjeOperatora(fix.nienaprawione)
    doDecyzjiOperatora = zastrzezoneFixa
    // Zapis od razu po fixie: STOP tury poprawkowej (walidacja FAIL albo nieuruchomiona) nie moze zgubic decyzji z fixa.
    const decyzjeFixaZapisane = await zapiszDecyzje(numerFazy, 'fix', zastrzezoneFixa)
    const naprawy = naprawyZTestem(faza.otwarteFindingi, fix)
    const kontrola = await agent(kontrolaFixaPrompt(sciezka, numerFazy, fix.commity, faza.otwarteFindingi, zastrzezoneFixa, blizniaki, naprawy), { schema: KONTROLA_FIXA, agentType: 'klasa-sceptyk', effort: 'medium', label: `fix:kontrola:faza-${numerFazy}` })
    if (!kontrola) log(`Faza ${numerFazy}: kontrola diffu fixa zwrocila null — faza idzie dalej bez kontroli (best-effort)`)
    const doPoprawki = pozycjeKontroliFixa(kontrola, naprawy)
    testyPrzed = testyPrzedPoprawka(faza.otwarteFindingi, kontrola)
    if (testyPrzed.p1.wymagane || testyPrzed.p2.wymagane) faza.testyPrzedPoprawka = polaczTestyPrzed(faza.testyPrzedPoprawka, testyPrzed, reviewWTymRunie)
    // JEDEN cykl poprawkowy, twardo. To kontrola wlasnej roboty pipeline'u, nie kolejna runda review —
    // druga tura zaczelaby scigac wlasny ogon i nie da sie jej ograniczyc niczym poza licznikiem.
    if (doPoprawki.length) {
      log(`Faza ${numerFazy}: kontrola diffu naprawczego zwraca ${doPoprawki.length} pozycji do fixa (jeden cykl):\n  ${doPoprawki.map((p) => `[${p.zrodlo}] ${p.plik} — ${p.opis}`).join('\n  ')}`)
      const poleceniePoprawki = fixPoprawkaPrompt(sciezka, numerFazy, doPoprawki, fix.commity)
      const poprawka = tylkoOpisy(doPoprawki)
        ? await agent(poleceniePoprawki, { schema: FIX_RESULT, agentType: 'klasa-naprawiacz', effort: 'low', label: `fix:poprawka:opisy:faza-${numerFazy}` })
        : await agent(poleceniePoprawki, { schema: FIX_RESULT, agentType: 'klasa-naprawiacz', effort: 'high', label: `fix:poprawka:faza-${numerFazy}` })
      odnotujFlaki(flakiRunu, poprawka, `tura poprawkowa fazy ${numerFazy}`)
      if (!poprawka) {
        log(`Faza ${numerFazy}: tura poprawkowa zwrocila null — pozycje zostaja otwarte, faza idzie dalej (P3-klasa, nie bramka)`)
      } else {
        kontrolaFixa = podsumujKontroleFixa(doPoprawki.length, poprawka)
        const zastrzezonePoprawki = pozycjeOperatora(poprawka.nienaprawione)
        doDecyzjiOperatora = [...doDecyzjiOperatora, ...zastrzezonePoprawki]
        await zapiszDecyzje(numerFazy, 'tura poprawkowa', zastrzezonePoprawki)
        log(`Faza ${numerFazy}: tura poprawkowa — naprawiono ${poprawka.naprawione}/${doPoprawki.length}, walidacja ${poprawka.walidacja}${kontrolaFixa.pominiete.length ? `, pominiete z uzasadnieniem: ${kontrolaFixa.pominiete.length}` : ''}`)
        if (kontrolaFixa.bezSladu > 0) {
          log(`Faza ${numerFazy}: UWAGA — ${kontrolaFixa.bezSladu} pozycji kontroli diffu ani nie naprawiono, ani nie uzasadniono w nienaprawione[]. Walidacja ${poprawka.walidacja} nie mowi nic o tych pozycjach; sprawdz commit "kontrola diffu naprawczego fazy ${numerFazy}".`)
        }
        // Walidacja FAIL po turze poprawkowej JEST bramka: zostawilibysmy faze z niedzialajacym typecheckiem
        // albo czerwonymi testami, a nastepna faza budowalaby na tym.
        if (poprawka.walidacja === 'NIE-URUCHOMIONO') {
          faza.otwarteFindingi = []
          przeliczUwagi(stan.fazy, (u) => uwagaPoFixie(u, fix, decyzjeFixaZapisane))
          oznaczStan()
          return await stopRun({ ...stopBezWalidacji(numerFazy, 'tura poprawkowa', poprawka.walidacjaPrzyczyna), faza: numerFazy, fix, poprawka, raporty })
        }
        if (poprawka.walidacja === 'FAIL') {
          oznaczStan()
          return await stopRun({
            powod: `Faza ${numerFazy}: tura poprawkowa po kontroli diffu naprawczego zakonczyla sie walidacja FAIL — kod fazy zostal w stanie, w ktorym typecheck/testy/build nie przechodza.`,
            naprawa: 'Sprawdz ostatni commit `fix(...): kontrola diffu naprawczego` i doprowadz walidacje do zieleni recznie, potem odpal SWIEZY run (te same args, BEZ resumeFromRunId).',
            faza: numerFazy, fix, poprawka, raporty,
          })
        }
      }
    } else if (kontrola) {
      log(`Faza ${numerFazy}: kontrola diffu naprawczego czysta — zero pozycji z list K-1…K-7 i bramek na plikach fixa`)
    }

    // Decyzja operatora to otwarta sprawa fazy tak samo jak P2 w known-issues (przed punktem 40 fix liczyl ja w nierozwiazaneP2).
    gateFazy = gateZOtwartychSpraw({ nierozwiazaneP2: fix.nierozwiazaneP2, decyzjeOperatora: doDecyzjiOperatora.length, decyzjeAutopilota: decyzjeAutopilotaFazy })
    if (fix.nierozwiazaneP2 > 0) {
      log(`Faza ${numerFazy}: GRACEFUL — ${fix.nierozwiazaneP2}x P2 do known-issues, kontynuuje`)
    }
    faza.fix = 'done'
    faza.otwarteFindingi = []
    przeliczUwagi(stan.fazy, (u) => uwagaPoFixie(u, fix, decyzjeFixaZapisane))
    oznaczStan()
  } else if (faza.fix === 'none') {
    gateFazy = gateZOtwartychSpraw({ decyzjeAutopilota: decyzjeAutopilotaFazy })
  }

  historia[numerFazy] = cykle
  log(`Faza ${numerFazy}: koniec — gate ${gateFazy}, cykle ${cykle}`)
  // przebieg = metryki routingu/dedupu/verify (z review-wf albo ze stanu po resume) — dane do
  // strojenia progow: kogo routing pomija, ile dedup sklei, ile verify obala.
  // cykle zawsze liczba (telemetria faza.cykle); P2 zostawione przez fix sa w fix.nierozwiazaneP2 (wczesniej tekst „1 (graceful P2)” = null w telemetrii).
  raporty.push({
    faza: numerFazy, gate: gateFazy, cykle, liczniki: licznikiFazy, fix: fixInfo, kontrolaFixa, testyPrzedPoprawka: testyPrzed, bramki: bramkiFazy, doDecyzjiOperatora, e2eSync: e2eSync ? `${e2eSync.status}: ${e2eSync.detal}` : 'n/a', przebieg: skrotPrzebiegu(przebiegFazy),
    advisors: advisorsFazy ? { status: advisorsFazy.status, bledy: advisorsFazy.bledy.length, ostrzezenia: advisorsFazy.ostrzezenia.length } : null,
  })
}

// ── Zakonczenie ──────────────────────────────────────────────────────────
phase('Zakonczenie')

// Uwagi agentow budujacych, ktore przeszly wszystkie review bez rozstrzygniecia (IU-10). Statusy zapisuje nastepny agent, wiec
// wznowiony run kroku nie powtarza. Pad agenta nie zamyka uwag: wszystkie staja sie decyzjami operatora.
const nierozliczone = stan.fazy.flatMap((f) => (f.uwagi || []).filter((u) => u.status === 'otwarta' || u.status === 'podjeta'))
if (nierozliczone.length) {
  // Stan ostatniej fazy nie czeka na te kontrole: run ubity w jej trakcie powtorzylby fix.
  await zapiszZaleglyStan()
  let kontrolaUwag = await agent(kontrolaUwagPrompt(sciezka, nierozliczone), { schema: KONTROLA_UWAG, agentType: 'klasa-sceptyk', effort: 'medium', label: 'uwagi:kontrola' })
  if (!kontrolaUwag) {
    log('Kontrola koncowa uwag: agent zwrocil null — retry raz')
    kontrolaUwag = await agent(kontrolaUwagPrompt(sciezka, nierozliczone), { schema: KONTROLA_UWAG, agentType: 'klasa-sceptyk', effort: 'medium', label: 'uwagi:kontrola:retry' })
  }
  const rozliczenia = new Map(nierozliczone.map((u) => [u.id, rozliczenieKoncowe(u, kontrolaUwag)]))
  for (const f of stan.fazy) {
    const pozycje = (f.uwagi || []).map((u) => rozliczenia.get(u.id)).filter((r) => r && r.pozycja).map((r) => r.pozycja)
    const zapisane = await zapiszDecyzje(f.numer, ZRODLO_UWAGI, pozycje)
    // Decyzja bez wiersza w known-issues zostaje otwarta: tresc ma tylko wynik tego runu, a wznowiony run zapisze ja jeszcze raz.
    if (f.uwagi) {
      f.uwagi = f.uwagi.map((u) => {
        const r = rozliczenia.get(u.id)
        if (!r || (r.pozycja && !zapisane)) return r ? { ...u, status: 'otwarta' } : u
        return { ...u, status: r.status, tresc: r.slad }
      })
    }
  }
  oznaczStan()
  for (const [id, r] of rozliczenia) log(`Uwaga ${id}: ${r.pozycja ? `do decyzji operatora — ${r.pozycja}` : `zamknieta — ${r.slad}`}`)
  const decyzji = [...rozliczenia.values()].filter((r) => r.pozycja).length
  log(`Kontrola koncowa uwag agentow budujacych: ${nierozliczone.length} otwartych, zamknietych ${nierozliczone.length - decyzji}, do decyzji operatora ${decyzji}${kontrolaUwag ? '' : ' (agent bez wyniku 2x)'}`)
}

// ── Porzadki (paczka 8, 26.12.2026) ──────────────────────────────────────
// Drobne uwagi review (P3) trafialy na liste znanych problemow i tam zostawaly: w Vibersi cztery kopie tej samej funkcji byly
// zapisane, a kod sie nie zmienil. Przed walidacja koncowa agent usuwa wiec martwy kod i kopie, ktore dolozylo to zadanie. To jedyny
// krok, w ktorym autopilot sam usuwa kod na koncu, dlatego: jeden commit na pozycje, osobna kontrola kazdego commita, a commit
// niepotwierdzony cofa skrypt (domyslnie cofniecie, nie zostawienie). Czerwona walidacja koncowa cofa wszystkie i biegnie drugi raz;
// test, ktory pada tylko losowo (krok 2a walidacji), niczego nie cofa.
// Krok nigdy nie zatrzymuje runu: przy kazdej awarii kod wraca do stanu sprzed porzadkow.
// Punkt powrotu trzyma skrypt w katalogu gita (.claude/scripts/porzadki), wiec wznowienie nie potrzebuje pola w stanie zadania.
const PORZADKI_STDOUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kod: { type: 'integer', description: 'kod wyjscia skryptu' },
    stdout: { type: 'string', description: 'stdout skryptu doslownie (jedna linia JSON)' },
    stanZapisany: POLE_STANU,
  },
  required: ['kod', 'stdout', 'stanZapisany'],
}

const PORZADKI_ZMIANY = {
  type: 'object',
  additionalProperties: false,
  properties: {
    pozycje: {
      type: 'array',
      description: 'kazda pozycja z listy dokladnie raz',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          nr: { type: 'integer' },
          wynik: { type: 'string', enum: ['zrobione', 'zostawione', 'do-decyzji'] },
          co: { type: 'string', description: 'plik i nazwa kodu, jednym zdaniem dla operatora' },
          commit: { type: ['string', 'null'], description: 'hash commita tej pozycji (null, gdy kod zostal)' },
          powod: { type: 'string', description: 'zostawione: czego dowod nie potwierdzil; do-decyzji: "plik:linia — pytanie do operatora"; zrobione: gdzie szukales uzycia' },
        },
        required: ['nr', 'wynik', 'co', 'commit', 'powod'],
      },
    },
  },
  required: ['pozycje'],
}

const PORZADKI_KONTROLA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    commity: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sha: { type: 'string', description: 'hash z listy skryptu, bez skracania' },
          werdykt: { type: 'string', enum: ['zostaje', 'cofnij'] },
          dowod: { type: 'string', description: 'zostaje: co i jaka komenda sprawdziles; cofnij: plik:linia i co sie zepsuje' },
        },
        required: ['sha', 'werdykt', 'dowod'],
      },
    },
  },
  required: ['commity'],
}

const ZRODLO_PORZADKOW = 'porządki'
const LIMIT_NAZW_TESTOW = 3
const porzadkiPolecenie = (polecenie, opcje = '') => `node .claude/scripts/porzadki/porzadki.mjs ${polecenie} --zadanie ${sciezka}${opcje}`

function porzadkiSkryptPrompt(polecenie) {
  return `Uruchom w korzeniu projektu (katalog z .claude/, Bash z timeout 600000), dokladnie jedno polecenie:
${polecenie}
Zwroc kod wyjscia i stdout doslownie (jedna linia JSON, bez skracania i formatowania).
Innych polecen nie uruchamiasz.`
}

function porzadkiZmianyPrompt(sciezka) {
  const zadanie = sciezka.split('/').pop()
  return `Jestes czescia pipeline'u dev-autopilot. Porzadki na koncu zadania: usuwasz martwy kod i kopie, ktore dolozylo to zadanie.
Zachowanie aplikacji zostaje bez zmian. Po Tobie osobna kontrola ocenia kazdy commit, a commit, ktorego nie potwierdzi, zostaje cofniety.

Folder zadania: ${sciezka}
Plan techniczny: linia "Plan techniczny:" w ${sciezka}/*-plan.md
Lista pozycji: \`${porzadkiPolecenie('lista')}\`

Pozycje podal skrypt albo recenzent. To kandydaci, nie wyroki: kazda sprawdzasz w kodzie, zanim cokolwiek zmienisz. Bez dowodu kod
zostaje, a pozycja dostaje wynik "zostawione" z powodem. Zostawiony smiec kosztuje malo, a usuniety potrzebny kod psuje aplikacje.

RODZAJE POZYCJI
- martwy-kod: nic tego nie importuje. Eksport uzywany w srodku wlasnego pliku: usun samo slowo \`export\`. Eksport nieuzywany nigdzie:
  usun definicje, potem importy, stale i pomocnicze, ktore przez to zostaly bez uzycia, i testy tylko tego kodu.
- tylko-w-tescie: aplikacja tego nie wola, wola tylko test. Usun kod razem z jego testami.
- kopia: ta sama funkcja w kilku plikach. Zostaje jedna, reszta ja importuje. Zostaje ta sprzed zadania, a gdy wszystkie sa z zadania:
  ta w module, z ktorego pozostale pliki moga importowac. Przenosisz do nowego pliku tylko wtedy, gdy zadne z miejsc sie do tego nie nadaje;
  nowy plik lezy tam, gdzie projekt trzyma takie funkcje.
- kopia-w-testach: wspolny pomocnik testow obok istniejacych pomocnikow. Test z kopia funkcji aplikacji ma importowac funkcje aplikacji.
- uwaga: zrob to, co opisuje recenzent, jezeli jest to usuniecie martwego kodu albo polaczenie kopii. Inna rada (podzial pliku, zmiana
  nazwy, zmiana zachowania) to "zostawione".

DOWOD, ZE KOD JEST ZBEDNY (martwy-kod, tylko-w-tescie, uwaga o martwym kodzie), wszystkie trzy przed usunieciem:
1. \`git grep -nw '<nazwa>' -- ':/'\` (cale repo, takze konfiguracja, SQL, HTML i skrypty) oraz tak samo nazwa pliku bez rozszerzenia.
   Kod jest uzywany, gdy wola go albo laduje cokolwiek poza jego testami. Samo uzycie to nie: komentarz, dokument w docs/ ani reeksport
   (np. w index.ts), ktorego nikt nie importuje; taki reeksport usuwasz razem z kodem.
2. Uzycie bez importu: nazwa skladana albo podana tekstem (mapa po nazwie, import dynamiczny, glob, trasa, zdarzenie, zadanie cron, funkcja
   wolana z bazy), plik ladowany po sciezce (konfiguracja, package.json, CI, Dockerfile) albo z konwencji frameworka (strona, trasa, funkcja
   brzegowa, skrypt). Podejrzenie, ktorego nie umiesz wykluczyc: "zostawione".
3. Plan techniczny: grep nazwy i opisu zachowania. Kod, ktorego plan wymaga, a ktorego nic nie wola, to niepodlaczona funkcja, nie smiec.
   Kod zostaje, wynik "do-decyzji", powod = "plik:linia — co mialo dzialac i czego brakuje".

DOWOD, ZE KOPIE SA TYM SAMYM: ta sama tresc, a nazwy uzyte w srodku (importy, stale, typy) oznaczaja w obu plikach to samo. Roznica w jednym
warunku, tekscie albo limicie to dwie funkcje: "zostawione". Import wspolnej funkcji nie moze zrobic cyklu ani wciagnac kodu serwera
(sekrety, moduly systemowe) do kodu przegladarki. Kopie po dwoch stronach granicy, ktorej import nie przekracza (aplikacja i funkcja
brzegowa, dwa pakiety bez zaleznosci), zostaja.

GRANICE
- Usuwasz tylko linie dodane w tym zadaniu (commit sprzed zadania podaje lista: \`git show <commit>:./<plik>\`). W kodzie sprzed zadania wolno
  tylko dodac \`export\`, zastapic kopie importem i skasowac import, ktory przez Twoja zmiane zostal bez uzycia.
- Nie zmieniasz: migracji i SQL, konfiguracji, package.json i lockfile, testow akceptacyjnych, docs/, .claude/. Listy znanych problemow
  tez nie: zamkniete wpisy przenosi walidacja koncowa.
- Asercji w testach, ktore zostaja, nie zmieniasz. Test usuwasz tylko razem z kodem, ktory jako jedyny sprawdza.
- Innych problemow, ktore zobaczysz po drodze, nie poprawiasz.

KAZDA POZYCJA OSOBNO, po kolei:
1. Dowod, potem zmiana. Komentarz i dokumentacje w kodzie, ktore opisuja usuniete miejsce, poprawiasz w tym samym commicie.
2. Typecheck, lint zmienionych plikow i testy powiazane ze zmienionymi plikami (komendy z package.json i .claude/stack/walidacja.md). Pelnego zestawu testow
   i builda nie uruchamiasz: zrobi to walidacja koncowa zaraz po porzadkach.
3. Zielone: commit \`refactor(${zadanie}): porzadki — pozycja <nr>: <co zniknelo>\`. Temat zaczyna sie dokladnie tak, bo po nim skrypt
   rozpoznaje commity do cofniecia. Stagujesz tylko zmienione pliki. Pozycje o tym samym kodzie robisz jednym commitem: w temacie
   sa numery wszystkich, a jego hash podajesz przy kazdej z nich.
   Czerwone przez Twoja zmiane: jedna poprawka, a gdy dalej czerwone, cofnij zmiany tej pozycji (\`git restore --staged --worktree -- <pliki>\`, a pliki, ktore
   sam dodales, usun) i wpisz "zostawione".
${BLOK_STEMPLA}
Na koniec \`git status --short\`: poza ${sciezka}/ nie zostaje zadna Twoja niezacommitowana zmiana. Zmian, ktore byly tam przed Toba, nie ruszasz.
${BLOK_DLUGIE_KOMENDY}

Dzialaj autonomicznie, nie pytaj usera. Zwroc obiekt zgodny ze schematem: kazda pozycja z listy dokladnie raz.`
}

function porzadkiKontrolaPrompt(sciezka) {
  return `Kontrola commitow porzadkow (zadanie: ${sciezka}). Agent usunal martwy kod i kopie na koncu zadania. Oceniasz kazdy commit osobno:
"zostaje" albo "cofnij". Cofniecie jest tanie (kod wraca, aplikacja dziala jak przed porzadkami), a usuniety potrzebny kod psuje aplikacje,
wiec przy watpliwosci, ktorej nie rozstrzygniesz w kodzie, werdykt to "cofnij".

Lista pozycji i commitow: \`${porzadkiPolecenie('lista')}\`
Plan techniczny: linia "Plan techniczny:" w ${sciezka}/*-plan.md
Diff commita: \`git show <sha>\`. Kod sprzed porzadkow: \`git show <commit sprzed porzadkow z listy>:./<plik>\`.

Dla kazdego commita sprawdz wszystko, co go dotyczy. Jeden warunek niespelniony = "cofnij":
P-1 (uzycia): kazda nazwa i kazdy plik, ktore commit usunal albo przeniosl: \`git grep -nw '<nazwa>' -- ':/'\` (cale repo: kod, konfiguracja, SQL,
  HTML, skrypty) i tak samo nazwa pliku bez rozszerzenia. Osobno uzycie bez importu: nazwa podana tekstem albo skladana (mapa po nazwie, import
  dynamiczny, glob, trasa, zdarzenie, cron, wywolanie z bazy), plik ladowany po sciezce albo z konwencji frameworka. Zostalo uzycie, ktore nie trafia
  juz w zadna definicje = cofnij (po polaczeniu kopii uzycia maja trafiac w te, ktora zostala). Wzmianka w komentarzu albo docs/ to nie uzycie.
P-2 (plan): plan techniczny wymaga usunietego zachowania, a reszta kodu go nie daje = cofnij.
P-3 (kopie): porownaj tresc funkcji sprzed porzadkow w kazdym miejscu. Roznica w warunku, tekscie, limicie albo w tym, co znacza nazwy uzyte
  w srodku = cofnij. Nowy import tworzy cykl albo wciaga kod serwera (sekrety, moduly systemowe) do kodu przegladarki = cofnij.
P-4 (testy): commit usunal test, ktory sprawdzal tez cos, co w kodzie zostalo, albo zmienil asercje testu, ktory zostaje = cofnij.
P-5 (zakres): commit zmienia zachowanie, robi cos spoza pozycji wymienionych w temacie, zmienia migracje, SQL, konfiguracje, package.json, testy akceptacyjne albo usuwa linie
  sprzed zadania (\`git show <commit sprzed zadania>:./<plik>\`) inne niz kopia zastapiona importem albo import, ktory zostal bez uzycia = cofnij.
P-6 (zaleznosc): commit importuje albo wola kod dodany przez inny commit z listy, ktory dostaje "cofnij" = cofnij takze ten.

Kazdy commit z listy ma jeden wpis z pelnym hashem. Commit bez wpisu zostaje cofniety. Testow nie uruchamiasz: pelny zestaw biegnie zaraz po
kontroli. Plikow nie zmieniasz i nie commitujesz.`
}

/** Zatwierdzone hashe z kontroli; hash spoza formatu nie idzie do polecenia, wiec jego commit zostanie cofniety. */
function zatwierdzoneCommity(kontrola) {
  return (kontrola ? kontrola.commity || [] : []).filter((c) => c.werdykt === 'zostaje' && /^[0-9a-f]{7,40}$/.test(c.sha)).map((c) => c.sha)
}

const PORZADKI_PUSTE = { status: 'bez-pozycji', pozycje: 0, zrobione: 0, zostawione: 0, doDecyzji: 0, cofniete: 0, pozaLimitem: 0, linie: null, powod: null }

async function domknijPorzadki(opcje, krok) {
  const polecenie = porzadkiSkryptPrompt(porzadkiPolecenie('domknij', opcje))
  const odczyt = (w) => {
    const wynik = w && jsonZeStdout(w.stdout)
    return wynik && Array.isArray(wynik.commity) && Array.isArray(wynik.cofniete) ? wynik : null
  }
  // Powtorka jest bezpieczna: skrypt cofa tylko to, co jeszcze nie jest cofniete.
  return odczyt(await agent(polecenie, { schema: PORZADKI_STDOUT, agentType: 'klasa-mechaniczny-pomiar', label: `porzadki:${krok}` }))
    || odczyt(await agent(polecenie, { schema: PORZADKI_STDOUT, agentType: 'klasa-mechaniczny-pomiar', label: `porzadki:${krok}:retry` }))
}

/** Commit, ktory mial zniknac, a zostal: operator musi go zobaczyc, bo zmiana nie przeszla kontroli albo pelnych testow. */
async function decyzjeNiecofnietych(numerFazy, dlaczego, powod, commity) {
  log(`UWAGA: porzadki — automatyczne cofniecie sie nie udalo (${powod})`)
  await zapiszDecyzje(numerFazy, ZRODLO_PORZADKOW, commity.map((c) => `commit ${c.sha.slice(0, 9)} („${c.temat}”) usuwa kod, ${dlaczego}, a automatyczne cofniecie sie nie udalo — cofnac recznie (git revert) czy zostawic?`))
}

/** @returns wynik porzadkow: rekord (telemetria run.porzadki), commity, ktore zostaly, oraz to, co idzie do sekcji podsumowania */
async function porzadki(numerFazy) {
  const koniec = (rekord, reszta = {}) => ({ rekord: { ...PORZADKI_PUSTE, ...rekord }, commity: [], pozycje: [], cofniete: [], niecofniete: [], kopie: [], niepewne: false, ...reszta })
  const start = await agent(zeStanem(porzadkiSkryptPrompt(porzadkiPolecenie('kandydaci'))), { schema: PORZADKI_STDOUT, agentType: 'klasa-mechaniczny', label: 'porzadki:kandydaci' })
  await potwierdzStan(start)
  const lista = start && jsonZeStdout(start.stdout)
  if (!lista || !['nowe', 'wznowione'].includes(lista.status) || !Array.isArray(lista.commity)) {
    const powod = !start ? 'agent zwrocil null' : (lista && lista.powod) || 'nieczytelny wynik skryptu'
    log(`UWAGA: porzadki pominiete (${powod}); kod bez zmian, walidacja koncowa idzie dalej`)
    return koniec({ status: 'blad', powod })
  }
  const wspolne = { pozycje: lista.pozycje, pozaLimitem: lista.pozaLimitem }
  if (lista.ocenione) {
    log(`Porzadki zrobione w poprzednim runie: commitow ${lista.commity.length}`)
    return koniec({ ...wspolne, status: 'w-poprzednim-runie', zrobione: lista.commity.length }, { commity: lista.commity, niecofniete: lista.niecofniete || [] })
  }
  if (!lista.pozycje && !lista.commity.length) {
    log('Porzadki: brak martwego kodu i kopii z tego zadania')
    return koniec({})
  }

  let zmiany = null
  if (lista.status === 'nowe') zmiany = await agent(porzadkiZmianyPrompt(sciezka), { schema: PORZADKI_ZMIANY, agentType: 'klasa-naprawiacz', effort: 'high', label: 'porzadki:zmiany' })
  const przerwane = lista.status === 'nowe' && !zmiany
  const pozycje = zmiany ? zmiany.pozycje : []
  // Od razu, zanim ruszy kontrola: run ubity dalej nie zgubi pytan do operatora, a wznowiony juz ich nie odtworzy.
  const doDecyzji = pozycje.filter((p) => p.wynik === 'do-decyzji')
  await zapiszDecyzje(numerFazy, ZRODLO_PORZADKOW, doDecyzji.map((p) => p.powod))
  let kontrola = null
  if (lista.status === 'wznowione' || pozycje.some((p) => p.wynik === 'zrobione' || p.commit)) {
    kontrola = await agent(porzadkiKontrolaPrompt(sciezka), { schema: PORZADKI_KONTROLA, agentType: 'klasa-sceptyk', effort: 'medium', label: 'porzadki:kontrola' })
    if (!kontrola) kontrola = await agent(porzadkiKontrolaPrompt(sciezka), { schema: PORZADKI_KONTROLA, agentType: 'klasa-sceptyk', effort: 'medium', label: 'porzadki:kontrola:retry' })
  }
  // Domkniecie biegnie zawsze: commit bez potwierdzenia i niezacommitowana reszta znikaja takze wtedy, gdy raport o nich milczy.
  // Polowa pracy bez raportu (agent zmian padl) znika cala, a swiezy run zaczyna porzadki od nowa.
  const zatwierdzone = zatwierdzoneCommity(kontrola)
  const opcje = przerwane ? ' --powod "przerwane" --od-nowa' : zatwierdzone.length ? ` --zostaw ${zatwierdzone.join(',')}` : ''
  const po = await domknijPorzadki(opcje, 'domkniecie')
  if (!po) {
    log('UWAGA: porzadki — skrypt domkniecia bez wyniku 2x; nie wiadomo, czy commity bez potwierdzenia zostaly cofniete')
    return koniec({ ...wspolne, status: 'blad', powod: 'domkniecie bez wyniku' }, { pozycje, niepewne: true })
  }
  const niecofniete = po.niecofniete || []
  const kopie = po.kopie || []
  if (po.status !== 'ok') await decyzjeNiecofnietych(numerFazy, 'kontrola go nie potwierdzila', po.powod, niecofniete)
  if (kopie.length) log(`Porzadki: niezacommitowane zmiany agenta odlozone do ${kopie.join(', ')}`)
  await zapiszDecyzje(numerFazy, ZRODLO_PORZADKOW, (po.obce || []).map((c) => `commit ${c.sha.slice(0, 9)} („${c.temat}”) powstal w trakcie porzadkow bez ich tematu, wiec nikt go nie skontrolowal — jesli nie jest Twoj, przejrzyj go (git show) i zdecyduj: zostawic czy cofnac?`))
  const dowody = new Map((kontrola ? kontrola.commity : []).map((c) => [c.sha.slice(0, 7), c.dowod]))
  const cofniete = po.cofniete.map((c) => ({ ...c, dowod: przerwane ? 'agent przerwał pracę' : dowody.get(c.sha.slice(0, 7)) || 'kontrola nie potwierdziła tej zmiany' }))
  const rekord = przerwane
    ? { ...wspolne, status: 'przerwane', cofniete: cofniete.length, powod: 'agent porzadkow zwrocil null' }
    : {
      ...wspolne, status: 'ok', zrobione: po.commity.length, zostawione: pozycje.filter((p) => p.wynik === 'zostawione').length,
      doDecyzji: doDecyzji.length, cofniete: cofniete.length, linie: po.linie || null,
    }
  log(`Porzadki: ${rekord.status}, pozycji ${rekord.pozycje}, commitow zostalo ${po.commity.length}, cofnietych ${cofniete.length}, do decyzji ${doDecyzji.length}, poza limitem ${rekord.pozaLimitem}`)
  return koniec(rekord, { commity: po.commity, pozycje, cofniete, niecofniete, kopie })
}

/** Walidacja padla na kodzie (nie tylko na niezaznaczonych scenariuszach [E2E] i losowych testach, na ktore porzadki nie maja wplywu). */
function padlKod(walidacja) {
  if (!walidacja || walidacja.wynik !== 'FAIL') return false
  if ([walidacja.typecheck, walidacja.lint, walidacja.build].includes('FAIL') || trwalePorazki(walidacja).length) return true
  if (!tylkoTestyLosowe(walidacja) && !/^\s*PASS/i.test(walidacja.testy || '')) return true
  return !(walidacja.e2eNieuruchomione || []).length && !(walidacja.e2eFail || []).length
}

/** Co dokladnie bylo czerwone, dla operatora: kroki i nazwy testow. Vibersi 27.12: po cofnieciu nikt nie wiedzial, ktory test zawinil. */
function opisPorazki(walidacja) {
  const kroki = ['typecheck', 'lint', 'build'].filter((k) => walidacja[k] === 'FAIL')
  const trwale = trwalePorazki(walidacja)
  const pewne = trwale.filter((t) => t.powtorka === 'padl')
  const testy = pewne.length ? pewne : trwale
  const nazwy = testy.slice(0, LIMIT_NAZW_TESTOW).map((t) => `test „${jednaLinia(t.test)}” w ${jednaLinia(t.plik)}`)
  const reszta = testy.length > LIMIT_NAZW_TESTOW ? [`i ${testy.length - LIMIT_NAZW_TESTOW} kolejnych`] : []
  const opis = [...kroki, ...nazwy, ...reszta]
  return (opis.length ? opis : (walidacja.bledy || []).slice(0, LIMIT_NAZW_TESTOW).map(jednaLinia)).join(', ') || 'bez szczegółów'
}

/** Czerwona walidacja przy commitach porzadkow: cofniecie wszystkich, a przyczyne rozstrzyga druga walidacja. @returns czy cofniete */
async function cofnijPorzadki(wynik, numerFazy, przyczyna) {
  const po = await domknijPorzadki(' --powod "czerwona walidacja koncowa"', 'cofniecie')
  if (!po || po.status !== 'ok') {
    if (po) wynik.niecofniete = po.niecofniete || []
    await decyzjeNiecofnietych(numerFazy, `po porzadkach pelne testy byly czerwone (${przyczyna})`, po ? po.powod : 'skrypt bez wyniku', po ? wynik.niecofniete : wynik.commity)
    return false
  }
  wynik.rekord = { ...wynik.rekord, status: 'cofniete-po-walidacji', zrobione: 0, cofniete: wynik.rekord.cofniete + po.cofniete.length, linie: null, powod: przyczyna }
  wynik.cofniete = [...wynik.cofniete, ...po.cofniete.map((c) => ({ ...c, dowod: `pełne testy po porządkach były czerwone (${przyczyna})` }))]
  wynik.commity = []
  wynik.niecofniete = []
  wynik.niepewne = false
  return true
}

// Naprawa w pierwszym przebiegu zmienilaby te same pliki co porzadki, a wtedy ich cofniecie konczy sie konfliktem.
const walidacjaPoPorzadkachPrompt = (sciezka) => `${finalValidationPrompt(sciezka)}

PRZED TOBA BYLY PORZADKI (commity \`refactor(${sciezka.split('/').pop()}): porzadki\` usunely martwy kod i kopie). Dlatego w tym przebiegu KROK 4 brzmi inaczej:
przy REALNYM FAIL w typecheck, lint, testach albo buildzie niczego nie naprawiasz. Wpisujesz bledy z lokalizacjami, ustawiasz wynik=FAIL,
wykonujesz krok 5, a krok 6 pomijasz (decyzjeOtwarte przepisz). Pipeline cofnie porzadki i uruchomi walidacje drugi raz, juz z naprawa.`

const walidacjaPonownaPrompt = (sciezka, cofniete) => `${finalValidationPrompt(sciezka)}

DRUGI PRZEBIEG: pierwszy, po porzadkach (usuniecie martwego kodu i kopii), byl czerwony. ${cofniete
  ? `Commity porzadkow sa juz cofniete commitem \`revert(${sciezka.split('/').pop()}): cofniecie porzadkow\`.`
  : `Commitow \`refactor(${sciezka.split('/').pop()}): porzadki\` nie udalo sie cofnac, wiec przyczyny szukaj najpierw w nich (\`git show\`).`}
W kroku 6 sprawdz tez sekcje "## Zamkniete": wpis zamkniety commitem porzadkow, ktorego problem znow jest w kodzie, przenies z powrotem do jego sekcji.`

/** @returns {string} sekcja markdown do podsumowania zadania (doslownie); '' gdy nie bylo czego sprzatac */
function sekcjaPorzadkow(wynik) {
  if (!wynik) return ''
  const { rekord, pozycje, cofniete, niecofniete, kopie, niepewne } = wynik
  const commity = wynik.commity.filter((c) => !niecofniete.some((n) => n.sha === c.sha))
  if (['bez-pozycji', 'w-poprzednim-runie'].includes(rekord.status) && !wynik.commity.length) return ''
  const krotki = (c) => `\`${c.sha.slice(0, 9)}\``
  const bezTematu = (c) => c.temat.replace(/^.*?porz[aą]dki\s*(?:[—-]\s*)?/i, '')
  const lista = (naglowek, linie) => (linie.length ? ['', naglowek, ...linie.map((l) => `- ${l}`)] : [])
  const linie = rekord.linie ? ` (usuniętych linii ${rekord.linie.usuniete}, dodanych ${rekord.linie.dodane})` : ''
  const wstep = niepewne
    ? 'Autopilot usuwał martwy kod i kopie, ale nie wiadomo, czy cofnął zmiany bez potwierdzenia. Decyzja czeka w „Decyzje operatora”.'
    : ['blad', 'przerwane'].includes(rekord.status)
      ? `Porządki się nie odbyły (${rekord.powod}). Martwy kod i kopie z tego zadania zostają na liście znanych problemów.`
      : `Autopilot sprawdził ${rekord.pozycje} pozycji: martwy kod i kopie, które dołożyło to zadanie.`
  return `${[
    '## Porządki',
    '',
    wstep,
    ...lista(`Zrobione${linie}:`, commity.map((c) => `${krotki(c)} ${bezTematu(c)}`)),
    ...lista('Cofnięte, kod został bez zmian:', cofniete.map((c) => `${krotki(c)} ${bezTematu(c)}: ${c.dowod}`)),
    ...lista('Bez potwierdzenia, a automatyczne cofnięcie się nie udało (decyzja czeka w „Decyzje operatora”):', niecofniete.map((c) => `${krotki(c)} ${bezTematu(c)}`)),
    ...lista('Zostawione:', pozycje.filter((p) => p.wynik === 'zostawione').map((p) => `${p.co}: ${p.powod}`)),
    ...lista('Do Twojej decyzji (także w „Decyzje operatora”):', pozycje.filter((p) => p.wynik === 'do-decyzji').map((p) => p.powod)),
    ...lista('Niezacommitowane zmiany z porządków są odłożone na tym komputerze, w kodzie ich nie ma:', kopie.map((k) => `\`${k}\``)),
    ...(rekord.pozaLimitem ? ['', `Poza limitem jednego zadania: ${rekord.pozaLimitem}.`] : []),
    ...(commity.length ? ['', 'Pełne testy po porządkach przeszły. Scenariusze w przeglądarce nie były odgrywane drugi raz.'] : []),
  ].join('\n')}\n`
}

const numerOstatniejFazy = Math.max(1, ...stan.fazy.map((f) => f.numer))
const wynikPorzadkow = stan.zakonczenie.walidacja === 'pending' ? await porzadki(numerOstatniejFazy) : null
// ── Koniec porzadkow ─────────────────────────────────────────────────────

// ── Losowe testy z tego zadania (AA Exam, 27.12.2026) ─────────────────────
// Test dodany w zadaniu padl w pelnym biegu, przeszedl w powtorce, przyczyna byla znana, a zostal na liscie znanych problemow.
// Po zielonej walidacji agent naprawia taki test, osobna kontrola ocenia commit, a niepotwierdzony cofa skrypt: kod wraca wtedy do stanu
// z walidacji. Krok rusza tylko, gdy w zadaniu cos padlo losowo, i nigdy nie zatrzymuje runu. Test sprzed zadania zostaje na liscie.
// Lista jest w pliku stanu az do domkniecia: swiezy run po STOP-ie albo po przerwanym kroku naprawia te same testy i sprawdza zostawione commity.
const LOSOWE_ZMIANY = {
  type: 'object',
  additionalProperties: false,
  properties: {
    testy: {
      type: 'array',
      description: 'kazdy plik z polecenia dokladnie raz',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          plik: { type: 'string', description: 'sciezka pliku testu z polecenia, bez zmian' },
          wynik: { type: 'string', enum: ['naprawiony', 'spoza-zadania', 'w-kodzie', 'bez-przyczyny'] },
          opis: { type: 'string', description: 'jedno zdanie dla operatora; naprawiony: przyczyna; w-kodzie: "plik:linia — co sie sciga, co widzi uzytkownik i jaka jest poprawka"; bez-przyczyny: co sprawdziles; spoza-zadania: pusty' },
          commit: { type: ['string', 'null'], description: 'pelny hash commita poprawki (null, gdy testu nie zmieniono)' },
        },
        required: ['plik', 'wynik', 'opis', 'commit'],
      },
    },
    stanZapisany: POLE_STANU,
  },
  required: ['testy', 'stanZapisany'],
}

const ZRODLO_LOSOWYCH = 'losowy test'
const losowePolecenie = (reszta) => `node .claude/scripts/porzadki/losowe.mjs ${reszta}`
const losoweLista = (sciezka, pliki) => losowePolecenie(`lista --zadanie ${sciezka} --pliki '${pliki.join(',')}'`)

function losoweZmianyPrompt(sciezka, pliki, nazwy) {
  const zadanie = sciezka.split('/').pop()
  return `Jestes czescia pipeline'u dev-autopilot. Walidacja koncowa jest zielona, ale te pliki testow padly w tym zadaniu w pelnym biegu
i przeszly w powtorce, czyli padaja losowo:
${pliki.map((p) => `- ${p}${(nazwy.get(p) || []).length ? ` (${nazwy.get(p).map((n) => `„${n}”`).join(', ')})` : ''}`).join('\n')}
Naprawiasz te, ktore dolozylo albo zmienilo to zadanie. Po Tobie osobna kontrola ocenia kazdy commit, a commit bez potwierdzenia zostaje cofniety.

1. Uruchom \`${losoweLista(sciezka, pliki)}\`. Plik z listy „SPOZA ZADANIA” dostaje wynik "spoza-zadania": nie otwierasz go i nie zmieniasz.
   Test z zadania, ktory ma juz commit na liscie „COMMITY POPRAWEK” (przerwana proba), dostaje "naprawiony" z tym commitem.
2. Ustal przyczyne kazdego pliku z zadania, zanim cos zmienisz. Najczestsze: asercja zaraz po pojawieniu sie czegos innego niz sprawdzany skutek
   (np. element jest juz na ekranie, a efekt, ktory po nim ustawia atrybut, jeszcze nie ruszyl); stan wspolny miedzy testami (atrapa, zegar, storage,
   baza, kolejnosc); prawdziwy czas albo data; dane losowe bez ziarna. Przyczyne potwierdzasz wywolana porazka: opozniasz na chwile ten skutek
   albo zmieniasz kolejnosc testow i widzisz ten sam blad. Te probna zmiane cofasz od razu, nigdy jej nie commitujesz.
   Nie umiesz wywolac porazki ani wskazac linii, ktora ja tlumaczy: wynik "bez-przyczyny", plik bez zmian.
   Przyczyna jest w kodzie aplikacji (prawdziwy wyscig, ktory moze trafic uzytkownika): wynik "w-kodzie", kod i test bez zmian.
3. Napraw przyczyne w tescie albo w pomocniku testow: test czeka na ten skutek, ktory sprawdza, albo zaczyna od wlasnego, czystego stanu.
   Asercje sprawdzaja po poprawce to samo co przed nia. Nie uzywasz: stalej pauzy (sleep, setTimeout), ponawiania (retry), pomijania testu, podniesionego limitu
   czasu ani zmiany konfiguracji runnera. Kodu aplikacji nie zmieniasz.
4. Sprawdz: przy tej samej wywolanej porazce poprawiony test przechodzi; potem sam plik 10 razy z rzedu; potem typecheck i lint zmienionych plikow.
   Gdy wszystkie pliki sa gotowe, raz caly zestaw, w ktorym te testy sa. Test czerwony przez Twoja zmiane: jedna poprawka, a gdy dalej pada, cofnij
   zmiany w tym pliku i wpisz "bez-przyczyny".
5. Zielone: osobny commit na plik testu z tematem \`test(${zadanie}): losowy test — <plik>\`. Temat zaczyna sie dokladnie tak, bo po nim skrypt rozpoznaje
   commity do cofniecia. Tresc podaje przyczyne. Commit zawiera tylko testy i pomocniki testow: dokumentow zadania (known-issues, zadania) nie zmieniasz,
   wpis o tescie zamyka osobny krok po kontroli. Stagujesz tylko zmienione pliki.
${BLOK_STEMPLA}
Na koniec \`git status --short\`: nie zostaje zadna Twoja niezacommitowana zmiana. Zmian, ktore byly tam przed Toba, nie ruszasz.
${BLOK_DLUGIE_KOMENDY}

Dzialaj autonomicznie, nie pytaj usera. Zwroc obiekt zgodny ze schematem: kazdy plik z listy u gory dokladnie raz.`
}

function losoweKontrolaPrompt(sciezka, pliki) {
  return `Kontrola poprawek losowych testow (zadanie: ${sciezka}). Agent zmienil testy, ktore padaly losowo. Oceniasz kazdy commit osobno: "zostaje" albo
"cofnij". Cofniety test najwyzej padnie losowo jeszcze raz, a oslabiony przepuszcza bledy, wiec przy watpliwosci, ktorej nie rozstrzygniesz w kodzie,
werdykt to "cofnij".

Lista commitow: \`${losoweLista(sciezka, pliki)}\` (sekcja „COMMITY POPRAWEK”). Diff: \`git show <sha>\`.

Jeden warunek niespelniony = "cofnij":
L-1 (zakres): commit zmienia tylko testy i pomocnikow testow. Kod aplikacji, konfiguracja runnera, dokument albo test
  akceptacyjny z \`.claude/akceptacja.json\` w diffie = cofnij.
L-2 (bez obejscia): dodana stala pauza, ponawianie, pominiecie testu albo podniesiony limit czasu = cofnij.
L-3 (sila testu): po zmianie test pada przy tych samych bledach aplikacji co przed nia. Usunieta albo luzniejsza asercja, czekanie, ktore przechodzi tez
  wtedy, gdy skutku nie ma, albo atrapa zastepujaca sprawdzany kod = cofnij.
L-4 (przyczyna): opis w commicie tlumaczy, dlaczego test padal losowo, a zmiana te przyczyne usuwa. Test nadal zalezy od kolejnosci, zegara
  albo skutku, na ktory nie czeka = cofnij.
L-5 (zaleznosc): commit uzywa pomocnika albo zmiany z innego commita z listy, ktory dostaje "cofnij" = cofnij takze ten.

Kazdy commit z listy ma jeden wpis z pelnym hashem; commit bez wpisu zostaje cofniety. Mozesz uruchomic pojedynczy plik testu. Plikow nie zmieniasz i nie commitujesz.`
}

function losoweZamkniecePrompt(sciezka, testy) {
  return `Testy, ktore padaly losowo, sa naprawione i sprawdzone:
${testy.map((t) => `- ${t.plik}${t.testy.length ? ` (${t.testy.map((n) => `„${n}”`).join(', ')})` : ''}`).join('\n')}
1. W ${sciezka}/known-issues.md znajdz otwarte wpisy o tym, ze ktorys z tych testow pada losowo. Wpis o innej sprawie w tym samym pliku testu zostaje bez zmian.
2. Przenies je do sekcji "## Zamkniete" na koncu pliku (gdy jej nie ma, dodaj ja) z dopiskiem "(naprawiony w tym zadaniu)".
3. \`git add ${sciezka}/known-issues.md\` i ${instrukcjaCommita('docs(known-issues): naprawione losowe testy')}
Brak pliku albo takich wpisow: nic nie zmieniasz i nie commitujesz, zapisano=true. Innych plikow nie zmieniasz.`
}

/**
 * @param {number} numerFazy
 * @returns {Promise<{ opisy: Map<string, string>, naprawione: Set<string>, decyzje: string[] }>} zdanie o kazdym pliku do sekcji „Niestabilne testy”,
 * pliki z potwierdzona poprawka i wiersze decyzji zapisane w known-issues
 */
async function naprawLosowe(numerFazy) {
  const opisy = new Map()
  const naprawione = new Set()
  const nazwy = new Map(losoweDoStanu().map((t) => [t.plik, t.testy]))
  const pliki = [...nazwy.keys()]
  if (!pliki.length) return { opisy, naprawione, decyzje: [] }
  oznaczLosowe()
  const zmiany = await agent(zeStanem(losoweZmianyPrompt(sciezka, pliki, nazwy)), { schema: LOSOWE_ZMIANY, agentType: 'klasa-naprawiacz', effort: 'high', label: 'losowe:zmiany' })
  await potwierdzStan(zmiany)
  // W monorepo runner podaje sciezke od pakietu, a agent potrafi oddac pelna.
  const testy = (zmiany ? zmiany.testy : []).flatMap((t) => {
    const plik = pliki.includes(t.plik) ? t.plik : pliki.find((p) => t.plik.endsWith(`/${p}`))
    return plik ? [{ ...t, plik }] : []
  })
  const kontrolaPrompt = losoweKontrolaPrompt(sciezka, pliki)
  let kontrola = null
  if (testy.some((t) => t.wynik === 'naprawiony' || t.commit)) {
    kontrola = await agent(kontrolaPrompt, { schema: PORZADKI_KONTROLA, agentType: 'klasa-sceptyk', effort: 'medium', label: 'losowe:kontrola' })
      || await agent(kontrolaPrompt, { schema: PORZADKI_KONTROLA, agentType: 'klasa-sceptyk', effort: 'medium', label: 'losowe:kontrola:retry' })
  }
  // Domkniecie biegnie zawsze: commit bez potwierdzenia i niezacommitowana reszta znikaja takze wtedy, gdy agent poprawek padl.
  const zatwierdzone = zatwierdzoneCommity(kontrola)
  const polecenie = porzadkiSkryptPrompt(losowePolecenie(`domknij --zadanie ${sciezka}${zatwierdzone.length ? ` --zostaw ${zatwierdzone.join(',')}` : ''}`))
  const domkniecie = async (krok) => {
    const w = await agent(polecenie, { schema: PORZADKI_STDOUT, agentType: 'klasa-mechaniczny-pomiar', label: `losowe:${krok}` })
    const wynik = w && jsonZeStdout(w.stdout)
    return wynik && Array.isArray(wynik.commity) && Array.isArray(wynik.niecofniete) ? wynik : null
  }
  const po = await domkniecie('domkniecie') || await domkniecie('domkniecie:retry')
  if (po && po.kopie && po.kopie.length) log(`Losowe testy: niezacommitowane zmiany agenta odlozone do ${po.kopie.join(', ')}`)

  const ten = (a, b) => a.slice(0, 7) === b.slice(0, 7)
  const pozycje = testy.filter((t) => t.wynik === 'w-kodzie').map((t) => t.opis)
  for (const plik of pliki) {
    const t = testy.find((x) => x.plik === plik)
    if (!t) opisy.set(plik, 'naprawa się nie odbyła (agent nie oddał wyniku)')
    else if (t.wynik === 'spoza-zadania') opisy.set(plik, 'test sprzed tego zadania, bez zmian')
    else if (t.wynik === 'w-kodzie') opisy.set(plik, 'przyczyna jest w kodzie aplikacji, decyzja czeka w „Decyzje operatora”')
    else if (t.wynik === 'bez-przyczyny') opisy.set(plik, `przyczyny nie ustalono: ${jednaLinia(t.opis)}`)
    else if (po && t.commit && po.commity.some((c) => ten(c.sha, t.commit))) {
      naprawione.add(plik)
      opisy.set(plik, `naprawiony w tym zadaniu: ${jednaLinia(t.opis)}`)
    } else if (!t.commit) opisy.set(plik, 'poprawka bez commita, więc test jest bez zmian')
    else {
      const ocena = kontrola ? kontrola.commity.find((c) => ten(c.sha, t.commit)) : null
      const cofnieta = po && (po.cofniete || []).some((c) => ten(c.sha, t.commit))
      opisy.set(plik, `poprawka bez potwierdzenia, więc ${cofnieta ? 'cofnięta' : 'do Twojej decyzji'}${ocena ? `: ${jednaLinia(ocena.dowod)}` : ''}`)
    }
  }
  if (!po) pozycje.push(`commity „test(${stan.nazwaZadania}): losowy test” (git log) zmieniaja testy, a nie wiadomo, czy te bez potwierdzenia kontroli zostaly cofniete — zostawic czy cofnac (git revert)?`)
  else {
    pozycje.push(...po.niecofniete.map((c) => `commit ${c.sha.slice(0, 9)} („${c.temat}”) zmienia test, kontrola go nie potwierdzila, a automatyczne cofniecie sie nie udalo — cofnac recznie (git revert) czy zostawic?`),
      ...(po.obce || []).map((c) => `commit ${c.sha.slice(0, 9)} („${c.temat}”) powstal w czasie naprawy losowych testow bez wymaganego tematu, wiec kontrola go nie ocenila — cofnac (git revert) czy zostawic?`))
  }
  log(`Losowe testy: ${[...opisy].map(([plik, opis]) => `${plik} — ${opis}`).join('; ')}`)
  if (naprawione.size) {
    const zamkniete = await agent(losoweZamkniecePrompt(sciezka, [...naprawione].map((p) => ({ plik: p, testy: nazwy.get(p) }))), { schema: P3_KNOWN_ISSUES, agentType: 'klasa-mechaniczny', label: 'losowe:known-issues' })
    if (!zamkniete || !zamkniete.zapisano) log(`Losowe testy: wpisy naprawionych testow (${[...naprawione].join(', ')}) moga dalej byc otwarte w ${sciezka}/known-issues.md`)
  }
  const zapisane = await zapiszDecyzje(numerFazy, ZRODLO_LOSOWYCH, pozycje)
  return { opisy, naprawione, decyzje: zapisane ? pozycje.map((p) => wierszDecyzji(numerFazy, ZRODLO_LOSOWYCH, p).replace(/^- /, '')) : [] }
}

let poprawkiLosowych = { opisy: new Map(), naprawione: new Set(), decyzje: [] }
// ── Koniec losowych testow ───────────────────────────────────────────────

if (stan.zakonczenie.walidacja === 'pending') {
  const poPorzadkach = Boolean(wynikPorzadkow && (wynikPorzadkow.commity.length || wynikPorzadkow.niepewne))
  let walidacja = await agent(zeStanem(poPorzadkach ? walidacjaPoPorzadkachPrompt(sciezka) : finalValidationPrompt(sciezka)), { schema: VALIDATION_RESULT, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: 'walidacja-koncowa' })
  odnotujFlaki(flakiRunu, walidacja, 'walidacja koncowa')
  odnotujLosowe(losoweRunu, flakiRunu, walidacja)
  await potwierdzStan(walidacja)
  if (poPorzadkach && padlKod(walidacja)) {
    const przyczyna = opisPorazki(walidacja)
    const cofniete = await cofnijPorzadki(wynikPorzadkow, numerOstatniejFazy, przyczyna)
    log(`Walidacja koncowa czerwona po porzadkach (${przyczyna}): porzadki ${cofniete ? 'cofniete' : 'nie daly sie cofnac'}, walidacja biegnie drugi raz`)
    walidacja = await agent(walidacjaPonownaPrompt(sciezka, cofniete), { schema: VALIDATION_RESULT, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: 'walidacja-koncowa:retry' })
    odnotujFlaki(flakiRunu, walidacja, 'walidacja koncowa po cofnieciu porzadkow')
    odnotujLosowe(losoweRunu, flakiRunu, walidacja)
    if (cofniete && padlKod(walidacja)) log('Druga walidacja tez czerwona, wiec przyczyna nie sa porzadki')
  }
  if (wynikPorzadkow && wynikPorzadkow.niepewne) {
    await zapiszDecyzje(numerOstatniejFazy, ZRODLO_PORZADKOW, [`commity „refactor(${stan.nazwaZadania}): porzadki” (git log) usuwaja kod, a nie wiadomo, czy te bez potwierdzenia kontroli zostaly cofniete — przejrzec i zostawic czy cofnac (git revert)?`])
  }
  if (!walidacja) {
    return await stopRun({ ...stopBrakOdpowiedzi('walidacja koncowa zwrocila null', sciezka), historia, raporty })
  }
  if (walidacja.testyZmodyfikowane && walidacja.testyZmodyfikowane.length) {
    log(`UWAGA test-weakening: fix zmodyfikowal istniejace testy: ${walidacja.testyZmodyfikowane.join(', ')}`)
  }
  if (walidacja.knownIssuesZamkniete) {
    log(`known-issues: przeniesiono ${walidacja.knownIssuesZamkniete} zamknietych wpisow do sekcji "Zamkniete"`)
  }
  // Filar 3: gate w JS. Agent MA ustawic FAIL przy otwartych [E2E], ale nic poza JS tego nie egzekwuje —
  // wynik=PASS z niepusta lista [E2E] archiwizowalby zadanie z nieuruchomionym E2E (cicha zielen).
  const e2eOtwarte = [...(walidacja.e2eNieuruchomione || []), ...(walidacja.e2eFail || [])]
  if (e2eOtwarte.length && walidacja.wynik !== 'FAIL') {
    log(`NIESPOJNOSC walidacji: ${e2eOtwarte.length} otwartych [E2E] przy wynik=${walidacja.wynik} — wymuszam FAIL`)
    walidacja.wynik = 'FAIL'
  }
  if (walidacja.wynik === 'FAIL') {
    // Completion-gate E2E bez automatycznej drogi powrotu = petla identycznych STOP-ow: po naprawie srodowiska/kodu
    // swiezy run mial wszystkie fazy done, szedl prosto do walidacji i padal na tym samym grepie. Dlatego fazy
    // z niezaznaczonymi [E2E] cofamy do review=pending — swiezy run wraca do review z testerem, ktory ponawia flow.
    const fazyDoPowtorki = (walidacja.e2eFazy || []).filter((n) => stan.fazy.some((f) => f.numer === n))
    if (e2eOtwarte.length && fazyDoPowtorki.length) {
      for (const n of fazyDoPowtorki) {
        const f = stan.fazy.find((x) => x.numer === n)
        f.review = 'pending'
        f.fix = 'none'
        f.otwarteFindingi = []
      }
      oznaczStan()
    }
    const naprawaE2e = e2eOtwarte.length
      ? ` E2E: ${fazyDoPowtorki.length ? `fazy ${fazyDoPowtorki.join(', ')} cofniete do review=pending — po naprawie (srodowisko/kod) odpal SWIEZY run (te same args, BEZ resumeFromRunId): review tych faz powtorzy sie z testerem, ktory ponowi flow i odznaczy zrodlowe checkboxy po PASS.` : 'nie udalo sie ustalic faz z niezaznaczonymi [E2E] — recznie ustaw im review:"pending" w .autopilot-state.json i odpal swiezy run.'} Alternatywy: (b) recznie odegraj scenariusz w przegladarce na srodowisku z .env.e2e (dev server \`--mode e2e\` + seed flow przez psql), przy PASS zaznacz [x] i usun suffix (SKIP/FAIL) w zadaniach + commit; (c) swiadomy opt-out: [E2E] -> [Manual] w zadaniach i planie (NIE dla linii z "(FAIL:" — to ukryloby znany defekt). Jesli srodowisko stoi, a ten sam flow pada/wisi przy kazdym runie — flow prawdopodobnie dotyka powierzchni poza kontrola headless (popup OAuth, natywny dialog przegladarki): odegraj go recznie, zeby zobaczyc gdzie, i rozwaz opt-out.`
      : ''
    return await stopRun({
      powod: 'walidacja koncowa FAIL',
      naprawa: `Bledy: ${(walidacja.bledy || []).join(' | ') || 'brak szczegolow'}.${naprawaE2e}`,
      walidacja, historia, raporty, porzadki: wynikPorzadkow && wynikPorzadkow.rekord,
    })
  }
  poprawkiLosowych = await naprawLosowe(numerOstatniejFazy)
  // Walidacja czytala known-issues przed tym krokiem, a raport runu bierze decyzje z jej wyniku.
  if (poprawkiLosowych.decyzje.length) walidacja.decyzjeOtwarte = [...(walidacja.decyzjeOtwarte || []), ...poprawkiLosowych.decyzje]
  losoweRozliczone = true
  stan.zakonczenie.walidacja = 'done'
  stan.walidacjaWynik = walidacja
  stan.walidacjaTesty = walidacja.testy || null
  oznaczStan()
}

// Teardown E2E dopiero PO walidacji i tylko na sciezce sukcesu — kazdy wczesniejszy STOP celowo zostawia serwer
// zywy (operator debuguje na gotowym srodowisku; plik PID pozwala nastepnemu runowi przejac lub ubic proces).
// Serwer uruchomiony przez start albo restart fazy sprzatamy takze po awarii w trakcie runu (srodowisko 'martwe').
// Przegladarka biegnie tylko przy serwerze pipeline'u (P19), wiec tu sprzatamy tez zrzuty z korzenia repo (P22 A3).
if (serwerNasz) {
  const down = await agent(zeStanem(e2eEnvDownPrompt(sciezka)), { schema: E2E_DOWN_RESULT, agentType: 'klasa-mechaniczny', label: 'e2e:env-down' })
  await potwierdzStan(down)
  log(`E2E env-down: ${down ? `${down.posprzatano ? 'OK' : 'pominieto'} — ${down.detal}` : 'agent zwrocil null'}`)
  if (down && down.posprzatano) srodowiskoZostawione = false
}

// Compound PRZED complete: dokumentuje solutions gdy sciezki w docs/active/ jeszcze zyja.
// Complete (archiwizacja, przenosi folder) jest OSTATNI — po nim juz NIE zapisujemy stanu
// (plik wedruje do archiwum razem z folderem; zapis wskrzesilby pusty katalog w active/).
// Stempel complete:"done" w zarchiwizowanym pliku stawia sam complete-wf (krok 5 jego prompta).
const REFRESH_RESULT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    przejrzano: { type: 'number', description: 'liczba dokumentow w waskim scope' },
    akcje: { type: 'array', items: { type: 'string' }, description: 'wykonane akcje (Keep/Update/Replace/Archive/dedup CONCEPTS)' },
    slownik: { type: 'string', enum: ['posprzatany', 'bez zmian', 'brak pliku'] },
    // Refresh EDYTUJE istniejace dokumenty bazy wiedzy (w audytowanym runie zmodyfikowal siostrzany
    // solution), a nikt tych zmian nie commitowal — razem z artefaktami compound zostawaly w drzewie
    // i blokowaly bramke bootstrapu nastepnego runu. W required z tego samego powodu co plikiBinarne:
    // brak commita musi byc jawny, pole opcjonalne = agent cicho pomija commit.
    commit: { type: 'string', description: 'hash commita zmian bazy wiedzy ("" gdy nic nie zmieniono albo commit sie nie udal)' },
    indeks: { type: 'string', enum: ['zapisany', 'skrocony', 'bramka', 'bez zmian'], description: 'wynik `wiedza.mjs indeks --zapisz` po akcjach: zapisany / skrocony (zapisany=true, pominiete niepuste) / bramka (zapisany=false) / bez zmian (nie uruchomiony)' },
    stanZapisany: POLE_STANU,
  },
  required: ['przejrzano', 'slownik', 'commit', 'indeks', 'stanZapisany'],
}

// Pelny indeks wiedzy (P10, 6a pkt 60 g3a): waski refresh nie porzadkuje indeksu pod limit (w smoke'u P10 skrocil regule —
// utrata tresci), wiec indeks skrocony albo zatrzymany bramka idzie do operatora zdaniem w wyniku runu. Kopia zdania w dev-pr-wf.js (test rownosci).
const INDEKS_PELNY = 'Indeks wiedzy pelny — uruchom /dev-compound-refresh (pelny przeglad)'
function uwagaIndeksu(compound, refresh) {
  if (!compound || !['bramka', 'skrocony'].includes(compound.indeks)) return ''
  return refresh && refresh.indeks === 'zapisany' ? '' : INDEKS_PELNY
}

const refreshPrompt = (plik, kategoria) =>
  `Jestes czescia pipeline'u dev-autopilot. Utrzymujesz baze wiedzy PO zapisie nowego solution.
Wykonaj skill .claude/skills/dev-compound-refresh/SKILL.md w TRYBIE AUTONOMICZNYM (bez pytan), ale SCOPED — WASKO:
- Zakres = kategoria dotknieta tym runem${kategoria ? `: "${kategoria}"` : ` (wywnioskuj z ${plik})`} + plik docs/CONCEPTS.md.
- NIE przegladaj calej bazy docs/solutions/ — tylko ten waski scope (routing "Skupiony", 1-2 dokumenty).
- Cel: czy nowy solution (${plik}) podwaza/zastepuje siostrzany dokument w tej kategorii; dedup i weryfikacja hasel w docs/CONCEPTS.md; napraw nieaktualne referencje.
- Wykonuj bezpieczne akcje (Keep/Update/Archive/Replace gdy dowody wystarczajace); niejednoznaczne oznacz stale. Best-effort — nie blokuj.
- Subagentow nie uruchamiasz: zakres to 1-2 dokumenty, wiec badanie i dokument zastepczy (Replace) piszesz sam.
- Indeks wiedzy: \`node .claude/scripts/wiedza/wiedza.mjs indeks --zapisz\` po akcjach (Faza 1.7 skilla).
  Niepuste \`pominiete\` (indeks zapisany, ale skrocony do limitu znakow): tresci regul nie skracasz, nie scalasz i nie archiwizujesz solutions pod limit —
  to zadanie pelnego przegladu, ktory uruchamia operator; zwroc indeks="skrocony". Skrocona regula traci tresc, ktora dostaja buildery.
- PO wykonaniu akcji ZACOMMITUJ zmienione dokumenty bazy wiedzy. Kto zapisuje, ten commituje: dwa runy
  z rzedu zostawily artefakty bazy wiedzy niezacommitowane, a brudne drzewo blokuje bramke bootstrapu
  nastepnego runu autopilota (STOP "niezacommitowane zmiany").
  Staguj po whiteliscie: \`git add docs/solutions/ docs/CONCEPTS.md docs/learned-patterns.md\`
  (pomin sciezki, ktorych nie ma na dysku). ZAKAZ \`git add -A\` i \`git add .\`.
  Message: \`docs(solutions): odswiezenie bazy wiedzy — <co zmieniono>\`.
  Gdy nie zmieniles zadnego pliku albo commit sie nie udal — zwroc commit: "" i nie przerywaj.
Zwroc obiekt zgodny ze schematem RefreshResult (commit = hash commita lub "").`

// `compound` jest zadeklarowany na gorze pliku razem z reszta stanu runu (czyta go wynik runu na koncu).
let refresh = null
if (stan.zakonczenie.compound === 'pending') {
  await zapiszZaleglyStan()
  compound = await workflow('dev-compound-wf', { sciezka })
  // compound=done przed refreshem (P7): stan zapisuje refresh; bez refresha — zapis zalegly przed complete-wf.
  stan.zakonczenie.compound = 'done'
  oznaczStan()
  // Scoped refresh ZARAZ po compound — dedup/prune bazy dla dotknietej kategorii + CONCEPTS.md.
  // Odpala sie tylko gdy compound cos zapisal (compound.plik != null). Best-effort: nie blokuje complete.
  if (compound && compound.plik) {
    refresh = await agent(zeStanem(refreshPrompt(compound.plik, compound.kategoria)), { schema: REFRESH_RESULT, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: 'compound-refresh' })
    await potwierdzStan(refresh)
    log(`Compound-refresh (scoped): ${refresh ? `${refresh.przejrzano} dok., slownik=${refresh.slownik}, commit=${refresh.commit || 'brak'}` : 'agent zwrocil null'}`)
  }
}

// ── Ogrodnik (P15) ───────────────────────────────────────────────────────
// Obejscie z zadania N wchodzi do dossier N+1 jako „istniejacy wzorzec” — pomiar skryptem na zamknieciu zadania,
// agent oceny tylko przy przyroscie albo co N pomiarow (decyzja skryptu, .claude/scripts/ogrod/prog.mjs). Obaj agenci
// bez narzedzi edycji: propozycje ida do operatora sekcja „Ogrod” podsumowania, kod zostaje bez zmian.
// Kopia KATEGORIE i OPISY z .claude/scripts/ogrod/kategorie.mjs (workflowy sa self-contained) — test rownosci w ogrod.test.mjs.
const OGROD_KATEGORIE = ['wyciszenia', 'any', 'rzutowania', 'komentarze', 'pusty_catch']
const OGROD_OPISY = {
  wyciszenia: 'wyciszenia lint/TS',
  any: 'any',
  rzutowania: 'wymuszone rzutowania',
  komentarze: 'komentarze-obejscia',
  pusty_catch: 'puste catch',
}
const OGROD_SZCZEBLE = ['regula-lint', 'zadanie-sprzatajace', 'zostawic']
const OGROD_LIMIT_NOWYCH_W_SEKCJI = 10
const OGROD_LIMIT_PROPOZYCJI = 5

// Agent pomiaru przepisuje stdout skryptu jako tekst, JSON parsuje orkiestrator — haiku nie przepisuje pol po jednym.
const OGROD_POMIAR = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kod: { type: 'integer', description: 'kod wyjscia skryptu' },
    stdout: { type: 'string', description: 'stdout skryptu doslownie (jedna linia JSON)' },
    stderr: { type: 'string', description: 'stderr skryptu ("" gdy pusty)' },
  },
  required: ['kod', 'stdout', 'stderr'],
}

const OGROD_OCENA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    propozycje: {
      type: 'array',
      maxItems: OGROD_LIMIT_PROPOZYCJI,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          wzorzec: { type: 'string', description: 'co agenci skopiuja, jednym zdaniem' },
          kategoria: { type: 'string', enum: OGROD_KATEGORIE },
          miejsca: { type: 'array', items: { type: 'string' }, maxItems: 5, description: 'plik:linia' },
          szczebel: { type: 'string', enum: OGROD_SZCZEBLE },
          regula: { type: 'string', description: 'regula ESLint/TS dla szczebla regula-lint ("" dla pozostalych)' },
          doPosprzatania: { type: 'integer', description: 'liczba istniejacych miejsc, ktore regula zglosi' },
          uzasadnienie: { type: 'string' },
        },
        required: ['wzorzec', 'kategoria', 'miejsca', 'szczebel', 'regula', 'doPosprzatania', 'uzasadnienie'],
      },
    },
  },
  required: ['propozycje'],
}

// --zadanie: poprzedni pomiar to rekord innego zadania (swiezy run po nieudanej archiwizacji nie porownuje sie z soba).
function ogrodPomiarPolecenie(nazwaZadania) {
  return `node .claude/scripts/ogrod/ogrod.mjs pomiar --zadanie '${nazwaZadania}'`
}

function ogrodPomiarPrompt(nazwaZadania) {
  return `Uruchom w korzeniu repo (Bash), dokladnie jedno polecenie:
${ogrodPomiarPolecenie(nazwaZadania)}
Zwroc kod wyjscia, stdout doslownie (jedna linia JSON, bez skracania i formatowania) i stderr.
Innych polecen nie uruchamiasz.`
}

// Kazde pole, ktore czytaja sekcja i rekord: agent przepisujacy stdout moze go skrocic, a wyjatek tutaj zatrzymalby archiwizacje.
function pomiarKompletny(dane) {
  const d = dane.decyzja
  const liczby = (x) => Boolean(x) && OGROD_KATEGORIE.every((k) => Number.isInteger(x[k]))
  return liczby(dane.liczby) && Boolean(d) && liczby(d.przyrost) && typeof d.ocena === 'boolean' && typeof d.powod === 'string'
    && ['telemetria', 'diff'].includes(d.zrodlo) && Number.isInteger(d.bez_oceny) && Number.isInteger(dane.plikow)
    && Number.isInteger(dane.noweRazem) && Array.isArray(dane.nowe) && Array.isArray(dane.hotspoty) && typeof dane.commit === 'string'
}

/**
 * Wynik agenta pomiaru -> pomiar skryptu albo blad (stdout z polem `blad`, kod != 0, zly JSON, agent null).
 * @returns {{ pomiar: object | null, blad: string }}
 */
function pomiarZWyniku(wynik) {
  if (!wynik) return { pomiar: null, blad: 'agent pomiaru zwrocil null' }
  let dane
  try {
    dane = JSON.parse(wynik.stdout)
  } catch (e) {
    return { pomiar: null, blad: `stdout skryptu nie jest JSON (kod ${wynik.kod}): ${e.message}` }
  }
  if (wynik.kod !== 0 || !dane || dane.blad) return { pomiar: null, blad: (dane && dane.blad) || wynik.stderr || `kod ${wynik.kod}` }
  return pomiarKompletny(dane) ? { pomiar: dane, blad: '' } : { pomiar: null, blad: 'wynik skryptu bez kompletu pol' }
}

function ogrodOcenaPrompt(pomiar) {
  const wejscie = { liczby: pomiar.liczby, przyrost: pomiar.decyzja.przyrost, powod: pomiar.decyzja.powod, nowe: pomiar.nowe, hotspoty: pomiar.hotspoty }
  return `Jestes ogrodnikiem projektu: oceniasz wzorce w kodzie, ktore kolejne zadania agentow skopiuja jako „istniejacy wzorzec”.
Pomiar skryptu (caly projekt; „nowe” = wystapienia w liniach dodanych przez to zadanie, „hotspoty” = pliki z najwieksza liczba wystapien):
${JSON.stringify(wejscie)}

Powod oceny: ${pomiar.decyzja.powod}.
1. Pogrupuj wystapienia w wzorce (ten sam rodzaj obejscia). Dla kazdego wzorca przeczytaj kod w miejscach (Read, okolo 10 linii wokol).
2. Wzorzec uzasadniony (dyrektywa z opisem przyczyny w bibliotece zewnetrznej, @ts-expect-error w tescie typu, catch opisany i celowy)
   dostaje szczebel "zostawic". Pozostale:
   - "regula-lint": regula ESLint/TS zatrzyma nowe wystapienia; wchodzi razem z posprzataniem istniejacych miejsc, ktore zglosi
     (liczbe podaj w doPosprzatania: Grep po wzorcu w projekcie, bez node_modules, dist i .claude/);
   - "zadanie-sprzatajace": wzorzec do usuniecia, ale miejsc za duzo albo zmiana za ryzykowna na regule teraz.
3. Najwyzej ${OGROD_LIMIT_PROPOZYCJI} propozycji, najwazniejsze najpierw (nowe w zadaniu przed zastanymi). Bez wzorcow do zgloszenia — pusta lista.
Kodu nie zmieniasz i nie uruchamiasz polecen, ktore zmieniaja pliki: decyzje podejmuje operator po przeczytaniu propozycji.
Zwroc obiekt zgodny ze schematem.`
}

const OGROD_OPIS_SZCZEBLA = {
  'regula-lint': 'reguła lint teraz',
  'zadanie-sprzatajace': 'zadanie sprzątające',
  zostawic: 'zostawić',
}

/** @returns {string} sekcja markdown do podsumowania zadania (dosłownie). */
function sekcjaOgrodu(pomiar, blad, ocena) {
  if (!pomiar) {
    return `## Ogród\n\nPomiar nie powstał: ${blad}. Ręcznie: \`node .claude/scripts/ogrod/ogrod.mjs pomiar\`.\n`
  }
  const d = pomiar.decyzja
  const odniesienie = d.zrodlo === 'telemetria' ? 'względem poprzedniego zadania' : 'w liniach dodanych przez to zadanie (pierwszy pomiar w projekcie)'
  const znak = (n) => (n > 0 ? `+${n}` : String(n))
  const linie = [
    '## Ogród', '',
    `Pomiar całego projektu (${pomiar.plikow} plików JS/TS, commit ${pomiar.commit || 'brak'}); w nawiasie przyrost ${odniesienie}:`,
    ...OGROD_KATEGORIE.map((k) => `- ${OGROD_OPISY[k]}: ${pomiar.liczby[k]} (${znak(d.przyrost[k])})`),
    '',
  ]
  if (pomiar.noweRazem) {
    const lista = pomiar.nowe.slice(0, OGROD_LIMIT_NOWYCH_W_SEKCJI).map((w) => `\`${w.plik}:${w.linia}\` (${OGROD_OPISY[w.kategoria] || w.kategoria})`)
    const reszta = pomiar.noweRazem - lista.length
    linie.push(`Nowe w tym zadaniu (${pomiar.noweRazem}): ${lista.join(', ')}${reszta > 0 ? ` i ${reszta} więcej` : ''}.`, '')
  }
  if (!d.ocena) {
    linie.push(`Bez oceny — ${d.powod}.`)
  } else if (!ocena) {
    linie.push(`Ocena: ${d.powod}. Agent oceny nie zwrócił wyniku — propozycji brak; pomiar jest wyżej.`)
  } else if (!ocena.propozycje.length) {
    linie.push(`Ocena: ${d.powod}. Wynik: brak wzorców do zgłoszenia.`)
  } else {
    linie.push(`Ocena: ${d.powod}.`, '', '### Propozycje do decyzji operatora', '')
    for (const p of ocena.propozycje) {
      const regula = p.szczebel === 'regula-lint' ? ` (\`${p.regula}\`, z posprzątaniem ${p.doPosprzatania} miejsc)` : ''
      linie.push(`- [ ] **${p.wzorzec}** — ${OGROD_OPIS_SZCZEBLA[p.szczebel]}${regula}. ${p.uzasadnienie} Miejsca: ${p.miejsca.map((m) => `\`${m}\``).join(', ')}.`)
    }
  }
  linie.push('', 'Ogrodnik niczego nie zmienił w kodzie — każda propozycja czeka na decyzję operatora.')
  return `${linie.join('\n')}\n`
}

/** Rekord `ogrod` wyniku runu (telemetria run.ogrod; skrypt czyta z niego liczby i licznik nastepnego pomiaru). */
function rekordOgrodu(pomiar, blad, ocena) {
  if (!pomiar) return { status: 'blad', powod: blad }
  const szczeble = Object.fromEntries(OGROD_SZCZEBLE.map((s) => [s.replace(/-/g, '_'), 0]))
  for (const p of (ocena && ocena.propozycje) || []) szczeble[p.szczebel.replace(/-/g, '_')]++
  return {
    status: 'ok',
    commit: pomiar.commit,
    plikow: pomiar.plikow,
    liczby: pomiar.liczby,
    przyrost: pomiar.decyzja.przyrost,
    zrodlo: pomiar.decyzja.zrodlo,
    powod: pomiar.decyzja.powod,
    nowe: pomiar.noweRazem,
    // Agent oceny null = ocena sie nie odbyla: licznik bez zerowania, przeglad okresowy wroci w nastepnym pomiarze.
    ocena: Boolean(pomiar.decyzja.ocena && ocena),
    bez_oceny: pomiar.decyzja.ocena && ocena ? 0 : pomiar.decyzja.bez_oceny,
    propozycje: ocena ? ocena.propozycje.length : 0,
    szczeble,
  }
}

async function ogrodnik(nazwaZadania) {
  const wynik = await agent(ogrodPomiarPrompt(nazwaZadania), { schema: OGROD_POMIAR, agentType: 'klasa-mechaniczny-pomiar', label: 'ogrod:pomiar' })
  const { pomiar, blad } = pomiarZWyniku(wynik)
  const ocena = pomiar && pomiar.decyzja.ocena
    ? await agent(ogrodOcenaPrompt(pomiar), { schema: OGROD_OCENA, agentType: 'klasa-sceptyk', effort: 'medium', label: 'ogrod:ocena' })
    : null
  const rekord = rekordOgrodu(pomiar, blad, ocena)
  log(pomiar
    ? `Ogrod: ${OGROD_KATEGORIE.map((k) => `${k}=${pomiar.liczby[k]}`).join(', ')}; ${pomiar.decyzja.powod}${rekord.ocena ? `; propozycje: ${rekord.propozycje}` : ''}`
    : `UWAGA: ogrod — pomiar nie powstal (${blad}); archiwizacja idzie dalej`)
  return { sekcja: sekcjaOgrodu(pomiar, blad, ocena), rekord }
}
// ── Koniec ogrodnika ─────────────────────────────────────────────────────

// ── Testy niestabilne (punkt 8) ──────────────────────────────────────────
// Flake infrastruktury (plik pada w pelnym suicie, przechodzi w izolacji) agenci odnotowuja w wyniku jako
// „flake-infra: <plik> (PASS w izolacji)” (BLOK_DLUGIE_KOMENDY) i nie licza go jako FAIL. Orkiestrator zbiera te pliki
// z wynikow execute, review, fixa i walidacji. Walidacja koncowa dopisuje tez testy losowe: zwykla porazka, ktora w powtorce
// znika (krok 2a jej polecenia, pole testyPadniete). Wynik runu niesie liste (telemetria run.niestabilne_testy, takze przy STOP-ie).
// Na zamknieciu skrypt liczy rozne runy projektu z flake'iem na kazdym pliku: plik z dwoma i wiecej idzie do naprawy
// (sekcja podsumowania i nastepne kroki). Tylko funkcje: deklaracje sa wyniesione, a orkiestracja woła je przed tym blokiem.

/** Pliki z adnotacji flake-infra w wyniku agenta albo workflowu; nazwa tylko ze znakow sciezki (idzie do polecenia skryptu). */
function plikiFlakeInfra(wynik) {
  if (!wynik) return []
  const tekst = typeof wynik === 'string' ? wynik : JSON.stringify(wynik)
  const pliki = [...tekst.matchAll(/flake-infra:\s*`?([\w./@+-]+\.[A-Za-z0-9]+)/g)].map((m) => m[1])
  return [...new Set(pliki)]
}

/** Dopisuje pliki z wyniku do zbioru runu; nowy plik dostaje linie logu ze zrodlem. */
function odnotujFlaki(zbior, wynik, zrodlo) {
  for (const plik of plikiFlakeInfra(wynik)) {
    if (!zbior.has(plik)) log(`Flake infra: ${plik} (${zrodlo}) — PASS w izolacji, odnotowany do listy testow niestabilnych`)
    zbior.add(plik)
  }
}

/** Sciezka idzie do polecenia skryptu w apostrofach, lista po przecinku. */
function sciezkaTestu(plik) {
  return /^[\w./@+()[\] -]+\.[A-Za-z0-9]+$/.test(plik)
}

function jednaLinia(tekst) {
  return String(tekst).replace(/\s+/g, ' ').trim()
}

/** Testy, ktorych nie wolno uznac za losowe: padly takze w powtorce albo nikt powtorki nie zrobil. */
function trwalePorazki(walidacja) {
  return (walidacja.testyPadniete || []).filter((t) => t.powtorka === 'padl' || t.powtorka === 'nie-sprawdzono')
}

/** Jedyna porazka to testy losowe: nic innego nie padlo, a w bledach nie ma nic poza scenariuszami [E2E] (te maja wlasna bramke). */
function tylkoTestyLosowe(walidacja) {
  const padniete = walidacja.testyPadniete || []
  return padniete.some((t) => t.powtorka === 'przeszedl') && !trwalePorazki(walidacja).length
    && ![walidacja.typecheck, walidacja.lint, walidacja.build].includes('FAIL') && (walidacja.bledy || []).every((b) => b.includes('[E2E]'))
}

/**
 * Czerwony typecheck, lint albo build to porazka takze przy wynik=PASS (filar 3, ocena zewnetrzna 1.01.2027, A3). Wynik poprawiamy przed
 * `padlKod`: tylko FAIL cofa porzadki, ktore popsuly build, a z PASS zadanie szlo do archiwum z kodem, ktory sie nie buduje.
 */
function wymusFailKrokow(walidacja) {
  const czerwone = ['typecheck', 'lint', 'build'].filter((k) => walidacja[k] === 'FAIL')
  if (!czerwone.length || walidacja.wynik === 'FAIL') return
  log(`NIESPOJNOSC walidacji: ${czerwone.join(', ')} FAIL przy wynik=${walidacja.wynik} — wymuszam FAIL`)
  walidacja.wynik = 'FAIL'
  walidacja.bledy = [...(walidacja.bledy || []), ...czerwone.map((k) => `${k}: FAIL`)]
}

/**
 * Test, ktory padl w pelnym biegu i przeszedl w powtorce, idzie na te sama liste co flake infrastruktury. Vibersi 27.12: taki test cofnal cztery
 * dobre commity porzadkow i nie trafil do podsumowania. Wynik niezgodny z lista testow poprawia JS (filar 3), a nie zaufanie do agenta.
 */
function odnotujLosowe(losowe, zbior, walidacja) {
  if (!walidacja) return
  wymusFailKrokow(walidacja)
  for (const t of (walidacja.testyPadniete || []).filter((x) => x.powtorka === 'przeszedl')) {
    const plik = t.plik.trim()
    log(`Test losowy: „${jednaLinia(t.test)}” (${plik}) — padl w pelnym biegu, przeszedl w powtorce, nie jest porazka walidacji`)
    if (!sciezkaTestu(plik)) continue
    zbior.add(plik)
    losowe.set(plik, [...new Set([...(losowe.get(plik) || []), jednaLinia(t.test)])])
  }
  const trwale = trwalePorazki(walidacja)
  const e2e = [...(walidacja.e2eNieuruchomione || []), ...(walidacja.e2eFail || [])]
  if (walidacja.wynik !== 'FAIL' && (trwale.length || (/^\s*FAIL/i.test(walidacja.testy || '') && !tylkoTestyLosowe(walidacja)))) {
    log(`NIESPOJNOSC walidacji: czerwone testy przy wynik=${walidacja.wynik} — wymuszam FAIL`)
    walidacja.wynik = 'FAIL'
    walidacja.bledy = [...(walidacja.bledy || []), ...(trwale.length ? trwale.map((t) => `test „${jednaLinia(t.test)}” (${t.plik}): powtorka ${t.powtorka}`) : [`testy: ${walidacja.testy}`])]
  } else if (walidacja.wynik === 'FAIL' && !e2e.length && ['PASS', 'n/a'].includes(walidacja.build) && tylkoTestyLosowe(walidacja)) {
    log('NIESPOJNOSC walidacji: wynik=FAIL, a padly tylko testy losowe — wymuszam PASS')
    walidacja.wynik = 'PASS'
  }
}

function niestabilnePolecenie(pliki) {
  return `node .claude/scripts/telemetria/niestabilne.mjs --biezace '${pliki.join(',')}'`
}

function niestabilnePrompt(pliki) {
  return `Uruchom w korzeniu repo (Bash), dokladnie jedno polecenie:
${niestabilnePolecenie(pliki)}
Zwroc kod wyjscia, stdout doslownie (jedna linia JSON, bez skracania i formatowania) i stderr.
Innych polecen nie uruchamiasz.`
}

/**
 * Wynik agenta -> lista plikow skryptu albo blad (agent null, zly JSON, kod != 0, wpis bez kompletu pol).
 * @returns {{ pliki: Array<{ plik: string, runy: number, doNaprawy: boolean }> | null, blad: string }}
 */
function niestabilneZWyniku(wynik) {
  if (!wynik) return { pliki: null, blad: 'agent pomiaru zwrocil null' }
  let dane
  try {
    dane = JSON.parse(wynik.stdout)
  } catch (e) {
    return { pliki: null, blad: `stdout skryptu nie jest JSON (kod ${wynik.kod}): ${e.message}` }
  }
  if (wynik.kod !== 0 || !dane || dane.blad) return { pliki: null, blad: (dane && dane.blad) || wynik.stderr || `kod ${wynik.kod}` }
  const komplet = Array.isArray(dane.pliki) && dane.pliki.every((p) => p && typeof p.plik === 'string' && Number.isInteger(p.runy) && typeof p.doNaprawy === 'boolean')
  return komplet ? { pliki: dane.pliki, blad: '' } : { pliki: null, blad: 'wynik skryptu bez kompletu pol' }
}

function runyOpis(n) {
  if (n === 1) return '1 run'
  return n >= 2 && n <= 4 ? `${n} runy` : `${n} runów`
}

/** @returns {string} sekcja markdown do podsumowania zadania (doslownie); '' gdy run nie mial flake'ow. */
function sekcjaNiestabilnych(biezace, pliki, blad, losowe = new Map(), opisy = new Map()) {
  const wczesniejsze = [...opisy.keys()].filter((p) => !biezace.includes(p))
  if (!biezace.length && !wczesniejsze.length) return ''
  const linie = ['## Niestabilne testy', '']
  const nazwy = (plik) => (losowe.has(plik) ? ` (${losowe.get(plik).map((n) => `„${n}”`).join(', ')})` : '')
  const stanPliku = (plik) => (opisy.has(plik) ? `; ${opisy.get(plik)}` : '')
  if (!biezace.length) linie.push('W tym przebiegu żaden test nie padł losowo.')
  else if (!pliki) {
    linie.push(`Pliki testów, które w tym runie padły w pełnym zestawie, a w powtórce przeszły: ${biezace.map((p) => `\`${p}\`${nazwy(p)}${stanPliku(p)}`).join(', ')}.`,
      `Liczby runów nie powstały: ${blad}. Ręcznie: \`node .claude/scripts/telemetria/niestabilne.mjs\`.`)
  } else {
    linie.push('Pliki testów, które w tym runie padły w pełnym zestawie, a w powtórce przeszły, i liczba runów projektu z takim zdarzeniem:',
      ...pliki.map((p) => `- \`${p.plik}\`${nazwy(p.plik)}: ${runyOpis(p.runy)}${p.doNaprawy ? ' — do naprawy' : ''}${stanPliku(p.plik)}`))
  }
  if (wczesniejsze.length) linie.push('', 'Z wcześniejszego, zatrzymanego przebiegu tego zadania:', ...wczesniejsze.map((p) => `- \`${p}\`: ${opisy.get(p)}`))
  linie.push('', 'Test dodany albo zmieniony w tym zadaniu autopilot naprawia od razu, gdy ustali przyczynę. Poza tym do naprawy idzie plik z takim zdarzeniem w co najmniej dwóch różnych runach. Naprawa: znajdź przyczynę (czekanie na upływ czasu, stan wspólny między testami, za ciężki plik) i ją usuń albo usuń test z zapisanym powodem. Bez sleepów, ponawiania do skutku i cichego pomijania testu; zmianę konfiguracji runnera zatwierdza operator.')
  return `${linie.join('\n')}\n`
}

/** Krok zamkniecia: agent pomiaru tylko, gdy run mial flake'i. @returns {Promise<{ sekcja: string, doNaprawy: Array<{ plik: string, runy: number }> }>} */
async function testyNiestabilne(biezace, losowe, poprawki = { opisy: new Map(), naprawione: new Set() }) {
  if (!biezace.length) return { sekcja: sekcjaNiestabilnych([], null, '', losowe, poprawki.opisy), doNaprawy: [] }
  const wynik = await agent(niestabilnePrompt(biezace), { schema: OGROD_POMIAR, agentType: 'klasa-mechaniczny-pomiar', label: 'niestabilne:pomiar' })
  const { pliki: zmierzone, blad } = niestabilneZWyniku(wynik)
  const pliki = zmierzone && zmierzone.map((p) => ({ ...p, doNaprawy: p.doNaprawy && !poprawki.naprawione.has(p.plik) }))
  const doNaprawy = (pliki || []).filter((p) => p.doNaprawy).map((p) => ({ plik: p.plik, runy: p.runy }))
  log(pliki
    ? `Testy niestabilne: ${pliki.map((p) => `${p.plik}=${p.runy}`).join(', ')}${doNaprawy.length ? `; do naprawy: ${doNaprawy.length}` : ''}`
    : `UWAGA: testy niestabilne — liczby runow nie powstaly (${blad}); pliki z tego runu ida do podsumowania bez liczb`)
  return { sekcja: sekcjaNiestabilnych(biezace, pliki, blad, losowe, poprawki.opisy), doNaprawy }
}
// ── Koniec testow niestabilnych ──────────────────────────────────────────

// Punkt 4: sekcja podsumowania zadania z liczba napraw z testem czerwonym przed poprawka. Fazy ze stanu, nie raporty runu: po STOP-ie raporty
// maja tylko fazy ostatniego przebiegu. '' bez napraw z listy K-6.
/** @returns {string} sekcja markdown do podsumowania zadania (doslownie) */
function sekcjaTestowPrzedPoprawka(fazy) {
  const wpisy = (fazy || []).map((f) => f && f.testyPrzedPoprawka).filter(Boolean)
  const suma = (waga) => wpisy.reduce((a, t) => ({
    wymagane: a.wymagane + (t[waga]?.wymagane || 0),
    zTestem: a.zTestem + (t[waga]?.zTestem || 0),
    bezDanych: a.bezDanych + (t[waga]?.wymagane && t[waga].zTestem === null ? t[waga].wymagane : 0),
  }), { wymagane: 0, zTestem: 0, bezDanych: 0 })
  const p1 = suma('p1')
  const p2 = suma('p2')
  if (!p1.wymagane && !p2.wymagane) return ''
  const linia = (etykieta, x) => `- ${etykieta}: ${x.zTestem} z ${x.wymagane}${x.bezDanych ? ` (bez wyniku kontroli fixa: ${x.bezDanych})` : ''}`
  return `${[
    '## Test przed poprawką',
    '',
    'Naprawy, przy których kontrola fixa uruchomiła test na kodzie sprzed poprawki i test padł, czyli jest dowód, że poprawka naprawia błąd:',
    linia('P1', p1),
    linia('P2 z osi poprawności i bezpieczeństwa', p2),
    '',
    'Naprawa bez takiego testu dostała pozycję K-6 w jedynej turze poprawek; po niej kontrola nie biegnie ponownie, więc brak sprawdzisz w commicie „kontrola diffu naprawczego”.',
  ].join('\n')}\n`
}

// Paczka 4 (26.12.2026): bramka bez narzedzia konczy sie po cichu, wiec dashboard i Exam Platform przeszly wiele zadan bez kontroli
// martwego kodu i nikt o tym nie wiedzial. Kontrole wszystkich faz zadania, ze stanu; `brak` dotyczy narzedzia calego projektu, `blad` jednej fazy.
const NAZWY_KONTROLI = {
  typecheck: 'typy', eslint: 'reguły kodu (ESLint)', formatowanie: 'formatowanie', polskieZnaki: 'polskie znaki w tekstach', testyTypow: 'testy typów', knip: 'martwy kod', kopie: 'kopie funkcji',
  sizeLimit: 'rozmiar strony', stack: 'reguły stacku', migracje: 'niezmienność migracji', migracjeSuma: 'sumy migracji',
  testyUsuniete: 'usunięte testy', akceptacja: 'testy akceptacyjne', stryker: 'siła testów (Stryker)',
}

/** @returns {{ nazwa: string, opis: string }[]} kontrole, ktorych projekt nie ma w zadnej fazie, i te, ktore padly w ktorejs fazie */
function kontroleNiedzialajace(fazy) {
  const wpisy = (fazy || []).flatMap((f) => (f.kontrole || []).map((k) => ({ ...k, faza: f.numer })))
  return [...new Set(wpisy.map((k) => k.nazwa))].flatMap((n) => {
    const przebiegi = wpisy.filter((k) => k.nazwa === n)
    const nazwa = NAZWY_KONTROLI[n] || n
    const zPowodem = (tekst, powod) => (powod ? `${tekst} (${powod})` : tekst)
    const bledy = przebiegi.filter((p) => p.status === 'blad')
    if (bledy.length) return [{ nazwa, opis: zPowodem(`kontrola padła w fazie ${bledy.map((p) => p.faza).join(', ')}`, bledy[0].powod) }]
    const braki = przebiegi.filter((p) => p.status === 'brak')
    return braki.length && !przebiegi.some((p) => p.status === 'ok') ? [{ nazwa, opis: zPowodem('nie działała w żadnej fazie', braki[0].powod) }] : []
  })
}

/** @returns {string} sekcja markdown do podsumowania zadania (doslownie); '' gdy wszystkie kontrole dzialaly */
function sekcjaKontroli(kontrole) {
  if (!kontrole.length) return ''
  return `${[
    '## Kontrole, które nie działały',
    '',
    'Tych rzeczy automat w tym zadaniu nie sprawdził w całości, więc zielony wynik o nich nie mówi:',
    ...kontrole.map((k) => `- ${k.nazwa}: ${k.opis}`),
    '',
    'Komendy dla martwego kodu i rozmiaru strony podaje doctor: `bash .claude/scripts/doctor/doctor.sh`. Pozostałe kontrole opisuje README szablonu, sekcja „Bramki domknięcia”.',
  ].join('\n')}\n`
}

let complete = null
let ogrod = null
// Punkt 8: przed archiwizacja, bo sekcja idzie do podsumowania razem z ogrodem; agent tylko przy flake'ach w tym runie.
const niestabilne = await testyNiestabilne([...flakiRunu], losoweRunu, poprawkiLosowych)
const kontrole = kontroleNiedzialajace(stan.fazy)
if (kontrole.length) log(`UWAGA: kontrole, ktore nie dzialaly: ${kontrole.map((k) => `${k.nazwa} — ${k.opis}`).join('; ')}`)
if (stan.zakonczenie.complete === 'pending') {
  // Wyjscia compound/refresh (solution, regula, slownik) — complete-wf dostaje je jako dodatkowy pathspec.
  // Refresh sam commituje po whiteliscie (patrz refreshPrompt), ale to best-effort: gdy jego commit sie nie
  // uda (albo compound nie domknie swojego), run konczylby sie OK z brudnym drzewem i nastepny bootstrap
  // STOP-owalby. Katalogowo, nie punktowo: refresh edytuje TAKZE siostrzane solutions (Update/Replace/Archive ->
  // docs/solutions/_archived/), CONCEPTS.md i indeks docs/learned-patterns.md niezaleznie od pol CompoundResult, a nie
  // raportuje sciezek. Bootstrap gwarantuje czyste drzewo na starcie, wiec wszystko brudne pod tymi sciezkami
  // pochodzi z tego runu. complete-wf pomija sciezki nieistniejace (krok 8), wiec brak katalogu nie szkodzi.
  const dodatkowePathspec = compound
    ? ['docs/solutions', 'docs/CONCEPTS.md', 'docs/learned-patterns.md']
    : []
  // Ogrodnik po compound-refresh, przed archiwizacja: sekcja „Ogrod” idzie do podsumowania zadania (complete-wf, krok 4).
  ogrod = await ogrodnik(stan.nazwaZadania)
  await zapiszZaleglyStan()
  complete = await workflow('dev-docs-complete-wf', { nazwaZadania: stan.nazwaZadania, dodatkowePathspec, sekcjaOgrodu: [sekcjaKontroli(kontrole), sekcjaPorzadkow(wynikPorzadkow), ogrod.sekcja, niestabilne.sekcja, sekcjaTestowPrzedPoprawka(stan.fazy)].filter(Boolean).join('\n') })
  if (complete && (!complete.archiwum || !complete.commit)) {
    log(`UWAGA: archiwizacja NIE domknieta (archiwum=${complete.archiwum || 'brak'}, commit=${complete.commit || 'brak'}): ${(complete.rezultaty || []).join('; ') || 'bez szczegolow'} — zadanie moglo zostac w docs/active/, sprawdz git status`)
  }
  // Smoke operatora (dokument #2 dla czlowieka) powstaje w complete-wf z sekcji "Operator checklist faza N",
  // [Manual] i findingow OPERATOR — to jest lista "co sprawdzic recznie po zielonym automacie".
  // Logujemy sciezke wprost, bo to pierwsza rzecz, ktorej operator szuka po runie.
  // Cztery stany, nie dwa: `complete === null` (caly complete-wf padl) i `smokeStatus === 'agent-null'`
  // (agent smoke'u padl 2x) to AWARIE — nie wolno ich logowac jako "brak pozycji", bo operator uznalby,
  // ze nie ma nic do sprawdzenia, a Operator checklist/[Manual] nigdy nie trafily do docs/operator/.
  if (!complete) {
    log('UWAGA: complete-wf zwrocil null — smoke operatora i archiwizacja w stanie NIEZNANYM; sprawdz docs/active/ i docs/operator/ recznie')
  } else if (complete.smokeStatus === 'agent-null') {
    log(`UWAGA: smoke operatora NIE powstal (agent padl 2x) — pozycje Operator checklist/[Manual] nie zostaly przeniesione; wygeneruj recznie: /dev-docs-complete ${stan.nazwaZadania}`)
  } else if (complete.smokeOperatora) {
    log(`Smoke operatora do przejscia recznie: ${complete.smokeOperatora}`)
  } else {
    log('Smoke operatora: brak pozycji do recznego sprawdzenia (plik nie powstal)')
  }
}

if (uwagaIndeksu(compound, refresh)) log(uwagaIndeksu(compound, refresh))
log(`Autopilot koniec: ${kolejka.length} faz w tym runie, ${fazyUkonczone(stan.fazy)}/${stan.fazy.length} domknietych w zadaniu (koszt runu: raport telemetrii — .claude/scripts/telemetria/raport.mjs)`)
// Log bierze fazy ze stanu, nie z `raporty`: faza z review w poprzednim runie (STOP, potem swiezy run) nie ma raportu w tym runie.
const e2eNieOdegrane = fazyNieOdegrane(stan.fazy.map((f) => ({ faza: f.numer, przebieg: f.metryki && f.metryki.przebieg })))
if (e2eNieOdegrane.length) log(`UWAGA: E2E nie odegrano w ${e2eNieOdegrane.length} fazach zadania (tester interaktywny bez PASS i FAIL): ${e2eNieOdegrane.map((f) => `faza ${f.faza} — scenariuszy: ${f.scenariusze}`).join('; ')}. Gate i status runu bez zmian; scenariusze do odegrania recznie albo ponownie.`)

return {
  status: 'OK',
  nazwaZadania: stan.nazwaZadania,
  fazyUkonczone: fazyUkonczone(stan.fazy),
  fazyWRunie: kolejka.length,
  historia,
  raporty,
  walidacja: stan.walidacjaWynik || 'done w poprzednim runie',
  e2eSrodowisko: e2eTrwaleMartwe ? 'martwe' : e2eBylaPrzegladarka ? 'gotowe' : srodowiskoE2E,
  archiwum: complete && complete.archiwum,
  archiwumCommit: (complete && complete.commit) || '',
  // Plik decyzji i rozmiar PR (P4) — UWAGA, nie STOP: operator decyduje o podziale PR-a.
  uwagiArchiwum: (complete && complete.uwagi) || [],
  // Punkt 53: zadanie w toku z nieaktualnym przegladem spojnosci planu albo przeglad z zastrzezeniem (faza zamknieta bez
  // czytania za zgoda operatora) — run poszedl, operator widzi uwage w wyniku.
  uwagaSpojnosci: bramkaSpojnosci.uwaga,
  nastepneKroki: nastepneKroki({ smoke: (complete && complete.smokeOperatora) || '', raporty, niestabilne: niestabilne.doNaprawy, kontrole, propozycjeBramek: (compound && compound.propozycjeBramek) || [], czesc: complete && complete.czesciPr ? complete.pierwszaCzesc || 1 : null, zadanie: stan.nazwaZadania, decyzjeZPliku: stan.walidacjaWynik ? (stan.walidacjaWynik.decyzjeOtwarte || []) : null, otwarte: (complete && complete.otwarte) || null, smokeStatus: complete ? complete.smokeStatus : (stan.zakonczenie.complete === 'done' ? null : 'complete-null'), niezapisane: decyzjeNiezapisane, nieOdegraneZeStanu: e2eNieOdegrane }),
  decyzjeNiezapisane,
  smokeOperatora: (complete && complete.smokeOperatora) || '',
  smokeStatus: complete ? (complete.smokeStatus || 'brak-pola') : (stan.zakonczenie.complete === 'done' ? 'done-w-poprzednim-runie' : 'complete-null'),
  archiwizacjaStatus: complete ? (complete.archiwum && complete.commit ? 'ok' : 'niedomknieta') : (stan.zakonczenie.complete === 'done' ? 'done-w-poprzednim-runie' : 'complete-null'),
  solution: compound && compound.plik,
  wiedza: compound && compound.wiedza,
  indeks: compound && compound.indeks,
  // Szczebel kod/lint z compoundu (P10): propozycje bramek do decyzji operatora — do wdrozenia bramki ida do indeksu jak regula.
  propozycjeBramek: (compound && compound.propozycjeBramek) || [],
  // Punkt 43: mechanizm, ktory poprawka juz wprowadzila (plik:linia) — raport podaje go jako wdrozony, bez pytania do operatora.
  bramkiWdrozone: (compound && compound.bramkiWdrozone) || [],
  uwagaIndeksu: uwagaIndeksu(compound, refresh),
  refresh: refresh ? refresh.slownik : 'pominieto',
  // Pomiar ogrodnika (P15) — telemetria run.ogrod; null, gdy archiwizacja byla w poprzednim runie.
  ogrod: ogrod ? ogrod.rekord : null,
  // Paczka 8: ile martwego kodu i kopii zniklo przed walidacja (telemetria run.porzadki); null, gdy walidacja byla w poprzednim runie.
  porzadki: wynikPorzadkow && wynikPorzadkow.rekord,
  // Punkt 8: pliki z flake'iem infrastruktury w tym runie (telemetria run.niestabilne_testy) i te z nich, ktore ida do naprawy.
  niestabilneTesty: [...flakiRunu],
  testyDoNaprawy: niestabilne.doNaprawy,
}
