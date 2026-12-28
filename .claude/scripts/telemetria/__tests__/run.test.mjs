// Test rekordu `run` (It. 1, krok 2): status z pliku harnessu, run przerwany razem z sesja, kategoria STOP-u.
// Zrodlo statusu: przeglad D5 §8 pkt 1 (plik harnessu 156/156 runow); przerwany: mini-run (f) + decyzja O6.

import test from 'node:test'
import assert from 'node:assert/strict'

import { PROG_CISZY_MS, kategoriaStopu, manualRazem, niestabilneTesty, rekordOgrodu, rekordPorzadkow, rekordRunu, statusBezHarnessu, statusRunu } from '../run.mjs'

test('status z pliku harnessu: completed + wynik OK/STOP, killed, failed', () => {
  assert.deepEqual(statusRunu({ status: 'completed', result: { status: 'OK' } }), { status: 'OK', powod: null })
  assert.deepEqual(statusRunu({ status: 'completed', result: { status: 'STOP', powod: 'walidacja koncowa FAIL' } }), {
    status: 'STOP', powod: 'walidacja koncowa FAIL',
  })
  assert.deepEqual(statusRunu({ status: 'killed' }), { status: 'KILLED', powod: null })
  assert.deepEqual(statusRunu({ status: 'failed', error: 'boom' }), { status: 'FAILED', powod: 'boom' })
})

test('dev-pr: GOTOWY-DO-DECYZJI to udany run, BLAD to STOP', () => {
  assert.equal(statusRunu({ status: 'completed', result: { status: 'GOTOWY-DO-DECYZJI' } }).status, 'OK')
  assert.equal(statusRunu({ status: 'completed', result: { status: 'BLAD', powod: 'Nieznany etap' } }).status, 'STOP')
})

test('dev-pr: KONFLIKT rebase\'u czesci PR to STOP z powodem (czeka na operatora)', () => {
  assert.deepEqual(statusRunu({ status: 'completed', result: { status: 'KONFLIKT', powod: 'CONFLICT (content): docs/learned-patterns.md' } }),
    { status: 'STOP', powod: 'CONFLICT (content): docs/learned-patterns.md' })
})

test('brak pliku harnessu: run prowadzony przez zywa sesje = w toku (pomijamy)', () => {
  assert.equal(statusBezHarnessu({ wTokuWSesji: true, ostatniaAktywnoscMs: 0, terazMs: PROG_CISZY_MS * 10 }), null)
})

test('brak pliku harnessu i cisza ponad prog = KILLED „sesja zakonczona”', () => {
  assert.deepEqual(statusBezHarnessu({ wTokuWSesji: false, ostatniaAktywnoscMs: 0, terazMs: PROG_CISZY_MS + 1 }), {
    status: 'KILLED', powod: 'sesja zakonczona',
  })
})

test('brak pliku harnessu, ale swieza aktywnosc = moze biec w innej sesji (pomijamy)', () => {
  assert.equal(statusBezHarnessu({ wTokuWSesji: false, ostatniaAktywnoscMs: 0, terazMs: PROG_CISZY_MS - 1 }), null)
})

test('prog ciszy ma zapas nad najdluzszym agentem w historii (6 016 s)', () => {
  assert.ok(PROG_CISZY_MS > 6016 * 1000 * 1.5)
})

