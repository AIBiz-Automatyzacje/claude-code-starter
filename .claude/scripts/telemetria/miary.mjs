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
export const TRYBY_BAZY = ['lokalna', 'tymczasowa', 'brak']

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
 * Na czym builderzy sprawdzili migracje i SQL (punkt 4). null = zadna jednostka fazy nie zwrocila pola baza z trybem pracy na SQL.
 * @param {Record<string, unknown>[]} wyniki wyniki builderow
 */
function bazaBuilderow(wyniki) {
  const tryby = wyniki.map((w) => w.baza).filter((b) => typeof b === 'string' && TRYBY_BAZY.includes(b))
  if (!tryby.length) return null
  return Object.fromEntries(TRYBY_BAZY.map((t) => [t, tryby.filter((b) => b === t).length]))
}

/** @param {unknown} id @returns {string} numer jednostki w jednej postaci („IU-2”, „2”) — jak kluczIu w dev-docs-execute-wf */
const kluczIu = (id) => String(id ?? '').toLowerCase().replace(/^iu[\s-]*/, '').trim()

/**
 * Notatki miedzy jednostkami fazy (punkt 5): wyslane przez builderow i doreczone, czyli takie, ktorych adresat zaczal prace
 * po koncu autora i skonczyl jako completed. Reszta wrocila do uwag dla review.
 * @param {{ agent: AgentMiary, wynik: Record<string, unknown> }[]} buildery
 */
function notatkiJednostek(buildery) {
  const poKluczu = new Map(buildery.map((b) => [kluczIu(b.wynik.id), b]))
  let wyslane = 0
  let doreczone = 0
  for (const autor of buildery) {
    if (autor.wynik.status === 'blocked') continue
    for (const n of lista(autor.wynik.dlaJednostek).map(obiekt)) {
      if (typeof n.tresc !== 'string' || !n.tresc.trim()) continue
      wyslane += 1
      const adresat = poKluczu.get(kluczIu(n.iu))
      const poAutorze = adresat && Date.parse(String(adresat.agent.start)) >= Date.parse(String(autor.agent.koniec))
      if (adresat && poAutorze && adresat.wynik.status === 'completed') doreczone += 1
    }
  }
  return { wyslane, doreczone }
}

/**
 * Budowanie fazy: ile jednostek, czy rownolegle, ile trwalo i co builderzy oddali poza kodem.
 * @param {AgentMiary[]} agenci agenci fazy
 * @param {Map<string, WynikJournala>} journal
 */
export function budowanieFazy(agenci, journal) {
  const wszyscy = agenci.filter((a) => a.rola === 'build')
  // Jednostka ponowiona po kolizji w fali ma dwoch builderow: liczy sie wynik ostatniego, a czas i koszt obu.
  /** @type {Map<string, AgentMiary>} */
  const ostatni = new Map()
  for (const a of wszyscy) ostatni.set(kluczIu(obiekt(journal.get(a.id)?.wynik).id) || a.id, a)
  const buildery = [...ostatni.values()]
  const planner = agenci.filter((a) => a.rola === 'planner').at(-1)
  const fale = obiekt(planner ? journal.get(planner.id)?.wynik : null).fale
  const wyniki = buildery.map((a) => obiekt(journal.get(a.id)?.wynik))
  return {
    jednostki: buildery.length,
    // Liczba fal z planu fazy; null = planner sprzed fal budowania (pole strategia) albo bez wyniku.
    fale: Array.isArray(fale) ? fale.length : null,
    // Jednostki zbudowane drugi raz po fali, bo potrzebowaly pliku sasiada (audyt pod Opus 5.6, punkt 3).
    ponowione: wszyscy.length - buildery.length,
    rownolegle: budowaneRownolegle(wszyscy),
    sekundy: czasBudowania(wszyscy),
    testy: testyBuilderow(wyniki),
    // Uwagi builderow, ktore rozlicza review (doPodjecia i nastepneKroki), bez notatek zwroconych autorowi.
    uwagi_do_review: wyniki.reduce((s, w) => s + lista(w.doPodjecia).length + (Array.isArray(w.nastepneKroki) ? w.nastepneKroki.length : typeof w.nastepneKroki === 'string' && w.nastepneKroki.trim() ? 1 : 0), 0),
    notatki: notatkiJednostek(buildery.map((a, i) => ({ agent: a, wynik: wyniki[i] }))),
    baza: bazaBuilderow(wyniki),
  }
}

/** @typedef {ReturnType<typeof budowanieFazy>} BudowanieFazy */
