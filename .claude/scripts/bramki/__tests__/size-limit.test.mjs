// Odbior bramki size-limit: atrapa wypisuje nagrane wyjscie size-limit 14 (fixtures/size-limit-*.json).
// Przejscie -> paczka ponad budzet -> porazka z nazwa pozycji i rozmiarem -> przejscie; rozmiar 0 = sciezka bez plikow = blad.
// Build przed pomiarem (decyzja operatora P6): skrypt `build` projektu odswieza dist, ktory mierzy @size-limit/file.

import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

import { srodowiskoBuildu } from '../build-lokalny.mjs'
import { wykryjNarzedzia } from '../narzedzia.mjs'
import { bramkaSizeLimit } from '../size-limit.mjs'
import { argumentyAtrapy, atrapa, noweRepo, usun, zapisz } from './repo-testowe.mjs'

const BUILD_LOKALNY = fileURLToPath(new URL('../build-lokalny.mjs', import.meta.url))

/** @param {string} repo */
function bramka(repo) {
  const n = wykryjNarzedzia(repo).sizeLimit
  assert.ok(n.jest)
  return bramkaSizeLimit(repo, n)
}

test('przejscie -> ponad budzet -> porazka size-limit z rozmiarem -> przejscie', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { '.size-limit.json': '[]\n', 'dist/app.js': 'maly\n' })
    atrapa(repo, { nazwa: 'size-limit', znacznik: 'dist/app.js', wzorzec: 'duzy', naruszenie: 'size-limit-naruszenie.json', czyste: 'size-limit-czyste.json' })
    assert.equal(bramka(repo).status, 'ok')
    assert.equal(argumentyAtrapy(repo, 'size-limit'), '--json')

    zapisz(repo, { 'dist/app.js': 'duzy\n' })
    const w = bramka(repo)
    assert.equal(w.status, 'porazka')
    assert.deepEqual(w.trafienia, [{ plik: null, linia: null, regula: 'size-limit', opis: 'app js: 5043 B > limit 1000 B' }])

    zapisz(repo, { 'dist/app.js': 'maly\n' })
    assert.equal(bramka(repo).status, 'ok')
  } finally {
    usun(repo)
  }
})

test('pozycja z rozmiarem 0 (sciezka bez plikow, np. brak builda) = blad, nie ciche przejscie', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { '.size-limit.json': '[]\n', 'dist/app.js': 'x\n' })
    atrapa(repo, { nazwa: 'size-limit', znacznik: 'dist/app.js', wzorzec: 'x', naruszenie: 'size-limit-brak-plikow.json', czyste: 'size-limit-czyste.json' })
    const w = bramka(repo)
    assert.equal(w.status, 'blad')
    assert.match(w.powod ?? '', /"x".*0 B/)
  } finally {
    usun(repo)
  }
})

test('size-limit zwraca obiekt bledu zamiast listy = blad z komunikatem', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, {
      '.size-limit.json': '[]\n',
      'node_modules/.bin/size-limit': '#!/bin/sh\necho \'{ "error": "Size Limit did not find files by dist/*.js" }\'\nexit 1\n',
    })
    chmodSync(join(repo, 'node_modules', '.bin', 'size-limit'), 0o755)
    const w = bramka(repo)
    assert.equal(w.status, 'blad')
    assert.match(w.powod ?? '', /did not find files/)
  } finally {
    usun(repo)
  }
})

// Build kopiuje src/app.js do dist/app.js — atrapa size-limit patrzy na dist, wiec wynik zalezy od tego, czy build pobiegl.
const BUILD_KOPIUJACY = 'node -e "require(\'node:fs\').mkdirSync(\'dist\',{recursive:true});require(\'node:fs\').copyFileSync(\'src/app.js\',\'dist/app.js\')"'

