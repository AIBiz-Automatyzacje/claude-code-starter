// Reguly z przeoczen: lista (co najmniej dwa PR na regule, wyzwalacz sie kompiluje), dobor do dodanych linii i zbior propozycji
// z projektow. Do grudnia 2026 54 propozycje z compoundu lezaly w projektach i zadna nie trafila do recenzenta.

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { commit, noweRepo, usun, zapisz } from '../../bramki/__tests__/repo-testowe.mjs'
import { GDZIE, MIN_ZRODEL, OSIE, blokRegul, dobierzReguly, wczytajReguly } from '../reguly.mjs'
import { PLIK_PROPOZYCJI, propozycjeZPliku, zbierz } from '../zbierz.mjs'

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'przeoczenia.mjs')
const lista = wczytajReguly()

/** @param {string} tekst @param {number} [nr] */
const linia = (tekst, nr = 1) => [{ nr, tekst }]
/** @param {Record<string, { nr: number, tekst: string }[]>} dodane @returns {string[]} */
const idRegul = (dodane) => dobierzReguly(dodane, lista.reguly).dobrane.map((d) => d.regula.id)

test('lista: kazda regula ma os recenzenta, rodzaj pliku, dzialajacy wyzwalacz i co najmniej dwa rozne PR', () => {
  assert.equal(new Set(lista.reguly.map((r) => r.id)).size, lista.reguly.length, 'id bez powtorek')
  for (const r of lista.reguly) {
    assert.ok(OSIE.includes(r.os), `${r.id}: os ${r.os}`)
    assert.ok(GDZIE.includes(r.gdzie), `${r.id}: gdzie ${r.gdzie}`)
    assert.doesNotThrow(() => new RegExp(r.linia, 'i'), r.id)
    assert.ok(!new RegExp(r.linia, 'i').test(''), `${r.id}: wyzwalacz nie moze pasowac do pustej linii`)
    assert.ok(new Set(r.zrodla).size >= MIN_ZRODEL, `${r.id}: klasa z jednego PR to przypadek, nie regula`)
    assert.ok(r.zrodla.every((z) => /^[\w-]+ PR \d+$/.test(z)), `${r.id}: zrodlo to projekt i numer PR, bez tresci prywatnego kodu`)
  }
})

