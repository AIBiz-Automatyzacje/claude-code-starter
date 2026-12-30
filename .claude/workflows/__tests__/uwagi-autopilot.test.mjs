// Uwagi agentow budujacych w stanie autopilota i w review fazy (plan krotszego odbioru, IU-9): caly autopilot i cale review biegna
// na atrapach agentow, a test czyta stan zapisany na dysk, argumenty review i polecenia.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/uwagi-autopilot.test.mjs
//
// DLACZEGO: uwaga ma przezyc fazy, zatrzymania i wznowienia. Kazde miejsce, w ktorym znika bez findingu, wpisu albo decyzji, to
// powrot do stanu sprzed zmiany: w aa-exam przyczyna rozjazdu 48 ekranow zostala w dzienniku i nikt jej nie podjal.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { Ajv } from 'ajv'

import { uruchomWorkflow } from './atrapy-workflowow.mjs'

const KATALOG = dirname(fileURLToPath(import.meta.url))
const BAZA = 'abc1234abc1234abc1234abc1234abc1234abc12'

/** @typedef {{ id: string, iu: string, rodzaj: string, tresc: string, status: string }} Uwaga */
/** @typedef {{ severity: string, typ: string, plik: string, opis: string }} Finding */
/** @typedef {Record<string, any>} Obiekt */

/** @param {string} id @param {string} [status] @param {Partial<Uwaga>} [pola] @returns {Uwaga} */
const uwaga = (id, status = 'otwarta', pola = {}) => ({ id, iu: 'IU-1', rodzaj: 'do-podjecia', tresc: `tresc ${id}`, status, ...pola })
/** @param {string} id @param {string} [iu] uwaga w wyniku execute: bez statusu */
const nowa = (id, iu = 'IU-1') => ({ id, iu, rodzaj: 'do-podjecia', tresc: `tresc ${id}` })
/** @param {string} opis @param {string} [typ] @param {string} [severity] @returns {Finding} */
const finding = (opis, typ = 'KOD', severity = 'P2') => ({ severity, typ, plik: 'src/a.ts:1', opis })
/** @param {number} numer @param {Obiekt} [pola] @returns {Obiekt} */
const faza = (numer, pola = {}) => ({ numer, nazwa: `Faza ${numer}`, execute: 'pending', review: 'pending', fix: 'none', otwarteFindingi: [], baza: BAZA, ...pola })
/** @param {string} id @param {string} status @param {string | null} [powod] */
const rozliczona = (id, status, powod = null) => ({ id, status, powod })
const DONE = { execute: 'done', review: 'done', fix: 'none' }
const FIX_OK = { naprawione: 1, pozostaje: 0, walidacja: 'PASS', commity: ['abc1234'], nienaprawione: [], nierozwiazaneP1: 0, nierozwiazaneP2: 0, plikiBinarne: [], stanZapisany: true }

const WEJSCIE = { zmiany: [], doctorKod: 0, doctorWynik: '', kodJakPrzyTescie: true, decyzje: { glowna: null, katalog: false, linie: [] }, blokery: { checklista: null, blokery: [] } }
const E2E_POMINIETE = { status: 'pominieto', scenariusze: 0, figmaScreens: false, envE2e: false, bazaE2e: false, serwer: 'brak', url: null, log: null, bledy: [], detal: '', naprawa: '', stdout: null, stanZapisany: true }

// Faza, na ktorej run staje przed zakonczeniem: stan po fazach widac wtedy bez kontroli koncowej uwag.
const FAZA_STOPU = 99

/**
 * Caly autopilot. Bez `kontrola` staje na fazie stopu; z `kontrola` (odpowiedz agenta kontroli uwag) dochodzi do walidacji koncowej,
 * ktora konczy run (FAIL), wiec test nie wchodzi w compound ani archiwizacje.
 * @param {{ fazy: Obiekt[], execute?: (args: Obiekt) => unknown, review?: (args: Obiekt) => unknown, agenci?: Record<string, unknown>, kontrola?: unknown }} p
 */
async function autopilot({ fazy: fazyZadania, execute = () => null, review = () => ({ findings: [], liczniki: {} }), agenci = {}, kontrola }) {
  const bezStopu = fazyZadania.filter((f) => f.numer !== FAZA_STOPU)
  const fazy = kontrola === undefined ? [...bezStopu, faza(FAZA_STOPU)] : bezStopu
  // Stany pliku na dysku po kolei; pierwszy to ten, od ktorego run startuje.
  /** @type {Obiekt[]} */
  const stany = [{ fazy: structuredClone(fazy) }]
  /** @type {Record<string, Obiekt[]>} */
  const argumenty = { 'dev-docs-execute-wf': [], 'dev-docs-review-wf': [] }
  const { wynik, wywolania, logi } = await uruchomWorkflow('dev-autopilot-wf', 'docs/active/x', (etykieta, prompt) => {
    const stan = /--- POCZATEK (?:STANU|TRESCI) ---\n([\s\S]*?)\n--- KONIEC (?:STANU|TRESCI) ---/.exec(prompt)
    if (stan) stany.push(JSON.parse(stan[1]))
    for (const [poczatek, odpowiedz] of Object.entries(agenci)) if (etykieta.startsWith(poczatek)) return odpowiedz
    if (etykieta === 'bootstrap') {
      return {
        nazwaZadania: 'x', branch: { aktualny: 'a', wymagany: 'a', zgodny: true }, wejscie: WEJSCIE, bazaZielona: { sha: 'abc1234', wynik: 'PASS' },
        zrodloStanu: 'state-json', fazy: structuredClone(fazy), zakonczenie: { walidacja: 'pending', complete: 'pending', compound: 'pending' }, rozbieznosci: [],
      }
    }
    if (etykieta === 'e2e:start') return E2E_POMINIETE
    if (etykieta === 'warmup:vitest') return { status: 'pominieto', detal: '' }
    if (etykieta === 'stan:zapis') return { zapisano: true, poprawnyJson: true }
    if (etykieta.startsWith('decyzje:zapis')) return { zapisano: true, commit: 'abc1234' }
    if (etykieta.startsWith('fix:faza')) return FIX_OK
    if (etykieta.startsWith('uwagi:kontrola')) return kontrola
    if (etykieta === 'walidacja-koncowa') return { wynik: 'FAIL', bledy: ['koniec testu'], stanZapisany: true }
    if (etykieta === 'stop:commit-artefaktow') return { zacommitowano: false, commit: null, brudnePozaZadaniem: [], stanZapisany: true }
    return null
  }, (nazwa, args) => {
    if (args.faza === FAZA_STOPU) return null
    argumenty[nazwa].push(structuredClone(args))
    return nazwa === 'dev-docs-execute-wf' ? execute(args) : review(args)
  })
  const ostatni = stany.at(-1) ?? { fazy: [] }
  const uwagi = (/** @type {number} */ numer, stan = ostatni) => stan.fazy.find((/** @type {Obiekt} */ f) => f.numer === numer).uwagi
  return { wynik, wywolania, logi, stany, ostatni, uwagi, argumenty, prompt: (/** @type {string} */ e) => wywolania.find((w) => w.etykieta.startsWith(e))?.prompt ?? '' }
}

/** @param {Obiekt[]} uwagiBuilderow @param {Obiekt} [pola] */
const wykonana = (uwagiBuilderow, pola = {}) => ({ status: 'completed', iu: [], baza: BAZA, stanZapisany: true, uwagiBuilderow, iuZbudowane: ['IU-1'], ...pola })
const statusy = (/** @type {Uwaga[]} */ uwagi) => Object.fromEntries(uwagi.map((u) => [u.id, u.status]))

