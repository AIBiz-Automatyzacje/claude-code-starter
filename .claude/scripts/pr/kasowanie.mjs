// Kasowanie danych w kodzie aplikacji: nowe `db.delete(tabela)`, `.from(…).delete()`, `prisma.x.deleteMany`, usuwanie plikow z magazynu
// i surowe `DELETE FROM`. PR z trzynastoma takimi miejscami dostal opis „nie dotyka migracji…”, bo ryzyko.mjs szukal kasowania tylko
// w plikach migracji (Exam Platform 2026-12-31). `.delete(` na Map, Set, naglowkach i uslugach nie jest kasowaniem w bazie.

const PLIK_KODU = /\.(?:[cm]?[jt]sx?|py|vue|svelte)$/
const KOMENTARZ = /^\s*(?:\/\/|\/?\*|#)/
const KASOWANIA = [
  // Drizzle: `tx.delete(sessions)`, takze z `.delete(` w nastepnej linii.
  /\b(?:db|tx|trx|database|\w+(?:Db|DB|Tx))\s*\.\s*delete\s*\(\s*\w[\w.]*\s*\)/g,
  // Dopisane ogniwo lancucha, ktorego poczatek stoi w niezmienionej linii.
  /^[ \t]*\.delete\(\s*\w*\s*\)/gm,
  /\.from\([^()]*\)\s*\.\s*delete\(/g,
  /\.storage\b[^;]{0,200}?\.remove\(/g,
  /\b(?:prisma|db|tx|trx)\s*\.\s*\w+\s*\.\s*delete(?:Many)?\s*\(/g,
  /\bnew\s+DeleteObjects?Command\s*\(/g,
  /\bdelete\s+from\s+["'`\w$]|\btruncate\s+table\b/gi,
]

/** @param {string[]} zmienione @param {string} znak @returns {Map<string, number>} miejsce kasowania (bez odstepow) -> ile razy */
function miejsca(zmienione, znak) {
  const tekst = zmienione.filter((l) => l.startsWith(znak)).map((l) => l.slice(1)).filter((l) => !KOMENTARZ.test(l)).join('\n')
  /** @type {Map<number, string>} poczatek wywolania w tekscie -> zapis; ten sam `.delete(` pasuje czasem do dwoch wzorow */
  const trafienia = new Map()
  for (const wzor of KASOWANIA) for (const m of tekst.matchAll(wzor)) trafienia.set(m.index + m[0].search(/delete|remove|truncate/i), m[0].replace(/\s+/g, ''))
  /** @type {Map<string, number>} */
  const ile = new Map()
  for (const zapis of trafienia.values()) ile.set(zapis, (ile.get(zapis) ?? 0) + 1)
  return ile
}

/**
 * @param {import('./ryzyko.mjs').Zmiana[]} zmiany pliki kodu PR (bez testow)
 * @returns {{ plik: string, ile: number }[]} pliki z nowymi miejscami kasowania; kod przeniesiony miedzy plikami nie jest nowy
 */
export function noweKasowania(zmiany) {
  const kod = zmiany.filter((z) => PLIK_KODU.test(z.plik))
  /** @type {Map<string, number>} */
  const usuniete = new Map()
  for (const z of kod) for (const [zapis, n] of miejsca(z.zmienione, '-')) usuniete.set(zapis, (usuniete.get(zapis) ?? 0) + n)
  return kod.flatMap((z) => {
    let ile = 0
    for (const [zapis, n] of miejsca(z.zmienione, '+')) {
      const przeniesione = Math.min(n, usuniete.get(zapis) ?? 0)
      usuniete.set(zapis, (usuniete.get(zapis) ?? 0) - przeniesione)
      ile += n - przeniesione
    }
    return ile ? [{ plik: z.plik, ile }] : []
  })
}
