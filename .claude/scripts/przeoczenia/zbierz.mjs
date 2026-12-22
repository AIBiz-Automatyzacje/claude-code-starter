// Propozycje regul z projektow (docs/reviews/propozycje-do-reviewerow.md, zapis compoundu /dev-pr) zebrane w repo szablonu.
// Liczy sie tylko to, co doszlo od ostatniego przegladu (`przejrzane` w reguly.json), pogrupowane wg recenzenta i klasy.
// Grupa z co najmniej MIN_ZRODEL pull requestami jest kandydatem na regule; reszta czeka na powtorke.

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import { MIN_ZRODEL } from './reguly.mjs'

export const PLIK_PROPOZYCJI = 'docs/reviews/propozycje-do-reviewerow.md'
/** @type {Record<string, string>} */
export const OS_AGENTA = {
  'correctness-reviewer': 'correctness', 'security-sentinel': 'security', 'test-coverage-reviewer': 'test-coverage',
  'spec-compliance-reviewer': 'spec-compliance', 'architecture-strategist': 'code-quality', 'performance-oracle': 'performance',
}

/** @typedef {import('./reguly.mjs').ListaRegul} ListaRegul */
/** @typedef {{ projekt: string, zadanie: string, agent: string, klasa: string, tresc: string, pr: string[] }} Propozycja */
/** @typedef {{ os: string, klasa: string, pr: string[], kandydat: boolean, regulyNaLiscie: string[], propozycje: { projekt: string, zadanie: string, tresc: string }[] }} Grupa */

/**
 * Plik propozycji: wersja z origin/main (compound pushuje na glowna, a katalog roboczy bywa na starszej galezi), inaczej z dysku.
 * @param {string} katalog
 * @returns {string}
 */
export function trescPropozycji(katalog) {
  const p = spawnSync('git', ['-C', katalog, 'show', `origin/main:${PLIK_PROPOZYCJI}`], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (p.status === 0) return p.stdout
  const plik = join(katalog, PLIK_PROPOZYCJI)
  return existsSync(plik) ? readFileSync(plik, 'utf8') : ''
}

/** @param {string} tekst @param {string} projekt @returns {Propozycja[]} w kolejnosci pliku (compound dopisuje na koncu) */
export function propozycjeZPliku(tekst, projekt) {
  /** @type {Propozycja[]} */
  const wynik = []
  let zadanie = ''
  for (const linia of tekst.replace(/\r\n/g, '\n').split('\n')) {
    const naglowek = /^## \d{4}-\d{2}-\d{2} (.+)$/.exec(linia)
    if (naglowek) zadanie = naglowek[1].trim()
    const m = /^- ([\w-]+) ← ([\w-]+): (.+)$/.exec(linia)
    if (!m) continue
    const pr = [...new Set([...m[3].matchAll(/PR #(\d+)/g)].map((x) => `${projekt} PR ${x[1]}`))]
    wynik.push({ projekt, zadanie, agent: m[1], klasa: m[2], tresc: m[3], pr })
  }
  return wynik
}

/**
 * @param {string[]} katalogi projekty na dysku
 * @param {ListaRegul} lista
 * @returns {{ projekty: { projekt: string, propozycji: number, przejrzane: number, nowe: number }[], grupy: Grupa[] }}
 */
export function zbierz(katalogi, lista) {
  /** @type {Map<string, Grupa>} */
  const grupy = new Map()
  const projekty = katalogi.map((katalog) => {
    const projekt = basename(katalog.replace(/[\\/]+$/, ''))
    const wszystkie = propozycjeZPliku(trescPropozycji(katalog), projekt)
    const przejrzane = lista.przejrzane[projekt] ?? 0
    const nowe = wszystkie.slice(przejrzane)
    for (const p of nowe) {
      const os = OS_AGENTA[p.agent] ?? p.agent
      const klucz = `${os} ${p.klasa}`
      const g = grupy.get(klucz) ?? {
        os, klasa: p.klasa, pr: [], kandydat: false, propozycje: [],
        regulyNaLiscie: lista.reguly.filter((r) => r.os === os && r.klasa === p.klasa).map((r) => r.id),
      }
      g.pr = [...new Set([...g.pr, ...p.pr])]
      g.kandydat = g.pr.length >= MIN_ZRODEL
      g.propozycje.push({ projekt, zadanie: p.zadanie, tresc: p.tresc })
      grupy.set(klucz, g)
    }
    return { projekt, propozycji: wszystkie.length, przejrzane, nowe: nowe.length }
  })
  return { projekty, grupy: [...grupy.values()].sort((a, b) => b.pr.length - a.pr.length) }
}