test('uwagi z wykonania ida do stanu fazy jako otwarte i przechodza bez zmian przez schemat wznowienia', async () => {
  const r = await autopilot({ fazy: [faza(1, DONE), faza(2)], execute: () => wykonana([nowa('U2.1'), { ...nowa('U2.2', 'IU-2'), rodzaj: 'nastepny-krok', tresc: 'a "b"\nc' }]) })
  const oczekiwane = [uwaga('U2.1'), uwaga('U2.2', 'otwarta', { iu: 'IU-2', rodzaj: 'nastepny-krok', tresc: 'a "b"\nc' })]
  assert.deepEqual(r.uwagi(2), oczekiwane)
  assert.equal('uwagi' in r.ostatni.fazy[0], false, 'faza bez uwag nie dostaje pustego pola')
  const schemat = new Ajv({ strict: false }).compile(r.wywolania[0].opcje.schema.properties.fazy)
  assert.equal(schemat(structuredClone(r.ostatni.fazy)), true, JSON.stringify(schemat.errors))
  assert.equal(schemat([{ ...r.ostatni.fazy[1], uwagi: [{ ...oczekiwane[0], status: 'nieznany' }] }]), false)
  // Agent wznowienia przepisuje stan polami z polecenia: pole bez linii znikalo przy swiezym runie.
  assert.match(r.prompt('bootstrap'), /Pole "uwagi" fazy \(jesli obecne\) przepisz 1:1, z kazda pozycja i jej statusem/)
  const wznowiony = await autopilot({ fazy: r.ostatni.fazy })
  assert.deepEqual(wznowiony.uwagi(2), oczekiwane)
})

// Dashboard, czesc C (30.12.2026): po STOP-ie i nowym runie podsumowanie nie mialo bledu Strykera ani liczby testow przed poprawka.
test('kontrole z wykonania i testy przed poprawka sa w stanie fazy, przechodza przez schemat i zostaja po wznowieniu', async () => {
  const bramki = { eslint: { status: 'ok' }, stryker: { status: 'blad', powod: 'padly testy: suma' } }
  const r = await autopilot({
    fazy: [faza(1)], execute: () => wykonana([], { bramki }), review: () => ({ findings: [finding('zly wynik', 'KOD', 'P1')], liczniki: { p1: 1 } }),
  })
  const kontrole = [{ nazwa: 'eslint', status: 'ok' }, { nazwa: 'stryker', status: 'blad', powod: 'padly testy: suma' }]
  const po = r.ostatni.fazy[0]
  assert.deepEqual(po.kontrole, kontrole)
  assert.equal(po.testyPrzedPoprawka.p1.wymagane, 1)
  const schemat = new Ajv({ strict: false }).compile(r.wywolania[0].opcje.schema.properties.fazy)
  assert.equal(schemat(structuredClone(r.ostatni.fazy)), true, JSON.stringify(schemat.errors))
  assert.match(r.prompt('bootstrap'), /Pola "kontrole" i "testyPrzedPoprawka" fazy \(jesli obecne\) przepisz 1:1/)
  // Sam zapis kontroli nie kosztuje agenta przed review, a STOP bez wyniku review i tak je zapisuje.
  assert.equal(r.wywolania.filter((w) => w.etykieta === 'stan:zapis').length, 1, r.wywolania.map((w) => w.etykieta).join(', '))
  const pad = await autopilot({ fazy: [faza(1)], execute: () => wykonana([], { bramki }), review: () => null })
  assert.equal(pad.wynik.status, 'STOP')
  assert.deepEqual(pad.ostatni.fazy[0].kontrole, kontrole)
  const wznowiony = await autopilot({ fazy: r.ostatni.fazy })
  assert.deepEqual([wznowiony.ostatni.fazy[0].kontrole, wznowiony.ostatni.fazy[0].testyPrzedPoprawka], [kontrole, po.testyPrzedPoprawka])
})

test('druga naprawa fazy: po nowym review liczby testow sie dodaja, po wznowieniu tych samych findingow zostaje wieksza', async () => {
  const poprzednie = { p1: { wymagane: 1, zTestem: 1 }, p2: { wymagane: 2, zTestem: null } }
  const p1 = finding('zly wynik', 'KOD', 'P1')
  const cofnieta = await autopilot({ fazy: [faza(1, { execute: 'done', testyPrzedPoprawka: poprzednie })], review: () => ({ findings: [p1], liczniki: { p1: 1 } }) })
  assert.deepEqual(cofnieta.ostatni.fazy[0].testyPrzedPoprawka, { p1: { wymagane: 2, zTestem: 1 }, p2: { wymagane: 2, zTestem: null } })
  const wznowiona = await autopilot({ fazy: [faza(1, { execute: 'done', review: 'done', fix: 'pending', otwarteFindingi: [p1], testyPrzedPoprawka: poprzednie })] })
  assert.deepEqual(wznowiona.ostatni.fazy[0].testyPrzedPoprawka, poprzednie)
})

test('execute bez powodzenia: uwagi w stanie mimo STOP-u, nastepne podejscie dostaje wolny numer, a przebudowana jednostka wymienia swoje', async () => {
  const przerwane = { status: 'partial', iu: [], problem: 'bramka', baza: BAZA, stanZapisany: false, uwagiBuilderow: [nowa('U2.1'), nowa('U2.2', 'IU-2')], iuZbudowane: ['IU-1', 'IU-2'] }
  const pierwsze = await autopilot({ fazy: [faza(2)], execute: () => przerwane })
  assert.equal(pierwsze.wynik.status, 'STOP')
  assert.equal(pierwsze.argumenty['dev-docs-execute-wf'][0].uwagaOdNumeru, 1)
  assert.deepEqual(statusy(pierwsze.uwagi(2)), { 'U2.1': 'otwarta', 'U2.2': 'otwarta' })

  const drugie = await autopilot({ fazy: pierwsze.ostatni.fazy, execute: () => wykonana([nowa('U2.3')]) })
  assert.equal(drugie.argumenty['dev-docs-execute-wf'][0].uwagaOdNumeru, 3)
  assert.deepEqual(drugie.uwagi(2).map((/** @type {Uwaga} */ u) => [u.id, u.iu]), [['U2.2', 'IU-2'], ['U2.3', 'IU-1']])
  const bezNowych = await autopilot({ fazy: pierwsze.ostatni.fazy, execute: () => wykonana([]) })
  assert.deepEqual(bezNowych.uwagi(2).map((/** @type {Uwaga} */ u) => u.id), ['U2.2'], 'jednostka zbudowana od nowa bez uwag')
  const luka = await autopilot({ fazy: [faza(2, { uwagi: [uwaga('U2.1'), uwaga('U2.9', 'otwarta', { iu: 'IU-2' })] })], execute: () => wykonana([]) })
  assert.equal(luka.argumenty['dev-docs-execute-wf'][0].uwagaOdNumeru, 10, 'numer po najwyzszym, nie po liczbie uwag')
  const pad = await autopilot({ fazy: pierwsze.ostatni.fazy, execute: () => null })
  assert.deepEqual(pad.ostatni.fazy[0].uwagi, pierwsze.uwagi(2), 'execute bez wyniku nie rusza uwag')
})

