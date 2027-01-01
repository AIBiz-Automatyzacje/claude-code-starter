export const meta = {
  name: 'dev-docs-review-wf',
  description: 'Code review jednej fazy: reviewerzy, verify P1/P2, raport, severity gate.',
  whenToUse: 'Wolany przez dev-autopilot-wf; standalone: args {sciezka, faza}.',
  phases: [
    { title: 'Review', detail: 'dossier fazy (z domkniecia albo zapasowy agent) + reviewerzy rownolegle wg routingu domenowego (do 7: security, performance, code-quality, correctness, spec-compliance, test-coverage, e2e)' },
    { title: 'Verify', detail: 'adversarial verify: P1 = 3 sceptykow (2/3), P2 = jeden sceptyk na porcje 4 findingow posortowanych po pliku' },
    { title: 'Zapis', detail: 'raport + bookkeeping + severity gate' },
  ],
}

// Kopia stalej z dev-autopilot-wf.js (workflowy sa self-contained — przy zmianie synchronizuj recznie).
// Doklejana do promptow agentow, ktorzy URUCHAMIAJA komendy (test-coverage, e2e) — reviewerzy read-only jej nie potrzebuja.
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

// Doklejany do reviewerow i do sceptykow w Verify. Powod (run team-os-hub-api, 2026-07-24):
// skrypt migracji wstawial surowym INSERT-em dane z PUBLICZNIE eksponowanego Postgresa, omijajac
// walidacje tozsamosci/limitow z warstwy API. Cala klasa (spoofing from_user, splice do cudzego
// watku, obejscie MAX_*_LEN) zostala zredukowana do dwoch P3 z uzasadnieniem "skrypt jednorazowy,
// usuwany w kolejnym IU". Zewnetrzny commit-reviewer nazwal to authentication-bypass/high.
const BLOK_ZAUFANIE = `
=== GRANICE ZAUFANIA POZA WARSTWA API (przy ocenie wagi) ===
Skrypty migracyjne, ETL, importy, seedy, joby wsadowe i narzedzia jednorazowe, ktore zapisuja dane z pominieciem
warstwy API, sa granica zaufania: obowiazuje je ta sama walidacja tozsamosci, limitow i ksztaltu danych co endpointy.
Pytanie kontrolne: czy zrodlo danych moglo byc zapisywalne przez kogos z zewnatrz?
Opis "jednorazowy", "throwaway", "usuwany w kolejnym IU" albo "tylko lokalnie" nie obniza wagi, bo skutek liczy sie
w chwili, w ktorej skrypt zostanie uruchomiony na realnych danych.
=== KONIEC BLOKU GRANIC ZAUFANIA ===`

// Doklejany do KAZDEGO agenta zglaszajacego findingi (reviewerzy, test-coverage, e2e).
// Powod (telemetria 5 zadan / 16 faz): P1=2, P2=29, P3=179 — P3 to 85% calego outputu review. Za kazdy P3 placimy
// generacja u kilku reviewerow, dedupem semantycznym i promptem scribe'a. Od P8 P3 nie ida do fixa — scribe zapisuje je
// w known-issues, skad trafiaja do opisu PR i bota. Limit dotyczy WYLACZNIE P3: przemilczany P1 to katastrofa.
const BLOK_LIMIT_P3 = `
=== LIMIT I AKCYJNOSC P3 (nity) ===
Zglaszasz najwyzej 5 findingow P3; gdy widzisz wiecej, wybierz 5 najwartosciowszych. Limit dotyczy wagi P3 — P1 i P2
zglaszasz wszystkie, bo przemilczany P1 kosztuje wiecej niz kazda liczba nitow. Findingi typu OPERATOR (warunek
srodowiskowy, nie defekt), DECYZJA (naprawa poza planem) i P3 z utrataDanych=true nie wliczaja sie do piatki.
P3 trafia do known-issues zadania i do opisu PR, gdzie czyta go operator albo bot bez kontekstu tego review, wiec
zglaszasz go wtedy, gdy spelnia oba warunki:
  (a) pole \`plik\` wskazuje dokladnie jeden plik z numerem linii (\`sciezka/plik.ts:123\`, nie "?", "kilka miejsc"
      ani sam katalog) — P3 rozlany po wielu plikach to refaktor, nie nit;
  (b) opis zawiera zdanie akcji: co zmienic i na co, tak konkretnie, ze da sie to zrobic bez pytan
      (np. "zamien \`as SessionRow\` na guard \`isSessionRow()\` z linii 12", a nie "poprawic typowanie").
"Warto by rozwazyc", "mozna by dodac wiecej testow", "nazwa moglaby byc lepsza" i "do przemyslenia" nie sa findingami.
Zero akcyjnych P3 daje zero P3 w wyniku: pusty nit placi dedup i miejsce w opisie PR, a nikt go nie wykona.
=== KONIEC BLOKU LIMITU P3 ===`

// Globalny limit P3 PO dedupie (port z mobile, 2026-08-08). BLOK_LIMIT_P3 dziala per reviewer, wiec agregat i tak
// dochodzil do 20-24 P3 na faze (run feedback-marcin-poprawki: 90 P3 na 5 faz). Od P8 P3 nie ida do fixa, wiec 15
// to sufit raportu i known-issues; strojenie po telemetrii (przebieg.p3Odrzucone mowi, ile ucielismy).
const LIMIT_P3_GLOBALNY = 15

// ── Schematy ──────────────────────────────────────────────────────────────

const FINDINGS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          severity: { type: 'string', enum: ['P1', 'P2', 'P3'] },
          typ: { type: 'string', enum: ['KOD', 'TEST', 'E2E', 'OPERATOR', 'DECYZJA'], description: 'OPERATOR = weryfikacja niewykonalna headless (wymaga realnego deploya / zewnetrznego srodowiska / providera OAuth) — nie defekt kodu, nie idzie do fix. DECYZJA = defekt realny, ale naprawa wykracza poza plan (Granice planu, nowa zaleznosc albo runner, platna funkcja dostawcy, zmiana zachowania dla uzytkownika spoza planu) — rozstrzyga operator, nie idzie do fix' },
          plik: { type: 'string', description: 'plik:linia lub "?"' },
          opis: { type: 'string' },
          utrataDanych: { type: 'boolean', description: 'true: przez ten defekt przepada, cofa sie do starszej wersji albo zostaje nadpisane cos, co uzytkownik wpisal, zapisal lub dostal i czego sam nie odzyska (odpowiedz, formularz, plik, jednorazowy link). false: kazdy inny defekt, takze zly komunikat, widok nieaktualny do odswiezenia i brak testu' },
        },
        required: ['severity', 'typ', 'plik', 'opis', 'utrataDanych'],
      },
    },
  },
  required: ['findings'],
}

// Recenzent zgodnosci rozlicza uwagi agentow budujacych (plan krotszego odbioru, IU-9): findingami z identyfikatorem uwagi na poczatku
// opisu, a uwage, ktora nie wymaga pracy, wpisem `uwagiZamkniete`. Bez tego wpisu informacyjne nastepne kroki (dawne runy: do 85
// na zadanie) wracalyby w review kazdej fazy i w kazdym zapisie stanu.
const FINDINGS_ZGODNOSCI = {
  ...FINDINGS,
  properties: {
    ...FINDINGS.properties,
    uwagiZamkniete: {
      type: 'array',
      description: 'uwagi z bloku UWAGI AGENTÓW BUDUJĄCYCH, ktore nie wymagaja pracy; bez bloku pomin pole',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', description: 'identyfikator uwagi, np. U2.1' },
          powod: { type: 'string', description: 'plik:linia dowodu, ze praca jest zrobiona, albo jedno zdanie, dlaczego nie ma czego robic' },
        },
        required: ['id', 'powod'],
      },
    },
  },
}

// Tester E2E zwraca JAWNY przebieg per checkbox. Powod (review adwersaryjny 2026-08-23, P1, port z mobile):
// wczesniej jedynym sygnalem PASS dla scribe'a byl BRAK findingu — a brak findingu daje tez tester zabity
// przez runtime (null) albo flow pominiety po cichu. Scribe odznaczal wtedy [E2E] jako PASS bez zadnego
// przebiegu w przegladarce (falszywa zielen, ktorej completion-gate juz nie lapie, bo widzi [x]).
const E2E_RESULT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    findings: FINDINGS.properties.findings,
    przebiegi: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          checkbox: { type: 'string', description: 'tresc wiersza checkboxa [E2E] z *-zadania.md skopiowana 1:1 (bez "- [ ] ", lacznie z ewentualnym suffixem "(SKIP — …)"/"(FAIL: …)")' },
          flow: { type: 'string', description: 'kebab-case IDENTYFIKATOR flow z linii [E2E] (pierwszy backtick w linii; dla runnera <etap>-run-all.sh — jego sciezka z tego backticka) — KLUCZ dopasowania dla scribe (tresc checkboxa moze sie roznic suffixami); "" TYLKO gdy linia nie ma zadnego backticka (starszy format — wtedy scribe dopasowuje po znormalizowanej tresci). Czy flow ma osobny plik: .claude/stack/plan-e2e.md, sekcja „Linia scenariusza”' },
          wynik: { type: 'string', enum: ['PASS', 'FAIL', 'SKIP'] },
          // P14: kategoria przyczyny SKIP decyduje, czy scenariusz idzie do fixa, czy na [Manual] (PRZYCZYNY_SKIP).
          przyczyna: { type: 'string', enum: ['nie-dotyczy', 'srodowisko', 'limit-zewnetrzny', 'harness', 'brak-seeda', 'scenariusz-niewykonalny'], description: 'PASS/FAIL: nie-dotyczy. SKIP: srodowisko (aplikacja, baza albo DNS niedostepne), limit-zewnetrzny (limit uslugi zewnetrznej, np. 429 mailera), harness (powierzchnia poza kontrola headless: popup OAuth, natywne okno), brak-seeda, scenariusz-niewykonalny (linia bez wykonalnego opisu)' },
          dowod: { type: 'string', description: 'PASS/FAIL: co zaasertowano/gdzie padlo + sciezka screenshotu (lub exit code runnera); SKIP: dokladny powod z doslownym komunikatem bledu — trafia do linii [Manual] i smoke operatora' },
        },
        required: ['checkbox', 'flow', 'wynik', 'przyczyna', 'dowod'],
      },
      description: 'KAZDY policzony checkbox [E2E] fazy MUSI miec wpis — brak wpisu scribe traktuje jak SKIP',
    },
  },
  required: ['findings', 'przebiegi'],
}

// Sceptyk asymetryczny (P9, §2 pkt 7): etykieta sporu zamiast `realny`; dowod wymagany tylko przy DISAGREE_EVIDENCE.
// O kasacji i obnizeniu wagi decyduje JS (`domknijWerdykty`), wiec `severityKorekta` zniknela.
const ETYKIETA_SCEPTYKA = {
  type: 'string',
  enum: ['AGREE', 'DISAGREE_EVIDENCE', 'DISAGREE_CONCERN'],
  description: 'AGREE = kod potwierdza teze; DISAGREE_EVIDENCE = linia kodu albo test przeczy tezie; DISAGREE_CONCERN = watpliwosc bez takiego dowodu',
}
const DOWOD_SCEPTYKA = { type: 'string', description: 'DISAGREE_EVIDENCE: plik:linia albo test, ktory przeczy tezie; pozostale etykiety: ""' }
const VERDICT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    etykieta: ETYKIETA_SCEPTYKA,
    dowod: DOWOD_SCEPTYKA,
    uzasadnienie: { type: 'string' },
  },
  required: ['etykieta', 'dowod', 'uzasadnienie'],
}

// Werdykty grupy P2: jeden sceptyk ocenia do MAKS_W_GRUPIE_P2 zarzutow, KAZDY osobno. `indeks` wiaze werdykt
// z pozycja listy w prompcie; brak wpisu dla indeksu jest DOZWOLONY i znaczy "nie rozstrzygniete" — obslugujemy
// go jak zero glosow, nigdy jak obalenie.
const VERDICTS_BATCH = {
  type: 'object',
  additionalProperties: false,
  properties: {
    werdykty: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          indeks: { type: 'integer', description: 'numer zarzutu z ponumerowanej listy w prompcie' },
          etykieta: ETYKIETA_SCEPTYKA,
          dowod: DOWOD_SCEPTYKA,
          uzasadnienie: { type: 'string' },
        },
        required: ['indeks', 'etykieta', 'dowod', 'uzasadnienie'],
      },
    },
  },
  required: ['werdykty'],
}

// Wynik scribe'a: tylko to, czego JS nie wie (uwagi z ksiegowania, sciezka raportu, liczby E2E). Listy uwag scribe nie oddaje: gdy
// ja przepisywal, kazda pominieta pozycja znikala takze z naprawy, a faza z P1 wychodzila CZYSTA (ocena zewnetrzna 1.01.2027, A1).
const ZAPIS_REVIEW = {
  type: 'object',
  additionalProperties: false,
  properties: {
    fazaNumer: { type: 'integer' },
    zKsiegowania: {
      type: 'array',
      description: 'tylko NOWE uwagi z punktu 3b: komenda albo grep FAIL (P2), linia niejasna (P3); pusta tablica, gdy ich nie ma. Findingow z listy wejsciowej nie przepisuj',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          severity: { type: 'string', enum: ['P2', 'P3'] },
          typ: { type: 'string', enum: ['KOD', 'TEST'] },
          plik: { type: 'string' },
          opis: { type: 'string' },
        },
        required: ['severity', 'typ', 'plik', 'opis'],
      },
    },
    e2e: {
      type: 'object',
      additionalProperties: false,
      properties: { passed: { type: 'integer' }, failed: { type: 'integer' }, skipped: { type: 'integer' } },
      required: ['passed', 'failed', 'skipped'],
    },
    raportSciezka: { type: 'string' },
  },
  required: ['fazaNumer', 'zKsiegowania', 'raportSciezka'],
}

// Sentinel kompletnosci zapisu scribe'a: prompt scribe'a (krok 7) kaze wkleic ten blok DOKLADNIE
// na koncu raportu, wiec jego obecnosc w pliku = zapis sie domknal.
const SENTINEL_RAPORTU = '## Przebieg review'

// Schemat inspektora dysku po padzie scribe'a — maly, bo inspektor tylko patrzy, nie zapisuje.
const INSPEKCJA_RAPORTU = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kompletny: { type: 'boolean', description: `raport istnieje i zawiera naglowek "${SENTINEL_RAPORTU}"` },
    raportSciezka: { type: 'string', description: 'sciezka raportu gdy istnieje, pusty string gdy brak pliku' },
    e2e: {
      type: 'object',
      additionalProperties: false,
      properties: { passed: { type: 'integer' }, failed: { type: 'integer' }, skipped: { type: 'integer' } },
      required: ['passed', 'failed', 'skipped'],
    },
  },
  required: ['kompletny', 'raportSciezka', 'e2e'],
}

// Pole dossier fazy (PLAN-POPRAWY P7): wynik skryptu .claude/scripts/dossier/ — mapa zmian, flagi warstw, liczba [E2E],
// metadane plikow diffu i dossier. Kopia schematu w dev-docs-execute-wf.js (DOSSIER, pole EXECUTE_RESULT) — przy zmianie
// synchronizuj; zgodnosc pilnuje domkniecie-bramki.test.mjs. Poza `required` pola, ktorych brak degraduje do fail-open.
const KONTEKST = {
  type: 'object',
  additionalProperties: false,
  properties: {
    diffStat: { type: 'string', description: 'liczba plikow i linii fazy, np. "4 plikow, +12 −3"' },
    pliki: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          plik: { type: 'string' },
          czegoDotyczy: { type: 'string', description: 'status pliku i liczby linii, np. "dodany (+12)"' },
        },
        required: ['plik', 'czegoDotyczy'],
      },
    },
    warstwy: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ui: { type: 'boolean', description: 'faza tyka warstwy prezentacji: sciezki UI wg .claude/stack/buildery.md, sekcja „Ścieżki warstw”' },
        dane: { type: 'boolean', description: 'faza tyka danych/IO: SQL, migracje, zapytania, fetch/HTTP, cache, petle po rekordach, praca na plikach' },
        typowanie: { type: 'boolean', description: 'w diffie sa pliki .ts/.tsx ALBO projekt ma tsconfig.json (statyczne typowanie w gre)' },
        nowyModul: { type: 'boolean', description: 'faza dodaje nowy modul/plik zrodlowy albo przesuwa granice warstw (nie: edycja istniejacego pliku)' },
      },
      required: ['ui', 'dane', 'typowanie', 'nowyModul'],
    },
    e2eCheckboxy: { type: 'integer', description: 'liczba NIEZAZNACZONYCH checkboxow [E2E] tej fazy (prefiksy Test: ORAZ Weryfikacja:) wymagajacych srodowiska E2E i narzedzia jazdy testera (0 gdy brak)' },
    // Druga, niezalezna od checkboxow praca testera: visual diff z makietami (sekcja Makiety w feature-tester-e2e.md).
    figmaScreens: { type: 'boolean', description: 'czy plik kontekstu zadania ma niepuste pole figma_screens (mapa ekran -> mockup) — tester robi wtedy visual diff nawet bez checkboxow [E2E]' },
    // Metadane artefaktow — NIGDY tresc diffu (przez wynik agenta zapasowego przeszlaby jako jego tokeny wyjsciowe).
    diffPlik: { type: 'string', description: 'sciezka zrzutu diffu fazy (pusty string gdy zrzut sie nie udal)' },
    ctxPlik: { type: 'string', description: 'sciezka dossier fazy (pusty string gdy zapis sie nie udal)' },
    ctxZapisany: { type: 'boolean', description: 'true tylko gdy dossier realnie powstalo i jest niepuste' },
    ctxZnaki: { type: 'integer', description: 'liczba znakow dossier fazy (telemetria: faza.dossier_zn)' },
    // Wsparcie deterministyczne dla reviewerow (plan B6): dwa wzorce, ktore reviewer potrafi przeoczyc, bo kod wyglada poprawnie.
    preSkan: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          wzorzec: { type: 'string', enum: ['pusty-catch', 'then-bez-catch'] },
          plik: { type: 'string', description: 'plik:linia' },
        },
        required: ['wzorzec', 'plik'],
      },
      description: 'mechaniczne trafienia w DODANYCH liniach diffu fazy (pusty catch, .then bez .catch w tym samym pliku)',
    },
    diffZapisany: { type: 'boolean', description: 'true tylko gdy plik zrzutu realnie powstal i jest niepusty' },
    diffUciety: { type: 'boolean', description: 'true gdy zrzut przekroczyl limit i zostal przyciety ze znacznikiem' },
    wiedza: {
      type: 'object',
      additionalProperties: false,
      description: 'wiedza projektu w dossier (telemetria: faza.wiedza)',
      properties: {
        indeksZn: { type: ['integer', 'null'], description: 'znaki docs/learned-patterns.md (null gdy brak pliku)' },
        claudeMdZn: { type: ['integer', 'null'], description: 'znaki CLAUDE.md projektu (null gdy brak pliku)' },
        wycinekZn: { type: 'integer', description: 'znaki wycinka regul dla plikow fazy' },
        wycinekWpisy: { type: 'integer', description: 'reguly w wycinku' },
        wycinekPominiete: { type: 'integer', description: 'reguly dopasowane, ale poza limitem wycinka' },
      },
      required: ['indeksZn', 'claudeMdZn', 'wycinekZn', 'wycinekWpisy', 'wycinekPominiete'],
    },
  },
  required: ['pliki', 'warstwy', 'e2eCheckboxy'],
}

