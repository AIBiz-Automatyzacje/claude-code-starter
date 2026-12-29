// Ocena wizualna agenta w liniach checklisty smoke'u (polecenie `makieta.mjs werdykty`): lista punktow dla sesji odbioru, zapis
// werdyktow, decyzje o grupach roznic, proba kontrolna i podsumowanie. Jedynym magazynem jest linia punktu — przerwana sesja
// wznawia prace z checklisty. Zapis idzie przez `zapiszPunkty` (jedna blokada i jeden zapis atomowy na polecenie), teksty
// adnotacji z TEKSTY_OCENY. Biezacy wynik punktu = adnotacja najblizej checkboxa. Punkt z roznicami w kilku grupach ma po jednej
// adnotacji na grupe: otwarte grupy to ciag roznic z numerem od checkboxa, a decyzja o jednej z nich zostawia punkt otwarty
// i powtarza pozostale przed soba. Wynik proby liczy sie z historii adnotacji, wiec pominiecie agenta zostaje pominieciem takze
// po poprawce i pozniejszym „Zgodne”.
//
// Decyzje o grupie podpisuje ten, kto ja podjal (`kto`): dashboard 28.12 mial 32 punkty „decyzja operatora”, ktore rozstrzygnal agent.
// Nowy werdykt zastepuje adnotacje agenta stojace przy checkboxie; decyzje operatora, jego zgloszenia i proba kontrolna zostaja.

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { ZNACZNIK_BLEDU, ZNACZNIK_ODSTEPSTWA, punktyWizualne, statusLinii } from './punkty.mjs'
import { GRUPA, TEKSTY_OCENY, oczyscNotatke, skrotSha1, zapiszPunkty } from './zapis-linii.mjs'

// Przy zerze pominiec w 18 punktach gorna granica odsetka pominiec to ok. 15%, po trzech zadaniach ok. 5%.
export const ROZMIAR_PROBY = 18
export const WYNIKI_OCENY = /** @type {const} */ (['zgodne', 'niesprawdzone', 'roznica'])
export const DECYZJE_PUNKTOW = /** @type {const} */ (['zostaw', 'odloz'])
export const KTO_DECYDUJE = /** @type {const} */ (['operator', 'agent'])
export const DOMYSLNA_ETYKIETA = 'następny etap'
const ID_PUNKTU = /^p-[0-9a-f]{8}$/
const POLA_WERDYKTU = new Set(['punkt', 'wynik', 'grupa', 'notatka'])
const DATA = /^\d{4}-\d{2}-\d{2}: /

/**
 * @typedef {import('./punkty.mjs').Punkt} Punkt
 * @typedef {typeof WYNIKI_OCENY[number]} WynikOceny
 * @typedef {typeof DECYZJE_PUNKTOW[number]} DecyzjaPunktow
 * @typedef {{ punkt: string, wynik: WynikOceny, grupa?: string, notatka?: string }} Werdykt
 * @typedef {{ rodzaj: WynikOceny | DecyzjaPunktow | 'proba' | 'dogrywka' | 'blad' | 'poprawione' | 'odstepstwo' | 'potwierdzone' | 'inna', grupa?: string, powod?: string, etykieta?: string, kto?: 'operator' | 'agent' }} Adnotacja
 *   `zostaw` i `odloz` — decyzja o grupie, `kto` ja podjal; `blad`, `odstepstwo` i `potwierdzone` — przyciski operatora w narzedziu makiet
 * @typedef {import('./zapis-linii.mjs').ZapisPunktu['kroki']} Kroki
 * @typedef {{ kroki: Kroki, zastepuje?: number }} Zmiana
 * @typedef {{ plik: string, katalogStanu: string, teraz?: Date }} Cel
 * @typedef {{ punkt: string, powod: string }} Niezapisany
 * @typedef {{ zapisane: string[], pominiete: Niezapisany[], konflikty: Niezapisany[] }} WynikZapisow
 *   `pominiete` — punkt w stanie, ktorego ten zapis nie dotyczy; `konflikty` — brak punktu, dubel albo linia zmieniona w trakcie
 * @typedef {{ punkt: string, grupy: string[] }} GrupyPunktu
 * @typedef {{ punkty: number, czeka: number, potwierdzone: number, odstepstwo: number, blad: number, pominiecia: number, odsetekPominiec: number | null }} WynikProby
 */

