// Zmiana schematu bazy zapisana w kodzie (Drizzle). Projekt, ktory wgrywa schemat przez `drizzle-kit push`, nie ma plikow migracji, wiec
// PR dodajacy tabele wygladal na zmiane bez wplywu na baze (Exam Platform 2026-12-31). Gdzie lezy schemat, mowi drizzle.config.*;
// usunieta tabele, kolumne i zmieniony typ kolumny widac z porownania definicji przed zmiana i po niej.

import { posix } from 'node:path'

import { bezKomentarzy, wpisyNawiasu } from './czytanie-kodu.mjs'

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

/** @typedef {{ typ: string, limity: Record<string, number> }} Kolumna */
/** @typedef {{ kolumny: Map<string, Kolumna>, niepelna: boolean }} Tabela niepelna = czesc kolumn pochodzi z obiektu, ktorego nie znaleziono */

/** @param {string} tresc bez komentarzy @param {number} od miejsce za klamra @param {Map<string, Tabela>} wspolne obiekty dolaczane przez `...nazwa` @returns {Tabela} */
function kolumny(tresc, od, wspolne) {
  /** @type {Tabela} */
  const wynik = { kolumny: new Map(), niepelna: false }
  for (const w of wpisyNawiasu(tresc, od).wpisy) {
    const dolaczone = /^\s*\.\.\.\s*([\w$.]+)/.exec(w)?.[1]
    if (dolaczone) {
      const obiekt = wspolne.get(dolaczone)
      for (const [nazwa, k] of obiekt?.kolumny ?? []) wynik.kolumny.set(nazwa, k)
      wynik.niepelna ||= obiekt?.niepelna ?? true
      continue
    }
    const k = /^\s*["']?(\w+)["']?\s*:\s*(?:\w+\s*\.\s*)?(\w+)\s*\(\s*(?:["'`]([^"'`]+)["'`])?/.exec(w)
    if (k) wynik.kolumny.set(k[3] ?? k[1], { typ: k[2], limity: Object.fromEntries([...w.matchAll(/\b(length|precision|scale|dimensions)\s*:\s*(\d+)/g)].map((m) => [m[1], Number(m[2])])) })
  }
  return wynik
}

/** @param {string} surowa tresc wszystkich plikow schematu @returns {Map<string, Tabela>} */
export function tabele(surowa) {
  const tresc = bezKomentarzy(surowa)
  /** @type {Map<string, Tabela>} */
  const wspolne = new Map()
  for (const m of tresc.matchAll(/\bconst\s+([\w$]+)\s*(?::[^=]+)?=\s*\{/g)) wspolne.set(m[1], kolumny(tresc, m.index + m[0].length, wspolne))
  return new Map([...tresc.matchAll(TABELA)].map((m) => [m[1], kolumny(tresc, m.index + m[0].length, wspolne)]))
}

/** @param {Kolumna} stara @param {Kolumna} nowa @returns {string | null} zmiana, ktora przepisuje albo obcina dane */
function zmianaTypu(stara, nowa) {
  if (stara.typ !== nowa.typ) return `${stara.typ} → ${nowa.typ}`
  const mniejszy = Object.entries(nowa.limity).find(([pole, n]) => stara.limity[pole] === undefined || n < stara.limity[pole])
  return mniejszy ? `${mniejszy[0]} ${stara.limity[mniejszy[0]] ?? 'bez limitu'} → ${mniejszy[1]}` : null
}

/** @param {Map<string, Tabela>} przed @param {Map<string, Tabela>} po @returns {string[]} co traci dane */
function utracone(przed, po) {
  return [...przed].flatMap(([tabela, stara]) => {
    const nowa = po.get(tabela)
    if (!nowa) return [`tabela ${tabela}`]
    return [...stara.kolumny].flatMap(([nazwa, k]) => {
      const teraz = nowa.kolumny.get(nazwa)
      if (!teraz) return [`kolumna ${tabela}.${nazwa}${nowa.niepelna ? ' (albo przeniesiona do wspólnego obiektu: sprawdź)' : ''}`]
      const zmiana = zmianaTypu(k, teraz)
      return zmiana ? [`typ kolumny ${tabela}.${nazwa} (${zmiana})`] : []
    })
  })
}

/**
 * @param {Zmiana[]} zmiany
 * @param {{ pliki: string[], plikiPrzed: string[], przed: (plik: string) => string, po: (plik: string) => string }} repo listy plikow po zmianie
 *   i przed nia oraz tresc pliku w obu stanach ('' = pliku nie ma)
 * @returns {SchematDrizzle}
 */
export function schematDrizzle(zmiany, repo) {
  const konfiguracje = repo.pliki.filter((p) => KONFIGURACJA.test(p)).map((p) => ({ katalog: posix.dirname(p), tresc: repo.po(p) }))
  const wpisy = konfiguracje.flatMap(({ katalog, tresc }) => pole(tresc, 'schema').map((s) => zakres(posix.join(katalog, s).replace(/\/$/, ''))))
  const wyjscia = konfiguracje.map(({ katalog, tresc }) => `${posix.join(katalog, pole(tresc, 'out')[0] ?? KATALOG_MIGRACJI).replace(/\/$/, '')}/`)
  const wSchemacie = (/** @type {string} */ plik) => wpisy.some((w) => w(plik))
  const schematu = zmiany.filter((z) => wSchemacie(z.plik) && z.zmienione.some((l) => !KOMENTARZ.test(l)))
    .filter((z) => MODUL_TABEL.test(repo.przed(z.plik)) || MODUL_TABEL.test(repo.po(z.plik))).map((z) => z.plik)
  // Caly schemat naraz: tabela przeniesiona do innego pliku nie jest usunieta, a wspolne kolumny bywaja w pliku spoza PR.
  const calosc = (/** @type {string[]} */ pliki, /** @type {(plik: string) => string} */ tresc) => tabele(pliki.filter(wSchemacie).map(tresc).join('\n'))
  return {
    pliki: schematu,
    niszczace: schematu.length ? utracone(calosc(repo.plikiPrzed, repo.przed), calosc(repo.pliki, repo.po)) : [],
    migracja: (plik) => plik.endsWith('.sql') && wyjscia.some((w) => plik.startsWith(w)),
  }
}