// Wynik zapasowego agenta: kod wyjscia skryptu osobno, zeby JS (nie agent) decydowal, czy dossier jest.
const ZAPAS_DOSSIER = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kodWyjscia: { type: 'integer', description: 'kod wyjscia komendy dossier.mjs' },
    dossier: { ...KONTEKST, type: ['object', 'null'] },
  },
  required: ['kodWyjscia', 'dossier'],
}

// ── Reviewerzy (leaf-agenci przez agentType) ───────────────────────────────

// code-quality = jeden reviewer jakosci wewnetrznej (konsolidacja B12: architecture + simplicity + typescript czytaly ten
// sam diff i placily trzy razy za wejscie w te same pliki; zwolnione miejsce dostala os correctness). Pliki kieran
// i code-simplicity usuniete w P11 po przeniesieniu tresci (async i usuniecia -> correctness, sygnaly wydzielenia
// i YAGNI -> code-quality). Cofniecie osi = przywrocenie pliku roli z main sprzed P11 (PLAN-POPRAWY P11).
const REVIEWERZY = [
  // Polecenia-listy osi (bramki i proby obejscia, walidacja, auth, RLS warunkowo po advisors bazy e2e, sekrety, seedy) siedza w pliku roli.
  { key: 'security', agentType: 'security-sentinel', fokus: 'bezpieczenstwo zmienionego kodu wg list z pliku Twojej roli' },
  // Polecenia-listy osi (zlozonosc, N+1 i indeksy, pamiec, rendery z warunkiem React Compilera, paczka, Edge Functions) siedza w pliku roli.
  { key: 'performance', agentType: 'performance-oracle', fokus: 'wydajnosc zmienionego kodu wg list z pliku Twojej roli' },
  // Polecenia-listy osi (granice, YAGNI, typy, lint i knip z dossier, duplikaty stalych i kontraktow) siedza w pliku roli.
  { key: 'code-quality', agentType: 'architecture-strategist', fokus: 'jakosc wewnetrzna kodu wg list z pliku Twojej roli' },
  // Procedura osi (polecenia-listy) siedzi w pliku roli correctness-reviewer.md — fokus nazywa tylko os.
  { key: 'correctness', agentType: 'correctness-reviewer', fokus: 'poprawnosc wykonania zmienionych sciezek wg list z pliku Twojej roli' },
  // Polecenia-listy osi (wymagania <-> implementacja, teksty, dokument prawny, semantyka pol) siedza w pliku roli.
  { key: 'spec-compliance', agentType: 'spec-compliance-reviewer', fokus: 'zgodnosc implementacji z zamowieniem fazy wg list z pliku Twojej roli' },
  // Polecenia-listy osi (mutanty z dossier, pytanie „undefined”, 5 ksztaltow testu, semantyka pol w fixture'ach) siedza w pliku roli.
  { key: 'test-coverage', agentType: 'test-coverage-reviewer', fokus: 'testy fazy wg list z pliku Twojej roli' },
]

// Blok doklejany w trybie re-review (po cyklu fix) — targetowana weryfikacja zamiast pelnego re-skanu.
function rereviewBlok(poprzednie) {
  if (!poprzednie || !poprzednie.length) return ''
  return `

=== TRYB RE-REVIEW (po cyklu fix) ===
To weryfikacja napraw, nie swiezy review. Ponizej findingi z poprzedniego review tej fazy:
${JSON.stringify(poprzednie, null, 2)}

1. Dla kazdego powyzszego findingu sprawdz w kodzie, czy zostal naprawiony; finding nadal otwarty zglaszasz ponownie z ta sama waga i typem.
2. Nowy finding zglaszasz wtedy, gdy to regresja wprowadzona przez commit fixa (cos, co fix zepsul). Pelny re-skan fazy i problemy, ktorych poprzedni review nie wykryl, zostaja poza tym trybem, bo powtorka review po fixie daje wiecej falszywych zgloszen niz prawdziwych.
Cel: zweryfikowac skutecznosc napraw, nie wygenerowac nowa liste.`
}

// Wspolna mapa zmian doklejana do promptu reviewera — punkt startu zamiast wlasnego "co sie zmienilo".
// FAIL-OPEN dwuwarstwowy: (a) brak dossier albo pusty diff => blok o pliku znika; (b) workflow nie sprawdza plikow,
// a /tmp bywa czyszczone miedzy execute a review — wiec sam blok niesie instrukcje na nieudany Read.
function mapaBlok(kontekst) {
  if (!kontekst || !kontekst.pliki || !kontekst.pliki.length) return ''
  const lista = kontekst.pliki.map((p) => `- ${p.plik} — ${p.czegoDotyczy}`).join('\n')
  const diffBlok = kontekst.diffZapisany && kontekst.diffPlik
    ? `
=== PELNY DIFF FAZY (juz przygotowany) ===
Plik: ${kontekst.diffPlik}
Zacznij od jednego Read tego pliku — to ten sam diff, ktory inaczej generowalbys sam, wiec wlasny \`git diff\` calej fazy to podwojny koszt.
Kolumna przed \`|\` to numer linii w pliku po zmianie: \`plik:linia\` w findingu bierzesz z niej, nie z numeru wiersza tego zrzutu.${kontekst.diffUciety ? `
Ten zrzut jest przyciety (limit 300 KB, znacznik uciecia na koncu pliku), wiec nie jest pelnym obrazem zmian.
Pliki z listy powyzej, ktorych w zrzucie nie ma, dobierz osobno (Read pliku albo \`git diff -- <plik>\`).` : ''}
Gdy Read tego pliku sie nie powiedzie albo plik okaze sie pusty (np. /tmp wyczyszczone) — zrob wlasny \`git diff\` fazy: brak artefaktu nie zwalnia Cie z obejrzenia pelnego diffu.`
    : ''
  // Dossier fazy. Ten sam wzorzec fail-open co przy diffie: gdy go nie ma albo Read padnie, blok znika / niesie
  // instrukcje powrotu do pelnych dokumentow — zmieniamy DROGE do faktow, nie ich dostepnosc.
  const ctxBlok = kontekst.ctxZapisany && kontekst.ctxPlik
    ? `
=== DOSSIER FAZY (juz przygotowane) ===
Plik: ${kontekst.ctxPlik}
Zawiera: zmiany fazy, profil stacku, sygnaly diffu, wynik bramek domkniecia (ostrzezenia ESLint, knip,
przezyte mutanty), granice i kluczowe decyzje planu, sekcje planu technicznego tej fazy, przywolane wiersze "Sledzenie wymagan",
wycinek wiedzy projektu dla plikow fazy, reguly z przeoczen, zadania fazy i kontekst designerski.
Zacznij od jednego Read tego pliku. Pelny plan techniczny i dokument wymagan otwieraj wtedy, gdy jednostka
implementacyjna odsyla do czegos, czego w dossier nie ma (np. decyzja z innej fazy, wymaganie spoza przywolanych
wierszy); lektura "dla kontekstu" to kazda os czytajaca te same 70 KB, czyli koszt, ktory ten plik usuwa.
Gdy Read sie nie powiedzie albo plik bedzie pusty (np. /tmp wyczyszczone) — przeczytaj pelne dokumenty
(plan techniczny fazy, requirements doc) i policz wycinek wiedzy: \`node .claude/scripts/wiedza/wiedza.mjs wycinek --pliki <pliki z mapy zmian po przecinku>\`;
brak artefaktu nie zwalnia Cie ze znajomosci wymagan fazy.`
    : ''
  // Pre-skan (plan B6): dwa wzorce, ktore JS widzi na pewno, podane reviewerom jako WSKAZOWKA, nie werdykt.
  // Klasyfikacja zostaje przy reviewerze — pusty catch w bloku, ktory za chwile i tak rzuca, bywa poprawny.
  const preSkan = Array.isArray(kontekst.preSkan) ? kontekst.preSkan : []
  const preSkanBlok = preSkan.length
    ? `
=== PRE-SKAN MECHANICZNY (grep po dodanych liniach, bez oceny) ===
${preSkan.map((t) => `- ${t.wzorzec}: ${t.plik}`).join('\n')}
To sa miejsca, nie findingi. Obejrzyj kazde i sam zdecyduj, czy to defekt — pusty catch bywa swiadomy,
a \`.then\` bez \`.catch\` moze miec obsluge pietro wyzej. Plik bez wpisu na tej liscie sprawdzasz jak kazdy inny:
lista uzupelnia Twoj przeglad, nie zastepuje go.`
    : ''
  return `

=== MAPA ZMIAN FAZY (wspolna, zbudowana raz) ===
${kontekst.diffStat || ''}
${lista}
${diffBlok}${ctxBlok}${preSkanBlok}
Uzyj jej jako punktu startu i czytaj pliki istotne dla Twojej osi — mapa wskazuje miejsca, kod ocenia sie w plikach.`
}

// Zrodla wymagan podawane reviewerowi. Z dossier lektura zaczyna sie i zwykle konczy na nim; bez dossier
// kazdy czyta pelne dokumenty.
function zrodlaBlok(faza, kontekst) {
  return (kontekst && kontekst.ctxZapisany && kontekst.ctxPlik)
    ? `Wymagania, reguly projektu i zadania tej fazy masz w DOSSIER FAZY (sciezka nizej) — zacznij od niego.
Pelny plan techniczny i requirements doc otwieraj tylko wtedy, gdy jednostka odsyla do czegos, czego w dossier nie ma.
Naruszenie reguly z sekcji "Reguly projektu" dossier, ktora dotyczy Twojej osi, zglos jako finding; regule, ktora nie pasuje
do zadnej osi przegladu, zglasza os code-quality.
Sekcja "Reguly z przeoczen" dossier ma klasy bledow, ktore przeszly przez nasze wczesniejsze review. Kazda regule ze swojej osi sprawdz
na wskazanych miejscach i w kodzie, z ktorym one pracuja. Naruszenie to finding z identyfikatorem reguly na koncu opisu, np.
"(regula granica-daty)"; regula bez naruszenia nie daje findingu. Lista uzupelnia Twoj przeglad, nie zastepuje go.`
    : `Przeczytaj zmiany git tej fazy (diff) + requirements doc (docs/brainstorms/*-requirements.md jesli istnieje) + plan techniczny / Implementation Unit fazy ${faza} w docs/plans/ (Pliki:, Scenariusze testowe:, Wzorce do nasladowania:).
Reguly projektu dla plikow fazy: \`node .claude/scripts/wiedza/wiedza.mjs wycinek --pliki <pliki zmienione w fazie po przecinku>\` (pole tresc) — reguly z poprzednich zadan tego projektu; naruszenie reguly, ktora dotyczy Twojej osi, zglos jako finding; regule, ktora nie pasuje do zadnej osi przegladu,
zglasza os code-quality.`
}

// Polecenie reviewera osi (wszystkie osie). Mandat, procedura, wagi i kryterium konca sa w pliku roli (agentType);
// polecenie podaje zrodla faktow, schemat wyniku i bloki wspolne. `dodatki` = blok tylko tej osi (test-coverage
// uruchamia testy, wiec dostaje blok dlugich komend; security — wynik advisors bazy e2e).
// Advisors bazy e2e po wgraniu migracji fazy (P17, db-sync autopilota) — wejscie security. Bez wyniku (run standalone, projekt
// bez bazy e2e, advisors nie biegl) security sprawdza RLS i search_path recznie (pozycja warunkowa w pliku roli).
function blokAdvisors(advisors) {
  if (!advisors) return '\n=== ADVISORS BAZY E2E ===\nStatus: brak wyniku (advisors nie biegl w tej fazie).\n'
  const lista = (t) => (t && t.length ? t.map((x) => `- ${x.regula} — ${x.opis}`).join('\n') : '- brak')
  return `
=== ADVISORS BAZY E2E (lint Supabase po wgraniu migracji fazy) ===
Status: ${advisors.status}${advisors.detal ? ` — ${advisors.detal}` : ''}
Bledy (ERROR):
${lista(advisors.bledy)}
Ostrzezenia (WARN):
${lista(advisors.ostrzezenia)}
`
}

// Serwer aplikacji nie wstal po restarcie przed testerem fazy (P17) — ogon logu dla correctness. Tester gra wtedy bez
// przegladarki (SKIP srodowisko), wiec bez tego bloku defekt, ktory polozyl serwer (import, wtyczka, konfiguracja), znikal.
function blokRestartu(detal) {
  if (!detal) return ''
  return `
=== SERWER APLIKACJI NIE WSTAL PO ZMIANACH FAZY ===
Restart serwera E2E przed testerem tej fazy padl. Komunikat i ogon logu:
${detal}
Gdy przyczyna lezy w kodzie albo konfiguracji z diffu fazy (import, brakujaca paczka, wtyczka, plik konfiguracji), zglos
finding P1 typ KOD na plik:linia z diffu i doslownym bledem z logu. Przyczyna poza diffem (port, siec, srodowisko) — bez findingu.
`
}

const jednaLinia = (tekst) => String(tekst).replace(/\s*\n\s*/g, ' ')

// Otwarte uwagi agentow budujacych dla recenzenta zgodnosci z planem; reguly rozliczenia sa w pliku roli. Wynik advisors znaczy, ze
// db-sync wgral migracje na baze e2e: bez tej linii „migracja niezastosowana” szlaby do operatora, choc juz jest sprawdzona.
function blokUwag(uwagi, advisors) {
  if (!uwagi.length) return ''
  return `
=== UWAGI AGENTÓW BUDUJĄCYCH ===
Otwarte uwagi z tej fazy i faz wczesniejszych: sprawdzenia, ktorych builder nie wykonal, usterki, ktorych nie naprawil, i praca
zauwazona poza jednostka. Rozliczasz kazda wg pliku Twojej roli, takze gdy dotyczy pliku spoza diffu tej fazy. Wynik ma tez pole uwagiZamkniete.
${advisors ? 'Migracje z repo sa wgrane na baze e2e przed tym review, wiec samo niezastosowanie migracji u buildera nie wymaga juz pracy.\n' : ''}${uwagi.map((u) => `- ${u.id} (${u.iu}, ${u.rodzaj === 'do-podjecia' ? 'do podjecia' : 'nastepny krok'}): ${jednaLinia(u.tresc)}`).join('\n')}
`
}

function reviewerPrompt(sciezka, faza, fokus, poprzednie, kontekst, dodatki = '') {
  return `Review fazy ${faza} zadania w folderze ${sciezka}. Os: ${fokus}.
${zrodlaBlok(faza, kontekst)}
Kazdy finding dostaje wage P1 (blokuje), P2 (wazny) albo P3 (nit) i typ KOD, TEST, E2E, OPERATOR albo DECYZJA.
Finding, ktorego naprawa przekracza „Granice planu” z dossier, dodaje zaleznosc albo runner testow albo wlacza platna funkcje dostawcy, ma typ DECYZJA, nawet gdy defekt jest realny: opis podaje, co operator ma rozstrzygnac i jakie sa wyjscia.
Platna funkcja dostawcy = funkcja zewnetrznej uslugi niedostepna w planie darmowym, platna od uzycia albo wymagajaca wyzszego planu
(np. transformacje obrazow Supabase), ktorej nie ma ani w planie zadania, ani w kodzie sprzed zadania; uzycie dodane w tym zadaniu nie jest
zgoda operatora. Zwykle uzycie uslugi, ktora projekt juz ma (tabela, plik w Storage, Edge Function, kolejny mail), nia nie jest.
Nie wiesz, czy funkcja jest platna: traktujesz ja jak platna.
Opis takiej pozycji podaje, co podnosi rachunek, i rozwiazanie bez oplaty, jezeli istnieje.
Defekt, ktory da sie naprawic bez oplaty, zostaje typem KOD z ta naprawa.
Pole utrataDanych ustawiasz przy kazdym findingu wedlug jego opisu w schemacie; nie zmienia ono wagi ani typu. P3 z utrataDanych=true workflow
oddaje do decyzji operatora, wiec opis podaje: jaki zbieg zdarzen musi zajsc, co wtedy traci uzytkownik i jaka jest poprawka.
Typ OPERATOR zostaje dla weryfikacji, ktorej nie da sie wykonac bez czlowieka albo zewnetrznego srodowiska; decyzji o zakresie nim nie oznaczasz.
Decyzje autopilota (punkt 41): wiersz "[DECYZJA · faza ${faza} · autopilot]" w sekcji "## Decyzje operatora" pliku ${sciezka}/known-issues.md
opisuje sprzecznosc zrodel planu, ktora builder rozstrzygnal wg hierarchii zrodel (np. scenariusz wymagal tekstu, ktorego makieta nie ma).
Odstepstwo od Podejscia albo scenariusza opisane takim wierszem nie jest findingiem (ani KOD, ani TEST): rozstrzyga je operator w smoke'u.
Finding zglaszasz tylko wtedy, gdy kod robi co innego niz opisany wybor albo wybor dotyka danych, bezpieczenstwa lub pieniedzy (typ DECYZJA); wybor rozwiazania bez oplaty zamiast platnej funkcji dostawcy nim nie jest.
Wynik to obiekt {findings:[...]} zgodny ze schematem; pliki projektu zostaja bez zmian.
${dodatki}${BLOK_ZAUFANIE}${BLOK_LIMIT_P3}${mapaBlok(kontekst)}${rereviewBlok(poprzednie)}`
}

