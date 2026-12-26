#!/usr/bin/env node
// Bramka kopie: ta sama funkcja napisana drugi raz w projekcie (Vibersi: kopiowanie do schowka w czterech plikach, wiec poprawka
// w jednym miejscu nie naprawiala pozostalych). Trafienie = funkcja dodana albo zmieniona w fazie, ktora ma kopie; kopie bez
// udzialu fazy to liczba `zastane`. Bramka informacyjna: porazki nie daje. O blokowaniu zdecyduje operator po dwoch zadaniach
// (pole telemetrii bramki.kopie i wpisy „kopia” w dzienniku zadania).
// Lapie funkcje o tej samej tresci (funkcje-kodu.mjs), nie podobne: funkcja rozniaca sie jednym warunkiem nie jest trafieniem.
//
// Uzycie poza bramkami: node .claude/scripts/bramki/kopie.mjs [--baza <commit>] [--projekt <katalog>]
//   bez --baza: wszystkie kopie w projekcie; z --baza: tylko grupy z funkcja dodana albo zmieniona od tego commita.
//   Wynik (stdout, JSON): { grupy: [{ rozmiar, miejsca: [{ plik, linia, koniec, nazwa }] }] } od najwiekszej. Kod 0, 2 = zle argumenty.

import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { git, zmianyFazy } from './diff.mjs'
import { funkcjeKodu } from './funkcje-kodu.mjs'
import { toSamoPochodzenie } from './pochodzenie-nazw.mjs'

const KOD_ZLYCH_ARGUMENTOW = 2
const PLIK_KODU = /\.(?:[cm]?[jt]s|[jt]sx)$/
// Maszyneria szablonu, dokumentacja, kod cudzy i wygenerowany: kopii w nich projekt nie poprawia.
export const PLIK_POMINIETY = /^(?:\.claude|docs)\/|(?:^|\/)(?:node_modules|vendor|dist|build|coverage)\/|\.d\.[cm]?ts$|\.min\.|\.(?:gen|generated)\.|(?:^|\/)database\.types\.ts$/
const MAKS_BAJTOW = 512 * 1024
// Progi w zetonach (nazwa, znak, tekst), dobrane na Vibersi i dashboardzie 26.12.2026. Ponizej 18 zostaja jednolinijkowce
// (`zamknij`, `bezAkcji`), ktorych wspolna wersja nic nie daje. Funkcja, ktora czyta zmienne otaczajacej funkcji
// (`handleSubmit` w komponencie), wymaga przerobienia przy przenoszeniu, wiec liczy sie dopiero wieksza.
const MIN_ROZMIAR = 18
const MIN_ROZMIAR_Z_OTOCZENIA = 40
const MAKS_MIEJSC_W_OPISIE = 5

/** @typedef {import('./uruchom.mjs').WynikBramki} WynikBramki */
/** @typedef {import('./diff.mjs').ZmianyFazy} ZmianyFazy */
/** @typedef {{ plik: string, linia: number, koniec: number, nazwa: string }} Miejsce */
/** @typedef {{ rozmiar: number, miejsca: Miejsce[] }} GrupaKopii */
/** @typedef {import('./funkcje-kodu.mjs').FunkcjaKodu} FunkcjaKodu */

/** @param {string} projekt @returns {string[]} pliki kodu projektu: sledzone i nowe, bez ignorowanych */
function plikiKodu(projekt) {
  // Set: plik w konflikcie scalania git wypisuje kilka razy.
  return [...new Set(git(projekt, ['ls-files', '--cached', '--others', '--exclude-standard']).split('\n'))].filter((p) => {
    if (!PLIK_KODU.test(p) || PLIK_POMINIETY.test(p) ) return false
    // lstat: dowiazanie do pliku kodu to ten sam plik, a nie kopia.
    const opis = lstatSync(join(projekt, p), { throwIfNoEntry: false })
    return opis !== undefined && opis.isFile() && opis.size <= MAKS_BAJTOW
  }).sort()
}

/** @param {Miejsce} m @param {Miejsce} w @returns {boolean} m stoi w srodku w */
const wSrodku = (m, w) => m.plik === w.plik && m.linia >= w.linia && m.koniec <= w.koniec && m !== w

/**
 * @param {{ plik: string, uzywa: FunkcjaKodu['uzywa'] }} a
 * @param {{ plik: string, uzywa: FunkcjaKodu['uzywa'] }} b
 * @returns {boolean} te same nazwy oznaczaja w obu plikach to samo
 */
function teSameNazwy(a, b) {
  const nazwy = new Set([...a.uzywa.keys(), ...b.uzywa.keys()])
  return [...nazwy].every((n) => toSamoPochodzenie(n, { plik: a.plik, pochodzenie: a.uzywa.get(n) ?? {} }, { plik: b.plik, pochodzenie: b.uzywa.get(n) ?? {} }))
}

/**
 * @param {string} projekt
 * @returns {GrupaKopii[]} funkcje o tej samej tresci w co najmniej dwoch miejscach, od najwiekszej
 */
