// Ocena pomiarow przegladu szerokosci (szerokosci.mjs): czyste funkcje na surowych danych ze strony. Trzy rodzaje usterek:
// przewijanie strony w bok (albo tresc ucieta, gdy strona przewijanie blokuje), nachodzenie i odstep, ktory znika na czesci szerokosci.

export const PROG_ODSTEPU_PX = 4
// Ramka 1 px i zaokraglenia ulamkow piksela nie sa usterka.
const TOLERANCJA_PX = 1
// Przycisk zasloniety paskiem co najmniej w polowie wysokosci i szerokosci jest nie do klikniecia; maly plywajacy przycisk na szerokim
// wierszu nie przeszkadza.
const CZESC_ZASLONIETA = 0.5
// Opis findingu i tozsamosc ukladu niosa tyle elementow: lista 200 wierszy nie moze dac opisu na 30 KB.
const ELEMENTY_W_OPISIE = 6
const DOWOLNE = '*'
// Po tym poczatku opisu polecenie naprawy i sesja odbioru rozpoznaja finding przegladu.
export const PREFIKS_FINDINGU = 'przegląd szerokości:'
export const RODZAJE = /** @type {const} */ (['przewijanie', 'nachodzenie', 'odstęp'])

/** @typedef {import('./szerokosci-pomiar.mjs').Pomiar} Pomiar */
/** @typedef {import('./szerokosci-pomiar.mjs').OpisElementu} OpisElementu */
/** @typedef {import('./szerokosci-pomiar.mjs').ElementStrony} ElementStrony */
/** @typedef {import('./szerokosci-pomiar.mjs').ElementInteraktywny} ElementInteraktywny */
/** @typedef {{ x: number, y: number, szer: number, wys: number }} Prostokat */
/** @typedef {typeof RODZAJE[number]} Rodzaj */
/** @typedef {{ szerokosc: number, pomiar: Pomiar }} PomiarSzerokosci */
/** @typedef {{ rodzaj: Rodzaj, px: number, uciete: boolean, elementy: ElementStrony[] }} Usterka uciete: strona blokuje przewijanie, wiec tresc jest niedostepna */
/** @typedef {Usterka & { szerokosci: number[] }} Uklad usterka jednego ukladu na jednej trasie; px i pierwsze dwa elementy z pierwszej szerokosci */
/** @typedef {{ trasa: string, rodzaj: Rodzaj, elementy: string[] }} Wyjatek */
/** @typedef {{ trasa: string, szerokosc: number, rodzaj: Rodzaj, opis: string, elementy: OpisElementu[], takze: { trasa: string, szerokosci: number[] }[], finding: string }} Trafienie */

/** @param {Prostokat} a @param {Prostokat} b @returns {{ poziom: number, pion: number }} czesc wspolna osi; ujemna = odstep */
const wspolne = (a, b) => ({
  poziom: Math.min(a.x + a.szer, b.x + b.szer) - Math.max(a.x, b.x),
  pion: Math.min(a.y + a.wys, b.y + b.wys) - Math.max(a.y, b.y),
})

/** @param {Prostokat} a @param {Prostokat} b @returns {boolean} b lezy w calosci w a (przycisk w polu albo na karcie-linku) */
const zawiera = (a, b) => a.x <= b.x + TOLERANCJA_PX && a.y <= b.y + TOLERANCJA_PX
  && a.x + a.szer >= b.x + b.szer - TOLERANCJA_PX && a.y + a.wys >= b.y + b.wys - TOLERANCJA_PX

/**
 * Odstep miedzy sasiadami w jednej linii albo w jednej kolumnie; null = nie sasiaduja w zadnej osi.
 * @param {Prostokat} a @param {Prostokat} b
 * @returns {{ kierunek: 'poziom' | 'pion', px: number } | null}
 */
function odstep(a, b) {
  const { poziom, pion } = wspolne(a, b)
  if (pion > TOLERANCJA_PX && poziom <= TOLERANCJA_PX) return { kierunek: 'poziom', px: Math.max(-poziom, 0) }
  if (poziom > TOLERANCJA_PX && pion <= TOLERANCJA_PX) return { kierunek: 'pion', px: Math.max(-pion, 0) }
  return null
}

