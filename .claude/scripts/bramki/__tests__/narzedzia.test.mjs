// Test wykrycia narzedzi projektu: bramka dostaje narzedzie tylko, gdy projekt ma i binarke w node_modules/.bin, i konfiguracje.

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { PACZKI, wariantMa, wykryjNarzedzia } from '../narzedzia.mjs'
import { noweRepo, usun, zapisz } from './repo-testowe.mjs'

const PAKIET_WWW = JSON.stringify({ dependencies: { 'react-dom': '19.0.0' } })

/** @param {string} repo @param {string[]} nazwy */
function binarki(repo, nazwy) {
  mkdirSync(join(repo, 'node_modules', '.bin'), { recursive: true })
  for (const n of nazwy) {
    writeFileSync(join(repo, 'node_modules', '.bin', n), '#!/bin/sh\n')
    chmodSync(join(repo, 'node_modules', '.bin', n), 0o755)
  }
}

test('projekt bez narzedzi: kazde z powodem braku', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { 'package.json': PAKIET_WWW })
    const n = wykryjNarzedzia(repo)
    assert.equal(n.eslint.jest, false)
    assert.match(n.eslint.jest ? '' : n.eslint.powod, /node_modules\/\.bin\/eslint/)
    for (const nazwa of /** @type {(keyof typeof PACZKI)[]} */ (Object.keys(PACZKI))) assert.deepEqual([n[nazwa].jest, 'nieDotyczy' in n[nazwa]], [false, !wariantMa(nazwa)], nazwa)
  } finally {
    usun(repo)
  }
})

// Dashboard: backend w Pythonie i korzen bez package.json zglaszaly brak kazdej kontroli, choc zadna ich nie dotyczy.
test('nie dotyczy zamiast braku: katalog bez package.json; limit rozmiaru w pakiecie bez strony; zainstalowane narzedzie dziala zawsze', () => {
  const repo = noweRepo()
  try {
    for (const [nazwa, w] of Object.entries(wykryjNarzedzia(repo))) assert.equal(!w.jest && w.nieDotyczy, true, nazwa)
    zapisz(repo, { 'package.json': JSON.stringify({ dependencies: { fastify: '5.0.0' } }) })
    const { knip, sizeLimit } = wykryjNarzedzia(repo)
    assert.deepEqual([!knip.jest && knip.nieDotyczy, !sizeLimit.jest && sizeLimit.nieDotyczy], [undefined, true])
    zapisz(repo, { 'apps/web/package.json': PAKIET_WWW })
    const { sizeLimit: zApps } = wykryjNarzedzia(repo)
    assert.equal(!zApps.jest && zApps.nieDotyczy, wariantMa('sizeLimit') ? undefined : true, 'strona w apps/web: brak w korzeniu to dziura')
    binarki(repo, ['size-limit'])
    zapisz(repo, { '.size-limit.json': '[]\n' })
    assert.equal(wykryjNarzedzia(repo).sizeLimit.jest, true)
  } finally {
    usun(repo)
  }
})

test('binarka bez konfiguracji = brak z nazwa brakujacego pliku; z konfiguracja = jest ze sciezkami', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { 'package.json': PAKIET_WWW })
    binarki(repo, ['eslint', 'tsc', 'vitest', 'knip', 'size-limit', 'stryker'])
    const bez = wykryjNarzedzia(repo)
    assert.equal(bez.eslint.jest, false)
    assert.match(bez.eslint.jest ? '' : bez.eslint.powod, /eslint\.config/)
    assert.equal(bez.knip.jest, false)
    assert.equal(bez.vitest.jest, true, 'vitest nie wymaga pliku konfiguracji')

    zapisz(repo, {
      'eslint.config.ts': 'export default []\n',
      'tsconfig.json': '{}\n',
      'knip.json': '{}\n',
      '.size-limit.json': '[]\n',
      'stryker.config.json': '{}\n',
    })
    const z = wykryjNarzedzia(repo)
    assert.deepEqual(z.eslint, { jest: true, bin: join(repo, 'node_modules', '.bin', 'eslint'), konfiguracja: 'eslint.config.ts' })
    assert.equal(z.tsc.jest && z.tsc.konfiguracja, 'tsconfig.json')
    assert.equal(z.knip.jest && z.knip.konfiguracja, 'knip.json')
    assert.equal(z.sizeLimit.jest && z.sizeLimit.konfiguracja, '.size-limit.json')
    assert.equal(z.stryker.jest && z.stryker.konfiguracja, 'stryker.config.json')
  } finally {
    usun(repo)
  }
})

test('konfiguracja knip i size-limit w package.json', () => {
  const repo = noweRepo()
  try {
    binarki(repo, ['knip', 'size-limit'])
    zapisz(repo, { 'package.json': JSON.stringify({ knip: { entry: [] }, 'size-limit': [] }) })
    const n = wykryjNarzedzia(repo)
    assert.equal(n.knip.jest && n.knip.konfiguracja, 'package.json#knip')
    assert.equal(n.sizeLimit.jest && n.sizeLimit.konfiguracja, 'package.json#size-limit')
  } finally {
    usun(repo)
  }
})
