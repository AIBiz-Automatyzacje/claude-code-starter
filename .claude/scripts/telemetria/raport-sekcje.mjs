// Obliczenia raportu miesiecznego telemetrii (d5-telemetria-rekord.txt §4) — czyste funkcje na rekordach z pipeline.jsonl.

import { etapRoli } from './faza.mjs'
import { KOMENDY_LOKALNE } from './skill.mjs'
import { KUBELKI } from './ucieczki.mjs'

/** @typedef {Record<string, unknown>} Rekord */

/** @param {unknown} x */
const liczba = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
/** @param {unknown} x @returns {Record<string, unknown>} */
const obiekt = (x) => (x !== null && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x)) : {})

// Raport opisuje pipeline dev-*. Workflowy analiz i testow (test-review-*, mr-*, panel-*) maja inna konfiguracje agentow
// (13 narzedzi, maly CLAUDE.md) i falszowaly kontekst per klasa (odczyt It. 1 §5a). Run bez harnessu (workflow null)
// zostaje — nie wiadomo, czyj byl, a jego KILLED jest sygnalem niezawodnosci.
/** @param {unknown} workflow */
export const czyPipeline = (workflow) => workflow === null || workflow === undefined || (typeof workflow === 'string' && workflow.startsWith('dev-'))

/**
 * Kwantyl bez interpolacji — ta sama definicja co w skryptach analizy (v[min(n-1, floor(p*n))]).
 * @param {Array<number | null>} wartosci
 * @param {number} p
 * @returns {number | null}
 */
export function kwantyl(wartosci, p) {
  const v = wartosci.filter((x) => x !== null).sort((a, b) => a - b)
  if (!v.length) return null
  return v[Math.min(v.length - 1, Math.floor(p * v.length))]
}

/** @param {Rekord[]} agenci */
export function kosztPerEtap(agenci) {
  /** @type {Record<string, number>} */
  const suma = {}
  let pozaEtapami = 0
  for (const a of agenci) {
    const koszt = liczba(a.koszt_jedn) ?? 0
    const etap = etapRoli(typeof a.rola === 'string' ? a.rola : null)
    if (etap) suma[etap] = (suma[etap] ?? 0) + koszt
    else pozaEtapami += koszt
  }
  // Udzial od CALEGO kosztu — tak liczy d5r_koszt_output.py §2, wiec liczby sa wprost porownywalne z analiza.
  const razem = Object.values(suma).reduce((s, x) => s + x, 0) + pozaEtapami
  /** @type {Record<string, { jedn: number, udzial: number }>} */
  const etapy = {}
  for (const [etap, jedn] of Object.entries(suma)) {
    etapy[etap] = { jedn, udzial: razem ? Math.round((jedn / razem) * 1000) / 10 : 0 }
  }
  return { razem, poza_etapami: pozaEtapami, etapy }
}

/** @param {Rekord[]} agenci */
export function kontekstPerKlasa(agenci) {
  const grupy = Map.groupBy(agenci.filter((a) => a.klasa_roli), (a) => `${a.klasa_roli}|${a.model}`)
  return [...grupy].map(([klucz, lista]) => {
    const [klasa, model] = klucz.split('|')
    const ctx = lista.map((a) => liczba(a.ctx_start))
    return {
      klasa, model, n: lista.length,
      ctx_start_p50: kwantyl(ctx, 0.5), ctx_start_p90: kwantyl(ctx, 0.9),
      narzedzia_n_p50: kwantyl(lista.map((a) => liczba(obiekt(a.kontekst).narzedzia_n)), 0.5),
      narzedzia_zapytania_p50: kwantyl(lista.map((a) => liczba(obiekt(a.kontekst).narzedzia_zapytania_n)), 0.5),
      claude_md_zn_p50: kwantyl(lista.map((a) => liczba(obiekt(a.kontekst).claude_md_zn)), 0.5),
    }
  }).sort((a, b) => a.klasa.localeCompare(b.klasa) || a.model.localeCompare(b.model))
}