/** @param {string} a @param {string} b @returns {[string, string]} sciezki dzieci najblizszego wspolnego przodka, w ktorych leza oba elementy */
function galezie(a, b) {
  const [x, y] = [a.split('.'), b.split('.')]
  const rozne = x.findIndex((n, i) => n !== y[i])
  const ile = (rozne === -1 ? x.length : rozne) + 1
  return [x.slice(0, ile).join('.'), y.slice(0, ile).join('.')]
}

/**
 * Pary elementow interaktywnych jednej warstwy. Zlozonosc O(n²) po elementach jednej strony (zwykle do kilkuset): kazda para moze
 * sie nakladac, a sortowanie po osi nie zmniejsza pracy przy liscie w jednej kolumnie.
 * @param {Pomiar} pomiar
 * @returns {(Usterka & { para: [ElementInteraktywny, ElementInteraktywny], kierunek?: 'poziom' | 'pion' })[]}
 */
function ocenPary({ interaktywne }) {
  /** @type {ReturnType<typeof ocenPary>} */
  const usterki = []
  interaktywne.forEach((a, i) => {
    for (const b of interaktywne.slice(i + 1)) {
      if (a.warstwa !== b.warstwa) continue
      const { poziom, pion } = wspolne(a, b)
      const wspolnePola = { uciete: false, elementy: [a, b], para: /** @type {[ElementInteraktywny, ElementInteraktywny]} */ ([a, b]) }
      if (poziom > TOLERANCJA_PX && pion > TOLERANCJA_PX) {
        const tenSamProstokat = zawiera(a, b) && zawiera(b, a)
        const zakryty = a.zakryty === b.klucz || b.zakryty === a.klucz
        if (tenSamProstokat || zakryty || (!zawiera(a, b) && !zawiera(b, a))) usterki.push({ rodzaj: 'nachodzenie', px: Math.min(poziom, pion), ...wspolnePola })
        continue
      }
      const o = odstep(a, b)
      if (o && o.px < PROG_ODSTEPU_PX) usterki.push({ rodzaj: 'odstęp', px: o.px, kierunek: o.kierunek, ...wspolnePola })
    }
  })
  return usterki
}

/**
 * Pasek fixed, ktory zaslania przycisk na stale: gorny na poczatku strony, dolny po przewinieciu do konca. W srodku strony zaslania
 * go tylko na chwile.
 * @param {Pomiar} pomiar
 * @returns {Usterka[]}
 */
function ocenPaski({ paski, interaktywne, wysokoscOkna, wysokoscDokumentu, wlasnePrzewijanie }) {
  return paski.flatMap((pasek) => {
    const dolny = pasek.y + pasek.wys / 2 > wysokoscOkna / 2
    // Tresc panelu z wlasnym przewijaniem wyjedzie spod dolnego paska, czego pomiar okna nie widzi.
    if (dolny && wlasnePrzewijanie) return []
    const naStronie = { ...pasek, y: pasek.y + (dolny ? Math.max(wysokoscDokumentu - wysokoscOkna, 0) : 0) }
    return interaktywne.filter((e) => e.warstwa === -1 && wspolne(naStronie, e).poziom >= e.szer * CZESC_ZASLONIETA && wspolne(naStronie, e).pion >= e.wys * CZESC_ZASLONIETA)
      .map((e) => ({ rodzaj: /** @type {const} */ ('nachodzenie'), px: wspolne(naStronie, e).pion, uciete: false, elementy: [pasek, e] }))
  })
}

/**
 * Odstep ponizej progu jest usterka, gdy ta sama para ma przy innej szerokosci normalny odstep. Para, ktora styka sie zawsze
 * (przyciski segmentowe, zakladki, menu), tak jest zaprojektowana: zdrowe strony maja takich par kilka na ekran. W pionie tylko para,
 * ktora rozdzielilo zawiniecie wiersza: lista `flex-col md:flex-row md:gap-4` na telefonie styka sie celowo.
 * @param {PomiarSzerokosci[]} pomiary
 * @returns {(biezacy: PomiarSzerokosci, usterka: ReturnType<typeof ocenPary>[number]) => boolean}
 */
