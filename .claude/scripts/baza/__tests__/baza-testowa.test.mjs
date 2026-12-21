// Tymczasowa baza testowa: kolejnosc (atrapy, migracje, seedy, pliki w cofanej transakcji), pomijanie obcych rozszerzen,
// wynik dla projektu bez paczki PGlite i CLI na atrapie paczki. Prawdziwy PGlite nie jest zaleznoscia szablonu.
//
// Uruchomienie: node --test .claude/scripts/baza/__tests__/baza-testowa.test.mjs

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { atrapySupabase, bazaTestowa, bezObcychRozszerzen, rozszerzeniaZSql, uruchomNaBazie } from '../baza-testowa.mjs'

const CLI = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'baza-testowa.mjs')
// Atrapa paczki: exec rzuca blad na SQL ze slowem ZEPSUTE, a przy `select` oddaje jeden wiersz; kazde wywolanie trafia do dziennika.
const ATRAPA_PGLITE = `const fs = require('node:fs')
class PGlite {
  constructor(o) { fs.appendFileSync('dziennik.txt', 'rozszerzenia:' + Object.keys(o.extensions).join(',') + '\\n') }
  async exec(sql) {
    fs.appendFileSync('dziennik.txt', sql.trim().split('\\n')[0].slice(0, 60) + '\\n')
    if (sql.includes('ZEPSUTE')) throw new Error('relation "brak" does not exist')
    return [{ rows: sql.startsWith('select') ? [{ ile: 1 }] : [] }]
  }
  async close() {}
}
module.exports = { PGlite }
`

/** @returns {{ db: import('../baza-testowa.mjs').Baza, wykonane: string[] }} baza, ktora rzuca blad na SQL ze slowem ZEPSUTE */
function atrapaBazy() {
  /** @type {string[]} */
  const wykonane = []
  return {
    wykonane,
    db: {
      exec: async (sql) => {
        wykonane.push(sql)
        if (sql.includes('ZEPSUTE')) throw new Error('relation "brak"\n does not exist')
        return [{ rows: [{ ile: 2 }] }]
      },
    },
  }
}

/** @param {(projekt: string) => Promise<void> | void} cialo @param {Record<string, string>} pliki */
async function wProjekcie(cialo, pliki) {
  const projekt = mkdtempSync(join(tmpdir(), 'baza-testowa-'))
  try {
    for (const [sciezka, tresc] of Object.entries({ 'package.json': '{}\n', ...pliki })) {
      mkdirSync(dirname(join(projekt, sciezka)), { recursive: true })
      writeFileSync(join(projekt, sciezka), tresc)
    }
    await cialo(projekt)
  } finally {
    rmSync(projekt, { recursive: true, force: true })
  }
}

const Z_PACZKA = {
  'node_modules/@electric-sql/pglite/package.json': JSON.stringify({ name: '@electric-sql/pglite', version: '0.0.0', exports: { '.': './index.cjs', './contrib/*': './contrib/*.cjs' } }),
  'node_modules/@electric-sql/pglite/index.cjs': ATRAPA_PGLITE,
  'node_modules/@electric-sql/pglite/contrib/pgcrypto.cjs': 'module.exports = { pgcrypto: {} }\n',
  'supabase/migrations/20261201000000_a.sql': 'create table a (id int);\n',
  'supabase/migrations/20261202000000_b.sql': 'create extension if not exists pg_net;\ncreate table b (id int);\n',
  'testy/asercje.sql': 'do $$ begin assert true; end $$;\n',
}

test('create extension zostaje tylko dla rozszerzeń, które baza ma; reszta jest pominięta i wypisana', () => {
  const sql = 'create extension if not exists "uuid-ossp" with schema extensions;\nCREATE EXTENSION pg_net;\ncreate table t (id int);\n'
  assert.deepEqual(rozszerzeniaZSql(sql), ['uuid-ossp', 'pg_net'])
  const w = bezObcychRozszerzen(sql, ['uuid-ossp'])
  assert.deepEqual(w.pominiete, ['pg_net'])
  assert.match(w.sql, /create extension if not exists "uuid-ossp" with schema extensions;/)
  assert.doesNotMatch(w.sql, /CREATE EXTENSION pg_net/)
  assert.match(w.sql, /create table t/)
})

test('atrapy Supabase: role, schematy, auth.uid i rozszerzenia domyślne tylko wtedy, gdy są załadowane', () => {
  const pelne = atrapySupabase(['uuid-ossp', 'pgcrypto'])
  for (const fragment of ['create role anon', 'create role authenticated', 'create role service_role', 'create schema if not exists auth', 'function auth.uid()', 'storage.objects', 'supabase_realtime']) {
    assert.ok(pelne.includes(fragment), fragment)
  }
  assert.match(pelne, /create extension if not exists "uuid-ossp" with schema extensions/)
  assert.doesNotMatch(atrapySupabase([]), /create extension/)
})

