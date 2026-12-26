// Bramka kopie na prawdziwym repo git: trafienie tylko dla funkcji z fazy, jedno na grupe, bez porazki; progi i pominiete pliki.
// Wzor z Vibersi: kopiowanie do schowka napisane w czterech plikach, z inna nazwa parametru.

import { spawnSync } from 'node:child_process'
import { symlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { zmianyFazy } from '../diff.mjs'
import { bramkaKopie, grupyKopii } from '../kopie.mjs'
import { FIXTURES, commit, noweRepo, usun, zapisz } from './repo-testowe.mjs'

const CLI = resolve(FIXTURES, '..', '..', 'kopie.mjs')

/** @param {string} nazwa @param {string} parametr */
const schowek = (nazwa, parametr) => `async function ${nazwa}(${parametr}: string): Promise<boolean> {
  if (!('clipboard' in navigator)) return false
  try {
    await navigator.clipboard.writeText(${parametr})
    return true
  } catch (blad) {
    if (blad instanceof TypeError) return false
    throw blad
  }
}
`

/**
 * @param {Record<string, string>} przed pliki w bazie fazy
 * @param {(repo: string, baza: string) => void} sprawdz
 */
function wRepo(przed, sprawdz) {
  const repo = noweRepo()
  try {
    zapisz(repo, { 'README.md': 'x\n', ...przed })
    sprawdz(repo, commit(repo, 'baza'))
  } finally {
    usun(repo)
  }
}

test('nowa funkcja o tresci istniejacej: jedno trafienie ze wskazaniem pozostalych miejsc, status ok', () => {
  wRepo({ 'src/konto.tsx': `import x from 'x'\n${schowek('skopiuj', 'tekst')}`, 'src/projekt.tsx': schowek('skopiuj', 'adres') }, (repo, baza) => {
    zapisz(repo, { 'src/odznaka.tsx': `\n${schowek('doSchowka', 'kod')}` })
    assert.deepEqual(bramkaKopie(repo, zmianyFazy(repo, baza)), {
      status: 'ok', sekundy: null, zastane: 0,
      trafienia: [{ plik: 'src/odznaka.tsx', linia: 2, regula: 'kopia', opis: 'funkcja doSchowka ma tę samą treść co src/konto.tsx:2 (skopiuj), src/projekt.tsx:1 (skopiuj)' }],
    })
  })
})

test('kopie sprzed fazy: bez trafien, liczone w zastane; zmiana w innej czesci pliku ich nie budzi', () => {
  wRepo({ 'src/a.ts': schowek('a', 'x'), 'src/b.ts': schowek('b', 'y') }, (repo, baza) => {
    zapisz(repo, { 'src/a.ts': `${schowek('a', 'x')}export const nowa = 1\n` })
    assert.deepEqual(bramkaKopie(repo, zmianyFazy(repo, baza)), { status: 'ok', sekundy: null, trafienia: [], zastane: 1 })
  })
})

test('przeniesienie funkcji do innego pliku nie jest kopia', () => {
  wRepo({ 'src/a.ts': schowek('a', 'x') }, (repo, baza) => {
    zapisz(repo, { 'src/a.ts': 'export const pusty = 1\n', 'src/lib/schowek.ts': schowek('a', 'x') })
    assert.deepEqual(bramkaKopie(repo, zmianyFazy(repo, baza)).trafienia, [])
  })
})

test('faza bez kodu: pominieta', () => {
  wRepo({ 'src/a.ts': schowek('a', 'x'), 'src/b.ts': schowek('b', 'y') }, (repo, baza) => {
    zapisz(repo, { 'docs/plan.md': 'x\n', '.claude/skrypt.mjs': 'const x = 1\n' })
    assert.equal(bramkaKopie(repo, zmianyFazy(repo, baza)).status, 'pominieta')
  })
})

test('dlugi spis miejsc jest skrocony', () => {
  wRepo(Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [`src/p${n}.ts`, schowek('s', 'x')])), (repo, baza) => {
    zapisz(repo, { 'src/nowy.ts': schowek('s', 'x') })
    assert.match(bramkaKopie(repo, zmianyFazy(repo, baza)).trafienia[0].opis, /src\/p5\.ts:1 \(s\) i 2 innych$/)
  })
})

