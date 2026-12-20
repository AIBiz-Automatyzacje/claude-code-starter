// Testy niestabilne (punkt 8): liczenie roznych runow z flake'iem na pliku z telemetrii i CLI dla autopilota.
//
// Uruchomienie:  node --test .claude/scripts/telemetria/__tests__/niestabilne.test.mjs

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { PROG_RUNOW, niestabilneZWpisow } from '../niestabilne.mjs'

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '../niestabilne.mjs')

/** @param {string} klucz @param {string} start @param {unknown} pliki @param {Record<string, unknown>} [reszta] */
const run = (klucz, start, pliki, reszta = {}) => ({ typ: 'run', workflow: 'dev-autopilot', projekt: 'oferty', klucz, start, niestabilne_testy: pliki, ...reszta })

const WPISY = [
  run('r1', '2026-12-01T10:00:00Z', ['src/a.test.ts']),
  // Druga wersja rekordu tego samego runu (kolektor dopisuje): ten sam run, nie drugi.
  run('r1', '2026-12-01T10:00:00Z', ['src/a.test.ts']),
  run('r2', '2026-12-03T10:00:00Z', ['src/a.test.ts', 'src/b.test.ts']),
  run('r3', '2026-12-04T10:00:00Z', null),
  run('r4', '2026-12-05T10:00:00Z', ['src/a.test.ts'], { projekt: 'inny' }),
  run('r5', '2026-12-06T10:00:00Z', ['src/a.test.ts'], { workflow: 'dev-pr' }),
  { typ: 'agent', projekt: 'oferty', niestabilne_testy: ['src/a.test.ts'] },
]

test('historia projektu: rozne runy na pliku (wersje rekordu jednego runu = jeden run), inne projekty i workflowy pominiete', () => {
  assert.equal(PROG_RUNOW, 2)
  assert.deepEqual(niestabilneZWpisow(WPISY, { projekt: 'oferty' }), [
    { plik: 'src/a.test.ts', runy: 2, ostatni: '2026-12-03T10:00:00Z', doNaprawy: true },
    { plik: 'src/b.test.ts', runy: 1, ostatni: '2026-12-03T10:00:00Z', doNaprawy: false },
  ])
})

test('biezacy run: tylko jego pliki, run liczony razem z historia; nowy plik z jednym runem nie idzie do naprawy', () => {
  assert.deepEqual(niestabilneZWpisow(WPISY, { projekt: 'oferty', biezace: ['src/b.test.ts', 'src/c.test.ts', 'src/b.test.ts'] }), [
    { plik: 'src/b.test.ts', runy: 2, ostatni: '2026-12-03T10:00:00Z', doNaprawy: true },
    { plik: 'src/c.test.ts', runy: 1, ostatni: null, doNaprawy: false },
  ])
  assert.deepEqual(niestabilneZWpisow([], { projekt: 'oferty', biezace: [] }), [])
})

test('CLI: projekt = nazwa katalogu, --biezace po przecinku, brak pliku telemetrii = pusta historia, zly argument = kod 2', () => {
  const k = mkdtempSync(join(tmpdir(), 'niestabilne-'))
  try {
    const projekt = join(k, 'oferty')
    mkdirSync(projekt)
    const plik = join(k, 'pipeline.jsonl')
    writeFileSync(plik, `${WPISY.map((w) => JSON.stringify(w)).join('\n')}\n`)
    const w = spawnSync(process.execPath, [CLI, '--projekt', projekt, '--telemetria', plik, '--biezace', 'src/a.test.ts, src/c.test.ts'], { encoding: 'utf8' })
    assert.equal(w.status, 0, w.stderr)
    const wynik = JSON.parse(w.stdout)
    assert.deepEqual([wynik.projekt, wynik.prog], ['oferty', 2])
    assert.deepEqual(wynik.pliki.map((/** @type {{ plik: string, runy: number }} */ p) => [p.plik, p.runy]), [['src/a.test.ts', 3], ['src/c.test.ts', 1]])
    const bez = spawnSync(process.execPath, [CLI, '--projekt', projekt, '--telemetria', join(k, 'brak.jsonl')], { encoding: 'utf8' })
    assert.deepEqual([bez.status, JSON.parse(bez.stdout).pliki], [0, []])
    const zly = spawnSync(process.execPath, [CLI, '--nieznany'], { encoding: 'utf8' })
    assert.equal(zly.status, 2)
    assert.match(zly.stderr, /Uzycie/)
  } finally {
    rmSync(k, { recursive: true, force: true })
  }
})
