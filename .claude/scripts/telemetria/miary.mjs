// Miary zmian szablonu z listy wdrozen 2026-12-21 (fale budowania, testy w builderze, notatki miedzy jednostkami, baza testowa
// builderow danych, blokada testow akceptacyjnych). Czyste funkcje: z rekordow agentow fazy i ich wynikow w journalu.
// Faza sprzed zmiany ma te pola puste (null albo 0), wiec raport porownuje fazy starego i nowego szablonu w jednym okresie.

/** @typedef {import('./agent.mjs').WynikJournala} WynikJournala */
/** @typedef {{ id: string, rola: string | null, start?: string | null, koniec?: string | null }} AgentMiary */

/** @param {unknown} x @returns {Record<string, unknown>} */
const obiekt = (x) => (x !== null && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x)) : {})
/** @param {unknown} x @returns {number} */
const liczba = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)
/** @param {unknown} x @returns {unknown[]} */
const lista = (x) => (Array.isArray(x) ? x : [])

export const STATUSY_STRYKERA = ['ok', 'brak', 'pominieta', 'blad', 'nie-uruchomiono']

/**
 * Czy okresy pracy co najmniej dwoch builderow zachodza na siebie. null = mniej niz dwoch builderow z czasami.
 * @param {AgentMiary[]} buildery
 * @returns {boolean | null}
 */
export function budowaneRownolegle(buildery) {
  const okresy = buildery
    .map((a) => [a.start ? Date.parse(a.start) : NaN, a.koniec ? Date.parse(a.koniec) : NaN])
    .filter(([od, doKiedy]) => Number.isFinite(od) && Number.isFinite(doKiedy))
    .sort((a, b) => a[0] - b[0])
  if (okresy.length < 2) return null
  let koniec = okresy[0][1]
  for (const [od, doKiedy] of okresy.slice(1)) {
    if (od < koniec) return true
    koniec = Math.max(koniec, doKiedy)
  }
  return false
}

/** @param {AgentMiary[]} buildery @returns {number | null} sekundy od startu pierwszego do konca ostatniego buildera */
function czasBudowania(buildery) {
  const starty = buildery.map((a) => (a.start ? Date.parse(a.start) : NaN)).filter(Number.isFinite)
  const konce = buildery.map((a) => (a.koniec ? Date.parse(a.koniec) : NaN)).filter(Number.isFinite)
  if (!starty.length || !konce.length) return null
  return Math.round((Math.max(...konce) - Math.min(...starty)) / 1000)
}

/**
 * Testy dopisane przez builderow przed oddaniem jednostki (punkt 2). null = zaden builder nie zwrocil pola testyJednostki.
 * @param {Record<string, unknown>[]} wyniki wyniki builderow
 */
function testyBuilderow(wyniki) {
  const raporty = wyniki.map((w) => obiekt(w.testyJednostki)).filter((t) => typeof t.stryker === 'string')
  if (!raporty.length) return null
  return {
    raporty: raporty.length,
    stryker: Object.fromEntries(STATUSY_STRYKERA.map((s) => [s, raporty.filter((t) => t.stryker === s).length])),
    mutanty: raporty.reduce((s, t) => s + liczba(t.mutanty), 0),
    dopisane: raporty.reduce((s, t) => s + liczba(t.testyDopisane), 0),
  }
}

/**
 * Budowanie fazy: ile jednostek, czy rownolegle, ile trwalo i co builderzy oddali poza kodem.
 * @param {AgentMiary[]} agenci agenci fazy
 * @param {Map<string, WynikJournala>} journal
 */
export function budowanieFazy(agenci, journal) {
  const buildery = agenci.filter((a) => a.rola === 'build')
  const planner = agenci.filter((a) => a.rola === 'planner').at(-1)
  const fale = obiekt(planner ? journal.get(planner.id)?.wynik : null).fale
  const wyniki = buildery.map((a) => obiekt(journal.get(a.id)?.wynik))
  return {
    jednostki: buildery.length,
    // Liczba fal z planu fazy; null = planner sprzed fal budowania (pole strategia) albo bez wyniku.
    fale: Array.isArray(fale) ? fale.length : null,
    rownolegle: budowaneRownolegle(buildery),
    sekundy: czasBudowania(buildery),
    testy: testyBuilderow(wyniki),
    // Uwagi builderow, ktore rozlicza review (doPodjecia i nastepneKroki).
    uwagi_do_review: wyniki.reduce((s, w) => s + lista(w.doPodjecia).length + (Array.isArray(w.nastepneKroki) ? w.nastepneKroki.length : typeof w.nastepneKroki === 'string' && w.nastepneKroki.trim() ? 1 : 0), 0),
  }
}

/** @typedef {ReturnType<typeof budowanieFazy>} BudowanieFazy */