test('nie sa kopiami: jednolinijkowce, male funkcje zalezne od otoczenia, maszyneria i kod wygenerowany', () => {
  const zamknij = 'const zamknij = () => { okno.close() }\n'
  const zOtoczenia = 'function Pole({ onZmien }) {\n  const zmien = (e) => { e.preventDefault(); if (e.target.value) onZmien(e.target.value) }\n  return zmien\n}\n'
  wRepo({
    'src/a.ts': `${zamknij}${zOtoczenia}export const a = 1\n`, 'src/b.ts': `${zamknij}${zOtoczenia.replace('return zmien', 'return [zmien]')}`,
    'src/c.ts': schowek('c', 'x'), '.claude/scripts/c.ts': schowek('c', 'x'), 'docs/c.ts': schowek('c', 'x'), 'src/typy.gen.ts': schowek('c', 'x'), 'packages/a/dist/c.js': schowek('c', 'x'),
  }, (repo) => assert.deepEqual(grupyKopii(repo), []))
})

test('te same kroki na innych danych nie sa kopia: stala o innej wartosci, schemat z innego folderu', () => {
  const wczytaj = "export async function wczytaj(id: string) {\n  const { data } = await baza.from('x').select('*').eq('id', id).limit(LIMIT)\n  return SCHEMAT.parse(data)\n}\n"
  const plik = (/** @type {string} */ limit, /** @type {string} */ zrodlo) => `import { SCHEMAT } from '${zrodlo}'\nconst LIMIT = ${limit}\n${wczytaj}`
  wRepo({ 'src/a/x.ts': plik('10', './schemat'), 'src/b/x.ts': plik('10', './schemat'), 'src/c/x.ts': plik('500', '../a/schemat') }, (repo) => {
    assert.deepEqual(grupyKopii(repo), [])
    zapisz(repo, { 'src/d/x.ts': plik('10', '@/a/schemat.ts'), 'src/e/x.ts': `import { LIMIT } from '../a/x'\nimport { SCHEMAT } from '../a/schemat'\n${wczytaj}` })
    assert.deepEqual(grupyKopii(repo).map((g) => g.miejsca.map((m) => m.plik)), [['src/a/x.ts', 'src/d/x.ts', 'src/e/x.ts']])
  })
})

test('dowiazanie do pliku kodu nie jest kopia', () => {
  wRepo({ 'src/a.ts': schowek('a', 'x') }, (repo) => {
    symlinkSync('a.ts', join(repo, 'src/b.ts'))
    assert.deepEqual(grupyKopii(repo), [])
  })
})

test('funkcja w srodku skopiowanej funkcji nie jest osobna grupa; w trzecim miejscu juz jest', () => {
  const zewnetrzna = (/** @type {string} */ n) => `function ${n}(lista) {\n  const klucz = (x) => [x.id, x.nazwa, x.data, String(x.wersja)].join('-')\n  return lista.map((x) => klucz(x))\n}\n`
  wRepo({ 'src/a.ts': zewnetrzna('a'), 'src/b.ts': zewnetrzna('b') }, (repo) => {
    assert.deepEqual(grupyKopii(repo).map((g) => g.miejsca.map((m) => m.nazwa)), [['a', 'b']])
    zapisz(repo, { 'src/c.ts': "const kluczC = (y) => [y.id, y.nazwa, y.data, String(y.wersja)].join('-')\n" })
    assert.deepEqual(grupyKopii(repo).map((g) => g.miejsca.map((m) => m.nazwa)), [['a', 'b'], ['klucz', 'klucz', 'kluczC']])
  })
})

test('CLI: bez --baza caly projekt, z --baza tylko grupy z fazy; zle argumenty = kod 2', () => {
  wRepo({ 'src/a.ts': schowek('a', 'x'), 'src/b.ts': schowek('b', 'y') }, (repo, baza) => {
    const cli = (/** @type {string[]} */ ...a) => spawnSync(process.execPath, [CLI, '--projekt', repo, ...a], { encoding: 'utf8' })
    const caly = cli()
    assert.equal(caly.status, 0, caly.stderr)
    assert.deepEqual(JSON.parse(caly.stdout).grupy.map((/** @type {{ miejsca: unknown[] }} */ g) => g.miejsca), [[
      { plik: 'src/a.ts', linia: 1, koniec: 10, nazwa: 'a' }, { plik: 'src/b.ts', linia: 1, koniec: 10, nazwa: 'b' },
    ]])
    assert.deepEqual(JSON.parse(cli('--baza', baza).stdout), { grupy: [] })
    zapisz(repo, { 'src/c.ts': schowek('c', 'z') })
    assert.equal(JSON.parse(cli('--baza', baza).stdout).grupy[0].miejsca.length, 3)
    for (const zle of [cli('--baza', 'nie-ma'), cli('--nieznana')]) {
      assert.equal(zle.status, 2)
      assert.match(zle.stderr, /Uzycie:/)
    }
  })
})
