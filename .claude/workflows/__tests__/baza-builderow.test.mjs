// Pole `baza` wyniku buildera (lista wdrozen 2026-12-21, punkt 4).
//
// Uruchomienie:  node --test .claude/workflows/__tests__/baza-builderow.test.mjs
//
// DLACZEGO: w grudniowym runie Vibersi brak lokalnej bazy wracal jako osobna uwaga w kazdej jednostce danych (24 ze 183 uwag),
// a kazda uwage rozlicza recenzent i skryba. Builder zwraca tryb w polu `baza`; faza dostaje jedna uwage i tylko wtedy,
// gdy SQL ktorejs jednostki nie biegl na zadnej bazie.

import test from 'node:test'
import assert from 'node:assert/strict'

import { uruchomWorkflow } from './atrapy-workflowow.mjs'

const BAZA = 'abc1234abc1234abc1234abc1234abc1234abc12'

/** @param {Record<string, Record<string, unknown>>} wyniki wynik buildera per jednostka */
async function execute(wyniki) {
  const idy = Object.keys(wyniki)
  const plan = { fazaNumer: 2, fale: idy.map((id) => [id]), poza: false, baza: BAZA, iu: idy.map((id) => ({ id, nazwa: `nazwa ${id}`, agentType: 'feature-builder-data', pliki: [`supabase/migrations/${id}.sql`], prompt: `prompt ${id}` })) }
  const { wynik } = await uruchomWorkflow('dev-docs-execute-wf', { sciezka: 'docs/active/x', faza: 2 }, (etykieta) => {
    if (etykieta.startsWith('planner:')) return plan
    if (!etykieta.startsWith('build:')) return { fazaNumer: 2, status: 'completed', iu: [], stanZapisany: true }
    const id = etykieta.slice('build:'.length)
    return { id, status: 'completed', pliki: [`supabase/migrations/${id}.sql`], ...wyniki[id] }
  })
  return wynik
}

test('jednostki bez żadnej bazy dają jedną uwagę fazy, po zwykłych uwagach builderów', async () => {
  const wynik = await execute({
    'IU-1': { baza: 'brak', doPodjecia: ['supabase/migrations/IU-1.sql — brak indeksu'] },
    'IU-2': { baza: 'tymczasowa' },
    'IU-3': { baza: 'brak' },
    'IU-4': { baza: 'nie-dotyczy' },
  })
  assert.equal(wynik.status, 'completed')
  assert.deepEqual(wynik.uwagiBuilderow.map((/** @type {{ id: string, iu: string, rodzaj: string }} */ u) => [u.id, u.iu, u.rodzaj]), [['U2.1', 'IU-1', 'do-podjecia'], ['U2.2', 'IU-1', 'do-podjecia']])
  assert.match(wynik.uwagiBuilderow[1].tresc, /^Migracje i SQL jednostek IU-1, IU-3 nie byly uruchomione na zadnej bazie/)
  assert.match(wynik.uwagiBuilderow[1].tresc, /baza-testowa\.mjs/)
})

test('baza lokalna, tymczasowa albo brak pola: faza nie dostaje uwagi o bazie', async () => {
  const wynik = await execute({ 'IU-1': { baza: 'lokalna' }, 'IU-2': { baza: 'tymczasowa' }, 'IU-3': {} })
  assert.deepEqual(wynik.uwagiBuilderow, [])
})