/** @param {Rekord[]} agenci @returns {Record<string, Record<string, number>>} */
export function efortPerKlasa(agenci) {
  /** @type {Record<string, Record<string, number>>} */
  const wynik = {}
  for (const a of agenci) {
    if (typeof a.klasa_roli !== 'string') continue
    const poziom = typeof a.effort === 'string' ? a.effort : 'brak'
    const k = (wynik[a.klasa_roli] ??= {})
    k[poziom] = (k[poziom] ?? 0) + 1
  }
  return wynik
}

// Uwagi bota P1/P2 na 100 plikow PR — miara jakosci z mapy walidacji (PANEL-WEJSCIE §12). Unikalne watki per zadanie:
// suma po runach dev-pr zawyza o 43% (przeglad D5 §8 pkt 4). Pliki: suma po PR-ach czesci (rozne `pr.numer`), kazdy PR
// z najnowszego rekordu — maksimum czesci zawyzalo miare PR w czesciach (etap 5 vibersi: 2,7 zamiast 1,2/100; E5-16).
const NA_STO = 100
const WAGI = new Set(['P1', 'P2', 'P3'])

/** @param {Rekord[]} runy */
export function jakoscBota(runy) {
  /** @type {Map<string, { pr: Map<unknown, { start: string, pliki: number }>, watki: Map<string, string> }>} */
  const perZadanie = new Map()
  for (const r of runy) {
    const pr = obiekt(r.pr)
    if (!Object.keys(pr).length || typeof r.zadanie !== 'string') continue
    const z = perZadanie.get(r.zadanie) ?? { pr: new Map(), watki: new Map() }
    // Run sprzed numeru PR (numer null) = jeden PR zadania.
    const numer = liczba(pr.numer)
    const start = String(r.start ?? '')
    const dotad = z.pr.get(numer)
    // Rekord bez liczby plikow (plikiPr null) nie zeruje PR-u zapisanego wczesniej z liczba.
    const pliki = liczba(pr.pliki)
    if (!dotad || (start >= dotad.start && pliki !== null)) z.pr.set(numer, { start, pliki: pliki ?? dotad?.pliki ?? 0 })
    for (const k of Array.isArray(pr.klasy) ? pr.klasy.map(obiekt) : []) {
      if (typeof k.id === 'string') z.watki.set(k.id, String(k.severity))
    }
    perZadanie.set(r.zadanie, z)
  }
  return [...perZadanie].map(([zadanie, z]) => {
    const pliki = [...z.pr.values()].reduce((s, p) => s + p.pliki, 0)
    const wagi = [...z.watki.values()]
    // Runy dev-pr sprzed slownika klas (It. 1 krok 8) nie zapisywaly wagi — to brak danych, nie zero P1/P2.
    const bezWagi = wagi.filter((s) => !WAGI.has(s)).length
    const p1p2 = wagi.filter((s) => s === 'P1' || s === 'P2').length
    const liczalne = pliki && bezWagi < wagi.length
    return { zadanie, pliki, watki: z.watki.size, bez_wagi: bezWagi, p1p2, p1p2_na_100_plikow: liczalne ? Math.round((p1p2 / pliki) * NA_STO * 10) / 10 : null }
  })
}

// Ucieczki do bota (E5-20): waga watku z najnowszego rekordu, kubelek z pierwszego rekordu z oznaczeniem — watek odrzucony
// wraca w kolejnej turze, a blame jego linii po fixie tury dalby „kod-tury-PR” (recenzja S4). Watek bez oznaczenia (rekord
// sprzed E5-20, brak repo albo czubka PR) = „bez danych”, nie „nowy”.
const BEZ_DANYCH = 'bez danych'