/** Zle wejscie polecenia: zaden punkt nie zostal zapisany. */
export class BladWejscia extends Error {}

const PODPISY = { operator: TEKSTY_OCENY.decyzjaOperatora, agent: TEKSTY_OCENY.decyzjaAgenta }

/** @param {string | undefined} adnotacja @returns {Adnotacja} */
function rozpoznaj(adnotacja) {
  if (adnotacja === undefined) return { rodzaj: 'inna' }
  const tekst = DATA.test(adnotacja) ? adnotacja.replace(DATA, '') : null
  // Adnotacje z opisem (zgloszenie, powod) przed znacznikiem odstepstwa: opis moze sie na nim konczyc. Notatka odstepstwa moze
  // za to zaczynac sie od „poprawione”, wiec ten status dopiero po nim.
  if (tekst?.startsWith(`${ZNACZNIK_BLEDU} — `)) return { rodzaj: 'blad' }
  if (tekst?.startsWith(TEKSTY_OCENY.niesprawdzone)) return { rodzaj: 'niesprawdzone', powod: tekst.slice(TEKSTY_OCENY.niesprawdzone.length) }
  if (statusLinii({ checkbox: 'x', adnotacje: [adnotacja], tresc: '' }) === 'odstepstwo') {
    const kto = tekst?.endsWith(`${TEKSTY_OCENY.decyzjaAgenta} ${ZNACZNIK_ODSTEPSTWA}`) ? 'agent' : 'operator'
    const grupa = tekst?.startsWith(TEKSTY_OCENY.odstepstwo) ? tekst.slice(TEKSTY_OCENY.odstepstwo.length).split(PODPISY[kto])[0] : ''
    return GRUPA.test(grupa) ? { rodzaj: 'zostaw', grupa, kto } : { rodzaj: 'odstepstwo' }
  }
  const status = statusLinii({ checkbox: ' ', adnotacje: [adnotacja], tresc: '' })
  if (status === 'blad' || status === 'poprawione') return { rodzaj: status }
  if (tekst === null) return { rodzaj: 'inna' }
  if (tekst === TEKSTY_OCENY.zgodne) return { rodzaj: 'zgodne' }
  if (tekst === 'zgodne') return { rodzaj: 'potwierdzone' }
  if (tekst === TEKSTY_OCENY.proba) return { rodzaj: 'proba' }
  if (tekst === TEKSTY_OCENY.dogrywka) return { rodzaj: 'dogrywka' }
  if (tekst === TEKSTY_OCENY.roznicaBezGrupy) return { rodzaj: 'roznica' }
  if (tekst.startsWith(TEKSTY_OCENY.roznica)) return { rodzaj: 'roznica', grupa: tekst.slice(TEKSTY_OCENY.roznica.length) }
  const kto = KTO_DECYDUJE.find((k) => tekst.endsWith(PODPISY[k]))
  if (kto && tekst.startsWith(TEKSTY_OCENY.odlozone)) return { rodzaj: 'odloz', kto, etykieta: tekst.slice(TEKSTY_OCENY.odlozone.length, -PODPISY[kto].length) }
  return { rodzaj: 'inna' }
}

/** @param {Punkt} p @returns {Adnotacja} adnotacja stojaca najblizej checkboxa */
const biezaca = (p) => rozpoznaj(p.adnotacje[0])