test('kategoria STOP-u z powodu — prawdziwe komunikaty autopilota', () => {
  assert.equal(kategoriaStopu('niezacommitowane zmiany — zacommituj/stash przed autopilotem'), 'czystosc')
  assert.equal(kategoriaStopu('Faza 1: scribe padl 2x — findingi zweryfikowane'), 'scribe')
  assert.equal(kategoriaStopu('Faza 1: kod NIE jest sprawdzony — 8 z 8 reviewerow nie oddalo wyniku mimo ponowienia (security)'), 'reviewerzy')
  assert.equal(kategoriaStopu('Faza 5: niezalezna weryfikacja wykryla 1x P1 NADAL otwarte po fixie'), 'P1')
  assert.equal(kategoriaStopu('Faza 1: 1x P1 nierozwiazane po fixie — wymagana reczna interwencja'), 'P1')
  assert.equal(kategoriaStopu('Faza 2: walidacja fixa FAIL — wymagana reczna interwencja'), 'fix-FAIL')
  assert.equal(kategoriaStopu('Srodowisko E2E nie gotowe, a .env.e2e istnieje'), 'E2E-srodowisko')
  assert.equal(kategoriaStopu('Faza 6: scenariusz E2E padl na BLOKERZE SRODOWISKA (dev-server)'), 'E2E-srodowisko')
  assert.equal(kategoriaStopu('execute fazy 5 zwrocil "partial": IU-8'), 'execute')
  assert.equal(kategoriaStopu('walidacja koncowa FAIL'), 'walidacja')
  assert.equal(kategoriaStopu('execute fazy 4 zwrocil "partial": checkbox Test: [Unit] ... flow E2E'), 'execute')
  assert.equal(kategoriaStopu('Drzewo robocze nie jest czyste: `git status --short` pokazuje zmodyfikowany plik'), 'czystosc')
  // 02.11: dashboard czesc 2 i vibersi poczta-monitoring-limitow — dotad „inne”.
  assert.equal(kategoriaStopu('Galaz feature/x-cz2 utworzona z 533a9a0. Rebase przerwal sie przy `git rebase --onto origin/main b294156`: "CONFLICT (content): Merge conflict in frontend/src/test/mocks/handlers.ts", "error: could not apply be3f177... refactor(x): bez profilu"'), 'konflikt-rebase')
  assert.equal(kategoriaStopu('brak pliku docs/decisions/<data>-poczta.md na main — PR zadania niezmergowany'), 'claude-md')
  assert.equal(kategoriaStopu('krok CLAUDE.md wymaga galezi main z czystym drzewem'), 'claude-md')
  assert.equal(kategoriaStopu('Warunek 3 niespełniony: brak katalogu zadania'), 'bramka-wejscia')
  assert.equal(kategoriaStopu('Warunek 3 niespelniony: w biezacym drzewie roboczym NIE MA katalogu zadania'), 'bramka-wejscia')
  assert.equal(kategoriaStopu('Warunek 2 niespelniony: drzewo robocze nie jest czyste.'), 'czystosc')
  assert.equal(
    kategoriaStopu('execute fazy 2 zwrocil "blocked": klucz. UWAGA: poza katalogiem zadania zostaly niezacommitowane zmiany (a.ts)'),
    'execute', 'dopisek stopRun o brudnym drzewie nie jest przyczyna STOP-u',
  )
  // Dashboard E6: planowana pauza przed faza 3 (czesc na produkcje) trafila do „E2E-srodowisko” przez dopisek stopRun.
  const pauza = 'Faza 3: nieodhaczony bloker operatora w checkliscie przygotowania — PR fazy 1–2 scalony, migracja na produkcji, .env.e2e bez zmian'
  const serwerDziala = ' UWAGA: srodowisko E2E dziala dalej (serwer aplikacji uruchomiony przez pipeline, plik env klienta) — swiezy run je przejmie.'
  assert.equal(kategoriaStopu(`${pauza}${serwerDziala}`), 'bloker-operatora')
  assert.equal(kategoriaStopu(`cos nowego UWAGA: poza katalogiem zadania zostaly niezacommitowane zmiany (a.ts)${serwerDziala}`), 'inne', 'oba dopiski to skutek')
  assert.equal(kategoriaStopu(`Srodowisko E2E nie gotowe, a .env.e2e istnieje${serwerDziala}`), 'E2E-srodowisko', 'prawdziwa awaria srodowiska zostaje')
  assert.equal(kategoriaStopu('start: doctor — WYNIK: BRAK obowiązkowych: gh'), 'start', 'bramka wejscia autopilota (P4)')
  assert.equal(kategoriaStopu('start: srodowisko E2E — zadanie ma 2 scenariuszy [E2E], a repo nie ma .env.e2e'), 'E2E-srodowisko', 'STOP srodowiska na starcie (P14)')
  assert.equal(kategoriaStopu('start: agent e2e:start zwrocil null 2x — wynik sprawdzenia srodowiska nieznany'), 'start', 'null agenta = infrastruktura')
  assert.equal(kategoriaStopu('start: testy na starcie galezi czerwone (abc1234): src/a.test.ts'), 'start')
  assert.equal(kategoriaStopu('niezacommitowane zmiany poza katalogiem zadania: src/a.ts'), 'czystosc')
  assert.equal(kategoriaStopu('cos nowego'), 'inne')
  assert.equal(kategoriaStopu(null), null)
})