/** @param {Rekord[]} runy */
export function ucieczkiBota(runy) {
  /** @type {Map<string, Map<string, { severity: unknown, kubelek: string }>>} */
  const perZadanie = new Map()
  const poCzasie = [...runy].sort((a, b) => String(a.start ?? '').localeCompare(String(b.start ?? '')))
  for (const r of poCzasie) {
    const pr = obiekt(r.pr)
    if (!Array.isArray(pr.klasy) || typeof r.zadanie !== 'string') continue
    const watki = perZadanie.get(r.zadanie) ?? new Map()
    for (const k of pr.klasy.map(obiekt)) {
      if (typeof k.id !== 'string') continue
      const kubelek = obiekt(k.ucieczka).kubelek
      const dotad = watki.get(k.id)?.kubelek ?? BEZ_DANYCH
      watki.set(k.id, { severity: k.severity, kubelek: dotad === BEZ_DANYCH && typeof kubelek === 'string' ? kubelek : dotad })
    }
    perZadanie.set(r.zadanie, watki)
  }
  return [...perZadanie].filter(([, w]) => w.size).map(([zadanie, watki]) => {
    const lista = [...watki.values()]
    const kubelki = [...KUBELKI, BEZ_DANYCH].map((kubelek) => {
      const w = lista.filter((x) => x.kubelek === kubelek)
      return { kubelek, razem: w.length, p1p2: w.filter((x) => x.severity === 'P1' || x.severity === 'P2').length }
    }).filter((k) => k.razem)
    return { zadanie, watki: lista.length, kubelki }
  })
}

/** @param {Rekord[]} runy */
export function niezawodnosc(runy) {
  /** @type {Record<string, Record<string, number>>} */
  const statusy = {}
  /** @type {Record<string, number>} */
  const stopy = {}
  for (const r of runy) {
    const wf = typeof r.workflow === 'string' ? r.workflow : '(bez harnessu)'
    const s = (statusy[wf] ??= {})
    s[String(r.status)] = (s[String(r.status)] ?? 0) + 1
    if (typeof r.stop_kategoria === 'string') stopy[r.stop_kategoria] = (stopy[r.stop_kategoria] ?? 0) + 1
  }
  return { statusy, stopy }
}

// Prog anomalii kosztu: agent drozszy niz 2 mediany swojej roli (d5-telemetria-rekord.txt §4 pkt 6).
const MNOZNIK_ANOMALII = 2

/** @param {Rekord[]} agenci */
export function anomalie(agenci) {
  const perRola = Map.groupBy(agenci, (a) => String(a.rola))
  return [...perRola.values()].flatMap((lista) => {
    const m = kwantyl(lista.map((a) => liczba(a.koszt_jedn)), 0.5)
    return m === null ? [] : lista.filter((a) => (liczba(a.koszt_jedn) ?? 0) > MNOZNIK_ANOMALII * m)
  }).sort((a, b) => (liczba(b.koszt_jedn) ?? 0) - (liczba(a.koszt_jedn) ?? 0))
}

// Epizod „otwarty” trwal do konca pliku sesji. Bez ruchu od 2 h to koniec sesji, nie skill w toku — szybki skan nie
// odswieza rekordu sesji, ktorej plik juz sie nie zmienia, wiec bez tej reguly epizod znikal z raportu na zawsze (vibersi:
// dev-plan 1,06 M i dev-brainstorm 2,22 M). Ten sam skill w nowej sesji do 30 min po takim koncu to kontynuacja (restart
// sesji, np. pod wtyczke MCP) — jeden epizod (6a pkt 80 j). Nowa sesja po /clear (`po_clear`) to nie kontynuacja (E5-19).
const CISZA_MS = 2 * 3_600_000
const PRZERWA_KONTYNUACJI_MS = 30 * 60_000

/** @param {unknown} czas @returns {number} */
const ms = (czas) => Date.parse(String(czas ?? ''))

/** @param {unknown} a @param {unknown} b @returns {Record<string, number>} */
function sumaPol(a, b) {
  /** @type {Record<string, number>} */
  const suma = {}
  for (const [k, v] of [...Object.entries(obiekt(a)), ...Object.entries(obiekt(b))]) {
    const n = liczba(v)
    if (n !== null) suma[k] = (suma[k] ?? 0) + n
  }
  return suma
}

/** Zatrzymania dwóch części epizodu; część ze starej wersji rekordu (bez pola) = brak danych dla całości. @param {unknown} a @param {unknown} b */
const polaczZatrzymania = (a, b) => (a && b ? { ...sumaPol(a, b), kategorie: sumaPol(obiekt(a).kategorie, obiekt(b).kategorie) } : null)

