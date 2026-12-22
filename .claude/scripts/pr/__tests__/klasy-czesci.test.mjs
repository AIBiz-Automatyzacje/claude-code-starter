// Klasy z wczesniejszych czesci PR (dashboard E2: 13 z 21 uwag P1/P2 dalszych czesci mialo klase zgloszona wczesniej).

import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { commit, noweRepo, usun, zapisz } from '../../bramki/__tests__/repo-testowe.mjs'
import { graniceCzesci, klasyCzesci } from '../klasy-czesci.mjs'

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'klasy-czesci.mjs')
const Z = 'etap-5'
/** @param {string} klasa @param {string} zrodlo */
const wpis = (klasa, zrodlo) => `---\ntitle: "t"\nklasa: ${klasa}\nregula: "regula ${klasa}"\nzrodlo: "${zrodlo}"\n---\n`

/** @returns {{ repo: string, ciecie: string }} main z compoundem czesci 1, galaz zadania z dwiema czesciami */
function repoCzesci() {
  const repo = noweRepo()
  zapisz(repo, { 'README.md': '#\n' })
  const start = commit(repo, 'start')
  spawnSync('git', ['-C', repo, 'branch', '-M', 'main'])
  spawnSync('git', ['-C', repo, 'switch', '-qc', `feature/${Z}`])
  zapisz(repo, { 'src/a.ts': 'a\n' })
  const ciecie = commit(repo, 'faza 1')
  zapisz(repo, {
    'src/b.ts': 'b\n', 'docs/x.md': 'x\n',
    [`docs/completed/${Z}/${Z}-podsumowanie.md`]: `# P\n\n## Części PR (2)\n\n| Część | Fazy | Od | Do | Plików |\n|---|---|---|---|---|\n| 1 | 1 | ${start} | ${ciecie} | 1 |\n| 2 | 2 | ${ciecie} | czubek gałęzi | 1 |\n`,
  })
  commit(repo, 'faza 2')
  spawnSync('git', ['-C', repo, 'switch', '-q', 'main'])
  zapisz(repo, {
    'docs/solutions/a/1.md': wpis('granica-daty', `zadanie ${Z} / PR #7 (watek)`),
    'docs/solutions/a/2.md': wpis('inne-zadanie', `zadanie ${Z}-interakcje / PR #8`),
    'docs/solutions/a/3.md': wpis('z-review-fazy', `zadanie ${Z} / review fazy 2`),
    'docs/solutions/_archived/4.md': wpis('stary', `zadanie ${Z} / PR #1`),
  })
  commit(repo, 'compound czesci 1')
  return { repo, ciecie }
}

test('czesc 2: reguly z compoundu PR tego zadania i pliki kodu tylko tej czesci', () => {
  const { repo, ciecie } = repoCzesci()
  try {
    const w = klasyCzesci(repo, { zadanie: Z, czesc: 2, glowna: 'main' })
    assert.deepEqual(w, {
      ok: true, czesc: 2, zakres: `${ciecie}..feature/${Z}`, plikiKodu: ['src/b.ts'],
      reguly: [{ klasa: 'granica-daty', regula: 'regula granica-daty', wpis: 'docs/solutions/a/1.md' }], sprawdz: true,
    })
    assert.equal(klasyCzesci(repo, { zadanie: Z, czesc: 1, glowna: 'main' }).sprawdz, false, 'pierwsza czesc nie ma poprzednich')
    const cli = (/** @type {string[]} */ ...a) => spawnSync(process.execPath, [CLI, '--projekt', repo, ...a], { encoding: 'utf8' })
    assert.equal(cli('--zadanie', Z, '--czesc', '3', '--glowna', 'main').status, 3)
    assert.equal(cli('--zadanie', Z).status, 2)
  } finally {
    usun(repo)
  }
})

test('granice czesci: srodkowa z commitem konca, brak czesci w tabeli = wyjatek', () => {
  const p = '## Części PR (3)\n\n| 1 | 1 | aaaaaaa | bbbbbbb | 9 |\n| 2 | 2–3 | `bbbbbbb` | `ccccccc` | 9 |\n| 3 | 4 | ccccccc | czubek gałęzi | 9 |\n\n## Dalej\n'
  assert.deepEqual(graniceCzesci(p, 2, 'g'), { od: 'bbbbbbb', do: 'ccccccc' })
  assert.deepEqual(graniceCzesci(p, 3, 'g'), { od: 'ccccccc', do: 'g' })
  assert.throws(() => graniceCzesci(p, 4, 'g'), /brak części 4/)
})