const AGENCI = [
  { id: 'a1', koszt_jedn: 100, tury: 2, in: 1, cache_w: 10, cache_r: 20, out: 3, start: '2026-09-23T10:00:00.000Z', koniec: '2026-09-23T10:01:00.000Z' },
  { id: 'a2', koszt_jedn: 50, tury: 1, in: 1, cache_w: 5, cache_r: 0, out: 1, start: '2026-09-23T10:02:00.000Z', koniec: '2026-09-23T10:03:00.000Z' },
]

test('rekord run autopilota: zadanie i liczba faz z bootstrapu, koszt z agentow, kategoria STOP', () => {
  const r = rekordRunu({
    harness: { workflowName: 'dev-autopilot-wf', durationMs: 180000, args: '@docs/active/zadanie-x', result: { status: 'STOP', powod: 'walidacja koncowa FAIL', raporty: [{ faza: 1 }] } },
    status: { status: 'STOP', powod: 'walidacja koncowa FAIL' },
    agenci: AGENCI,
    bootstrap: { nazwaZadania: 'zadanie-x', fazy: [{ numer: 1 }, { numer: 2 }] },
  })
  assert.equal(r.typ, 'run')
  assert.equal(r.workflow, 'dev-autopilot')
  assert.equal(r.zadanie, 'zadanie-x')
  assert.equal(r.status, 'STOP')
  assert.equal(r.stop_kategoria, 'walidacja')
  assert.equal(r.fazyZadania, 2)
  assert.equal(r.fazyUkonczone, 1)
  assert.deepEqual(r.koszt, { agentow: 2, tur: 3, in: 2, cache_w: 15, cache_r: 20, out: 4, jedn: 150 })
  assert.equal(r.sekundy, 180)
  assert.equal(r.start, '2026-09-23T10:00:00.000Z', 'start runu = najwczesniejszy agent, gdy harness nie ma startTime')
})

test('fazy ukonczone z wyniku autopilota (stan zadania, P4) maja pierwszenstwo przed liczba raportow tego runu', () => {
  const r = rekordRunu({
    harness: { workflowName: 'dev-autopilot-wf', result: { status: 'OK', fazyUkonczone: 3, fazyWRunie: 1, raporty: [{ faza: 3 }] } },
    status: { status: 'OK', powod: null }, agenci: [], bootstrap: { nazwaZadania: 'z', fazy: [{}, {}, {}] },
  })
  assert.equal(r.fazyUkonczone, 3, 'wpis "OK, 1 z 3" wygladal na porazke (przeglad runow 19.09, W6)')
})

test('walidacja koncowa z wyniku autopilota: obiekt walidacji → PASS/FAIL, inaczej null', () => {
  /** @param {unknown} walidacja */
  const walidacjaRunu = (walidacja) => rekordRunu({
    harness: { workflowName: 'dev-autopilot-wf', result: { status: 'OK', walidacja } },
    status: { status: 'OK', powod: null }, agenci: [], bootstrap: null,
  }).walidacja
  // Ksztalt z prawdziwego pliku harnessu (wf_031f0eae-204): pelny obiekt walidacji koncowej
  assert.equal(walidacjaRunu({ wynik: 'PASS', typecheck: 'PASS', lint: 'SKIPPED', testy: 'PASS. ...', bledy: [] }), 'PASS')
  assert.equal(walidacjaRunu({ wynik: 'FAIL', bledy: ['typecheck'] }), 'FAIL')
  assert.equal(walidacjaRunu('PASS'), 'PASS', 'stary agent telemetrii zapisywal sam wynik')
  assert.equal(walidacjaRunu('done w poprzednim runie'), null, 'wynik nieznany w tym runie')
  assert.equal(walidacjaRunu(undefined), null)
})

test('rekord run bez harnessu (KILLED): zadanie z argumentow niedostepne, sekundy z agentow', () => {
  const r = rekordRunu({ harness: null, status: { status: 'KILLED', powod: 'sesja zakonczona' }, agenci: AGENCI, bootstrap: null })
  assert.equal(r.workflow, null)
  assert.equal(r.zadanie, null)
  assert.equal(r.sekundy, 180)
  assert.equal(r.start, '2026-09-23T10:00:00.000Z')
})