/** Podagenci dwóch części epizodu; nieznany koszt (null) jednej części = nieznany koszt typu. @param {unknown} a @param {unknown} b */
function polaczTypy(a, b) {
  if (!a || !b) return null
  return Object.fromEntries([...new Set([...Object.keys(obiekt(a)), ...Object.keys(obiekt(b))])].map((typ) => {
    const czesci = [obiekt(a)[typ], obiekt(b)[typ]].filter((x) => x !== undefined).map(obiekt)
    const koszty = czesci.map((c) => liczba(c.jedn))
    return [typ, { n: czesci.reduce((s, c) => s + (liczba(c.n) ?? 0), 0), jedn: koszty.includes(null) ? null : koszty.reduce((x, y) => (x ?? 0) + (y ?? 0), 0) }]
  }))
}

/** Suma pola dwóch części; część ze starej wersji rekordu (bez pola) = brak danych dla całości. @param {unknown} a @param {unknown} b */
const sumaZnana = (a, b) => (liczba(a) === null || liczba(b) === null ? null : (liczba(a) ?? 0) + (liczba(b) ?? 0))

/** @param {Rekord[]} lista epizody jednego projektu i skilla albo wielu — laczone tylko w obrebie skilla i projektu @returns {Rekord[]} */
function polaczKontynuacje(lista) {
  /** @type {Rekord[]} */
  const wynik = []
  for (const s of [...lista].sort((a, b) => String(a.start).localeCompare(String(b.start)))) {
    const p = wynik.findLast((x) => x.skill === s.skill && x.projekt === s.projekt)
    if (p && p.otwarty === true && p.sesja !== s.sesja && s.po_clear !== true && ms(s.start) - ms(p.koniec) < PRZERWA_KONTYNUACJI_MS) {
      const sub = [p.subagenci_jedn, s.subagenci_jedn]
      Object.assign(p, {
        zatrzymania: polaczZatrzymania(p.zatrzymania, s.zatrzymania),
        subagenci_per_typ: polaczTypy(p.subagenci_per_typ, s.subagenci_per_typ),
        koszt_jedn: (liczba(p.koszt_jedn) ?? 0) + (liczba(s.koszt_jedn) ?? 0),
        subagenci_jedn: sub.some((x) => x === null) ? null : sub.reduce((a, b) => (liczba(a) ?? 0) + (liczba(b) ?? 0), 0),
        wiadomosci_operatora: (liczba(p.wiadomosci_operatora) ?? 0) + (liczba(s.wiadomosci_operatora) ?? 0),
        ctx_max: Math.max(liczba(p.ctx_max) ?? 0, liczba(s.ctx_max) ?? 0),
        kod_zn: sumaZnana(p.kod_zn, s.kod_zn),
        // Sesja wznowiona po badaniach nie ma już agenta badawczego: liczy się odczyt z części, która go miała.
        kod_badaczy_zn: liczba(p.kod_badaczy_zn) === null ? s.kod_badaczy_zn : (liczba(p.kod_badaczy_zn) ?? 0) + (liczba(s.kod_badaczy_zn) ?? 0),
        koniec: s.koniec, sesja: s.sesja, otwarty: s.otwarty,
      })
      continue
    }
    wynik.push({ ...s })
  }
  return wynik
}

/**
 * Rekord skilla pomocniczego zapisany przed P17 jako osobny epizod, a dzis krok innego epizodu (`zagniezdzone` rodzica z tej
 * samej sesji obejmuje jego start) — w raporcie liczylby sie dwa razy (vibersi: „epizod Figmy” 1,25 M obok /dev-plan).
 * Rekord starszej wersji skanu bywa zapisany pod nazwą wznowionej sesji, a nowy pod pierwszą — wtedy wystarcza ten sam projekt.
 * @param {Rekord} r @param {Rekord[]} wszystkie
 */
const krokInnegoEpizodu = (r, wszystkie) => wszystkie.some((p) => p !== r && Array.isArray(p.zagniezdzone)
  && (p.sesja === r.sesja || (p.projekt === r.projekt && (liczba(r.v) ?? 0) < (liczba(p.v) ?? 0)))
  && p.zagniezdzone.includes(r.skill) && String(p.start) <= String(r.start) && String(r.start) <= String(p.koniec))