test('po review: autopilot stosuje rozliczenie z review, a uwagi bez rozliczenia zostaja otwarte', async () => {
  const uwagi = ['U2.1', 'U2.2', 'U2.3', 'U2.4', 'U2.5', 'U2.12'].map((id) => uwaga(id))
  const r = await autopilot({
    fazy: [faza(1, { ...DONE, uwagi: [uwaga('U1.1'), uwaga('U1.2', 'operator', { tresc: '' })] }), faza(2, { execute: 'done', uwagi })],
    review: () => ({
      liczniki: {}, findings: [finding('uwaga U2.12: brak walidacji'), finding('uwaga U2.5: scribe oddal jako P3', 'KOD', 'P3')],
      uwagi: [rozliczona('U2.12', 'podjeta'), rozliczona('U2.2', 'operator'), rozliczona('U2.3', 'decyzja'), rozliczona('U2.4', 'zamknieta', 'src/b.ts:4 — zrobione'),
        rozliczona('U2.5', 'podjeta'), rozliczona('U1.1', 'zamknieta', 'x'), rozliczona('U1.2', 'zamknieta', 'x')],
    }),
  })
  // Stan po review zapisuje agent fixa: tylko w nim widac uwagi podjete.
  const poReview = r.stany.find((s) => s.fazy[1].fix === 'pending')
  assert.ok(poReview)
  assert.deepEqual(statusy(poReview.fazy[1].uwagi), {
    'U2.1': 'otwarta', 'U2.2': 'operator', 'U2.3': 'decyzja', 'U2.4': 'zamknieta', 'U2.5': 'otwarta', 'U2.12': 'podjeta',
  }, 'U2.5 nie doszla na liste fixa, wiec nikt by jej nie naprawil')
  assert.deepEqual(statusy(poReview.fazy[0].uwagi), { 'U1.1': 'zamknieta', 'U1.2': 'operator' }, 'rozliczona uwaga nie zmienia statusu')
  assert.deepEqual(poReview.fazy[1].uwagi.map((/** @type {Uwaga} */ u) => u.tresc), ['tresc U2.1', '', '', '', 'tresc U2.5', 'tresc U2.12'], 'rozliczona uwaga nie powieksza stanu')
  assert.ok(r.logi.some((l) => l.includes('U2.4 zamknieta (src/b.ts:4 — zrobione)')))
})

test('review bez raportu (brak recenzentow, pad scribe\'a) nie rozlicza uwag', async () => {
  for (const pola of [{ brakReviewerow: { osie: ['security'], zIlu: 2 } }, { scribeFail: true }]) {
    const r = await autopilot({ fazy: [faza(2, { execute: 'done', uwagi: [uwaga('U2.1')] })], review: () => ({ liczniki: {}, findings: [], uwagi: [rozliczona('U2.1', 'zamknieta', 'x')], ...pola }) })
    assert.equal(r.wynik.status, 'STOP')
    assert.deepEqual(r.uwagi(2), [uwaga('U2.1')])
  }
})

const PODJETE = ['U2.1', 'U2.2', 'U2.3'].map((id) => uwaga(id, 'podjeta'))
const DO_FIXA = { execute: 'done', review: 'done', fix: 'pending', otwarteFindingi: PODJETE.map((u) => finding(`uwaga ${u.id}: x`)) }
const NIENAPRAWIONE = ['uwaga U2.2: src/a.ts:1 — brak uslugi', 'OPERATOR: uwaga U2.3: src/c.ts:9 — zostawic?']
const KONTROLA_Z_POZYCJA = { listy: { 'K-1': { sprawdzono: '', pozycje: [{ plik: 'src/a.ts:1', opis: 'x' }] } }, bramki: { sprawdzono: '', pozycje: [] } }

/** Statusy uwag fazy 2 po fixie z podanym wynikiem. @param {Obiekt} fix @param {Record<string, unknown>} [agenci] */
async function poFixie(fix, agenci = {}) {
  const r = await autopilot({ fazy: [faza(2, { ...DO_FIXA, uwagi: PODJETE })], agenci: { 'fix:faza-2': { ...FIX_OK, ...fix }, ...agenci } })
  return { ...r, statusy: statusy(r.uwagi(2)) }
}

test('po fixie: bez wpisu zamknieta, z wpisem z powrotem otwarta, z wpisem operatora decyzja z wierszem w known-issues', async () => {
  const oczekiwane = { 'U2.1': 'zamknieta', 'U2.2': 'otwarta', 'U2.3': 'decyzja' }
  const niesprawdzona = { walidacja: 'NIE-URUCHOMIONO', walidacjaPrzyczyna: 'sandbox' }
  /** @type {[string, Obiekt, Record<string, unknown>][]} */
  const drogi = [
    ['zwykle zakonczenie', {}, {}], ['walidacja fixa nieuruchomiona', niesprawdzona, {}],
    ['walidacja tury poprawkowej nieuruchomiona', {}, { 'fix:kontrola': KONTROLA_Z_POZYCJA, 'fix:poprawka': { ...FIX_OK, ...niesprawdzona } }],
  ]
  for (const [opis, pola, agenci] of drogi) {
    const r = await poFixie({ nienaprawione: NIENAPRAWIONE, nierozwiazaneP2: 1, ...pola }, agenci)
    assert.deepEqual(r.statusy, oczekiwane, opis)
    assert.equal(r.uwagi(2)[1].tresc, 'tresc U2.2')
    const zapisy = r.wywolania.filter((w) => w.etykieta === 'decyzje:zapis:faza-2')
    assert.equal(zapisy.length, 1, `${opis}: jeden zapis decyzji fixa`)
    assert.ok(zapisy[0].prompt.includes('- [DECYZJA · faza 2 · fix] uwaga U2.3: src/c.ts:9 — zostawic?'))
  }
  const wczesniejsza = await autopilot({ fazy: [faza(1, { ...DONE, uwagi: [uwaga('U1.1'), uwaga('U1.2', 'podjeta')] }), faza(2, DO_FIXA)] })
  assert.deepEqual(statusy(wczesniejsza.uwagi(1)), { 'U1.1': 'otwarta', 'U1.2': 'zamknieta' }, 'uwaga podjeta z wczesniejszej fazy')
})

// Recenzja IU-9: uwaga zamknieta mimo nierozwiazanego findingu znika bez sladu, a otwarta wraca najwyzej w nastepnym review.
test('po fixie: wpis zapisany inaczej albo bez wskazania uwagi nie zamyka jej', async () => {
  const jeden = async (/** @type {string} */ w, nierozwiazaneP2 = 1) => (await poFixie({ nienaprawione: [w], nierozwiazaneP2 })).statusy
  for (const w of ['uwaga U2.1: uwaga U2.2: src/a.ts — brak uslugi', '**uwaga U2.1**, u2.2 — brak uslugi', 'uwaga: U2.1 i U2.2', 'src/a.ts:1 — uwagi U2.1, U2.2']) {
    assert.deepEqual(await jeden(w), { 'U2.1': 'otwarta', 'U2.2': 'otwarta', 'U2.3': 'zamknieta' }, w)
  }
  assert.deepEqual(await jeden('OPERATOR: uwaga U2.1: uwaga U2.2: src/a.ts:1 — limit?', 0), { 'U2.1': 'decyzja', 'U2.2': 'decyzja', 'U2.3': 'zamknieta' })
  for (const w of ['OPERATOR: uwaga U2.1, U2.2: limit?', 'OPERATOR: U2.1 i U2.2 — limit?', 'OPERATOR: uwagi U2.1, U2.2: limit?']) {
    assert.deepEqual(await jeden(w, 0), { 'U2.1': 'decyzja', 'U2.2': 'decyzja', 'U2.3': 'zamknieta' }, w)
  }
  // Orkiestrator zapisuje jako decyzje tylko wpis zaczynajacy sie od „OPERATOR:”; przy kazdym innym wiersz nie powstaje.
  for (const w of ['**OPERATOR:** uwaga U2.1: limit?', '- OPERATOR: uwaga U2.1: limit?', 'uwaga U2.1: OPERATOR: limit?']) {
    const r = await poFixie({ nienaprawione: [w] })
    assert.deepEqual([r.statusy['U2.1'], r.prompt('decyzje:zapis')], ['otwarta', ''], w)
  }
  assert.deepEqual((await poFixie({ nienaprawione: ['uwaga U2.1: x', 'OPERATOR: uwaga U2.1: y'] })).statusy['U2.1'], 'otwarta', 'druga czesc uwagi zostala nienaprawiona')
  assert.deepEqual(await jeden('uwaga U2.12: x'), { 'U2.1': 'zamknieta', 'U2.2': 'zamknieta', 'U2.3': 'zamknieta' }, 'U2.12 to nie U2.1')
  assert.deepEqual(await jeden('uwaga U2.2: x', 2), { 'U2.1': 'otwarta', 'U2.2': 'otwarta', 'U2.3': 'otwarta' }, 'dwa nierozwiazane, jeden wpis')
  assert.deepEqual(await jeden('OPERATOR: src/z.ts:1 — inna sprawa, zob. U2.1', 0), { 'U2.1': 'otwarta', 'U2.2': 'zamknieta', 'U2.3': 'zamknieta' }, 'wzmianka w cudzej decyzji')
  const wszystkie = { 'U2.1': 'otwarta', 'U2.2': 'otwarta', 'U2.3': 'otwarta' }
  assert.deepEqual(await jeden('src/a.ts:1 — brak uslugi'), wszystkie, 'nie wiadomo, ktorej uwagi dotyczy')
  assert.deepEqual((await poFixie({ nierozwiazaneP2: 2 })).statusy, wszystkie, 'nierozwiazane P2 bez zadnego wpisu')
  assert.deepEqual((await poFixie({ nienaprawione: NIENAPRAWIONE }, { 'decyzje:zapis': null })).statusy, { 'U2.1': 'zamknieta', 'U2.2': 'otwarta', 'U2.3': 'otwarta' }, 'decyzja bez zapisu')
  assert.equal((await poFixie({ nienaprawione: NIENAPRAWIONE, walidacja: 'NIE-URUCHOMIONO' }, { 'decyzje:zapis': null })).statusy['U2.3'], 'otwarta', 'decyzja bez zapisu przy STOP-ie')
})