test('rekord run ma klucze pol z producentem w pozniejszych iteracjach (null)', () => {
  const r = rekordRunu({ harness: null, status: { status: 'KILLED', powod: null }, agenci: [], bootstrap: null })
  const pola = new Map(Object.entries(r))
  for (const k of ['manual_razem', 'profil_stacku', 'smoke', 'pr', 'ogrod', 'szablon', 'niestabilne_testy', 'porzadki']) assert.ok(pola.has(k), k)
})

test('run.pr z etapu zbierz dev-pr: klasy uwag, wagi, liczba plikow PR', () => {
  const r = rekordRunu({
    harness: {
      workflowName: 'dev-pr-wf', args: { zadanie: 'z1', etap: 'zbierz', tura: 2 },
      result: {
        status: 'OK', etap: 'zbierz', tura: 2, plikiPr: 40, prNumer: 17, headRefOid: 'abc1234',
        watki: [
          { id: 'PRRT_1', plik: 'a.ts:1', klasa: 'napraw', klasaBledu: 'sciezka-bledu', os: 'correctness', waga: 'P2' },
          { id: 'PRRT_2', plik: 'b.ts:2', klasa: 'odrzuc', klasaBledu: 'preferencja-bota', os: 'brak', waga: '0' },
          { id: 'PRRT_3', plik: 'c.ts:3', klasa: 'napraw', klasaBledu: 'bramka-czarna-lista', os: 'security', waga: 'P1' },
        ],
      },
    },
    status: { status: 'OK', powod: null }, agenci: [], bootstrap: null,
  })
  assert.deepEqual(r.pr, {
    // head: czubek PR z chwili zbierania — na nim skan liczy blame linii watku (ucieczki, E5-20); ucieczka dopisuje skan.
    numer: 17, tura: 2, pliki: 40, czesc: null, head: 'abc1234', uwagi_razem: 3, p1: 1, p2: 1, p3: 0, koszyk: null, rekomendacja: null,
    klasy: [
      { id: 'PRRT_1', klasa: 'sciezka-bledu', severity: 'P2', plik: 'a.ts:1', os: 'correctness', decyzja: 'napraw', ma_regule: null, ucieczka: null },
      { id: 'PRRT_2', klasa: 'preferencja-bota', severity: '0', plik: 'b.ts:2', os: 'brak', decyzja: 'odrzuc', ma_regule: null, ucieczka: null },
      { id: 'PRRT_3', klasa: 'bramka-czarna-lista', severity: 'P1', plik: 'c.ts:3', os: 'security', decyzja: 'napraw', ma_regule: null, ucieczka: null },
    ],
  })
})

// Petla `tury` (analiza autopilota 2026-12, punkt 3): jeden run niesie watki wszystkich tur; watek z wczesniejszej tury ma wlasny czubek.
test('run.pr z etapu tury dev-pr: watki wszystkich tur, czubek watku z tokenu pierwszego zebrania', () => {
  const czubek = 'b'.repeat(40)
  const r = rekordRunu({
    harness: {
      workflowName: 'dev-pr-wf', args: { zadanie: 'z1', etap: 'tury' },
      result: {
        status: 'OK', etap: 'tury', tura: 2, plikiPr: 40, prNumer: 17, headRefOid: czubek, rekomendacja: 'MERGUJ',
        watki: [
          { id: 'PRRT_1', plik: 'a.ts:1', klasa: 'napraw', klasaBledu: 'sciezka-bledu', os: 'correctness', waga: 'P2', token: 'tura-1@aaaaaaaaaaaa' },
          { id: 'PRRT_2', plik: 'b.ts:2', klasa: 'napraw', klasaBledu: 'seed-e2e', os: 'e2e', waga: 'P3', token: 'tura-2@bbbbbbbbbbbb' },
        ],
      },
    },
    status: { status: 'OK', powod: null }, agenci: [], bootstrap: null,
  })
  assert.deepEqual([r.pr?.numer, r.pr?.tura, r.pr?.pliki, r.pr?.head, r.pr?.uwagi_razem, r.pr?.rekomendacja], [17, 2, 40, czubek, 2, 'MERGUJ'])
  assert.deepEqual(r.pr?.klasy.map((k) => [k.id, 'head' in k ? k.head : undefined]), [['PRRT_1', 'aaaaaaaaaaaa'], ['PRRT_2', undefined]])
  // Inne etapy dev-pr nie daja rekordu PR.
  const merge = rekordRunu({ harness: { workflowName: 'dev-pr-wf', args: { zadanie: 'z1', etap: 'merge' }, result: { status: 'GOTOWY-DO-MERGE', etap: 'merge' } }, status: { status: 'OK', powod: null }, agenci: [], bootstrap: null })
  assert.equal(merge.pr, null)
})