/**
 * Zakonczone epizody skilli z polaczonymi kontynuacjami.
 * @param {Rekord[]} skille @param {number} terazMs chwila raportu — epizod otwarty bez ruchu od CISZA_MS liczy sie jako zakonczony
 * @returns {Rekord[]}
 */
export function zakonczoneEpizody(skille, terazMs) {
  const skillePipeline = skille.filter((s, _i, wszystkie) => !KOMENDY_LOKALNE.has(String(s.skill)) && !krokInnegoEpizodu(s, wszystkie))
  return polaczKontynuacje(skillePipeline).filter((s) => s.otwarty !== true || ms(s.koniec) < terazMs - CISZA_MS)
}

/** @param {Rekord[]} skille @param {number} [terazMs] chwila raportu */
export function skillePerNazwa(skille, terazMs = Date.now()) {
  return [...Map.groupBy(zakonczoneEpizody(skille, terazMs), (s) => String(s.skill))].map(([skill, lista]) => ({
    skill, n: lista.length,
    pelny_p50: kwantyl(lista.map((s) => (liczba(s.koszt_jedn) ?? 0) + (liczba(s.subagenci_jedn) ?? 0)), 0.5),
    wiadomosci_p50: kwantyl(lista.map((s) => liczba(s.wiadomosci_operatora)), 0.5),
  })).sort((a, b) => (b.pelny_p50 ?? 0) - (a.pelny_p50 ?? 0))
}

// Skille, w których operator jest częścią procedury — tylko dla nich raport pokazuje zatrzymania (plan odbioru, IU-3).
const SKILLE_Z_OPERATOREM = ['dev-smoke', 'dev-pr']
const ILE_KATEGORII = 3

/**
 * Zatrzymania operatora na epizod. Epizod bez zatrzymań liczy się jako zero, a epizod ze starej wersji rekordu (bez pola) jest
 * pomijany. Skill bez żadnego zatrzymania w okresie nie ma wiersza.
 * @param {Rekord[]} skille @param {number} [terazMs] chwila raportu
 */
export function zatrzymaniaPerSkill(skille, terazMs = Date.now()) {
  const epizody = zakonczoneEpizody(skille, terazMs).filter((s) => s.zatrzymania)
  return SKILLE_Z_OPERATOREM.map((skill) => {
    const lista = epizody.filter((s) => s.skill === skill).map((s) => obiekt(s.zatrzymania))
    const kategorie = lista.reduce((/** @type {Record<string, number>} */ suma, z) => sumaPol(suma, z.kategorie), {})
    return {
      skill, n: lista.length, razem: lista.reduce((s, z) => s + (liczba(z.n) ?? 0), 0),
      zatrzymania_p50: kwantyl(lista.map((z) => liczba(z.n)), 0.5),
      czekanie_p50_s: kwantyl(lista.map((z) => liczba(z.czekanie_obciete_s)), 0.5),
      czekanie_surowe_p50_s: kwantyl(lista.map((z) => liczba(z.czekanie_s)), 0.5),
      kategorie: Object.entries(kategorie).sort((a, b) => b[1] - a[1]).slice(0, ILE_KATEGORII),
    }
  }).filter((w) => w.razem > 0)
}

export const OCENIACZ = 'oceniacz-wizualny'

/**
 * Koszt oceny punktów wizualnych na odbiór. Mediana z epizodów /dev-smoke, w których ocena biegła: odbiór zadania bez makiet
 * zaniżałby ją do zera.
 * @param {Rekord[]} skille @param {number} [terazMs] chwila raportu
 * @returns {{ n: number, z_kosztem: number, wywolania_p50: number | null, koszt_p50: number | null } | null} null = brak takich wywołań
 *   w okresie; z_kosztem = odbiory, w których koszt każdego wywołania jest znany (z nich pochodzi mediana kosztu)
 */
