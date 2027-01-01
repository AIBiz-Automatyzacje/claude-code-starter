// Builder dobija brakujace testy i mutanty przed oddaniem jednostki (lista wdrozen 2026-12-21, punkt 2).
//
// Uruchomienie:  node --test .claude/workflows/__tests__/testy-jednostki.test.mjs
//
// DLACZEGO: w telemetrii 9.10–20.12 os testow dala 545 z 1289 uwag P1/P2, a naprawa jednej kosztowala okolo 130 tys. jednostek,
// bo przechodzila przez recenzenta, sceptyka, skrybe i naprawiacza. Testy mutacyjne ruszaly dopiero w domknieciu fazy, ktore
// wyniku nie naprawia. Builder dostaje teraz krok koncowy z jedna runda i komenda Strykera dla plikow swojej jednostki.

import test from 'node:test'
import assert from 'node:assert/strict'

import { uruchomWorkflow } from './atrapy-workflowow.mjs'

const BAZA = 'abc1234abc1234abc1234abc1234abc1234abc12'
const DOMKNIETA = { fazaNumer: 2, status: 'completed', iu: [], stanZapisany: true }

/** @param {{ id: string, pliki: string[] }[]} jednostki @param {string} [baza] */
async function execute(jednostki, baza = BAZA) {
  const plan = { fazaNumer: 2, fale: jednostki.map((j) => [j.id]), poza: false, baza, iu: jednostki.map((j) => ({ ...j, nazwa: j.id, agentType: 'feature-builder-data', prompt: `prompt ${j.id}` })) }
  const { wynik, wywolania } = await uruchomWorkflow('dev-docs-execute-wf', { sciezka: 'docs/active/x', faza: 2 }, (etykieta) => {
    if (etykieta.startsWith('planner:')) return plan
    if (!etykieta.startsWith('build:')) return DOMKNIETA
    return { id: etykieta.slice('build:'.length), status: 'completed', pliki: [], testyJednostki: { stryker: 'ok', mutanty: 3, testyDopisane: 2 } }
  })
  return { wynik, wywolania, prompty: new Map(wywolania.map((w) => [w.etykieta, w.prompt])) }
}

test('kazdy builder dostaje blok testow jednostki z komenda Strykera dla swoich plikow i bazy fazy', async () => {
  const { wynik, prompty } = await execute([
    { id: 'IU-1', pliki: ['src/lib/cena.ts', './src/lib/cena.test.ts (nowy)', 'app/(tabs)/[id].tsx', "zly'plik.ts"] },
    { id: 'IU-2', pliki: ['src/lib/rabat.ts'] },
  ])
  assert.equal(wynik.status, 'completed')
  const pierwszy = String(prompty.get('build:IU-1'))
  assert.match(pierwszy, /=== TESTY JEDNOSTKI PRZED ODDANIEM \(jedna runda/)
  assert.ok(pierwszy.includes(`bramki.mjs --stryker-pliki 'src/lib/cena.ts,src/lib/cena.test.ts,app/(tabs)/[id].tsx' --baza ${BAZA} > /tmp/stryker-docs-active-x-faza-2-IU-1.json;`), 'pliki jednostki bez dopiskow, w apostrofach, i baza fazy w komendzie')
  assert.ok(String(prompty.get('build:IU-2')).includes(`--stryker-pliki 'src/lib/rabat.ts' --baza ${BAZA}`))
  assert.doesNotMatch(String(prompty.get('build:IU-2')), /cena\.ts/, 'builder nie dostaje plikow innej jednostki')
  // Exam Platform 2026-12-30: dwa buildery fali pisaly do stryker.log i jeden odczytal cudzy wynik.
  const wyniki = ['build:IU-1', 'build:IU-2'].map((e) => new Set(String(prompty.get(e)).match(/\/tmp\/stryker-[\w-]+\.(?:json|log)/g)))
  assert.deepEqual([...wyniki[1]].sort(), ['/tmp/stryker-docs-active-x-faza-2-IU-2.json', '/tmp/stryker-docs-active-x-faza-2-IU-2.log'])
  assert.equal([...wyniki[0]].filter((p) => wyniki[1].has(p)).length, 0, 'jednostki fali nie dziela pliku wyniku')
})

test('blok mowi o jednej rundzie, o narzedziu, ktorego nie ma, i o polu wyniku', async () => {
  const { prompty } = await execute([{ id: 'IU-1', pliki: ['src/a.ts'] }])
  const blok = String(prompty.get('build:IU-1')).split('=== TESTY JEDNOSTKI PRZED ODDANIEM')[1].split('=== KONIEC BLOKU TESTOW JEDNOSTKI ===')[0]
  assert.match(blok, /komendy z punktu \(2\) nie powtarzasz/)
  assert.match(blok, /asercji nie oslabiasz/)
  assert.match(blok, /we wszystkich plikach testow repo[\s\S]*rozszerzasz istniejacy\s+plik testow tego modulu/)
  assert.match(blok, /pilnuje juz inny test, nie sprawdzasz drugi raz/)
  assert.match(blok, /status brak, pominieta albo blad bez trafien: narzedzia nie instalujesz i nie naprawiasz/)
  assert.match(blok, /status blad z niepusta lista trafien: trafienia obslugujesz tak samo jak przy ok/)
  assert.match(blok, /W polu testyJednostki zwracasz/)
  assert.match(blok, /nie wpisujesz do doPodjecia/, 'pozostale mutanty nie wracaja jako uwagi buildera')
})

test('jednostka bez listy plikow i faza bez SHA: komenda z miejscem na pliki i baza HEAD', async () => {
  const { prompty } = await execute([{ id: 'IU-1', pliki: [] }], 'nie-sha')
  assert.ok(String(prompty.get('build:IU-1')).includes('--stryker-pliki <pliki jednostki po przecinku> --baza HEAD'))
})

test('schemat wyniku buildera przyjmuje pole testyJednostki i nie wymaga go', async () => {
  const { wywolania } = await execute([{ id: 'IU-1', pliki: ['src/a.ts'] }])
  const schemat = wywolania.find((w) => w.etykieta === 'build:IU-1')?.opcje.schema
  assert.deepEqual(schemat.properties.testyJednostki.required, ['stryker', 'mutanty', 'testyDopisane'])
  assert.deepEqual(schemat.properties.testyJednostki.properties.stryker.enum, ['ok', 'brak', 'pominieta', 'blad', 'nie-uruchomiono'])
  assert.deepEqual(schemat.required, ['id', 'status'], 'builder zablokowany nie ma wyniku testow')
})