// P20 S2: dwa PR jednego zadania (vibersi etap 3: PR #3 cz. 1, PR #4 cz. 2) — rekord niesie numer czesci z etapu zbierz.
test('run.pr.czesc z wyniku etapu zbierz (PR wieloczesciowy); bez pola = null', () => {
  const zbierz = (/** @type {Record<string, unknown>} */ wynik) => rekordRunu({
    harness: { workflowName: 'dev-pr-wf', result: { status: 'OK', etap: 'zbierz', tura: 1, prNumer: 4, watki: [], ...wynik } },
    status: { status: 'OK', powod: null }, agenci: [], bootstrap: null,
  }).pr
  assert.equal(zbierz({ czesc: 2 })?.czesc, 2)
  assert.equal(zbierz({ czesc: null })?.czesc, null)
  assert.equal(zbierz({})?.czesc, null)
})

test('run.pr.head: headRefOid z wyniku zbierz; run sprzed pola — prefiks SHA z tokenu tury; bez obu null', () => {
  const zbierz = (/** @type {Record<string, unknown>} */ wynik) => rekordRunu({
    harness: { workflowName: 'dev-pr-wf', result: { status: 'OK', etap: 'zbierz', tura: 1, watki: [], ...wynik } },
    status: { status: 'OK', powod: null }, agenci: [], bootstrap: null,
  }).pr?.head
  assert.equal(zbierz({ headRefOid: 'abc123def4567890', token: 'tura-1@abc123def456' }), 'abc123def4567890')
  assert.equal(zbierz({ token: 'tura-2@abc123def456' }), 'abc123def456')
  assert.equal(zbierz({ token: 'tura-2@' }), null)
  assert.equal(zbierz({ token: 'tura-2@abc; rm -rf' }), null, 'tylko hex — wartosc idzie do gita')
  assert.equal(zbierz({ headRefOid: '--output=/tmp/aaaaaaa' }), null, 'opcja gita z hex na koncu')
  assert.equal(zbierz({ headRefOid: 'abc1234 --all' }), null)
  assert.equal(zbierz({ headRefOid: 'abc12' }), null, 'krotszy niz 7 znakow')
  assert.equal(zbierz({ headRefOid: 'a'.repeat(41) }), null)
  assert.equal(zbierz({}), null)
})

test('run.pr.klasy[].ma_regule (P10): klasa uwagi ma regule w wiedzy projektu; bez odczytu wiedzy = null', () => {
  const r = rekordRunu({
    harness: {
      workflowName: 'dev-pr-wf',
      result: { status: 'OK', etap: 'zbierz', watki: [{ id: 'A', klasaBledu: 'sciezka-bledu' }, { id: 'B', klasaBledu: 'a11y' }, { id: 'C' }] },
    },
    status: { status: 'OK', powod: null }, agenci: [], bootstrap: null, klasyZRegula: new Set(['sciezka-bledu']),
  })
  assert.deepEqual(r.pr?.klasy.map((k) => k.ma_regule), [true, false, null])
})

test('run.pr.rekomendacja z wyniku etapu zbierz (P5) — wartosc liczona w JS dev-pr-wf, przepisana 1:1', () => {
  const r = rekordRunu({
    harness: { workflowName: 'dev-pr-wf', result: { status: 'OK', etap: 'zbierz', tura: 1, rekomendacja: 'KOLEJNA TURA — 2 watkow do naprawy (tura 1 z 3)', watki: [] } },
    status: { status: 'OK', powod: null }, agenci: [], bootstrap: null,
  })
  assert.equal(r.pr?.rekomendacja, 'KOLEJNA TURA — 2 watkow do naprawy (tura 1 z 3)')
})

test('run.pr tylko dla etapu zbierz — start, napraw, merge i autopilot maja pr = null', () => {
  const r = rekordRunu({ harness: { workflowName: 'dev-pr-wf', result: { status: 'OK', etap: 'napraw' } }, status: { status: 'OK', powod: null }, agenci: [], bootstrap: null })
  assert.equal(r.pr, null)
})