export function grupyKopii(projekt) {
  /** @type {Map<string, (GrupaKopii & { wzor: { plik: string, uzywa: FunkcjaKodu['uzywa'] } })[]>} odcisk -> grupy o roznym pochodzeniu nazw */
  const grupy = new Map()
  for (const plik of plikiKodu(projekt)) {
    for (const f of funkcjeKodu(readFileSync(join(projekt, plik), 'utf8'))) {
      if (f.rozmiar < (f.zOtoczenia ? MIN_ROZMIAR_Z_OTOCZENIA : MIN_ROZMIAR)) continue
      const miejsce = { plik, linia: f.linia, koniec: f.koniec, nazwa: f.nazwa }
      const oTejTresci = grupy.get(f.odcisk) ?? []
      const grupa = oTejTresci.find((g) => teSameNazwy(g.wzor, { plik, uzywa: f.uzywa }))
      if (grupa) grupa.miejsca.push(miejsce)
      else oTejTresci.push({ rozmiar: f.rozmiar, miejsca: [miejsce], wzor: { plik, uzywa: f.uzywa } })
      grupy.set(f.odcisk, oTejTresci)
    }
  }
  /** @type {GrupaKopii[]} */
  const wynik = []
  for (const g of [...grupy.values()].flat().filter((k) => k.miejsca.length > 1).sort((a, b) => b.rozmiar - a.rozmiar)) {
    // Funkcja w srodku skopiowanej funkcji znika razem z nia, wiec nie jest osobna kopia.
    if (!wynik.some((w) => g.miejsca.every((m) => w.miejsca.some((n) => wSrodku(m, n))))) wynik.push({ rozmiar: g.rozmiar, miejsca: g.miejsca })
  }
  return wynik
}

/** @param {Miejsce} m @param {ZmianyFazy} zmiany @returns {boolean} faza dodala albo zmienila linie tej funkcji */
export const zFazy = (m, zmiany) => (zmiany.dodaneLinie[m.plik] ?? []).some((l) => l >= m.linia && l <= m.koniec)

/** @param {Miejsce[]} miejsca @returns {string} */
function lista(miejsca) {
  const opis = miejsca.slice(0, MAKS_MIEJSC_W_OPISIE).map((m) => `${m.plik}:${m.linia} (${m.nazwa})`).join(', ')
  return miejsca.length > MAKS_MIEJSC_W_OPISIE ? `${opis} i ${miejsca.length - MAKS_MIEJSC_W_OPISIE} innych` : opis
}

/**
 * Jedno trafienie na grupe kopii: wskazuje pierwsza funkcje z fazy, opis wymienia pozostale miejsca.
 * @param {string} projekt
 * @param {ZmianyFazy} zmiany
 * @returns {WynikBramki}
 */
export function bramkaKopie(projekt, zmiany) {
  if (!zmiany.pliki.some((p) => PLIK_KODU.test(p) && !PLIK_POMINIETY.test(p))) {
    return { status: 'pominieta', sekundy: null, trafienia: [], powod: 'faza bez zmienionych plików kodu' }
  }
  const grupy = grupyKopii(projekt)
  const trafienia = grupy.flatMap(({ miejsca }) => {
    const pierwsze = miejsca.find((m) => zFazy(m, zmiany))
    if (!pierwsze) return []
    return [{ plik: pierwsze.plik, linia: pierwsze.linia, regula: 'kopia', opis: `funkcja ${pierwsze.nazwa} ma tę samą treść co ${lista(miejsca.filter((m) => m !== pierwsze))}` }]
  })
  return { status: 'ok', sekundy: null, trafienia, zastane: grupy.length - trafienia.length }
}

/** @param {string} komunikat @returns {never} */
function zleArgumenty(komunikat) {
  process.stderr.write(`kopie: ${komunikat}\nUzycie: kopie.mjs [--baza <commit>] [--projekt <katalog>]\n`)
  process.exit(KOD_ZLYCH_ARGUMENTOW)
}

/** @returns {{ baza: string | undefined, projekt: string }} */
function argumenty() {
  try {
    const { values } = parseArgs({ options: { baza: { type: 'string' }, projekt: { type: 'string' } } })
    return { baza: values.baza, projekt: resolve(values.projekt ?? process.cwd()) }
  } catch (e) {
    if (!(e instanceof TypeError)) throw e
    return zleArgumenty(e.message)
  }
}

/** @param {string} projekt @param {string} baza @returns {ZmianyFazy} */
function zmianyOd(projekt, baza) {
  try {
    return zmianyFazy(projekt, baza)
  } catch (e) {
    if (!(e instanceof Error && /baza fazy/.test(e.message))) throw e
    return zleArgumenty(e.message)
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { baza, projekt } = argumenty()
  const zmiany = baza === undefined ? null : zmianyOd(projekt, baza)
  const grupy = grupyKopii(projekt).filter((g) => !zmiany || g.miejsca.some((m) => zFazy(m, zmiany)))
  process.stdout.write(`${JSON.stringify({ grupy }, null, 1)}\n`)
}
