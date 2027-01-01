export const meta = {
  name: 'dev-docs-execute-wf',
  description: 'Wykonanie jednej fazy zadania: buildery per IU, walidacja, commit.',
  whenToUse: 'Wolany przez dev-autopilot-wf; standalone: args {sciezka, faza}.',
  phases: [
    { title: 'Plan IU', detail: 'wczytaj plan techniczny, zbuduj prompty builderow' },
    { title: 'Build', detail: 'jeden builder per Implementation Unit' },
    { title: 'Domkniecie', detail: 'walidacja, commit, aktualizacja docs' },
  ],
}

// Kopia stalej z dev-autopilot-wf.js (workflowy sa self-contained — przy zmianie synchronizuj recznie).
// Doklejana W JS do prompta KAZDEGO buildera i domkniecia — nie polegamy na tym, ze planner ja przekopiuje.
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

const IU_PLAN = {
  type: 'object',
  additionalProperties: false,
  properties: {
    fazaNumer: { type: 'integer' },
    fazaNazwa: { type: 'string' },
    fale: {
      type: 'array',
      description: 'kolejnosc budowania: fale ida po kolei, jednostki jednej fali rownolegle; kazde id z pola iu dokladnie raz',
      items: { type: 'array', items: { type: 'string', description: 'id jednostki z pola iu' } },
    },
    poza: { type: 'boolean', description: 'true gdy faza juz ukonczona / nic do zrobienia' },
    baza: { type: 'string', description: 'pelny SHA z `git rev-parse HEAD` przed faza — od niego bramki domkniecia licza zmiany fazy' },
    iu: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          nazwa: { type: 'string' },
          agentType: {
            type: 'string',
            enum: ['feature-builder-ui', 'feature-builder-data', 'feature-builder-fullstack', 'feature-builder-ui-figma', 'feature-builder-fullstack-figma'],
          },
          pliki: { type: 'array', items: { type: 'string' }, description: 'sciezki z pola Pliki jednostki: tworzone, zmieniane i usuwane' },
          prompt: { type: 'string', description: 'KOMPLETNY blok IU gotowy do wyslania builderowi (Cel, Wymagania, Pliki, Podejscie, Wzorce, Scenariusze testowe, Weryfikacja) + sciezka zadania + numer IU + doklejony designerski kontekst gdy UI/fullstack' },
        },
        required: ['id', 'nazwa', 'agentType', 'pliki', 'prompt'],
      },
    },
  },
  required: ['fazaNumer', 'fale', 'poza', 'baza', 'iu'],
}

const BUILD_RESULT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    status: { type: 'string', enum: ['completed', 'partial', 'blocked'] },
    pliki: { type: 'array', items: { type: 'string' } },
    odchylenia: { type: 'array', items: { type: 'string' } },
    nastepneKroki: { type: ['array', 'string', 'null'], items: { type: 'string' }, description: 'praca spoza jednostki: lista, jedna sprawa na pozycje; bez spraw null' },
    doPodjecia: { type: 'array', items: { type: 'string' }, description: 'sprawdzenia, ktorych builder nie wykonal, i znane usterki, ktorych nie naprawil, po polsku: "<plik> — <jedno zdanie, co zostalo>"; recenzent rozlicza kazda pozycje po fazie' },
    pytanie: { type: ['string', 'null'], description: 'wypelnione gdy status=blocked; po polsku, prostym jezykiem: co blokuje i gdzie, opcje ze skutkiem, rekomendacja (blok PYTANIE BLOKERA)' },
    kolizjaPlikow: { type: 'array', items: { type: 'string' }, description: 'tylko przy blocked z powodu pliku jednostki z tej samej fali (blok PRACA W FALI): sciezki tych plikow; inaczej pusta' },
    decyzje: { type: 'array', items: { type: 'string' }, description: 'sprzecznosci zrodel rozstrzygniete wg blok HIERARCHIA ZRODEL, po polsku: "<plik:linia> — <zrodlo A> mowi …, <zrodlo B> mowi … → wybrano …; cofniecie: …"' },
    dlaJednostek: { type: 'array', description: 'notatki dla jednostek tej samej fazy budowanych po tobie (blok NOTATKI DLA KOLEJNYCH JEDNOSTEK); orkiestrator dokleja je do ich polecen', items: { type: 'object', additionalProperties: false, properties: { iu: { type: 'string', description: 'id jednostki z listy w bloku, np. IU-3' }, tresc: { type: 'string', description: 'po polsku, jedno albo dwa zdania: co ta jednostka ma wiedziec albo zrobic' } }, required: ['iu', 'tresc'] } },
    baza: { type: ['string', 'null'], enum: ['lokalna', 'tymczasowa', 'brak', 'nie-dotyczy', null], description: 'na czym jednostka sprawdzila migracje i SQL: lokalna (dzialajacy lokalny Supabase), tymczasowa (skrypt baza-testowa.mjs), brak (nie dalo sie sprawdzic), nie-dotyczy (jednostka bez migracji i SQL)' },
    testyJednostki: {
      type: ['object', 'null'],
      additionalProperties: false,
      description: 'wynik bloku TESTY JEDNOSTKI PRZED ODDANIEM; null, gdy jednostka nie doszla do tego kroku',
      properties: {
        stryker: { type: 'string', enum: ['ok', 'brak', 'pominieta', 'blad', 'nie-uruchomiono'], description: 'status z wyniku skryptu mutantow' },
        mutanty: { type: 'integer', description: 'liczba trafien z wyniku skryptu (0, gdy skrypt nie dal listy)' },
        testyDopisane: { type: 'integer', description: 'testy dopisane albo wzmocnione w tym kroku' },
      },
      required: ['stryker', 'mutanty', 'testyDopisane'],
    },
  },
  required: ['id', 'status'],
}

// Bramki domkniecia (PLAN-POPRAWY P6): kolejnosc i nazwy jak w kolejce .claude/scripts/bramki/bramki.mjs.
const NAZWY_BRAMEK = ['typecheck', 'eslint', 'formatowanie', 'polskieZnaki', 'testyTypow', 'knip', 'kopie', 'sizeLimit', 'stack', 'migracje', 'migracjeSuma', 'testyUsuniete', 'akceptacja', 'stryker']
const STATUS_BRAMKI = { type: 'string', enum: ['ok', 'porazka', 'brak', 'blad', 'pominieta'] }
const WYNIK_BRAMKI = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: STATUS_BRAMKI,
    sekundy: { type: ['number', 'null'] },
    trafienia: { type: 'integer', description: 'liczba trafien' },
    poNaprawie: { type: ['string', 'null'], enum: [...STATUS_BRAMKI.enum, null] },
    powod: { type: 'string', description: 'przy status albo poNaprawie rownym brak lub blad: pole powod z tego przebiegu 1:1; podsumowanie zadania mowi z niego, ktore kontrole nie dzialaly' },
  },
  required: ['status', 'sekundy', 'trafienia'],
}
// Dossier fazy dla review (PLAN-POPRAWY P7) — kopia schematu KONTEKST z dev-docs-review-wf.js (workflowy sa self-contained;
// zgodnosc pilnuje domkniecie-bramki.test.mjs). Review liczy z niego routing reviewerow bez agenta context-packagera.
const DOSSIER = {
  type: ['object', 'null'],
  description: 'wynik JSON skryptu dossier 1:1; null gdy skrypt padl',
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
    figmaScreens: { type: 'boolean', description: 'czy plik kontekstu zadania ma niepuste pole figma_screens (mapa ekran -> mockup) — tester robi wtedy visual diff nawet bez checkboxow [E2E]' },
    diffPlik: { type: 'string', description: 'sciezka zrzutu diffu fazy (pusty string gdy zrzut sie nie udal)' },
    ctxPlik: { type: 'string', description: 'sciezka dossier fazy (pusty string gdy zapis sie nie udal)' },
    ctxZapisany: { type: 'boolean', description: 'true tylko gdy dossier realnie powstalo i jest niepuste' },
    ctxZnaki: { type: 'integer', description: 'liczba znakow dossier fazy (telemetria: faza.dossier_zn)' },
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

const EXECUTE_RESULT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    fazaNumer: { type: 'integer' },
    status: { type: 'string', enum: ['completed', 'partial', 'blocked'] },
    iu: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          nazwa: { type: 'string' },
          subagent: { type: 'string' },
          status: { type: 'string' },
        },
        required: ['id', 'status'],
      },
    },
    commity: { type: 'array', items: { type: 'string' } },
    testy: { type: 'string', description: 'PASS/FAIL z liczbami lub "brak"' },
    odchylenia: { type: 'array', items: { type: 'string' } },
    problem: { type: ['string', 'null'], description: 'null przy completed; inaczej po polsku, prostym jezykiem: co nie przeszlo i gdzie, co operator moze z tym zrobic' },
    bramki: {
      type: 'object',
      additionalProperties: false,
      description: 'pierwszy przebieg skryptu bramek; poNaprawie = status z przebiegu po naprawie (null gdy nie bylo)',
      properties: Object.fromEntries(NAZWY_BRAMEK.map((n) => [n, WYNIK_BRAMKI])),
    },
    testyUsuniete: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { plik: { type: 'string' }, nazwa: { type: 'string' }, uzasadnienie: { type: 'string' } },
        required: ['plik', 'nazwa', 'uzasadnienie'],
      },
    },
    decyzjeDomkniecia: { type: 'array', items: { type: 'string' }, description: 'wyjatki dopisane przez domkniecie do polskieZnakiWyjatki, po polsku: "<plik:linia> — tekst „…” zostaje bez polskich znaków, bo …; cofniecie: popraw tekst i usun go z listy polskieZnakiWyjatki w .claude/projekt.json"; bez wyjatkow pusta lista' },
    dossier: DOSSIER,
    stanZapisany: { type: ['boolean', 'null'], description: 'true po zapisie pliku stanu i odczycie z wynikiem JSON-OK' },
  },
  required: ['fazaNumer', 'status', 'iu', 'stanZapisany'],
}