/** @param {Adnotacja} a @returns {boolean} decyzja o grupie, ktora podjal agent */
const decyzjaAgenta = (a) => a.kto === 'agent'

/** @param {Adnotacja} a @returns {boolean} zapis agenta, ktory nowy werdykt moze zastapic */
const zapisAgenta = (a) => decyzjaAgenta(a) || WYNIKI_OCENY.some((w) => w === a.rodzaj)

/** @param {Punkt} p @param {(a: Adnotacja) => boolean} jaka @returns {number} ile adnotacji od checkboxa spelnia warunek pod rzad */
function ilePodRzad(p, jaka) {
  const i = p.adnotacje.findIndex((a) => !jaka(rozpoznaj(a)))
  return i === -1 ? p.adnotacje.length : i
}

/** @param {Punkt} p @returns {boolean} zamkniety decyzja agenta: nowa ocena moze ja zastapic */
const zamknalAgent = (p) => p.checkbox === 'x' && decyzjaAgenta(biezaca(p))

/**
 * Decyzje agenta w zamknietym punkcie, ktorych operator nie potwierdzil ani nie zmienil: jego pozniejsza decyzja o tej samej grupie konczy
 * sprawe. Miedzy decyzjami o dwoch grupach stoi roznica drugiej z nich, wiec czytamy takze przez roznice. Odlozenie nie niesie numeru grupy, wiec konczy je kazda pozniejsza decyzja operatora.
 * @param {Punkt} p @returns {Adnotacja[]}
 */
function niepotwierdzoneAgenta(p) {
  if (p.checkbox !== 'x') return []
  const decyzje = p.adnotacje.map(rozpoznaj).slice(0, ilePodRzad(p, (a) => ['zostaw', 'odloz', 'roznica'].includes(a.rodzaj)))
  return decyzje.filter((a, i) => decyzjaAgenta(a) && !decyzje.slice(0, i).some((n) => n.kto === 'operator' && (!a.grupa || !n.grupa || n.grupa === a.grupa)))
}

/** @param {Adnotacja[]} historia @returns {string[]} grupy roznic bez decyzji: ciag roznic z numerem od poczatku, bez powtorzen */
function ciagGrup(historia) {
  const koniec = historia.findIndex((a) => a.rodzaj !== 'roznica' || !a.grupa)
  return [...new Set((koniec === -1 ? historia : historia.slice(0, koniec)).flatMap((a) => a.grupa ?? []))]
}

/** @param {Punkt} p @returns {string[]} otwarte grupy, gdy biezaca adnotacja to roznica z numerem */
const otwarteGrupy = (p) => (p.checkbox === ' ' ? ciagGrup(p.adnotacje.map(rozpoznaj)) : [])

/** @param {Punkt} p @returns {string[]} grupy otwarte przed zgloszeniem operatora, ktore stoi na gorze linii */
function grupyPodZgloszeniem(p) {
  const historia = p.adnotacje.map(rozpoznaj)
  const i = historia.findIndex((a) => a.rodzaj !== 'blad' && a.rodzaj !== 'poprawione')
  return i === -1 ? [] : ciagGrup(historia.slice(i))
}

/** @param {Punkt} p @returns {{ rodzaj: 'proba' | 'dogrywka', nowsze: Adnotacja[] } | null} proba punktu i adnotacje dopisane po niej */
function probaPunktu(p) {
  const historia = p.adnotacje.map(rozpoznaj)
  const i = historia.findIndex((a) => a.rodzaj === 'proba' || a.rodzaj === 'dogrywka')
  if (i === -1) return null
  return { rodzaj: historia[i].rodzaj === 'proba' ? 'proba' : 'dogrywka', nowsze: historia.slice(0, i) }
}

/** @param {Punkt} p @returns {boolean} zamkniety ocena agenta */
const doProby = (p) => p.checkbox === 'x' && biezaca(p).rodzaj === 'zgodne'