export function kosztOceniacza(skille, terazMs = Date.now()) {
  const lista = zakonczoneEpizody(skille, terazMs).filter((s) => s.skill === 'dev-smoke')
    .map((s) => obiekt(obiekt(s.subagenci_per_typ)[OCENIACZ])).filter((t) => (liczba(t.n) ?? 0) > 0)
  if (!lista.length) return null
  const koszty = lista.map((t) => liczba(t.jedn))
  return { n: lista.length, z_kosztem: koszty.filter((x) => x !== null).length, wywolania_p50: kwantyl(lista.map((t) => liczba(t.n)), 0.5), koszt_p50: kwantyl(koszty, 0.5) }
}

// Pomiar pominięć oceny wyglądu (plan odbioru, IU-4): rekord zapisuje skrypt usterek wariantu web, a raport czyta go w każdym.
export const TYP_POMIARU = 'pomiar-pominiec'
// Przy mniejszej liczbie potwierdzonych usterek krytycznych wynik nic nie mówi o ocenie.
export const MIN_KRYTYCZNYCH_DO_WYNIKU = 3

/**
 * Pomiary w kolejności czasu. Mianownik to usterki potwierdzone na stronie.
 * @param {Rekord[]} pomiary
 * @returns {Array<{ projekt: string, zadanie: string, data: string, krytyczne: string, drobne: string, rozstrzyga: boolean, pominiete: string[] }>}
 */
export function pomiaryPominiec(pomiary) {
  const ulamek = (/** @type {unknown} */ x) => `${liczba(obiekt(x).wykryte) ?? 0}/${liczba(obiekt(x).potwierdzone) ?? 0}`
  return [...pomiary].sort((a, b) => String(a.start).localeCompare(String(b.start))).map((p) => ({
    projekt: String(p.projekt), zadanie: String(p.zadanie), data: String(p.start).slice(0, 10), krytyczne: ulamek(p.krytyczne), drobne: ulamek(p.drobne),
    rozstrzyga: (liczba(obiekt(p.krytyczne).potwierdzone) ?? 0) >= MIN_KRYTYCZNYCH_DO_WYNIKU,
    pominiete: (Array.isArray(p.pominiete) ? p.pominiete : []).map((m) => `${obiekt(m).rodzaj} (${obiekt(m).waga})`),
  }))
}

// Część odczytu agenta badawczego, powyżej której sesja /dev-plan czyta kod drugi raz (znalezisko 68; sesja vibersi 138708cc: 38%).
export const PROG_KODU_SESJI = 0.2

/**
 * Epizody /dev-plan z agentem badawczym: szczyt kontekstu i kod przeczytany przez sesję wobec odczytu agenta.
 * @param {Rekord[]} skille @param {number} [terazMs] chwila raportu
 */
export function kodWPlanowaniu(skille, terazMs = Date.now()) {
  return zakonczoneEpizody(skille, terazMs).flatMap((s) => {
    const sesja = liczba(s.kod_zn)
    const badacz = liczba(s.kod_badaczy_zn)
    if (s.skill !== 'dev-plan' || sesja === null || !badacz) return []
    const udzial = sesja / badacz
    return [{ start: String(s.start), sesja: String(s.sesja), ctxMax: liczba(s.ctx_max), kodSesji: sesja, kodBadacza: badacz, udzial, ponadProg: udzial > PROG_KODU_SESJI }]
  }).sort((a, b) => a.start.localeCompare(b.start))
}

// Kontekst na starcie epizodu skilla (P20 A8): swieza sesja vibersi 65–71k, /dev-plan po /dev-prep bez /clear 164–237k
// (sesje 6a039663, d4ba5a5a vs 81e81c7f, 8b09672c, oferty-online c2483a9a). Pierwsza odpowiedz w jednostkach nie rozroznia tych
// przypadkow (swiezy d4ba5a5a 0,33 M, bo pierwsza tura skilla to wiele wywolan narzedzi), wiec flaga patrzy na kontekst.
// Staly prog 120k przestal dzialac (znalezisko 70): pusta sesja vibersi urosla od 65k (09.10) do 121k (19.12), bo przybylo narzedzi
// aplikacji i konektorow. Punktem odniesienia sa wiec ostatnie czyste starty projektu przed epizodem, nie liczba.
export const NADWYZKA_CTX_STARTU = 30_000
const ILE_CZYSTYCH_STARTOW = 5

