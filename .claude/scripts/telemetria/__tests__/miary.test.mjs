// Miary zmian szablonu z listy wdrozen 2026-12-21 w rekordzie fazy (faza.budowanie).

import test from 'node:test'
import assert from 'node:assert/strict'

import { rekordyFaz } from '../faza.mjs'
import { budowaneRownolegle, budowanieFazy } from '../miary.mjs'

/** @param {string} id @param {string} rola @param {string} od @param {string} doKiedy */
const agent = (id, rola, od, doKiedy) => ({ id, rola, start: `2026-12-22T${od}:00.000Z`, koniec: `2026-12-22T${doKiedy}:00.000Z` })
/** @param {Record<string, unknown>} wynik */
const zWynikiem = (wynik) => ({ rozpoczety: true, maWynik: true, wynik })

test('budowaneRownolegle: zachodzace okresy = true, jeden po drugim = false, jeden builder = null', () => {
  assert.equal(budowaneRownolegle([agent('a', 'build', '10:00', '10:10'), agent('b', 'build', '10:05', '10:20')]), true)
  assert.equal(budowaneRownolegle([agent('b', 'build', '10:10', '10:20'), agent('a', 'build', '10:00', '10:10')]), false)
  assert.equal(budowaneRownolegle([agent('a', 'build', '10:00', '10:10')]), null)
  assert.equal(budowaneRownolegle([agent('a', 'build', '10:00', '10:30'), agent('b', 'build', '10:01', '10:02'), agent('c', 'build', '10:05', '10:06')]), true)
})

test('budowanieFazy: fale z planu, czas od pierwszego do ostatniego buildera, testy i uwagi builderow', () => {
  const agenci = [
    agent('p', 'planner', '09:58', '10:00'),
    agent('b1', 'build', '10:00', '10:10'), agent('b2', 'build', '10:10', '10:25'), agent('b3', 'build', '10:11', '10:20'),
    agent('d', 'domkniecie', '10:25', '10:30'),
  ]
  const journal = new Map([
    ['p', zWynikiem({ fale: [['IU-1'], ['IU-2', 'IU-3']] })],
    ['b1', zWynikiem({ id: 'IU-1', status: 'completed', baza: 'tymczasowa', testyJednostki: { stryker: 'ok', mutanty: 4, testyDopisane: 3 }, doPodjecia: ['a — x'], nastepneKroki: ['k1', 'k2'],
      dlaJednostek: [{ iu: 'IU-2', tresc: 'doreczona' }, { iu: '3', tresc: 'adresat zablokowany' }, { iu: 'IU-9', tresc: 'nie ma adresata' }, { iu: 'IU-2', tresc: ' ' }] })],
    ['b2', zWynikiem({ id: 'IU-2', status: 'completed', baza: 'nie-dotyczy', testyJednostki: { stryker: 'brak', mutanty: 0, testyDopisane: 1 }, nastepneKroki: 'jedna sprawa', dlaJednostek: [{ iu: 'IU-3', tresc: 'ta sama fala' }] })],
    ['b3', zWynikiem({ id: 'IU-3', status: 'blocked', baza: 'brak', testyJednostki: null, nastepneKroki: null })],
  ])
  assert.deepEqual(budowanieFazy(agenci, journal), {
    jednostki: 3, fale: 2, ponowione: 0, rownolegle: true, sekundy: 25 * 60,
    testy: { raporty: 2, stryker: { ok: 1, brak: 1, pominieta: 0, blad: 0, 'nie-uruchomiono': 0 }, mutanty: 4, dopisane: 4 },
    uwagi_do_review: 4,
    notatki: { wyslane: 4, doreczone: 1 },
    baza: { lokalna: 0, tymczasowa: 1, brak: 1 },
  })
})

test('budowanieFazy: faza starego szablonu (planner ze strategia, buildery bez nowych pol) ma fale i testy null', () => {
  const agenci = [agent('p', 'planner', '09:58', '10:00'), agent('b1', 'build', '10:00', '10:10'), agent('b2', 'build', '10:10', '10:25')]
  const journal = new Map([['p', zWynikiem({ strategia: 'serial' })], ['b1', zWynikiem({ id: 'IU-1', status: 'completed' })]])
  assert.deepEqual(budowanieFazy(agenci, journal), { jednostki: 2, fale: null, ponowione: 0, rownolegle: false, sekundy: 25 * 60, testy: null, uwagi_do_review: 0, notatki: { wyslane: 0, doreczone: 0 }, baza: null })
})

test('budowanieFazy: jednostka ponowiona po kolizji liczy sie raz, z wynikiem drugiego buildera', () => {
  const agenci = [
    agent('p', 'planner', '09:58', '10:00'), agent('b1', 'build', '10:00', '10:10'), agent('b2', 'build', '10:00', '10:12'), agent('b3', 'build', '10:12', '10:20'),
  ]
  const wynik = budowanieFazy(agenci, new Map([
    ['p', zWynikiem({ fale: [['IU-1', 'IU-2']] })],
    ['b1', zWynikiem({ id: 'IU-1', status: 'completed' })],
    ['b2', zWynikiem({ id: 'IU-2', status: 'blocked', doPodjecia: ['z pierwszego podejscia'] })],
    ['b3', zWynikiem({ id: 'IU-2', status: 'completed', doPodjecia: [] })],
  ]))
  assert.deepEqual([wynik.jednostki, wynik.ponowione, wynik.rownolegle, wynik.sekundy, wynik.uwagi_do_review], [2, 1, true, 20 * 60, 0])
})

test('rekord fazy niesie pole budowanie', () => {
  const pelny = (/** @type {ReturnType<typeof agent>} */ a) => ({ ...a, faza: 1, koszt_jedn: 1, tury: 1, in: 0, cache_w: 0, cache_r: 0, out: 0, klasa_roli: null, findingi: null })
  const [faza] = rekordyFaz({
    wynikRunu: { status: 'OK', raporty: [{ faza: 1 }] },
    agenci: [pelny(agent('p', 'planner', '09:58', '10:00')), pelny(agent('b1', 'build', '10:00', '10:10'))],
    journal: new Map([['p', zWynikiem({ fale: [['IU-1']] })]]),
    zmianyFixa: () => ({ ok: true, pliki: [], linie: { plus: 0, minus: 0 } }),
  })
  assert.equal(faza.budowanie.fale, 1)
  assert.equal(faza.budowanie.jednostki, 1)
})
