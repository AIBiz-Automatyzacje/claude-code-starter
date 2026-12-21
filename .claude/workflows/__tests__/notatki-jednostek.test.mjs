// Notatki miedzy jednostkami jednej fazy (lista wdrozen 2026-12-21, punkt 5).
//
// Uruchomienie:  node --test .claude/workflows/__tests__/notatki-jednostek.test.mjs
//
// DLACZEGO: w grudniowym runie Vibersi builderzy zostawili 183 uwagi, z ktorych 152 zamknieto bez zmiany, a 63 byly notatka dla
// kolejnej jednostki tej samej fazy. Kazda przechodzila przez recenzenta zgodnosci i skrybe. Notatke dla jednostki budowanej
// pozniej workflow dokleja teraz do jej polecenia i zamyka po jej ukonczeniu; notatka, ktorej nie da sie doreczyc, wraca do
// nastepnych krokow autora i idzie zwykla droga uwag.

import test from 'node:test'
import assert from 'node:assert/strict'

import { uruchomWorkflow } from './atrapy-workflowow.mjs'

const BAZA = 'abc1234abc1234abc1234abc1234abc1234abc12'
const DOMKNIETA = { fazaNumer: 2, status: 'completed', iu: [], stanZapisany: true }

/** @typedef {{ id?: string, status?: string, dlaJednostek?: { iu: string, tresc: string }[], nastepneKroki?: string[] | null, doPodjecia?: string[] }} Wynik */

/** @param {{ fale: string[][], wyniki?: Record<string, Wynik | null> }} p */
async function execute({ fale, wyniki = {} }) {
  const idy = fale.flat()
  const plan = { fazaNumer: 2, fale, poza: false, baza: BAZA, iu: idy.map((id) => ({ id, nazwa: `nazwa ${id}`, agentType: 'feature-builder-ui', pliki: [`src/${id}.tsx`], prompt: `prompt ${id}` })) }
  const { wynik, wywolania, logi } = await uruchomWorkflow('dev-docs-execute-wf', { sciezka: 'docs/active/x', faza: 2 }, (etykieta) => {
    if (etykieta.startsWith('planner:')) return plan
    if (etykieta.startsWith('domkniecie-czesciowe:')) return { zacommitowano: true, commit: 'fedcba9', schowek: null, plikiOdlozone: [], walidacja: 'PASS', powod: null }
    if (!etykieta.startsWith('build:')) return DOMKNIETA
    const id = etykieta.slice('build:'.length)
    if (id in wyniki && wyniki[id] === null) return null
    return { id, status: 'completed', pliki: [`src/${id}.tsx`], ...wyniki[id] }
  })
  return { wynik, logi, prompty: new Map(wywolania.map((w) => [w.etykieta, w.prompt])) }
}

test('notatka dla jednostki z pozniejszej fali trafia do jej polecenia i nie staje sie uwaga dla review', async () => {
  const { wynik, prompty, logi } = await execute({
    fale: [['IU-1'], ['IU-2'], ['IU-3']],
    wyniki: { 'IU-1': { dlaJednostek: [{ iu: 'IU-3', tresc: 'hook nazywa sie\n useOferty i zwraca unie stanu' }], nastepneKroki: ['brakuje indeksu na kolumnie status'] } },
  })
  assert.equal(wynik.status, 'completed')
  assert.match(String(prompty.get('build:IU-3')), /=== NOTATKI OD WCZESNIEJSZYCH JEDNOSTEK TEJ FAZY ===\n- od IU-1: hook nazywa sie useOferty i zwraca unie stanu\n/)
  assert.doesNotMatch(String(prompty.get('build:IU-2')), /NOTATKI OD WCZESNIEJSZYCH/)
  assert.deepEqual(wynik.uwagiBuilderow.map((/** @type {{ tresc: string }} */ u) => u.tresc), ['brakuje indeksu na kolumnie status'])
  assert.ok(logi.includes('Notatki miedzy jednostkami: 1 doreczonych i zamknietych, 0 wraca do uwag builderow'))
})

