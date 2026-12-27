// Bramka i naprawa formatowania na repo testowym: `format:check` i formater to atrapy w node_modules/.bin, ktore za niesformatowany
// uznaja plik ze srednikiem na koncu linii (wyjscie jak w Prettierze: `[warn] <plik>`).

import { spawnSync } from 'node:child_process'
import { chmodSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { zatwierdz } from '../akceptacja.mjs'
import { zmianyFazy } from '../diff.mjs'
import { bramkaFormatowanie, naprawFormat, plikiZWyjscia, sprawdzFormat } from '../formatowanie.mjs'
import { FIXTURES, commit, git, noweRepo, usun, zapisz } from './repo-testowe.mjs'

const CLI = resolve(FIXTURES, '..', '..', 'formatowanie.mjs')
const FORMATER = `#!/usr/bin/env node
const { execFileSync } = require('node:child_process')
const { readFileSync, writeFileSync } = require('node:fs')
const pliki = process.argv.slice(2).filter((a) => !a.startsWith('--') && a !== '.')
const lista = process.argv.includes('--check') ? execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' }).split('\\n').filter((p) => /\\.(ts|md)$/.test(p)) : pliki
const zle = lista.filter((p) => /;$/m.test(readFileSync(p, 'utf8')))
if (process.argv.includes('--write')) for (const p of zle) if (!p.includes('oporny')) writeFileSync(p, readFileSync(p, 'utf8').replace(/;$/gm, ''))
if (process.argv.includes('--check') && zle.length) {
  process.stderr.write(zle.map((p) => '[\\u001b[33mwarn\\u001b[39m] ' + p + '\\n').join('') + '[warn] Code style issues found in ' + zle.length + ' files.\\n')
  process.exit(1)
}
`

/** @param {Record<string, string>} [pliki] @param {Record<string, string>} [skrypty] @returns {{ repo: string, baza: string }} */
function projekt(pliki = {}, skrypty = { 'format:check': 'prettier --check .' }) {
  const repo = noweRepo()
  zapisz(repo, { '.gitignore': 'node_modules\n', 'package.json': `${JSON.stringify({ name: 'proba', scripts: skrypty })}\n`, 'node_modules/.bin/prettier': FORMATER, ...pliki })
  chmodSync(join(repo, 'node_modules/.bin/prettier'), 0o755)
  return { repo, baza: commit(repo, 'baza') }
}

/** @param {string} repo @param {string} baza */
const bramka = (repo, baza) => bramkaFormatowanie(repo, zmianyFazy(repo, baza))

test('bramka: porazka za plik fazy z gotowym poleceniem; plik sprzed fazy i dokumenty nie blokuja', () => {
  const { repo, baza } = projekt({ 'src/stary.ts': 'const s = 1;\n' })
  try {
    zapisz(repo, { 'docs/active/x/known-issues.md': 'uwaga;\n' })
    assert.deepEqual([bramka(repo, baza).status, bramka(repo, baza).zastane], ['ok', 1])
    zapisz(repo, { 'src/nowy.ts': 'const n = 1;\n', 'src/z nazwa.ts': 'const z = 1;\n' })
    const w = bramka(repo, baza)
    assert.deepEqual([w.status, w.trafienia.map((t) => t.plik)], ['porazka', ['src/nowy.ts', 'src/z nazwa.ts']])
    assert.match(w.trafienia[0].opis, /node_modules\/\.bin\/prettier --write src\/nowy\.ts 'src\/z nazwa\.ts'$/)
  } finally {
    usun(repo)
  }
})

test('bramka: projekt bez skryptu = pominieta, a skrypt, ktory nie wskazal zadnego pliku = blad z koncowka wyjscia', () => {
  const bez = projekt({}, { lint: 'eslint .' })
  const zepsuty = projekt({}, { 'format:check': 'nie-ma-takiego-programu .' })
  try {
    assert.equal(bramka(bez.repo, bez.baza).status, 'pominieta')
    zapisz(zepsuty.repo, { 'src/nowy.ts': 'const n = 1;\n' })
    const w = bramka(zepsuty.repo, zepsuty.baza)
    assert.deepEqual([w.status, w.trafienia], ['blad', []])
    assert.match(w.powod ?? '', /nie-ma-takiego-programu/)
  } finally {
    usun(bez.repo)
    usun(zepsuty.repo)
  }
})

test('plikiZWyjscia: linie roznych formaterow i pakiety monorepo daja te same sciezki od korzenia', () => {
  const { repo } = projekt({ 'src/a.ts': '1\n', 'src/z nazwa.ts': '1\n', 'src/index.ts': '1\n', 'apps/web/package.json': '{ "name": "@proba/web" }\n', 'apps/web/src/index.ts': '1\n' })
  try {
    assert.deepEqual(plikiZWyjscia(repo, `src/a.ts format ━━━\n    1 │ - // src/index.ts\n`), ['src/a.ts'])
    assert.deepEqual(plikiZWyjscia(repo, `src/z nazwa.ts format ━━━\n${join(repo, 'src/index.ts')}:3:1\n`), ['src/index.ts', 'src/z nazwa.ts'])
    assert.deepEqual(plikiZWyjscia(repo, './src/a.ts\n[error] src/index.ts: SyntaxError: x (3:1)\n'), ['src/a.ts', 'src/index.ts'])
    assert.deepEqual(plikiZWyjscia(repo, '@proba/web:format:check: [warn] src/index.ts\n'), ['apps/web/src/index.ts'])
    assert.deepEqual(plikiZWyjscia(repo, 'apps/web format:check: [warn] src/index.ts\n'), ['apps/web/src/index.ts'])
  } finally {
    usun(repo)
  }
})

test('naprawa: jeden commit z plikami zadania i dokumentami; plik spoza zadania i cudza niezacommitowana zmiana zostaja', () => {
  const { repo, baza } = projekt({ 'src/stary.ts': 'const s = 1;\n' })
  try {
    zapisz(repo, { 'src/nowy.ts': 'const n = 1;\n', 'docs/completed/x/known-issues.md': 'uwaga;\n', 'src/brudny.ts': 'const b = 1\n' })
    commit(repo, 'praca')
    zapisz(repo, { 'src/brudny.ts': 'const b = 2;\n' })
    const w = naprawFormat(repo, { zadanie: 'x', baza })
    assert.deepEqual([w.status, w.sformatowane, w.zostalo.map((z) => z.plik), w.zastane], ['zostalo', ['docs/completed/x/known-issues.md', 'src/nowy.ts'], ['src/brudny.ts'], 1])
    assert.deepEqual(git(repo, ['show', '--name-only', '--format=%s|%b', String(w.commit)]).split('\n').filter(Boolean), [
      'style(x): formatowanie|Sprawdzono: format:check zgłasza jeszcze plików: 2', 'docs/completed/x/known-issues.md', 'src/nowy.ts',
    ])
    assert.equal(git(repo, ['status', '--porcelain']), 'M src/brudny.ts')
    git(repo, ['checkout', '--', 'src/brudny.ts'])
    assert.deepEqual([sprawdzFormat(repo).pliki, naprawFormat(repo, { zadanie: 'x', baza })], [['src/stary.ts'], { status: 'ok', commit: null, sformatowane: [], zostalo: [], zastane: 1 }])
  } finally {
    usun(repo)
  }
})

test('naprawa: plik, z ktorym formater sobie nie radzi, i test zatwierdzony przez operatora trafiaja na liste do recznej naprawy', () => {
  const { repo, baza } = projekt()
  try {
    const akceptacja = 'tests/akceptacja/cel.test.ts'
    zapisz(repo, { '.claude/projekt.json': '{}\n', 'src/oporny.ts': 'const o = 1;\n', [akceptacja]: 'sprawdz();\n' })
    zatwierdz(repo, {})
    commit(repo, 'praca')
    const w = naprawFormat(repo, { zadanie: 'x', baza })
    assert.deepEqual([w.status, w.commit, w.sformatowane, w.zostalo.map((z) => z.plik)], ['zostalo', null, [], ['src/oporny.ts', akceptacja]])
    assert.match(w.zostalo[1].powod, /zatwierdzony przez operatora/)
    assert.equal(readFileSync(join(repo, akceptacja), 'utf8'), 'sprawdz();\n')
  } finally {
    usun(repo)
  }
})

test('CLI: --pliki formatuje podane pliki bez commita, kod 1 gdy cos zostalo, kod 2 przy zlej nazwie zadania', () => {
  const { repo } = projekt()
  const cli = (/** @type {string[]} */ ...a) => spawnSync(process.execPath, [CLI, '--projekt', repo, ...a], { encoding: 'utf8' })
  try {
    zapisz(repo, { 'docs/plans/x.md': 'plan;\n', 'src/obok.ts': 'const o = 1;\n' })
    const w = cli('--pliki', 'docs/plans/x.md')
    assert.deepEqual([w.status, JSON.parse(w.stdout).sformatowane], [0, ['docs/plans/x.md']], w.stderr)
    assert.deepEqual([readFileSync(join(repo, 'docs/plans/x.md'), 'utf8'), git(repo, ['log', '--format=%s', '-1'])], ['plan\n', 'baza'])
    zapisz(repo, { 'src/oporny.ts': 'const o = 1;\n' })
    assert.equal(cli('--pliki', 'src/oporny.ts').status, 1)
    assert.equal(cli('--zadanie', 'x; rm').status, 2)
  } finally {
    usun(repo)
  }
})
