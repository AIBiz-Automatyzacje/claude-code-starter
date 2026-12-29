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

/** @param {string} stan @param {Record<string, unknown>} [pola] @param {string} [ci] wynik ci-pr.mjs */
const czekanie = (stan, pola = {}, ci = '{"stan":"zielone","padle":[],"wToku":[]}') => ({ ci, wynik: JSON.stringify({ stan, powod: `status CodeRabbit ${stan}`, sha: CZUBEK_1, minuty: 3, pr: 4, ...(stan === 'gotowa' ? { recenzja: 'jest' } : {}), ...pola }), wywolan: 1 })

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

/** @param {string[]} [przedMergemLista] wynik otwarte.mjs */
const smoke = (przedMergemLista = []) => JSON.stringify({ ok: true, smoke: { plik: 'docs/operator/x-smoke.md', otwarte: 3, przedMergem: przedMergemLista.length, przedMergemLista } })

const PADLY = { nazwa: 'quality', link: 'https://github.com/o/r/actions/runs/1/job/2', linie: ['FAIL  tests/obrazki.test.tsx > wczytuje obrazki'] }
/** @param {string} stan @param {typeof PADLY[]} [padle] wynik ci-pr.mjs */
const stanCi = (stan, padle = stan === 'czerwone' ? [PADLY] : []) => JSON.stringify({ stan, padle, wToku: [] })
/** @param {Record<string, unknown>} [pola] */
const naprawaCi = (pola = {}) => ({ naprawione: ['quality: test czeka na wczytanie'], ciNieruszone: [], walidacja: 'PASS', walidacjaDetal: 'vitest', commit: 'ccc1234', push: true, plikiBinarne: [], ...pola })

/** @param {Record<string, unknown>} [pola] */
const stanBramki = (pola = {}) => ({ mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', ciZielone: true, ciDetal: 'ok', ciBrak: false, ciTylkoBot: false, stanPr: stanPr(), smoke: smoke(), ...pola })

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
  assert.match(ZRODLO, /Dozwolone: start, stan, decyzja, tury, zbierz, napraw, napraw-ci, merge, claude-md, compound\./)
})

// ── Czerwone CI (aa-exam PR #81: klasyfikator podal padajacy test z linia, a naprawiacz i sesja go nie dostaly) ──

test('czerwone CI: lista padlych checkow idzie do naprawiacza razem z watkami tury i do wyniku sesji', async () => {
  const { wynik, etykiety, prompty } = await petla({}, {
    'pr:czekaj': [czekanie('gotowa', {}, stanCi('czerwone')), czekanie('gotowa', { sha: CZUBEK_2 })],
    'pr:zbierz': [zebrane([watek('T1')], { ciZielone: false, ci: stanCi('czerwone') }), zebrane([], { headRefOid: CZUBEK_2, stanPr: stanPr({ tury: 1 }), ci: stanCi('zielone') })],
    'pr:napraw:': [naprawa(['T1'], { ciNieruszone: [], zamknieteWpisy: ['- 🟡 [P3/correctness] src/T1.ts:3'], wpisyDoZamkniecia: ['- 🟡 [P3/security] src/T1.ts:9'] })],
    'pr:merge-stan': [stanBramki()],
  })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:napraw:tura-1', 'pr:czekaj:etap-3', 'pr:zbierz:tura-2', 'pr:merge-stan:etap-3'])
  const napraw = String(prompty.get('pr:napraw:tura-1'))
  assert.match(napraw, /=== CZERWONE CI \(1\) ===[\s\S]*FAIL {2}tests\/obrazki\.test\.tsx > wczytuje obrazki/)
  assert.match(napraw, /DOKLADNIE to,\nco jest na listach ponizej i w bloku CZERWONE CI/)
  assert.deepEqual([wynik.rekomendacja, wynik.ci.stan], ['MERGUJ', 'zielone'])
  assert.deepEqual([wynik.rundy[0].zamknieteWpisy, wynik.wpisyDoZamkniecia], [['- 🟡 [P3/correctness] src/T1.ts:3'], ['- 🟡 [P3/security] src/T1.ts:9']])
  // Zielone CI: polecenie tury bez bloku.
  const zielone = await petla({}, { 'pr:czekaj': [czekanie('gotowa'), czekanie('gotowa')], 'pr:zbierz': [zebrane([watek('T1')]), zebrane([])], 'pr:napraw:': [naprawa(['T1'])], 'pr:merge-stan': [stanBramki()] })
  assert.doesNotMatch(String(zielone.prompty.get('pr:napraw:tura-1')), /CZERWONE CI/)
})

