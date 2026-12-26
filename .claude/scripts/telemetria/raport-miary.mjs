// Sekcja 10 raportu: miary zmian szablonu z listy wdrozen 2026-12-21. Fazy dziela sie na „przed” (planner bez fal budowania,
// czyli projekt sprzed zmian) i „po” (planner zwrocil fale), wiec jeden raport porownuje oba stany, takze gdy projekty dostaly
// nowy szablon w roznych dniach. Gdy fazy okresu budowaly rozne modele, kazda grupa dzieli sie jeszcze po modelu: zmiany z 21.12
// weszly tego samego dnia co Opus 5.6, wiec bez podzialu nie widac, co dal szablon, a co model. Liczby odniesienia w naglowkach pochodza z analizy 9.10–20.12.2026 (7 projektow, 133 fazy).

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
    ponowione: suma(budowania.map((b) => liczba(b.ponowione) ?? 0)),
    budowanieP50: kwantyl(budowania.map((b) => liczba(b.sekundy)), 0.5),
    uwagiTestow: suma(fazy.map((f) => { const os = obiekt(obiekt(f.findingi_per_os)[OS_TESTOW]); return (liczba(os.p1) ?? 0) + (liczba(os.p2) ?? 0) })),
    mutantyDomkniecia: suma(bramka('stryker').map((b) => liczba(b.trafienia) ?? 0)),
    kopie: { fazy: bramka('kopie').filter((b) => b.status === 'ok').length, trafienia: suma(bramka('kopie').map((b) => liczba(b.trafienia) ?? 0)) },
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

const MODEL_NIEZNANY = 'model nieznany'

/** @param {Rekord} r @returns {string} klucz fazy wspolny dla rekordow faz i agentow */
const kluczFazy = (r) => `${r.run}|${r.faza}`

/**
 * Model fazy = ten, ktory zuzyl w niej najwiecej (role mechaniczne na Haiku nie zmieniaja przypisania). Liczony z rekordow agentow,
 * wiec dziala tez dla faz zapisanych przed ta zmiana.
 * @param {Rekord[]} agenci
 * @returns {Map<string, string>} klucz fazy -> model bez przedrostka `claude-`
 */
export function modeleFaz(agenci) {
  /** @type {Map<string, Map<string, number>>} */
  const koszty = new Map()
  for (const a of agenci) {
    if (typeof a.model !== 'string' || liczba(a.faza) === null) continue
    const modele = koszty.get(kluczFazy(a)) ?? new Map()
    modele.set(a.model, (modele.get(a.model) ?? 0) + (liczba(a.koszt_jedn) ?? 0))
    koszty.set(kluczFazy(a), modele)
  }
  return new Map([...koszty].map(([klucz, modele]) => [klucz, [...modele].sort((a, b) => b[1] - a[1])[0][0].replace(/^claude-/, '')]))
}

/**
 * Grupy porownania w kolejnosci przed, po. Jeden model w okresie = same nazwy stanow; kilka = stan i model.
 * @param {Rekord[]} fazy
 * @param {Map<string, string>} modele
 */
function grupyPorownania(fazy, modele) {
  /** @param {Rekord} f */
  const model = (f) => modele.get(kluczFazy(f)) ?? MODEL_NIEZNANY
  const kilkaModeli = new Set(fazy.map(model)).size > 1
  const stany = [{ stan: 'przed', lista: fazy.filter((f) => !poZmianach(f)) }, { stan: 'po', lista: fazy.filter(poZmianach) }]
  const grupy = stany.flatMap(({ stan, lista }) => (kilkaModeli && lista.length
    ? [...Map.groupBy(lista, model)].sort((a, b) => a[0].localeCompare(b[0])).map(([m, l]) => ({ nazwa: `${stan}, ${m}`, miary: miaryGrupy(l) }))
    : [{ nazwa: stan, miary: miaryGrupy(lista) }]))
  const [przed, po] = stany.map(({ lista }) => new Set(lista.map(model)))
  const wspolne = [...przed].filter((m) => m !== MODEL_NIEZNANY && po.has(m)).sort()
  return { grupy, kilkaModeli, wspolne, obaStany: przed.size > 0 && po.size > 0 }
}