// Punkt 41, krok 6 (aa-exam E3, wf_1c69a604-076): scenariusz wymagal imienia w mailu, makieta i teksty go nie mialy — builder
// stanal, a faza z nim. Cel operatora: autopilot przechodzi calosc. Builder rozstrzyga sprzecznosc zrodel sam, gdy wybor jest
// zgodny z wyzszym zrodlem, niczego nie dodaje i da sie go cofnac; wybor idzie jako decyzja autopilota do known-issues
// (sekcja „Decyzje operatora”), a stamtad do „Decyzji przed PR” w smoke'u (punkt 40). STOP zostaje dla nieodwracalnego i pracy
// spoza Granic (decyzja operatora 2026-11-11). Blok doklejany w JS kazdemu builderowi, jak PYTANIE BLOKERA.
const BLOK_HIERARCHIA_ZRODEL = `
HIERARCHIA ZRODEL (gdy zrodla jednostki mowia co innego): Granice zakresu > makieta i Teksty (verbatim) > Kluczowe decyzje
i pole „Znika z obecnej wersji” > Podejscie > Scenariusze testowe > obecny kod i wzorce. Przy sprzecznosci wybierasz opcje zgodna
z wyzszym zrodlem, gdy (a) niczego nie dodaje ponad zrodla (nowego tekstu, pola danych, zaleznosci, zachowania) i (b) da sie ja
cofnac zwykla zmiana kodu. Scenariusz testowy dopasowujesz do wybranej opcji (test sprawdza zachowanie, ktore zostawiasz).
Kazdy taki wybor wpisujesz do pola decyzje, po polsku: "<plik:linia> — <zrodlo A> mowi …, <zrodlo B> mowi … → wybrano …;
cofniecie: …". Operator potwierdzi go albo zmieni w smoke'u, a review nie traktuje go jako bledu.
Status blocked zostaje tylko, gdy: zadna opcja nie spelnia (a) i (b); wybor jest nieodwracalny albo dotyka danych (migracja
zmieniajaca lub usuwajaca dane), bezpieczenstwa (uwierzytelnienie, uprawnienia, polityki dostepu) albo pieniedzy (platnosci,
kwoty); bez pracy wykluczonej w Granicach jednostki nie da sie ukonczyc. Gdy elementu wykluczonego w Granicach zada tylko nizsze
zrodlo (Podejscie, scenariusz, obecny kod albo wzorzec), a reszte jednostki da sie zrobic bez niego: pomijasz element, dopasowujesz
scenariusz i wpisujesz wybor do pola decyzje (np. scenariusz chce imienia w mailu, a Granice zabraniaja tekstow spoza makiet →
mail bez imienia jako decyzja, nie blocked).
Platna funkcja dostawcy = funkcja zewnetrznej uslugi niedostepna w planie darmowym, platna od uzycia albo wymagajaca wyzszego planu
(np. transformacje obrazow Supabase), ktorej nie ma ani w planie zadania, ani w kodzie sprzed zadania; uzycie dodane w tym zadaniu nie jest
zgoda operatora. Zwykle uzycie uslugi, ktora projekt juz ma (tabela, plik w Storage, Edge Function, kolejny mail), nia nie jest.
Nie wiesz, czy funkcja jest platna: traktujesz ja jak platna.
Platnej funkcji dostawcy nie wlaczasz: robisz rozwiazanie bez oplaty. Gdy funkcji zada zrodlo jednostki, wpisujesz do pola decyzje:
"<plik:linia> — <zrodlo> chce <funkcja>, platna: <co podnosi rachunek> → wybrano <rozwiazanie bez oplaty>; cofniecie: …". Status blocked
zwracasz tylko, gdy bez platnej funkcji jednostki nie da sie ukonczyc.`

// Pytanie blokera idzie 1:1 do powodu STOP-u, ktory operator czyta bez kontekstu buildera (punkt 41, aa-exam E3: pytanie po
// angielsku, bez opcji). Blok doklejany w JS, wiec obowiazuje kazdego buildera kazdego stacku niezaleznie od plannera i pliku roli.
const BLOK_PYTANIE_BLOKERA = `
PYTANIE BLOKERA (gdy zwracasz status blocked): pole pytanie czyta operator w raporcie zatrzymania, bez dostepu do twojego
kontekstu. Piszesz je po polsku, prostym jezykiem, w tej kolejnosci: (1) co blokuje prace i gdzie (jednostka, plik, pole planu
albo makieta), (2) opcje do wyboru, kazda z jednym zdaniem skutku, (3) ktora opcje rekomendujesz i dlaczego. Bez skrotow
z twojej pracy i bez nazw, ktorych operator nie zna z planu.
Pole pliki wypelniasz takze przy blocked i partial: kazdy plik, ktory zdazyles utworzyc albo zmienic (pusta lista, gdy zadnego).
Orkiestrator odklada te pliki do schowka gita, a jednostki ukonczone przed toba zapisuje commitem.`

// Lista wdrozen 21.12, punkt 2. W 3 miesiacach telemetrii os testow dala 545 z 1289 uwag P1/P2 (42%), a kazda kosztowala okolo
// 130 tys. jednostek: recenzent, sceptyk, skryba i naprawiacz, ktory od nowa czyta pliki buildera. Builder ma te pliki w kontekscie,
// wiec brakujacy test dopisuje przed oddaniem jednostki. Jedna runda, zeby nie gonil wyniku mutantow; bramka stryker domkniecia
// i recenzent testow zostaja i dostaja reszte. Blok doklejany w JS, wiec obowiazuje buildera kazdego stacku.
function blokTestowJednostki(iu, baza, plik) {
  // Sama sciezka (planner bywa dopisuje „(nowy)”), w apostrofach: trasy Next i Expo maja nawiasy, ktore powloka by rozwinela.
  const pliki = (Array.isArray(iu.pliki) ? iu.pliki : []).map((f) => sciezkaPliku(f).replace(/`/g, '').split(/\s+/)[0]).filter((f) => f && !f.includes("'"))
  const lista = pliki.length ? `'${pliki.join(',')}'` : '<pliki jednostki po przecinku>'
  return `
=== TESTY JEDNOSTKI PRZED ODDANIEM (jedna runda, tylko gdy zwracasz status completed) ===
Review fazy najczesciej zglasza brak testu. Taka uwage obrabia potem czterech agentow, a naprawiacz od nowa czyta twoje pliki,
wiec test dopisany teraz jest wielokrotnie tanszy.
(1) Warunki. Dla kazdego warunku, ktory dodales albo zmieniles w kodzie produkcyjnym jednostki (if, operator warunkowy,
    && albo ||, porownanie z granica, wczesny return, galaz bledu), wskaz test, ktory padnie po usunieciu albo odwroceniu
    tego warunku. Szukasz go we wszystkich plikach testow repo, nie tylko w swoich. Nie ma takiego testu: rozszerzasz istniejacy
    plik testow tego modulu, a nowy zakladasz tylko, gdy modul go nie ma. Dajesz konkretne wejscie i doslowny wynik albo
    obserwowalny skutek. Warunku, ktory pilnuje juz inny test, nie sprawdzasz drugi raz.
    Liczy sie tylko test, ktory biegnie w zwyklym zestawie (nie akceptacyjny, nie E2E, nie pominiety). Plik testow spoza pola
    Pliki mozesz rozszerzyc i wpisujesz go do pola pliki: tuz przed zapisem czytasz go od nowa i dopisujesz tylko swoj przypadek,
    bo druga jednostka fali moze zmieniac ten sam plik.
(2) Mutanty. Komenda czeka w kolejce na innych builderow i moze przekroczyc 10 minut, wiec idzie w tle (regula tla z bloku DLUGIE KOMENDY),
    dokladnie w tej postaci: \`{ node .claude/scripts/bramki/bramki.mjs --stryker-pliki ${lista} --baza ${baza} > ${plik}.json; echo "KONIEC KOD=$?"; } > ${plik}.log 2>&1\`
    Na linie KONIEC czekasz w ${plik}.log, potem Read ${plik}.json (Windows: sciezka z \`cygpath -m\`). Nazwy plikow sa tylko Twoje: wyniku
    z pliku o innej nazwie nie czytasz, bo nalezy do innej jednostki.
    Wynik (JSON): {stryker: {status, trafienia: [{plik, linia, regula, opis}], powod?}}.
    - status ok z trafieniami: kazde trafienie to zmiana kodu, ktorej nie zauwazyl zaden test (regula = rodzaj zmiany,
      opis = co wstawiono). Wzmacniasz istniejacy test albo dopisujesz przypadek, ktory ja wykrywa. Zmiane, ktora nie zmienia zachowania, pomijasz.
    - status blad z niepusta lista trafien: trafienia obslugujesz tak samo jak przy ok (przy pozostalych mutantach narzedzie zawiodlo), narzedzia nie naprawiasz.
    - status brak, pominieta albo blad bez trafien: narzedzia nie instalujesz i nie naprawiasz, idziesz dalej.
(3) Jedna runda. Po dopisaniu testow uruchamiasz testy jednostki i konczysz: komendy z punktu (2) nie powtarzasz, kodu
    produkcyjnego dla wyniku mutantow nie zmieniasz, asercji nie oslabiasz.
W polu testyJednostki zwracasz: stryker (status z punktu 2 albo "nie-uruchomiono"), mutanty (liczba trafien), testyDopisane
(testy dopisane albo wzmocnione w punktach 1 i 2). Mutantow, ktore zostaly, nie wpisujesz do doPodjecia: recenzent testow
dostaje wynik bramki dla calej fazy.
=== KONIEC BLOKU TESTOW JEDNOSTKI ===`
}

// Lista wdrozen 21.12, punkt 5. W grudniowym runie Vibersi builderzy zostawili 183 uwagi, z ktorych 152 zamknieto bez zmiany,
// a 63 byly notatka dla kolejnej jednostki tej samej fazy. Kazda szla do recenzenta zgodnosci, ktory rozliczal ja z linia kodu,
// i do skryby. Notatke dla jednostki budowanej pozniej orkiestrator dokleja teraz do jej polecenia i zamyka, gdy ta jednostka
// skonczy. Notatka, ktorej nie dalo sie doreczyc (adresat nieznany, z tej samej albo wczesniejszej fali, nieukonczony), wraca
// do nastepnych krokow autora, wiec nic nie ginie. Funkcje czyste: testy wykonuja je na danych.
function blokDlaKolejnych(pozniejsze) {
  if (!pozniejsze.length) return ''
  return `
=== NOTATKI DLA KOLEJNYCH JEDNOSTEK ===
Po tobie w tej fazie buduja sie: ${pozniejsze.map((j) => `${j.id}${j.nazwa ? ` (${j.nazwa})` : ''}`).join(', ')}.
Informacje, ktorej potrzebuje jedna z nich (nazwa eksportu albo sciezka, ktorej ma uzyc; rzecz zostawiona jej celowo, bo nalezy
do jej zakresu; pulapka w pliku, ktory bedzie zmieniac), wpisujesz do pola dlaJednostek jako {iu, tresc}. Orkiestrator dokleja ja
do polecenia tej jednostki i nikt wiecej jej nie rozlicza, wiec tej samej sprawy nie powtarzasz w nastepneKroki ani w doPodjecia.
Sprawy dla innych faz i prace spoza planu zostaja w nastepneKroki.
=== KONIEC BLOKU NOTATEK DLA KOLEJNYCH ===`
}

function blokOtrzymanychNotatek(notatki) {
  if (!notatki.length) return ''
  return `
=== NOTATKI OD WCZESNIEJSZYCH JEDNOSTEK TEJ FAZY ===
${notatki.map((n) => `- od ${n.od}: ${String(n.tresc).replace(/\s*\n\s*/g, ' ')}`).join('\n')}
Kazda notatke uwzgledniasz w swojej pracy. Notatke, ktorej nie zalatwiles, wpisujesz do doPodjecia razem z jednostka,
od ktorej pochodzi, bo po twoim wyniku orkiestrator uznaje notatki za zalatwione.
=== KONIEC NOTATEK ===`
}

// Notatki z wynikow jednej fali. Builder zablokowany nie daje notatek (jego pliki ida do schowka gita).
function notatkiZWynikow(wyniki) {
  return wyniki.filter((b) => b && b.status !== 'blocked').flatMap((b) => (Array.isArray(b.dlaJednostek) ? b.dlaJednostek : [])
    .filter((n) => n && typeof n.iu === 'string' && typeof n.tresc === 'string' && n.tresc.trim() && !PUSTA_UWAGA.test(n.tresc.trim()))
    .map((n) => ({ od: b.id, dla: kluczIu(n.iu), adresat: n.iu.trim(), tresc: n.tresc.trim() })))
}

// Podzial notatek po zakonczeniu budowania: doreczone (adresat dostal je w poleceniu i skonczyl jako completed) i zwrocone autorowi.
// `doreczenia` = klucz jednostki -> notatki doklejone do jej polecenia.
function rozliczNotatki(wszystkie, doreczenia, buildResults) {
  const ukonczone = new Set(buildResults.filter((b) => b.status === 'completed').map((b) => kluczIu(b.id)))
  const doreczone = wszystkie.filter((n) => (doreczenia.get(n.dla) || []).includes(n) && ukonczone.has(n.dla))
  return { doreczone, zwrocone: wszystkie.filter((n) => !doreczone.includes(n)) }
}

// Wyniki builderow z notatkami zwroconymi dopisanymi do nastepnych krokow autora: ida wtedy zwykla droga uwag (review, dziennik).
function zeZwroconymiNotatkami(buildResults, zwrocone) {
  if (!zwrocone.length) return buildResults
  return buildResults.map((b) => {
    const moje = zwrocone.filter((n) => n.od === b.id)
    if (!moje.length) return b
    return { ...b, nastepneKroki: [...pozycjeKrokow(b.nastepneKroki), ...moje.map((n) => `dla ${n.adresat}: ${n.tresc}`)] }
  })
}

// ── Wznowienie po przerwanym execute (znaleziska szablonu, punkt 34) ─────────
// aa-exam E3 (wf_1c69a604-076, faza 3): IU-10 i IU-11 ukonczone, IU-12 `blocked` — execute wrocil bez commita, 26 pozycji
// zostalo w drzewie, swiezy run stanal na bramce czystosci, a faze zbudowano od nowa. Jednostki ukonczone zapisuje teraz
// domkniecie czesciowe, ich lista wraca do stanu zadania (pole fazy `iuUkonczone`), a nastepny run zaczyna od przerwanej.
const CZESCIOWE_RESULT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    zacommitowano: { type: 'boolean', description: 'true tylko po zielonej walidacji i udanym commicie jednostek ukonczonych' },
    commit: { type: ['string', 'null'], description: 'SHA commita jednostek ukonczonych; null, gdy go nie ma' },
    schowek: { type: ['string', 'null'], description: 'nazwa wpisu `git stash` z plikami jednostki nieukonczonej; null, gdy nic nie odlozono albo pliki wrocily do drzewa' },
    plikiOdlozone: { type: 'array', items: { type: 'string' } },
    walidacja: { type: 'string', description: 'PASS/FAIL z liczbami' },
    powod: { type: ['string', 'null'], description: 'null przy zacommitowano=true; inaczej po polsku, prostym jezykiem: dlaczego jednostek nie zapisano' },
  },
  required: ['zacommitowano', 'commit', 'schowek', 'plikiOdlozone', 'walidacja', 'powod'],
}