/**
 * Ostatnia adnotacja oceny albo decyzji o grupie. `biezaca` false = po niej operator cos zdecydowal w narzedziu (patrz `status`);
 * `ileRazyNiesprawdzone` liczy niesprawdzenia pod rzad — sesja ponawia ocene raz.
 * @param {Punkt} p
 */
function ocenaPunktu(p) {
  const historia = p.adnotacje.map(rozpoznaj)
  const i = historia.findIndex(({ rodzaj }) => [...WYNIKI_OCENY, ...DECYZJE_PUNKTOW].some((x) => x === rodzaj))
  if (i === -1) return null
  const { rodzaj: wynik, grupa, powod = null } = historia[i]
  const inne = historia.slice(i).findIndex((a) => a.rodzaj !== 'niesprawdzone')
  const otwarte = otwarteGrupy(p)
  return {
    wynik, grupy: otwarte.length ? otwarte : grupa ? [grupa] : [], powod, biezaca: i === 0,
    ileRazyNiesprawdzone: inne === -1 ? historia.length - i : inne, proba: probaPunktu(p)?.rodzaj ?? null,
  }
}

/**
 * Punkty dla sesji odbioru i roli oceniacza. Punkt spoza formatu (opis null) niesie cala tresc w `naglowek`.
 * @param {Punkt[]} punkty
 * @param {import('./zrodla.mjs').Zrodla} zrodla
 */
export function listaPunktow(punkty, zrodla) {
  return punkty.map((p) => ({
    punkt: p.id, linia: p.linia, status: p.status, ocena: ocenaPunktu(p), trasa: p.trasa,
    naglowek: p.opis?.co ?? p.tresc, wejscie: p.opis?.wejscie ?? null, porownaj: p.opis?.sprawdz ?? null, stany: p.opis?.stany ?? null,
    ekrany: zrodla.ekrany.filter((e) => e.punkt === p.id).map(({ ekran, wymiary, makieta, spec }) => ({ ekran, okno: wymiary, makieta, spec })),
  }))
}

/** @param {unknown} x @param {number} i @returns {Werdykt} */
function werdykt(x, i) {
  const blad = (/** @type {string} */ powod) => new BladWejscia(`werdykt ${i + 1}: ${powod}`)
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw blad('oczekiwany obiekt { punkt, wynik, grupa?, notatka? }')
  const { punkt, wynik, grupa, notatka } = /** @type {Record<string, unknown>} */ (x)
  const obce = Object.keys(x).filter((k) => !POLA_WERDYKTU.has(k))
  if (obce.length) throw blad(`nieznane pola: ${obce.join(', ')}`)
  if (typeof punkt !== 'string' || !ID_PUNKTU.test(punkt)) throw blad('punkt to identyfikator p-<8 hex> z --lista')
  const znany = WYNIKI_OCENY.find((w) => w === wynik)
  if (!znany) throw blad(`wynik „${String(wynik)}” — dozwolone: ${WYNIKI_OCENY.join(', ')}`)
  if (grupa !== undefined && (znany !== 'roznica' || typeof grupa !== 'string' || !GRUPA.test(grupa))) throw blad('grupa (G1, G2, …) tylko przy wyniku roznica')
  if (notatka !== undefined && (znany !== 'niesprawdzone' || typeof notatka !== 'string')) throw blad('notatka (powód) tylko przy wyniku niesprawdzone')
  if (znany === 'niesprawdzone' && !oczyscNotatke(notatka)) throw blad('niesprawdzone wymaga pola notatka z powodem')
  return { punkt, wynik: znany, grupa, notatka }
}

