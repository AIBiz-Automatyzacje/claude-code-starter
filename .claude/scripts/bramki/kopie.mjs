#!/usr/bin/env node
// Bramka kopie: ta sama funkcja napisana drugi raz w projekcie (Vibersi: kopiowanie do schowka w czterech plikach, wiec poprawka
// w jednym miejscu nie naprawiala pozostalych). Trafienie = funkcja dodana albo zmieniona w fazie, ktora ma kopie; pozostale
// kopie projektu to liczba `zastane`. Bramka informacyjna: lista idzie do dossier fazy, a porazki nie daje. O blokowaniu zdecyduje
// operator po dwoch zadaniach (pole telemetrii bramki.kopie).
//
// Uzycie poza bramkami: node .claude/scripts/bramki/kopie.mjs [--baza <commit>] [--projekt <katalog>]
//   bez --baza: wszystkie kopie w projekcie; z --baza: tylko te, w ktorych jest funkcja zmieniona od commita.
//   Wynik (stdout, JSON): { grupy: [{ rozmiar, miejsca: [{ plik, linia, nazwa }] }] } od najwiekszej. Kod wyjscia 0, 2 = zle argumenty.

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { git, zmianyFazy } from './diff.mjs'
import { funkcjeKodu } from './funkcje-kodu.mjs'

const PLIK_KODU = /\.(?:[cm]?[jt]s|[jt]sx)$/
// Maszyneria szablonu, kod cudzy i wygenerowany: kopii w nich projekt nie poprawia.
const PLIK_POMINIETY = /(?:^|\/)(?:\.claude|node_modules|vendor|dist|build|coverage)\/|\.d\.[cm]?ts$|\.min\.|(?:^|[./-])(?:generated|gen)\.|(?:^|\/)database\.types\.ts$/
const MAKS_BAJTOW = 512 * 1024
export const MIN_ROZMIAR = 1

/** @typedef {import('./uruchom.mjs').WynikBramki} WynikBramki */
/** @typedef {{ plik: string, linia: number, koniec: number, nazwa: string }} Miejsce */
/** @typedef {{ rozmiar: number, miejsca: Miejsce[] }} GrupaKopii */

/** @param {string} projekt @returns {string[]} pliki kodu projektu: sledzone i nowe, bez ignorowanych */
function plikiKodu(projekt) {
  return git(projekt, ['ls-files', '--cached', '--others', '--exclude-standard']).split('\n')
    .filter((p) => PLIK_KODU.test(p) && !PLIK_POMINIETY.test(p) && existsSync(join(projekt, p)) && statSync(join(projekt, p)).size <= MAKS_BAJTOW)
    .sort()
}

/**
 * @param {string} projekt
 * @param {number} [prog]
 * @returns {GrupaKopii[]} funkcje o tej samej tresci w co najmniej dwoch miejscach, od najwiekszej
 */
export function grupyKopii(projekt, prog = MIN_ROZMIAR) {
  /** @type {Map<string, GrupaKopii>} */
  const grupy = new Map()
  for (const plik of new Set(plikiKodu(projekt))) {
    for (const f of funkcjeKodu(readFileSync(join(projekt, plik), 'utf8'))) {
      if (f.rozmiar < prog) continue
      const grupa = grupy.get(f.odcisk) ?? { rozmiar: f.rozmiar, miejsca: [] }
      grupa.miejsca.push({ plik, linia: f.linia, koniec: f.koniec, nazwa: f.nazwa })
      grupy.set(f.odcisk, grupa)
    }
  }
  const kopie = [...grupy.values()].filter((g) => g.miejsca.length > 1).sort((a, b) => b.rozmiar - a.rozmiar)
  return kopie
}
