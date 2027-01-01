// Zmiana schematu bazy zapisana w kodzie (Drizzle). Projekt, ktory wgrywa schemat przez `drizzle-kit push`, nie ma plikow migracji, wiec
// PR dodajacy tabele wygladal na zmiane bez wplywu na baze (Exam Platform 2026-12-31). Gdzie lezy schemat, mowi drizzle.config.*;
// usunieta tabele, kolumne i zmieniony typ kolumny widac z porownania definicji przed zmiana i po niej.

import { posix } from 'node:path'

const KONFIGURACJA = /(?:^|\/)drizzle(?:[.-][\w-]+)*\.config\.(?:[cm]?[jt]s|json)$/
const KATALOG_MIGRACJI = 'drizzle'
const MODUL_TABEL = /["']drizzle-orm\/[\w-]+-core["']/
const TABELA = /\b\w*[tT]able\w*\s*\(\s*["'`]([^"'`]+)["'`]\s*,\s*(?:\(?\s*\w*\s*\)?\s*=>\s*\(\s*)?\{/g
const KOMENTARZ = /^[+-]\s*(?:\/\/|\/?\*|$)/

/** @typedef {import('./ryzyko.mjs').Zmiana} Zmiana */
/** @typedef {{ pliki: string[], niszczace: string[], migracja: (plik: string) => boolean }} SchematDrizzle */

/** @param {string} tresc @param {string} pole @returns {string[]} sciezki z pola konfiguracji (napis albo lista) */
function pole(tresc, pole) {
  const wartosc = new RegExp(`\\b${pole}["']?\\s*:\\s*(\\[[^\\]]*\\]|["'\`][^"'\`]+["'\`])`).exec(tresc)?.[1] ?? ''
  return [...wartosc.matchAll(/["'`]([^"'`]+)["'`]/g)].map((m) => m[1])
}

/**
 * @param {string} wpis sciezka z pola `schema`, juz od korzenia repo
 * @returns {(plik: string) => boolean} `index.*` zwykle tylko zbiera pliki obok, wiec obejmuje caly katalog
 */
function zakres(wpis) {
  if (/[*{]/.test(wpis)) {
    const wzorzec = wpis.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\{([^}]*)\}/g, (_, lista) => `(?:${lista.replaceAll(',', '|')})`)
      .replace(/\*\*\/|\*\*|\*/g, (g) => (g === '**/' ? '(?:.*/)?' : g === '**' ? '.*' : '[^/]*'))
    return (plik) => new RegExp(`^${wzorzec}$`).test(plik)
  }
  const katalog = /(?:^|\/)index\.\w+$/.test(wpis) ? posix.dirname(wpis) : posix.extname(wpis) ? null : wpis
  return (plik) => plik === wpis || (katalog !== null && plik.startsWith(`${katalog}/`))
}

/**
 * Wpisy obiektu od podanego miejsca do zamykajacej klamry, podzielone na przecinkach pierwszego poziomu; bez komentarzy.
 * @param {string} tresc @param {number} od @returns {string[]}
 */
function wpisyObiektu(tresc, od) {
  const wpisy = ['']
  let glebokosc = 0
  for (const m of tresc.slice(od).matchAll(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[\s\S]/g)) {
    const t = m[0]
    if (t.startsWith('//') || t.startsWith('/*')) continue
    if (/^[)}\]]$/.test(t) && glebokosc-- === 0) break
    if (/^[({[]$/.test(t)) glebokosc++
    if (t === ',' && glebokosc === 0) wpisy.push('')
    else wpisy[wpisy.length - 1] += t
  }
  return wpisy
}

/** @param {string} tresc @returns {Map<string, Map<string, string>>} tabela -> (kolumna -> typ) */
export function tabele(tresc) {
  return new Map([...tresc.matchAll(TABELA)].map((m) => {
    const kolumny = wpisyObiektu(tresc, m.index + m[0].length).flatMap((w) => {
      const k = /^\s*["']?(\w+)["']?\s*:\s*(?:\w+\s*\.\s*)?(\w+)\s*\(\s*(?:["'`]([^"'`]+)["'`])?/.exec(w)
      return k ? [/** @type {[string, string]} */ ([k[3] ?? k[1], k[2]])] : []
    })
    return [m[1], new Map(kolumny)]
  }))
}

/** @param {Map<string, Map<string, string>>} przed @param {Map<string, Map<string, string>>} po @returns {string[]} co traci dane */
function utracone(przed, po) {
  return [...przed].flatMap(([tabela, kolumny]) => {
    const nowe = po.get(tabela)
    if (!nowe) return [`tabela ${tabela}`]
    return [...kolumny].flatMap(([kolumna, typ]) => {
      const nowy = nowe.get(kolumna)
      if (nowy === undefined) return [`kolumna ${tabela}.${kolumna}`]
      return nowy === typ ? [] : [`typ kolumny ${tabela}.${kolumna} (${typ} → ${nowy})`]
    })
  })
}

/**
 * @param {Zmiana[]} zmiany
 * @param {{ pliki: string[], przed: (plik: string) => string, po: (plik: string) => string }} repo lista plikow i tresc pliku
 *   przed zmiana i po niej ('' = pliku nie ma)
 * @returns {SchematDrizzle}
 */
export function schematDrizzle(zmiany, repo) {
  const konfiguracje = repo.pliki.filter((p) => KONFIGURACJA.test(p)).map((p) => ({ katalog: posix.dirname(p), tresc: repo.po(p) }))
  const wpisy = konfiguracje.flatMap(({ katalog, tresc }) => pole(tresc, 'schema').map((s) => zakres(posix.join(katalog, s).replace(/\/$/, ''))))
  const wyjscia = konfiguracje.map(({ katalog, tresc }) => `${posix.join(katalog, pole(tresc, 'out')[0] ?? KATALOG_MIGRACJI).replace(/\/$/, '')}/`)
  const schematu = zmiany.filter((z) => wpisy.some((w) => w(z.plik)) && z.zmienione.some((l) => !KOMENTARZ.test(l)))
    .map((z) => ({ plik: z.plik, przed: repo.przed(z.plik), po: repo.po(z.plik) })).filter((z) => MODUL_TABEL.test(z.przed) || MODUL_TABEL.test(z.po))
  // Porownanie wszystkich zmienionych plikow razem: tabela przeniesiona do innego pliku nie jest usunieta.
  const razem = (/** @type {'przed' | 'po'} */ strona) => new Map(schematu.flatMap((z) => [...tabele(z[strona])]))
  return {
    pliki: schematu.map((z) => z.plik),
    niszczace: utracone(razem('przed'), razem('po')),
    migracja: (plik) => plik.endsWith('.sql') && wyjscia.some((w) => plik.startsWith(w)),
  }
}
