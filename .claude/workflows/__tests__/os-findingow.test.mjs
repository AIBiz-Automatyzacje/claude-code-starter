// Punkt 4 listy testow (20.12.2026): review zwraca os reviewera przy findingu (pole os), zeby autopilot wymagal testu
// przed poprawka takze przy P2 osi correctness i security.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/os-findingow.test.mjs

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const KATALOG = dirname(fileURLToPath(import.meta.url))
const review = readFileSync(resolve(KATALOG, '../dev-docs-review-wf.js'), 'utf8')
const autopilot = readFileSync(resolve(KATALOG, '../dev-autopilot-wf.js'), 'utf8')

/** @param {string} zrodlo @param {string} kotwica @param {string} koniec @returns {string} */
function wytnij(zrodlo, kotwica, koniec) {
  const start = zrodlo.indexOf(kotwica)
  assert.notEqual(start, -1, `nie znaleziono "${kotwica}"`)
  const stop = zrodlo.indexOf(koniec, start)
  assert.notEqual(stop, -1, `nie znaleziono konca ${kotwica}`)
  return zrodlo.slice(start, stop + koniec.length)
}

// eslint-disable-next-line no-new-func -- ekstrakcja funkcji z pliku workflowu tego repo, nie z inputu
const zOsia = new Function(`${wytnij(review, 'const zOsia =', '\n')}\nreturn zOsia`)()

// eslint-disable-next-line no-new-func -- jw.
const otwartePoReview = new Function(`${wytnij(autopilot, 'function otwartePoReview(', '\n}')}\nreturn otwartePoReview`)()

test('zOsia: wynik review niesie os zamiast pola wewnetrznego _zrodlo', () => {
  assert.deepEqual(zOsia([{ severity: 'P1', typ: 'KOD', plik: 'a', opis: 'x', _zrodlo: 'correctness' }, { severity: 'P3', typ: 'KOD', plik: 'b', opis: 'y', _zrodlo: '?' }]),
    [{ severity: 'P1', typ: 'KOD', plik: 'a', opis: 'x', os: 'correctness' }, { severity: 'P3', typ: 'KOD', plik: 'b', opis: 'y' }])
})

test('otwartePoReview przenosi os do stanu fazy; finding bez osi zostaje bez pola', () => {
  const wynik = otwartePoReview([
    { severity: 'P2', typ: 'KOD', plik: 'a', opis: 'x', os: 'security' },
    { severity: 'P1', typ: 'KOD', plik: 'b', opis: 'y' },
    { severity: 'P3', typ: 'KOD', plik: 'c', opis: 'z', os: 'correctness' },
  ])
  assert.deepEqual(wynik, [{ severity: 'P2', typ: 'KOD', plik: 'a', opis: 'x', os: 'security' }, { severity: 'P1', typ: 'KOD', plik: 'b', opis: 'y' }])
})