test('fix, ktory wroci do tych samych findingow, zostawia uwagi podjete', async () => {
  /** @type {[Obiekt, Record<string, unknown>][]} */
  const drogi = [
    [{ walidacja: 'FAIL' }, {}], [{ nierozwiazaneP1: 1 }, {}], [{ plikiBinarne: ['src/a.ts'] }, {}],
    [{}, { 'fix:kontrola': KONTROLA_Z_POZYCJA, 'fix:poprawka': { ...FIX_OK, walidacja: 'FAIL' } }],
  ]
  for (const [pola, agenci] of drogi) {
    const r = await poFixie({ nienaprawione: NIENAPRAWIONE, ...pola }, agenci)
    assert.equal(r.wynik.status, 'STOP')
    assert.deepEqual(r.uwagi(2), PODJETE, JSON.stringify(pola))
  }
})

test('review dostaje otwarte uwagi swojej fazy i faz wczesniejszych, bez rozliczonych i bez pozniejszych', async () => {
  const r = await autopilot({
    fazy: [
      faza(2, { ...DONE, uwagi: [uwaga('U2.1'), uwaga('U2.2', 'zamknieta'), uwaga('U2.3', 'decyzja')] }), faza(3, { ...DONE, uwagi: [uwaga('U3.1'), uwaga('U3.2', 'operator')] }),
      faza(4), faza(5, { ...DONE, uwagi: [uwaga('U5.1')] }),
    ],
    execute: () => wykonana([nowa('U4.1')]),
  })
  assert.deepEqual(r.argumenty['dev-docs-review-wf'][0].uwagi, [uwaga('U2.1'), uwaga('U3.1'), uwaga('U4.1')])
  const bezPola = await autopilot({ fazy: [faza(1, DONE), faza(2, { execute: 'done' })] })
  assert.deepEqual(bezPola.argumenty['dev-docs-review-wf'][0].uwagi, [], 'zadanie rozpoczete przed zmiana')
})

test('decyzja i pozycja operatora z uwagi nie zmieniaja bramki fazy', async () => {
  const r = await autopilot({
    fazy: [faza(2, { execute: 'done', uwagi: [uwaga('U2.1'), uwaga('U2.2')] })],
    review: () => ({ liczniki: {}, findings: [finding('uwaga U2.1: a', 'OPERATOR'), finding('uwaga U2.2: b', 'DECYZJA')], uwagi: [rozliczona('U2.1', 'operator'), rozliczona('U2.2', 'decyzja')] }),
  })
  assert.equal(r.wynik.raporty[0].gate, 'CZYSTE')
  assert.deepEqual(statusy(r.uwagi(2)), { 'U2.1': 'operator', 'U2.2': 'decyzja' })
})

test('polecenie naprawy: linia o wpisie z prefiksem uwagi', async () => {
  const r = await autopilot({ fazy: [faza(2, { ...DO_FIXA, uwagi: PODJETE })] })
  assert.ok(r.prompt('fix:faza-2').includes('Dla każdego findingu, którego opis zaczyna się od „uwaga U”, a którego nie naprawiłeś (także gdy zapisujesz go w known-issues jako nierozwiązane P2), dodaj wpis w `nienaprawione` z tym prefiksem i numerem (także po prefiksie OPERATOR:), bo po nim orkiestrator rozlicza uwagę.'))
  assert.match(r.prompt('fix:faza-2'), /Finding zamkniety bez zmiany kodu \(nieaktualny\) albo przeniesiony na reczne\s+poleceniem e2e\.mjs manual nie dostaje wpisu/)
})

// Limit konta tuz po domknieciu: na dysku zostaje stan z polecenia domkniecia, a swiezy run czyta tylko jego.
test('stan zapisywany przez domkniecie fazy ma juz jej uwagi, liczone ta sama funkcja co w autopilocie', async () => {
  const stan = { fazy: [faza(1, { ...DONE, uwagi: [uwaga('U1.1')] }), faza(2, { execute: 'done', uwagi: [uwaga('U2.1'), uwaga('U2.2', 'otwarta', { iu: 'IU-9' })] })] }
  const { wywolania } = await uruchomWorkflow('dev-docs-execute-wf', { sciezka: 'docs/active/x', faza: 2, stanPoExecute: JSON.stringify(stan), uwagaOdNumeru: 3 }, (etykieta) => {
    if (etykieta.startsWith('planner:')) return { fazaNumer: 2, fale: [['IU-1']], poza: false, baza: BAZA, iu: [{ id: 'IU-1', nazwa: 'x', agentType: 'feature-builder-data', pliki: ['a'], prompt: 'p' }] }
    return etykieta.startsWith('build:') ? { id: 'IU-1', status: 'completed', pliki: ['a'], doPodjecia: ['tresc U2.3'] } : null
  })
  const zapis = /--- POCZATEK STANU ---\n([\s\S]*?)\n--- KONIEC STANU ---/.exec(wywolania.at(-1)?.prompt ?? '')
  const fazy = JSON.parse(zapis?.[1] ?? '{}').fazy
  assert.deepEqual(fazy[1].uwagi, [uwaga('U2.2', 'otwarta', { iu: 'IU-9' }), uwaga('U2.3')])
  assert.deepEqual(fazy[0].uwagi, [uwaga('U1.1')])
  const funkcja = (/** @type {string} */ wf) => /function uwagiPoExecute\([\s\S]*?\n\}\n/.exec(readFileSync(resolve(KATALOG, `../${wf}.js`), 'utf8'))?.[0]
  assert.ok(funkcja('dev-autopilot-wf'))
  assert.equal(funkcja('dev-docs-execute-wf'), funkcja('dev-autopilot-wf'))
})

// ── Kontrola koncowa (IU-10) ─────────────────────────────────────────────────
const ZOSTALE = [
  faza(2, { ...DONE, uwagi: [uwaga('U2.1'), uwaga('U2.2', 'podjeta', { rodzaj: 'nastepny-krok' }), uwaga('U2.3', 'zamknieta', { tresc: '' })] }),
  faza(3, { ...DONE, uwagi: [uwaga('U3.1', 'otwarta', { tresc: 'src/c.ts — brak\n  testu' }), uwaga('U3.2')] }),
]
const etykiety = (/** @type {{ wywolania: { etykieta: string }[] }} */ r) => r.wywolania.map((w) => w.etykieta)
const wpis = (/** @type {string} */ id, /** @type {string} */ wynik, dowod = 'src/a.ts:5', pytanie = /** @type {string | null} */ (null)) => ({ id, wynik, dowod, pytanie })