test('manual_razem (P14): suma e2eManual z faz; run sprzed P14 bez pola = null', () => {
  assert.equal(manualRazem([{ przebieg: { e2eManual: 2 } }, { przebieg: { e2eManual: 0 } }, { przebieg: null }]), 2)
  assert.equal(manualRazem([{ przebieg: { e2eSkip: 1 } }]), null)
  assert.equal(manualRazem(null), null)
})

test('ogrod (P15): rekord z wyniku autopilota — pola znane z typami; blad pomiaru; run sprzed P15 = null', () => {
  const liczby = { wyciszenia: 2, any: 4, rzutowania: 0, komentarze: 1, pusty_catch: 0 }
  const ogrod = {
    status: 'ok', commit: 'abc1234', plikow: 120, liczby, przyrost: { ...liczby, any: -1 }, zrodlo: 'telemetria', powod: 'bez oceny', nowe: 1,
    ocena: false, bez_oceny: 3, propozycje: 0, szczeble: { regula_lint: 0, zadanie_sprzatajace: 0, zostawic: 0 }, smiec: 'x',
  }
  const { smiec, ...oczekiwane } = ogrod
  assert.equal(smiec, 'x')
  assert.deepEqual(rekordOgrodu(ogrod), oczekiwane, 'pola spoza kontraktu nie wchodza do telemetrii')
  assert.equal(rekordOgrodu({ ...ogrod, liczby: { any: 1 } })?.liczby, null, 'niekomplet liczb = null (skrypt nie wezmie go za punkt odniesienia)')
  assert.equal(rekordOgrodu({ ...ogrod, ocena: 'tak' })?.ocena, false)
  assert.equal(rekordOgrodu({ ...ogrod, zrodlo: 'inne' })?.zrodlo, null)
  assert.deepEqual(rekordOgrodu({ status: 'blad', powod: 'agent pomiaru zwrocil null' }), { status: 'blad', powod: 'agent pomiaru zwrocil null' })
  assert.equal(rekordOgrodu(undefined), null)
  const run = rekordRunu({ harness: { status: 'completed', workflowName: 'dev-autopilot-wf', result: { status: 'OK', ogrod } }, status: { status: 'OK', powod: null }, agenci: [], bootstrap: null })
  assert.equal(run.ogrod?.bez_oceny, 3)
})

test('porzadki (paczka 8): liczby z wyniku autopilota, pola spoza kontraktu odpadaja; run sprzed zmiany = null', () => {
  const porzadki = { status: 'ok', pozycje: 5, zrobione: 2, zostawione: 1, doDecyzji: 1, cofniete: 1, pozaLimitem: 0, linie: { dodane: 3, usuniete: 40 }, powod: null, smiec: 1 }
  const run = rekordRunu({ harness: { status: 'completed', workflowName: 'dev-autopilot-wf', result: { status: 'OK', porzadki } }, status: { status: 'OK', powod: null }, agenci: [], bootstrap: null })
  assert.deepEqual(run.porzadki, { status: 'ok', pozycje: 5, zrobione: 2, zostawione: 1, doDecyzji: 1, cofniete: 1, pozaLimitem: 0, linie_usuniete: 40, linie_dodane: 3 })
  assert.equal(rekordPorzadkow({ status: 'blad', linie: null })?.linie_usuniete, null)
  assert.equal(rekordPorzadkow(null), null)
})

test('niestabilne_testy (punkt 8): lista plikow z wyniku autopilota, takze przy STOP-ie; bez powtorzen i smieci; brak pola = null', () => {
  assert.deepEqual(niestabilneTesty(['src/a.test.ts', 'src/a.test.ts', '', 3, null, 'src/b.test.ts']), ['src/a.test.ts', 'src/b.test.ts'])
  assert.deepEqual(niestabilneTesty([]), [])
  assert.equal(niestabilneTesty(undefined), null)
  assert.equal(niestabilneTesty('src/a.test.ts'), null)
  const run = rekordRunu({
    harness: { status: 'completed', workflowName: 'dev-autopilot-wf', result: { status: 'STOP', powod: 'walidacja koncowa FAIL', niestabilneTesty: ['src/a.test.ts'] } },
    status: { status: 'STOP', powod: 'walidacja koncowa FAIL' }, agenci: [], bootstrap: null,
  })
  assert.deepEqual(run.niestabilne_testy, ['src/a.test.ts'])
})
