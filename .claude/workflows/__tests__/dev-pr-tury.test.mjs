// Etap `tury` dev-pr-wf (analiza autopilota 2026-12, punkt 3): petla trybu autonomicznego w jednym wywolaniu workflowu.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/dev-pr-tury.test.mjs
//
// DLACZEGO: w telemetrii 9.10–20.12 sesja glowna /dev-pr kosztowala 110 M jedn. przy 62 M workflowu. Sesja wolala osobno
// czekanie na bota, `zbierz` i `napraw` (58 tur p50), a rozmowa rosla ze 106 do 260 tys. tokenow i po kazdym czekaniu liczyla sie
// od nowa. Workflow biegnie tu w calosci na atrapach agentow: test widzi kolejnosc agentow i wynik, ktory dostaje sesja.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { uruchomWorkflow } from './atrapy-workflowow.mjs'

const ZRODLO = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../dev-pr-wf.js'), 'utf8')
const CZUBEK_1 = 'a'.repeat(40)
const CZUBEK_2 = 'b'.repeat(40)

/** @param {string} stan @param {Record<string, unknown>} [pola] */
const czekanie = (stan, pola = {}) => ({ wynik: JSON.stringify({ stan, powod: `status CodeRabbit ${stan}`, sha: CZUBEK_1, minuty: 3, pr: 4, ...(stan === 'gotowa' ? { recenzja: 'jest' } : {}), ...pola }), wywolan: 1 })

/** @param {{ tury?: number, otwarte?: number, czekanieNaBota?: unknown }} [p] */
const stanPr = ({ tury = 0, otwarte = 0, czekanieNaBota = null } = {}) => JSON.stringify({
  pr: 4, tury, watki: [], liczniki: { otwarty: otwarte, rozstrzygniety: 0 }, recenzjaCzubka: { ok: true, powod: 'recenzja bota dotyczy czubka' },
  czekanieNaBota, ostatniaTura: null, reviewDecision: null,
})

/** @param {string} id @param {string} [klasa] */
const watek = (id, klasa = 'napraw') => ({
  id, plik: `src/${id}.ts:3`, url: `https://example.test/${id}`, streszczenie: `zarzut ${id}`, klasa, uzasadnienie: 'realny defekt',
  wplywNaProjekt: `wplyw ${id}`, klaster: null, klasaBledu: 'inna', os: 'correctness', waga: 'P2', naszaOdpowiedz: false,
})

/** @param {ReturnType<typeof watek>[]} watki @param {Record<string, unknown>} [pola] */
const zebrane = (watki, pola = {}) => ({
  watki, stanPr: stanPr(), prNumer: 4, headRefOid: CZUBEK_1, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', ciZielone: true, ciDetal: 'ok',
  recenzjaAktualna: true, plikiPr: 10, potwierdzone: [], ...pola,
})

/** @param {string[]} naprawione @param {Record<string, unknown>} [pola] */
const naprawa = (naprawione, pola = {}) => ({
  naprawione, odrzucone: [], nieruszone: [], walidacja: 'PASS', walidacjaDetal: 'tsc, vitest', odpowiedziWyslane: naprawione.length, commit: 'abc1234', push: true, plikiBinarne: [], ...pola,
})