// Polecenie testera E2E: parametry wywolania i tryb. Procedura (scenariusze, seedy vs kontrakt migracji, srodowisko,
// przyczyny SKIP, makiety) jest w pliku roli `feature-tester-e2e.md` — jedno zrodlo (P14), bo dwie kopie rozjezdzaly sie.
// Tryb `bez-interakcji` = orkiestrator zglosil, ze srodowisko E2E nie dziala (sekcja trybu w pliku roli).
const SKILL_WERYFIKACJI = '.claude/skills/weryfikacja/SKILL.md'

function e2ePrompt(sciezka, faza, poprzednie, tryb, kontekst, przyczyna, porcja = null) {
  const powod = tryb === 'bez-interakcji' && przyczyna ? `Przyczyna trybu bez-interakcji (powod wpisow SKIP zamiast ogolnego): ${przyczyna}\n` : ''
  const zakres = porcja ? `Porcja ${porcja.nr} z ${porcja.z}: scenariusze ${porcja.od}–${porcja.do} listy skryptu (pozycja o porcji w pliku roli).\n` : ''
  return `Test E2E fazy ${faza} zadania w folderze ${sciezka}. Tryb: ${tryb}.
${zakres}${powod}Skill weryfikacji projektu: ${SKILL_WERYFIKACJI} (gdy istnieje — sekcje Drive i Evidence oraz mapa-funkcji.md obok).
Wynik to obiekt {findings:[...], przebiegi:[...]} zgodny ze schematem; *-zadania.md i kod zostaja bez zmian.
${BLOK_DLUGIE_KOMENDY}${BLOK_LIMIT_P3}${mapaBlok(kontekst)}${rereviewBlok(poprzednie)}`
}

// HANDOFF 6a pkt 111: vibersi 6b ma faze „przejscie calego MVP” z 55 scenariuszami [E2E], a jeden tester odgrywal dotad
// najwyzej 6 (57 tur, ~100k kontekstu, do 16 min). Powyzej progu scenariusze ida do kolejnych testerow PO KOLEI — wspolna
// baza e2e, seedy i limiter wykluczaja rownoleglosc. Kazda porcja ma jeden retry (wynik bez przebiegow), a SKIP `srodowisko`
// konczy porcje: scenariusze bez wpisu ksiegowanie przenosi na [Manual], jak przy padzie jednego testera.
const MAKS_SCENARIUSZY_TESTERA = 10

// Rowne porcje (55 -> 9/9/9/9/9/10), numeracja scenariuszy od 1 w kolejnosci listy `e2e.mjs scenariusze`.
function porcjeScenariuszy(liczba, maks) {
  const ile = Math.ceil(liczba / maks)
  return Array.from({ length: ile }, (_, i) => ({ nr: i + 1, z: ile, od: Math.floor((i * liczba) / ile) + 1, do: Math.floor(((i + 1) * liczba) / ile) }))
}

async function testerPorcjami(porcje, uruchom) {
  const findings = []
  const przebiegi = []
  const stan = porcje.map((p) => ({ ...p, retry: false, przebiegi: null, przerwana: false }))
  for (const s of stan) {
    let w = await uruchom(s, false)
    if (!w || !Array.isArray(w.przebiegi) || w.przebiegi.length === 0) {
      s.retry = true
      w = await uruchom(s, true)
    }
    const nowe = w && Array.isArray(w.przebiegi) ? w.przebiegi : []
    findings.push(...((w && Array.isArray(w.findings)) ? w.findings : []))
    przebiegi.push(...nowe)
    s.przebiegi = nowe.length
    if (nowe.some((p) => p && p.wynik === 'SKIP' && p.przyczyna === 'srodowisko')) {
      s.przerwana = true
      break
    }
  }
  return { wynik: przebiegi.length || findings.length ? { findings, przebiegi } : null, porcje: stan }
}

// Gotowy blok markdown dla raportu — liczby policzone w JS, scribe wkleja 1:1 (nie przelicza).
// Formatery metryk kosztu review (audyt 2026-09-06, N3). Do 2026-09-06 `dossier`, `sceptycy`,
// `severityKorekty` i `tiery` byly liczone, ale nie wychodzily poza zywy log workflowu — nie bylo ich
// ani w tej tabeli, ani w stanie, ani w telemetrii. Skutek: dwa z trzech progow alarmowych planu
// naprawy (efekt dossier, batchowanie sceptykow) byly NIEMIERZALNE, a `dossier: false` — czyli cichy
// fallback do czytania pelnych dokumentow — wygladal w danych identycznie jak sukces.
// Kazdy formater toleruje brak pola: przebieg ze starszego runu ich nie ma i ma to byc widoczne
// jako "brak danych", nie jako zero.
function dossierOpis(d, zrodlo) {
  // Trzy stany, nie dwa. `false` znaczy "dossier nie powstalo" — to realny sygnal, ze reviewerzy czytali pelne
  // dokumenty. Brak pola znaczy tylko "nie mierzono" (przebieg ze starszego runu) i NIE wolno go raportowac
  // jako fallback: raport oskarzalby pipeline o cos, czego nie zmierzono.
  if (d === true) return `TAK — reviewerzy czytali dossier (${zrodlo === 'zapas' ? 'zapasowy agent w review' : 'skrypt z domkniecia fazy'})`
  if (d === false) return 'NIE — fallback: pelne dokumenty (drozej)'
  return 'brak danych'
}

function sceptycyOpis(s) {
  if (!s) return 'brak danych'
  const oszczednosc = Number.isInteger(s.p2Findingi) && Number.isInteger(s.p2Grupy) && s.p2Findingi > 0
    ? ` (batchowanie: ${s.p2Findingi} findingow w ${s.p2Grupy} agentach)`
    : ''
  return `${s.p1 ?? '?'} / ${s.p2Grupy ?? '?'} / ${s.p2Findingi ?? '?'}${oszczednosc}`
}

function etykietyOpis(e) {
  if (!e) return 'brak danych'
  return `${e.agree} / ${e.disagree_evidence} / ${e.disagree_concern} / ${e.degradacje}`
}

function tieryOpis(t) {
  if (!t) return 'brak danych'
  const wpisy = Object.keys(t).map((k) => `${k}=${t[k] || 'sesji'}`)
  return wpisy.length ? wpisy.join(', ') : 'brak danych'
}

function przebiegBlok(p) {
  const pom = p.pominieci.length ? p.pominieci.map((x) => `${x.key} (${x.powod})`).join('; ') : 'brak — pelny sklad'
  const w = p.warstwy
    ? `ui=${p.warstwy.ui} dane=${p.warstwy.dane} typowanie=${p.warstwy.typowanie} nowyModul=${p.warstwy.nowyModul}`
    : 'brak flag (brak dossier) — fail-open, pelny sklad'
  return `## Przebieg review

| Etap | Wartosc |
|---|---|
| Pliki w fazie (z tego kodu) | ${p.pliki} (${p.plikiKodu}) |
| Flagi warstw | ${w} |
| Checkboxy \`[E2E]\` (Test: + Weryfikacja:) | ${p.e2eCheckboxy} |
| Tryb testera E2E | ${p.e2eTryb} |
| Tester E2E | ${p.e2eStatus} |
| Przebiegi E2E PASS / FAIL / SKIP | ${p.e2ePass} / ${p.e2eFail} / ${p.e2eSkip} |
| Reviewerzy aktywni | ${p.aktywni.join(', ')} |
| Reviewerzy pominieci | ${pom} |
| Findingi: znalezione -> dedup JS -> dedup semantyczny | ${p.znalezione} -> ${p.poDedupJs} -> ${p.poDedupSem} |
| P3 odrzucone limitem globalnym | ${p.p3Odrzucone || 0} |
| Adversarial verify: weryfikowane / obalone / bez glosow | ${p.weryfikowane} / ${p.obalone} / ${p.niezweryfikowane} |
| Dossier fazy | ${dossierOpis(p.dossier, p.dossierZrodlo)} |
| Sceptycy: P1 (3 glosy) / P2 grupy / P2 findingi | ${sceptycyOpis(p.sceptycy)} |
| Sceptycy: AGREE / DISAGREE_EVIDENCE / DISAGREE_CONCERN (glosy) / obnizone wagi (findingi) | ${etykietyOpis(p.sceptyk)} |
| Tiery rozumowania | ${tieryOpis(p.tiery)} |`
}

// Ostrzezenie o niepotwierdzonych checkboxach wisi na `e2eTryb`, a NIE na `aktywni.includes('e2e')`
// (2026-07-30). W trybie `bez-interakcji` tester JEST w `aktywni`, ale przegladarki nie tknal — warunek
// "tester nie odpalil" przepuscilby wtedy scribe'a do odznaczania browserowych checkboxow bez zadnego
// przebiegu, cicho kasujac gwarancje z poprzedniego audytu. Pytanie jest wiec "czy tester MIAL PRZEGLADARKE".
function scribePrompt(sciezka, faza, potwierdzone, przebieg, obalone, bezKsiegowaniaE2e = false) {
  return `Jestes scribe review fazy ${faza} w ${sciezka}. Otrzymujesz ZWERYFIKOWANE findings (po adversarial verify).

Findings (JSON):
${JSON.stringify(potwierdzone, null, 2)}

Przebiegi E2E testera (JSON; JEDYNY dowod PASS — tester: ${przebieg.e2eStatus}):
${JSON.stringify(przebieg.e2ePrzebiegi || [], null, 2)}

Findingi OBALONE przez adversarial verify (JSON; NIE sa do naprawy — same do raportu):
${JSON.stringify(obalone || [], null, 2)}

1. Zapisz ${sciezka}/review-faza-${faza}.md — pelny raport (findings posortowane P1->P2->P3, statystyki).
   Werdykt w naglowku: "Gate review (przed fixem): <severityGate>" — gate fazy po cyklu fix podaje wynik autopilota.
   Naglowki w stalym formacie (raporty agreguje parser):
     ## Findingi P1
     ### P1 · KOD · \`sciezka/plik.ts:123\`
     ## Findingi P2
     ### P2 · TEST · \`sciezka/plik.test.ts:45\`
     ## Findingi P3
     ### P3 · KOD · \`sciezka/plik.ts:7\`
     ## Findingi OPERATOR
     ### OPERATOR · \`sciezka/plik.sql:20\`
     ## Findingi DECYZJA
     ### DECYZJA · \`sciezka/plik.ts:88\`
   Zawsze wszystkie piec sekcji (pusta = "Brak."); finding jako "### <SEVERITY> · <TYP> · \`<plik:linia>\`"
   (typ KOD | TEST | E2E; OPERATOR i DECYZJA bez typu), bez numeracji, emoji, nawiasow kwadratowych i "P2-1". Tresc findingu pod naglowkiem; adnotacje
   "[sceptyk: …]" z opisu jako "*(sceptyk: …)*".
1b. W tym samym raporcie, po findingach i przed blokiem "## Przebieg review" z punktu 7 (ten blok jest OSTATNI — po nim
   orkiestrator poznaje, ze zapis sie domknal), sekcja "## Obalone przez verify (nie do naprawy)": jedna linia na finding
   \`- [severity/typ] plik — opis · obalone: powodObalenia (zrodlo: X)\`; pusta lista = "Brak — kazdy weryfikowany finding
   przetrwal probe obalenia." Te pozycje nie ida do zadnej sekcji z checkboxami.
${(przebieg.uwagiZamkniete || []).length ? `1c. Za sekcja z punktu 1b, nadal przed "## Przebieg review", sekcja "## Uwagi agentow budujacych zamkniete w review" z tymi liniami 1:1:
${przebieg.uwagiZamkniete.map((u) => `   - ${u.id}: ${jednaLinia(u.tresc)} · zamknieta: ${jednaLinia(u.powod)}`).join('\n')}
` : ''}2. W ${sciezka}/*-zadania.md sekcja "## Do poprawy po review fazy ${faza}"
   — wylistuj findingi typu KOD/TEST/E2E o severity P1 i P2 jako checkbox: "- [ ] 🔴/🟠 [severity] **plik:linia** — opis".
   Marker [E2E] z opisu findingu (linia "checkbox:") zamien tu na [e2e→fix] — nosna linia [E2E] jest tylko zrodlowa
   (Test:/Weryfikacja:); grepy bramek liczylyby kopie jako osobne scenariusze.
   Findingi typu OPERATOR ida do sekcji "## Operator checklist faza ${faza}", kazdy jako
   "- [ ] Operator: <tresc> — Operator action: <kroki>" (prefiks "Operator:" wyklucza checkbox z liczenia ukonczenia fazy),
   z markerem [E2E] zamienionym na [Manual]. Obie sekcje zapisz jako calosc z TEGO review: istniejaca kopie tej samej
   linii/flow zaktualizuj zamiast dodawac druga, stare pozycje, ktorych tu nie ma, usun
   (wiersze "Operator: uwaga U…" zostaja: nie wroca).
${przebieg.uwagiZamkniete ? '   Poczatek "uwaga U<faza>.<n>:" z opisu findingu przepisujesz 1:1 do wiersza i do known-issues.\n   Wiersze "Operator: uwaga U…" o uwagach z tego review usuwasz jak pozostale, gdy nie ma ich w findingach: ' + przebieg.uwagiNaWejsciu.join(', ') + '.\n' : ''}   Findingi typu DECYZJA nie ida do zadnej z tych dwoch sekcji: zapisz je w ${sciezka}/known-issues.md w sekcji "## Decyzje operatora",
   jeden wiersz na finding: "- [DECYZJA · faza ${faza} · review] <plik:linia> — <opis>". Brak pliku — utworz go; brak sekcji — wstaw ja na poczatku pliku,
   pod naglowkiem pierwszego poziomu (gdy jest), przed pierwsza sekcja "## "; sekcja jest — dopisz brakujace wiersze bez duplikatow
   (ten sam plik:linia i opis = ten sam wiersz), istniejacych nie usuwaj i nie zmieniaj. Naglowek sekcji wystepuje w pliku dokladnie raz.
2a. P3 typu KOD/TEST${bezKsiegowaniaE2e ? '' : '/E2E'} zapisz w ${sciezka}/known-issues.md w sekcji "## P3 faza ${faza}", jeden wiersz na finding:
   "- 🟡 [P3/<os>] <plik:linia> — <opis>", os = pole _zrodlo findingu (/dev-pr pyta przed PR o P3 osi correctness i security). Fix naprawia tylko P1 i P2; P3 z tej sekcji ida do opisu PR i do bota. Brak pliku —
   utworz go; sekcja juz jest (powtorka review po STOP-ie) — dopisz brakujace wiersze bez duplikatow (jak
   w punkcie 2); istniejacych nie usuwaj. Nowa sekcja stoi przed "## Zamkniete" (gdy jest),
   inaczej na koncu pliku. Inne sekcje known-issues zostaja bez zmian. ${bezKsiegowaniaE2e
    ? 'P3 typu E2E z tego przebiegu powstaly na srodowisku z blokerem (powtorka review wystawi nowe) — zostaja tylko w raporcie; OPERATOR i DECYZJA obsluguja punkty 2 i 3.'
    : 'OPERATOR i DECYZJA obsluguja punkty 2 i 3.'}
2b. W ${sciezka}/*-kontekst.md dopisz do sekcji \`## Dziennik\` jedna pozycje o tym review: gate, liczniki
   P1/P2/P3/OPERATOR/DECYZJA, sciezka raportu i najwazniejszy wniosek.
3. Bookkeeping checkboxow fazy ${faza}.
   a) Linie z markerem [E2E] (Test: i Weryfikacja:) ksieguje sam skrypt — nie edytuj ich recznie i nie kopiuj ich
      do Operator checklist. ${przebieg.e2eTryb === 'pominiety' ? 'Tester E2E nie byl w tej fazie uruchomiony — linii [E2E] nie ruszasz.' : bezKsiegowaniaE2e ? 'Srodowisko E2E wymaga przebudowy albo naprawy (STOP runu po review) — linii [E2E] nie ruszasz; powtorka review po naprawie odegra je od nowa.' : `Uruchom w korzeniu repo dokladnie:
${komendaKsiegowania(sciezka, faza, przebieg.e2ePrzebiegi || [], przebieg.e2eTesterFail)}
      Skrypt odznacza flow z samymi PASS, zostawia FAIL, scenariusze niewykonalne przez srodowisko, limit zewnetrzny,
      harness albo pad testera przenosi na [Manual] z powodem (trafia do smoke'u operatora, run idzie dalej), a pozostale
      SKIP i linie bez wpisu oznacza "(SKIP — powod)" z kopia w Operator checklist. Wynik to JSON (odznaczone, fail, skip,
      manual, bezWpisu, manualPozycje) — liczby wpisz do sekcji Bookkeeping. Kod wyjscia rozny od 0 -> tresc bledu do raportu,
      linie [E2E] zostaja bez zmian.`}
   b) Niezaznaczone linie "Weryfikacja:" BEZ markera [E2E] klasyfikujesz po tresci, od gory, pierwsza pasujaca kategoria wygrywa:
   - CLI (bun, npm, npx, pnpm, yarn, make, node, tsc, komendy stacku z listy \`komendyCli\` z .claude/stack/profil.json, cargo,
     pytest, ruff, eslint, supabase, psql, deno, curl, wc, git, bash, sh, ./x, *.sh, *.mjs): uruchom komende przez Bash; exit 0 -> [x]; inny kod -> [ ] z suffixem " (FAIL: <skrot bledu>)" i finding P2.
   - Grep / istnienie pliku (grep, rg, test -f, ls, "brak referencji do", "plik istnieje", "import nie istnieje"):
     uruchom; PASS -> [x]; FAIL -> [ ] z suffixem " (FAIL)" i finding P2.
   - Przegladarka albo czlowiek (URL, agent-browser, "viewport", "kliknij", "screenshot", 🌐, "recznie", "operator", "symulator",
     "device", "emulator", "QA", "tester czlowiek"): [ ] z suffixem " — wymaga operatora (checklist)" + kopia w "## Operator checklist
     faza ${faza}" jako "- [ ] Operator: <tresc> — Operator action: <kroki z tresci>" (bez duplikatu), bez findingu.
   - Niejasne (nic nie pasuje): [ ] z suffixem " — klasyfikacja niejasna, wymaga recznej decyzji" i finding P3
     z notatka dla planisty: "checkbox nieautomatyzowalny — przenies do Operator checklist albo przeformuluj na CLI/E2E".
   Checkboxy spoza fazy ${faza} zostawiasz bez zmian.
   Do raportu, przed blokiem "## Przebieg review", dopisz sekcje:
     ## Bookkeeping checkboxow Weryfikacja: / Test: [E2E]
     - Odznaczone automatycznie (CLI/grep): X
     - [E2E] odznaczone na podstawie przebiegow testera: Y
     - [E2E] przeniesione w trakcie runu na [Manual]: M (lista: flow — przyczyna: PELNY dowod testera z "Przebiegi E2E" 1:1, w jednej linii; linia [Manual] w zadaniach ma go skroconego, a smoke odsyla tutaj)
     - [E2E] SKIP do naprawy albo bez wpisu testera: S
     - Pozostawione dla operatora (Manual): Z
     - Niejasne (P3): W
     - Failujace (P2): V
     ### Szczegoly
     - [x] CLI: \`<tresc>\` -> PASS (komenda: \`<komenda>\`)
     - [ ] Manual: \`<tresc>\` — wymaga operatora
     - [ ] Niejasne: \`<tresc>\` — wymaga przeformulowania w planie
     - [ ] FAIL: \`<tresc>\` — \`<skrot bledu>\` (P2)
4. Policz liczniki do raportu: p1/p2/p3 rozlacznie, kazdy finding raz wg swojej wagi (tylko KOD/TEST/E2E, razem z P2 i P3 z punktu 3b), osobno findingi OPERATOR i osobno DECYZJA.
5. Severity gate w naglowku raportu: BLOKUJE (sa P1) / ZASTRZEZENIA (tylko P2) / CZYSTE (zero P1/P2 — sam P3/OPERATOR/DECYZJA nie blokuje gate'u).
6. Policz e2e {passed, failed, skipped} Z LISTY "Przebiegi E2E" (checkboxy bez wpisu licz jako skipped).
7. Na koniec raportu wklej DOKLADNIE ten blok (1:1, NIE przeliczaj liczb — sa policzone przez orkiestratora):

${przebiegBlok(przebieg)}

Zwroc obiekt zgodny ze schematem. zKsiegowania = tylko nowe uwagi z punktu 3b (P2 i P3); listy Findings nie przepisuj, orkiestrator ja ma.`
}

function inspekcjaPrompt(sciezka, faza) {
  return `Jestes inspektorem dysku po padzie scribe'a review fazy ${faza} (${sciezka}). Jestes READ-ONLY:
NIE zapisuj, NIE nadpisuj i NIE modyfikuj zadnego pliku — masz wylacznie sprawdzic, co juz na dysku LEZY.

1. Sprawdz, czy istnieje plik ${sciezka}/review-faza-${faza}.md. Brak pliku => kompletny=false, raportSciezka="".
2. Sprawdz, czy raport zawiera naglowek "${SENTINEL_RAPORTU}". Scribe wkleja ten blok DOKLADNIE NA KONCU
   raportu, wiec jego obecnosc oznacza, ze zapis sie domknal. Jest => kompletny=true, nie ma => kompletny=false.
3. Odczytaj z raportu statystyki E2E {passed, failed, skipped}. Gdy raport ich nie podaje — zwroc zera. Nie zgaduj.
Zwroc {kompletny, raportSciezka, e2e}.`
}

// Liczniki i gate licza sie w JS z findings[] — tak samo jak robi to orkiestrator (policzFindingi
// w dev-autopilot-wf.js). Findingi OPERATOR sa poza gate'em: to warunki srodowiskowe, nie defekty.
// DECYZJA (punkt 40) tez jest poza gate'em i poza fixem: naprawa wykracza poza plan, rozstrzyga operator.
function podsumujFindingi(findings) {
  const istotne = findings.filter((f) => f.typ !== 'OPERATOR' && f.typ !== 'DECYZJA')
  const liczniki = {
    p1: istotne.filter((f) => f.severity === 'P1').length,
    p2: istotne.filter((f) => f.severity === 'P2').length,
    p3: istotne.filter((f) => f.severity === 'P3').length,
    operator: findings.filter((f) => f.typ === 'OPERATOR').length,
    decyzje: findings.filter((f) => f.typ === 'DECYZJA').length,
  }
  const severityGate = liczniki.p1 > 0 ? 'BLOKUJE' : liczniki.p2 > 0 ? 'ZASTRZEZENIA' : 'CZYSTE'
  return { liczniki, severityGate }
}

// ── Uwagi agentow budujacych (plan krotszego odbioru, IU-9) ─────────────────
// Uwage rozlicza identyfikator na poczatku opisu findingu recenzenta zgodnosci. Modele pisza go roznie („**uwaga U2.1:**”, „U2.1 —”,
// „uwaga U2.1, U2.3:”), wiec JS sprowadza poczatek do jednej postaci przed dedupem, a statusy liczy z listy potwierdzonej:
// zgubiony identyfikator dawal te sama pozycje operatora w kazdej nastepnej fazie.
// Kolejny identyfikator bez slowa „uwaga” liczy sie tylko w wyliczeniu: po dwukropku i myslniku to juz tresc („uwaga U2.1: U2.3 jest
// zrobiona”).
const PO_ID = '(U\\d+\\.\\d+)(?!\\d)(?:\\s*\\(IU-[^)]*\\))?[*_`”)\\]]*\\s*(:|[,;]|[–—-](?=\\s))?[*_`”)\\]]*\\s*'
const SLOWO_UWAGA = '(?:uwag[ai][\\s*_:.`„"\']+(?:nr[\\s.]+)?)'
const ID_UWAGI = new RegExp(`^(?:\\[[^\\]]*\\]\\s*)*(?:\\d+\\.\\s+)?[\\s*_\`„"'([–—-]*${SLOWO_UWAGA}?${PO_ID}`, 'i')
const ID_W_WYLICZENIU = new RegExp(`^(?:(?:i|oraz)\\s+)?${SLOWO_UWAGA}?${PO_ID}`, 'i')
const ID_W_TRESCI = new RegExp(`^${SLOWO_UWAGA}${PO_ID}`, 'i')
const PREFIKS_UWAGI = /^(?:\[[^\]]*\]\s*)*((?:uwaga U\d+\.\d+: )+)/
function opisZIdUwag(opis, znane) {
  const id = []
  let reszta = String(opis)
  for (let m = ID_UWAGI.exec(reszta); m; m = (/[:–—-]/.test(m[2] || '') ? ID_W_TRESCI : ID_W_WYLICZENIU).exec(reszta)) {
    id.push(m[1].toUpperCase())
    reszta = reszta.slice(m[0].length)
  }
  const moje = [...new Set(id)].filter((x) => znane.includes(x))
  return moje.length ? `${moje.map((x) => `uwaga ${x}: `).join('')}${reszta}` : opis
}

