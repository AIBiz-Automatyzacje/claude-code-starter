// Test zmian fazy: linie dodane wzgledem bazy (z plikami niezacommitowanymi i nieśledzonymi) i zakresy linii.

import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { parsujDiffU0, zakresy, zmianyFazy } from '../diff.mjs'
import { commit, git, noweRepo, usun, zapisz } from './repo-testowe.mjs'

test('parsujDiffU0: linie dodane po stronie nowej, plik usuniety bez wpisu', () => {
  const diff = [
    'diff --git a/src/a.ts b/src/a.ts',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -2 +2,2 @@',
    '-stara',
    '+nowa',
    '+nowa 2',
    '@@ -9,0 +11 @@',
    '+dopisana',
    '@@ -20,3 +22,0 @@',
    '-usunieta',
    'diff --git a/src/b.ts b/src/b.ts',
    '--- a/src/b.ts',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '-cala',
  ].join('\n')
  assert.deepEqual(parsujDiffU0(diff), { 'src/a.ts': [2, 3, 11] })
})

test('zakresy: kolejne linie scalone, przerwa = nowy zakres', () => {
  assert.deepEqual(zakresy([2, 3, 4, 7, 9, 10]), [[2, 4], [7, 7], [9, 10]])
  assert.deepEqual(zakresy([]), [])
})

test('zmianyFazy: zmiany od bazy z commitow, z drzewa roboczego i pliki nieśledzone', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { 'src/a.ts': 'a1\na2\na3\n', 'src/stary.ts': 'x\n' })
    const baza = commit(repo, 'baza')
    zapisz(repo, { 'src/a.ts': 'a1\nzmiana\na3\n' })
    commit(repo, 'faza')
    zapisz(repo, { 'src/a.ts': 'a1\nzmiana\na3\nkoniec\n', 'src/nowy.ts': 'n1\nn2\n' })
    const z = zmianyFazy(repo, baza)
    assert.deepEqual(z.pliki, ['src/a.ts', 'src/nowy.ts'])
    assert.deepEqual(z.dodaneLinie, { 'src/a.ts': [2, 4], 'src/nowy.ts': [1, 2] })
    assert.deepEqual(z.diffU0.includes('+zmiana'), true)
  } finally {
    usun(repo)
  }
})

test('zmianyFazy: nieznana baza = blad z nazwa bazy', () => {
  const repo = noweRepo()
  try {
    assert.throws(() => zmianyFazy(repo, 'nie-ma-takiej'), /nie-ma-takiej/)
  } finally {
    usun(repo)
  }
})

test('parsujDiffU0: dodana linia "++ b/..." nie jest naglowkiem pliku', () => {
  const diff = ['diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -0,0 +1,2 @@', '+++ b/udaje-naglowek', '+druga', '@@ -5 +7 @@', '+x'].join('\n')
  assert.deepEqual(parsujDiffU0(diff), { 'src/a.ts': [1, 2, 7] })
})

// HANDOFF 6a pkt 51 (d): `--projekt` w podkatalogu monorepo — git diff zwraca sciezki od korzenia repo, a bramki
// porownuja je ze sciezkami wzgledem projektu (raporty narzedzi, istnienie pliku). Zmiany spoza pakietu nie naleza do niego.
test('zmianyFazy w podkatalogu repo: sciezki wzgledem pakietu, zmiany spoza pakietu pominiete', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { 'packages/p/src/a.ts': 'a1\n', 'src/korzen.ts': 'k1\n' })
    const baza = commit(repo, 'baza')
    zapisz(repo, { 'packages/p/src/a.ts': 'a1\na2\n', 'packages/p/src/nowy.ts': 'n1\n', 'src/korzen.ts': 'k1\nk2\n' })
    const z = zmianyFazy(join(repo, 'packages', 'p'), baza)
    assert.deepEqual(z.pliki, ['src/a.ts', 'src/nowy.ts'])
    assert.deepEqual(z.dodaneLinie, { 'src/a.ts': [2], 'src/nowy.ts': [1] })
    assert.match(z.diffU0, /^\+\+\+ b\/src\/a\.ts$/m)
    assert.doesNotMatch(z.diffU0, /korzen/)
  } finally {
    usun(repo)
  }
})

test('zmianyFazy: ostatnia linia nowego pliku bez znaku konca linii jest linia fazy', () => {
  const repo = noweRepo()
  try {
    const baza = git(repo, ['rev-parse', 'HEAD'])
    zapisz(repo, { 'src/bez-konca.ts': 'a\nb', 'src/z-koncem.ts': 'a\nb\n', 'src/pusty.ts': '' })
    assert.deepEqual(zmianyFazy(repo, baza).dodaneLinie, { 'src/bez-konca.ts': [1, 2], 'src/z-koncem.ts': [1, 2], 'src/pusty.ts': [1] })
  } finally {
    usun(repo)
  }
})
