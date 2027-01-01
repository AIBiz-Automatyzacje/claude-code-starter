// Czytanie kodu JS/TS bez parsera: komentarze, napisy i nawiasy. Wystarcza do szukania wywolan w opisie ryzyka PR (kasowanie.mjs,
// schemat-drizzle.mjs); napis w cudzyslowie nie przechodzi do nastepnej linii, wiec apostrof w tekscie JSX nie polyka reszty pliku.

const ZNAK = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|[\s\S]/g

/** @param {string} tresc @returns {string} tresc bez komentarzy; adres w napisie (`https://…`) zostaje */
export function bezKomentarzy(tresc) {
  return tresc.replace(ZNAK, (t) => (t.startsWith('//') || (t.startsWith('/*') && t.length > 1) ? ' ' : t))
}

/** @param {string} tresc @returns {{ tekst: string, od: number }[]} napisy i szablony z ogranicznikami */
export function napisy(tresc) {
  return [...tresc.matchAll(ZNAK)].filter((m) => /^["'`]/.test(m[0]) && m[0].length > 1).map((m) => ({ tekst: m[0], od: m.index }))
}

/**
 * Wpisy od podanego miejsca do zamykajacego nawiasu, podzielone na przecinkach pierwszego poziomu.
 * @param {string} tresc bez komentarzy @param {number} od miejsce za nawiasem otwierajacym @returns {{ wpisy: string[], koniec: number }} koniec = miejsce za nawiasem
 */
export function wpisyNawiasu(tresc, od) {
  const wpisy = ['']
  let glebokosc = 0
  let koniec = od
  for (const m of tresc.slice(od).matchAll(ZNAK)) {
    const t = m[0]
    koniec = od + m.index + t.length
    if (/^[)}\]]$/.test(t) && glebokosc-- === 0) break
    if (/^[({[]$/.test(t)) glebokosc++
    if (t === ',' && glebokosc === 0) wpisy.push('')
    else wpisy[wpisy.length - 1] += t
  }
  return { wpisy, koniec }
}