test('kontrola koncowa: bez otwartych uwag agent nie rusza', async () => {
  for (const fazy of [[faza(1, DONE)], [faza(1, { ...DONE, uwagi: [uwaga('U1.1', 'decyzja'), uwaga('U1.2', 'operator'), uwaga('U1.3', 'zamknieta')] })]]) {
    const r = await autopilot({ fazy, kontrola: { uwagi: [] } })
    assert.ok(etykiety(r).includes('walidacja-koncowa'))
    assert.ok(!etykiety(r).some((e) => e.startsWith('uwagi:') || e.startsWith('decyzje:')))
  }
})

test('kontrola koncowa: wynik z dowodem zamyka uwage, otwarta daje wiersz decyzji w fazie pochodzenia, przed walidacja', async () => {
  const r = await autopilot({
    fazy: ZOSTALE,
    kontrola: { uwagi: [wpis('U2.1', 'zrobiona'), wpis('U2.2', 'nieaktualna', 'plik usuniety w fazie 3'), wpis('U3.1', 'otwarta', 'src/c.ts:9', 'Dopisać test wygaśnięcia sesji?'), wpis('U3.2', 'zrobiona', ' ')] },
  })
  const kontrola = r.wywolania.find((w) => w.etykieta === 'uwagi:kontrola')
  assert.ok(kontrola)
  assert.ok(kontrola.prompt.includes('\n- U2.1 (IU-1, do podjecia): tresc U2.1\n- U2.2 (IU-1, nastepny krok): tresc U2.2\n- U3.1 (IU-1, do podjecia): src/c.ts — brak testu\n- U3.2 ('))
  const schemat = new Ajv({ strict: false }).compile(kontrola.opcje.schema)
  assert.equal(schemat({ uwagi: [wpis('U2.1', 'zrobiona')] }), true)
  assert.equal(schemat({ uwagi: [{ id: 'U2.1', wynik: 'zrobiona' }] }), false, 'zamkniecie bez dowodu')
  assert.deepEqual([statusy(r.uwagi(2)), statusy(r.uwagi(3))], [{ 'U2.1': 'zamknieta', 'U2.2': 'zamknieta', 'U2.3': 'zamknieta' }, { 'U3.1': 'decyzja', 'U3.2': 'decyzja' }])
  const zapisy = r.wywolania.filter((w) => w.etykieta.startsWith('decyzje:zapis'))
  assert.deepEqual(zapisy.map((w) => w.etykieta), ['decyzje:zapis:faza-3'])
  assert.ok(zapisy[0].prompt.includes(`--- POCZATEK WIERSZY ---
- [DECYZJA · faza 3 · uwaga buildera] src/c.ts:9 — Dopisać test wygaśnięcia sesji? (uwaga U3.1: src/c.ts — brak testu)
- [DECYZJA · faza 3 · uwaga buildera] uwaga U3.2: tresc U3.2 — kontrola końcowa uwag nie rozstrzygnęła
--- KONIEC WIERSZY ---`))
  assert.match(zapisy[0].prompt, /przy znaczniku uwaga buildera zostala uwaga agenta budujacego, ktorej zaden recenzent nie rozliczyl/)
  // Zamknieta uwaga zostawia w stanie (archiwum zadania) i w logu tresc z dowodem: innego sladu po tej kontroli nie ma.
  assert.deepEqual(r.uwagi(2).slice(0, 2).map((/** @type {Uwaga} */ u) => u.tresc), ['tresc U2.1 · zrobiona: src/a.ts:5', 'tresc U2.2 · nieaktualna: plik usuniety w fazie 3'])
  assert.ok(r.logi.includes('Uwaga U2.1: zamknieta — tresc U2.1 · zrobiona: src/a.ts:5'))
  const kolejnosc = etykiety(r)
  assert.ok(kolejnosc.indexOf('decyzje:zapis:faza-3') < kolejnosc.indexOf('walidacja-koncowa'), 'walidacja czyta decyzje z pliku')

  const wznowiony = await autopilot({ fazy: r.ostatni.fazy, kontrola: { uwagi: [] } })
  assert.ok(!etykiety(wznowiony).some((e) => e.startsWith('uwagi:')), 'wznowiony run nie powtarza kontroli')
})

test('kontrola koncowa bez wyniku (takze po ponowieniu): kazda otwarta uwaga jest decyzja operatora', async () => {
  const r = await autopilot({ fazy: ZOSTALE, kontrola: null })
  assert.deepEqual(etykiety(r).filter((e) => e.startsWith('uwagi:') || e.startsWith('decyzje:')), ['uwagi:kontrola', 'uwagi:kontrola:retry', 'decyzje:zapis:faza-2', 'decyzje:zapis:faza-3'])
  assert.deepEqual([statusy(r.uwagi(2)), statusy(r.uwagi(3))], [{ 'U2.1': 'decyzja', 'U2.2': 'decyzja', 'U2.3': 'zamknieta' }, { 'U3.1': 'decyzja', 'U3.2': 'decyzja' }])
  assert.ok(r.prompt('decyzje:zapis:faza-2').includes('- [DECYZJA · faza 2 · uwaga buildera] uwaga U2.1: tresc U2.1 — kontrola końcowa uwag nie rozstrzygnęła\n- [DECYZJA · faza 2 · uwaga buildera] uwaga U2.2:'))
  // Uwaga pominieta przez agenta nie moze zniknac razem z tymi, ktore rozliczyl.
  const niepelna = await autopilot({ fazy: ZOSTALE, kontrola: { uwagi: [wpis('U2.1', 'zrobiona'), wpis('U2.2', 'zrobiona'), wpis('U3.1', 'zrobiona'), wpis('U9.9', 'zrobiona')] } })
  assert.deepEqual(statusy(niepelna.uwagi(3)), { 'U3.1': 'zamknieta', 'U3.2': 'decyzja' })
})