/** @param {string} tekst wejscie standardowe polecenia @returns {Werdykt[]} komplet sprawdzony przed pierwszym zapisem */
export function parsujWerdykty(tekst) {
  /** @type {unknown} */
  let dane
  try {
    dane = JSON.parse(tekst)
  } catch (b) {
    throw new BladWejscia(`wejście standardowe to nie JSON: ${b instanceof Error ? b.message : String(b)}`)
  }
  if (!Array.isArray(dane) || !dane.length) throw new BladWejscia('oczekiwana niepusta tablica JSON [{ punkt, wynik, grupa?, notatka? }]')
  const werdykty = dane.map(werdykt)
  for (const [punkt, w] of Map.groupBy(werdykty, (x) => x.punkt)) {
    if (w.length > 1 && (w.some((x) => !x.grupa) || new Set(w.map((x) => x.grupa)).size !== w.length)) {
      throw new BladWejscia(`punkt ${punkt} stoi w tablicy kilka razy — dozwolone tylko dla różnic w różnych grupach`)
    }
  }
  return werdykty
}

/** @param {string} plik @returns {Punkt[]} */
const punktyPliku = (plik) => punktyWizualne(readFileSync(plik, 'utf8'), skrotSha1)

/**
 * Zapis punktow jednym ruchem: `zapis` zwraca zmiane punktu (adnotacje od najstarszej) albo powod pominiecia.
 * @param {Cel} cel
 * @param {string[]} idPunktow
 * @param {(p: Punkt) => string | Zmiana} zapis
 * @returns {Promise<WynikZapisow>}
 */
async function zastosuj(cel, idPunktow, zapis) {
  const punkty = new Map(punktyPliku(cel.plik).map((p) => [p.id, p]))
  /** @type {WynikZapisow} */
  const wynik = { zapisane: [], pominiete: [], konflikty: [] }
  /** @type {import('./zapis-linii.mjs').ZapisPunktu[]} */
  const zapisy = []
  for (const punkt of new Set(idPunktow)) {
    const p = punkty.get(punkt)
    const zmiana = p ? zapis(p) : 'brak-punktu'
    if (!p) wynik.konflikty.push({ punkt, powod: 'brak-punktu' })
    else if (typeof zmiana === 'string') wynik.pominiete.push({ punkt, powod: zmiana })
    else zapisy.push({ punkt, linia: p.tekst, ...zmiana })
  }
  const wyniki = zapisy.length ? await zapiszPunkty({ ...cel, zapisy }) : []
  wyniki.forEach((w, i) => {
    if (w.wynik === 'zapisano') wynik.zapisane.push(zapisy[i].punkt)
    else wynik.konflikty.push({ punkt: zapisy[i].punkt, powod: w.powod })
  })
  return wynik
}

/**
 * Decyzji operatora ocena agenta nie nadpisuje. Wyjatek: roznica na punkcie „Zgodne” (zmiana kodu po decyzji). Zgloszenie operatora
 * zamyka poprawka sprawdzona w narzedziu albo decyzja z `zamknijPunkty` — inaczej zamknalby je agent, ktory blad przeoczyl.
 * @param {Punkt} p @param {Werdykt} w
 * @returns {string | null} powod pominiecia
 */
function odmowaWerdyktu(p, w) {
  const { rodzaj } = biezaca(p)
  if (rodzaj === 'proba' || rodzaj === 'dogrywka') return 'punkt próby kontrolnej czeka na operatora'
  if (rodzaj === 'blad' || rodzaj === 'poprawione') return 'zgłoszenie operatora — zamyka je operator w narzędziu albo decyzja o grupie'
  if (p.checkbox === ' ' || rodzaj === 'zgodne' || zamknalAgent(p)) return null
  if (rodzaj === 'zostaw' || rodzaj === 'odloz' || rodzaj === 'odstepstwo') return 'punkt zamknięty decyzją operatora'
  return w.wynik === 'roznica' ? null : 'punkt potwierdzony przez operatora — przyjmuje tylko różnicę'
}