const poPlanie = (f) => f.typ === 'OPERATOR' || f.typ === 'DECYZJA'

// Finding z uwagi usuniety jako duplikat oddaje identyfikator temu, ktory zostal: inaczej uwaga wisialaby otwarta mimo naprawy.
// Finding testera zostaje bez zmian (jego opis zaczyna sie od linii scenariusza), a sprawdzenie albo decyzja operatora nie przechodzi
// na finding do naprawy: fix zamknalby wtedy cos, czego nie zrobil. W obu wypadkach uwaga zostaje otwarta i wraca w nastepnej fazie.
// Odwrotnie przechodzi: usterka scalona z pytaniem do operatora czeka na jego odpowiedz, a nie na fix w nastepnej fazie.
function przekazIdUwag(findingi, grupy, zbedne) {
  const opisy = new Map()
  for (const grupa of grupy) {
    const cel = grupa.find((i) => findingi[i] && !zbedne.has(i) && !zE2eTestera(findingi[i]))
    if (cel === undefined) continue
    const id = [...new Set(grupa)].filter((i) => zbedne.has(i) && (poPlanie(findingi[cel]) || !poPlanie(findingi[i])))
      .map((i) => (PREFIKS_UWAGI.exec(findingi[i].opis) || ['', ''])[1]).join('')
    if (id) opisy.set(cel, `${id}${opisy.get(cel) ?? findingi[cel].opis}`)
  }
  return findingi.map((f, i) => (opisy.has(i) ? { ...f, opis: opisy.get(i) } : f))
}

// Statusy uwag dla autopilota: {id, status, powod}. Kilka findingow jednej uwagi: wygrywa ten, ktory czeka na fix, potem decyzja. P3
// zapisuje scribe w known-issues, skad idzie do opisu PR. Bez findingu uwage zamyka tylko wpis recenzenta z powodem; uwaga spoza wyniku
// zostaje otwarta.
function rozliczenieUwag(uwagi, potwierdzone, zamkniete) {
  return uwagi.flatMap(({ id }) => {
    const moje = potwierdzone.filter((f) => ((PREFIKS_UWAGI.exec(f.opis) || ['', ''])[1]).includes(`uwaga ${id}: `))
    if (moje.some((f) => !poPlanie(f) && f.severity !== 'P3')) return [{ id, status: 'podjeta', powod: null }]
    if (moje.some((f) => f.typ === 'DECYZJA')) return [{ id, status: 'decyzja', powod: null }]
    if (moje.some((f) => f.typ === 'OPERATOR')) return [{ id, status: 'operator', powod: null }]
    if (moje.length) return [{ id, status: 'zamknieta', powod: 'P3 w known-issues' }]
    const wpis = zamkniete.find((x) => (/U\d+\.\d+/i.exec(x.id) || [''])[0].toUpperCase() === id && String(x.powod).trim())
    return wpis ? [{ id, status: 'zamknieta', powod: wpis.powod }] : []
  })
}
// Lista wyniku = potwierdzone findingi z JS + uwagi, ktore scribe znalazl przy ksiegowaniu. Gdyby mimo polecenia przepisal finding
// z wejscia, odpada po pliku i poczatku tresci. Typ nie wchodzi do porownania (pytanie
// do operatora przepisane jako KOD poszloby do naprawy), a uwaga wazniejsza niz znana zostaje: komenda FAIL (P2) to nie nit (P3) o tej samej linii.
const POCZATEK_TRESCI_ZN = 60
function noweZKsiegowania(zwrocone, potwierdzone) {
  const WAGI = ['P1', 'P2', 'P3']
  const klucz = (f) => `${f.plik}|${String(f.opis).replace(PREFIKS_UWAGI, '').replace(/^(?:\[[^\]]*\]\s*)+/, '').trim().slice(0, POCZATEK_TRESCI_ZN).toLowerCase()}`
  return (zwrocone || []).filter((f) => !potwierdzone.some((p) => klucz(p) === klucz(f) && WAGI.indexOf(p.severity) <= WAGI.indexOf(f.severity)))
}
// ── Koniec uwag agentow budujacych

// Punkt 4 listy testow: os reviewera (_zrodlo) idzie do findingow wyniku jako pole os — autopilot wymaga testu przed poprawka takze
// przy P2 osi correctness i security.
const zOsia = (findingi) => findingi.map(({ _zrodlo, ...f }) => (typeof _zrodlo === 'string' && _zrodlo !== '?' ? { ...f, os: _zrodlo } : f))

// ── Dossier i routing (P7) ─────────────────────────────────────────────────
// Dossier liczy skrypt .claude/scripts/dossier/ — w domknieciu execute-wf (pole dossier w EXECUTE_RESULT, autopilot
// przekazuje je w args) albo tu, zapasowym agentem, gdy args go nie niosa (swiezy run po STOP-ie miedzy execute
// a review, review uruchomione samodzielnie). Skrypt workflowu nie czyta plikow, wiec skrypt dossier uruchamia agent.
// Kod = kazdy plik, ktory nie jest dokumentem, zasobem ani konfiguracja. Lista dozwolonych rozszerzen przepuszczala bez recenzenta jezyki
// i rozszerzenia, ktorych nie znala (.mts, .java, .kt, .php, .astro): faza miala wynik CZYSTE, chociaz nikt jej nie czytal. Nieznane
// rozszerzenie = pelny sklad, a pomylka w te strone kosztuje tylko tokeny. Style maja osobna regule (WARUNKI, spec-compliance).
const PLIK_BEZ_KODU = new RegExp([
  '\\.(?:mdx?|markdown|txt|rst|adoc|pdf|docx?|excalidraw|mmd|html?|po|pot|css|scss|sass|less|pcss|postcss|styl)$', // dokumenty, teksty i style
  '\\.(?:png|jpe?g|gif|webp|avif|svg|ico|icns|bmp|tiff?|heic|psd|woff2?|ttf|otf|eot|mp[34]|m4a|webm|wav|ogg|mov|glb|gltf|lottie|riv|vtt|srt|wasm|zip|gz|csv|tsv|xlsx?)$', // zasoby i dane
  '\\.(?:json[cl5]?|ya?ml|toml|ini|conf|cfg|properties|plist|xml|lock|lockb|snap|map|example|sample|webmanifest|mod|sum|patch|diff|log|tsbuildinfo|pem|keystore)$', // konfiguracja i pliki narzedzi
  '(?:^|/)\\.env[^/]*$', '(?:^|/)\\.[^./]+$', // .env.e2e, .gitignore, .nvmrc
  '(?:^|/)(?:LICEN[CS]E(?:-[^/.]+)?|README|CHANGELOG|NOTICE|AUTHORS|CODEOWNERS|CNAME|VERSION)$',
].join('|'), 'i')
const plikKodu = (sciezka) => !PLIK_BEZ_KODU.test(sciezka)
const WARSTWY_DOSSIER = ['ui', 'dane', 'typowanie', 'nowyModul']

// Ksztalt pola dossier, z ktorego liczy sie routing. Niepelny obiekt = brak dossier (fail-open nizej).
function czyDossier(d) {
  return !!d && Array.isArray(d.pliki) && !!d.warstwy && WARSTWY_DOSSIER.every((k) => typeof d.warstwy[k] === 'boolean') && Number.isInteger(d.e2eCheckboxy)
}

// Zrodlo dossier: args (domkniecie w tym runie) -> zapasowy agent -> brak. `zapas` zwraca dossier albo null.
async function dossierFazy(a, zapas) {
  if (a && czyDossier(a.dossier)) return { kontekst: a.dossier, zrodlo: 'domkniecie' }
  const d = await zapas()
  return czyDossier(d) ? { kontekst: d, zrodlo: 'zapas' } : { kontekst: null, zrodlo: null }
}

// Bez SHA bazy skrypt bierze merge-base z galezia glowna. Baza trafia do komendy powloki — tylko SHA.
function dossierPrompt(sciezka, faza, baza) {
  const zBaza = typeof baza === 'string' && /^[0-9a-f]{7,40}$/.test(baza) ? ` --baza ${baza}` : ''
  return `Uruchom w korzeniu repo (Bash): \`node .claude/scripts/dossier/dossier.mjs --sciezka ${sciezka} --faza ${faza}${zBaza}\`
Skrypt zapisuje diff i dossier fazy ${faza} w /tmp i wypisuje jedna linie JSON na stdout.
Zwroc kodWyjscia (kod wyjscia komendy) i dossier = ten JSON 1:1, bez zmian i bez skracania. Kod inny niz 0: dossier = null.`
}

// Warunek per reviewer: brak wpisu = rdzen (zawsze aktywny).
// `plikiKodu > 0` przy `dane` (2026-07-27): faza czysto dokumentacyjna (run team-os-onboarding-instalatory,
// faza 3 — 5 plikow md, 0 kodu) dostawala flage dane=true i budzila performance-oracle nad markdownem.
// Perf nie ma czego mierzyc bez ani jednego pliku kodu — a >=5 plikow kodu i tak lapie duze fazy niezaleznie od flagi.
// D4 (PLAN-POPRAWY P11): teksty UI i dokument prawny bez kodu budza spec — jego listy porownuja tekst z czynnoscia
// i dokument z migracja. Wzorce po sciezce: katalogi tlumaczen, pliki HTML/PO, nazwy dokumentow prawnych.
const PLIK_TEKSTOW_UI = /(^|\/)(locales?|i18n|translations?|lang|messages)\/|\.(html?|po)$/i
const DOKUMENT_PRAWNY = /(^|\/)[^/]*(regulamin|polityk|privacy|terms|legal|rodo|gdpr|cookies?)[^/]*$/i
// Sam arkusz stylow zmienia wyglad ekranu, a dotad nie czytal go nikt: spec porownuje zmiane z planem.
const PLIK_STYLOW = /\.(css|scss|sass|less|pcss|postcss|styl)$/i
const WARUNKI = {
  // D4: bez pliku kodu nie ma wejscia ani testu do oceny — security i test-coverage tylko w fazach z kodem.
  security: (_, plikiKodu) => plikiKodu > 0,
  'test-coverage': (_, plikiKodu) => plikiKodu > 0,
  'spec-compliance': (_, plikiKodu, sciezki) => plikiKodu > 0 || sciezki.some((p) => PLIK_TEKSTOW_UI.test(p) || PLIK_STYLOW.test(p) || DOKUMENT_PRAWNY.test(p)),
  performance: (w, plikiKodu) => (w.dane && plikiKodu > 0) || plikiKodu >= 5,
  // Faza z kodem. Dawna alternatywa (nowyModul || >= 3 || typowanie || kod) budzila code-quality w fazie bez kodu, bo
  // `typowanie` jest prawdziwe w kazdym projekcie z tsconfig.json; droga odwrotu do trzech reviewerow zniknela z ich plikami.
  'code-quality': (_, plikiKodu) => plikiKodu > 0,
  // Poprawnosc wymaga kodu do przesledzenia. Faza czysto dokumentacyjna nie ma sciezek wykonania.
  correctness: (_, plikiKodu) => plikiKodu > 0,
}

