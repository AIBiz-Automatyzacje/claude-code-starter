// Wykrycie narzedzi bramek w projekcie. Narzedzie jest, gdy projekt ma binarke w node_modules/.bin (zaleznosc projektu,
// nie globalna instalacja) i plik konfiguracji; inaczej bramka dostaje status `brak` z powodem. `nieDotyczy` = narzedzia tu nie
// oczekujemy, wiec jego brak nie jest dziura w kontrolach (podsumowanie zadania wypisuje tylko `brak`).

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { maStrone, zaleznosciManifestu } from '../stack/projekt.mjs'

/** @typedef {{ jest: true, bin: string, konfiguracja: string | null } | { jest: false, powod: string, nieDotyczy?: boolean }} Narzedzie */
/** @typedef {{ eslint: Narzedzie, tsc: Narzedzie, vitest: Narzedzie, knip: Narzedzie, sizeLimit: Narzedzie, stryker: Narzedzie }} Narzedzia */

export const KONFIGURACJE = {
  eslint: ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts', 'eslint.config.mts', 'eslint.config.cts'],
  tsc: ['tsconfig.json'],
  knip: ['knip.json', 'knip.jsonc', '.knip.json', '.knip.jsonc', 'knip.ts', 'knip.config.ts', 'knip.js', 'knip.config.js'],
  sizeLimit: ['.size-limit.json', '.size-limit.js', '.size-limit.mjs', '.size-limit.cjs', '.size-limit.ts'],
  stryker: ['stryker.config.json', 'stryker.config.mjs', 'stryker.config.js', 'stryker.config.cjs', 'stryker.conf.json', 'stryker.conf.mjs', 'stryker.conf.js', 'stryker.conf.cjs'],
}

// Paczki bramek wariantu szablonu: narzedzie spoza listy (np. budzet strony w aplikacji natywnej) nie jest brakiem projektu.
export const LISTA_WARIANTU = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates', 'bramki', 'package.json')
export const PACZKI = { eslint: 'eslint', tsc: 'typescript', vitest: 'vitest', knip: 'knip', sizeLimit: 'size-limit', stryker: '@stryker-mutator/core' }

/** @param {keyof typeof PACZKI} klucz @returns {boolean} czy wariant szablonu ma te kontrole; bez listy nie rozstrzygamy, wiec tak */
export function wariantMa(klucz) {
  return !existsSync(LISTA_WARIANTU) || zaleznosciManifestu(LISTA_WARIANTU).has(PACZKI[klucz])
}

// typescript-eslint (reguly typowane) i Stryker uzywaja API JS TypeScriptu, ktorego TS >= 6.1 (natywny) nie ma.
export const TS_MAKS = [6, 1]

/** @param {string} wersja numer albo zakres z package.json @returns {boolean} */
export function tsZaNowy(wersja) {
  const [major = 0, minor = 0] = (/\d+(?:\.\d+)?/.exec(wersja)?.[0] ?? '').split('.').map(Number)
  return major > TS_MAKS[0] || (major === TS_MAKS[0] && minor >= TS_MAKS[1])
}

/** @param {string} projekt @param {keyof typeof PACZKI} klucz @returns {string | null} powod, dla ktorego brak narzedzia jest tu normalny */
function nieDotyczy(projekt, klucz) {
  if (!existsSync(join(projekt, 'package.json'))) return 'katalog bez package.json'
  if (!wariantMa(klucz)) return 'wariant szablonu nie ma tej kontroli'
  if (klucz === 'sizeLimit' && !maStrone(projekt)) return 'pakiet bez strony w przegladarce'
  return null
}

/** @param {string} projekt @returns {Record<string, unknown>} */
export function packageJson(projekt) {
  const sciezka = join(projekt, 'package.json')
  if (!existsSync(sciezka)) return {}
  const dane = JSON.parse(readFileSync(sciezka, 'utf8'))
  return dane && typeof dane === 'object' ? dane : {}
}

/**
 * @param {string} projekt
 * @param {string} binarka nazwa w node_modules/.bin
 * @param {string[] | null} pliki pliki konfiguracji (null = narzedzie nie wymaga konfiguracji)
 * @param {string | null} kluczPackageJson klucz konfiguracji w package.json
 * @returns {Narzedzie}
 */
function narzedzie(projekt, binarka, pliki, kluczPackageJson = null) {
  const bin = join(projekt, 'node_modules', '.bin', binarka)
  if (!existsSync(bin)) return { jest: false, powod: `brak node_modules/.bin/${binarka} (zaleznosc projektu)` }
  if (!pliki) return { jest: true, bin, konfiguracja: null }
  const plik = pliki.find((p) => existsSync(join(projekt, p)))
  if (plik) return { jest: true, bin, konfiguracja: plik }
  if (kluczPackageJson && kluczPackageJson in packageJson(projekt)) return { jest: true, bin, konfiguracja: `package.json#${kluczPackageJson}` }
  return { jest: false, powod: `brak konfiguracji (${pliki[0]}${pliki.length > 1 ? ` i ${pliki.length - 1} wariantow nazwy` : ''})` }
}

/**
 * @param {string} projekt katalog glowny projektu
 * @returns {Narzedzia}
 */
export function wykryjNarzedzia(projekt) {
  /** @param {keyof typeof PACZKI} klucz @param {Narzedzie} n @returns {Narzedzie} */
  const ocen = (klucz, n) => {
    const powod = n.jest ? null : nieDotyczy(projekt, klucz)
    return powod ? { jest: false, powod, nieDotyczy: true } : n
  }
  return {
    eslint: ocen('eslint', narzedzie(projekt, 'eslint', KONFIGURACJE.eslint)),
    tsc: ocen('tsc', narzedzie(projekt, 'tsc', KONFIGURACJE.tsc)),
    vitest: ocen('vitest', narzedzie(projekt, 'vitest', null)),
    knip: ocen('knip', narzedzie(projekt, 'knip', KONFIGURACJE.knip, 'knip')),
    sizeLimit: ocen('sizeLimit', narzedzie(projekt, 'size-limit', KONFIGURACJE.sizeLimit, 'size-limit')),
    stryker: ocen('stryker', narzedzie(projekt, 'stryker', KONFIGURACJE.stryker)),
  }
}