test('kontrola koncowa: wpis niepelny, zdublowany albo z numerem zapisanym inaczej nie gubi uwagi ani pytania', async () => {
  const jedna = async (/** @type {unknown[]} */ uwagi) => {
    const r = await autopilot({ fazy: [faza(2, { ...DONE, uwagi: [uwaga('U2.1')] })], kontrola: { uwagi } })
    return [r.uwagi(2)[0].status, /- \[DECYZJA[^\n]*/.exec(r.prompt('decyzje:zapis'))?.[0]?.replace('- [DECYZJA · faza 2 · uwaga buildera] ', '') ?? null]
  }
  const bezRozstrzygniecia = 'uwaga U2.1: tresc U2.1 — kontrola końcowa uwag nie rozstrzygnęła'
  assert.deepEqual(await jedna([wpis('U2.10', 'zrobiona')]), ['decyzja', bezRozstrzygniecia], 'U2.10 to nie U2.1')
  for (const id of ['u2.1', 'uwaga U2.1', ' U2.1 ']) assert.deepEqual(await jedna([wpis(id, 'zrobiona')]), ['zamknieta', null], id)
  assert.deepEqual(await jedna([wpis('U2.1', 'zrobiona'), wpis('U2.1', 'otwarta', 'src/b.ts:1', 'Zostawić limit?')]), ['decyzja', 'src/b.ts:1 — Zostawić limit? (uwaga U2.1: tresc U2.1)'])
  assert.deepEqual(await jedna([wpis('U2.1', 'otwarta', '', 'Kto założy konto u dostawcy?')]), ['decyzja', 'Kto założy konto u dostawcy? (uwaga U2.1: tresc U2.1)'], 'czynnosc czlowieka nie ma miejsca w kodzie')
  assert.deepEqual(await jedna([wpis('U2.1', 'otwarta', 'src/b.ts:1', '  ')]), ['decyzja', 'src/b.ts:1 (uwaga U2.1: tresc U2.1)'])
  assert.deepEqual(await jedna([wpis('U2.1', 'otwarta', ' ', null)]), ['decyzja', bezRozstrzygniecia])
  const bezTablicy = await autopilot({ fazy: [ZOSTALE[0]], kontrola: { uwagi: 'U2.1 zrobiona' } })
  assert.equal(bezTablicy.uwagi(2)[0].status, 'decyzja')
})

test('polecenie kontroli: kiedy zamyka, kiedy pyta i gdzie szuka wczesniejszych ocen', async () => {
  const p = (await autopilot({ fazy: ZOSTALE, kontrola: null })).prompt('uwagi:kontrola').replace(/\s+/g, ' ')
  for (const zdanie of [
    'Plikow nie zmieniasz.', "grep -n 'uwaga U' docs/active/x/review-faza-*.md", 'jej linia w pliku zadan jest odhaczona albo ma "Operator:", "[Manual]" lub "[E2E]"',
    '(nieodhaczona linia "Test:" albo "Weryfikacja:" bez znacznika nie trafia do operatora, wiec na niej nie zamykasz)',
    'usterka istniejacego testu (atrapa, data, nazwa), gdy zachowanie jest sprawdzone. Brak testu danych, uprawnien albo platnosci i niewykonane sprawdzenie zachowania to otwarta.', 'takze gdy usterka jest w known-issues.md jako nierozwiazane P2', 'Czynnosc czlowieka (konto, zmienna, retest): pytanie mowi, co i kiedy zrobic',
    'pytanie zaczyna sie od "Po wdrożeniu: "', 'otwarta, gdy zostaje choc jedna', 'Uwagi, ktorej nie potrafisz rozstrzygnac, nie zamykasz: wynik otwarta.',
  ]) assert.ok(p.includes(zdanie), zdanie)
})

test('kontrola koncowa: stan ostatniej fazy idzie na dysk przed kontrola', async () => {
  const r = await autopilot({ fazy: [faza(2, { ...DO_FIXA, uwagi: PODJETE })], kontrola: { uwagi: [] }, agenci: { 'fix:faza-2': { ...FIX_OK, nienaprawione: ['uwaga U2.2: x'] } } })
  const e = etykiety(r)
  assert.ok(e.indexOf('stan:zapis') !== -1 && e.indexOf('stan:zapis') < e.indexOf('uwagi:kontrola'))
  assert.deepEqual([r.stany.find((s) => s.fazy[0].fix === 'done')?.fazy[0].uwagi[1].status, r.uwagi(2)[1].status], ['otwarta', 'decyzja'])
})

test('kontrola koncowa: nieudany zapis wiersza trafia do wyniku runu', async () => {
  const r = await autopilot({ fazy: [ZOSTALE[0]], kontrola: null, agenci: { 'decyzje:zapis': null } })
  assert.deepEqual(r.wynik.decyzjeNiezapisane.length, 2)
  assert.match(r.wynik.decyzjeNiezapisane[0], /^\[DECYZJA · faza 2 · uwaga buildera\] uwaga U2\.1:/)
  assert.deepEqual(statusy(r.uwagi(2)), { 'U2.1': 'otwarta', 'U2.2': 'otwarta', 'U2.3': 'zamknieta' }, 'wznowiony run zapisze je jeszcze raz')
  assert.equal(r.uwagi(2)[0].tresc, 'tresc U2.1')
  const czesciowo = await autopilot({ fazy: [ZOSTALE[0]], kontrola: { uwagi: [wpis('U2.1', 'zrobiona')] }, agenci: { 'decyzje:zapis': null } })
  assert.deepEqual(statusy(czesciowo.uwagi(2)), { 'U2.1': 'zamknieta', 'U2.2': 'otwarta', 'U2.3': 'zamknieta' }, 'nieudany zapis nie otwiera zamknietej')
})

// ── Review fazy ──────────────────────────────────────────────────────────────
const DOSSIER = { pliki: [{ plik: 'src/a.ts', czegoDotyczy: 'dodany (+1)' }], warstwy: { ui: false, dane: false, typowanie: true, nowyModul: false }, e2eCheckboxy: 0 }

/**
 * Cale review-wf: recenzenci z `osie` (reszta bez findingow), dedup z `duplikaty`, sceptyk potwierdza, scribe oddaje findingi z polecenia.
 * @param {{ uwagi?: unknown, osie?: Record<string, Obiekt>, duplikaty?: number[][], scribe?: boolean, args?: Obiekt, werdykt?: string, oddane?: (f: Finding) => Finding }} p
 */
async function review({ uwagi, osie = {}, duplikaty = [], scribe = true, args = {}, werdykt = 'AGREE', oddane = (f) => f }) {
  return uruchomWorkflow('dev-docs-review-wf', { sciezka: 'docs/active/x', faza: 4, dossier: DOSSIER, srodowiskoE2E: 'pominieto', uwagi, ...args }, (etykieta, prompt) => {
    if (etykieta.startsWith('review:')) return { findings: [], ...osie[etykieta.slice('review:'.length)] }
    if (etykieta === 'dedup:semantyczny') return { duplikaty }
    if (etykieta.startsWith('verify-batch:')) return { werdykty: [0, 1, 2, 3].map((indeks) => ({ indeks, etykieta: werdykt, dowod: 'src/a.ts:1', uzasadnienie: '' })) }
    if (etykieta.endsWith(':inspekcja')) return { kompletny: true, raportSciezka: 'r.md', e2e: { passed: 0, failed: 0, skipped: 0 } }
    if (!etykieta.startsWith('scribe:') || !scribe) return null
    return { fazaNumer: 4, findings: JSON.parse(/Findings \(JSON\):\n([\s\S]*?)\n\nPrzebiegi/.exec(prompt)?.[1] ?? '[]').map(oddane), liczniki: {}, severityGate: 'CZYSTE', raportSciezka: 'r.md' }
  })
}

test('review: blok uwag tylko w poleceniu recenzenta zgodnosci; bez uwag bloku nie ma', async () => {
  const { wywolania } = await review({ uwagi: [uwaga('U2.1'), uwaga('U3.2', 'otwarta', { iu: 'IU-8', rodzaj: 'nastepny-krok', tresc: 'linia 1\n  linia 2' })] })
  const zBlokiem = wywolania.filter((w) => w.prompt.includes('=== UWAGI AGENTÓW BUDUJĄCYCH ==='))
  assert.deepEqual(zBlokiem.map((w) => w.etykieta), ['review:spec-compliance'])
  assert.ok(zBlokiem[0].prompt.includes('\n- U2.1 (IU-1, do podjecia): tresc U2.1\n- U3.2 (IU-8, nastepny krok): linia 1 linia 2\n'))
  assert.ok(wywolania.filter((w) => w.etykieta.startsWith('review:')).length > 1, 'recenzentow jest wiecej niz jeden')
  for (const uwagi of [undefined, []]) {
    assert.ok((await review({ uwagi })).wywolania.every((w) => !w.prompt.includes('UWAGI AGENTÓW')))
  }
  // db-sync wgral migracje przed review: „migracja niezastosowana” nie moze isc do operatora jako sprawdzenie do wykonania.
  const zMigracjami = /Migracje z repo sa wgrane na baze e2e przed tym review/
  assert.doesNotMatch(zBlokiem[0].prompt, zMigracjami)
  const poSync = await review({ uwagi: [uwaga('U2.1')], args: { advisors: { status: 'ok', bledy: [], ostrzezenia: [], detal: '' } } })
  assert.match(poSync.wywolania.find((w) => w.etykieta === 'review:spec-compliance')?.prompt ?? '', zMigracjami)
})

const zgodnosc = (/** @type {Finding[]} */ findings, uwagiZamkniete = /** @type {unknown[]} */ ([])) => ({ 'spec-compliance': { findings, uwagiZamkniete } })
const rozliczenie = (/** @type {{ wynik: Obiekt }} */ r) => Object.fromEntries(r.wynik.uwagi.map((/** @type {Uwaga} */ u) => [u.id, u.status]))

test('rozliczenie uwag: status z potwierdzonych findingow, zamkniecie tylko z powodem, reszta poza wynikiem', async () => {
  const uwagi = ['U2.1', 'U2.2', 'U2.3', 'U2.4', 'U2.5', 'U2.6', 'U2.7', 'U2.12'].map((id) => uwaga(id))
  const osie = zgodnosc([
    finding('uwaga U2.12: brak walidacji'), finding('uwaga U2.2: sprawdz na iPhonie', 'OPERATOR', 'P3'), finding('uwaga U2.3: nowa zaleznosc?', 'DECYZJA'), finding('uwaga U2.6: nit', 'KOD', 'P3'),
    finding('uwaga U2.7: a', 'OPERATOR'), finding('uwaga U2.7: b', 'DECYZJA'), finding('zwykly finding, w tresci uwaga U2.4: nie liczy sie'), finding('uwaga U9.9: nieznana'),
  ], [{ id: 'u2.5', powod: 'src/b.ts:4 — zrobione' }, { id: 'U2.12', powod: 'finding wygrywa' }, { id: 'U2.4', powod: ' ' }])
  for (const scribe of [true, false]) {
    const r = await review({ uwagi, osie, scribe })
    assert.deepEqual(rozliczenie(r), { 'U2.12': 'podjeta', 'U2.2': 'operator', 'U2.3': 'decyzja', 'U2.5': 'zamknieta', 'U2.6': 'zamknieta', 'U2.7': 'decyzja' }, `scribe: ${scribe}`)
    const raport = r.wywolania.find((w) => w.etykieta === 'scribe:faza-4')?.prompt ?? ''
    assert.ok(raport.includes('"## Uwagi agentow budujacych zamkniete w review" z tymi liniami 1:1:\n   - U2.5: tresc U2.5 · zamknieta: src/b.ts:4 — zrobione\n   - U2.6: tresc U2.6 · zamknieta: P3 w known-issues\n'))
  }
  assert.deepEqual((await review({ uwagi: [], osie })).wynik.uwagi, [], 'recenzent bez bloku uwag nie rozlicza niczego')
  const obalony = await review({ uwagi, osie: zgodnosc([finding('uwaga U2.1: x')]), werdykt: 'DISAGREE_EVIDENCE' })
  assert.deepEqual(rozliczenie(obalony), {}, 'finding obalony przez sceptyka zostawia uwage otwarta')
  const oslabiony = await review({ uwagi, osie: zgodnosc([finding('uwaga U2.1: x')]), werdykt: 'DISAGREE_CONCERN' })
  assert.deepEqual(rozliczenie(oslabiony), { 'U2.1': 'zamknieta' }, 'P3 stoi w known-issues')
  const p1 = await review({ uwagi, osie: zgodnosc([finding('uwaga U2.1: x', 'KOD', 'P1')]) })
  assert.match(p1.wynik.findings[0].opis, /^\[NIEZWERYFIKOWANY[^\]]*\] uwaga U2\.1: x$/)
  assert.deepEqual(rozliczenie(p1), { 'U2.1': 'podjeta' }, 'adnotacja przed identyfikatorem')
})