// Klucz jednostki niezalezny od zapisu id (planner: "IU-12", builder: "12").
function kluczIu(id) {
  return String(id == null ? '' : id).toLowerCase().replace(/^iu[\s-]*/, '').trim()
}

// Jednostki ukonczone w poprzednim podejsciu (args.iuUkonczone ze stanu zadania) odpadaja z listy plannera w JS: checkboxy md
// odhacza dopiero domkniecie, wiec planner bez tej listy zbudowalby je drugi raz.
function bezUkonczonych(jednostki, ukonczone) {
  const zrobione = new Set((Array.isArray(ukonczone) ? ukonczone : []).map(kluczIu))
  return jednostki.filter((iu) => !zrobione.has(kluczIu(iu.id)))
}

// Fale budowania (analiza autopilota 2026-12, punkt 1): jednostki jednej fali buduja sie rownolegle, fale po kolei. Do 2026-12 planner
// wybieral jeden tryb dla calej fazy i jedna jednostka zalezna ustawiala w kolejce wszystkie (95 z 99 faz wielojednostkowych).
// Fale ukladane przez plannera poprawia JS: id spoza listy i powtorzone odpada, jednostka pominieta idzie sama na koncu,
// a z fali ze wspolnym plikiem albo z jednostka, ktora musi isc sama, wychodza osobno tylko te jednostki.
function sciezkaPliku(f) {
  return String(f == null ? '' : f).trim().replace(/^\.\//, '')
}
// Jednostka z migracja bazy albo zmiana manifestu zaleznosci nie dzieli fali z inna: jedna lokalna baza i plik typow, zimny runner.
function musiSama(iu) {
  return (Array.isArray(iu.pliki) ? iu.pliki : []).map(sciezkaPliku).some((f) => /(^|\/)migrations\//.test(f) || /(^|\/)package\.json$/.test(f))
}
function wspolnyPlik(a, b) {
  const pliki = new Set((Array.isArray(a.pliki) ? a.pliki : []).map(sciezkaPliku).filter(Boolean))
  return (Array.isArray(b.pliki) ? b.pliki : []).map(sciezkaPliku).some((f) => pliki.has(f))
}
// Do 30.12.2026 fala dzielila sie w miejscu kolizji, wiec IU-2 z package.json w fali IU-1 + IU-2 + IU-3 ustawiala w kolejce takze IU-1 i IU-3
// (dashboard, czesc C). Jednostka samotna idzie pierwsza: reszta fali moze korzystac z jej tabeli albo paczki. Wspolny plik: kolejnosc z planu.
function podzielFale(fala) {
  const czesci = []
  let zostaly = fala
  while (zostaly.length) {
    const wolne = zostaly.filter((iu, i) => !zostaly.slice(0, i).some((wczesniejsza) => wspolnyPlik(wczesniejsza, iu)))
    const samotna = wolne.find(musiSama)
    const teraz = samotna ? [samotna] : wolne
    czesci.push(teraz)
    zostaly = zostaly.filter((iu) => !teraz.includes(iu))
  }
  return czesci
}
function faleBudowania(plan) {
  const jednostki = Array.isArray(plan.iu) ? plan.iu : []
  const poKluczu = new Map(jednostki.map((iu) => [kluczIu(iu.id), iu]))
  const ustawione = new Set()
  const fale = []
  for (const fala of Array.isArray(plan.fale) ? plan.fale : []) {
    const sklad = []
    for (const id of Array.isArray(fala) ? fala : []) {
      const klucz = kluczIu(id)
      if (!poKluczu.has(klucz) || ustawione.has(klucz)) continue
      ustawione.add(klucz)
      sklad.push(poKluczu.get(klucz))
    }
    if (sklad.length) fale.push(sklad)
  }
  for (const iu of jednostki) {
    if (!ustawione.has(kluczIu(iu.id))) fale.push([iu])
  }
  return fale.flatMap(podzielFale)
}

// Builder w fali z innymi dostaje ich liste: w jednym katalogu roboczym widzi w typechecku i testach prace w toku sasiadow,
// a bez listy naprawialby ja albo zglaszal w `doPodjecia` (kazda taka uwage rozlicza potem recenzent zgodnosci).
function blokFali(iu, fala) {
  const inne = (Array.isArray(fala) ? fala : []).filter((j) => kluczIu(j.id) !== kluczIu(iu.id))
  if (!inne.length) return ''
  const lista = inne.map((j) => `- ${j.id}: ${Array.isArray(j.pliki) && j.pliki.length ? j.pliki.join(', ') : '(planner nie podal plikow)'}`).join('\n')
  return `=== PRACA W FALI ===
Rownolegle z toba, w tym samym katalogu roboczym, pracuja buildery innych jednostek tej fazy:
${lista}
- Zmieniasz pliki swojej jednostki. Plikow tamtych jednostek nie zmieniasz, nie formatujesz i nie cofasz; nie uzywasz
  \`git stash\`, \`git checkout\`, \`git restore\` ani \`git reset\`, bo zabralyby prace w toku sasiada.
- Blad typechecku, lintu albo testu w pliku tamtej jednostki to jej praca w toku: nie naprawiasz go i nie wpisujesz go
  do \`doPodjecia\`. Samosprawdzenie liczysz po plikach swojej jednostki; pelny typecheck, testy i bramki uruchamia domkniecie
  fazy po wszystkich falach.
- Gdy musisz zmienic plik z listy tamtej jednostki: zrob cala reszte swojej jednostki, tego pliku nie ruszaj i zwroc status blocked.
  W kolizjaPlikow podaj sciezke pliku, w pytanie zmiane, ktorej w nim potrzebujesz. To nie jest pytanie do operatora: orkiestrator
  uruchomi te jednostke jeszcze raz, gdy fala sie skonczy, i wtedy plik bedzie wolny.
=== KONIEC BLOKU PRACY W FALI ===
`
}

// Kolizja w fali (audyt pod Opus 5.6, punkt 3): builder, ktory potrzebowal pliku sasiada, zwracal `blocked`, a to zatrzymywalo caly
// autopilot, choc po koncu fali plik jest wolny i operator nie ma o czym decydowac. Taka jednostka idzie jeszcze raz, sama. Zwraca
// jednostki do ponowienia: kazdy plik kolizji nalezy do sasiada z fali, a sasiad nie stoi na pytaniu do operatora i oddal wynik.
function jednostkiPoKolizji(fala, wyniki) {
  const kolizje = (r) => (r && r.status === 'blocked' && Array.isArray(r.kolizjaPlikow) ? r.kolizjaPlikow : []).map((f) => sciezkaPliku(f).replace(/:\d+(-\d+)?$/, '')).filter(Boolean)
  const pliki = (nr) => new Set([...(fala[nr].pliki || []), ...((wyniki[nr] && wyniki[nr].pliki) || [])].map(sciezkaPliku))
  const wolny = (r) => Boolean(r) && (r.status !== 'blocked' || kolizje(r).length > 0)
  return fala.filter((_, nr) => {
    const sporne = kolizje(wyniki[nr])
    return sporne.length > 0 && sporne.every((f) => {
      const sasiedzi = fala.map((__, i) => i).filter((i) => i !== nr && pliki(i).has(f))
      return sasiedzi.length > 0 && sasiedzi.every((i) => wolny(wyniki[i]))
    })
  })
}

function blokPonowienia(pierwszy) {
  return `=== PONOWIENIE PO FALI ===
Ta jednostka byla juz budowana w fali z innymi i zatrzymala sie na pliku sasiada: ${pierwszy.kolizjaPlikow.join(', ')}.
Fala sie skonczyla, teraz pracujesz sam i mozesz zmienic te pliki. Zmiany z pierwszego podejscia sa w katalogu roboczym: sprawdz je
i dokoncz jednostke zamiast pisac od nowa. W pliku sasiada dokladasz tylko to, czego potrzebuje twoja jednostka, nie cofasz jego
pracy i uruchamiasz testy, ktore ten plik obejmuja. Wynik zwracasz za cala jednostke, z oboma podejsciami lacznie.
Potrzebna zmiana wg pierwszego podejscia: ${pierwszy.pytanie || '(nie podano)'}
Wynik pierwszego podejscia: ${JSON.stringify({ pliki: pierwszy.pliki, odchylenia: pierwszy.odchylenia, decyzje: pierwszy.decyzje, doPodjecia: pierwszy.doPodjecia, nastepneKroki: pierwszy.nastepneKroki, dlaJednostek: pierwszy.dlaJednostek })}
=== KONIEC BLOKU PONOWIENIA ===
`
}

// Pliki obu podejsc trafiaja do commita i schowka takze wtedy, gdy ponowiony builder wymieni tylko swoje. Druga kolizja nie istnieje
// (jednostka idzie sama), wiec `blocked` z ponowienia jest zwyklym pytaniem do operatora.
function wynikPonowienia(pierwszy, drugi) {
  if (!drugi) return null
  return { ...drugi, pliki: [...new Set([...(pierwszy.pliki || []), ...(drugi.pliki || [])])], kolizjaPlikow: [] }
}

// Co da sie zapisac przy przerwanym execute. Odmowa zostawia drzewo jak dotad (STOP na bramce czystosci nastepnego runu):
// - builder bez wyniku albo bez listy plikow mogl zmienic pliki jednostki ukonczonej z innej fali (jednostki jednej fali sa niezalezne),
// - plik wspolny jednostki ukonczonej i nieukonczonej nie da sie rozdzielic na commit i schowek,
// - jednostka ponowiona po kolizji (`ponowione`) i zabita w trakcie mogla zmienic plik sasiada z wlasnej fali.
function planCzesciowegoDomkniecia(plan, buildResults, ponowione = []) {
  const ukonczone = buildResults.filter((b) => b.status === 'completed')
  const przerwane = buildResults.filter((b) => b.status !== 'completed')
  const zwrocone = new Set(buildResults.map((b) => kluczIu(b.id)))
  const bezWyniku = plan.iu.filter((iu) => !zwrocone.has(kluczIu(iu.id))).map((iu) => iu.id)
  const odmowa = (powod) => ({ mozna: false, powod, ukonczone: [], nieukonczone: [] })
  if (!ukonczone.length) return odmowa('zadna jednostka fazy nie jest ukonczona')
  const bezPlikow = ukonczone.filter((b) => !Array.isArray(b.pliki) || !b.pliki.length).map((b) => b.id)
  if (bezPlikow.length) return odmowa(`jednostka ukonczona bez listy plikow: ${bezPlikow.join(', ')}`)
  const nieznanePliki = przerwane.filter((b) => !Array.isArray(b.pliki)).map((b) => b.id)
  // Budowanie konczy sie na pierwszej fali z jednostka `blocked` albo bez wyniku: jednostki tej fali bez wyniku to buildery zabite
  // w trakcie pracy, a dalsze fale nie wystartowaly. Jednostki jednej fali sa niezalezne i maja rozlaczne pliki.
  const fale = faleBudowania(plan)
  const nrFali = new Map(fale.flatMap((fala, nr) => fala.map((iu) => [kluczIu(iu.id), nr])))
  const brak = new Set(bezWyniku.map(kluczIu))
  const stop = new Set(przerwane.filter((b) => b.status === 'blocked').map((b) => kluczIu(b.id)))
  const przerwanaFala = fale.find((fala) => fala.some((iu) => brak.has(kluczIu(iu.id)) || stop.has(kluczIu(iu.id)))) || []
  const zabite = przerwanaFala.map((iu) => iu.id).filter((id) => brak.has(kluczIu(id)))
  const poKolizji = new Set(ponowione.map(kluczIu))
  const zInnejFali = (id) => poKolizji.has(kluczIu(id)) || ukonczone.some((b) => nrFali.get(kluczIu(b.id)) !== nrFali.get(kluczIu(id)))
  const niewiadome = [...nieznanePliki, ...zabite].filter(zInnejFali)
  if (niewiadome.length) {
    return odmowa(`nie wiadomo, ktore pliki zmienila jednostka ${niewiadome.join(', ')} (brak wyniku albo listy plikow), a mogla zmienic pliki jednostki ukonczonej`)
  }
  const plikiUkonczonych = new Set(ukonczone.flatMap((b) => b.pliki))
  const wspolne = [...new Set(przerwane.flatMap((b) => b.pliki || []).filter((f) => plikiUkonczonych.has(f)))]
  if (wspolne.length) return odmowa(`plik zmieniony przez jednostke ukonczona i nieukonczona: ${wspolne.join(', ')}`)
  return {
    mozna: true,
    powod: null,
    ukonczone: ukonczone.map((b) => ({ id: b.id, pliki: b.pliki, raport: raportJednostki(b) })),
    nieukonczone: [...przerwane.map((b) => `${b.id} (${b.status})`), ...bezWyniku.map((id) => `${id} (${zabite.includes(id) ? 'bez wyniku' : 'nie zaczeta'})`)],
  }
}

// Raport buildera w poleceniu domkniecia. Domkniecie czesciowe tez go dostaje: jednostki ukonczonej przed przerwaniem swiezy run
// nie buduje, wiec pozniej nikt nie przepisalby jej odchylen do dziennika.
function raportJednostki(b) {
  const pole = (nazwa, wartosc) => {
    const lista = [].concat(wartosc ?? []).filter(Boolean)
    return lista.length ? ` (${nazwa}: ${lista.join('; ')})` : ''
  }
  return `${pole('odchylenia', b.odchylenia)}${pole('doPodjecia', b.doPodjecia)}${pole('nastepne kroki', b.nastepneKroki)}`
}

function nazwaSchowka(sciezka, faza) {
  return `autopilot/${String(sciezka).replace(/\/+$/, '').split('/').pop()}/faza-${faza}`
}

function domkniecieCzesciowePrompt(sciezka, faza, czesc, baza) {
  const schowek = nazwaSchowka(sciezka, faza)
  return `Jestes domknieciem czesciowym fazy implementacji. Execute przerwal sie na jednostce, ktora czeka na decyzje operatora
albo nie zwrocila wyniku. Zapisujesz jednostki ukonczone, zeby nastepny run zaczal od przerwanej zamiast budowac faze od nowa.

Folder zadania: ${sciezka}
Faza: ${faza}

Jednostki ukonczone i ich pliki:
${czesc.ukonczone.map((u) => `- ${u.id}: ${u.pliki.join(', ')}${u.raport || ''}`).join('\n')}
Jednostki nieukonczone: ${czesc.nieukonczone.join(', ')}

1. \`git status --porcelain --untracked-files=all\`. Zmienione pliki dzielisz na trzy grupy: (a) pliki jednostek ukonczonych
   z listy wyzej, (b) pliki w ${sciezka}/, (c) reszta — praca jednostki nieukonczonej. Plik z listy, ktorego nie ma w wyniku
   git status, pomijasz. Lockfile (package-lock.json, pnpm-lock.yaml, yarn.lock, bun.lock, bun.lockb) idzie do grupy
   manifestu package.json z tego samego katalogu: manifest w (a) → lockfile w (a); bez manifestu w (a) lockfile zostaje w (c).
2. Pliki (c) odkladasz do schowka jedna komenda, z nazwami plikow po \`--\`. Nazwa: "${schowek}"; gdy \`git stash list\` ma juz
   wpis o tej nazwie (drugi STOP tej samej fazy), uzyj kolejnego numeru: "${schowek}#2", "${schowek}#3" itd.
   \`git stash push --include-untracked -m "<nazwa>" -- <pliki (c)>\`. Bez plikow (c) krok pomijasz (schowek = null).
   W polu schowek zwracasz nazwe, ktorej faktycznie uzyles.
3. Walidacja na drzewie bez plikow (c): typecheck i testy projektu (komendy z package.json, szczegoly stacku w
   .claude/stack/walidacja.md). Niczego nie naprawiasz i nie zmieniasz kodu: czerwona walidacja znaczy, ze jednostki ukonczone
   nie stoja bez przerwanej. Wtedy przywroc pliki (c) (\`git stash pop\`, gdy schowek powstal), sprawdz w git status, ze
   wrocily, i zakoncz: zacommitowano=false, schowek=null, w powod nazwa walidacji i pierwszy blad.
${BLOK_DLUGIE_KOMENDY}
4. Zielona walidacja: w ${sciezka}/*-zadania.md oznacz [x] checkboxy implementacyjne jednostek ukonczonych (nie ruszaj
   "Weryfikacja:", "Operator:" ani checkboxow z markerem [E2E]/[Manual]). W ${sciezka}/*-kontekst.md dopisz do \`## Dziennik\`
   jedna linie: faza ${faza} przerwana, jednostki ukonczone i zapisane, jednostki nieukonczone, nazwa schowka (gdy powstal), a pod nia
   linie na jednostke z jej odchyleniami, nastepnymi krokami i pozycjami doPodjecia z listy wyzej (te z dopiskiem „do podjęcia”).
5. Commit: \`git add\` wylacznie pliki (a) i dwa pliki z punktu 4 (nie git add .), potem
   \`git commit -m "feat(<nazwa zadania>): faza ${faza}, jednostki <lista ukonczonych> (execute przerwany)"\`.
   ${BLOK_STEMPLA}
5a. Commit odrzucony mimo zielonej walidacji (np. hook): niczego nie poprawiasz; \`git stash pop\` (gdy schowek powstal) i
   zakoncz: zacommitowano=false, schowek=null, w powod tresc bledu commita.
   Nieudany \`git stash pop\` (tu albo w punkcie 3): nie probuj dalej (bez reset, checkout ani drop); zakoncz z zacommitowano=false,
   schowek = nazwa (wpis zostaje w git stash list), w powod "schowek <nazwa> nie wrocil do drzewa: git stash list" i blad gita.
6. Bramek mechanicznych i dossier nie uruchamiasz: zrobi je domkniecie calej fazy, liczone od bazy ${baza}.

Zwroc obiekt zgodny ze schematem: zacommitowano, commit (SHA), schowek (faktyczna nazwa schowka albo null), plikiOdlozone (pliki (c)),
walidacja, powod (null przy zacommitowano=true).`
}

// Decyzje builderow (HIERARCHIA ZRODEL) z prefiksem jednostki. Builder zablokowany nie daje decyzji (jego pliki ida do schowka
// gita). `tylkoUkonczone` (weryfikacja partii, punkt 48): przy przerwaniu pliki buildera `partial` ida do schowka razem z jednostka
// przerwana, wiec jego decyzje opisywalyby kod spoza repo — do zapisu po przerwaniu ida tylko decyzje jednostek ukonczonych.
// Funkcje czyste (walidacja 51–55, punkt 60): testy wykonuja je na danych, nie dopasowuja tekstu orkiestracji.
function decyzjeBuilderow(buildResults, tylkoUkonczone) {
  return buildResults.filter((b) => (tylkoUkonczone ? b.status === 'completed' : b.status !== 'blocked'))
    .flatMap((b) => (Array.isArray(b.decyzje) ? b.decyzje : []).map((d) => String(d).trim()).filter(Boolean).map((d) => `${b.id}: ${d}`))
}

// Uwagi builderow (plan krotszego odbioru, IU-8): `doPodjecia` i `nastepneKroki` z identyfikatorem U<faza>.<n>, po ktorym review
// i autopilot rozliczaja kazda osobno. Numeracja rusza od pierwszego wolnego numeru w stanie fazy, wiec drugie podejscie do execute
// nie powtarza identyfikatorow. Ktore buildery sie licza: jak przy decyzjach wyzej.
// Kazda sprawa jest osobna uwaga, inaczej rozliczenie jednej zamykaloby pozostale. W 606 wynikach z dawnych runow pole tekstowe
// `nastepneKroki` bylo prawie zawsze wypelnione, a nowsze modele wpisywaly do niego tablice JSON — stad lista w schemacie i odczyt obu.
const PUSTA_UWAGA = /^(brak( uwag)?|nic|none|null|nie dotyczy|n\/[ad]|[-–—.…]*)\.?$/i
function pozycjeKrokow(kroki) {
  if (Array.isArray(kroki)) return kroki
  const tekst = String(kroki ?? '').trim()
  if (!tekst.startsWith('[') && !tekst.startsWith('"')) return [tekst]
  try {
    const wartosc = JSON.parse(tekst)
    return Array.isArray(wartosc) ? wartosc : [wartosc]
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return [tekst]
  }
}

// Pola uwag w wyniku execute. `iuZbudowane` liczy JS (lista `iu` domkniecia pochodzi od agenta i miesza jednostki z poprzedniego
// podejscia): po niej autopilot zdejmuje stare uwagi jednostki zbudowanej od nowa, takze gdy nowych nie ma. Numer jednostki ma
// jedna postac, bo builder pisze „IU-1” albo „1”.
function poleUwag(buildResults, faza, tylkoUkonczone, odNumeru) {
  const liczone = buildResults.filter((b) => (tylkoUkonczone ? b.status === 'completed' : b.status !== 'blocked'))
  return { uwagiBuilderow: uwagiBuilderow(buildResults, faza, tylkoUkonczone, odNumeru), iuZbudowane: liczone.map((b) => `IU-${kluczIu(b.id)}`) }
}

// Lista wdrozen 2026-12-21, punkt 4: brak bazy u buildera wracal jako osobna uwaga w kazdej jednostce (24 ze 183 w runie
// Vibersi). Builder zwraca go w polu `baza`, a faza dostaje jedna uwage tylko za jednostki, ktorych SQL nie biegl na zadnej bazie.
function uwagaBezBazy(liczone) {
  const bezBazy = liczone.filter((b) => b.baza === 'brak').map((b) => `IU-${kluczIu(b.id)}`)
  if (!bezBazy.length) return []
  return [{ iu: bezBazy[0], rodzaj: 'do-podjecia', tresc: `Migracje i SQL jednostek ${bezBazy.join(', ')} nie byly uruchomione na zadnej bazie (bez lokalnego Supabase i bez bazy tymczasowej). Sprawdzenie: wynik db-sync bazy e2e tej fazy albo \`node .claude/scripts/baza/baza-testowa.mjs\`.` }]
}

function uwagiBuilderow(buildResults, faza, tylkoUkonczone, odNumeru) {
  const pierwszy = Number.isInteger(odNumeru) && odNumeru > 0 ? odNumeru : 1
  const liczone = buildResults.filter((b) => (tylkoUkonczone ? b.status === 'completed' : b.status !== 'blocked'))
  return [...liczone
    .flatMap((b) => [
      ...(Array.isArray(b.doPodjecia) ? b.doPodjecia : []).map((tresc) => ({ iu: `IU-${kluczIu(b.id)}`, rodzaj: 'do-podjecia', tresc })),
      ...pozycjeKrokow(b.nastepneKroki).map((tresc) => ({ iu: `IU-${kluczIu(b.id)}`, rodzaj: 'nastepny-krok', tresc })),
    ]), ...uwagaBezBazy(liczone)]
    .map((u) => ({ ...u, tresc: (typeof u.tresc === 'string' ? u.tresc : JSON.stringify(u.tresc) ?? '').trim() }))
    .filter((u) => !PUSTA_UWAGA.test(u.tresc))
    .map((u, i) => ({ id: `U${faza}.${pierwszy + i}`, ...u }))
}

// Wynik execute po domknieciu. Weryfikacja partii 26–45, punkt 54: domkniecie bez wyniku (agent padl albo zostal przerwany)
// zwracalo null — autopilot zostawial stan z baza: null (swiezy run liczylby review od galezi glownej), a decyzje autopilota
// przepadaly. Bez wyniku: obiekt zgodny z EXECUTE_RESULT, status partial — autopilot zapisuje baze i robi STOP jak przy kazdym
// execute bez „completed”.
// Wyjatki bramki polskieZnaki domkniecie zglasza w decyzjeDomkniecia; ida za decyzjami builderow ta sama droga do operatora.
function wynikDomkniecia(wynik, faza, buildResults, baza, decyzjeAutopilota, uwagi) {
  if (!wynik) {
    return {
      fazaNumer: faza,
      status: 'partial',
      iu: buildResults.map((b) => ({ id: b.id, status: b.status })),
      commity: [],
      testy: 'n/a',
      odchylenia: [],
      problem: 'domkniecie fazy nie zwrocilo wyniku (agent padl albo zostal przerwany) — commit fazy mogl juz powstac: sprawdz git log i git status',
      brakOdpowiedzi: true,
      baza,
      decyzjeAutopilota,
      ...uwagi,
    }
  }
  const wlasne = (Array.isArray(wynik.decyzjeDomkniecia) ? wynik.decyzjeDomkniecia : []).map((d) => String(d).trim()).filter(Boolean)
  return { ...wynik, baza, decyzjeAutopilota: [...decyzjeAutopilota, ...wlasne.map((d) => `domkniecie: ${d}`)], ...uwagi }
}

// Wynik execute przerwanego przed domknieciem: baza fazy zawsze (bez niej commit resztek z drzewa gubi poczatek fazy),
// a po udanym domknieciu czesciowym lista jednostek ukonczonych — wczesniejszych i z tego podejscia.
function wynikPrzerwanego(pola, plan, wczesniej, czesc, czesciowe) {
  const zapisane = Boolean(czesciowe && czesciowe.zacommitowano)
  const baza = bazaFazy(plan)
  return {
    ...pola,
    commity: zapisane && czesciowe.commit ? [czesciowe.commit] : [],
    testy: 'n/a',
    odchylenia: [],
    baza: baza === 'HEAD' ? null : baza,
    iuUkonczone: zapisane ? [...wczesniej, ...czesc.ukonczone.map((u) => u.id)] : wczesniej,
    czesciowe: czesc.mozna
      ? czesciowe || { zacommitowano: false, commit: null, schowek: null, plikiOdlozone: [], walidacja: 'n/a', powod: 'agent domkniecia czesciowego nie zwrocil wyniku — sprawdz git status i git stash list' }
      : { zacommitowano: false, commit: null, schowek: null, plikiOdlozone: [], walidacja: 'n/a', powod: czesc.powod },
  }
}
// ── Koniec wznowienia po przerwanym execute

// ── Buildery promptow ──────────────────────────────────────────────────────

function plannerPrompt(sciezka, faza, ukonczone = []) {
  return `Jestes plannerem fazy implementacji. Zbuduj liste Implementation Units gotowych do delegacji.

Folder zadania: ${sciezka}
Faza do wykonania: ${faza}

0. \`git rev-parse HEAD\` -> pole baza (pelny SHA). To commit sprzed fazy: bramki domkniecia licza od niego zmiany fazy.
1. CZYTAJ WYCINKAMI, NIE CALYMI PLIKAMI. Cztery dokumenty tego zadania to lacznie 120-175 KB, a plik
   zadan rosnie w trakcie jednego zadania z 23 KB do 59 KB (sekcje "Do poprawy po review") i jest czytany
   przy KAZDEJ fazie. Do zbudowania jednostek fazy ${faza} potrzebujesz pieciu wycinkow. Kazdy bierz
   przez \`grep -n\` naglowka, a potem \`Read\` z \`offset\` i \`limit\` — nigdy nie ladujesz calego pliku:
   - z \`${sciezka}/*-plan.md\`: tabela \`## Fazy\` i linia \`Plan techniczny:\` (sciezka planu technicznego),
   - z \`${sciezka}/*-zadania.md\`: blok od \`## Faza ${faza}\` do NASTEPNEGO naglowka tego samego poziomu,
   - z \`${sciezka}/*-kontekst.md\`: sekcja \`## Designerski kontekst\`,
   - z planu technicznego w \`docs/plans/\`: sekcja \`### Faza ${faza}\` (tam sa Implementation Units tej fazy),
   - z planu technicznego: sekcja zaczynajaca sie od \`## Granice\` (wykluczenia zadania), jesli plan ja ma.
   Po wiecej siegaj TYLKO wtedy, gdy jednostka odsyla do czegos, czego w tych wycinkach nie ma
   (np. decyzja opisana przy innej fazie). Nie czytaj dokumentow "dla kontekstu".
2. W sekcji \`### Faza ${faza}\` planu technicznego zlokalizuj Implementation Units tej fazy.
${ukonczone.length ? `   Jednostki zapisane commitem w poprzednim, przerwanym podejsciu do tej fazy: ${ukonczone.join(', ')}. Pomijasz je
   (nie budujesz dla nich promptu), takze gdy ich checkboxy nie sa odhaczone.
` : ''}3. Jesli faza ${faza} jest juz ukonczona albo nie ma niezaznaczonych checkboxow IMPLEMENTACYJNYCH -> ustaw poza=true, iu=[].
   Do ukonczenia NIE licza sie (pomijaj calkowicie): checkboxy z prefiksem "Weryfikacja:", "Operator:",
   oznaczone "[E2E]"/"[Manual]", oraz wszystkie checkboxy w sekcjach "## Do poprawy po review fazy N"
   i "## Operator checklist faza N" (obsluguje je review/fix, nie buildery).
4. Uloz jednostki w fale (pole fale): lista fal, a kazda fala to lista id jednostek. Fale buduja sie po kolei, jednostki jednej fali
   rownolegle w jednym katalogu roboczym. Kazde id z pola iu stoi w falach dokladnie raz. Do jednej fali trafiaja jednostki,
   ktore niczego od siebie nie potrzebuja i nie maja wspolnego pliku. Reguly nizej dotycza pary jednostek, nie calej fazy:
   jedna jednostka zalezna nie ustawia w kolejce pozostalych. Para, co do ktorej nie masz pewnosci, idzie do osobnych fal.
   Jesli IU dodaje nowa zaleznosc (biblioteka, config runnera testow albo builda) — sam w swojej fali, przed jednostkami,
   ktore z niej korzystaja: rownolegle zimne biegi runnera po inwalidacji cache duplikuja wielominutowa prace
   i ryzykuja limit czasu komendy, a samosprawdzenie tej jednostki rozgrzewa cache przed kolejna fala
   (czas zimnego biegu tego stacku: .claude/stack/walidacja.md, sekcja „Zimny runner”).
   Jesli IU ma migracje bazy albo generuje typy bazy — sam w swojej fali: buildery danych stosuja migracje
   na jednej lokalnej bazie i nadpisuja ten sam plik typow.
   Jesli IU korzysta z pliku, ktory tworzy inny IU tej fazy (hook, serwis, schemat, typy) — fala pozniejsza niz fala IU
   tworzacego plik: w jednej fali import jeszcze nie istnieje i typecheck buildera pada.
   Jesli IU usuwa plik, ktorego importera zmienia albo usuwa inny IU tej fazy — fala pozniejsza niz fala IU,
   ktory zmienia importera: builder nie usunie pliku z zywym importem i faza skonczy sie jako partial.
   Jesli dwa IU zmieniaja ten sam plik (takze wspolny plik tlumaczen, tras, eksportow albo konfiguracji) — osobne fale
   w kolejnosci z planu: dwa buildery piszace jeden plik naraz nadpisuja sobie zmiany.
   W polu pliki kazdej jednostki wpisz sciezki z jej pola Pliki (tworzone, zmieniane i usuwane): orkiestrator rozdziela
   po nich fale ze wspolnym plikiem.
   „Sam w swojej fali” dotyczy tylko tej jednostki: pozostale jednostki, ktore od siebie nie zaleza, stoja razem w jednej fali.
   Przyklad: IU-2 dodaje biblioteke, IU-1 i IU-3 sa niezalezne = [["IU-2"], ["IU-1", "IU-3"]], a nie [["IU-1"], ["IU-2"], ["IU-3"]].
5. Dla kazdego IU zbuduj KOMPLETNY prompt builderowi:
   - caly blok IU doslownie (Cel, Wymagania, Pliki, Podejscie, Teksty (verbatim), Znika z obecnej wersji, Wzorce, Scenariusze testowe, Weryfikacja)
   - DOMKNIJ ODWOLANIA DO DECYZJI. Builder pracuje w OSOBNYM kontekscie i nie widzi planu: odwolanie
     w rodzaju "straznik regresji D2" albo "zgodnie z decyzja D7" jest dla niego pustym stringiem.
     Dla KAZDEGO takiego odwolania w jednostce znajdz jego definicje w sekcji kluczowych decyzji planu
     technicznego i SKOPIUJ ja do promptu jako blok "Decyzje przywolane przez to IU:" (identyfikator + tresc).
     Udokumentowany skutek pominiecia: builder fazy 6 sam wyszukiwal plik checklisty i zostawil o tym
     komentarz w kodzie (cta-section.ts:26) — robil prace plannera, w polowie slepo.
     Podobnie z tekstami: gdy jednostka odsyla do "tekstow verbatim z sekcji X", wklej te teksty DOSLOWNIE.
     Nie streszczaj i nie parafrazuj — tekst widoczny dla uzytkownika inny niz zatwierdzony to finding P2.
   - sciezka zadania ${sciezka} + numer IU
   - gdy IU korzysta z plikow tworzonych przez inne IU tej fazy: blok "Pliki innych jednostek tej fazy:" z linia
     \`<id IU>: <sciezki z jego pola Pliki>\` dla kazdego takiego IU, bo builder nie widzi planu i bez tego bloku nie wie,
     ze hook albo serwis, ktorego jeszcze nie ma w repo, powstaje w tej fazie.
   - reguly projektu i klasy bledow dla plikow jednostki (z pola Pliki):
     \`node .claude/scripts/wiedza/wiedza.mjs wycinek --zapobieganie --pliki <pliki jednostki po przecinku>\`. Niepuste pole
     \`tresc\` wyniku wklej doslownie jako blok "Reguly projektu i klasy bledow dla plikow jednostki:" (pusta tresc — blok
     pomin), bo regula wklejona do promptu delegacji jest przez buildera stosowana, a regula czekajaca w pliku bywa pomijana.
   - wykluczenia z sekcji \`## Granice\` planu technicznego jako blok "Czego zadanie nie obejmuje:" z dopiskiem:
     "Niczego z tej listy nie implementuj, nawet gdy wyglada na przydatne. Gdy jednostka wymaga takiej pracy,
     zwroc status blocked i w polu pytanie nazwij te prace (wyjatek: element zadany tylko przez nizsze zrodlo — HIERARCHIA ZRODEL)."
     Plan bez tej sekcji — blok pomin.
   - gdy IU ma pole "Znika z obecnej wersji" z lista elementow (nie sama kreska): pod polem dopisz zdanie
     "Elementow z decyzja „znika” nie przenosisz z obecnego pliku ani ze wzorca, takze gdy obecny kod albo wzorzec je zawiera.
     Gdy Podejscie albo scenariusz jednostki wymaga takiego elementu, wygrywa decyzja „znika” (HIERARCHIA ZRODEL): nie przenosisz
     elementu, dopasowujesz scenariusz i wpisujesz wybor do pola decyzje."
     Bez tego zdania builder bierze obecny plik za wzorzec i przenosi element, ktory operator kazal usunac.
   - dla feature-builder-ui|fullstack (takze wariantow -figma): gdy sekcja "Designerski kontekst" w ${sciezka}/*-kontekst.md istnieje
     i ma choc jedna niepusta sciezke, uruchom \`node .claude/scripts/plan/plan.mjs designerski <sciezka z linii "Plan techniczny:"> --iu <id IU>\`
     i niepuste pole \`tresc\` wyniku wklej doslownie (pusta — blok pomin). Skrypt daje DESIGN.md, SPEC.md oraz SPEC i PNG tylko ekranow
     z pola Makiety jednostki (bez pola — wszystkie ekrany i caly SPEC), bo builder czytajacy caly SPEC i wszystkie zrzuty niesie je
     w kontekscie przez kazda ture. Kolejnosc zrodel i brakujace pomiary rozstrzyga builder (jego plik roli). Dla feature-builder-data blok pomijasz zawsze.
   - NIE kopiuj "Skills in play:" — skille sa wstrzykiwane z frontmatter subagenta.
   - agentType = wartosc pola "Delegate to:" z IU. IU bez tego pola (plan starszy niz delegacja) — dobierz
     agentType po plikach jednostki: tylko warstwa danych -> feature-builder-data, tylko UI -> feature-builder-ui,
     obie -> feature-builder-fullstack.
     Gdy sekcja "Designerski kontekst" ma niepuste figma_spec albo figma_screens, builder UI i fullstack bierzesz
     w wariancie z Figma: feature-builder-ui-figma, feature-builder-fullstack-figma (tylko one maja narzedzia Figma MCP).
   Zakres checkboxow, testy razem z kodem i nowe zaleznosci w odchyleniach ma kazdy builder w pliku roli, a zasady
   dlugich komend dokleja orkiestrator — tych blokow nie dopisujesz.

Zwroc obiekt zgodny ze schematem IUPlan. Sam nie implementuj kodu.`
}

// Baza fazy dla bramek domkniecia: SHA z plannera (HEAD przed builderami). Bez poprawnego SHA — HEAD domkniecia:
// buildery nie commituja, wiec zmiany fazy i tak sa w drzewie roboczym. Wartosc trafia do komendy powloki.
function bazaFazy(plan) {
  return /^[0-9a-f]{7,40}$/.test(plan.baza || '') ? plan.baza : 'HEAD'
}

// Kopia z dev-autopilot-wf.js: limit konta tuz po domknieciu zostawial na dysku faze „execute done” bez jej uwag.
function uwagiPoExecute(uwagi, exec) {
  const nowe = exec && Array.isArray(exec.uwagiBuilderow) ? exec.uwagiBuilderow : []
  const zbudowane = new Set(exec && Array.isArray(exec.iuZbudowane) ? exec.iuZbudowane : [])
  return [...(uwagi || []).filter((u) => u.status !== 'otwarta' || !zbudowane.has(u.iu)), ...nowe.map((u) => ({ ...u, status: 'otwarta' }))]
}

// Stan zadania po execute (P7): autopilot podaje go w args.stanPoExecute, JS wstawia baze fazy, domkniecie zapisuje plik.
// Baza w stanie pozwala odtworzyc dossier fazy po STOP-ie miedzy execute a review (args.baza review-wf).
function stanZBaza(tresc, faza, baza, poleUwagExecute) {
  const stan = JSON.parse(tresc)
  const sha = /^[0-9a-f]{7,40}$/.test(baza) ? baza : null
  return JSON.stringify({ ...stan, fazy: stan.fazy.map((f) => {
    if (f.numer !== faza) return f
    const uwagi = uwagiPoExecute(f.uwagi, poleUwagExecute)
    return { ...f, baza: sha, ...(uwagi.length || f.uwagi ? { uwagi } : {}) }
  }) }, null, 2)
}

// Kopia blokZapisuStanu z dev-autopilot-wf.js (workflow nie importuje modulow; zgodnosc pilnuje stan-fazy.test.mjs).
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

function punktZapisuStanu(sciezka, faza, baza, stanPoExecute, poleUwagExecute) {
  if (!stanPoExecute) return ''
  return `\n\nZAPIS STANU (po punkcie 6), gdy zwracasz status=completed; przy innym statusie pomin go i zwroc stanZapisany=false.
${blokZapisuStanu(sciezka, stanZBaza(stanPoExecute, faza, baza, poleUwagExecute))}`
}

// Wynik bramek w pliku artefaktow fazy (wzor nazwy jak w .claude/scripts/dossier/sciezki.mjs): kazdy przebieg bramek go
// nadpisuje, wiec skrypt dossier bierze ostatni — kod po naprawie, ktory ogladaja reviewerzy.
function plikBramek(sciezka, faza) {
  return `/tmp/bramki-${String(sciezka).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}-faza-${faza}.json`
}

// Decyzje autopilota w domknieciu (weryfikacja partii 2026-11-11, punkt 48): builder dopasowal test do wybranej opcji, a domkniecie
// znalo tylko status, odchylenia i nastepne kroki — przy checkboxie "Test:" z pierwotnym scenariuszem mialo polecenie dopisac
// brakujacy test, czyli przywrocic zrodlo, ktore przegralo (sprzecznosc zapisana przy punkcie 41: „domkniecie dopisujace testy”).
function decyzjeBlok(decyzje) {
  if (!decyzje.length) return ''
  return `DECYZJE AUTOPILOTA tej fazy (builder rozstrzygnal sprzecznosc zrodel planu wg hierarchii zrodel; operator potwierdzi wybor
albo go zmieni w smoke'u):
${decyzje.map((d) => `- ${d}`).join('\n')}
Wybor obowiazuje takze Ciebie. Checkbox "Test:", ktorego scenariusz builder dopasowal do wybranej opcji, zalicza test tej opcji:
nie dopisujesz testu pierwotnego scenariusza i nie przywracasz w kodzie tego, z czego builder zrezygnowal. Brak takiego testu
albo zachowania nie jest powodem statusu partial. Tresci pozycji w pliku zadan i w planie nie zmieniasz.
`
}

// Buildery jednej fali pracuja naraz: przy wspolnym `stryker.log` jednostka odczytala cudze „ok, 0 trafien” (Exam Platform, 30.12).
function plikStrykera(sciezka, faza, iu) {
  return plikBramek(sciezka, faza).replace('/tmp/bramki-', '/tmp/stryker-').replace(/\.json$/, `-${String(iu).replace(/[^A-Za-z0-9]+/g, '-')}`)
}

function domknieciePrompt(sciezka, faza, buildResults, baza, plikBramek, wczesniej = [], decyzje = []) {
  const podsumowanieIU = buildResults
    .map((b) => `- ${b.id}: ${b.status}${raportJednostki(b)}`)
    .join('\n')
  return `Jestes domknieciem fazy implementacji. Buildery skonczyly — zwaliduj i utrwal.

Folder zadania: ${sciezka}
Faza: ${faza}

Raporty builderow:
${podsumowanieIU || '(brak — w tym podejsciu zaden builder nie pracowal; walidujesz i domykasz stan repo od bazy fazy)'}
${wczesniej.length ? `Jednostki zapisane commitem w poprzednim, przerwanym podejsciu (kod jest juz w repo, checkboxy odhaczone): ${wczesniej.join(', ')}.\nWalidacja, bramki i dossier obejmuja cala faze od bazy.\n` : ''}${decyzjeBlok(decyzje)}
0. \`node .claude/scripts/bramki/bramki.mjs --posprzataj --baza ${baza}\` — usuwa kopie projektu po przerwanym Strykerze, zanim testy i typecheck wezma ja za kod.
1. System-Wide Test Check: typecheck bez nowych bledow,
   istniejace testy przechodza, nowe testy pokrywaja happy path + error case, checkboxy "Test:" napisane i przechodza,
   importy nie lamia modulow, build (krok build wg .claude/stack/walidacja.md) przechodzi. Komendy z package.json.
   Checkbox "Test:" tej fazy bez napisanego testu — napisz ten test przed zamknieciem fazy ("Test: [E2E]" pomijasz,
   patrz punkt 2). Istniejacy test, ktory sprawdza ten scenariusz, zalicza checkbox: podajesz jego plik i nazwe, nowego nie piszesz.
   Kazde sprawdzenie z odpowiedzia "nie" naprawiasz przed commitem.
   UWAGA: jesli ktorykolwiek builder raportowal dodanie zaleznosci — pierwszy bieg testow jest ZIMNY (procedura tla z bloku).
1a. BRAMKI MECHANICZNE (po punkcie 1, przed commitem — skrypt czyta drzewo robocze):
   \`node .claude/scripts/bramki/bramki.mjs --baza ${baza} --faza ${Number(faza) || 0} --popraw-format > ${plikBramek}\`, potem Read ${plikBramek}
   (Windows: Read dostaje sciezke z \`cygpath -m ${plikBramek}\`). Bramki moga trwac ponad 10 minut (sam Stryker do 15), wiec ida w tle
   wedlug reguly tla z bloku DLUGIE KOMENDY; plik czytasz dopiero po linii KONIEC KOD=<kod>.
   Kod 0 = bez porazek, 1 = sa porazki. Wynik (JSON w pliku): {bramka: {status, sekundy, trafienia: [{plik, linia, regula,
   opis}], powod?, ostrzezenia?, zastane?}}. Status: ok | porazka | brak | blad | pominieta.
   - porazka: napraw KAZDE trafienie w kodzie — regula i plik:linia mowia, co poprawic. Lista bramek jest kompletna:
     Nie uruchamiaj ESLint, tsc ani knipa osobno i nie szukaj innych uwag lintera. Nie wylaczasz reguly (eslint-disable,
     zmiana konfiguracji narzedzia) — poprawiasz kod. Trafienie bramki migracje albo migracjeSuma: przywroc plik
     (\`git checkout ${baza} -- <plik>\`), a zmiane schematu zapisz NOWA migracja.
   - Pliki fazy formatuje sam skrypt (--popraw-format), w kazdym przebiegu przed pozostalymi bramkami; zmienione pliki podaje w powod i commitujesz je z faza.
     Porazka bramki formatowanie = formater nie poradzil sobie z plikiem; przyczyna jest w polu opis. Dokumentow
     zadania ta bramka nie sprawdza i nie formatujesz ich sam: robi to archiwizacja.
   - Bramka akceptacja pilnuje testow akceptacyjnych i planu zatwierdzonych przez operatora (\`.claude/akceptacja.json\`).
     Regula akceptacja/zmieniony albo akceptacja/usuniety: przywroc plik (\`git checkout ${baza} -- <plik>\`) i napraw implementacje.
     Regula akceptacja/test: test akceptacyjny nie przechodzi, wiec poprawiasz kod fazy; pliku testu nie zmieniasz.
     Regula akceptacja/plan: przywroc tresc planu tak samo, a decyzje korygujaca plan zapisz w jego sekcji "Decyzje z realizacji".
     Gdy plik po przywroceniu dalej nie zgadza sie z manifestem, zmiana jest sprzed fazy: status=partial, w problem prosba do
     operatora o ponowne zatwierdzenie (\`node .claude/scripts/bramki/akceptacja.mjs zatwierdz\` w terminalu projektu).
   - Trafienie bramki polskieZnaki poprawiasz w tekście. Wyjątek: tekst, który plan zadania podaje dosłownie w tej pisowni, albo
     nazwa własna. Wtedy dopisujesz dokładny tekst do listy \`polskieZnakiWyjatki\` w \`.claude/projekt.json\`, commitujesz plik
     z fazą i zwracasz pozycję w \`decyzjeDomkniecia\`: plik i linia, tekst, powód wyjątku.
     Tak samo postepujesz z wartoscia, ktora czyta kod, baza, przegladarka albo inny system (trasa, kolumna, status w bazie,
     identyfikator, nazwa pliku): zmiana pisowni by ja zepsula, wiec zostaje bez zmian i idzie na liste.
     W \`decyzjeDomkniecia\` wymieniasz kazdy tekst dopisany do tej listy od bazy fazy (\`git diff ${baza} -- .claude/projekt.json\`,
     takze przez poprzednie, przerwane podejscie), ktorego nie ma w sekcji decyzji pliku ${sciezka}/known-issues.md.
   - Po naprawie uruchom bramki jeszcze raz ta sama komenda. Porazka w drugim przebiegu: status=partial, w problem nazwa bramki i trafienia.
   - blad: narzedzie padlo — powod do odchylen, narzedzia nie naprawiasz. brak: projekt nie ma tej kontroli, narzedzia nie
     instalujesz; powod trafia do pola bramki, a stamtad do podsumowania zadania. pominieta: nic nie robisz.
   - Pole bramki: dla kazdej bramki z PIERWSZEGO przebiegu {status, sekundy, trafienia: liczba trafien}, poNaprawie =
     status z drugiego przebiegu (null, gdy drugiego nie bylo); przy statusie brak albo blad
     w ktorymkolwiek przebiegu takze powod 1:1 z wyniku tego przebiegu.
   - ostrzezenia bramek eslint i knip oraz trafienia bramki stryker zostawiasz bez naprawy — review fazy dostaje
     je w dossier (punkt 6). Ostrzezenie knipa to kod uzywany tylko przez testy: moze czekac na dalsza faze, wiec go nie usuwasz.
   - ostrzezenia bramki stack to stan sprzed fazy (np. paczki z rozjazdem wersji, ktorych faza nie zmienila): nie naprawiasz
     ich i nie zmieniasz przez nie zaleznosci — przepisz je do odchylen z komenda naprawy dla operatora.
   - Kazde trafienie bramki testyUsuniete przepisz do pola testyUsuniete z uzasadnieniem: funkcja usunieta w tej fazie, nowa
     nazwa testu, test niefalsyfikowalny, test, ze usunieta rzecz nie wrocila (poza odmowa dostepu, sekretami i danymi osobowymi),
     test samego wygladu albo powtorka: "powtorka — zostaje <plik>: <nazwa testu>". Przy powtorce otwierasz test, ktory zostaje: ma
     sprawdzac te sama galaz i ten sam skutek, a Ty nie umiesz wskazac zmiany kodu, po ktorej padlby tylko usuniety test. Test bez
     takiego uzasadnienia przywroc. Bramka nie widzi usunietych wierszy tabel przypadkow: przejrzyj je w \`git diff\`.
   - Trafienie bramki kopie to funkcja fazy, ktora ma w projekcie druga funkcje o tej samej tresci. Bramka na razie tylko
     ostrzega: kodu przez nia nie zmieniasz. Kazde trafienie wpisz do \`## Dziennik\` (punkt 3) jako osobna linie
     "kopia: <plik>:<linia> — <opis>", chyba ze ta linia juz tam jest po przerwanym domknieciu: plik wyniku
     bramek znika, a operator z tych linii oceni, czy bramka ma blokowac.
   - Na koniec \`node .claude/scripts/bramki/bramki.mjs --dopisz-sume\` — dopisuje nowe migracje do supabase/migrations.sum
     (plik commitujesz razem z migracjami).
1b. AUDYT ERROR-HANDLINGU (przed commitem — hooki sesyjne nie widza zmian commitowanych przez workflow):
   przejrzyj git diff tej fazy pod katem: (a) console.log/console.error w kodzie PRODUKCYJNYM
   (testy i skrypty narzedziowe sa OK) — zamien na structured logging lub Sentry; (b) bloki catch
   bez sladu (zakaz pustych catch): nieoczekiwany blad — Sentry captureError/captureException albo re-throw; oczekiwana odmowa (walidacja, 4xx) — log bez zdarzenia Sentry.
   Znaleziska NAPRAW przed commitem, nie odnotowuj "do zrobienia". Zmieniles kod w tym punkcie: uruchom
   \`node .claude/scripts/bramki/formatowanie.mjs --pliki <zmienione pliki po przecinku>\` i testy tych plikow.
${BLOK_DLUGIE_KOMENDY}
2. Aktualizuj ${sciezka}/*-zadania.md: oznacz ukonczone checkboxy [x] (NIE ruszaj "Weryfikacja:" ANI zadnego
   checkboxa z markerem [E2E]/[Manual] — "Test: [E2E]" to URUCHOMIENIE flow przez testera review, nie jego
   napisanie; odznacza go scribe review po PASS testera E2E. Napisany seed *-seed.sql odhaczasz WYLACZNIE
   w checkboxie implementacyjnym "Stwórz (e2e seed):").
3. Aktualizuj ${sciezka}/*-kontekst.md: zmiany i decyzje tej fazy dopisz do sekcji \`## Dziennik\`
   (jedna sekcja, chronologicznie) plus "Ostatnia aktualizacja". Odchylenia i nastepne kroki builderow z listy raportow dopisz do \`## Dziennik\` (linia na IU), bo to jedyny zapis pracy, ktora builder zostawil poza jednostka. Pozycje \`doPodjecia\` przepisz do dziennika zadania pod jednostką, z dopiskiem „do podjęcia”. NIE zakladaj w tym pliku sekcji
   "Decyzje techniczne", "Kluczowe pliki", "Odroczone do implementacji" ani "Wzorce do nasladowania" —
   te tresci zyja w planie technicznym, a kopia w pliku kontekstu rozjezdza sie z nim. Decyzja korygujaca plan idzie
   do sekcji \`## Decyzje z realizacji\` planu technicznego w docs/plans/ (punkt 4), a w Dzienniku zostaje jedno zdanie i wskaznik.
4. Aktualizuj plan techniczny w docs/plans/: odznacz test scenarios / verification dla tej fazy. Decyzja korygujaca plan
   trafia WYLACZNIE do sekcji \`## Decyzje z realizacji\` na koncu planu (brak sekcji = utworz ja jako ostatnia), jedna linia
   na decyzje: \`- faza ${faza}, IU-x: <decyzja>\`. Poza ta sekcja w planie zmieniasz tylko stan checkboxow: przeglad spojnosci
   planu liczy odcisk tresci bez tej sekcji i bez checkboxow, wiec kazda inna zmiana zatrzyma kolejny run na bramce gotowosci.
5. Commit inkrementalny: feat/fix/refactor([nazwa]): [co i dlaczego]. Staguj tylko zmienione pliki (nie git add .).
   ${BLOK_STEMPLA}
6. DOSSIER FAZY (po commicie):
   \`node .claude/scripts/dossier/dossier.mjs --sciezka ${sciezka} --faza ${faza}${baza === 'HEAD' ? '' : ` --baza ${baza}`} --bramki ${plikBramek}\`
   Wynik (JSON na stdout) przepisz 1:1 do pola dossier. Kod wyjscia inny niz 0: dossier = null, stderr do odchylen —
   status fazy od tego nie zalezy.

Dzialaj autonomicznie. Zwroc obiekt zgodny ze schematem ExecuteResult
(status=completed tylko gdy walidacja PASS, zadna bramka nie konczy sie porazka i wszystkie IU completed).
Pole problem przy statusie innym niz completed czyta operator w raporcie zatrzymania: piszesz je po polsku, prostym jezykiem —
co nie przeszlo (nazwa walidacji albo bramki i trafienia), gdzie, i co operator moze z tym zrobic.`
}

// ── Orkiestracja ──────────────────────────────────────────────────────────

const sciezka = args && args.sciezka
const faza = args && args.faza
if (!sciezka || faza === undefined) {
  return { fazaNumer: -1, status: 'blocked', iu: [], problem: 'brak args {sciezka, faza}' }
}

phase('Plan IU')
const ukonczoneWczesniej = Array.isArray(args.iuUkonczone) ? args.iuUkonczone.filter((id) => typeof id === 'string' && id) : []
const plan = await agent(plannerPrompt(sciezka, faza, ukonczoneWczesniej), { schema: IU_PLAN, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: `planner:faza-${faza}` })

// Null-guard: planner zabity/blad -> kontrolowany blocked zamiast TypeError (ktory wykoleilby caly autopilot).
if (!plan) {
  return { fazaNumer: faza, status: 'blocked', iu: [], commity: [], testy: 'n/a', odchylenia: [], problem: 'planner zwrocil null (agent padl lub zostal pominiety)', brakOdpowiedzi: true }
}

// Baza ze stanu zadania (args.baza) wygrywa z HEAD-em plannera: execute przerwany po commicie fazy (porazka bramki domkniecia)
// wznawia sie z HEAD-em juz PO zmianach fazy, wiec bramki i dossier liczone od niego nie widzialyby jej diffu (pilot Nawykometr, run 2).
const bazaZeStanu = /^[0-9a-f]{7,40}$/.test((args && args.baza) || '') ? args.baza : null
if (bazaZeStanu) plan.baza = bazaZeStanu

plan.iu = plan.poza ? [] : bezUkonczonych(plan.iu, ukonczoneWczesniej)

// Planner bez pracy. Bez bazy w stanie faza byla domknieta wczesniej — nic do zrobienia. Z baza w stanie poprzednie podejscie
// przerwalo sie po czesci pracy (porazka bramki domkniecia po commicie, jednostki zapisane domknieciem czesciowym): domkniecie
// biegnie jeszcze raz na stanie repo, zeby bramka, ktora zatrzymala faze, przeszla przed review (punkt 34).
if (plan.iu.length === 0 && !bazaZeStanu) {
  return { fazaNumer: faza, status: 'completed', iu: [], commity: [], testy: 'brak', odchylenia: [], problem: null, baza: null }
}

phase('Build')
// BLOKI doklejane deterministycznie w JS — kazdy builder dostaje prawa srodowiska niezaleznie od plannera.
// Notatki miedzy jednostkami (punkt 5 listy wdrozen): `doreczenia` = klucz jednostki -> notatki doklejone do jej polecenia.
const notatkiFazy = []
const doreczenia = new Map()
const promptIU = (iu, fala, pozniejsze, pierwszy) => `${iu.prompt}\n${blokFali(iu, fala)}${pierwszy ? blokPonowienia(pierwszy) : ''}${blokOtrzymanychNotatek(doreczenia.get(kluczIu(iu.id)) || [])}${BLOK_DLUGIE_KOMENDY}${blokTestowJednostki(iu, bazaFazy(plan), plikStrykera(sciezka, faza, iu.id))}${blokDlaKolejnych(pozniejsze)}${BLOK_HIERARCHIA_ZRODEL}${BLOK_PYTANIE_BLOKERA}`
const buduj = (iu, fala, pozniejsze, pierwszy = null) => agent(promptIU(iu, fala, pozniejsze, pierwszy), { schema: BUILD_RESULT, agentType: iu.agentType, effort: 'high', label: `build:${iu.id}${pierwszy ? ':po-fali' : ''}`, phase: 'Build' })
const fale = faleBudowania(plan)
if (fale.length) log(`Fale budowania: ${fale.map((fala) => fala.map((iu) => iu.id).join(' + ')).join(' | ')}`)
const builds = []
const ponowione = []
for (const [nr, fala] of fale.entries()) {
  const pozniejsze = fale.slice(nr + 1).flat()
  // Jednostki fali rownolegle (bariera, czekamy na komplet); fala z jedna jednostka bez parallel().
  const wyniki = fala.length === 1 ? [await buduj(fala[0], fala, pozniejsze)] : await parallel(fala.map((iu) => () => buduj(iu, fala, pozniejsze)))
  // Jednostki zatrzymane na pliku sasiada ida jeszcze raz, po jednej: fala juz nie pracuje.
  for (const iu of jednostkiPoKolizji(fala, wyniki)) {
    const i = fala.indexOf(iu)
    log(`${iu.id}: potrzebny plik innej jednostki fali (${wyniki[i].kolizjaPlikow.join(', ')}) — ponawiam sama po fali`)
    ponowione.push(iu.id)
    wyniki[i] = wynikPonowienia(wyniki[i], await buduj(iu, [iu], pozniejsze, wyniki[i]))
  }
  builds.push(...wyniki)
  // null (builder zabity/blad) traktuj jak blocked — kolejne fale moga zalezec od tej
  if (wyniki.some((r) => !r || r.status === 'blocked')) break
  const adresaci = new Set(pozniejsze.map((j) => kluczIu(j.id)))
  for (const n of notatkiZWynikow(wyniki)) {
    notatkiFazy.push(n)
    if (adresaci.has(n.dla)) doreczenia.set(n.dla, [...(doreczenia.get(n.dla) || []), n])
  }
}

const notatki = rozliczNotatki(notatkiFazy, doreczenia, builds.filter(Boolean))
if (notatkiFazy.length) log(`Notatki miedzy jednostkami: ${notatki.doreczone.length} doreczonych i zamknietych, ${notatki.zwrocone.length} wraca do uwag builderow`)
const buildResults = zeZwroconymiNotatkami(builds.filter(Boolean), notatki.zwrocone)
// Najpierw blocked (niesie pytanie blokera), potem guard kompletnosci. Kolizja, ktorej nie dalo sie ponowic, bo sasiad padl bez wyniku,
// nie jest pytaniem do operatora: idzie do guarda, a ten do wznowienia.
const zablokowane = buildResults.filter((b) => b.status === 'blocked')
const zablokowany = zablokowane.find((b) => !(b.kolizjaPlikow || []).length) || (builds.includes(null) ? undefined : zablokowane[0])
// Domkniecie czesciowe (punkt 34): jednostki ukonczone ida do commita po walidacji, pliki nieukonczonej do schowka gita.
async function zapiszUkonczone() {
  const czesc = planCzesciowegoDomkniecia(plan, buildResults, ponowione)
  if (!czesc.mozna) return { czesc, czesciowe: null }
  phase('Domkniecie')
  const czesciowe = await agent(domkniecieCzesciowePrompt(sciezka, faza, czesc, bazaFazy(plan)), { schema: CZESCIOWE_RESULT, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: `domkniecie-czesciowe:faza-${faza}` })
  return { czesc, czesciowe }
}
// Uwagi jednostek ukonczonych dla przerwanego execute; pierwszy wolny numer uwagi w fazie podaje autopilot.
const uwagiUkonczonych = poleUwag(buildResults, faza, true, args.uwagaOdNumeru)
// Decyzje autopilota z builderow (HIERARCHIA ZRODEL) liczone w JS; autopilot zapisuje je w known-issues jak decyzje fixa. Takze
// przy zatrzymaniu: jednostki ukonczone przed blokerem zapisuje domkniecie czesciowe. Builder zablokowany nie daje decyzji
// (jego pliki ida do schowka gita).
const decyzjeAutopilota = decyzjeBuilderow(buildResults, false)
const decyzjeUkonczonych = decyzjeBuilderow(buildResults, true)

if (zablokowany) {
  const { czesc, czesciowe } = await zapiszUkonczone()
  return wynikPrzerwanego({
    fazaNumer: faza,
    decyzjeAutopilota: decyzjeUkonczonych,
    ...uwagiUkonczonych,
    status: 'blocked',
    iu: buildResults.map((b) => ({ id: b.id, status: b.status })),
    problem: zablokowany.pytanie || `IU ${zablokowany.id} zablokowany`,
  }, plan, ukonczoneWczesniej, czesc, czesciowe)
}
// Guard: builder zabity przez runtime znika jako null — IU nie moze zniknac bezslednie.
if (buildResults.length !== plan.iu.length) {
  const zwrocone = new Map(buildResults.map((b) => [b.id, b.status]))
  const brakujace = plan.iu.filter((iu) => !zwrocone.has(iu.id)).map((iu) => iu.id)
  const { czesc, czesciowe } = await zapiszUkonczone()
  return wynikPrzerwanego({
    fazaNumer: faza,
    decyzjeAutopilota: decyzjeUkonczonych,
    ...uwagiUkonczonych,
    status: 'partial',
    iu: plan.iu.map((iu) => ({ id: iu.id, nazwa: iu.nazwa, status: zwrocone.get(iu.id) || 'brak wyniku (kill/blad)' })),
    problem: `builder(y) bez wyniku: ${brakujace.join(', ')} — IU niewykonane lub niezweryfikowane`,
    brakOdpowiedzi: true,
  }, plan, ukonczoneWczesniej, czesc, czesciowe)
}

phase('Domkniecie')
const uwagiExecute = poleUwag(buildResults, faza, false, args.uwagaOdNumeru)
const wynik = await agent(domknieciePrompt(sciezka, faza, buildResults, bazaFazy(plan), plikBramek(sciezka, faza), ukonczoneWczesniej, decyzjeAutopilota) + punktZapisuStanu(sciezka, faza, bazaFazy(plan), args.stanPoExecute, uwagiExecute), { schema: EXECUTE_RESULT, agentType: 'klasa-orkiestracyjny', effort: 'medium', label: `domkniecie:faza-${faza}` })
// Baza fazy z JS (P7): autopilot utrwala ja w stanie i podaje review-wf jako args.baza.
const bazaWyniku = bazaFazy(plan) === 'HEAD' ? null : bazaFazy(plan)
return wynikDomkniecia(wynik, faza, buildResults, bazaWyniku, decyzjeAutopilota, uwagiExecute)