function znikajacyOdstep(pomiary) {
  const mapy = new Map(pomiary.map((p) => [p, new Map(p.pomiar.interaktywne.map((e) => [e.klucz, e]))]))
  return (biezacy, { kierunek, para: [a, b] }) => {
    if (kierunek === 'pion' && !galezie(a.sciezka, b.sciezka).every((g) => biezacy.pomiar.zawijane.includes(g))) return false
    return [...mapy].some(([p, elementy]) => {
      const [x, y] = [elementy.get(a.klucz), elementy.get(b.klucz)]
      const o = p !== biezacy && x && y ? odstep(x, y) : null
      return !!o && o.px >= PROG_ODSTEPU_PX && (kierunek === 'pion' || o.kierunek === kierunek)
    })
  }
}

/**
 * @param {Pomiar} pomiar
 * @returns {(Usterka & { para?: [ElementInteraktywny, ElementInteraktywny], kierunek?: 'poziom' | 'pion' })[]} surowe usterki jednej szerokosci
 */
export function ocenPomiar(pomiar) {
  const px = pomiar.dokument - pomiar.okno
  return [
    ...(px > TOLERANCJA_PX ? [{ rodzaj: /** @type {const} */ ('przewijanie'), px, uciete: pomiar.zablokowane, elementy: pomiar.wystajace }] : []),
    ...ocenPary(pomiar),
    ...ocenPaski(pomiar),
  ]
}

/**
 * Usterki jednej trasy ze wszystkich szerokosci, zlozone w uklady: usterki tego samego rodzaju (przy odstepie takze kierunku)
 * ze wspolnym elementem.
 * @param {PomiarSzerokosci[]} pomiary
 * @returns {Uklad[]}
 */
export function ocenTrase(pomiary) {
  const czyZnika = znikajacyOdstep(pomiary)
  /** @type {(Uklad & { kierunek?: string })[]} */
  let uklady = []
  for (const biezacy of pomiary) {
    for (const { para, kierunek, ...u } of ocenPomiar(biezacy.pomiar)) {
      if (u.rodzaj === 'odstęp' && para && !czyZnika(biezacy, { ...u, para, kierunek })) continue
      const maWspolny = (/** @type {Uklad} */ w) => (u.elementy.length ? u.elementy.some((e) => w.elementy.some((x) => x.klucz === e.klucz)) : !w.elementy.length)
      const laczone = uklady.filter((w) => w.rodzaj === u.rodzaj && w.kierunek === kierunek && maWspolny(w))
      const czesci = [...laczone, { ...u, szerokosci: [biezacy.szerokosc] }]
      /** @type {Map<string, ElementStrony>} */
      const elementy = new Map()
      for (const e of czesci.flatMap((c) => c.elementy)) if (!elementy.has(e.klucz)) elementy.set(e.klucz, e)
      const nowy = { ...czesci[0], kierunek, szerokosci: [...new Set(czesci.flatMap((c) => c.szerokosci))].sort((x, y) => x - y), elementy: [...elementy.values()] }
      uklady = [...uklady.filter((w) => !laczone.includes(w)), nowy]
    }
  }
  return uklady.map(({ rodzaj, px, uciete, szerokosci, elementy }) => ({ rodzaj, px, uciete, szerokosci, elementy }))
}

/** @param {Uklad} u @returns {string[]} teksty z opisu: po nich sesja odbioru zapisuje wyjatek, wiec wyznaczaja tozsamosc ukladu */
const tekstyOpisu = (u) => [...new Set(u.elementy.map((e) => e.tekst))].slice(0, ELEMENTY_W_OPISIE)

/** @param {Uklad} u @returns {string} opis usterki bez trasy i szerokosci */
function opisUkladu(u) {
  const teksty = tekstyOpisu(u).map((t) => `„${t}”`)
  const ukryte = new Set(u.elementy.map((e) => e.tekst)).size - teksty.length
  const lista = `${teksty.join(', ')}${ukryte > 0 ? ` i ${ukryte} innych` : ''}`
  if (u.rodzaj === 'przewijanie') {
    const co = u.uciete ? `treść ucięta o ${Math.round(u.px)} px, bo strona blokuje przewijanie w bok` : `przewijanie w bok o ${Math.round(u.px)} px`
    return `${co}${teksty.length ? ` (wystaje: ${lista})` : ''}`
  }
  const [a, b] = u.elementy.map((e) => `„${e.tekst}”`)
  const reszta = teksty.length > 2 ? ` (cały układ: ${lista})` : ''
  return u.rodzaj === 'nachodzenie' ? `nachodzenie: ${a} na ${b}${reszta}` : `odstęp ${Math.round(u.px * 10) / 10} px między ${a} i ${b}${reszta}`
}

