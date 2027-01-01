#!/usr/bin/env node
// Czesc doctor.sh: czy projekt potrzebuje `psql`. Seedy testow E2E wchodza na baze e2e wylacznie przez psql (db-sync autopilota,
// tester), a Supabase CLI go nie dostarcza. Bez niego autopilot zatrzymywal sie dopiero w fazie z pierwszym seedem.
// Wolane tylko przy scenariuszach [E2E]. Wynik: stan wiersza, gdy psql brakuje.
//   BRAK         seedy juz sa: bez psql scenariusze nie maja danych
//   UWAGA        jest baza e2e, seedow jeszcze nie ma: przyda sie, gdy faza doda pierwszy
//   nie dotyczy  projekt bez bazy e2e
//
// Uzycie: node psql.mjs <katalog-projektu>

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { envE2e, konfiguracja } from '../e2e/srodowisko.mjs'
import { PROFIL } from '../stack/profil.mjs'

/** @param {string} projekt @returns {'BRAK' | 'UWAGA' | 'nie dotyczy'} */
function stanBraku(projekt) {
  if (!konfiguracja(projekt, envE2e(projekt) ?? {}).bazaE2e) return 'nie dotyczy'
  const seedy = join(projekt, PROFIL.e2e.katalogSeedow)
  return existsSync(seedy) && readdirSync(seedy).some((n) => n.endsWith('.sql')) ? 'BRAK' : 'UWAGA'
}

const projekt = process.argv[2]
if (!projekt) {
  process.stderr.write('Użycie: node psql.mjs <katalog-projektu>\n')
  process.exit(2)
}
process.stdout.write(`${stanBraku(projekt)}\n`)
