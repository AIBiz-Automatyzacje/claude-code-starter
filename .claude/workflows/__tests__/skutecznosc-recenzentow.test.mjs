// Punkt 6 listy testow (20.12.2026): skutecznosc recenzentow. Review liczy per os bilans sceptyka (zgloszone, obronione,
// obalone, obnizone), autopilot — naprawione per os z numerow findingow, ktore fix zostawil otwarte.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/skutecznosc-recenzentow.test.mjs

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

/**
 * @typedef {{ severity: string, typ: string, plik: string, opis: string, _zrodlo?: string, os?: string }} F
 * @type {{ domknijWerdykty: (f: F, glosy: Array<{ etykieta: string, dowod?: string }>) => F, skutecznoscOsi: (z: F[], bez: F[]) => Record<string, Record<string, number>> }}
 */
// eslint-disable-next-line no-new-func -- ekstrakcja funkcji z pliku workflowu tego repo, nie z inputu
const { domknijWerdykty, skutecznoscOsi } = new Function(`
  ${wytnij(review, 'const sceptykLiczniki =', '\n')}
  ${wytnij(review, 'const NIZSZA_WAGA =', '\n')}
  ${wytnij(review, 'function etykietaGlosu(', '\n}')}
  ${wytnij(review, 'const MIN_GLOSOW_P1 =', '\n')}
  ${wytnij(review, 'function domknijWerdykty(', '\n}')}
  ${wytnij(review, 'function skutecznoscOsi(', '\n}')}
  return { domknijWerdykty, skutecznoscOsi }`)()

/**
 * @type {(l: F[], zostaly: unknown) => Record<string, { doNaprawy: number, naprawione: number }> | null}
 */
// eslint-disable-next-line no-new-func -- jw.
const naprawionePerOs = new Function(`${wytnij(autopilot, 'function naprawionePerOs(', '\n}')}\nreturn naprawionePerOs`)()

/** @param {string} plik @param {string} zrodlo @param {string} [severity] @returns {F} */
const f = (plik, zrodlo, severity = 'P2') => ({ severity, typ: 'KOD', plik, opis: `zarzut ${plik}`, _zrodlo: zrodlo })
const AGREE = { etykieta: 'AGREE' }
const DOWOD = { etykieta: 'DISAGREE_EVIDENCE', dowod: 'src/a.ts:3' }
const WATPLIWOSC = { etykieta: 'DISAGREE_CONCERN' }

test('skutecznoscOsi: obronione, obalone, obnizone i bez glosow per os reviewera; E2E testera bez sceptyka', () => {
  const zweryfikowane = [
    domknijWerdykty(f('a:1', 'security', 'P1'), [AGREE, AGREE, DOWOD]),
    domknijWerdykty(f('a:2', 'security', 'P1'), [DOWOD, DOWOD, AGREE]),
    domknijWerdykty(f('b:1', 'correctness'), [WATPLIWOSC]),
    domknijWerdykty(f('b:2', 'correctness'), []),
    domknijWerdykty(f('b:3', 'correctness'), [AGREE]),
  ]
  const e2e = [{ severity: 'P2', typ: 'E2E', plik: 'flow', opis: 'x', _zrodlo: 'e2e' }]
  assert.deepEqual(skutecznoscOsi(zweryfikowane, e2e), {
    security: { zgloszone: 2, obronione: 1, obalone: 1, obnizone: 0, bezGlosow: 0, bezSceptyka: 0 },
    correctness: { zgloszone: 3, obronione: 2, obalone: 0, obnizone: 1, bezGlosow: 1, bezSceptyka: 0 },
    e2e: { zgloszone: 1, obronione: 0, obalone: 0, obnizone: 0, bezGlosow: 0, bezSceptyka: 1 },
  })
})

test('review oddaje bilans osi w przebiegu i nie wypuszcza pol wewnetrznych werdyktu do scribe', () => {
  assert.match(review, /osie: skutecznoscOsi\(zweryfikowane, e2eBezVerify\),/)
  assert.match(review, /\.map\(\(\{ potwierdzony, _uzasadnienie, _obnizony, _bezGlosow, \.\.\.f \}\) => f\)/)
})

test('naprawionePerOs: numery (pozycja od 1, jak nr w poleceniu fixa) z zostaly[] to otwarte; finding bez osi pod bez-osi; brak pola = null', () => {
  const lista = [
    { severity: 'P1', typ: 'KOD', plik: 'a:1', opis: 'x', os: 'security' },
    { severity: 'P2', typ: 'KOD', plik: 'a:2', opis: 'y', os: 'security' },
    { severity: 'P2', typ: 'TEST', plik: 'b:1', opis: 'z', os: 'test-coverage' },
    { severity: 'P2', typ: 'E2E', plik: 'flow', opis: 'w' },
  ]
  assert.deepEqual(naprawionePerOs(lista, [2, 4]), {
    security: { doNaprawy: 2, naprawione: 1 },
    'test-coverage': { doNaprawy: 1, naprawione: 1 },
    'bez-osi': { doNaprawy: 1, naprawione: 0 },
  })
  assert.equal(naprawionePerOs(lista, undefined), null, 'fix bez pola zostaly to brak danych, nie wszystko naprawione')
})

test('fix dostaje liste z numerami i instrukcje zostaly[]; wynik idzie do raportu fazy', () => {
  assert.match(autopilot, /\$\{JSON\.stringify\(\(otwarteFindingi \|\| \[\]\)\.map\(\(f, i\) => \(\{ nr: i \+ 1, \.\.\.f \}\)\), null, 2\)\}/)
  assert.match(autopilot, /W polu zostaly\[\] wyniku podajesz numery findingow/)
  assert.match(autopilot, /zostaly: \{ type: 'array', items: \{ type: 'integer' \}/)
  assert.match(autopilot, /perOs: naprawionePerOs\(faza\.otwarteFindingi, fix\.zostaly\)/)
})

test('skrotPrzebiegu i METRYKI_FAZY przenosza osie do stanu (bootstrap nie wymaze pola)', () => {
  const skrot = wytnij(autopilot, 'function skrotPrzebiegu(', '\n}')
  assert.match(skrot, /osie: p\.osie && typeof p\.osie === 'object' \? p\.osie : null/)
  const metryki = wytnij(autopilot, 'const METRYKI_FAZY = {', "\n  required: ['liczniki', 'przebieg'],\n}")
  assert.match(metryki, /osie: \{\n\s+type: \['object', 'null'\]/)
})