/**
 * Grupy z jednego wejscia to komplet roznic punktu, a nowy werdykt zastepuje wczesniejsze zapisy agenta: inaczej linia rosla o jedna
 * adnotacje na ocene. Niesprawdzenia pod rzad zostaja, bo ich liczba mowi, czy ponowic ocene.
 * @param {Punkt} p @param {Werdykt[]} werdykty punktu
 * @returns {Zmiana}
 */
function zmianaWerdyktu(p, werdykty) {
  const kroki = werdykty.map(({ wynik, grupa, notatka }) => ({ decyzja: /** @type {const} */ (`ocena-${wynik}`), grupa, notatka }))
  const ponowne = werdykty[0].wynik === 'niesprawdzone' && biezaca(p).rodzaj === 'niesprawdzone'
  return { kroki, zastepuje: ponowne ? 0 : ilePodRzad(p, zapisAgenta) }
}

/**
 * `odciete` — grupy, ktore przed zapisem byly na punkcie otwarte, a po nim nie sa (inny komplet roznic albo inny wynik): sesja widzi,
 * ze grupa podana osobnym poleceniem zastapila poprzednia.
 * @param {Cel} cel @param {Werdykt[]} werdykty z `parsujWerdykty`
 * @returns {Promise<WynikZapisow & { odciete: GrupyPunktu[] }>}
 */
export async function zapiszWerdykty(cel, werdykty) {
  const punkty = Map.groupBy(werdykty, (w) => w.punkt)
  /** @type {GrupyPunktu[]} */
  const odciete = []
  const wynik = await zastosuj(cel, [...punkty.keys()], (p) => {
    const w = punkty.get(p.id) ?? []
    const odmowa = odmowaWerdyktu(p, w[0])
    if (odmowa) return odmowa
    const grupy = otwarteGrupy(p).filter((g) => !w.some((x) => x.grupa === g))
    if (grupy.length) odciete.push({ punkt: p.id, grupy })
    return zmianaWerdyktu(p, w)
  })
  return { ...wynik, odciete: odciete.filter((o) => wynik.zapisane.includes(o.punkt)) }
}

/** @param {Cel} cel @param {string} grupa @returns {string[]} punkty z otwarta roznica tej grupy */
export const punktyGrupy = ({ plik }, grupa) => punktyPliku(plik).filter((p) => otwarteGrupy(p).includes(grupa)).map((p) => p.id)

/**
 * Decyzja `kto` (operator albo agent): o jednej grupie (`grupa`) albo o wszystkich roznicach wskazanych punktow. Numer grupy odstepstwa pochodzi
 * z adnotacji punktu, a dla zgloszenia operatora z `grupa` (wiersz tabeli grup). Punkt z inna otwarta grupa zostaje otwarty (`czekaja`).
 * Decyzje agenta operator moze zmienic albo potwierdzic: jego adnotacja je zastepuje, a odlozenie bez `etykieta` zachowuje etap agenta.
 * Agent nie zmienia zadnej zamknietej decyzji.
 * @param {Cel} cel
 * @param {{ idPunktow: string[], grupa?: string, decyzja: DecyzjaPunktow, kto: 'operator' | 'agent', etykieta?: string }} o
 * @returns {Promise<WynikZapisow & { czekaja: GrupyPunktu[] }>}
 */