// Tryb testera E2E (2026-07-30) — trzy stany zamiast wlacz/wylacz. Domena decyduje, CZY tester ma co robic;
// status srodowiska decyduje, CZYM moze to robic. Obserwacja z runu rownolegle-joby (faza 1): tester
// przywolany bez srodowiska (e2eSrodowisko: "pominieto") dal 1 passed / 1 failed / 3 skipped — czesc tej
// pracy zrobilby scribe za darmo, ale ten jeden fail byl realny. Wiec: ograniczamy zakres i MIERZYMY.
//   'interaktywny'     = domena obecna + srodowisko gotowe ALBO nieznane (standalone) -> jak dotad,
//   'bez-interakcji'   = domena obecna, ale srodowisko ZNANE i != 'gotowe' -> tylko HTTP/CLI,
//   'pominiety'        = brak warstwy UI i zero browserowych checkboxow -> tester nie startuje.
// Domena: checkboxy [E2E] albo makiety Figmy do visual diffu (sekcja Makiety w feature-tester-e2e.md wisi na `figma_screens`).
// Do 2026-09-02 warunkiem bylo `warstwy.ui` — 10 z 18 uruchomien testera szlo w tryb `interaktywny` przy
// `e2eCheckboxy: 0`. Gdy liczba jest NIEZNANA (brak dossier), wracamy do `warstwy.ui` — bez faktow nie wycinamy testera.
function trybTesteraE2e(warstwy, e2eLiczbaZnana, e2eCheckboxy, figmaScreens, srodowiskoE2E) {
  const domenaE2E = !warstwy || (e2eLiczbaZnana ? (e2eCheckboxy > 0 || figmaScreens) : warstwy.ui)
  if (!domenaE2E) return 'pominiety'
  return (srodowiskoE2E !== undefined && srodowiskoE2E !== 'gotowe') ? 'bez-interakcji' : 'interaktywny'
}

// Routing v2 (2026-07-26) — DOMENOWY, nie ilosciowy: reviewer odpala sie, gdy jego domena jest w fazie OBECNA
// wg flag warstw z dossier. Od P11 (D4) kazda os ma warunek: security i test-coverage — faza z kodem (XSS/wyciek
// siedzi tez w "czysto UI" pliku .tsx, wiec bez flag warstw), spec — kod albo teksty UI / dokument prawny.
// FAIL-OPEN: brak dossier albo flag => PELNY sklad — bez faktow nie pomijamy nikogo.
function routingReviewerow(kontekst, srodowiskoE2E) {
  const plikiFazy = (kontekst && kontekst.pliki) || []
  const warstwy = (kontekst && kontekst.warstwy) || null
  const plikiKodu = plikiFazy.filter((p) => plikKodu(p.plik)).length
  const sciezki = plikiFazy.map((p) => p.plik)
  const aktywni = REVIEWERZY.filter((r) => !warstwy || !WARUNKI[r.key] || WARUNKI[r.key](warstwy, plikiKodu, sciezki))
  // Liczba NIEZNANA (brak dossier), nie zero — bramkowanie retry/STOP licznikiem zamienialoby awarie w cicha degradacje.
  const e2eLiczbaZnana = !!(kontekst && Number.isInteger(kontekst.e2eCheckboxy))
  const e2eCheckboxy = e2eLiczbaZnana ? kontekst.e2eCheckboxy : 0
  const figmaScreens = !!(kontekst && kontekst.figmaScreens)
  const e2eTryb = trybTesteraE2e(warstwy, e2eLiczbaZnana, e2eCheckboxy, figmaScreens, srodowiskoE2E)
  const pominieci = [
    ...REVIEWERZY.filter((r) => !aktywni.includes(r)).map((r) => ({ key: r.key, powod: `domena nieobecna w mapie zmian fazy (plikow kodu: ${plikiKodu})` })),
    ...(e2eTryb === 'pominiety' ? [{ key: 'e2e', powod: `zero checkboxow [E2E] (${e2eCheckboxy}) i brak makiet figma_screens${e2eLiczbaZnana ? '' : ' — liczba nieznana, decydowal brak warstwy UI'}` }] : []),
  ]
  return { plikiFazy, plikiKodu, warstwy, e2eCheckboxy, e2eLiczbaZnana, figmaScreens, aktywni, e2eTryb, pominieci }
}
// ── Koniec dossier i routingu

// ── Orkiestracja ──────────────────────────────────────────────────────────

const sciezka = args && args.sciezka
const faza = args && args.faza
// Poprawka 1: w re-review orkiestrator przekazuje findingi z poprzedniego cyklu -> targetowana weryfikacja.
const poprzednie = (args && args.poprzednieFindingi) || []
// Status srodowiska przegladarkowego E2E od orkiestratora ('gotowe' | 'pominieto' | 'niepowodzenie' | 'brak').
// undefined = run standalone (Workflow z args {sciezka, faza}, bez autopilota) — wtedy NIE wiemy nic o srodowisku i nie wolno nam
// niczego ograniczac: FAIL-OPEN, zachowanie dokladnie jak przed ta zmiana.
const srodowiskoE2E = args ? args.srodowiskoE2E : undefined
// Advisors bazy e2e z db-sync autopilota (P17): { status, bledy, ostrzezenia, detal } albo null — wejscie security.
const advisorsE2e = (args && args.advisors) || null
// Ogon logu restartu serwera E2E, po ktorym serwer nie wstal (P17) — wejscie correctness; null = restart udany albo nie biegl.
const restartE2e = (args && args.restartE2e) || null
// Obcy serwer na porcie E2E po restarcie (P19) — nazwana przyczyna trybu bez przegladarki dla testera; null = brak.
const przyczynaBezPrzegladarki = (args && args.przyczynaBezPrzegladarki) || null
// Otwarte uwagi agentow budujacych ze stanu autopilota (IU-9) — wejscie recenzenta zgodnosci z planem; run standalone ich nie ma.
const uwagiBuilderow = (args && Array.isArray(args.uwagi)) ? args.uwagi : []
// Sygnatury blokera srodowiska stacku z adaptera (D12): autopilot bierze je z JSON-u `e2e.mjs restart`; bez nich — rdzen.
const sygnaturyStacku = (args && Array.isArray(args.sygnaturyBlokera)) ? args.sygnaturyBlokera : []
// Tiery rozumowania per rola (plan B4). Wystawione jako `args.tiery`, zeby dalo sie porownac dwa
// ustawienia bez edycji kodu — inaczej kazda proba strojenia kosztu jest commitem w workflow.
// Tabela D6 (PANEL-WYNIK): efort jawny, bo dziedziczony z sesji zalezal od tego, jaka sesje operator otworzyl.
// Reviewerzy (z testerem E2E) i sceptycy P1 `high` — tam kupujemy jakosc osadu, a P1 bramkuje
// twardy STOP. Taniej tam, gdzie praca jest mechaniczna: scribe przepisuje (`low`), sceptyk P2 sprawdza
// jeden plik (`medium`). `null` w args.tiery = efort sesji. Haiku (dedup, inspekcja, zapasowe dossier) efortu nie dostaje.
// P11 (PANEL K1, K2): spec i test-coverage `medium` — prowadza je polecenia-listy z wejsciem z dossier (sekcja planu,
// mutanty), nie wlasny osad. Warunek odwrotu: B P1/P2 osi >= prog po obnizeniu efortu -> poziom wyzej.
const TIERY_DOMYSLNE = { sceptykP2: 'medium', sceptykP1: 'high', reviewer: 'high', spec: 'medium', testCoverage: 'medium', scribe: 'low' }
const tiery = { ...TIERY_DOMYSLNE, ...((args && args.tiery) || {}) }
// `effort: undefined` bywa traktowane inaczej niz brak pola — dokladamy klucz tylko gdy tier jest ustawiony.
const zEffortem = (opts, effort) => (effort ? { ...opts, effort } : opts)
if (!sciezka || faza === undefined) {
  return { fazaNumer: -1, findings: [], liczniki: { p1: 0, p2: 0, p3: 0, operator: 0, decyzje: 0 }, severityGate: 'BLOKUJE', raportSciezka: '', e2e: { passed: 0, failed: 0, skipped: 0 } }
}

// Rozdziel poprzednie findingi po obszarze odpowiedzialnego agenta (pusta lista w trybie swiezego review).
const poprzKod = poprzednie.filter((f) => f.typ === 'KOD')
const poprzTest = poprzednie.filter((f) => f.typ === 'TEST')
const poprzE2e = poprzednie.filter((f) => f.typ === 'E2E' || f.typ === 'OPERATOR')

// Faza 1: dossier fazy, potem reviewerzy rownolegle (bariera — potrzebujemy kompletu do dedup)
phase('Review')
// Brak dossier (zapasowy agent padl, skrypt z kodem != 0) => routing fail-open (pelny sklad), reviewerzy robia wlasny
// diff (mapaBlok). Plik z /tmp zniknal miedzy execute a review => reviewer wraca do pelnych dokumentow (mapaBlok).
const { kontekst, zrodlo: zrodloDossier } = await dossierFazy(args, async () => {
  const z = await agent(dossierPrompt(sciezka, faza, args.baza), { schema: ZAPAS_DOSSIER, agentType: 'klasa-mechaniczny', label: 'dossier:zapas', phase: 'Review' })
  return z && z.kodWyjscia === 0 ? z.dossier : null
})
const { plikiFazy, plikiKodu, warstwy, e2eCheckboxy, e2eLiczbaZnana, figmaScreens, aktywni, e2eTryb, pominieci } = routingReviewerow(kontekst, srodowiskoE2E)
if (pominieci.length) log(`Routing v2: pomijam ${pominieci.map((p) => p.key).join(', ')} (${plikiFazy.length} plikow, ${plikiKodu} kodu)`)
else log(`Routing v2: pelny sklad (${plikiFazy.length} plikow${warstwy ? '' : ', brak flag warstw — fail-open'})`)
log(kontekst && kontekst.ctxZapisany
  ? `Dossier fazy (${zrodloDossier === 'zapas' ? 'zapasowy agent' : 'domkniecie fazy'}): ${kontekst.ctxPlik} — reviewerzy czytaja je zamiast pelnego planu i dokumentu wymagan`
  : 'Dossier fazy NIE powstalo — reviewerzy czytaja pelne dokumenty (fail-open, drozej)')

// Jedna linia opcji na tier: test D6 (wywolania-agentow.test.mjs) czyta efort z linii opcji, a etykieta
// `review:${r.key}` nie mowi, ktora to os.
function wywolajOs(r) {
  if (r.key === 'test-coverage') return agent(reviewerPrompt(sciezka, faza, r.fokus, poprzTest, kontekst, BLOK_DLUGIE_KOMENDY), zEffortem({ schema: FINDINGS, agentType: 'test-coverage-reviewer', label: 'review:test-coverage', phase: 'Review' }, tiery.testCoverage))
  if (r.key === 'spec-compliance') return agent(reviewerPrompt(sciezka, faza, r.fokus, poprzKod, kontekst, blokUwag(uwagiBuilderow, advisorsE2e)), zEffortem({ schema: FINDINGS_ZGODNOSCI, agentType: 'spec-compliance-reviewer', label: 'review:spec-compliance', phase: 'Review' }, tiery.spec))
  const dodatek = r.key === 'security' ? blokAdvisors(advisorsE2e) : r.key === 'correctness' ? blokRestartu(restartE2e) : ''
  return agent(reviewerPrompt(sciezka, faza, r.fokus, poprzKod, kontekst, dodatek), zEffortem({ schema: FINDINGS, agentType: r.agentType, label: `review:${r.key}`, phase: 'Review' }, tiery.reviewer))
}
const thunki = aktywni.map((r) => () => wywolajOs(r))
const porcjeE2e = e2eTryb !== 'pominiety' && e2eLiczbaZnana && e2eCheckboxy > MAKS_SCENARIUSZY_TESTERA ? porcjeScenariuszy(e2eCheckboxy, MAKS_SCENARIUSZY_TESTERA) : null
let stanPorcjiE2e = null
if (e2eTryb !== 'pominiety') {
  log(`Tester E2E: tryb ${e2eTryb} (srodowisko: ${srodowiskoE2E === undefined ? 'nieznane — run standalone' : srodowiskoE2E})`)
  if (porcjeE2e) {
    log(`Tester E2E: ${e2eCheckboxy} scenariuszy w ${porcjeE2e.length} porcjach po kolei (maks ${MAKS_SCENARIUSZY_TESTERA} na testera)`)
    const ponowienie = '\n\n(Ponowna proba porcji — poprzedni przebieg nie dal zadnego wpisu przebiegi[]. Kazdy scenariusz porcji dostaje wpis.)'
    thunki.push(async () => {
      const { wynik, porcje } = await testerPorcjami(porcjeE2e, (p, retry) => agent(`${e2ePrompt(sciezka, faza, poprzE2e, e2eTryb, kontekst, przyczynaBezPrzegladarki, p)}${retry ? ponowienie : ''}`,
        zEffortem({ schema: E2E_RESULT, agentType: 'feature-tester-e2e', label: `review:e2e:${p.nr}${retry ? ':retry' : ''}`, phase: 'Review' }, tiery.reviewer)))
      stanPorcjiE2e = porcje
      return wynik
    })
  } else {
    thunki.push(() => agent(e2ePrompt(sciezka, faza, poprzE2e, e2eTryb, kontekst, przyczynaBezPrzegladarki), zEffortem({ schema: E2E_RESULT, agentType: 'feature-tester-e2e', label: 'review:e2e', phase: 'Review' }, tiery.reviewer)))
  }
}

// Reviewer bez wyniku to os niesprawdzona, nie os bez uwag. Run wf_4931f66f-ecb (2026-08-17): limit konta polozyl wszystkich
// 8 reviewerow, a log mowil „z 0 findingow potwierdzono 0”; pad pojedynczego reviewera zamykal review fazy bez sladu.
// Jedno ponowienie brakujacych; dalszy brak konczy review przed dedupem i zapisem, a autopilot zatrzymuje run.
/**
 * @template O, W
 * @param {O[]} osie kolejnosc jak w `wyniki` (tester E2E za nimi, ma wlasny retry)
 * @param {(W | null)[]} wyniki
 * @param {(os: O) => Promise<W | null>} wywolaj
 * @param {(thunki: (() => Promise<W | null>)[]) => Promise<(W | null)[]>} rownolegle
 * @returns {Promise<{ wyniki: (W | null)[], bezWyniku: O[] }>}
 */
async function ponowBrakujacych(osie, wyniki, wywolaj, rownolegle) {
  const indeksy = osie.map((_, i) => i).filter((i) => !wyniki[i])
  if (!indeksy.length) return { wyniki, bezWyniku: [] }
  const ponowione = await rownolegle(indeksy.map((i) => () => wywolaj(osie[i])))
  const komplet = [...wyniki]
  indeksy.forEach((i, n) => { komplet[i] = ponowione[n] || null })
  return { wyniki: komplet, bezWyniku: osie.filter((_, i) => !komplet[i]) }
}

const pierwszyPrzebieg = await parallel(thunki)
const bezOdpowiedzi = aktywni.filter((_, i) => !pierwszyPrzebieg[i]).map((r) => r.key)
if (bezOdpowiedzi.length) log(`Reviewerzy fazy ${faza} bez wyniku: ${bezOdpowiedzi.join(', ')} — ponawiam raz`)
const { wyniki, bezWyniku } = await ponowBrakujacych(aktywni, pierwszyPrzebieg, wywolajOs, parallel)
if (bezWyniku.length) {
  const osie = bezWyniku.map((r) => r.key)
  log(`Faza ${faza} NIESPRAWDZONA: ${osie.length} z ${aktywni.length} reviewerow bez wyniku mimo ponowienia (${osie.join(', ')}) — review bez raportu, do powtorzenia`)
  return {
    fazaNumer: faza,
    findings: [],
    liczniki: { p1: 0, p2: 0, p3: 0, operator: 0, decyzje: 0 },
    severityGate: 'BLOKUJE',
    raportSciezka: '',
    e2e: { passed: 0, failed: 0, skipped: 0 },
    brakReviewerow: { osie, zIlu: aktywni.length },
  }
}

