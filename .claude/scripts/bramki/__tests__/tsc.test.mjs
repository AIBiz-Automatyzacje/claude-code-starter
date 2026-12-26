// Odbior bramki tsc na prawdziwym TypeScript szablonu: przejscie -> blad typu -> porazka z kodem TS i linia -> przejscie.

import { chmodSync, symlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { wykryjNarzedzia } from '../narzedzia.mjs'
import { bramkaTsc } from '../tsc.mjs'
import { FIXTURES, noweRepo, usun, zapisz } from './repo-testowe.mjs'

const NODE_MODULES_SZABLONU = resolve(FIXTURES, '..', '..', '..', '..', '..', 'node_modules')
const TSCONFIG = JSON.stringify({ compilerOptions: { strict: true, noEmit: true, target: 'es2023', module: 'nodenext', types: [] }, include: ['src'] })

/** @param {string} repo */
function bramka(repo) {
  const n = wykryjNarzedzia(repo).tsc
  assert.ok(n.jest, 'tsc szablonu niewykryty w fixture')
  return bramkaTsc(repo, n)
}

test('przejscie -> blad typu -> porazka TS2322 z plikiem i linia -> przejscie', () => {
  const repo = noweRepo()
  try {
    symlinkSync(NODE_MODULES_SZABLONU, join(repo, 'node_modules'))
    zapisz(repo, { 'tsconfig.json': TSCONFIG, 'src/a.ts': 'export const liczba: number = 1\n' })
    assert.equal(bramka(repo).status, 'ok')

    zapisz(repo, { 'src/a.ts': 'export const liczba: number = 1\nexport const tekst: string = liczba\n' })
    const w = bramka(repo)
    assert.equal(w.status, 'porazka')
    assert.deepEqual(w.trafienia.map((t) => [t.plik, t.linia, t.regula]), [['src/a.ts', 2, 'TS2322']])

    zapisz(repo, { 'src/a.ts': 'export const liczba: number = 1\n' })
    assert.equal(bramka(repo).status, 'ok')
  } finally {
    usun(repo)
  }
})

// Dashboard (szablon Vite): `tsc -p tsconfig.json` nie wchodzi w references, wiec bramka byla zielona bez sprawdzenia ani jednego pliku.
test('tsconfig z pustym files i references: sprawdzany jest kazdy wskazany projekt; projekty zalezne od siebie = brak z powodem', () => {
  const repo = noweRepo()
  try {
    symlinkSync(NODE_MODULES_SZABLONU, join(repo, 'node_modules'))
    zapisz(repo, {
      'tsconfig.json': '{\n  "files": [],\n  "references": [\n    // { "path": "./stary.json" },\n    { "path": "./tsconfig.app.json" }, { "path": "./narzedzia" }\n  ]\n}\n',
      'tsconfig.app.json': TSCONFIG,
      'narzedzia/tsconfig.json': TSCONFIG.replace('src', '.'),
      'src/a.ts': 'export const tekst: string = 1\n',
      'narzedzia/b.ts': 'export const b: string = 1\n',
    })
    const w = bramka(repo)
    assert.deepEqual([w.status, w.trafienia.map((t) => t.plik)], ['porazka', ['src/a.ts', 'narzedzia/b.ts']])
    zapisz(repo, { 'src/a.ts': 'export const tekst = 1\n', 'narzedzia/b.ts': 'export const b = 1\n' })
    assert.equal(bramka(repo).status, 'ok')
    zapisz(repo, { 'tsconfig.app.json': '{ "include": ["src"], "references": [{ "path": "./narzedzia" }] }' })
    const zalezne = bramka(repo)
    assert.deepEqual([zalezne.status, /typow nie sprawdzono/.test(zalezne.powod ?? '')], ['brak', true])
  } finally {
    usun(repo)
  }
})

test('blad konfiguracji = porazka w tsconfig.json (tsc raportuje go jak blad pliku)', () => {
  const repo = noweRepo()
  try {
    symlinkSync(NODE_MODULES_SZABLONU, join(repo, 'node_modules'))
    zapisz(repo, { 'tsconfig.json': '{ "compilerOptions": { "target": "nie-ma-takiego" } }', 'src/a.ts': 'export const a = 1\n' })
    const w = bramka(repo)
    assert.equal(w.status, 'porazka')
    assert.deepEqual(w.trafienia.map((t) => [t.plik, t.regula]), [['tsconfig.json', 'TS6046']])
  } finally {
    usun(repo)
  }
})

test('tsc pada bez listy bledow = blad z wyjsciem narzedzia', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { 'tsconfig.json': '{}', 'node_modules/.bin/tsc': '#!/bin/sh\necho "Debug Failure. False expression." >&2\nexit 134\n' })
    chmodSync(join(repo, 'node_modules', '.bin', 'tsc'), 0o755)
    const w = bramka(repo)
    assert.equal(w.status, 'blad')
    assert.match(w.powod ?? '', /kod 134, Debug Failure/)
  } finally {
    usun(repo)
  }
})