export async function zamknijPunkty(cel, { idPunktow, grupa, decyzja, kto, etykieta }) {
  if (etykieta !== undefined && !oczyscNotatke(etykieta)) throw new BladWejscia('pusta etykieta etapu')
  /** @type {GrupyPunktu[]} */
  const czekaja = []
  const wynik = await zastosuj(cel, idPunktow, (p) => {
    const { rodzaj } = biezaca(p)
    const zgloszenie = rodzaj === 'blad'
    const agenta = kto === 'operator' ? niepotwierdzoneAgenta(p) : []
    const zmienia = agenta.length > 0
    // Grupa zmienianej decyzji agenta: z adnotacji odstepstwa, a przy odlozeniu (adnotacja bez numeru) z `grupa`.
    const poAgencie = agenta.flatMap((a) => a.grupa ?? [])
    const otwarte = zgloszenie ? grupyPodZgloszeniem(p) : otwarteGrupy(p)
    const zAdnotacji = zmienia && poAgencie.length ? poAgencie : otwarte
    const rozstrzygane = zgloszenie || (zmienia && !poAgencie.length) ? [grupa].filter((g) => g !== undefined) : zAdnotacji.filter((g) => !grupa || g === grupa)
    const pozostale = otwarte.filter((g) => !rozstrzygane.includes(g))
    if (p.checkbox === 'x' && !zmienia) return 'punkt jest już zamknięty'
    if (zgloszenie && kto === 'agent') return 'zgłoszenie operatora — decyzję o nim podejmuje operator'
    if (!zgloszenie && !zmienia && rodzaj !== 'roznica' && rodzaj !== 'niesprawdzone') return 'bieżąca adnotacja to ani różnica, ani niesprawdzone, ani zgłoszenie operatora'
    if (!rozstrzygane.length && (grupa || decyzja === 'zostaw')) return grupa ? `punkt nie ma otwartej różnicy z grupy ${grupa}` : 'bieżąca adnotacja nie ma numeru grupy różnic'
    if (pozostale.length) czekaja.push({ punkt: p.id, grupy: pozostale })
    /** @type {Kroki} */
    const kroki = decyzja === 'zostaw' ? rozstrzygane.map((g) => ({ decyzja: 'grupa-zostaw', grupa: g, kto })) : [{ decyzja: 'grupa-odloz', etykieta: etykieta ?? agenta.find((a) => a.etykieta)?.etykieta ?? DOMYSLNA_ETYKIETA, kto }]
    // Decyzje agenta z czola znikaja tylko wtedy, gdy ta decyzja obejmuje je wszystkie: inaczej zniknalby zapis o grupie, o ktorej operator nie mowil.
    const czolo = ilePodRzad(p, decyzjaAgenta)
    const objete = p.adnotacje.slice(0, czolo).map(rozpoznaj).every((a) => !a.grupa || rozstrzygane.includes(a.grupa))
    return { zastepuje: zmienia && objete ? czolo : 0, kroki: [...kroki, ...pozostale.map((g) => ({ decyzja: /** @type {const} */ ('ocena-roznica'), grupa: g }))] }
  })
  return { ...wynik, czekaja: czekaja.filter((c) => wynik.zapisane.includes(c.punkt)) }
}

/**
 * Proba losowa: ROZMIAR_PROBY punktow zamknietych ocena agenta wraca do operatora. Checklista z punktami proby losowej zwraca je
 * bez losowania — wznowiona sesja nie powieksza proby. Kolejnosc losowa = skrot ziarna i identyfikatora.
 * @param {Cel} cel
 * @param {{ ziarno?: string }} [o]
 * @returns {Promise<{ proba: string[], ziarno: string | null, konflikty: Niezapisany[] }>} `ziarno` null = proba z wczesniejszego losowania
 */
export async function losujProbe(cel, { ziarno = randomUUID() } = {}) {
  const punkty = punktyPliku(cel.plik)
  const wczesniejsza = punkty.filter((p) => probaPunktu(p)?.rodzaj === 'proba').map((p) => p.id)
  if (wczesniejsza.length) return { proba: wczesniejsza, ziarno: null, konflikty: [] }
  const klucz = (/** @type {Punkt} */ p) => skrotSha1(`${ziarno}:${p.id}`)
  const wylosowane = punkty.filter(doProby).sort((a, b) => klucz(a).localeCompare(klucz(b))).slice(0, ROZMIAR_PROBY).map((p) => p.id)
  const { zapisane, konflikty } = await zastosuj(cel, wylosowane, () => ({ kroki: [{ decyzja: 'proba' }] }))
  return { proba: zapisane, ziarno, konflikty }
}