/**
 * Porzadki okresu: ile zmian zostalo, ile cofnela kontrola albo czerwona walidacja i ile czasu to kosztowalo.
 * @param {Rekord[]} runy
 * @param {Rekord[]} agenci
 * @returns {string}
 */
function porzadkiOkresu(runy, agenci) {
  const zPorzadkami = runy.filter((r) => typeof obiekt(r.porzadki).status === 'string')
  if (!zPorzadkami.length) return 'brak runów z porządkami'
  const pole = (/** @type {string} */ nazwa) => suma(zPorzadkami.map((r) => liczba(obiekt(r.porzadki)[nazwa]) ?? 0))
  const czasy = zPorzadkami.flatMap((r) => {
    // Od startu pierwszego do konca ostatniego agenta porzadkow, bez cofniecia po walidacji (biegnie dopiero po niej).
    const chwile = agenci.filter((a) => a.run === r.run && String(a.rola).startsWith('porzadki:') && a.rola !== 'porzadki:cofniecie')
      .flatMap((a) => [Date.parse(String(a.start)), Date.parse(String(a.koniec))]).filter(Number.isFinite)
    return chwile.length ? [(Math.max(...chwile) - Math.min(...chwile)) / 1000] : []
  })
  const poWalidacji = zPorzadkami.filter((r) => obiekt(r.porzadki).status === 'cofniete-po-walidacji').length
  return `runy ${zPorzadkami.length}: pozycje ${pole('pozycje')}, zrobione ${pole('zrobione')}, zostawione ${pole('zostawione')}, cofnięte ${pole('cofniete')} (runy cofnięte przez czerwoną walidację: ${poWalidacji}), poza limitem ${pole('pozaLimitem')}, linie −${pole('linie_usuniete')} i +${pole('linie_dodane')}, czas p50 ${minuty(kwantyl(czasy, 0.5))}`
}

/**
 * @param {Rekord[]} fazy rekordy faz okresu
 * @param {Rekord[]} skille rekordy skilli okresu
 * @param {number} [terazMs]
 * @param {Rekord[]} [agenci] rekordy agentow tych faz (model fazy) i agentow porzadkow (czas)
 * @param {Rekord[]} [runy] rekordy runow okresu
 * @returns {string[]} linie sekcji 10
 */
