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

/** @typedef {{ id: string, status: string, pliki?: string[], pytanie?: string, kolizjaPlikow?: string[] } | null} Wynik */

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
    const jednostka = id.replace(/:po-fali$/, '')
    zdarzenia.push(`start ${id}`)
    await new Promise((gotowe) => setImmediate(gotowe))
    zdarzenia.push(`koniec ${id}`)
    return id in wyniki ? wyniki[id] : { id: jednostka, status: 'completed', pliki: plan.iu.find((j) => j.id === jednostka)?.pliki }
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

const kolizja = (/** @type {string} */ id, /** @type {string[]} */ sporne) => ({ id, status: 'blocked', pliki: [`src/${id}.tsx`], pytanie: 'eksport w pliku sasiada', kolizjaPlikow: sporne })

test('execute: jednostka zatrzymana na pliku sasiada idzie jeszcze raz sama po fali, a run biegnie dalej', async () => {
  const { wynik, zdarzenia, prompty, logi } = await execute({
    fale: [['IU-1', 'IU-2'], ['IU-3']],
    wyniki: { 'IU-2': kolizja('IU-2', ['./src/IU-1.tsx:12']), 'IU-2:po-fali': { id: 'IU-2', status: 'completed', pliki: ['src/IU-1.tsx'] } },
  })
  assert.equal(wynik.status, 'completed')
  assert.deepEqual(zdarzenia.slice(-6), ['koniec IU-1', 'koniec IU-2', 'start IU-2:po-fali', 'koniec IU-2:po-fali', 'start IU-3', 'koniec IU-3'])
  const drugi = String(prompty.get('build:IU-2:po-fali'))
  assert.match(drugi, /^prompt IU-2\n=== PONOWIENIE PO FALI ===\n/)
  assert.match(drugi, /Potrzebna zmiana wg pierwszego podejscia: eksport w pliku sasiada/)
  assert.doesNotMatch(drugi, /PRACA W FALI/)
  assert.ok(logi.some((l) => l.startsWith('IU-2: potrzebny plik innej jednostki fali')))
})

test('execute: dwie jednostki, ktore potrzebuja nawzajem swoich plikow, ida po fali jedna po drugiej', async () => {
  const { wynik, zdarzenia } = await execute({ fale: [['IU-1', 'IU-2']], wyniki: { 'IU-1': kolizja('IU-1', ['src/IU-2.tsx']), 'IU-2': kolizja('IU-2', ['src/IU-1.tsx']) } })
  assert.equal(wynik.status, 'completed')
  assert.deepEqual(zdarzenia.slice(-4), ['start IU-1:po-fali', 'koniec IU-1:po-fali', 'start IU-2:po-fali', 'koniec IU-2:po-fali'])
})

test('execute: ponowienie jest jedno — pytanie z drugiego podejscia zatrzymuje faze jak kazdy blocked', async () => {
  const { wynik, etykiety } = await execute({
    fale: [['IU-1', 'IU-2'], ['IU-3']],
    wyniki: { 'IU-2': kolizja('IU-2', ['src/IU-1.tsx']), 'IU-2:po-fali': { ...kolizja('IU-2', ['src/IU-1.tsx']), pytanie: 'ktory wariant?' } },
  })
  assert.deepEqual(etykiety, ['planner:faza-2', 'build:IU-1', 'build:IU-2', 'build:IU-2:po-fali', 'domkniecie-czesciowe:faza-2'])
  assert.deepEqual([wynik.status, wynik.problem], ['blocked', 'ktory wariant?'])
})

test('execute: plik spoza fali albo sasiad z pytaniem do operatora — bez ponowienia, STOP z prawdziwym pytaniem', async () => {
  const obcy = await execute({ fale: [['IU-1', 'IU-2']], wyniki: { 'IU-2': kolizja('IU-2', ['src/inny.ts']) } })
  assert.deepEqual([obcy.wynik.status, obcy.etykiety.includes('build:IU-2:po-fali')], ['blocked', false])
  const pytanie = await execute({ fale: [['IU-1', 'IU-2']], wyniki: { 'IU-1': kolizja('IU-1', ['src/IU-2.tsx']), 'IU-2': { id: 'IU-2', status: 'blocked', pliki: [], pytanie: 'ktory wariant?' } } })
  assert.deepEqual([pytanie.wynik.status, pytanie.wynik.problem, pytanie.etykiety.some((e) => e.endsWith(':po-fali'))], ['blocked', 'ktory wariant?', false])
})

test('execute: sasiad albo ponowiony builder bez wyniku — partial do wznowienia, nie pytanie do operatora', async () => {
  const sasiad = await execute({ fale: [['IU-1', 'IU-2']], wyniki: { 'IU-1': null, 'IU-2': kolizja('IU-2', ['src/IU-1.tsx']) } })
  assert.deepEqual([sasiad.wynik.status, sasiad.wynik.brakOdpowiedzi, sasiad.etykiety.includes('build:IU-2:po-fali')], ['partial', true, false])
  // Zabity w ponowieniu mogl zostawic pol zmiany w pliku ukonczonego sasiada, wiec sasiad nie idzie do commita czesciowego.
  const ponowiony = await execute({ fale: [['IU-1', 'IU-2']], wyniki: { 'IU-2': kolizja('IU-2', ['src/IU-1.tsx']), 'IU-2:po-fali': null } })
  assert.deepEqual([ponowiony.wynik.status, ponowiony.wynik.brakOdpowiedzi, ponowiony.etykiety.includes('domkniecie-czesciowe:faza-2')], ['partial', true, false])
})
