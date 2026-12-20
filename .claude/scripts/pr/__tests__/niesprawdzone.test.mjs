// Commity bez sprawdzenia w PR (punkt 7): stempel `Sprawdzono:` z tresci commita, commity ze zmiana kodu galezi, CLI.
//
// Uruchomienie:  node --test .claude/scripts/pr/__tests__/niesprawdzone.test.mjs

import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import test from 'node:test'

import { commit, git, noweRepo, usun, zapisz } from '../../bramki/__tests__/repo-testowe.mjs'
import { BRAK_STEMPLA, commityZLogu, niesprawdzone, powodBezSprawdzenia } from '../niesprawdzone.mjs'

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'niesprawdzone.mjs')

test('stempel: wynik = sprawdzony; „nie (powod)” i brak linii = do listy; liczy sie ostatnia linia, wciecie to nie stempel', () => {
  assert.equal(powodBezSprawdzenia('feat: a\n\nSprawdzono: typecheck OK, testy 12/12\n\nCo-Authored-By: x'), null)
  assert.equal(powodBezSprawdzenia('fix: b\n\nSprawdzono: nie (Docker w sandboxie)'), 'Sprawdzono: nie (Docker w sandboxie)')
  assert.equal(powodBezSprawdzenia('fix: c\n\nopis zmiany'), BRAK_STEMPLA)
  assert.equal(powodBezSprawdzenia('fix: d\n\nSprawdzono:'), BRAK_STEMPLA, 'pusta linia to brak wyniku')
  assert.equal(powodBezSprawdzenia('fix: e\n\n  Sprawdzono: testy OK'), BRAK_STEMPLA)
  assert.equal(powodBezSprawdzenia('fix: f\n\nSprawdzono: nie (x)\nSprawdzono: testy 3/3'), null)
  assert.equal(powodBezSprawdzenia('fix: g\n\nSprawdzone: 0123456789abcdef0123456789abcdef01234567'), BRAK_STEMPLA, 'marker dev-smoke to inne slowo')
})

test('commityZLogu: rekordy z plikami; pusty log = pusta lista', () => {
  const log = '\x1eabc\x1ffeat: a\x1ffeat: a\n\nSprawdzono: OK\n\x1f\n\nsrc/a.ts\ndocs/x.md\n\x1edef\x1fdocs: b\x1fdocs: b\n\x1f\n\ndocs/y.md\n'
  assert.deepEqual(commityZLogu(log), [
    { sha: 'abc', temat: 'feat: a', tresc: 'feat: a\n\nSprawdzono: OK\n', pliki: ['src/a.ts', 'docs/x.md'] },
    { sha: 'def', temat: 'docs: b', tresc: 'docs: b\n', pliki: ['docs/y.md'] },
  ])
  assert.deepEqual(commityZLogu(''), [])
})

test('galaz: tylko commity ze zmiana kodu (bez docs/, .claude/, lockfile i *.md), bez merge\'y, od merge-base z main', () => {
  const repo = noweRepo()
  try {
    git(repo, ['branch', '-M', 'main'])
    zapisz(repo, { 'src/stary.ts': 'export const s = 1\n' })
    commit(repo, 'stary kod na main bez stempla')
    git(repo, ['checkout', '-q', '-b', 'feature/x'])
    zapisz(repo, { 'src/a.ts': 'export const a = 1\n' })
    commit(repo, 'feat: a\n\nSprawdzono: typecheck OK, testy 4/4')
    zapisz(repo, { 'src/b.ts': 'export const b = 1\n' })
    commit(repo, 'fix: b\n\nSprawdzono: nie (brak runnera)')
    zapisz(repo, { 'src/c.ts': 'export const c = 1\n', 'docs/c.md': '# c\n' })
    const c = commit(repo, 'feat: c bez stempla')
    zapisz(repo, { 'docs/active/x/stan.json': '{}\n', '.claude/projekt.json': '{}\n', 'README.md': '# x\n', 'pnpm-lock.yaml': 'x\n' })
    commit(repo, 'docs: stan zadania')
    const w = niesprawdzone(repo)
    assert.equal(w.zKodem, 3)
    assert.deepEqual(w.niesprawdzone.map((x) => [x.temat, x.powod]), [
      ['feat: c bez stempla', BRAK_STEMPLA],
      ['fix: b', 'Sprawdzono: nie (brak runnera)'],
    ])
    assert.equal(w.niesprawdzone[0].sha, c.slice(0, 8))
    assert.equal(w.baza, git(repo, ['rev-parse', 'main']))
    const cli = spawnSync(process.execPath, [CLI, '--projekt', repo, '--baza', 'main'], { encoding: 'utf8' })
    assert.equal(cli.status, 0, cli.stderr)
    assert.equal(JSON.parse(cli.stdout).niesprawdzone.length, 2)
    const zly = spawnSync(process.execPath, [CLI, '--projekt', repo, '--czubek', 'nie-ma-takiego'], { encoding: 'utf8' })
    assert.equal(zly.status, 3)
    assert.match(JSON.parse(zly.stdout).wyjatek, /git rev-parse/)
    assert.equal(spawnSync(process.execPath, [CLI, '--nieznany'], { encoding: 'utf8' }).status, 2)
  } finally {
    usun(repo)
  }
})