export function miaryZmian(fazy, skille, terazMs = Date.now(), agenci = [], runy = []) {
  const przed = miaryGrupy(fazy.filter((f) => !poZmianach(f)))
  const po = miaryGrupy(fazy.filter(poZmianach))
  const { grupy, kilkaModeli, wspolne, obaStany } = grupyPorownania(fazy, modeleFaz(agenci))
  /** @param {(g: ReturnType<typeof miaryGrupy>) => string} opis @returns {string} */
  const obie = (opis) => grupy.map((g) => `${g.nazwa}: ${g.miary.fazy ? opis(g.miary) : 'brak faz'}`).join(' | ')
  const oModelach = kilkaModeli
    ? [
      `   fazy per model: ${grupy.map((g) => `${g.nazwa}: ${g.miary.fazy}`).join(' | ')}`,
      ...(obaStany ? [wspolne.length
        ? `   efekt zmian szablonu: porównuj przed i po na tym samym modelu (${wspolne.join(', ')})`
        : '   UWAGA: żaden model nie ma faz i przed, i po zmianach: różnica łączy zmianę szablonu ze zmianą modelu'] : []),
    ]
    : []
  const pr = zakonczoneEpizody(skille, terazMs).filter((s) => s.skill === SKILL_PR)
  const linie = [
    `   fazy przed zmianami: ${przed.fazy}, po zmianach: ${po.fazy} (po = planner fazy zwrócił fale budowania)`,
    ...oModelach,
    '   a) fale budowania (odniesienie: 95 z 99 faz wielojednostkowych szeregowo, budowanie 22 min z 48)',
    `      ${obie((g) => `równolegle ${g.rownolegle} z ${g.wieloJednostkowe} faz wielojednostkowych, budowanie p50 ${minuty(g.budowanieP50)}, jednostki ponowione po kolizji plików ${g.ponowione}`)}`,
    '   b) testy dopisuje builder (odniesienie: oś testów to 545 z 1289 uwag P1/P2, czyli 4,1 na fazę)',
    `      ${obie((g) => `uwagi P1/P2 osi testów ${naFaze(g.uwagiTestow, g.fazy)} na fazę, mutanty w domknięciu ${naFaze(g.mutantyDomkniecia, g.fazy)} na fazę, testy dopisane przez builderów ${g.testyDopisane} (raportów ${g.raportyTestow})`)}`,
    '   c) notatki między jednostkami (odniesienie: 183 uwagi builderów w runie 11 faz, 63 dla kolejnej jednostki)',
    `      ${obie((g) => `uwagi builderów do review ${naFaze(g.uwagiDoReview, g.fazy)} na fazę, notatki doręczone ${g.notatkiDoreczone} z ${g.notatkiWyslane}`)}`,
    '   d) baza testowa builderów danych (odniesienie: 24 uwagi o braku bazy w runie 11 faz)',
    `      po: jednostki z bazą lokalną ${po.baza.lokalna}, tymczasową ${po.baza.tymczasowa}, bez bazy ${po.baza.brak}`,
    '   e) testy akceptacyjne operatora (bramka akceptacja w domknięciu fazy)',
    `      po: fazy z zatwierdzonym zestawem ${po.akceptacja.zZestawem} z ${po.fazy}, zielone od razu ${po.akceptacja.ok}, porażki ${po.akceptacja.porazki} (po naprawie dalej czerwone: ${po.akceptacja.nienaprawione})`,
    '   f) /dev-pr z turami w workflowie (odniesienie: 58 tur sesji p50, sesja 110 M przy 62 M workflowu w 3 miesiące; koszty liczone starym cennikiem, zawyżone o 20–35%)',
    `      epizody ${pr.length}: tury sesji p50 ${kwantyl(pr.map((s) => liczba(s.tury)), 0.5) ?? '—'}, koszt sesji p50 ${mln(kwantyl(pr.map((s) => liczba(s.koszt_jedn)), 0.5))}, koszt agentów p50 ${mln(kwantyl(pr.map((s) => liczba(s.subagenci_jedn)), 0.5))}, wywołania workflowu p50 ${kwantyl(pr.map((s) => liczba(s.workflow_calls)), 0.5) ?? '—'}`,
    '   g) kontrola naprawy: stare nazwy i opisy poprawia od razu naprawiacz (odniesienie: 227 z 424 pozycji kontroli to listy K-4 i K-5, 1,9 na fazę)',
    `      ${obie((g) => `pozycje K-4 i K-5 ${naFaze(g.opisyKontroli, g.fazyZKontrola)} na fazę z kontrolą naprawy (${g.opisyKontroli} z ${g.pozycjeKontroli} pozycji, faz z kontrolą ${g.fazyZKontrola})`)}`,
    '   h) kopie funkcji (bramka kopie w domknięciu fazy; na razie ostrzega, po dwóch zadaniach decyzja, czy blokuje)',
    `      po: powtórzone funkcje zgłoszone w fazach ${po.kopie.trafienia}, sprawdzone fazy ${po.kopie.fazy}`,
    '   i) porządki na końcu zadania (usuwanie martwego kodu i kopii przed walidacją końcową)',
    `      ${porzadkiOkresu(runy, agenci)}`,
  ]
  return linie
}