// Tester E2E jest ZAWSZE ostatnim thunkiem (ta sama zaleznosc indeksowa, z ktorej korzysta etykietyZrodel).
// Null testera (zawieszona odpowiedz modelu, 529) NIE moze byc cicho zamieniony na "zero findingow":
// jeden retry (jak env-up w autopilocie), a po drugim nullu twarda flaga e2eTesterFail dla orkiestratora.
const e2eAktywny = e2eTryb !== 'pominiety'
const indeksE2e = e2eAktywny ? thunki.length - 1 : -1
// `e2eLiczbaZnana` policzone wyzej przy routingu (ten sam fakt: czy dossier podalo liczbe checkboxow).
const e2eMozeMiecCheckboxy = e2eCheckboxy > 0 || !e2eLiczbaZnana
// Wynik "wykonany, ale bez ani jednego przebiegu" przy checkboxach [E2E] jest rownowazny nullowi: tester nie
// dowiodl niczego (przerwany po preflighcie, zapomnial raportowac) — bez retry cala faza spadlaby do OPERATOR.
const brakPrzebiegow = (w) => !w || (e2eMozeMiecCheckboxy && (!Array.isArray(w.przebiegi) || w.przebiegi.length === 0))
let e2eRetry = false
// Porcje maja wlasny retry kazdej porcji — globalny retry odgrywalby wszystkie scenariusze jednym testerem.
if (e2eAktywny && !porcjeE2e && brakPrzebiegow(wyniki[indeksE2e])) {
  e2eRetry = true
  const powod = wyniki[indeksE2e] ? 'zwrocil wynik BEZ zadnego wpisu przebiegi[]' : 'zwrocil null (runtime/API)'
  log(`Tester E2E fazy ${faza} ${powod} (checkboxy [E2E]: ${e2eLiczbaZnana ? e2eCheckboxy : 'liczba nieznana — brak dossier'}) — ponawiam raz`)
  wyniki[indeksE2e] = await agent(
    `${e2ePrompt(sciezka, faza, poprzE2e, e2eTryb, kontekst, przyczynaBezPrzegladarki)}\n\n(Ponowna proba — poprzedni przebieg ${powod}. Kazdy scenariusz z listy skryptu dostaje wpis w przebiegi; komendy narzedzia jazdy wolasz z timeout 600000.)`,
    zEffortem({ schema: E2E_RESULT, agentType: 'feature-tester-e2e', label: 'review:e2e:retry', phase: 'Review' }, tiery.reviewer)
  )
}
if (stanPorcjiE2e) {
  e2eRetry = stanPorcjiE2e.some((p) => p.retry)
  log(`Porcje testera E2E: ${stanPorcjiE2e.map((p) => `${p.nr}/${p.z} [${p.od}–${p.do}] ${p.przebiegi === null ? 'nie startowala' : `${p.przebiegi} wpisow`}${p.retry ? ' (po retry)' : ''}${p.przerwana ? ' — SKIP srodowisko, koniec porcji' : ''}`).join('; ')}`)
}
const e2eWynik = e2eAktywny ? wyniki[indeksE2e] : null
const e2ePrzebiegi = (e2eWynik && Array.isArray(e2eWynik.przebiegi)) ? e2eWynik.przebiegi : []
// "Wykonany" = dal przebiegi (albo realnie nie bylo czego testowac). Null 2x = NIE wykonany; pusto 2x przy ZNANEJ
// liczbie checkboxow > 0 = NIE wykonany -> twarda flaga dla orkiestratora (STOP, review pending). Przy liczbie
// NIEZNANEJ (brak dossier) drugi pusty wynik jest AKCEPTOWANY jako "brak checkboxow" — tester sam grepuje sekcje
// fazy, a gdyby sie mylil, scribe zostawi [E2E] jako [ ] i completion-gate to zlapie (nie ma tu cichej zieleni).
const e2eWykonany = !!e2eWynik && !(e2eMozeMiecCheckboxy && e2ePrzebiegi.length === 0 && e2eCheckboxy > 0)
const e2eTesterFail = e2eAktywny && e2eMozeMiecCheckboxy && !e2eWykonany
// Punkt 35 (dashboard E2, run wf_a495d97e-47b, fazy 7–11): tester w trybie interaktywnym oddal same SKIP, a faza miala E2E
// „wykonany”, gate CZYSTE i wynik runu OK. „Nie odegrano” = sa przebiegi, tryb interaktywny, zero PASS i zero FAIL. W trybie
// bez-interakcji same SKIP sa stanem oczekiwanym (srodowisko E2E niedostepne w trakcie runu), wiec zostaje „wykonany”.
function e2eNieOdegrano(przebiegi, tryb) {
  return tryb === 'interaktywny' && przebiegi.length > 0 && !przebiegi.some((p) => p && (p.wynik === 'PASS' || p.wynik === 'FAIL'))
}

// Status nie zmienia gate'u. Autopilot rozpoznaje faze po poczatku „nie odegrano” (fazyNieOdegrane w dev-autopilot-wf.js)
// i pokazuje ja w raporcie koncowym; zmiana brzmienia wymaga zmiany po obu stronach (e2e-nie-odegrano.test.mjs).
function statusTesteraE2e({ aktywny, testerFail, jestWynik, przebiegi, tryb, retry }) {
  if (!aktywny) return 'pominiety przez routing'
  if (testerFail) return jestWynik ? 'padl (2x wynik bez zadnego przebiegu) — zadnego dowodu' : 'padl (agent null 2x) — zadnego przebiegu'
  if (!jestWynik) return 'bez checkboxow [E2E] (dossier: 0, tester nic nie zwrocil — OK)'
  if (przebiegi.length === 0) return `wykonany — brak checkboxow [E2E] w fazie${retry ? ' (po retry; liczba z dossier nieznana)' : ''}`
  if (e2eNieOdegrano(przebiegi, tryb)) return `nie odegrano (tryb ${tryb}) — zaden z ${przebiegi.length} scenariuszy nie ma PASS ani FAIL${retry ? ' (po retry)' : ''}`
  return `wykonany (tryb ${tryb})${retry ? ' (po retry)' : ''}`
}

const e2eStatus = statusTesteraE2e({ aktywny: e2eAktywny, testerFail: e2eTesterFail, jestWynik: !!e2eWynik, przebiegi: e2ePrzebiegi, tryb: e2eTryb, retry: e2eRetry })
if (!e2eTesterFail && e2eNieOdegrano(e2ePrzebiegi, e2eTryb)) log(`Tester E2E fazy ${faza}: ${e2eStatus} — scenariusze do odegrania recznie albo ponownie, gate bez zmian`)
if (e2eTesterFail) log(`Tester E2E fazy ${faza} ${e2eStatus} przy ${e2eLiczbaZnana ? e2eCheckboxy : 'nieznanej liczbie'} checkboxow [E2E] — scenariusze fazy na [Manual] (tester-padl), run idzie dalej`)