/** @param {Cel} cel @param {string[]} idPunktow rodzina ekranu po pominieciu w probie @returns {Promise<WynikZapisow>} */
export function dogrywka(cel, idPunktow) {
  return zastosuj(cel, idPunktow, (p) => {
    if (probaPunktu(p)) return 'punkt był już w próbie albo dogrywce'
    return doProby(p) ? { kroki: [{ decyzja: 'dogrywka' }] } : 'bieżący wynik to nie „zgodne — ocena agenta”'
  })
}

/**
 * Wynik punktow proby z historii: blad albo odstepstwo kiedykolwiek po adnotacji proby = pominiecie agenta, samo „Zgodne”
 * operatora = potwierdzony, reszta czeka i nie wchodzi do odsetka.
 * @param {Punkt[]} punkty @param {'proba' | 'dogrywka'} rodzaj
 * @returns {WynikProby}
 */
function wynikProby(punkty, rodzaj) {
  const proby = punkty.map(probaPunktu).filter((x) => x?.rodzaj === rodzaj)
  const ma = (/** @type {Adnotacja['rodzaj'][]} */ ...r) => proby.filter((x) => x?.nowsze.some((a) => r.includes(a.rodzaj))).length
  const blad = ma('blad')
  const pominiecia = ma('blad', 'odstepstwo')
  const rozstrzygniete = ma('blad', 'odstepstwo', 'potwierdzone')
  return {
    punkty: proby.length, czeka: proby.length - rozstrzygniete, potwierdzone: rozstrzygniete - pominiecia, odstepstwo: pominiecia - blad, blad, pominiecia,
    odsetekPominiec: rozstrzygniete ? pominiecia / rozstrzygniete : null,
  }
}

/**
 * Liczby do podsumowania sesji. Czesc pierwsza z biezacej adnotacji (kazdy punkt raz; w `roznice.grupy` punkt z dwiema grupami
 * stoi w obu; `decyzjeAgenta` — czesc `zatwierdzone` i `odlozone`, ktorej nie potwierdzil operator; punkt z roznymi decyzjami o grupach liczy sie wedlug ostatniej), `proba` i `dogrywka` z historii.
 * @param {Punkt[]} punkty
 */
export function podsumowanieOceny(punkty) {
  const wedlug = (/** @type {Adnotacja['rodzaj'][]} */ ...r) => punkty.filter((p) => r.includes(biezaca(p).rodzaj))
  const niesprawdzone = wedlug('niesprawdzone')
  const roznice = wedlug('roznica')
  const powody = Map.groupBy(niesprawdzone, (p) => biezaca(p).powod ?? '')
  const grupy = Map.groupBy(roznice.flatMap(otwarteGrupy), (g) => g)
  const przezAgenta = punkty.filter((p) => niepotwierdzoneAgenta(p).length)
  return {
    punkty: punkty.length, zgodne: wedlug('zgodne').length,
    niesprawdzone: { punkty: niesprawdzone.length, powody: [...powody].map(([powod, p]) => ({ powod, ile: p.length, punkty: p.map((x) => x.id) })) },
    roznice: { punkty: roznice.length, bezGrupy: roznice.filter((p) => !otwarteGrupy(p).length).length, grupy: Object.fromEntries([...grupy].map(([g, n]) => [g, n.length])) },
    zatwierdzone: wedlug('zostaw', 'odstepstwo').length, odlozone: wedlug('odloz').length,
    decyzjeAgenta: { punkty: przezAgenta.length, lista: przezAgenta.map((p) => p.id) }, potwierdzone: wedlug('potwierdzone').length,
    zgloszone: wedlug('blad', 'poprawione').length, wProbie: wedlug('proba', 'dogrywka').length, nieocenione: wedlug('inna').length,
    proba: wynikProby(punkty, 'proba'), dogrywka: wynikProby(punkty, 'dogrywka'),
  }
}