// Zgubiony identyfikator dawal te sama pozycje operatora w review kazdej nastepnej fazy.
test('identyfikator zapisany inaczej niz w roli jest rozpoznany i sprowadzony do jednej postaci', async () => {
  const uwagi = [uwaga('U2.1'), uwaga('U2.3')]
  const opis = async (/** @type {string} */ o) => (await review({ uwagi, osie: zgodnosc([finding(o, 'OPERATOR')]) })).wynik
  for (const o of ['**uwaga U2.1:** „Zapisz” nie dziala', 'Uwaga u2.1 — „Zapisz” nie dziala', 'uwaga U2.1 (IU-1, do podjecia): „Zapisz” nie dziala', 'U2.1: „Zapisz” nie dziala', '„uwaga U2.1:” „Zapisz” nie dziala', 'uwaga nr U2.1: „Zapisz” nie dziala',
    '[P2] [KOD] uwaga U2.1: „Zapisz” nie dziala', 'uwaga „U2.1”: „Zapisz” nie dziala', 'uwaga `U2.1`: „Zapisz” nie dziala', '1. uwaga U2.1: „Zapisz” nie dziala']) {
    const w = await opis(o)
    assert.deepEqual([w.findings[0].opis, w.uwagi], ['uwaga U2.1: „Zapisz” nie dziala', [rozliczona('U2.1', 'operator')]], o)
  }
  // Tresc po identyfikatorze zostaje co do znaku.
  for (const reszta of ['`src/a.ts` nie ma testu', '-1 zwracane zamiast null', '*.env w repo', '--force w skrypcie', 'U2.3 jest zrobiona, ta nie']) for (const lacznik of [':', ' —']) {
    const w = await opis(`uwaga U2.1${lacznik} ${reszta}`)
    assert.deepEqual([w.findings[0].opis, w.uwagi.length], [`uwaga U2.1: ${reszta}`, 1])
  }
  for (const o of ['uwaga U2.1, U2.3: x', 'uwaga U2.1 i U2.3: x', 'uwaga U2.1: uwaga U2.3: x']) {
    const w = await opis(o)
    assert.deepEqual([w.findings[0].opis, rozliczenie({ wynik: w })], ['uwaga U2.1: uwaga U2.3: x', { 'U2.1': 'operator', 'U2.3': 'operator' }], o)
  }
  for (const o of ['i18n: brak klucza', 'U2.15 to nie uwaga', 'src/a.ts:1 — x']) assert.equal((await opis(o)).findings[0].opis, o)
})

// Finding z uwagi przegrywa w dedupie z opisem tej samej usterki od innego recenzenta: bez identyfikatora uwaga zostalaby otwarta.
test('dedup: identyfikator uwagi przechodzi na finding, ktory zostal, ale nie ze sprawdzenia operatora na finding do naprawy', async () => {
  const uwagi = [uwaga('U2.1'), uwaga('U3.1'), uwaga('U3.2')]
  const osie = { correctness: { findings: [finding('zapis bez walidacji', 'KOD', 'P1')] }, ...zgodnosc([finding('uwaga U2.1: brak walidacji'), finding('uwaga U3.1: brak walidacji w zapisie'), finding('uwaga U3.2: cos innego')]) }
  const razem = await review({ uwagi, osie, duplikaty: [[0, 1, 2]] })
  assert.deepEqual(razem.wynik.findings.map((/** @type {Finding} */ f) => f.opis.replace(/^\[[^\]]*\] /, '')).sort(), ['uwaga U2.1: uwaga U3.1: zapis bez walidacji', 'uwaga U3.2: cos innego'])
  assert.deepEqual(rozliczenie(razem), { 'U2.1': 'podjeta', 'U3.1': 'podjeta', 'U3.2': 'podjeta' })
  const osobno = await review({ uwagi, osie, duplikaty: [[0, 1], [0, 2]] })
  assert.deepEqual(rozliczenie(osobno), { 'U2.1': 'podjeta', 'U3.1': 'podjeta', 'U3.2': 'podjeta' }, 'dwie grupy z jednym reprezentantem')
  const operator = await review({ uwagi, osie: { correctness: osie.correctness, ...zgodnosc([finding('uwaga U2.1: sprawdz na bazie', 'OPERATOR')]) }, duplikaty: [[0, 1]] })
  assert.deepEqual(rozliczenie(operator), {}, 'fix nie zamyka sprawdzenia operatora')
  const pytanie = await review({ uwagi, osie: { correctness: { findings: [finding('nowa zaleznosc?', 'DECYZJA')] }, ...zgodnosc([finding('uwaga U2.1: brak limitu')]) }, duplikaty: [[0, 1]] })
  assert.deepEqual(rozliczenie(pytanie), { 'U2.1': 'decyzja' }, 'usterka scalona z pytaniem do operatora nie idzie do fixa w nastepnej fazie')
})

