// Skad pochodzi nazwa uzyta w funkcji (bramka kopie): dwie funkcje o tych samych krokach nie sa kopia, gdy `LIMIT` w jednym pliku
// to 10, a w drugim 500, albo gdy `SCHEMAT` przychodzi z innego modulu.

import { posix } from 'node:path'

/** @typedef {{ zrodlo?: string, nazwa?: string, tresc?: string }} Pochodzenie
 *   zrodlo i nazwa: import (`./schemat`, `SCHEMAT`); sama tresc: deklaracja w tym pliku; nic: nazwa globalna albo z otoczenia funkcji */

// Skrot z konfiguracji projektu (`@/lib/x`): korzenia nie znamy, wiec porownujemy koniec sciezki.
const SKROT = /^[@~]\//
const KONCOWKA_MODULU = /(?:\/index)?(?:\.[cm]?[jt]sx?)?$/

/** @param {string} plik @param {string} zrodlo @returns {string} sciezka modulu od korzenia; skrot zaczyna sie od `*` */
function sciezkaModulu(plik, zrodlo) {
  if (SKROT.test(zrodlo)) return `*${zrodlo.slice(1)}`.replace(KONCOWKA_MODULU, '')
  return zrodlo.startsWith('.') ? posix.join(posix.dirname(plik), zrodlo).replace(KONCOWKA_MODULU, '') : zrodlo
}

/** @param {string} a @param {string} b */
const tenSamModul = (a, b) => a === b || (a.startsWith('*') && b.endsWith(a.slice(1))) || (b.startsWith('*') && a.endsWith(b.slice(1)))

/**
 * @param {string} nazwa
 * @param {{ plik: string, pochodzenie: Pochodzenie }} a
 * @param {{ plik: string, pochodzenie: Pochodzenie }} b
 * @returns {boolean} nazwa oznacza w obu plikach to samo
 */
export function toSamoPochodzenie(nazwa, a, b) {
  const [p, q] = [a.pochodzenie, b.pochodzenie]
  if (p.tresc !== undefined && p.tresc === q.tresc) return true
  if (![p, q].some((x) => x.zrodlo !== undefined || x.tresc !== undefined)) return true
  // Kopia czesto importuje stala z pliku, w ktorym stoi oryginal.
  const modul = (/** @type {typeof a} */ x) => {
    if (x.pochodzenie.zrodlo !== undefined) return sciezkaModulu(x.plik, x.pochodzenie.zrodlo)
    return x.pochodzenie.tresc === undefined ? null : x.plik.replace(KONCOWKA_MODULU, '')
  }
  const [m, n] = [modul(a), modul(b)]
  return m !== null && n !== null && (p.nazwa ?? nazwa) === (q.nazwa ?? nazwa) && tenSamModul(m, n)
}
