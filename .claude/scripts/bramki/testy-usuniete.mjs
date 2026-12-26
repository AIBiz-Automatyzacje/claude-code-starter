// Testy usuniete w fazie (pole telemetrii testy_usuniete): definicje it(/test( zniknete z plikow testow wzgledem bazy, ktorych
// faza nie dodala pod ta sama nazwa (przeniesienie = nie usuniecie). Zmiana nazwy testu tez trafia na liste, usuniety wiersz
// tabeli przypadkow (it.each) nie. Bramka informacyjna — domkniecie uzasadnia kazda pozycje (coding-rules, sekcja Testowanie).

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const PLIK_TESTOW = /\.(?:test|spec)\.[cm]?[jt]sx?$/
// Takze it.each: tabela w jednej linii albo zamkniecie tabeli wieloliniowej `])('nazwa', …`.
const DEFINICJA_TESTU = /^\s*(?:(?:it|test)(?:\.(?:only|skip|concurrent|todo|fails))*(?:\.(?:each|for)\(.*\))?|\]\))\(\s*(['"`])(.+?)\1/

/** @typedef {import('./uruchom.mjs').WynikBramki} WynikBramki */
/** @typedef {import('./uruchom.mjs').Trafienie} Trafienie */

/** @param {string} tekst @returns {{ nazwa: string, linia: number }[]} definicje it(/test( w tekscie z numerem linii */
export function definicjeTestow(tekst) {
  return tekst.split('\n').flatMap((l, i) => {
    const m = DEFINICJA_TESTU.exec(l)
    return m ? [{ nazwa: m[2], linia: i + 1 }] : []
  })
}

/**
 * Zdejmuje z listy pierwsze trafienie spelniajace warunek.
 * @param {{ plik: string, opis: string }[]} trafienia @param {(t: { plik: string, opis: string }) => boolean} warunek @returns {boolean}
 */
function zniesione(trafienia, warunek) {
  const i = trafienia.findIndex(warunek)
  if (i !== -1) trafienia.splice(i, 1)
  return i !== -1
}

/**
 * @param {string} diffU0 `git diff -U0` bazy fazy
 * @param {{ plik: string, nazwa: string }[]} dodane testy na liniach dodanych w fazie: kazdy znosi jedno usuniecie o tej nazwie
 * @returns {Trafienie[]}
 */
export function usunieteTesty(diffU0, dodane) {
  /** @type {{ plik: string, linia: number, regula: string, opis: string }[]} */
  const wynik = []
  /** @type {string | null} */
  let plik = null
  let liniaStara = 0
  // Naglowki `---` tylko miedzy `diff --git` a pierwszym `@@` — usunieta linia "-- komentarz" wyglada tak samo.
  let wNaglowku = false
  for (const l of diffU0.split('\n')) {
    if (l.startsWith('diff --git ')) {
      wNaglowku = true
      continue
    }
    if (wNaglowku && l.startsWith('--- ')) {
      plik = l.startsWith('--- a/') && PLIK_TESTOW.test(l) ? l.slice(6) : null
      continue
    }
    const hunk = /^@@ -(\d+)/.exec(l)
    if (hunk) {
      wNaglowku = false
      liniaStara = Number(hunk[1])
      continue
    }
    if (!plik || !l.startsWith('-')) continue
    const m = DEFINICJA_TESTU.exec(l.slice(1))
    if (m) wynik.push({ plik, linia: liniaStara, regula: 'test-usuniety', opis: m[2] })
    liniaStara++
  }
  // Najpierw ten sam plik: poprawiona linia definicji nie moze zniesc usuniecia testu o tej samej nazwie z innego pliku.
  /** @type {string[]} */
  const pozaPlikiem = []
  for (const d of dodane) if (!zniesione(wynik, (t) => t.opis === d.nazwa && t.plik === d.plik)) pozaPlikiem.push(d.nazwa)
  for (const nazwa of pozaPlikiem) zniesione(wynik, (t) => t.opis === nazwa)
  return wynik
}

/**
 * @param {string} projekt
 * @param {import('./diff.mjs').ZmianyFazy} zmiany
 * @returns {WynikBramki}
 */
export function bramkaTestyUsuniete(projekt, zmiany) {
  const obecne = zmiany.pliki.filter((p) => PLIK_TESTOW.test(p) && existsSync(join(projekt, p)))
  const dodane = obecne.flatMap((plik) => {
    const linie = new Set(zmiany.dodaneLinie[plik])
    return definicjeTestow(readFileSync(join(projekt, plik), 'utf8')).filter((d) => linie.has(d.linia)).map((d) => ({ plik, nazwa: d.nazwa }))
  })
  return { status: 'ok', sekundy: null, trafienia: usunieteTesty(zmiany.diffU0, dodane) }
}