test('dedup: opis testera zostaje bez zmian, a uwaga wraca w nastepnym review', async () => {
  const opis = 'checkbox: Test: [E2E] `zapis` — serwer zwraca 500'
  const e2e = { findings: [finding(opis, 'E2E')], przebiegi: [{ checkbox: 'Test: [E2E] `zapis`', flow: 'zapis', wynik: 'FAIL', przyczyna: 'nie-dotyczy', dowod: 'x' }] }
  const r = await review({ uwagi: [uwaga('U2.1')], osie: { ...zgodnosc([finding('uwaga U2.1: zapis pada')]), e2e }, duplikaty: [[0, 1]], args: { srodowiskoE2E: 'gotowe', dossier: { ...DOSSIER, e2eCheckboxy: 1 } } })
  assert.deepEqual([r.wynik.findings.map((/** @type {Finding} */ f) => f.opis), rozliczenie(r)], [[opis], {}])
})

test('schemat recenzenta zgodnosci: uwagiZamkniete opcjonalne, z powodem', async () => {
  const { wywolania } = await review({ uwagi: [uwaga('U2.1')] })
  const schemat = new Ajv({ strict: false }).compile(wywolania.find((w) => w.etykieta === 'review:spec-compliance')?.opcje.schema)
  assert.equal(schemat({ findings: [] }), true)
  assert.equal(schemat({ findings: [], uwagiZamkniete: [{ id: 'U2.1', powod: 'x' }] }), true)
  assert.equal(schemat({ findings: [], uwagiZamkniete: [{ id: 'U2.1' }] }), false, 'zamkniecie bez powodu')
})

test('scribe zgubil poczatek opisu: identyfikator wraca na ten sam finding, a nie na inny z tego samego miejsca', async () => {
  const bezPoczatku = (/** @type {Finding} */ f) => ({ ...f, opis: f.opis.replace(/^uwaga U\d+\.\d+: /, '') })
  const uwagi = [uwaga('U2.1'), uwaga('U2.2')]
  const opisy = async (/** @type {Finding[]} */ f, oddane = bezPoczatku) => (await review({ uwagi, osie: zgodnosc(f), oddane })).wynik.findings.map((/** @type {Finding} */ x) => x.opis)
  assert.deepEqual(await opisy([finding('uwaga U2.1: brak walidacji'), finding('uwaga U2.2: zly limit')]), ['uwaga U2.1: brak walidacji', 'uwaga U2.2: zly limit'])
  // Scribe pominal finding z uwagi: numer przypiety do sasiada zamknalby uwage po naprawie czego innego.
  const pominiety = (/** @type {Finding} */ f) => (f.opis.startsWith('uwaga') ? { ...f, opis: 'zly warunek w petli' } : f)
  assert.deepEqual(await opisy([finding('uwaga U2.1: brak walidacji'), finding('zly warunek w petli')], pominiety), ['zly warunek w petli', 'zly warunek w petli'])
})

// Walidacja koncowa cofa faze do review, a rozliczonej uwagi recenzent juz nie dostaje: scribe kasowal jej pozycje z listy.
test('scribe: pozycja operatora z uwagi przezywa powtorke review, a poczatek opisu przechodzi do wiersza', async () => {
  const bez = await review({ uwagi: [] })
  const scribe = (/** @type {{ wywolania: { etykieta: string, prompt: string }[] }} */ r) => r.wywolania.find((w) => w.etykieta === 'scribe:faza-4')?.prompt ?? ''
  assert.match(scribe(bez), /stare pozycje, ktorych tu nie ma, usun\s+\(wiersze "Operator: uwaga U…" zostaja: nie wroca\)/)
  assert.doesNotMatch(scribe(bez), /zamkniete w review|przepisujesz 1:1 do wiersza/)
  const zUwagami = scribe(await review({ uwagi: [uwaga('U2.1'), uwaga('U3.4')] }))
  assert.match(zUwagami, /Poczatek "uwaga U<faza>\.<n>:" z opisu findingu przepisujesz 1:1 do wiersza, do known-issues i do pola opis wyniku/)
  assert.match(zUwagami, /Wiersze "Operator: uwaga U…" o uwagach z tego review usuwasz jak pozostale, gdy nie ma ich w findingach: U2\.1, U3\.4\./)
})

test('rola recenzenta zgodnosci: cztery reguly, dziennik, oba prefiksy i wyjatek od cytowania diffu', () => {
  const rola = readFileSync(resolve(KATALOG, '../../agents/spec-compliance-reviewer.md'), 'utf8')
  const pozycja = (/** @type {RegExp} */ wzor) => rola.split('\n').find((l) => l.startsWith('- ') && wzor.test(l)) ?? ''
  const reguly = pozycja(/Rozlicz każdą uwagę z bloku/)
  assert.match(reguly, /\(1\)[^()]*także w pliku z wcześniejszej fazy[^()]*finding P2 typu KOD z plikiem do zmiany \([^)]*P1 tylko przy danych, uprawnieniach i płatnościach\)/)
  assert.match(reguly, /\(2\)[^()]*bez środowiska, urządzenia albo usługi, oraz czynność człowieka \([^)]*\): finding typu OPERATOR[^()]*na listę odbioru/)
  assert.match(reguly, /\(3\)[^()]*decyzji poza planem, także potwierdzona w kodzie usterka sprzed zadania[^()]*: finding typu DECYZJA/)
  assert.match(reguly, /\(4\)[^()]*nieaktualna albo czekająca na późniejszą fazę: bez findingu/)
  const zamkniecie = pozycja(/uwagiZamkniete` z powodem/)
  assert.match(zamkniecie, /informacja dla jednostki, która jest już zbudowana/)
  // Nieodhaczona linia „Test:” bez znacznika nie trafia na liste odbioru: zamkniecie na jej podstawie gubiloby sprawdzenie.
  assert.match(zamkniecie, /sprawdzenie, którego linia w pliku zadań jest odhaczona albo ma `Operator:`, `\[Manual\]` lub `\[E2E\]`/)
  assert.match(zamkniecie, /Bez findingu i bez wpisu zostają trzy rodzaje uwag[^:]*: czekająca na późniejszą fazę \(także wskazówka dla jednostki jeszcze niezbudowanej\), usterka, której nie potwierdzasz ani nie wykluczasz, i sprawa zapisana w `known-issues\.md` jako nierozwiązane P2/)
  assert.match(pozycja(/`## Dziennik`/), /usterkę albo niewykonane sprawdzenie, zgłoś według tych samych reguł; odchylenia informacyjne, pozycje „do podjęcia” i następne kroki \(rozlicza je blok uwag\)[^;]*pomijasz/)
  assert.match(pozycja(/Opis findingu z uwagi/), /„uwaga U<faza>\.<n>:”[^„]*„dziennik IU-<n>:”/)
  assert.match(pozycja(/^- Cytuj w każdym findingu/), /Wyjątek: finding z uwagi albo z dziennika cytuje identyfikator uwagi albo jednostkę i `plik:linia`[^.]*także spoza diffu bieżącej fazy/)
})

// Kontrola naprawy (2026-12-21): tura poprawek z samymi opisami idzie na niskim eforcie pod osobna etykieta.
test('tura poprawek: same opisy (K-5) idą etykietą fix:poprawka:opisy, pozycja K-1 zwykłą turą', async () => {
  const opisy = { listy: { 'K-5': { sprawdzono: '', pozycje: [{ plik: 'src/a.ts:1', opis: 'komentarz opisuje stary limit' }] } }, bramki: { sprawdzono: '', pozycje: [] } }
  /** @param {unknown} kontrola @returns {Promise<string[]>} */
  const etykietyTury = async (kontrola) => (await poFixie({}, { 'fix:kontrola': kontrola, 'fix:poprawka': FIX_OK })).wywolania.map((w) => w.etykieta).filter((e) => e.startsWith('fix:poprawka'))
  assert.deepEqual(await etykietyTury(opisy), ['fix:poprawka:opisy:faza-2'])
  assert.deepEqual(await etykietyTury(KONTROLA_Z_POZYCJA), ['fix:poprawka:faza-2'])
})