test('czerwone CI bez watkow: osobna naprawa, nowe czekanie i dopiero bramka; commit nie zuzywa limitu tur', async () => {
  const { wynik, etykiety } = await petla({ tury: 1 }, {
    'pr:czekaj': [czekanie('gotowa', {}, stanCi('czerwone')), czekanie('gotowa', { sha: CZUBEK_2 })],
    'pr:zbierz': [zebrane([], { ciZielone: false, ci: stanCi('czerwone'), stanPr: stanPr({ tury: 3 }) }), zebrane([], { headRefOid: CZUBEK_2, ci: stanCi('zielone') })],
    'pr:napraw-ci': [naprawaCi()],
    'pr:merge-stan': [stanBramki()],
  })
  assert.deepEqual(etykiety.slice(0, 4), ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:napraw-ci:etap-3', 'pr:czekaj:etap-3'])
  assert.deepEqual([wynik.status, wynik.rekomendacja, wynik.rundy], ['OK', 'MERGUJ', []])
  assert.deepEqual(wynik.ci.naprawy, [{ checki: ['quality'], status: 'OK', naprawione: ['quality: test czeka na wczytanie'], walidacjaDetal: 'vitest', commit: 'ccc1234', push: true }])
})

test('czerwone CI z przyczyna poza kodem: jedna proba, potem bramka z powodem dla operatora, bez petli', async () => {
  const czerwone = zebrane([], { ciZielone: false, ciDetal: 'quality: FAILURE', ci: stanCi('czerwone') })
  const { wynik, etykiety } = await petla({ auto: true }, {
    'pr:czekaj': [czekanie('gotowa', {}, stanCi('czerwone'))], 'pr:zbierz': [czerwone],
    'pr:napraw-ci': [naprawaCi({ naprawione: [], ciNieruszone: ['quality: brak sekretu DEPLOY_KEY, dodaj go w ustawieniach repo'], walidacja: 'NIE-DOTYCZY', commit: null, push: false })],
    'pr:merge-stan': [stanBramki({ ciZielone: false, ciDetal: 'quality: FAILURE' })],
  })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:napraw-ci:etap-3', 'pr:merge-stan:etap-3'])
  assert.equal(wynik.rekomendacja, 'NIE MERGUJ — CI zielone (jest: quality: FAILURE)')
  assert.deepEqual(wynik.ci.nieruszone, ['quality: brak sekretu DEPLOY_KEY, dodaj go w ustawieniach repo'])
})

test('czerwone CI: najwyzej dwie naprawy samego CI na wywolanie; walidacja FAIL konczy petle', async () => {
  const czerwone = () => zebrane([], { ciZielone: false, ci: stanCi('czerwone') })
  const { wynik, etykiety } = await petla({}, {
    'pr:czekaj': Array.from({ length: 5 }, () => czekanie('gotowa', {}, stanCi('czerwone'))), 'pr:zbierz': Array.from({ length: 5 }, czerwone),
    'pr:napraw-ci': [naprawaCi(), naprawaCi(), naprawaCi()], 'pr:merge-stan': [stanBramki({ ciZielone: false, ciDetal: 'quality: FAILURE' })],
  })
  assert.equal(etykiety.filter((e) => e.startsWith('pr:napraw-ci')).length, 2)
  assert.match(wynik.rekomendacja, /^NIE MERGUJ — CI zielone/)
  const fail = await petla({}, { 'pr:czekaj': [czekanie('gotowa', {}, stanCi('czerwone'))], 'pr:zbierz': [czerwone()], 'pr:napraw-ci': [naprawaCi({ walidacja: 'FAIL', walidacjaDetal: 'vitest: 1 failed', commit: null, push: false })] })
  assert.deepEqual([fail.wynik.status, fail.wynik.rekomendacja], ['STOP', `NIE MERGUJ — ${fail.wynik.powod}`])
})

// ── Limit planu bota (28.12: PR-y staly od 1 do 5 godzin, bo o recenzje mial poprosic czlowiek) ──

test('limit bota bez zgody: koniec bez prosby, a rekomendacja mowi o czekaniu na bota i niesie stan CI', async () => {
  const { wynik, etykiety, prompty } = await petla({}, { 'pr:czekaj': [czekanie('limit-recenzji', { czekajMin: 15 })] })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3'])
  assert.doesNotMatch(String(prompty.get('pr:czekaj:etap-3')), /--popros|czeka-na-limit/)
  assert.deepEqual([wynik.status, wynik.rekomendacja, wynik.bot.czekajMin, wynik.ci.stan], ['BOT', `CZEKAJ NA BOTA — ${wynik.powod}`, 15, 'zielone'])
  const zamkniety = await petla({}, { 'pr:czekaj': [czekanie('pr-zamkniety')] })
  assert.match(zamkniety.wynik.rekomendacja, /^NIE MERGUJ — /)
})

test('limit bota ze zgoda: skrypt dostaje --popros, petla czeka dalej, az bot zrecenzuje', async () => {
  const { wynik, etykiety, prompty } = await petla({ prosby: true }, {
    'pr:czekaj': [czekanie('czeka-na-limit', { czekajMin: 30 }), czekanie('czeka-na-limit', { czekajMin: 5 }), czekanie('gotowa')],
    'pr:zbierz': [zebrane([])], 'pr:merge-stan': [stanBramki()],
  })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3', 'pr:czekaj:etap-3', 'pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:merge-stan:etap-3'])
  assert.match(String(prompty.get('pr:czekaj:etap-3')), /--limit-min 8 --popros`[\s\S]*stan "czeka-na-limit"[\s\S]*lacznie najwyzej 6 razy/)
  assert.equal(wynik.rekomendacja, 'MERGUJ')
  const bezKonca = await petla({ prosby: true }, { 'pr:czekaj': Array.from({ length: 9 }, () => czekanie('czeka-na-limit', { czekajMin: 30 })) })
  assert.deepEqual([bezKonca.etykiety.length, bezKonca.wynik.status], [4, 'BOT'])
  assert.match(bezKonca.wynik.rekomendacja, /^CZEKAJ NA BOTA — /)
})

test('limit bota i czerwone CI: naprawa idzie w czasie czekania, a nie po recenzji', async () => {
  const { etykiety } = await petla({ prosby: true }, {
    'pr:czekaj': [czekanie('czeka-na-limit', { czekajMin: 30 }, stanCi('czerwone')), czekanie('gotowa', { sha: CZUBEK_2 })],
    'pr:napraw-ci': [naprawaCi()], 'pr:zbierz': [zebrane([], { headRefOid: CZUBEK_2 })], 'pr:merge-stan': [stanBramki()],
  })
  assert.deepEqual(etykiety, ['pr:czekaj:etap-3', 'pr:napraw-ci:etap-3', 'pr:czekaj:etap-3', 'pr:zbierz:tura-1', 'pr:merge-stan:etap-3'])
})

// ── Pozycje smoke'u „(przed merge'em)” ──

test("pozycje (przed merge'em): bramka zatrzymuje takze auto, dopoki operator ich nie potwierdzi; nieczytelny wynik to nie brak pozycji", async () => {
  const kolejki = (/** @type {string} */ s) => ({ 'pr:czekaj': [czekanie('gotowa')], 'pr:zbierz': [zebrane([])], 'pr:merge-stan': [stanBramki({ smoke: s })], 'pr:merge:': [{ zmergowany: true, detal: 'squash' }] })
  const pozycja = "(przed merge'em) Uruchom migracje 0042 na produkcji"
  const stoi = await petla({ auto: true }, kolejki(smoke([pozycja])))
  assert.ok(!stoi.etykiety.includes('pr:merge:etap-3'))
  assert.deepEqual(stoi.wynik.merge.niespelnione.map((/** @type {any} */ w) => [w.nazwa, w.jest]), [["pozycje smoke'u (przed merge'em) zrobione", 'do zrobienia: 1']])
  assert.deepEqual(stoi.wynik.merge.stan.przedMergem.lista, [pozycja])
  assert.equal((await petla({ auto: true, przedMergemZrobione: true }, kolejki(smoke([pozycja])))).wynik.merge.status, 'ZMERGOWANY')
  assert.equal((await petla({ auto: true }, kolejki('Error: brak pliku'))).wynik.merge.status, 'GOTOWY-DO-DECYZJI')
  const czesc = await petla({ czesc: 2, czesci: 3 }, kolejki(smoke()))
  assert.match(String(czesc.prompty.get('pr:merge-stan:etap-3')), /otwarte\.mjs --zadanie etap-3 --czesc 2`/)
})

test('limit bota: gdy okna zuzylo czekanie na limit, a bot wlasnie recenzuje, petla czeka jeszcze raz na ten sam czubek', async () => {
  const recenzuje = { ...czekanie('limit'), wywolan: 7 }
  const { wynik, etykiety } = await petla({ prosby: true }, { 'pr:czekaj': [recenzuje, czekanie('gotowa')], 'pr:zbierz': [zebrane([])], 'pr:merge-stan': [stanBramki()] })
  assert.deepEqual(etykiety.filter((e) => e.startsWith('pr:czekaj')).length, 2)
  assert.equal(wynik.rekomendacja, 'MERGUJ')
  const dwaRazy = await petla({ prosby: true }, { 'pr:czekaj': [recenzuje, recenzuje, czekanie('gotowa')] })
  assert.deepEqual([dwaRazy.wynik.status, dwaRazy.etykiety.length], ['BOT', 2], 'ponowienie jest jedno')
  const bezLimitu = await petla({ prosby: true }, { 'pr:czekaj': [{ ...czekanie('limit'), wywolan: 3 }, czekanie('gotowa')] })
  assert.deepEqual([bezLimitu.wynik.status, bezLimitu.etykiety.length], ['BOT', 1], 'zwykly brak odpowiedzi konczy jak dotad')
})

test('tura bez commita i bez wyslanych odpowiedzi idzie do bramki, zamiast zbierac to samo od nowa', async () => {
  const { wynik, etykiety } = await petla({ tury: 3 }, {
    'pr:czekaj': [czekanie('gotowa')], 'pr:zbierz': [zebrane([watek('a')]), zebrane([watek('a')])],
    'pr:napraw': [naprawa([], { nieruszone: ['a: wymaga dostepu'], commit: null, push: false, odpowiedziWyslane: 0 })], 'pr:merge-stan': [stanBramki({ stanPr: stanPr({ otwarte: 1 }) })],
  })
  assert.equal(etykiety.filter((e) => e.startsWith('pr:zbierz')).length, 1)
  assert.deepEqual([wynik.status, wynik.merge.status], ['OK', 'GOTOWY-DO-DECYZJI'])
})

test('czerwone CI: check z przyczyna poza kodem nie blokuje naprawy innego', async () => {
  const inny = { ...PADLY, nazwa: 'e2e' }
  const { etykiety, prompty } = await petla({}, {
    'pr:czekaj': [czekanie('gotowa', {}, stanCi('czerwone')), czekanie('gotowa', {}, stanCi('czerwone', [PADLY, inny])), czekanie('gotowa')],
    'pr:zbierz': [zebrane([]), zebrane([]), zebrane([])],
    'pr:napraw-ci': [naprawaCi({ ciNieruszone: ['quality: brak sekretu w ustawieniach repo'] }), naprawaCi()], 'pr:merge-stan': [stanBramki()],
  })
  const naprawy = etykiety.filter((e) => e.startsWith('pr:napraw-ci'))
  assert.equal(naprawy.length, 2)
  const druga = prompty.get(naprawy[1]) ?? ''
  assert.ok(druga.includes('"e2e"') && !druga.includes('"quality"'))
})

test('known-issues: tura czesci nieostatniej pliku nie zmienia, tylko oddaje wpisy sesji; jeden PR i czesc ostatnia przenosza je same', async () => {
  const prompt = async (/** @type {Record<string, unknown>} */ args) => {
    const w = await petla({ tury: 1, ...args }, { 'pr:czekaj': [czekanie('gotowa')], 'pr:zbierz': [zebrane([watek('a')])], 'pr:napraw': [naprawa(['a'])] })
    return w.prompty.get(w.etykiety.find((e) => e.startsWith('pr:napraw')) ?? '') ?? ''
  }
  const nieostatnia = await prompt({ czesc: 1, czesci: 2 })
  assert.match(nieostatnia, /pliku w tej czesci PR NIE zmieniasz/)
  assert.doesNotMatch(nieostatnia, /przenies linie do "## Zamkniete"/)
  for (const args of [{}, { czesc: 2, czesci: 2 }]) assert.match(await prompt(args), /przenies linie do "## Zamkniete"/)
})