/**
 * Mediana kontekstu ostatnich czystych startow (sesja bez wczesniejszej odpowiedzi modelu) do podanej chwili: tego samego skilla,
 * a gdy projekt ich nie ma — dowolnego. Skille roznia sie dlugoscia tresci (dev-plan ok. 28k), a trzy krotkie `audyt` z 47k
 * zanizaly punkt odniesienia `/dev-pr` o polowe.
 * @param {Rekord[]} skille @param {{ projekt: unknown, skill: unknown, start: unknown }} epizod
 * @returns {number | null} null = projekt nie ma czystego startu do tej chwili
 */
export function czystyStartProjektu(skille, { projekt, skill, start }) {
  const czyste = skille.filter((s) => s.czysty_start === true && s.projekt === projekt && String(s.start) <= String(start) && liczba(s.ctx_start) !== null)
    .sort((a, b) => String(a.start).localeCompare(String(b.start)))
  const tegoSkilla = czyste.filter((s) => s.skill === skill)
  return kwantyl((tegoSkilla.length ? tegoSkilla : czyste).slice(-ILE_CZYSTYCH_STARTOW).map((s) => liczba(s.ctx_start)), 0.5)
}

/**
 * Epizody skilli wywolanych komenda operatora (`/skill`) z kontekstem odziedziczonym po poprzedniej pracy sesji: start o ponad
 * NADWYZKA_CTX_STARTU wyzszy niz czyste starty projektu. Skill wolany narzedziem Skill jest krokiem pracy w toku — rada
 * „/clear przed nim” go nie dotyczy. Rekord bez pola `czysty_start` (starsza wersja skanu) nie ma z czym sie porownac i odpada.
 * @param {Rekord[]} skille epizody okresu raportu
 * @param {Rekord[]} [historia] wszystkie epizody; sam okres nie ma czystych startow sprzed swojego poczatku
 * @returns {{ rekord: Rekord, czysty: number }[]} czysty = punkt odniesienia epizodu
 */
export function skilleZOdziedziczonymKontekstem(skille, historia = skille) {
  return skille.flatMap((s) => {
    if (s.zrodlo !== 'slash' || s.czysty_start !== false || KOMENDY_LOKALNE.has(String(s.skill)) || krokInnegoEpizodu(s, skille)) return []
    const czysty = czystyStartProjektu(historia, { projekt: s.projekt, skill: s.skill, start: s.start })
    return czysty !== null && (liczba(s.ctx_start) ?? 0) > czysty + NADWYZKA_CTX_STARTU ? [{ rekord: s, czysty }] : []
  }).sort((a, b) => String(a.rekord.start).localeCompare(String(b.rekord.start)))
}

/** @param {Rekord[]} fazy @returns {Record<string, { p1: number, p2: number, p3: number }>} */
export function findingiPerOs(fazy) {
  /** @type {Record<string, { p1: number, p2: number, p3: number }>} */
  const perOs = {}
  for (const f of fazy) {
    for (const [os, v] of Object.entries(obiekt(f.findingi_per_os))) {
      const w = obiekt(v)
      const s = (perOs[os] ??= { p1: 0, p2: 0, p3: 0 })
      s.p1 += liczba(w.p1) ?? 0; s.p2 += liczba(w.p2) ?? 0; s.p3 += liczba(w.p3) ?? 0
    }
  }
  return perOs
}

// Punkt 6 listy testow: os bota (OSIE_UWAG w dev-pr-wf.js) -> os reviewera pipeline'u; `brak` (bot spoza osi) nie ma reviewera.
const OS_REVIEWERA = new Map([['spec', 'spec-compliance'], ['test', 'test-coverage']])
// Kubelki ucieczek liczone przy osi: `nowy` = blad w kodzie buildu, ktorego os nie zglosila; `review-P1P2` = os zglosila,
// a bot znalazl to samo po fixie; `obalone-sceptyk` = os zglosila, a sceptyk obalil zarzut.
/** @type {Map<string, 'przepuszczone' | 'wrocily' | 'obalone_u_bota'>} */
const UCIECZKI_OSI = new Map([['nowy', 'przepuszczone'], ['review-P1P2', 'wrocily'], ['obalone-sceptyk', 'obalone_u_bota']])