test('dobor: regula tylko przy trafieniu w dodana linie wlasciwego rodzaju pliku, z miejscem plik:linia', () => {
  assert.deepEqual(idRegul({ 'src/a.ts': linia('export const x = 1') }), [])
  assert.deepEqual(idRegul({ 'docs/a.md': linia('await getUser(); catch') }), [], 'dokumenty poza doborem')
  assert.ok(idRegul({ 'src/a.test.ts': linia("vi.mock('./cennik')") }).includes('atrapa-wlasnego-modulu'))
  assert.ok(!idRegul({ 'src/a.ts': linia("vi.mock('./cennik')") }).includes('atrapa-wlasnego-modulu'), 'regula testow nie dotyczy kodu')
  assert.ok(!idRegul({ 'src/a.test.ts': linia('const d = new Date(x)') }).includes('granica-daty'), 'regula kodu nie dotyczy testow')
  assert.ok(idRegul({ 'supabase/migrations/1.sql': linia('for r in select id from x loop') }).includes('zapytanie-na-wiersz'))
  const d = dobierzReguly({ 'src/raport.ts': linia('const od = new Date(params.od)', 14) }, lista.reguly)
  assert.match(blokRegul(d), /### correctness\n\n- \[granica-daty\] .+\n {2}Miejsca: src\/raport\.ts:14/)
  assert.equal(blokRegul({ dobrane: [], pominiete: [] }), 'Brak regul pasujacych do zmian.')
})

test('blokada w czasie sieci: wyzwalacz lapie otwarcie transakcji i blokade wiersza, nie zwykly odczyt ani commit gita', () => {
  for (const kod of ["await k.query('begin')", 'db.exec(`BEGIN IMMEDIATE`)', 'prisma.$transaction(async (tx) => {', "'select id from t for update skip locked'", 'select pg_advisory_xact_lock(1)']) {
    assert.ok(idRegul({ 'backend/src/a.ts': linia(kod) }).includes('blokada-w-czasie-sieci'), kod)
  }
  for (const kod of ["await fetch('/api/terminy')", "db.query('select id from terminy')", 'const beginning = 1', "wykonaj('git', ['commit', '-q'])"]) {
    assert.ok(!idRegul({ 'backend/src/a.ts': linia(kod) }).includes('blokada-w-czasie-sieci'), kod)
  }
})

test('dobor: najwyzej osiem regul na os, pierwszenstwo ma regula z wiekszej liczby PR, reszta wymieniona z nazwy', () => {
  const reguly = Array.from({ length: 10 }, (_, i) => ({
    id: `r${i}`, os: 'correctness', klasa: 'k', gdzie: 'kod', linia: 'x', sprawdz: 's', zrodla: Array.from({ length: i + 2 }, (__, n) => `a PR ${n}`),
  }))
  const d = dobierzReguly({ 'src/a.ts': Array.from({ length: 6 }, (_, i) => ({ nr: i + 1, tekst: 'x' })) }, reguly)
  assert.deepEqual(d.dobrane.map((r) => r.regula.id), ['r9', 'r8', 'r7', 'r6', 'r5', 'r4', 'r3', 'r2'])
  assert.deepEqual(d.pominiete, ['r1', 'r0'])
  assert.match(blokRegul(d), /Miejsca: src\/a\.ts:1, src\/a\.ts:2, src\/a\.ts:3, src\/a\.ts:4 i 2 dalszych/)
  assert.match(blokRegul(d), /Poza limitem \(pasuja, nie podano\): r1, r0/)
})

const PROPOZYCJE = [
  '# Propozycje do reviewerow', '', '## 2026-12-01 zadanie-a', '',
  '- correctness-reviewer ← granica: stara (wystapila w: PR #1)',
  '- correctness-reviewer ← granica: druga (wystapila w: PR #4 watek X, PR #4 watek Y)', '',
  '## 2026-12-02 zadanie-b', '', 'Do repo szablonu: reguly ogolne.', '',
  '- correctness-reviewer ← granica: trzecia (wystapila w: PR #5)',
  '- security-sentinel ← logi: jedna (wystapila w: PR #5)', '',
].join('\n')

test('zbior: tylko propozycje po ostatnim przegladzie, grupy wg osi i klasy, kandydat od dwoch roznych PR', () => {
  assert.equal(propozycjeZPliku(PROPOZYCJE, 'p').length, 4)
  const repo = noweRepo()
  try {
    zapisz(repo, { [PLIK_PROPOZYCJI]: PROPOZYCJE })
    const w = zbierz([repo], { opis: '', przejrzane: { [basename(repo)]: 1 }, reguly: [] })
    assert.deepEqual(w.projekty.map((p) => [p.propozycji, p.przejrzane, p.nowe]), [[4, 1, 3]])
    assert.deepEqual(w.grupy.map((g) => [g.os, g.klasa, g.pr.length, g.kandydat]), [['correctness', 'granica', 2, true], ['security', 'logi', 1, false]])
    assert.deepEqual(w.grupy[0].propozycje.map((p) => p.zadanie), ['zadanie-a', 'zadanie-b'])
  } finally {
    usun(repo)
  }
})

test('CLI: dobierz na zakresie commitow z filtrem osi; zly ref i brak trybu = kod 2', () => {
  const repo = noweRepo()
  const obok = mkdtempSync(join(tmpdir(), 'przeoczenia-'))
  try {
    zapisz(repo, { 'README.md': '#\n' })
    const baza = commit(repo, 'baza')
    zapisz(repo, { 'src/a.ts': 'const d = new Date(od)\n', 'src/a.test.ts': "vi.mock('./b')\n" })
    commit(repo, 'zmiana')
    const cli = (/** @type {string[]} */ ...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', cwd: obok })
    const w = cli('dobierz', '--baza', baza, '--projekt', repo, '--os', 'correctness')
    assert.equal(w.status, 0, w.stderr)
    assert.match(w.stdout, /\[granica-daty\]/)
    assert.doesNotMatch(w.stdout, /test-coverage/)
    assert.equal(cli('dobierz', '--baza', 'nie-ma', '--projekt', repo).status, 2)
    assert.equal(cli('zbierz').status, 2)
    assert.equal(cli().status, 2)
  } finally {
    usun(repo)
    rmSync(obok, { recursive: true, force: true })
  }
})
