// Sekcja 10 raportu: miary zmian szablonu z listy wdrozen 2026-12-21. Fazy dziela sie na „przed” (planner bez fal budowania,
// czyli projekt sprzed zmian) i „po” (planner zwrocil fale), wiec jeden raport porownuje oba stany, takze gdy projekty dostaly
// nowy szablon w roznych dniach. Liczby odniesienia w naglowkach pochodza z analizy 9.10–20.12.2026 (7 projektow, 133 fazy).

import { kwantyl, zakonczoneEpizody } from './raport-sekcje.mjs'

/** @typedef {Record<string, unknown>} Rekord */

/** @param {unknown} x @returns {Record<string, unknown>} */
const obiekt = (x) => (x !== null && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x)) : {})
/** @param {unknown} x @returns {number | null} */
const liczba = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
/** @param {number[]} l @returns {number} */
const suma = (l) => l.reduce((s, x) => s + x, 0)
/** @param {number} x @param {number} z @returns {string} */
const naFaze = (x, z) => (z ? (x / z).toFixed(1) : '—')
/** @param {number | null} s @returns {string} */
const minuty = (s) => (s === null ? '—' : `${Math.round(s / 60)} min`)
/** @param {number | null} x @returns {string} */
const mln = (x) => (x === null ? '—' : `${(x / 1e6).toFixed(1)} M`)

export const SKILL_PR = 'dev-pr'
const OS_TESTOW = 'test-coverage'

/**
 * Miary jednej grupy faz.
 * @param {Rekord[]} fazy
 */
export function miaryGrupy(fazy) {
  const budowania = fazy.map((f) => obiekt(f.budowanie))
  const wielo = budowania.filter((b) => (liczba(b.jednostki) ?? 0) >= 2)
  const testy = budowania.map((b) => obiekt(b.testy)).filter((t) => liczba(t.raporty) !== null)
  const bramka = (/** @type {string} */ nazwa) => fazy.map((f) => obiekt(obiekt(f.bramki)[nazwa])).filter((b) => typeof b.status === 'string')
  const akceptacja = bramka('akceptacja')
  const bazy = budowania.map((b) => obiekt(b.baza))
  // Listy kontroli naprawy: liczba pozycji per lista K-1…K-7 i bramki; faza bez kontroli nie ma pola listy.
  const kontrole = fazy.map((f) => obiekt(f.kontrolaFixa).listy).filter((l) => l !== null && typeof l === 'object').map(obiekt)
  return {
    fazy: fazy.length,
    wieloJednostkowe: wielo.length,
    rownolegle: wielo.filter((b) => b.rownolegle === true).length,
    budowanieP50: kwantyl(budowania.map((b) => liczba(b.sekundy)), 0.5),
    uwagiTestow: suma(fazy.map((f) => { const os = obiekt(obiekt(f.findingi_per_os)[OS_TESTOW]); return (liczba(os.p1) ?? 0) + (liczba(os.p2) ?? 0) })),
    mutantyDomkniecia: suma(bramka('stryker').map((b) => liczba(b.trafienia) ?? 0)),
    testyDopisane: suma(testy.map((t) => liczba(t.dopisane) ?? 0)),
    raportyTestow: suma(testy.map((t) => liczba(t.raporty) ?? 0)),
    uwagiDoReview: suma(budowania.map((b) => liczba(b.uwagi_do_review) ?? 0)),
    notatkiWyslane: suma(budowania.map((b) => liczba(obiekt(b.notatki).wyslane) ?? 0)),
    notatkiDoreczone: suma(budowania.map((b) => liczba(obiekt(b.notatki).doreczone) ?? 0)),
    baza: { lokalna: suma(bazy.map((b) => liczba(b.lokalna) ?? 0)), tymczasowa: suma(bazy.map((b) => liczba(b.tymczasowa) ?? 0)), brak: suma(bazy.map((b) => liczba(b.brak) ?? 0)) },
    fazyZKontrola: kontrole.length,
    pozycjeKontroli: suma(kontrole.flatMap((l) => Object.values(l).map((x) => liczba(x) ?? 0))),
    opisyKontroli: suma(kontrole.map((l) => (liczba(l['K-4']) ?? 0) + (liczba(l['K-5']) ?? 0))),
    akceptacja: {
      zZestawem: akceptacja.filter((b) => b.status !== 'brak').length,
      ok: akceptacja.filter((b) => b.status === 'ok').length,
      porazki: akceptacja.filter((b) => b.status === 'porazka').length,
      nienaprawione: akceptacja.filter((b) => b.status === 'porazka' && b.poNaprawie !== 'ok').length,
    },
  }
}