// Dedup przebieg 1 — JS (po pliku + poczatku opisu): lapie identyczne sformulowania za darmo.
// Przy kolizji klucza wygrywa WYZSZE severity (P1<P2<P3), nie kolejnosc reviewerow.
//
// UWAGA — ten przebieg praktycznie NIC nie skleja i tak ma zostac. Zmierzone na trzech kolejnych
// fazach realnego runu: 49->49, 44->44, 24->24 (zero sklejen). Kilkoro reviewerow opisuje ten sam
// problem wlasnymi slowami, wiec pierwsze 60 znakow opisu nigdy sie nie pokrywa. Cala prace robi
// przebieg semantyczny nizej (117->80, -32%). Klucz zostaje jako tani filtr dokladnych powtorzen.
//
// Wzmocnienie klucza po LOKALIZACJI (plik + linia w oknie tolerancji) bylo rozwazone, zmierzone
// i ODRZUCONE — nie probuj tego ponownie bez nowych danych:
//   - sam klucz `plik:linia` (+typ) na 75 realnych findingach z raportow produkcyjnych dal
//     5 sklejen i KAZDE bylo bledne: pod jednym `plik:linia` potrafia siedziec dwa rozne defekty
//     (uprawnienia 0644 obok nieatomowego zapisu; brak try/catch obok braku walidacji roli).
//     Falszywe sklejenie TRWALE gubi finding i nikt tego nie zauwazy — ten przebieg nie ma nad
//     soba ani modelu, ani czlowieka.
//   - wariant z bramka podobienstwa opisow (Jaccard + okno linii) faktycznie dzialal: zero bledow
//     i jedno poprawne sklejenie duplikatu, ktory przepuscil nawet przebieg semantyczny. Ale trzy
//     progi kalibrowane na JEDNYM polskojezycznym korpusie (opisy findingow nie zawsze beda po
//     polsku) przy zysku rzedu jednej pary na 75 findingow to zla wymiana wobec ryzyka cichej
//     utraty findingu — regula §11 "Duplication > Complexity".
// ── Awaria srodowiska E2E w trakcie runu (P14) ──────────────────────────────
// Awaria srodowiska = przebieg testera SKIP z przyczyna `srodowisko` (pole strukturalne, nie tekst): `curl -s` nie wypisuje
// komunikatu, a curl 8 pisze „Couldn't connect to server”, czego sygnatury nie znaja. FAIL z „connection refused” nie jest
// awaria: tester daje FAIL tylko wtedy, gdy `e2e.mjs stan` pokazuje, ze nasz serwer padl z bledem kodu fazy — to defekt do
// fixa, a fix po naprawie uruchamia serwer od nowa. Findingi nie sa wejsciem (audyt 2026-09-02, A1: `dns.lookup`/`getaddrinfo`
// w opisie defektu kodu udawal awarie). Sygnatury rdzenia tylko nazywaja klase awarii w logu runu (polityka `manual-restart`:
// [Manual] i restart serwera w nastepnej fazie). Sygnatury stacku (D12, IU-1.8) przychodza z adaptera w args i sprawdzane sa
// pierwsze: polityka `stop-rebuild` (mobile: brak modulu natywnego, entitlements) zatrzymuje run z naprawa adaptera.
const SYGNATURY_BLOKERA = [
  { re: /err_connection_refused|econnrefused|net::err_connection|connection refused|couldn't connect to server|(localhost|127\.0\.0\.1):\d+[^\n]{0,60}\b(refused|unreachable|timed out|nie odpowiada)/i, klasa: 'dev-server-nieosiagalny', polityka: 'manual-restart', naprawa: '' },
  { re: /err_name_not_resolved|\benotfound\b|\beai_again\b|getaddrinfo\s+(enotfound|eai_again|eai_fail)|could not resolve host/i, klasa: 'host-nierozwiazywalny', polityka: 'manual-restart', naprawa: '' },
  // Seed, ktory nie wszedl na baze e2e, to niesprawne srodowisko, nie test do odegrania recznie (pilot Nawykometr, run 1: oba
  // scenariusze zeszly po cichu na [Manual], zadanie zarchiwizowane przy 0 PASS). Tester zaczyna dowod od stalego zwrotu.
  { re: /^\s*seed nie wsz(?:edł|edl)/i, klasa: 'seed-nie-wszedl', polityka: 'stop-srodowisko', naprawa: 'Zaaplikuj seed recznie ze zmiennymi z .env.e2e (`psql "$SUPABASE_E2E_DB_URL" -v ON_ERROR_STOP=1 -f <seed>`) i usun przyczyne z komunikatu: polaczenie z baza e2e, marker bazy, uprawnienia albo brakujaca migracja (.claude/templates/e2e-env/README.md).' },
]
const POLITYKI_BLOKERA = ['manual-restart', 'stop-rebuild', 'stop-srodowisko']
// Polityki zatrzymujace run przed zamknieciem review: linie [E2E] bez zmian, swiezy run po naprawie powtarza review z testerem.
const POLITYKI_STOP = ['stop-rebuild', 'stop-srodowisko']
// Sygnatura stacku z JSON-u restartu: wpis z nieznana polityka albo wzorcem, ktory sie nie kompiluje, pomijamy (zostaje rdzen).
function sygnaturaStacku(s) {
  if (!s || typeof s !== 'object' || typeof s.wzorzec !== 'string' || !POLITYKI_BLOKERA.includes(s.polityka)) return null
  try {
    return { re: new RegExp(s.wzorzec, typeof s.flagi === 'string' ? s.flagi : ''), klasa: String(s.klasa || 'srodowisko'), polityka: s.polityka, naprawa: String(s.naprawa || '') }
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return null
  }
}
function wykryjBlokerSrodowiska(przebiegiTestera, sygnaturyStacku = []) {
  const awarie = (przebiegiTestera || []).filter((p) => p && p.wynik === 'SKIP' && p.przyczyna === 'srodowisko')
  if (!awarie.length) return null
  const sygnatury = [...(Array.isArray(sygnaturyStacku) ? sygnaturyStacku : []).map(sygnaturaStacku).filter(Boolean), ...SYGNATURY_BLOKERA]
  // Sygnatura z polityka STOP wygrywa z klasa sieciowa w tym samym dowodzie („seed nie wszedl: … connection refused”).
  const dopasuj = (p) => {
    const pasujace = sygnatury.filter((s) => s.re.test(p.dowod || ''))
    return pasujace.find((s) => POLITYKI_STOP.includes(s.polityka)) || pasujace[0]
  }
  // Awaria z polityka STOP wygrywa z wczesniejszym SKIP-em bez niej: jeden scenariusz z padnietym seedem zatrzymuje faze.
  const awaria = awarie.find((p) => POLITYKI_STOP.includes(dopasuj(p)?.polityka)) || awarie[0]
  const sygnatura = dopasuj(awaria)
  return {
    wykryty: true, klasa: sygnatura ? sygnatura.klasa : 'srodowisko', dowod: String(awaria.dowod || '').slice(0, 500),
    polityka: sygnatura ? sygnatura.polityka : 'manual-restart', naprawa: sygnatura ? sygnatura.naprawa : '',
  }
}

// ── E2E po testerze (P14, PANEL-WEJSCIE §2 pkt 6) ──────────────────────────
// Test niewykonalny w trakcie runu przez srodowisko albo limit zewnetrzny nie zatrzymuje runu: linia [E2E] idzie na [Manual]
// z powodem i trafia do smoke'u operatora. Linie ksieguje skrypt .claude/scripts/e2e/e2e.mjs (scribe go uruchamia).

// Przyczyny SKIP -> co dalej ze scenariuszem. Kopia PRZYCZYNY_SKIP z .claude/scripts/e2e/ksiegowanie.mjs (test rownosci
// w e2e-manual.test.mjs) — workflow nie importuje modulow.
const PRZYCZYNY_SKIP = {
  srodowisko: 'manual', 'limit-zewnetrzny': 'manual', harness: 'manual', 'tester-padl': 'manual',
  'brak-seeda': 'fix', 'scenariusz-niewykonalny': 'fix',
}
const DOWOD_KSIEGOWANIA_ZN = 300
const POWOD_PADU_TESTERA = 'tester E2E nie dal przebiegu w 2 probach — do odegrania recznie'

// Klucz flow jak w skrypcie: identyfikator z pierwszego backticka, inaczej tresc bez suffixu wyniku, markera i bialych znakow.
const kluczPrzebiegu = (p) => p.flow || (/`([^`]+)`/.exec(p.checkbox || '')?.[1])
  || String(p.checkbox || '').replace(/\s\((?:SKIP —|FAIL[:)]|MANUAL —).*$/, '').replace(/\[(?:E2E|Manual)\]/g, '').replace(/\s+/g, '').toLowerCase()

// Ile scenariuszy fazy przeszlo na [Manual] — ta sama regula co skrypt: flow bez FAIL, a rozstrzygajacy SKIP ma przyczyne
// reczna (SKIP do fixa albo bez kategorii wygrywa). Pad testera = kazdy scenariusz fazy (null, gdy liczba nieznana).
function liczManualE2e(przebiegi, testerFail, e2eCheckboxy) {
  if (testerFail) return Number.isInteger(e2eCheckboxy) ? e2eCheckboxy : null
  const grupy = new Map()
  for (const p of przebiegi) grupy.set(kluczPrzebiegu(p), [...(grupy.get(kluczPrzebiegu(p)) || []), p])
  let manual = 0
  for (const wpisy of grupy.values()) {
    const skipy = wpisy.filter((p) => p.wynik === 'SKIP')
    if (wpisy.some((p) => p.wynik === 'FAIL') || !skipy.length) continue
    if (skipy.every((p) => PRZYCZYNY_SKIP[p.przyczyna] === 'manual')) manual += wpisy.length
  }
  return manual
}

// Polecenie ksiegowania dla scribe'a: przebiegi w heredoc (bez interpolacji powloki). Checkbox zawsze (dopasowanie po tresci,
// gdy flow testera rozni sie od pierwszego backticka linii), dowod (powod linii [Manual] / SKIP) tylko przy SKIP.
function komendaKsiegowania(sciezka, faza, przebiegi, testerFail) {
  const wpisy = przebiegi.map((p) => ({
    checkbox: p.checkbox, flow: p.flow || '', wynik: p.wynik, przyczyna: p.przyczyna || 'nie-dotyczy',
    ...(p.wynik === 'SKIP' ? { dowod: String(p.dowod || '').slice(0, DOWOD_KSIEGOWANIA_ZN) } : {}),
  }))
  const brak = testerFail ? ` --brak-wpisu tester-padl --powod "${POWOD_PADU_TESTERA}"` : ''
  return `node .claude/scripts/e2e/e2e.mjs ksieguj --zadanie ${sciezka} --faza ${faza}${brak} <<'PRZEBIEGI_E2E'\n${JSON.stringify(wpisy)}\nPRZEBIEGI_E2E`
}
// Recenzent czyta plik zadan rownolegle z testerem, wiec potrafi zglosic „checkbox [E2E] <flow> nieodhaczony” o scenariuszu, ktory tester
// w tym samym review odegral z PASS (dashboard E2, faza 6). Taki finding odpada przed naprawa. Wzorzec obejmuje CALY opis (poza nawiasem ze
// streszczeniem scenariusza), P2 i P3: kazda inna tresc, druga nazwa, FAIL, SKIP albo brak przebiegu zostawiaja finding, bo zbedna naprawa
// kosztuje mniej niz skasowana uwaga.
const TYLKO_STAN_CHECKBOXA = new RegExp('^(?:IU-\\d+[,:]?\\s+)?(?:(?:checkbox|linia|scenariusz|Test:|Weryfikacja:)\\s+)*[„"`]*\\[E2E\\][„"”`\\s]*([\\w./-]*\\w)[„"”`]*\\s+'
  + '(?:(?:jest|był|byl|był[ao]|byl[ao]|pozostaje)\\s+)?nie\\s?(?:(?:jest|został|zostal|został[ao]|zostal[ao])\\s+)?(?:odhaczon|odznaczon|zaznaczon)[yae](?:\\s+i\\s+bez\\s+przebiegu)?[\\s.]*$', 'i')
function odegranyPrzezTestera(f, przebiegi) {
  if (f.typ !== 'E2E' || f.severity === 'P1' || f._zrodlo === 'e2e') return false
  const flow = TYLKO_STAN_CHECKBOXA.exec(f.opis.replace(/\s*\([^()]*\)/g, ''))?.[1]
  const wpisy = przebiegi.filter((p) => kluczPrzebiegu(p) === flow)
  return wpisy.length > 0 && wpisy.every((p) => p.wynik === 'PASS')
}
// ── Koniec E2E po testerze

// Etykieta zrodla per finding — kolejnosc `wyniki` odpowiada kolejnosci `thunki` (aktywni z test-coverage,
// potem opcjonalnie e2e). Potrzebna do sprawiedliwego przyciecia P3 (patrz wybierzNity):
// bez niej `slice` ucinal po kolejnosci reviewerow, czyli wyciszal zawsze tych samych ostatnich.
const etykietyZrodel = [...aktywni.map((r) => r.key), ...(e2eTryb !== 'pominiety' ? ['e2e'] : [])]
const zgloszone = wyniki.flatMap((w, i) => (w ? w.findings.map((f) => ({
  ...f,
  ...(etykietyZrodel[i] === 'spec-compliance' ? { opis: opisZIdUwag(f.opis, uwagiBuilderow.map((u) => u.id)) } : {}),
  _zrodlo: etykietyZrodel[i] || '?',
})) : []))
const odegrane = zgloszone.filter((f) => odegranyPrzezTestera(f, e2ePrzebiegi))
const wszystkie = zgloszone.filter((f) => !odegrane.includes(f))
if (odegrane.length) log(`Checkbox [E2E] zgloszony jako nieodhaczony, a tester dal PASS w tym review — bez naprawy: ${odegrane.map((f) => `${f.plik} — ${f.opis.slice(0, 80)}`).join(' | ')}`)
// Wejscie = przebiegi testera (P14: pole przyczyny, nie tekst findingow). Tylko w trybie `interaktywny` — w `bez-interakcji`
// SKIP srodowiska jest stanem OCZEKIWANYM (srodowiska swiadomie nie ma), a nie awaria w trakcie runu.
const blokerSrodowiska = e2eTryb === 'interaktywny'
  ? wykryjBlokerSrodowiska(e2ePrzebiegi, sygnaturyStacku)
  : null
// Polityki STOP (stop-rebuild, stop-srodowisko): orkiestrator zatrzymuje run przed zamknieciem review, wiec scribe linii [E2E] nie ksieguje.
const bezKsiegowaniaE2e = Boolean(blokerSrodowiska && POLITYKI_STOP.includes(blokerSrodowiska.polityka))
if (bezKsiegowaniaE2e) {
  log(`AWARIA SRODOWISKA E2E (${blokerSrodowiska.klasa}) wymaga ${blokerSrodowiska.polityka === 'stop-rebuild' ? 'przebudowy' : 'naprawy srodowiska'} — linie [E2E] bez zmian, orkiestrator zatrzyma run z naprawa`)
} else if (blokerSrodowiska) {
  log(`AWARIA SRODOWISKA E2E (${blokerSrodowiska.klasa}) — SKIP-y srodowiska ida na [Manual]; orkiestrator puszcza faze bez przegladarki, nastepna zaczyna od restartu serwera`)
}
const RANGA = { P1: 0, P2: 1, P3: 2 }
const zE2eTestera = (f) => f.typ === 'E2E' && f._zrodlo === 'e2e'

// Indeksy do usuniecia po dedupie semantycznym: w grupie zostaje najwyzsza waga, a przy rownej finding testera. Findingu testera nie
// usuwa zaden inny: ma za soba przebieg w przegladarce, a reprezentant z lektury kodu idzie do sceptyka, ktory moze go obalic. Usterka
// przegladu szerokosci nie ma linii [E2E], wiec po obaleniu nie zostalby po niej zaden slad. Pytania do operatora (DECYZJA) finding
// testera nie zastepuje: fix naprawilby wtedy cos, o czym mial zdecydowac operator.
function zbedneDuplikaty(findingi, grupy) {
  const zbedne = new Set()
  const waga = (i) => RANGA[findingi[i].severity] * 2 + (zE2eTestera(findingi[i]) ? 0 : 1)
  for (const grupa of grupy) {
    const poprawne = [...new Set(grupa)].filter((i) => Number.isInteger(i) && i >= 0 && i < findingi.length)
    if (poprawne.length < 2) continue
    const reprezentant = poprawne.reduce((a, b) => (waga(a) <= waga(b) ? a : b))
    const zostaje = (i) => i === reprezentant || zE2eTestera(findingi[i]) || (findingi[i].typ === 'DECYZJA' && zE2eTestera(findingi[reprezentant]))
      // Rzadka utrata danych idzie do operatora, a reprezentant z brakiem testu, sprawa OPERATOR albo wynik testera tam nie trafia.
      || (rzadkaUtrataDanych(findingi[i]) && (['TEST', 'OPERATOR'].includes(findingi[reprezentant].typ) || zE2eTestera(findingi[reprezentant])))
    for (const i of poprawne) if (!zostaje(i)) zbedne.add(i)
  }
  return zbedne
}

// Rzadka utrata danych (AA Exam, 27.12.2026): recenzent slusznie daje P3, gdy defekt wymaga malo prawdopodobnego zbiegu, ale skutkiem
// bywa cofniecie najnowszej odpowiedzi zdajacego do starszej albo skasowany link, ktory doszedl mailem. Taki P3 ginal w known-issues
// miedzy nazwami i stylem. Waga zostaje, zmienia sie miejsce: typ DECYZJA niesie go do „Decyzji przed PR” w smoke'u. Finding testera E2E
// i brak testu (TEST) zostaja, gdzie byly: pierwszy ma wlasne ksiegowanie linii [E2E], drugi sam niczego nie gubi.
const DOPISEK_UTRATY = '[rzadka utrata danych: do wyboru „popraw przed PR” (polecane) albo „zostaw jak jest”]'
function rzadkaUtrataDanych(f) {
  return f.severity === 'P3' && f.utrataDanych === true && (f.typ === 'KOD' || f.typ === 'E2E') && !zE2eTestera(f)
}
function doDecyzji(findingi) {
  return findingi.map(({ utrataDanych, ...f }) => (rzadkaUtrataDanych({ ...f, utrataDanych }) ? { ...f, typ: 'DECYZJA', opis: `${f.opis} ${DOPISEK_UTRATY}` } : f))
}
// Duplikat z wyzsza waga zostaje, a znacznik przechodzi na niego: po obnizeniu P2 -> P3 przez sceptyka nadal decyduje operator.
function przekazUtrateDanych(findingi, grupy, zbedne) {
  const cele = new Set()
  for (const grupa of grupy) {
    if (!grupa.some((i) => zbedne.has(i) && findingi[i]?.utrataDanych)) continue
    for (const i of grupa) if (findingi[i] && !zbedne.has(i)) cele.add(i)
  }
  return findingi.map((f, i) => (cele.has(i) ? { ...f, utrataDanych: true } : f))
}

const poKluczu = new Map()
for (const f of wszystkie) {
  // Findingi testera (typ E2E, zrodlo e2e) zaczynaja opis od "checkbox: Test: [E2E] `<flow>` …" — dwie
  // linie tego samego flow maja identyczne 60 pierwszych znakow i ten sam plik, wiec klucz skrotowy by je sklejal
  // (druga linia zniknelaby przed fixem). Dla nich klucz = pelny opis.
  const klucz = (f.typ === 'E2E' && f._zrodlo === 'e2e') ? `${f.plik}|${f.opis.toLowerCase()}` : `${f.plik}|${f.opis.slice(0, 60).toLowerCase()}`
  const obecny = poKluczu.get(klucz)
  const zostaje = !obecny || RANGA[f.severity] < RANGA[obecny.severity] ? f : obecny
  poKluczu.set(klucz, f.utrataDanych || obecny?.utrataDanych ? { ...zostaje, utrataDanych: true } : zostaje)
}
let dedup = [...poKluczu.values()]
// Zapisz stan PRZED dedupem semantycznym — `dedup` jest nadpisywane, a metryka idzie do raportu.
const poDedupJs = dedup.length

// Dedup przebieg 2 — semantyczny (haiku): 8 reviewerow czesto opisuje TEN SAM problem roznymi
// slowami; klucz tekstowy tego nie sklei, a kazdy duplikat P1/P2 kosztuje potem 1-3 sceptykow
// w verify. Agent zwraca TYLKO grupy indeksow-duplikatow; scalanie liczy JS (wygrywa wyzsze
// severity). Agent null / niepoprawne indeksy => zostaje wynik przebiegu 1 (best-effort).
if (dedup.length > 1) {
  const DEDUP_GRUPY = {
    type: 'object',
    additionalProperties: false,
    properties: {
      duplikaty: {
        type: 'array',
        items: { type: 'array', items: { type: 'integer' } },
        description: 'grupy indeksow (min 2 na grupe) opisujacych TEN SAM problem; findingi bez duplikatu POMIN',
      },
    },
    required: ['duplikaty'],
  }
  const lista = dedup.map((f, i) => `${i}. [${f.severity}/${f.typ}] ${f.plik} — ${f.opis}`).join('\n')
  const grupy = await agent(
    `Ponizej ponumerowana lista findingow z code review od NIEZALEZNYCH reviewerow (faza ${faza}, ${sciezka}).
Znajdz grupy wpisow opisujacych TEN SAM problem inna parafraza (ten sam plik/mechanizm i ta sama przyczyna).
NIE lacz roznych problemow w tym samym pliku ani problemow o wspolnym objawie, ale innej przyczynie.
W razie watpliwosci NIE laczyc. Zwroc wylacznie grupy 2+ indeksow; brak duplikatow => {duplikaty: []}.
Plikow nie otwierasz: oceniasz tresc listy ponizej, a otwarty plik kodu doklada do kontekstu reguly kodu, ktorych ta ocena nie potrzebuje.

${lista}`,
    { schema: DEDUP_GRUPY, agentType: 'klasa-mechaniczny-odczyt', label: 'dedup:semantyczny', phase: 'Review' }
  )
  if (grupy && Array.isArray(grupy.duplikaty)) {
    const doUsuniecia = zbedneDuplikaty(dedup, grupy.duplikaty)
    if (doUsuniecia.size) {
      log(`Dedup semantyczny: scalono ${doUsuniecia.size} duplikatow (z ${dedup.length} findingow)`)
      dedup = przekazUtrateDanych(przekazIdUwag(dedup, grupy.duplikaty, doUsuniecia), grupy.duplikaty, doUsuniecia).filter((_, i) => !doUsuniecia.has(i))
    }
  } else if (!grupy) {
    log('Dedup semantyczny: agent zwrocil null — zostaje dedup JS')
  }
}

// Faza 2: adversarial verify — tylko P1/P2 (P3/nity przechodza bez weryfikacji)
phase('Verify')
// Typ E2E poza adversarial verify: dowodem findingu E2E jest PRZEBIEG w przegladarce (output/screenshot), nie kod —
// sceptyk czytajacy JSX ("tekst jest w komponencie") obalal realne FAIL-e, a scribe bez findingu odznaczal [x].
// Typ OPERATOR tez nie jest do obalania kodem (warunek srodowiskowy) — idzie wprost do potwierdzonych.
// Ominiecie dotyczy WYLACZNIE zrodla 'e2e' (tester ma za soba przebieg); reviewer kodu, ktory sklasyfikowal finding
// jako typ E2E z lektury kodu, nadal przechodzi przez sceptykow.
// DECYZJA jak OPERATOR: sceptyk obala defekt kodem, a o zakresie planu rozstrzyga operator.
const doWeryfikacji = dedup.filter((f) => (f.severity === 'P1' || f.severity === 'P2') && f.typ !== 'OPERATOR' && f.typ !== 'DECYZJA' && !zE2eTestera(f))
const e2eBezVerify = dedup.filter((f) => (f.severity === 'P1' || f.severity === 'P2') && zE2eTestera(f))
// Globalny limit P3 PO dedupie — per-reviewerowy BLOK_LIMIT_P3 nie ogranicza AGREGATU (8 reviewerow x 5).
// Przycinamy JAWNIE (log + metryka p3Odrzucone), nigdy po cichu: milczace uciecie czytaloby sie jak
// "tyle bylo", a to falszywy obraz jakosci fazy. P1/P2 NIE sa tu dotykane pod zadnym warunkiem.
// OPERATOR poza limitem P3 (spojnie z BLOK_LIMIT_P3 per reviewer): odrzucony finding OPERATOR nie trafilby
// do "## Operator checklist faza N" ani do smoke'u operatora, a scribe bez findingu odznaczylby [E2E] jako PASS.
const utraty = dedup.filter(rzadkaUtrataDanych)
const wszystkieNity = dedup.filter((f) => f.severity === 'P3' && f.typ !== 'OPERATOR' && f.typ !== 'DECYZJA' && !rzadkaUtrataDanych(f))
const operatorowe = dedup.filter((f) => f.typ === 'OPERATOR' || f.typ === 'DECYZJA')
// Wybor round-robin po ZRODLE, nie `slice` po kolejnosci wstawiania. Powod (review adwersaryjny 2026-08-08,
// mobile): findingi wchodza do Mapy w kolejnosci reviewerow (security, performance, architecture,
// typescript, spec-compliance, simplicity, test-coverage, e2e), wiec proste `slice(0,8)` przy 20+ nitach
// przepuszczalo wylacznie P3 dwoch pierwszych reviewerow i SYSTEMATYCZNIE, w kazdej fazie, wycinalo cale
// wyjscie simplicity, test-coverage i e2e. To nie jest uciecie ogona, tylko wyciszenie trzech reviewerow.
// W obrebie zrodla KOD/TEST ida przed OPERATOR (nit o defekcie jest wart wiecej niz nota srodowiskowa).
// Wybor jest DWUSTOPNIOWY (plan B1, gdy P3 szly do fixa): najpierw nity w plikach findingow P1/P2 tej fazy, potem reszta
// round-robinem po zrodle. Od P8 P3 nie ida do fixa — pierwszy stopien zostaje jako kolejnosc: nit w pliku z defektem
// P1/P2 czyta sie w tym samym miejscu co poprawke fixa (opis PR, bot).
// `plikiWaznych` liczymy PRZED verify, wiec moze zawierac plik findingu, ktory sceptycy zaraz obala —
// to swiadomy kompromis: to jest tie-breaker kolejnosci nitow, nie decyzja o ich losie.
function kluczPliku(plik) {
  // "src/a.ts:214" i "src/a.ts:31" to ten sam plik — numer linii tu przeszkadza.
  return String(plik || '').split(':')[0].trim().toLowerCase()
}
function wybierzNity(nityLista, limit, plikiWaznych) {
  if (nityLista.length <= limit) return nityLista
  const PRIORYTET = { KOD: 0, TEST: 1, E2E: 2, OPERATOR: 3 }
  const wTymSamymPliku = nityLista.filter((f) => plikiWaznych.has(kluczPliku(f.plik)))
  const pozostale = nityLista.filter((f) => !plikiWaznych.has(kluczPliku(f.plik)))
  // Stopien 1: nity w plikach juz otwieranych przez fix. Gdyby samych takich bylo ponad limit,
  // tez ida round-robinem — inaczej jeden gadatliwy reviewer zjadlby caly budzet.
  const wybrane = []
  const dobierz = (lista) => {
    if (wybrane.length >= limit || !lista.length) return
    const kolejki = new Map()
    for (const f of lista) {
      const k = f._zrodlo || '?'
      if (!kolejki.has(k)) kolejki.set(k, [])
      kolejki.get(k).push(f)
    }
    for (const q of kolejki.values()) q.sort((a, b) => (PRIORYTET[a.typ] ?? 9) - (PRIORYTET[b.typ] ?? 9))
    for (let runda = 0; wybrane.length < limit; runda++) {
      let dodano = false
      for (const q of kolejki.values()) {
        if (q.length > runda) {
          wybrane.push(q[runda])
          dodano = true
          if (wybrane.length === limit) break
        }
      }
      if (!dodano) break // wyczerpalismy wszystkie kolejki tego stopnia
    }
  }
  dobierz(wTymSamymPliku)
  dobierz(pozostale)
  return wybrane
}
// Pliki findingow waznych tej fazy — bez OPERATOR (nie sa defektem kodu, fix ich nie otwiera).
const plikiWaznych = new Set(
  dedup.filter((f) => (f.severity === 'P1' || f.severity === 'P2') && f.typ !== 'OPERATOR' && f.typ !== 'DECYZJA').map((f) => kluczPliku(f.plik))
)
plikiWaznych.delete('?')
plikiWaznych.delete('')
const nity = wybierzNity(wszystkieNity, LIMIT_P3_GLOBALNY, plikiWaznych)
const p3Odrzucone = wszystkieNity.length - nity.length
if (p3Odrzucone) {
  const odrzucone = wszystkieNity.filter((f) => !nity.includes(f)).map((f) => `${f._zrodlo}: ${f.plik} — ${(f.opis || '').slice(0, 60)}`)
  log(`Limit P3: z ${wszystkieNity.length} nitow po dedupie zostawiam ${nity.length} (odrzucone: ${p3Odrzucone}) — prog LIMIT_P3_GLOBALNY=${LIMIT_P3_GLOBALNY}\n  odrzucone: ${odrzucone.join(' | ')}`)
}

// P1 (blocking) -> 3 niezaleznych sceptykow, kasacja przy 2/3 — niezaleznosc glosow jest cala wartoscia mechanizmu.
// P2 -> jeden sceptyk na porcje MAKS_W_GRUPIE_P2 zarzutow posortowanych po pliku (P20 A5); P2 nie blokuje merge'a.
const MAKS_W_GRUPIE_P2 = 4
// Sceptyk asymetryczny (P9): glos to etykieta. Liczniki: etykiety = glosy (po regule dowodu), degradacje = findingi.
// Ida do przebiegu -> stan -> telemetria `faza.sceptyk` (progi P9: obalenia < 5%, degradacje > 35%).
const sceptykLiczniki = { agree: 0, disagree_evidence: 0, disagree_concern: 0, degradacje: 0 }
const NIZSZA_WAGA = { P1: 'P2', P2: 'P3' }

// Obala tylko dowod: DISAGREE_EVIDENCE bez linii kodu albo testu w `dowod` jest watpliwoscia (CONCERN).
function etykietaGlosu(v) {
  if (v.etykieta === 'DISAGREE_EVIDENCE' && !String(v.dowod || '').trim()) return 'DISAGREE_CONCERN'
  return v.etykieta
}

// Domkniecie werdyktow -> finding. JEDNO miejsce dla P1 (3 glosy) i grupy P2 (1 glos).
// Wiekszosc = wiecej niz polowa glosujacych: 1 z 1 (tylko P2), 2 z 2, 2 z 3. Wiekszosc DISAGREE_EVIDENCE kasuje; wiekszosc
// sprzeciwu bez wiekszosci dowodow obniza wage o jeden stopien (P1 -> P2, P2 -> P3 do known-issues), nie kasuje.
// Pojedynczy glos nie rusza P1 (ominalby twardy STOP): gdy dwoch z trzech sceptykow padlo, P1 zostaje jako niezweryfikowany.
const MIN_GLOSOW_P1 = 2
function domknijWerdykty(f, glosy) {
  // 0 glosow (sceptyk padl albo nie zwrocil werdyktu dla tego indeksu) != konsensus — przepusc bez kill,
  // ale oznacz w opisie. Cicha zamiana na "obalony" gubilaby realne findingi na awarii infrastruktury.
  if (glosy.length === 0) {
    return { ...f, potwierdzony: true, _bezGlosow: true, opis: `[NIEZWERYFIKOWANY — 0 glosow sceptykow] ${f.opis}` }
  }
  const etykiety = glosy.map(etykietaGlosu)
  for (const e of etykiety) sceptykLiczniki[e.toLowerCase()]++
  // Uzasadnienia i dowody zostaja przy findingu (pole wewnetrzne, jak _zrodlo) — sekcja "Obalone przez verify" (plan B11).
  const _uzasadnienie = glosy.map((v) => [v.uzasadnienie, v.dowod && `dowod: ${v.dowod}`].filter(Boolean).join(' — ')).filter(Boolean).join(' | ')
  const wiekszosc = Math.floor(glosy.length / 2) + 1
  const dowody = etykiety.filter((e) => e === 'DISAGREE_EVIDENCE').length
  const sprzeciwy = etykiety.filter((e) => e !== 'AGREE').length
  if (f.severity === 'P1' && glosy.length < MIN_GLOSOW_P1 && sprzeciwy) {
    return { ...f, potwierdzony: true, _bezGlosow: true, _uzasadnienie, opis: `[NIEZWERYFIKOWANY — 1 glos sceptyka z 3, za malo na obalenie P1] ${f.opis} [sceptyk: sprzeciw — ${_uzasadnienie}]` }
  }
  if (dowody >= wiekszosc) return { ...f, potwierdzony: false, _uzasadnienie }
  const nizsza = NIZSZA_WAGA[f.severity]
  if (sprzeciwy < wiekszosc || !nizsza) return { ...f, potwierdzony: true, _uzasadnienie }
  sceptykLiczniki.degradacje++
  const opis = `${f.opis} [sceptyk: ${f.severity} → ${nizsza}, sprzeciw bez dowodu obalenia]`
  return { ...f, potwierdzony: true, severity: nizsza, _uzasadnienie, _obnizony: true, opis }
}

// Punkt 6 listy testow (skutecznosc recenzentow): bilans sceptyka per os reviewera (_zrodlo). zgloszone = obronione + obalone
// + bezGlosow + bezSceptyka (E2E testera nie idzie do verify); obnizone to czesc obronionych. Liczy JS, nie agent (Filar 3).
// Ida do przebiegu -> stan -> telemetria `faza.osie`, gdzie autopilot doklada naprawione, a skan PR — bledy przepuszczone do bota.
function skutecznoscOsi(zweryfikowane, bezSceptyka) {
  const osie = {}
  const os = (f) => (osie[typeof f._zrodlo === 'string' && f._zrodlo ? f._zrodlo : '?'] ??= { zgloszone: 0, obronione: 0, obalone: 0, obnizone: 0, bezGlosow: 0, bezSceptyka: 0 })
  for (const f of zweryfikowane.filter(Boolean)) {
    const s = os(f)
    s.zgloszone++
    if (!f.potwierdzony) s.obalone++
    else if (f._bezGlosow) s.bezGlosow++
    else {
      s.obronione++
      if (f._obnizony) s.obnizone++
    }
  }
  for (const f of bezSceptyka) {
    const s = os(f)
    s.zgloszone++
    s.bezSceptyka++
  }
  return osie
}

// Porcje P2 po `maks` zarzutow z listy posortowanej po SCIEZCE pliku (bez numeru linii), w pliku po linii — zarzuty
// z jednego pliku leza obok siebie, a agentow jest ceil(P2/maks). Dlugie listy rozmywaja skepse, stad limit.
// P20 A5 (vibersi etap 3): grupy jednego pliku (P19) daly 61 sceptykow na 71 P2 (+1,2 M) przy obaleniach 1,4% —
// bez zmiany wobec porcji po 4 (karta P9: 1,7%), wiec porcje wracaja, z lokalnoscia z sortowania.
function liniaFindingu(plik) {
  const m = /:(\d+)/.exec(String(plik || ''))
  return m ? Number(m[1]) : 0
}
function porcjujPoPliku(lista, maks) {
  const posortowane = [...lista].sort((a, b) => kluczPliku(a.plik).localeCompare(kluczPliku(b.plik)) || liniaFindingu(a.plik) - liniaFindingu(b.plik))
  const porcje = []
  for (let i = 0; i < posortowane.length; i += maks) porcje.push(posortowane.slice(i, i + maks))
  return porcje
}

const p1DoVerify = doWeryfikacji.filter((f) => f.severity === 'P1')
const p2DoVerify = doWeryfikacji.filter((f) => f.severity !== 'P1')
const grupyP2 = porcjujPoPliku(p2DoVerify, MAKS_W_GRUPIE_P2)

// Sceptyk dostaje sam zarzut: waga, plik:linia i teza. Autor (_zrodlo), os i typ zostaja w JS — literatura
// (ETAP2 §1): sceptyk bez uzasadnienia autora obala ~4x skuteczniej; test review: B (asymetryczny) 0 zabitych prawdziwych.
function zarzutSceptyka(f) {
  return `[${f.severity}] ${f.plik} — ${f.opis}`
}

const skepsaBlok = `Dostajesz sam zarzut (waga, plik:linia, teza) bez uzasadnienia autora; autor jest celowo ukryty, teze sprawdzasz w kodzie.
Odpowiadasz jedna etykieta:
- AGREE — kod potwierdza teze;
- DISAGREE_EVIDENCE — w polu \`dowod\` wskazujesz linie kodu (plik:linia) albo test, ktory przeczy tezie; tylko ta etykieta usuwa zarzut;
- DISAGREE_CONCERN — masz watpliwosc bez takiej linii albo testu; zarzut zostaje z waga nizsza o stopien.
Bez wskazanej linii albo testu wybierasz DISAGREE_CONCERN, bo usuwa tylko dowod.
Argument "kod jednorazowy / usuwany pozniej" nie przeczy tezie i nie jest powodem do DISAGREE_CONCERN (granice zaufania nizej).${BLOK_ZAUFANIE}${mapaBlok(kontekst)}`

const p1Zweryfikowane = await parallel(
  p1DoVerify.map((f) => () =>
    parallel(
      Array.from({ length: 3 }, (_, i) => () =>
        agent(
          `Sprawdz zarzut z review fazy ${faza} (${sciezka}). ${skepsaBlok}

Zarzut: ${zarzutSceptyka(f)}
Sprawdz kod i zwroc werdykt.`,
          zEffortem({ schema: VERDICT, agentType: 'klasa-sceptyk', label: `verify:${f.plik}:${i}`, phase: 'Verify' }, tiery.sceptykP1)
        )
      )
    ).then((werdykty) => domknijWerdykty(f, werdykty.filter(Boolean)))
  )
)

const p2Wyniki = await parallel(
  grupyP2.map((grupa, n) => () => {
    const lista = grupa.map((f, i) => `${i}. ${zarzutSceptyka(f)}`).join('\n')
    return agent(
      `Sprawdz zarzuty z review fazy ${faza} (${sciezka}); kazdy oceniasz osobno. ${skepsaBlok}

Ocena jednego zarzutu nie jest argumentem za ani przeciw pozostalym; nie szukaj wspolnego mianownika listy.

${lista}

Dla kazdego indeksu z listy zwroc osobny werdykt w werdykty[] z polem \`indeks\` rownym numerowi z listy.
Indeks, ktorego nie potrafisz rozstrzygnac, pomin: zostanie oznaczony jako niezweryfikowany, a zgadniety werdykt cicho zabilby albo przepuscil prawdziwy zarzut.`,
      zEffortem({ schema: VERDICTS_BATCH, agentType: 'klasa-sceptyk', label: `verify-batch:${n}:${grupa.length}`, phase: 'Verify' }, tiery.sceptykP2)
    ).then((wynik) => {
      const werdykty = (wynik && Array.isArray(wynik.werdykty)) ? wynik.werdykty : []
      return grupa.map((f, i) => {
        const w = werdykty.find((v) => v && v.indeks === i)
        return domknijWerdykty(f, w ? [w] : [])
      })
    })
  })
)
// Grupa, ktorej thunk rzucil (null), NIE moze wyparowac razem ze swoimi findingami — schodzi do
// "niezweryfikowany", dokladnie jak pojedynczy sceptyk, ktory padl.
const p2Zweryfikowane = p2Wyniki.flatMap((wynikGrupy, i) =>
  Array.isArray(wynikGrupy) ? wynikGrupy : grupyP2[i].map((f) => domknijWerdykty(f, []))
)
if (grupyP2.length) {
  log(`Verify P2: ${p2DoVerify.length} findingow w ${grupyP2.length} porcjach po ${MAKS_W_GRUPIE_P2} (sortowane po pliku), tier ${tiery.sceptykP2 || 'sesji'}`)
}
const zweryfikowane = [...p1Zweryfikowane, ...p2Zweryfikowane]

const potwierdzoneKod = zweryfikowane.filter(Boolean).filter((f) => f.potwierdzony).map(({ potwierdzony, _uzasadnienie, _obnizony, _bezGlosow, ...f }) => f)
// OBALONE (plan B11). Dotad znikaly bez sladu: sceptyk je zabijal, a w raporcie nie zostawalo nic —
// nie dalo sie ocenic, czy verify obala szum, czy realne findingi. Ida WYLACZNIE do raportu review,
// nigdy do pliku zadan (to nie sa zadania). Koszt zerowy: dane sa juz w pamieci procesu.
const obalone = zweryfikowane.filter(Boolean).filter((f) => !f.potwierdzony).map((f) => ({
  severity: f.severity,
  typ: f.typ,
  plik: f.plik,
  opis: f.opis,
  zrodlo: f._zrodlo,
  powodObalenia: f._uzasadnienie || '(sceptyk nie podal uzasadnienia)',
}))
// Checkbox [E2E] z PASS testera takze zostawia slad w raporcie.
obalone.push(...odegrane.map((f) => ({ severity: f.severity, typ: f.typ, plik: f.plik, opis: f.opis, zrodlo: f._zrodlo, powodObalenia: 'tester E2E dal PASS temu scenariuszowi w tym review' })))
const potwierdzone = doDecyzji([
  ...potwierdzoneKod,
  ...e2eBezVerify,
  ...operatorowe,
  ...utraty,
  ...nity,
])
log(`Verify: z ${doWeryfikacji.length} findingow P1/P2 spoza testera potwierdzono ${potwierdzoneKod.length} (+ ${e2eBezVerify.length} E2E testera bez verify, + ${operatorowe.length} OPERATOR i DECYZJA, + ${utraty.length} P3 o utracie danych do decyzji operatora, + ${nity.length} nitow)`)

const wynikZgodnosci = wyniki[aktywni.findIndex((r) => r.key === 'spec-compliance')]
const uwagi = rozliczenieUwag(uwagiBuilderow, potwierdzone, (wynikZgodnosci && wynikZgodnosci.uwagiZamkniete) || [])

// Metryki przebiegu liczone w JS (Filar 3: agent nigdy nie liczy tego, co JS wie na pewno).
// Ida do raportu review (widok dla czlowieka) I do orkiestratora -> stan -> telemetria (strojenie progow).
const przebieg = {
  pliki: plikiFazy.length,
  plikiKodu,
  warstwy,
  e2eCheckboxy,
  figmaScreens,
  // Czy dossier fazy powstalo i skad (domkniecie / zapas). Bez tej metryki cichy fallback do czytania pelnych
  // dokumentow wygladalby w telemetrii identycznie jak brak oszczednosci z samej zmiany.
  dossier: !!(kontekst && kontekst.ctxZapisany),
  dossierZrodlo: zrodloDossier,
  e2eTryb,
  aktywni: [...aktywni.map((r) => r.key), ...(e2eTryb !== 'pominiety' ? ['e2e'] : [])],
  pominieci,
  znalezione: wszystkie.length,
  poDedupJs,
  poDedupSem: dedup.length,
  p3Odrzucone,
  weryfikowane: doWeryfikacji.length,
  obalone: doWeryfikacji.length - potwierdzoneKod.length,
  sceptyk: { ...sceptykLiczniki },
  osie: skutecznoscOsi(zweryfikowane, e2eBezVerify),
  // Ile agentow kosztowal verify: P1 x3 + jeden na porcje P2 (P20 A5: porcje po 4 posortowane po pliku).
  sceptycy: { p1: p1DoVerify.length * 3, p2Grupy: grupyP2.length, p2Findingi: p2DoVerify.length },
  tiery,
  e2eWykonany,
  e2eTesterFail,
  e2eRetry,
  e2eLiczbaZnana,
  e2eStatus,
  e2ePrzebiegi,
  e2ePass: e2ePrzebiegi.filter((x) => x.wynik === 'PASS').length,
  e2eFail: e2ePrzebiegi.filter((x) => x.wynik === 'FAIL').length,
  e2eSkip: e2ePrzebiegi.filter((x) => x.wynik === 'SKIP').length,
  e2eManual: liczManualE2e(e2ePrzebiegi, e2eTesterFail, e2eLiczbaZnana ? e2eCheckboxy : null),
  niezweryfikowane: potwierdzone.filter((f) => f.opis.startsWith('[NIEZWERYFIKOWANY')).length,
  // Uwagi zamkniete w tym review z trescia: po rozliczeniu tresc znika ze stanu, wiec raport jest ich jedynym sladem.
  uwagiNaWejsciu: uwagiBuilderow.map((u) => u.id),
  uwagiZamkniete: !uwagiBuilderow.length ? null : uwagi.filter((u) => u.status === 'zamknieta').map((u) => ({ ...u, tresc: uwagiBuilderow.find((x) => x.id === u.id).tresc })),
}

// Faza 3: scribe zapisuje raport + bookkeeping + liczy severity gate
phase('Zapis')
let wynik = await agent(scribePrompt(sciezka, faza, potwierdzone, przebieg, obalone, bezKsiegowaniaE2e), zEffortem({ schema: ZAPIS_REVIEW, agentType: 'klasa-orkiestracyjny', label: `scribe:faza-${faza}` }, tiery.scribe))
if (!wynik) {
  // Scribe padl — jedna ponowna proba (to JEDYNY agent zapisujacy review-faza-N.md i sekcje
  // "Do poprawy"; bez tych artefaktow fix dziala bez kontekstu, a czlowiek bez widoku).
  log(`Scribe fazy ${faza} padl — ponawiam raz`)
  wynik = await agent(
    `${scribePrompt(sciezka, faza, potwierdzone, przebieg, obalone, bezKsiegowaniaE2e)}\n\n(PONOWNA PROBA — poprzedni zapis nie zwrocil wyniku. Pliki zapisuj idempotentnie: nadpisz raport w calosci, sekcje w zadaniach ZASTAP zamiast dopisywac duplikat.)`,
    zEffortem({ schema: ZAPIS_REVIEW, agentType: 'klasa-orkiestracyjny', label: `scribe:faza-${faza}:retry` }, tiery.scribe)
  )
}
if (!wynik) {
  // Scribe potrafi padnac PO udanym zapisie — przy zwracaniu wyniku do orkiestratora (run
  // team-os-onboarding-instalatory, faza 2, 2026-07-26: raport 363 linie + komplet sekcji i
  // bookkeeping juz na dysku, APIError dopiero na returnie). Bez tej inspekcji leci scribeFail
  // i autopilot kaze powtorzyc cale review — 150-250k tokenow za prace, ktora juz jest zrobiona.
  const inspekcja = await agent(inspekcjaPrompt(sciezka, faza), { schema: INSPEKCJA_RAPORTU, agentType: 'klasa-mechaniczny-odczyt', label: `scribe:faza-${faza}:inspekcja` })
  if (inspekcja && inspekcja.kompletny) {
    // Liczniki i gate z JS, nie z galezi scribeFail: tam 'BLOKUJE' bylo bezpiecznikiem dla braku
    // raportu, tutaj raport jest — gate ma odpowiadac realnym findingom.
    const { liczniki, severityGate } = podsumujFindingi(potwierdzone)
    log(`Scribe fazy ${faza} padl przy zwracaniu wyniku, ale raport jest kompletny (jest "${SENTINEL_RAPORTU}") — odzyskuje wynik z dysku zamiast powtarzac review`)
    return {
      fazaNumer: faza,
      findings: zOsia(potwierdzone),
      liczniki,
      severityGate,
      raportSciezka: inspekcja.raportSciezka || `${sciezka}/review-faza-${faza}.md`,
      e2e: inspekcja.e2e || { passed: 0, failed: 0, skipped: 0 },
      przebieg,
      blokerSrodowiska,
      e2eTesterFail,
      uwagi,
      scribeOdzyskany: true,
    }
  }
  log(`Scribe fazy ${faza} padl 2x, a raportu nie da sie odzyskac (${inspekcja ? 'raport niekompletny lub go nie ma' : 'inspektor zwrocil null'})`)
  // Scribe padl 2x — zwroc zweryfikowane findingi + flage scribeFail (orkiestrator liczy gate w JS
  // z findings[], ale NIE moze oznaczyc review jako done: raport i checkboxy nie powstaly).
  return {
    fazaNumer: faza,
    findings: zOsia(potwierdzone),
    liczniki: { p1: 0, p2: 0, p3: 0, operator: 0, decyzje: 0 },
    severityGate: 'BLOKUJE',
    raportSciezka: '',
    e2e: { passed: 0, failed: 0, skipped: 0 },
    przebieg,
    blokerSrodowiska,
    e2eTesterFail,
    scribeFail: true,
  }
}
// przebieg, blokerSrodowiska i e2eTesterFail dokladane w JS (nie przez schemat agenta) — orkiestrator zapisuje
// przebieg w stanie i telemetrii, a po blokerze puszcza faze bez przegladarki; nastepna zaczyna od restartu serwera (P17).
// Findingi, liczniki i gate tak samo z JS: scribe decyduje tylko o tresci raportu.
const findings = [...zOsia(potwierdzone), ...noweZKsiegowania(wynik.zKsiegowania, potwierdzone)]
return {
  fazaNumer: faza, findings, ...podsumujFindingi(findings), raportSciezka: wynik.raportSciezka,
  e2e: wynik.e2e || { passed: 0, failed: 0, skipped: 0 }, przebieg, blokerSrodowiska, e2eTesterFail, uwagi,
}