test('builder dostaje liste jednostek budowanych po nim; ostatnia fala nie dostaje bloku', async () => {
  const { prompty } = await execute({ fale: [['IU-1'], ['IU-2', 'IU-3'], ['IU-4']] })
  assert.match(String(prompty.get('build:IU-1')), /Po tobie w tej fazie buduja sie: IU-2 \(nazwa IU-2\), IU-3 \(nazwa IU-3\), IU-4 \(nazwa IU-4\)\./)
  assert.match(String(prompty.get('build:IU-2')), /Po tobie w tej fazie buduja sie: IU-4 \(nazwa IU-4\)\./)
  assert.doesNotMatch(String(prompty.get('build:IU-4')), /NOTATKI DLA KOLEJNYCH JEDNOSTEK/)
})

test('notatka bez adresata w pozniejszej fali wraca do nastepnych krokow autora', async () => {
  const { wynik, prompty } = await execute({
    fale: [['IU-1'], ['IU-2', 'IU-3']],
    wyniki: {
      'IU-2': { dlaJednostek: [{ iu: 'IU-3', tresc: 'ta sama fala' }, { iu: 'IU-1', tresc: 'fala wczesniejsza' }, { iu: 'IU-9', tresc: 'nie ma takiej' }, { iu: 'IU-3', tresc: ' brak ' }] },
    },
  })
  assert.doesNotMatch(String(prompty.get('build:IU-3')), /NOTATKI OD WCZESNIEJSZYCH/)
  assert.deepEqual(wynik.uwagiBuilderow.map((/** @type {{ iu: string, rodzaj: string, tresc: string }} */ u) => [u.iu, u.rodzaj, u.tresc]), [
    ['IU-2', 'nastepny-krok', 'dla IU-3: ta sama fala'],
    ['IU-2', 'nastepny-krok', 'dla IU-1: fala wczesniejsza'],
    ['IU-2', 'nastepny-krok', 'dla IU-9: nie ma takiej'],
  ])
})

test('adresat, ktory nie skonczyl jako completed, nie zamyka notatki: wraca do autora, takze przy przerwanym execute', async () => {
  const czesciowy = await execute({
    fale: [['IU-1'], ['IU-2']],
    wyniki: { 'IU-1': { dlaJednostek: [{ iu: '2', tresc: 'uzyj eksportu cennik' }] }, 'IU-2': { status: 'partial' } },
  })
  assert.match(String(czesciowy.prompty.get('build:IU-2')), /- od IU-1: uzyj eksportu cennik/, 'numer jednostki bez przedrostka tez trafia do adresata')
  assert.deepEqual(czesciowy.wynik.uwagiBuilderow.map((/** @type {{ tresc: string }} */ u) => u.tresc), ['dla 2: uzyj eksportu cennik'])

  const zabity = await execute({
    fale: [['IU-1'], ['IU-2']],
    wyniki: { 'IU-1': { dlaJednostek: [{ iu: 'IU-2', tresc: 'uzyj eksportu cennik' }] }, 'IU-2': null },
  })
  assert.equal(zabity.wynik.status, 'partial')
  assert.deepEqual(zabity.wynik.uwagiBuilderow.map((/** @type {{ iu: string, tresc: string }} */ u) => [u.iu, u.tresc]), [['IU-1', 'dla IU-2: uzyj eksportu cennik']])
})

test('builder zablokowany nie daje notatek, a notatki do niego wracaja do autora', async () => {
  const { wynik } = await execute({
    fale: [['IU-1'], ['IU-2'], ['IU-3']],
    wyniki: {
      'IU-1': { dlaJednostek: [{ iu: 'IU-2', tresc: 'dla zablokowanej' }] },
      'IU-2': { status: 'blocked', dlaJednostek: [{ iu: 'IU-3', tresc: 'od zablokowanej' }] },
    },
  })
  assert.equal(wynik.status, 'blocked')
  assert.deepEqual(wynik.uwagiBuilderow.map((/** @type {{ tresc: string }} */ u) => u.tresc), ['dla IU-2: dla zablokowanej'])
})

test('raport dla domkniecia niesie notatki zwrocone, a doreczonych nie powtarza', async () => {
  const { prompty } = await execute({
    fale: [['IU-1'], ['IU-2']],
    wyniki: { 'IU-1': { dlaJednostek: [{ iu: 'IU-2', tresc: 'doreczona' }, { iu: 'IU-7', tresc: 'zwrocona' }] } },
  })
  const domkniecie = String(prompty.get('domkniecie:faza-2'))
  assert.match(domkniecie, /- IU-1: completed \(nastepne kroki: dla IU-7: zwrocona\)/)
  assert.doesNotMatch(domkniecie, /doreczona/)
})
