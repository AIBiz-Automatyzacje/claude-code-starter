// Fale budowania w execute-wf (analiza autopilota 2026-12, punkt 1): jednostki jednej fali buduja sie rownolegle, fale po kolei.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/fale-budowania.test.mjs
//
// DLACZEGO: planner wybieral jeden tryb dla calej fazy (serial albo parallel). Jedna jednostka z migracja, nowa zaleznoscia albo
// plikiem innej jednostki ustawiala w kolejce wszystkie: w telemetrii 9.10–20.12 buildery szly po kolei w 95 z 99 faz
// wielojednostkowych, a budowanie zajmowalo 22 z 48 minut fazy. Workflow execute biegnie tu w calosci na atrapach agentow;
// funkcje czyste (faleBudowania, blokFali, planCzesciowegoDomkniecia) sprawdza wznowienie-execute.test.mjs.

import test from 'node:test'
import assert from 'node:assert/strict'

import { uruchomWorkflow } from './atrapy-workflowow.mjs'

const BAZA = 'abc1234abc1234abc1234abc1234abc1234abc12'
const DOMKNIETA = { fazaNumer: 2, status: 'completed', iu: [], stanZapisany: true }

/** @typedef {{ id: string, status: string, pliki?: string[], pytanie?: string } | null} Wynik */

/**
 * Execute na atrapach z zapisem startu i konca kazdego buildera. Builder konczy sie dopiero po oddaniu petli zdarzen,
 * wiec buildery jednej fali zdaza wystartowac przed koncem pierwszego z nich.
 * @param {{ fale: string[][], pliki?: Record<string, string[]>, wyniki?: Record<string, Wynik> }} p
 */
async function execute({ fale, pliki = {}, wyniki = {} }) {
  const idy = fale.flat()
  const plan = { fazaNumer: 2, fale, poza: false, baza: BAZA, iu: idy.map((id) => ({ id, nazwa: id, agentType: 'feature-builder-ui', pliki: pliki[id] || [`src/${id}.tsx`], prompt: `prompt ${id}` })) }
  /** @type {string[]} */
  const zdarzenia = []
  const { wynik, wywolania, logi } = await uruchomWorkflow('dev-docs-execute-wf', { sciezka: 'docs/active/x', faza: 2 }, async (etykieta) => {
    if (etykieta.startsWith('planner:')) return plan
    if (etykieta.startsWith('domkniecie-czesciowe:')) return { zacommitowano: true, commit: 'fedcba9', schowek: null, plikiOdlozone: [], walidacja: 'PASS', powod: null }
    if (!etykieta.startsWith('build:')) return DOMKNIETA
    const id = etykieta.slice('build:'.length)
    zdarzenia.push(`start ${id}`)
    await new Promise((gotowe) => setImmediate(gotowe))
    zdarzenia.push(`koniec ${id}`)
    return id in wyniki ? wyniki[id] : { id, status: 'completed', pliki: plan.iu.find((j) => j.id === id)?.pliki }
  })
  return { wynik, zdarzenia, logi, etykiety: wywolania.map((w) => w.etykieta), prompty: new Map(wywolania.map((w) => [w.etykieta, w.prompt])) }
}

test('execute: fale po kolei, jednostki jednej fali rownolegle', async () => {
  const { wynik, zdarzenia, logi } = await execute({ fale: [['IU-1'], ['IU-2', 'IU-3'], ['IU-4']] })
  assert.equal(wynik.status, 'completed')
  assert.deepEqual(zdarzenia, ['start IU-1', 'koniec IU-1', 'start IU-2', 'start IU-3', 'koniec IU-2', 'koniec IU-3', 'start IU-4', 'koniec IU-4'])
  assert.ok(logi.includes('Fale budowania: IU-1 | IU-2 + IU-3 | IU-4'), 'log runu pokazuje uklad fal')
})

test('execute: builder w fali z innymi dostaje blok pracy w fali, builder sam w fali go nie dostaje', async () => {
  const { prompty } = await execute({ fale: [['IU-1'], ['IU-2', 'IU-3']] })
  assert.doesNotMatch(String(prompty.get('build:IU-1')), /PRACA W FALI/)
  assert.match(String(prompty.get('build:IU-2')), /^prompt IU-2\n=== PRACA W FALI ===\n[^]*\n- IU-3: src\/IU-3\.tsx\n/)
  assert.match(String(prompty.get('build:IU-3')), /\n- IU-2: src\/IU-2\.tsx\n/)
  assert.doesNotMatch(String(prompty.get('build:IU-3')), /\n- IU-3: /)
})

test('execute: wspolny plik w fali plannera rozdziela ja w JS — dwa buildery nie pisza jednego pliku naraz', async () => {
  const { zdarzenia, logi } = await execute({ fale: [['IU-1', 'IU-2']], pliki: { 'IU-1': ['src/a.tsx', 'src/trasy.ts'], 'IU-2': ['src/b.tsx', 'src/trasy.ts'] } })
  assert.deepEqual(zdarzenia, ['start IU-1', 'koniec IU-1', 'start IU-2', 'koniec IU-2'])
  assert.ok(logi.includes('Fale budowania: IU-1 | IU-2'))
})

test('execute: `blocked` w fali — fala dobiega do konca, kolejna nie startuje, ukonczone ida do domkniecia czesciowego', async () => {
  const { wynik, etykiety } = await execute({
    fale: [['IU-1'], ['IU-2', 'IU-3'], ['IU-4']],
    wyniki: { 'IU-2': { id: 'IU-2', status: 'blocked', pliki: ['src/IU-2.tsx'], pytanie: 'ktory wariant?' } },
  })
  assert.deepEqual(etykiety, ['planner:faza-2', 'build:IU-1', 'build:IU-2', 'build:IU-3', 'domkniecie-czesciowe:faza-2'])
  assert.deepEqual([wynik.status, wynik.problem], ['blocked', 'ktory wariant?'])
  assert.deepEqual(wynik.iuUkonczone, ['IU-1', 'IU-3'])
})

test('execute: builder bez wyniku w fali — kolejna fala nie startuje, wynik partial z nazwa brakujacych jednostek', async () => {
  const { wynik, etykiety } = await execute({ fale: [['IU-1', 'IU-2'], ['IU-3']], wyniki: { 'IU-2': null } })
  assert.deepEqual(etykiety, ['planner:faza-2', 'build:IU-1', 'build:IU-2', 'domkniecie-czesciowe:faza-2'])
  assert.deepEqual([wynik.status, wynik.brakOdpowiedzi], ['partial', true])
  assert.match(wynik.problem, /^builder\(y\) bez wyniku: IU-2, IU-3 /)
  // IU-1 i zabity IU-2 sa z jednej fali (niezalezne), wiec ukonczony IU-1 idzie do commita.
  assert.deepEqual(wynik.iuUkonczone, ['IU-1'])
})
