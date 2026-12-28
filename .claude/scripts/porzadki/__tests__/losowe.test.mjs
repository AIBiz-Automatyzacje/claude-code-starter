// Losowe testy z biezacego zadania: ktore pliki sa z zadania i cofanie poprawek na prawdziwym repo git.
//
// Uruchomienie:  node --test .claude/scripts/porzadki/__tests__/losowe.test.mjs

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { commit, git, noweRepo, usun, zapisz } from '../../bramki/__tests__/repo-testowe.mjs'

const SKRYPT = resolve(dirname(fileURLToPath(import.meta.url)), '../losowe.mjs')
const ZADANIE = 'docs/active/faktury'
const TEMAT = 'test(faktury): losowy test'

/** @param {string} repo @param {string[]} argumenty */
function uruchom(repo, argumenty) {
  const p = spawnSync(process.execPath, [SKRYPT, ...argumenty], { cwd: repo, encoding: 'utf8' })
  return { kod: p.status, stdout: p.stdout }
}
/** @param {string} repo @param {string} pliki */
const lista = (repo, pliki) => uruchom(repo, ['lista', '--zadanie', ZADANIE, '--pliki', pliki]).stdout
/** @param {string} repo @param {string[]} [reszta] @returns {any} */
const domknij = (repo, reszta = []) => JSON.parse(uruchom(repo, ['domknij', '--zadanie', ZADANIE, ...reszta]).stdout)
/** @param {{ temat: string }[]} commity */
const tematy = (commity) => commity.map((c) => c.temat)

/** @param {import('node:test').TestContext} t */
function projekt(t) {
  const repo = noweRepo()
  t.after(() => usun(repo))
  zapisz(repo, { 'tests/stary.test.ts': 'stary\n', 'tests/zmieniany.test.ts': 'przed\n' })
  const baza = commit(repo, 'przed zadaniem')
  zapisz(repo, { 'tests/zmieniany.test.ts': 'po\n', 'app/web/tests/nowy.test.ts': 'nowy\n', [`${ZADANIE}/.autopilot-state.json`]: JSON.stringify({ fazy: [{ numer: 1, baza }] }) })
  commit(repo, 'feat(faktury): faza 1')
  return repo
}

test('lista dzieli pliki na te z zadania i sprzed niego; sciezka od pakietu dostaje pelna', (t) => {
  const tekst = lista(projekt(t), 'tests/stary.test.ts,tests/zmieniany.test.ts,tests/nowy.test.ts')
  assert.match(tekst, /PLIKI Z TEGO ZADANIA \(2\):\n- tests\/zmieniany\.test\.ts\n- app\/web\/tests\/nowy\.test\.ts\nPLIKI SPOZA ZADANIA \(1\):\n- tests\/stary\.test\.ts\nCOMMITY POPRAWEK \(0\)/)
})

test('domkniecie zostawia commit potwierdzony, cofa drugi, a commit operatora i jego niezacommitowany plik zostaja', (t) => {
  const repo = projekt(t)
  zapisz(repo, { 'notatki.txt': 'operatora\n' })
  lista(repo, 'tests/zmieniany.test.ts')
  zapisz(repo, { 'tests/zmieniany.test.ts': 'poprawiony\n' })
  git(repo, ['add', 'tests'])
  git(repo, ['commit', '-qm', `${TEMAT} — tests/zmieniany.test.ts`])
  const dobry = git(repo, ['rev-parse', 'HEAD']).trim()
  zapisz(repo, { 'app/web/tests/nowy.test.ts': 'oslabiony\n' })
  git(repo, ['add', 'app'])
  git(repo, ['commit', '-qm', `${TEMAT} — tests/nowy.test.ts`])
  zapisz(repo, { 'src/operator.ts': 'operator\n' })
  git(repo, ['add', 'src'])
  git(repo, ['commit', '-qm', 'fix: operator'])
  zapisz(repo, { 'tests/zmieniany.test.ts': 'proba agenta\n' })
  assert.match(lista(repo, 'tests/zmieniany.test.ts'), new RegExp(`COMMITY POPRAWEK \\(2\\)[^\\n]*\\n- ${dobry}`))

  const w = domknij(repo, ['--zostaw', dobry])
  assert.deepEqual([w.status, tematy(w.commity), tematy(w.cofniete), w.niecofniete], ['ok', [`${TEMAT} — tests/zmieniany.test.ts`], [`${TEMAT} — tests/nowy.test.ts`], []])
  assert.deepEqual(tematy(w.obce), ['fix: operator'], 'commit kodu bez tematu poprawki jest zgloszony, a nie cofniety')
  const tresc = (/** @type {string} */ p) => readFileSync(join(repo, p), 'utf8')
  assert.deepEqual([tresc('tests/zmieniany.test.ts'), tresc('app/web/tests/nowy.test.ts'), tresc('src/operator.ts'), tresc('notatki.txt')], ['poprawiony\n', 'nowy\n', 'operator\n', 'operatora\n'])
  assert.equal(readFileSync(join(w.kopie[0], 'tests/zmieniany.test.ts'), 'utf8'), 'proba agenta\n', 'praca bez commita jest w kopii')
  assert.match(git(repo, ['log', '-1', '--format=%s']), /^revert\(faktury\): cofniecie poprawek losowych testow/)

  const drugi = domknij(repo, ['--zostaw', dobry])
  assert.deepEqual([drugi.cofniete, tematy(drugi.commity)], [[], [`${TEMAT} — tests/zmieniany.test.ts`]], 'cofniety commit nie wraca na liste')
})

test('bez listy domkniecie nie rusza niezacommitowanych plikow; zly skrot i brak plikow to kod 2', (t) => {
  const repo = projekt(t)
  zapisz(repo, { 'notatki.txt': 'operatora\n' })
  assert.deepEqual([domknij(repo).kopie, existsSync(join(repo, 'notatki.txt'))], [[], true])
  assert.equal(uruchom(repo, ['domknij', '--zadanie', ZADANIE, '--zostaw', 'abc']).kod, 2)
  assert.equal(uruchom(repo, ['lista', '--zadanie', ZADANIE]).kod, 2)
})