/**
 * @typedef {{ os: string, zgloszone: number, obronione: number, obalone: number, obnizone: number, bez_glosow: number,
 *   do_naprawy: number, naprawione: number, przepuszczone: number, wrocily: number, obalone_u_bota: number,
 *   fazy_z_danymi: number, fazy_z_fixem: number }} SkutecznoscOsi
 */

/**
 * Skutecznosc recenzentow (punkt 6 listy testow) per os review: ile uwag zglosila, ile obronilo sie przed sceptykiem,
 * ile naprawil fix i ile bledow przepuscila (bot znalazl je potem na PR w kodzie buildu). Do tego wiersz sceptyka:
 * ile zarzutow obalil i ile z nich bot zglosil pozniej. Watek bota liczony raz na zadanie, kubelek z pierwszej wersji (jak ucieczkiBota).
 * @param {Rekord[]} fazy
 * @param {Rekord[]} runy
 * @returns {{ osie: SkutecznoscOsi[], sceptyk: { obalone: number, obalone_u_bota: number } }}
 */
export function skutecznoscRecenzentow(fazy, runy) {
  /** @type {Map<string, SkutecznoscOsi>} */
  const perOs = new Map()
  /** @param {string} os */
  const wiersz = (os) => {
    let w = perOs.get(os)
    if (!w) {
      w = { os, zgloszone: 0, obronione: 0, obalone: 0, obnizone: 0, bez_glosow: 0, do_naprawy: 0, naprawione: 0,
        przepuszczone: 0, wrocily: 0, obalone_u_bota: 0, fazy_z_danymi: 0, fazy_z_fixem: 0 }
      perOs.set(os, w)
    }
    return w
  }
  for (const f of fazy) {
    for (const [os, v] of Object.entries(obiekt(f.osie))) {
      const d = obiekt(v)
      const w = wiersz(os)
      if (liczba(d.zgloszone) !== null) {
        w.fazy_z_danymi++
        w.zgloszone += liczba(d.zgloszone) ?? 0
        w.obronione += liczba(d.obronione) ?? 0
        w.obalone += liczba(d.obalone) ?? 0
        w.obnizone += liczba(d.obnizone) ?? 0
        w.bez_glosow += liczba(d.bez_glosow) ?? 0
      }
      if (liczba(d.do_naprawy) !== null) {
        w.fazy_z_fixem++
        w.do_naprawy += liczba(d.do_naprawy) ?? 0
        w.naprawione += liczba(d.naprawione) ?? 0
      }
    }
  }
  /** @type {Map<string, Map<string, { os: string | null, kubelek: string | null }>>} */
  const watkiZadan = new Map()
  for (const r of [...runy].sort((a, b) => String(a.start ?? '').localeCompare(String(b.start ?? '')))) {
    const pr = obiekt(r.pr)
    if (!Array.isArray(pr.klasy) || typeof r.zadanie !== 'string') continue
    const watki = watkiZadan.get(r.zadanie) ?? new Map()
    for (const k of pr.klasy.map(obiekt)) {
      if (typeof k.id !== 'string') continue
      const kubelek = obiekt(k.ucieczka).kubelek
      const dotad = watki.get(k.id)
      watki.set(k.id, {
        os: typeof k.os === 'string' ? k.os : null,
        kubelek: dotad?.kubelek ?? (typeof kubelek === 'string' ? kubelek : null),
      })
    }
    watkiZadan.set(r.zadanie, watki)
  }
  let obaloneUBota = 0
  for (const watki of watkiZadan.values()) {
    for (const { os, kubelek } of watki.values()) {
      const pole = kubelek ? UCIECZKI_OSI.get(kubelek) : undefined
      if (!pole) continue
      if (pole === 'obalone_u_bota') obaloneUBota++
      if (!os || os === 'brak') continue
      wiersz(OS_REVIEWERA.get(os) ?? os)[pole]++
    }
  }
  const osie = [...perOs.values()].sort((a, b) => a.os.localeCompare(b.os))
  return { osie, sceptyk: { obalone: osie.reduce((s, w) => s + w.obalone, 0), obalone_u_bota: obaloneUBota } }
}