test('skrypt build projektu biegnie przed pomiarem: zmiana zrodla bez recznego builda = porazka', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, {
      '.size-limit.json': '[]\n',
      'package.json': JSON.stringify({ scripts: { build: BUILD_KOPIUJACY } }),
      'src/app.js': 'maly\n',
      'dist/app.js': 'maly\n',
    })
    atrapa(repo, { nazwa: 'size-limit', znacznik: 'dist/app.js', wzorzec: 'duzy', naruszenie: 'size-limit-naruszenie.json', czyste: 'size-limit-czyste.json' })
    assert.equal(bramka(repo).status, 'ok')

    zapisz(repo, { 'src/app.js': 'duzy\n' })
    const w = bramka(repo)
    assert.equal(w.status, 'porazka')
    assert.match(w.trafienia[0].opis, /> limit/)
  } finally {
    usun(repo)
  }
})

test('nieudany build = blad z koncowka wyjscia builda, size-limit nie biegnie', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, {
      '.size-limit.json': '[]\n',
      'package.json': JSON.stringify({ scripts: { build: 'node -e "console.error(\'vite: blad kompilacji\');process.exit(1)"' } }),
      'dist/app.js': 'maly\n',
    })
    atrapa(repo, { nazwa: 'size-limit', znacznik: 'dist/app.js', wzorzec: 'duzy', naruszenie: 'size-limit-naruszenie.json', czyste: 'size-limit-czyste.json' })
    const w = bramka(repo)
    assert.equal(w.status, 'blad')
    assert.match(w.powod ?? '', /build.*vite: blad kompilacji/s)
    assert.throws(() => argumentyAtrapy(repo, 'size-limit'), /ENOENT/)
  } finally {
    usun(repo)
  }
})

// AA Exam, 27.12.2026: kazdy pomiar zakladal w Sentry wydanie. Build czyta token tak jak wtyczka Sentry: `.env.sentry-build-plugin`
// nadpisuje zmienne procesu, a zmienna procesu wygrywa z `.env`.
const BUILD_Z_TOKENEM = `
import * as fs from 'node:fs'
import { parseEnv } from 'node:util'
process.env.SENTRY_AUTH_TOKEN ??= parseEnv(fs.readFileSync('.env', 'utf8')).SENTRY_AUTH_TOKEN
Object.assign(process.env, parseEnv(fs.readFileSync('.env.sentry-build-plugin', 'utf8')))
fs.writeFileSync('token.txt', process.env.SENTRY_AUTH_TOKEN)
`

test('build przed pomiarem i build-lokalny.mjs nie widza tokenu Sentry, zwykly build widzi', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, {
      '.size-limit.json': '[]\n',
      'package.json': JSON.stringify({ scripts: { build: 'node build.mjs' } }),
      'build.mjs': BUILD_Z_TOKENEM,
      '.env': 'SENTRY_AUTH_TOKEN=z-env\n',
      '.env.sentry-build-plugin': 'SENTRY_AUTH_TOKEN=z-pliku-wtyczki\n',
      'dist/app.js': 'maly\n',
    })
    atrapa(repo, { nazwa: 'size-limit', znacznik: 'dist/app.js', wzorzec: 'duzy', naruszenie: 'size-limit-naruszenie.json', czyste: 'size-limit-czyste.json' })
    const token = () => readFileSync(join(repo, 'token.txt'), 'utf8')

    execFileSync(process.execPath, ['build.mjs'], { cwd: repo })
    assert.equal(token(), 'z-pliku-wtyczki')
    assert.equal(bramka(repo).status, 'ok')
    assert.equal(token(), '')

    zapisz(repo, { 'token.txt': 'sprzed builda' })
    execFileSync(process.execPath, [BUILD_LOKALNY], { cwd: repo, stdio: 'pipe' })
    assert.equal(token(), '')
  } finally {
    usun(repo)
  }
})

test('build-lokalny.mjs zachowuje NODE_OPTIONS projektu i kod bledu builda', () => {
  assert.match(srodowiskoBuildu({ NODE_OPTIONS: '--max-old-space-size=4096' }).NODE_OPTIONS ?? '', /^--max-old-space-size=4096 --import=file:/)
  const repo = noweRepo()
  try {
    zapisz(repo, { 'package.json': JSON.stringify({ scripts: { build: 'node -e "process.exit(3)"' } }) })
    assert.equal(spawnSync(process.execPath, [BUILD_LOKALNY], { cwd: repo, stdio: 'pipe' }).status, 3)
  } finally {
    usun(repo)
  }
})
