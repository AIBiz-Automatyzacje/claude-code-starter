#!/usr/bin/env node
// Czesc doctor.sh: devDependencies bramek domkniecia (.claude/templates/bramki/package.json) w projekcie, ktory uzywa
// konfiguracji ESLint z szablonu (komentarz ze sciezka .claude/templates/bramki w eslint.config.*). Wiersz TSV jak
// ustawienia.mjs. Brak zaleznosci = UWAGA, nie BRAK: bramka bez narzedzia daje status `brak`, run idzie dalej.
//
// Uzycie: node zaleznosci-bramek.mjs <katalog-projektu>

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { manifesty } from '../stack/projekt.mjs'

/** @typedef {[string, string, string, string]} Wiersz */

const ELEMENT = 'bramki domknięcia'
const LISTA = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates', 'bramki', 'package.json')
const ZNACZNIK = '.claude/templates/bramki'
// typescript-eslint (reguly typowane) i Stryker uzywaja API JS TypeScriptu, ktorego TS >= 6.1 (natywny) nie ma.
const TS_MAKS = [6, 1]

/** @param {string} plik @returns {Record<string, unknown>} */
function czytajJson(plik) {
  return existsSync(plik) ? JSON.parse(readFileSync(plik, 'utf8')) : {}
}

/** @param {string} katalog @returns {string[]} */
const configiEslint = (katalog) => readdirSync(katalog).filter((n) => /^eslint\.config\.[cm]?[jt]s$/.test(n))

/**
 * Pakiet z ESLint: korzen albo katalog pierwszego poziomu. Dashboard trzyma go w frontend/, wiec wiersz liczony z korzenia mowil „nie dotyczy”.
 * @param {string} projekt @returns {string} '.' = korzen
 */
function pakietEslint(projekt) {
  return ['.', ...manifesty(projekt).map((m) => dirname(m))].find((k) => configiEslint(join(projekt, k)).length) ?? '.'
}

/** @param {string} projekt @returns {{ zSzablonu: boolean, progWTestach: boolean, wlasna: string | null }} */
function konfiguracjaEslint(projekt) {
  const pliki = configiEslint(projekt)
  const szablonowe = pliki.map((n) => readFileSync(join(projekt, n), 'utf8')).filter((tresc) => tresc.includes(ZNACZNIK))
  const zSzablonu = szablonowe.length > 0
  // Kopia sprzed 26.12.2026: prog 360 linii obejmuje testy, a reguly kodu kaza rozszerzac jeden plik testow modulu.
  const progWTestach = szablonowe.some((tresc) => tresc.includes("'max-lines':") && !tresc.includes("'max-lines': 'off'"))
  return { zSzablonu, progWTestach, wlasna: zSzablonu ? null : pliki[0] ?? null }
}

/** @param {string} projekt @param {string} nazwa @returns {string | null} wersja zainstalowanej paczki */
function zainstalowana(projekt, nazwa) {
  const wersja = czytajJson(join(projekt, 'node_modules', nazwa, 'package.json')).version
  return typeof wersja === 'string' ? wersja : null
}

/**
 * @param {string} korzen
 * @param {Record<string, string>} wymagane nazwa -> dokladna wersja
 * @returns {Wiersz}
 */
export function wierszBramek(korzen, wymagane) {
  const pakiet = pakietEslint(korzen)
  const projekt = join(korzen, pakiet)
  const { zSzablonu, progWTestach, wlasna } = konfiguracjaEslint(projekt)
  // Pilot mobile W6: Nawykometr ma wlasny eslint.config.js (eslint 9, eslint-config-expo) — wiersz „nie dotyczy” ukrywal, ze bramka
  // ESLint biegnie na regulach projektu, bez regul szablonu (rozmiar pliku, zlozonosc), a reszta bramek bez swoich konfiguracji.
  if (wlasna) {
    return [ELEMENT, 'UWAGA', `własny ${pakiet === '.' ? '' : `${pakiet}/`}${wlasna} bez konfiguracji szablonu — bramka ESLint biegnie na regułach projektu, bez reguł szablonu`,
      'osobne zadanie sprzątające: konfiguracja z .claude/templates/bramki/eslint.config.szablon.ts (README szablonu: „Bramki domknięcia”)']
  }
  if (!zSzablonu) {
    return [ELEMENT, 'nie dotyczy', 'brak eslint.config.* (README: „Bramki domknięcia”)', '—']
  }
  // W workspaces paczki i plik blokady sa w korzeniu, a nie w pakiecie z konfiguracja.
  const wersja = (/** @type {string} */ n) => zainstalowana(projekt, n) ?? zainstalowana(korzen, n)
  const brakujace = Object.keys(wymagane).filter((n) => !wersja(n))
  const problemy = brakujace.length ? [`brak: ${brakujace.join(', ')}`] : []
  const ts = wersja('typescript')
  const [major = 0, minor = 0] = (ts ?? '').split('.').map(Number)
  if (ts && (major > TS_MAKS[0] || (major === TS_MAKS[0] && minor >= TS_MAKS[1]))) {
    problemy.push(`typescript ${ts} — reguły typowane ESLint i Stryker wymagają < ${TS_MAKS.join('.')}`)
  }
  if (!problemy.length && progWTestach) {
    return [ELEMENT, 'UWAGA', 'eslint.config.* sprzed zmiany progu: limit 360 linii obejmuje też pliki testów',
      "w bloku TESTY dopisz 'max-lines': 'off' (wzór: .claude/templates/bramki/eslint.config.szablon.ts)"]
  }
  if (!problemy.length) return [ELEMENT, 'OK', `${Object.keys(wymagane).length} paczek z .claude/templates/bramki/package.json`, '—']
  const doInstalacji = (brakujace.length ? brakujace : ['typescript']).map((n) => `${n}@${wymagane[n]}`).join(' ')
  const menedzer = [projekt, korzen].some((k) => existsSync(join(k, 'pnpm-lock.yaml'))) ? 'pnpm add -D -E' : 'npm install -D -E'
  return [ELEMENT, 'UWAGA', problemy.join('; '), `${pakiet === '.' ? '' : `cd ${pakiet} && `}${menedzer} ${doInstalacji}`]
}

const projekt = process.argv[2]
if (!projekt) {
  process.stderr.write('Użycie: node zaleznosci-bramek.mjs <katalog-projektu>\n')
  process.exit(2)
}
const { devDependencies } = czytajJson(LISTA)
process.stdout.write(`${wierszBramek(projekt, devDependencies && typeof devDependencies === 'object' ? Object.fromEntries(Object.entries(devDependencies)) : {}).join('\t')}\n`)