test('kolejność: atrapy, migracje, seedy, potem każdy plik w transakcji cofanej na końcu i zapytanie', async () => {
  const { db, wykonane } = atrapaBazy()
  const w = await uruchomNaBazie(db, {
    atrapy: 'ATRAPY', dostepne: [], migracje: [{ plik: 'm/1.sql', sql: 'M1' }, { plik: 'm/2.sql', sql: 'M2' }], seedy: [{ plik: 'seed.sql', sql: 'SEED' }],
    pliki: [{ plik: 'a.sql', sql: 'A' }, { plik: 'b.sql', sql: 'B ZEPSUTE' }, { plik: 'c.sql', sql: 'C' }], zapytanie: 'select 1',
  })
  assert.deepEqual(wykonane, ['ATRAPY', 'M1', 'M2', 'SEED', 'begin', 'A', 'rollback', 'begin', 'B ZEPSUTE', 'rollback', 'begin', 'C', 'rollback', 'select 1'])
  assert.equal(w.status, 'porazka')
  assert.deepEqual(w.migracje, { zastosowane: 2, blad: null })
  assert.deepEqual(w.pliki, [{ plik: 'a.sql', status: 'ok' }, { plik: 'b.sql', status: 'porazka', komunikat: 'relation "brak" does not exist' }, { plik: 'c.sql', status: 'ok' }])
  assert.deepEqual(w.wiersze, [{ ile: 2 }])
})

test('błąd migracji zatrzymuje przebieg: kolejne migracje i pliki nie biegną', async () => {
  const { db, wykonane } = atrapaBazy()
  const w = await uruchomNaBazie(db, {
    atrapy: 'ATRAPY', dostepne: [], migracje: [{ plik: 'm/1.sql', sql: 'M1' }, { plik: 'm/2.sql', sql: 'M2 ZEPSUTE' }, { plik: 'm/3.sql', sql: 'M3' }], seedy: [], pliki: [{ plik: 'a.sql', sql: 'A' }],
  })
  assert.deepEqual(wykonane, ['ATRAPY', 'M1', 'M2 ZEPSUTE'])
  assert.equal(w.status, 'porazka')
  assert.equal(w.migracje.zastosowane, 1)
  assert.equal(w.migracje.blad?.plik, 'm/2.sql')
  assert.deepEqual(w.pliki, [])
})

test('projekt bez paczki PGlite: status brak z powodem, bez błędu', () => wProjekcie(async (projekt) => {
  const w = await bazaTestowa(projekt, {})
  assert.equal(w.status, 'brak')
  assert.match(w.powod ?? '', /@electric-sql\/pglite/)
}, { 'supabase/migrations/20261201000000_a.sql': 'create table a (id int);\n' }))

test('CLI na paczce projektu: migracje po nazwie, plik asercji, pominięte rozszerzenie, kod 0', () => wProjekcie((projekt) => {
  const p = spawnSync(process.execPath, [CLI, '--sql', 'testy/asercje.sql', '--zapytanie', 'select count(*) from a'], { cwd: projekt, encoding: 'utf8' })
  assert.equal(p.status, 0, p.stderr)
  const w = JSON.parse(p.stdout)
  assert.equal(w.status, 'ok')
  assert.equal(w.tryb, 'tymczasowa')
  assert.deepEqual(w.migracje, { zastosowane: 2, blad: null })
  assert.deepEqual(w.pliki, [{ plik: 'testy/asercje.sql', status: 'ok' }])
  assert.deepEqual(w.pominieteRozszerzenia, ['pg_net'])
  assert.deepEqual(w.wiersze, [{ ile: 1 }])
}, Z_PACZKA))

test('CLI: zepsuta migracja daje kod 1 i wskazuje plik; brak pliku z --sql to kod 2', () => wProjekcie((projekt) => {
  writeFileSync(join(projekt, 'supabase/migrations/20261203000000_c.sql'), 'alter table brak add column x int; -- ZEPSUTE\n')
  const p = spawnSync(process.execPath, [CLI], { cwd: projekt, encoding: 'utf8' })
  assert.equal(p.status, 1)
  const w = JSON.parse(p.stdout)
  assert.equal(w.migracje.blad.plik, 'supabase/migrations/20261203000000_c.sql')
  assert.match(w.migracje.blad.komunikat, /does not exist/)
  assert.equal(spawnSync(process.execPath, [CLI, '--sql', 'nie-ma.sql'], { cwd: projekt, encoding: 'utf8' }).status, 2)
}, Z_PACZKA))