/** @param {Record<string, unknown>} [pola] */
const stanBramki = (pola = {}) => ({ mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', ciZielone: true, ciDetal: 'ok', ciBrak: false, ciTylkoBot: false, stanPr: stanPr(), ...pola })

/**
 * Petla na atrapach: kazda rola (prefiks etykiety) oddaje kolejne odpowiedzi ze swojej kolejki; pusta kolejka = agent padl.
 * @param {Record<string, unknown>} args @param {Record<string, unknown[]>} kolejki
 */
async function petla(args, kolejki) {
  const { wynik, wywolania } = await uruchomWorkflow('dev-pr-wf', { etap: 'tury', zadanie: 'etap-3', ...args }, (etykieta) => {
    const rola = Object.keys(kolejki).find((r) => etykieta.startsWith(r))
    return rola ? kolejki[rola].shift() : null
  })
  return { wynik, etykiety: wywolania.map((w) => w.etykieta), prompty: new Map(wywolania.map((w) => [w.etykieta, w.prompt])) }
}

test('tury: PR bez watkow — czekanie, zbierz i bramka merge\'a jednym wywolaniem, bez tury napraw', async () => {
  const { wynik, etykiety, prompty } = await petla({}, { 'pr:czekaj': [czekanie('gotowa')], 'pr:zbierz': [zebrane([])], 'pr:merge-stan': [stanBramki()] })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:merge-stan:etap-3'])
  assert.deepEqual([wynik.status, wynik.etap, wynik.rekomendacja, wynik.merge.status], ['OK', 'tury', 'MERGUJ', 'GOTOWY-DO-MERGE'])
  assert.deepEqual([wynik.rundy, wynik.tabele, wynik.watki], [[], [], []])
  // Czekanie oknami: komenda agenta ma twardy limit 600 s, wiec 20 minut to trzy okna po 8 minut pod `timeout 570`.
  const czekaj = String(prompty.get('pr:czekaj:etap-3'))
  assert.match(czekaj, /`timeout 570 node \.claude\/scripts\/pr\/czekaj-na-bota\.mjs --sha "\$\(git rev-parse HEAD\)" --limit-min 8`/)
  assert.match(czekaj, /stan "limit" = uruchom te sama komende jeszcze raz, lacznie najwyzej 3 razy/)
  // Bez parametru timeout narzedzie Bash po 120 s przenosi komende w tlo i czekanie wraca bez wyniku.
  assert.match(czekaj, /Bash z parametrem timeout 600000/)
})

test('tury: tura napraw, recenzja przyrostowa i bramka — watki z tokenem pierwszego zebrania, pola telemetrii z ostatniego', async () => {
  const { wynik, etykiety } = await petla({}, {
    'pr:czekaj': [czekanie('gotowa'), czekanie('gotowa', { sha: CZUBEK_2 })],
    'pr:zbierz': [zebrane([watek('T1'), watek('T2', 'odrzuc')].map((w) => (w.id === 'T2' ? { ...w, uzasadnienie: 'docs/decisions/2026-x.md: decyzja operatora o formacie daty zostaje' } : w))),
      zebrane([{ ...watek('T2', 'odrzuc'), uzasadnienie: 'docs/decisions/2026-x.md: decyzja operatora o formacie daty zostaje', naszaOdpowiedz: true }], { headRefOid: CZUBEK_2, stanPr: stanPr({ tury: 1 }) })],
    'pr:napraw': [naprawa(['T1'], { odrzucone: ['T2'], odpowiedziWyslane: 2 })],
    'pr:merge-stan': [stanBramki({ stanPr: stanPr({ tury: 1 }) })],
  })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:napraw:tura-1', 'pr:czekaj:etap-3', 'pr:zbierz:tura-2', 'pr:merge-stan:etap-3'])
  assert.deepEqual([wynik.status, wynik.tura, wynik.merge.status], ['OK', 2, 'GOTOWY-DO-MERGE'])
  assert.deepEqual(wynik.rundy, [{ tura: 1, status: 'OK', naprawione: 1, odrzucone: 1, nieruszone: 0, walidacja: 'PASS', walidacjaDetal: 'tsc, vitest', commit: 'abc1234', push: true }])
  assert.match(wynik.tabele[0], /^\| Tura 1: plik:linia \| zarzut \| decyzja \| uzasadnienie \|/)
  // Compound i telemetria dostaja kazdy watek raz: klasyfikacja z ostatniego zebrania, token (czubek) z pierwszego.
  assert.deepEqual(wynik.watki.map((/** @type {any} */ w) => [w.id, w.token, w.naszaOdpowiedz]), [['T1', 'tura-1@aaaaaaaaaaaa', false], ['T2', 'tura-1@aaaaaaaaaaaa', true]])
  assert.deepEqual([wynik.prNumer, wynik.plikiPr, wynik.headRefOid], [4, 10, CZUBEK_2])
})

test('tury: bot bez recenzji czubka konczy petle bez zmian w kodzie; limit podaje laczny czas okien', async () => {
  const { wynik, etykiety } = await petla({}, { 'pr:czekaj': [czekanie('limit', { powod: 'po 8 min brak statusu CodeRabbit na czubku' })] })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3'])
  assert.equal(wynik.status, 'BOT')
  assert.equal(wynik.powod, 'bot nie zrecenzowal czubka: limit — bot nie odpowiedzial w ciagu 24 min (po 8 min brak statusu CodeRabbit na czubku)')
  const pauza = await petla({ limitMin: 40 }, { 'pr:czekaj': [czekanie('pauza')] })
  assert.match(pauza.wynik.powod, /^bot nie zrecenzowal czubka: pauza — /)
  assert.match(String(pauza.prompty.get('pr:czekaj:etap-3')), /lacznie najwyzej 5 razy/)
  // Agent czekania padl albo skrypt nic nie wypisal: tez koniec bez zmian w kodzie.
  const padl = await petla({}, { 'pr:czekaj': [] })
  assert.deepEqual([padl.wynik.status, padl.etykiety.length], ['BOT', 1])
  assert.match(padl.wynik.powod, /blad-odczytu — czekaj-na-bota\.mjs bez czytelnego wyniku/)
})

test('tury: STOP naprawy (walidacja FAIL) i commit niewypchniety koncza petle z powodem; nic nie idzie dalej', async () => {
  const fail = await petla({}, { 'pr:czekaj': [czekanie('gotowa')], 'pr:zbierz': [zebrane([watek('T1')])], 'pr:napraw': [naprawa([], { nieruszone: ['T1'], walidacja: 'FAIL', walidacjaDetal: 'vitest: 2 failed', commit: null, push: false })] })
  assert.deepEqual(fail.etykiety, ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:napraw:tura-1'])
  assert.equal(fail.wynik.status, 'STOP')
  assert.match(fail.wynik.powod, /walidacja po naprawach zakonczyla sie FAIL/)
  assert.equal(fail.wynik.rundy[0].walidacja, 'FAIL')
  const bezPusha = await petla({}, { 'pr:czekaj': [czekanie('gotowa')], 'pr:zbierz': [zebrane([watek('T1')])], 'pr:napraw': [naprawa(['T1'], { push: false })] })
  assert.equal(bezPusha.wynik.status, 'NIEWYPCHNIETA')
  assert.equal(bezPusha.wynik.powod, 'tura 1 niewypchnieta: commit abc1234 nie dotarl na GitHub, wiec bot go nie zrecenzuje')
  assert.deepEqual(bezPusha.etykiety, ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:napraw:tura-1'])
  // Agent naprawczy padl: zmiany moga byc na dysku, wiec petla nie czeka na bota i nie zbiera od nowa.
  const padl = await petla({}, { 'pr:czekaj': [czekanie('gotowa')], 'pr:zbierz': [zebrane([watek('T1')])], 'pr:napraw': [] })
  assert.deepEqual([padl.wynik.status, padl.etykiety.length], ['BLAD', 3])
})

test('tury: tura z samymi odpowiedziami (bez commita) nie czeka na bota i nie zuzywa limitu tur', async () => {
  const odrzuc = { ...watek('T1', 'odrzuc'), uzasadnienie: 'CLAUDE.md: format daty to decyzja projektu, zostaje bez zmian' }
  const { wynik, etykiety } = await petla({ tury: 1 }, {
    'pr:czekaj': [czekanie('gotowa')],
    'pr:zbierz': [zebrane([odrzuc]), zebrane([{ ...odrzuc, naszaOdpowiedz: true }])],
    'pr:napraw': [naprawa([], { odrzucone: ['T1'], odpowiedziWyslane: 1, commit: null, push: false })],
    'pr:merge-stan': [stanBramki()],
  })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:napraw:tura-1', 'pr:zbierz:tura-1', 'pr:merge-stan:etap-3'])
  assert.deepEqual([wynik.status, wynik.rundy.length, wynik.rundy[0].commit], ['OK', 1, null])
})

test('tury: limit tur wywolania — po wyczerpaniu petla idzie do bramki, a nie do kolejnej naprawy', async () => {
  const { wynik, etykiety } = await petla({ tury: 1 }, {
    'pr:czekaj': [czekanie('gotowa'), czekanie('gotowa', { sha: CZUBEK_2 })],
    'pr:zbierz': [zebrane([watek('T1')]), zebrane([watek('T9')], { headRefOid: CZUBEK_2, stanPr: stanPr({ tury: 1, otwarte: 1 }) })],
    'pr:napraw': [naprawa(['T1'])],
    'pr:merge-stan': [stanBramki({ stanPr: stanPr({ tury: 1, otwarte: 1 }) })],
  })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:napraw:tura-1', 'pr:czekaj:etap-3', 'pr:zbierz:tura-2', 'pr:merge-stan:etap-3'])
  assert.deepEqual([wynik.status, wynik.merge.status], ['OK', 'GOTOWY-DO-DECYZJI'])
  assert.match(wynik.rekomendacja, /^KOLEJNA TURA — 1 watkow do naprawy \(tura 2 z 3\)/)
  assert.deepEqual(wynik.watki.map((/** @type {any} */ w) => [w.id, w.token]), [['T1', 'tura-1@aaaaaaaaaaaa'], ['T9', 'tura-2@bbbbbbbbbbbb']])
})

test('tury: watek do-operatora konczy petle na bramce i wraca do sesji z wplywem na projekt', async () => {
  const { wynik, etykiety } = await petla({}, {
    'pr:czekaj': [czekanie('gotowa')],
    'pr:zbierz': [zebrane([watek('T1'), watek('T2', 'do-operatora')], { stanPr: stanPr({ otwarte: 2 }) })],
    'pr:merge-stan': [stanBramki({ stanPr: stanPr({ otwarte: 2 }) })],
  })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:merge-stan:etap-3'])
  assert.match(wynik.rekomendacja, /^DECYZJA OPERATORA — 1 watkow wymaga decyzji produktowej/)
  assert.deepEqual(wynik.doOperatora, [{ id: 'T2', plik: 'src/T2.ts:3', wplywNaProjekt: 'wplyw T2', url: 'https://example.test/T2' }])
  assert.equal(wynik.merge.status, 'GOTOWY-DO-DECYZJI')
})

test('tury: recenzja nie dotyczy czubka — jedno ponowne czekanie na ten sam czubek, potem koniec bez zmian w kodzie', async () => {
  const stara = zebrane([watek('T1')], { recenzjaAktualna: false })
  const { wynik, etykiety } = await petla({}, { 'pr:czekaj': [czekanie('gotowa'), czekanie('gotowa')], 'pr:zbierz': [stara, stara] })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:czekaj:etap-3', 'pr:zbierz:tura-1'])
  assert.equal(wynik.status, 'BOT')
  assert.match(wynik.powod, /^status bota i recenzja sie nie zgadzaja \(czubek aaaaaaaa: /)
  // `recenzja: brak` (bot bez uwag do czubka recenzji nie publikuje) nie odsyla do czekania.
  const brak = await petla({}, { 'pr:czekaj': [czekanie('gotowa', { recenzja: 'brak' })], 'pr:zbierz': [zebrane([], { recenzjaAktualna: false })], 'pr:merge-stan': [stanBramki()] })
  assert.deepEqual(brak.etykiety, ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:merge-stan:etap-3'])
})

test('tury: bramka „CZEKAJ NA BOTA” — odczekanie reszty 10 minut, zbierz jeszcze raz i bramka drugi raz', async () => {
  const czeka = { czekaj: true, powod: 'poprawka w src/a.ts czeka na ocene bota', resztaMin: 7, poLimicie: false, watki: ['src/a.ts'] }
  const { wynik, etykiety, prompty } = await petla({}, {
    'pr:czekaj': [czekanie('gotowa')],
    'pr:zbierz': [zebrane([]), zebrane([])],
    'pr:merge-stan': [stanBramki({ stanPr: stanPr({ czekanieNaBota: czeka }) }), stanBramki()],
    'pr:odczekaj': [{ sekundy: 420 }],
  })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:merge-stan:etap-3', 'pr:odczekaj:etap-3', 'pr:zbierz:tura-1', 'pr:merge-stan:etap-3'])
  assert.match(String(prompty.get('pr:odczekaj:etap-3')), /Odczekaj 420 s: uruchom po kolei, na pierwszym planie, `sleep 300`, potem `sleep 120`/)
  assert.match(String(prompty.get('pr:odczekaj:etap-3')), /Bash z parametrem timeout 600000/)
  assert.deepEqual([wynik.status, wynik.merge.status], ['OK', 'GOTOWY-DO-MERGE'])
})

test('tury: merge wykonuje sie w petli tylko z auto: true i przy rekomendacji MERGUJ', async () => {
  const kolejki = () => ({ 'pr:czekaj': [czekanie('gotowa')], 'pr:zbierz': [zebrane([])], 'pr:merge-stan': [stanBramki()], 'pr:merge:': [{ zmergowany: true, detal: 'squash' }] })
  const bez = await petla({}, kolejki())
  assert.ok(!bez.etykiety.includes('pr:merge:etap-3'), 'bez auto merge zostaje decyzja operatora')
  const auto = await petla({ auto: true }, kolejki())
  assert.deepEqual([auto.etykiety.at(-1), auto.wynik.merge.status], ['pr:merge:etap-3', 'ZMERGOWANY'])
  const czerwone = await petla({ auto: true }, { ...kolejki(), 'pr:merge-stan': [stanBramki({ ciZielone: false, ciDetal: 'test: failure' })] })
  assert.ok(!czerwone.etykiety.includes('pr:merge:etap-3'))
  assert.equal(czerwone.wynik.merge.status, 'GOTOWY-DO-DECYZJI')
})

test('tury: tryb bez bota nie ma tur; zbierz, napraw i merge wolane osobno dzialaja jak przed petla', async () => {
  const bezBota = await petla({ bezBota: true }, {})
  assert.deepEqual([bezBota.wynik.status, bezBota.etykiety], ['BLAD', []])
  const zb = await uruchomWorkflow('dev-pr-wf', { etap: 'zbierz', zadanie: 'etap-3', tura: 1 }, () => zebrane([watek('T1')]))
  assert.deepEqual([zb.wynik.etap, zb.wynik.status, zb.wynik.token], ['zbierz', 'OK', 'tura-1@aaaaaaaaaaaa'])
  const np = await uruchomWorkflow('dev-pr-wf', { etap: 'napraw', zadanie: 'etap-3', tura: 1, token: zb.wynik.token, watki: zb.wynik.watki }, () => naprawa(['T1']))
  assert.deepEqual([np.wynik.etap, np.wynik.status, np.wynik.naprawione], ['napraw', 'OK', ['T1']])
  const mg = await uruchomWorkflow('dev-pr-wf', { etap: 'merge', zadanie: 'etap-3' }, () => stanBramki())
  assert.deepEqual([mg.wynik.etap, mg.wynik.status], ['merge', 'GOTOWY-DO-MERGE'])
  assert.match(ZRODLO, /Dozwolone: start, stan, decyzja, tury, zbierz, napraw, merge, claude-md, compound\./)
})
