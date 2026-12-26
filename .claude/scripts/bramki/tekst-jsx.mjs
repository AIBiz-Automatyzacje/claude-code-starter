// Ktore zetony sa trescia elementu JSX (`<Naglowek>Kontakt</Naglowek>`), a nie kodem. Bez tego slowo rowne nazwie komponentu
// albo parametru wygladaloby jak odwolanie do niego i dwa rozne ekrany dostalyby ten sam odcisk (funkcje-kodu.mjs).

/** @typedef {import('./funkcje-kodu.mjs').Zeton} Zeton */

// Slowa, po ktorych `<` otwiera element; po kazdej innej nazwie to porownanie albo parametry typu.
const PRZED_ELEMENTEM = new Set(['return', 'case', 'default', 'else', 'yield', 'await'])

/**
 * @param {Zeton[]} z
 * @param {Map<number, number>} pary indeks otwarcia nawiasu -> zamkniecia
 * @returns {{ teksty: Set<number>, wyrazenia: Set<number> }} indeksy: zetony tekstu widocznego na ekranie i klamry `{wartosc}`,
 *   ktore w JSX otaczaja wyrazenie, a nie pola obiektu
 */
export function tekstyJsx(z, pary) {
  /** @type {Set<number>} */
  const teksty = new Set()
  /** @type {Set<number>} */
  const wyrazenia = new Set()
  /** @type {Set<number>} elementy przeczytane razem z rodzicem */
  const przeczytane = new Set()
  const t = (/** @type {number} */ k) => (z[k]?.typ === 'tekst' ? '' : z[k]?.t ?? '')

  /**
   * @param {number} od indeks za `<` albo `</`
   * @returns {{ za: number, pusty: boolean, klamry: number[] } | null} indeks za `>`; null = to nie jest znacznik (np. parametry typu)
   */
  const znacznik = (od) => {
    if (t(od) !== '>' && z[od]?.typ !== 'nazwa') return null
    /** @type {number[]} */
    const klamry = []
    for (let k = od; k < z.length; k = (pary.get(k) ?? k) + 1) {
      if (t(k) === '>') return { za: k + 1, pusty: t(k - 1) === '/', klamry }
      if (t(k) === '{') klamry.push(k)
      if (['<', ';', ',', ')', '=>'].includes(t(k)) || (t(k) === 'extends' && k === od + 1)) return null
    }
    return null
  }

  /**
   * @param {number} od indeks `<`
   * @returns {{ za: number, tresc: number[], klamry: number[], elementy: number[] } | null} null = element bez zamkniecia, wiec to nie JSX
   */
  const element = (od) => {
    const otwarcie = znacznik(od + 1)
    if (!otwarcie) return null
    const { klamry } = otwarcie
    if (otwarcie.pusty) return { za: otwarcie.za, tresc: [], klamry, elementy: [od] }
    /** @type {number[]} */
    const tresc = []
    const elementy = [od]
    for (let k = otwarcie.za; k < z.length;) {
      if (t(k) === '<' && t(k + 1) === '/') {
        const zamkniecie = znacznik(k + 2)
        return zamkniecie && { za: zamkniecie.za, tresc, klamry, elementy }
      }
      const dziecko = t(k) === '<' ? element(k) : null
      if (t(k) === '<' && !dziecko) return null
      if (dziecko) {
        tresc.push(...dziecko.tresc)
        klamry.push(...dziecko.klamry)
        elementy.push(...dziecko.elementy)
        k = dziecko.za
      } else if (t(k) === '{') {
        klamry.push(k)
        k = (pary.get(k) ?? k) + 1
      } else tresc.push(k++)
    }
    return null
  }

  z.forEach((_, k) => {
    if (t(k) !== '<' || t(k + 1) === '/' || przeczytane.has(k)) return
    const przed = z[k - 1]
    if (przed && ((przed.typ === 'nazwa' && !PRZED_ELEMENTEM.has(przed.t)) || przed.typ === 'tekst' || /^(?:\d.*|[)\]])$/.test(przed.t))) return
    const wynik = element(k)
    for (const e of wynik?.elementy ?? []) przeczytane.add(e)
    for (const i of wynik?.tresc ?? []) teksty.add(i)
    for (const i of wynik?.klamry ?? []) wyrazenia.add(i)
  })
  return { teksty, wyrazenia }
}