/** @param {Omit<Trafienie, 'finding'>} t @returns {string} opis findingu testera: z niego sesja odbioru zapisuje wyjatek, wiec niesie wszystkie trasy */
function opisFindingu({ trasa, szerokosc, opis, takze }) {
  const dalsze = takze.map((t) => `${t.trasa === trasa ? '' : `na trasie \`${t.trasa}\` `}przy ${t.szerokosci.join(', ')} px`)
  return `${PREFIKS_FINDINGU} \`${trasa}\` przy ${szerokosc} px — ${opis}${dalsze.length ? `; to samo ${dalsze.join(' oraz ')}` : ''}`
}

const zbiorTekstow = (/** @type {string[]} */ teksty) => JSON.stringify([...new Set(teksty.map((t) => t.replace(/\s+/g, ' ').trim()))].sort())

/** @param {string} trasa @returns {string[]} czlony sciezki bez parametrow i ukosnika na koncu; trasa routera na kotwicy to tez sciezka */
function czlonyTrasy(trasa) {
  const u = new URL(trasa, 'http://localhost')
  return `${u.pathname}${u.hash.startsWith('#/') ? u.hash : ''}`.split('/').filter(Boolean)
}

/** @param {string} wzor @param {string} trasa @returns {boolean} „*” = kazda trasa, „/oferty/*” = dowolny czlon w miejscu gwiazdki */
function trasaPasuje(wzor, trasa) {
  if (wzor === DOWOLNE) return true
  const [w, t] = [czlonyTrasy(wzor), czlonyTrasy(trasa)]
  return w.length === t.length && w.every((c, i) => c === DOWOLNE || c === t[i])
}

/**
 * Uklady wszystkich tras jako trafienia: bez wyjatkow projektu, ten sam uklad na kilku trasach (wspolny naglowek) raz. Uklad bez
 * rozpoznanych elementow nie laczy sie z innym, bo nie wiadomo, czy to ta sama usterka.
 * @param {{ trasa: string, uklady: Uklad[] }[]} trasy
 * @param {Wyjatek[]} wyjatki
 * @returns {{ trafienia: Trafienie[], pominieteWyjatki: number }}
 */
export function zlozTrafienia(trasy, wyjatki) {
  /** @type {Map<string, { uklad: Uklad, miejsca: Map<string, Set<number>> }>} */
  const grupy = new Map()
  let pominieteWyjatki = 0
  for (const { trasa, uklady } of trasy) {
    for (const u of uklady) {
      const teksty = zbiorTekstow(tekstyOpisu(u))
      if (wyjatki.some((w) => trasaPasuje(w.trasa, trasa) && w.rodzaj === u.rodzaj && zbiorTekstow(w.elementy) === teksty)) {
        pominieteWyjatki++
        continue
      }
      const id = `${u.rodzaj} ${u.elementy.length ? teksty : trasa}`
      const grupa = grupy.get(id) ?? { uklad: u, miejsca: new Map() }
      grupa.miejsca.set(trasa, new Set([...(grupa.miejsca.get(trasa) ?? []), ...u.szerokosci]))
      grupy.set(id, grupa)
    }
  }
  const trafienia = [...grupy.values()].map(({ uklad, miejsca }) => {
    const [pierwsze, ...dalsze] = [...miejsca].map(([trasa, szerokosci]) => ({ trasa, szerokosci: [...szerokosci].sort((x, y) => x - y) }))
    const [szerokosc, ...reszta] = pierwsze.szerokosci
    const t = {
      trasa: pierwsze.trasa, szerokosc, rodzaj: uklad.rodzaj, opis: opisUkladu(uklad), elementy: uklad.elementy.map(({ rola, tekst, selektor }) => ({ rola, tekst, selektor })),
      takze: [...(reszta.length ? [{ trasa: pierwsze.trasa, szerokosci: reszta }] : []), ...dalsze],
    }
    return { ...t, finding: opisFindingu(t) }
  })
  return { trafienia, pominieteWyjatki }
}