/** @param {Rekord} f @returns {boolean} faza zbudowana nowym szablonem (planner zwrocil fale) */
export const poZmianach = (f) => liczba(obiekt(f.budowanie).fale) !== null

/**
 * @param {Rekord[]} fazy rekordy faz okresu
 * @param {Rekord[]} skille rekordy skilli okresu
 * @param {number} [terazMs]
 * @returns {string[]} linie sekcji 10
 */
export function miaryZmian(fazy, skille, terazMs = Date.now()) {
  const przed = miaryGrupy(fazy.filter((f) => !poZmianach(f)))
  const po = miaryGrupy(fazy.filter(poZmianach))
  /** @param {(g: ReturnType<typeof miaryGrupy>) => string} opis @returns {string} */
  const obie = (opis) => `przed: ${przed.fazy ? opis(przed) : 'brak faz'} | po: ${po.fazy ? opis(po) : 'brak faz'}`
  const pr = zakonczoneEpizody(skille, terazMs).filter((s) => s.skill === SKILL_PR)
  const linie = [
    `   fazy przed zmianami: ${przed.fazy}, po zmianach: ${po.fazy} (po = planner fazy zwrócił fale budowania)`,
    '   a) fale budowania (odniesienie: 95 z 99 faz wielojednostkowych szeregowo, budowanie 22 min z 48)',
    `      ${obie((g) => `równolegle ${g.rownolegle} z ${g.wieloJednostkowe} faz wielojednostkowych, budowanie p50 ${minuty(g.budowanieP50)}`)}`,
    '   b) testy dopisuje builder (odniesienie: oś testów to 545 z 1289 uwag P1/P2, czyli 4,1 na fazę)',
    `      ${obie((g) => `uwagi P1/P2 osi testów ${naFaze(g.uwagiTestow, g.fazy)} na fazę, mutanty w domknięciu ${naFaze(g.mutantyDomkniecia, g.fazy)} na fazę, testy dopisane przez builderów ${g.testyDopisane} (raportów ${g.raportyTestow})`)}`,
    '   c) notatki między jednostkami (odniesienie: 183 uwagi builderów w runie 11 faz, 63 dla kolejnej jednostki)',
    `      ${obie((g) => `uwagi builderów do review ${naFaze(g.uwagiDoReview, g.fazy)} na fazę, notatki doręczone ${g.notatkiDoreczone} z ${g.notatkiWyslane}`)}`,
    '   d) baza testowa builderów danych (odniesienie: 24 uwagi o braku bazy w runie 11 faz)',
    `      po: jednostki z bazą lokalną ${po.baza.lokalna}, tymczasową ${po.baza.tymczasowa}, bez bazy ${po.baza.brak}`,
    '   e) testy akceptacyjne operatora (bramka akceptacja w domknięciu fazy)',
    `      po: fazy z zatwierdzonym zestawem ${po.akceptacja.zZestawem} z ${po.fazy}, zielone od razu ${po.akceptacja.ok}, porażki ${po.akceptacja.porazki} (po naprawie dalej czerwone: ${po.akceptacja.nienaprawione})`,
    '   f) /dev-pr z turami w workflowie (odniesienie: 58 tur sesji p50, sesja 110 M przy 62 M workflowu w 3 miesiące)',
    `      epizody ${pr.length}: tury sesji p50 ${kwantyl(pr.map((s) => liczba(s.tury)), 0.5) ?? '—'}, koszt sesji p50 ${mln(kwantyl(pr.map((s) => liczba(s.koszt_jedn)), 0.5))}, koszt agentów p50 ${mln(kwantyl(pr.map((s) => liczba(s.subagenci_jedn)), 0.5))}, wywołania workflowu p50 ${kwantyl(pr.map((s) => liczba(s.workflow_calls)), 0.5) ?? '—'}`,
    '   g) kontrola naprawy: stare nazwy i opisy poprawia od razu naprawiacz (odniesienie: 227 z 424 pozycji kontroli to listy K-4 i K-5, 1,9 na fazę)',
    `      ${obie((g) => `pozycje K-4 i K-5 ${naFaze(g.opisyKontroli, g.fazyZKontrola)} na fazę z kontrolą naprawy (${g.opisyKontroli} z ${g.pozycjeKontroli} pozycji, faz z kontrolą ${g.fazyZKontrola})`)}`,
  ]
  return linie
}
