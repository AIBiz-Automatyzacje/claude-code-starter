// Kasowanie danych w kodzie aplikacji: `db.delete(tabela)`, `.from(…).delete()`, `prisma.x.deleteMany`, usuwanie plikow z magazynu
// i surowe `DELETE FROM`. PR z trzynastoma takimi miejscami dostal opis „nie dotyka migracji…”, bo ryzyko.mjs szukal kasowania tylko
// w plikach migracji (Exam Platform 2026-12-31). Porownujemy cale instrukcje razem z warunkiem sprzed zmiany i po niej: usuniete
// `.where(…)` jest grozniejsze niz nowe kasowanie. `.delete(` na Map, Set, naglowkach i uslugach nie jest kasowaniem w bazie.

import { bezKomentarzy, napisy, wpisyNawiasu } from './czytanie-kodu.mjs'

const PLIK_KODU = /\.(?:[cm]?[jt]sx?|py|vue|svelte)$/
const WYWOLANIE = /\.\s*(deleteMany|deleteFrom|delete|remove)\s*\(|\bnew\s+DeleteObjects?Command\s*\(/g
const ODBIORCA_BAZY = /(?:^|[^\w$])(?:db|tx|trx|database)\s*!?\s*$/
const TABELA_W_ARGUMENCIE = /^\s*[A-Za-z_$][\w$.]*\s*$/
// `import { klienci } from "@/db/schema"` albo `import * as schema from '../schema'`: z tych nazw biora sie argumenty `.delete(tabela)`.
const IMPORT_TABEL = /\bimport\s+(?:type\s+)?([^;'"]*?)\s*\bfrom\s*["'][^"']*(?:schema|\/db)[^"']*["']/g
const SQL = [/\b(?:DELETE\s+FROM|TRUNCATE(?:\s+TABLE)?)\s+["$\w]/, /\bdelete\s+from\s+\S+\s+(?:where|using)\b|\btruncate\s+table\s/]
const SQL_W_ZNACZNIKU = /\b(?:delete\s+from|truncate)\s/i

/** @typedef {{ plik: string, nowe: number, zmienione: number }} Kasowanie nowe = nowych miejsc, zmienione = miejsc z innym warunkiem niz przed zmiana */

/** @param {string} tresc @param {number} od miejsce za nawiasem otwierajacym wywolania @returns {number} koniec lancucha `.where(…).returning()` */
function koniecLancucha(tresc, od) {
  let { koniec } = wpisyNawiasu(tresc, od)
  for (;;) {
    const ogniwo = /^\s*\??\.\s*\w+\s*\(/.exec(tresc.slice(koniec))
    if (!ogniwo) return koniec
    koniec = wpisyNawiasu(tresc, koniec + ogniwo[0].length).koniec
  }
}

/** @param {string} metoda @param {string} przed kod przed wywolaniem @param {string} argument @param {Set<string>} zeSchematu @returns {boolean} */
function kasujeDane(metoda, przed, argument, zeSchematu) {
  const zTabeli = /\.\s*from\s*\([^()]*\)\s*$/.test(przed)
  if (metoda === 'remove') return zTabeli && /\.\s*storage\s*\.\s*from\s*\([^()]*\)\s*$/.test(przed)
  if (metoda === 'deleteFrom' || zTabeli) return true
  if (/\b(?:prisma|db|tx|trx)\s*\.\s*\w+\s*$/.test(przed) && (metoda === 'deleteMany' || /^\s*\{/.test(argument))) return true
  if (metoda !== 'delete' || !TABELA_W_ARGUMENCIE.test(argument)) return false
  return ODBIORCA_BAZY.test(przed) || zeSchematu.has(argument.trim().split('.')[0])
}

/** @param {string} surowa tresc pliku @returns {{ miejsce: string, instrukcja: string }[]} miejsce = co jest kasowane; instrukcja = cale wywolanie z warunkiem */
export function instrukcjeKasowania(surowa) {
  const tresc = bezKomentarzy(surowa)
  const zeSchematu = new Set([...tresc.matchAll(IMPORT_TABEL)].flatMap((m) => m[1].match(/[\w$]+/g) ?? []))
  const bezOdstepow = (/** @type {string} */ t) => t.replace(/\s+/g, '').replace(/,(?=[)\]}])/g, '')
  const wywolania = [...tresc.matchAll(WYWOLANIE)].flatMap((m) => {
    const argumentOd = m.index + m[0].length
    const przed = tresc.slice(Math.max(0, m.index - 300), m.index)
    const argument = wpisyNawiasu(tresc, argumentOd).wpisy[0]
    if (m[1] && !kasujeDane(m[1], przed, argument, zeSchematu)) return []
    const zrodlo = /(?:\.\s*from\s*\([^()]*\)|[\w$]+)\s*$/.exec(przed)?.[0] ?? ''
    const instrukcja = bezOdstepow(zrodlo + tresc.slice(m.index, koniecLancucha(tresc, argumentOd)))
    return [{ miejsce: bezOdstepow(`${zrodlo}.${m[1] ?? 'plik'}(${/^\s*\{/.test(argument) ? '' : argument}`), instrukcja }]
  })
  const surowe = napisy(tresc).filter(({ tekst, od }) => SQL.some((w) => w.test(tekst)) || (/\bsql\s*$/.test(tresc.slice(Math.max(0, od - 20), od)) && SQL_W_ZNACZNIKU.test(tekst)))
    .map(({ tekst }) => ({ miejsce: bezOdstepow(/(?:delete\s+from|truncate)\s+\S+/i.exec(tekst)?.[0] ?? tekst), instrukcja: bezOdstepow(tekst) }))
  return [...wywolania, ...surowe]
}

/**
 * @param {{ plik: string, przed: string, po: string }[]} pliki kod zmieniony w PR, bez testow
 * @returns {Kasowanie[]} instrukcja przeniesiona bez zmian do innego pliku nie jest nowa
 */
export function noweKasowania(pliki) {
  const kod = pliki.filter((p) => PLIK_KODU.test(p.plik))
  const stare = kod.flatMap((p) => instrukcjeKasowania(p.przed))
  /** @param {{ miejsce: string, instrukcja: string }} i @param {'miejsce' | 'instrukcja'} pole @returns {boolean} true = zdjeto ze starych */
  const zdejmij = (i, pole) => {
    const n = stare.findIndex((s) => s[pole] === i[pole])
    if (n !== -1) stare.splice(n, 1)
    return n !== -1
  }
  const inne = kod.flatMap((p) => instrukcjeKasowania(p.po).map((i) => ({ ...i, plik: p.plik }))).filter((i) => !zdejmij(i, 'instrukcja'))
  /** @type {Map<string, Kasowanie>} */
  const wynik = new Map()
  for (const i of inne) {
    const k = wynik.get(i.plik) ?? { plik: i.plik, nowe: 0, zmienione: 0 }
    k[zdejmij(i, 'miejsce') ? 'zmienione' : 'nowe'] += 1
    wynik.set(i.plik, k)
  }
  return [...wynik.values()]
}
