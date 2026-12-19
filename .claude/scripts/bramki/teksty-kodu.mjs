// Teksty z kodu JS/TS/JSX dla bramek, ktore czytaja tresc widoczna dla czlowieka: literaly tekstowe i tekst znacznikow JSX
// z numerem linii. Wlasny czytnik zamiast parsera: bramka biegnie w projekcie bez gwarancji parsera o znanym API.
// Tekstem nie sa: komentarze, wyrazenia regularne, adresy importow, klucze obiektu, zapytania SQL, szablony jezykow (css`…`)
// i wartosci techniczne (porownanie, argument zapytania do bazy, klasa albo identyfikator elementu).
// Przyblizenie swiadome: pomylka w rozpoznaniu znacznika psuje najwyzej wynik jednego pliku, nie wywraca bramki.

import { koniecRegexu, koniecStringu, regexMozliwy } from '../ogrod/leksyka.mjs'
import { doWzorca } from '../stack/profil.mjs'

const SLOWO = /[\p{L}\p{M}\p{N}_$]+/uy
const NAZWA_ZNACZNIKA = /[\w$.:-]*/y
const NAZWA_ATRYBUTU = /[\w$:.@-]+/y
// Znacznik JSX stoi tam, gdzie zaczyna sie wyrazenie; po nazwie albo nawiasie zamykajacym `<` to porownanie albo typ ogolny.
const PRZED_ZNACZNIKIEM = new Set(['', '(', ',', '=', '?', ':', '[', '{', ';', '&', '|', '!'])
const SLOWA_PRZED_ZNACZNIKIEM = /(?:^|[^\w$.])(?:return|default|yield|await|case|else)$/
const PRZED_ADRESEM_IMPORTU = /(?:^|[^\w$.])(?:from|import|(?:import|require)\s*\()$/
const SZABLON_JEZYKA = /(?:^|[^\w$])(?:sql|gql|graphql|css|keyframes|styled[.(][^\s`]*)(?:<[^<>`]*>)?$/
// Wartosc, ktora kod porownuje, wysyla do bazy albo wpisuje w pole techniczne elementu: nikt jej nie czyta na ekranie.
const WARTOSC_POROWNANIA = /(?:[=!]==?|(?:^|[^|])\||(?:^|[^\w$.])case)$/
const ARGUMENT_ZAPYTANIA = /\.(?:eq|neq|in|is|like|ilike|contains|order|select|from|rpc|or|filter|match|enum|literal|includes|startsWith|endsWith|indexOf)\([^()]*$/
const POLE_TECHNICZNE = /\.(?:className|id|href|src|type|name|dataset\.\w+)\s*\+?=$/
const ZAPYTANIE_SQL = /^\s*(?:select\b[\s\S]+\bfrom\b|insert\s+into\b|update\b[\s\S]+\bset\b|delete\s+from\b|with\b[\s\S]+\bas\s*\(|(?:create|alter|drop)\s+(?:table|policy|index|function|view|type)\b)/i
const PRZED_REGEXEM_WIEKSZOSCI = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', ';'])
const OKNO_WSTECZ = 200
// Miejsce wyrazenia `${…}` w tresci szablonu: dzieli tekst na czesci, ale nie ucina znacznika HTML, w ktorym stoi.
const WYRAZENIE = '\u0000'

/**
 * @typedef {{ tekst: string, calosc: string, linia: number, rodzaj: 'literal' | 'jsx', atrybut: string | null }} TekstKodu
 *   tekst: jedna linia tekstu bez wciec, w szablonie czesc miedzy wyrazeniami; calosc: ta linia z `…` w miejscu wyrazen;
 *   atrybut: nazwa atrybutu JSX, w ktorym stoi literal
 * @typedef {{ typ: 'kod', klamry: number, atrybut: string | null } | { typ: 'szablon', linia: number, tresc: string, wyrazenieOd: number, atrybut: string | null, pomin: boolean }
 *   | { typ: 'znacznik', nazwa: string, atrybut: string | null } | { typ: 'dzieci' }} Ramka
 */

/** @param {string} surowy @returns {string} tresc literalu po rozwinieciu sekwencji ucieczki (konce linii zostaja) */
function rozwin(surowy) {
  return surowy.replace(/\\(?:u\{([0-9a-fA-F]{1,6})\}|u([0-9a-fA-F]{4})|([nrtbfv0])|([\s\S]))/g, (_, klamra, kod, bialy, znak) => {
    const punkt = klamra ?? kod
    if (punkt !== undefined) return Number.parseInt(punkt, 16) <= 0x10ffff ? String.fromCodePoint(Number.parseInt(punkt, 16)) : ' '
    return bialy === undefined ? znak : ' '
  })
}

/** @param {string} tresc @returns {string} tresc bez znacznikow HTML, stylow i skryptow; liczba linii bez zmian */
function bezHtml(tresc) {
  const puste = (/** @type {string} */ t) => t.replace(/[^\n]+/g, ' ')
  return tresc.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, puste).replace(/<[a-zA-Z/!][^<>]*(?:>|$)/g, puste)
}

/**
 * @param {string} tekst zawartosc pliku
 * @param {boolean} jsx czy plik moze miec znaczniki JSX (w .ts `<T>` to rzutowanie albo typ)
 * @returns {TekstKodu[]}
 */
export function tekstyKodu(tekst, jsx) {
  /** @type {TekstKodu[]} */
  const teksty = []
  /** @type {Ramka[]} */
  const stos = [{ typ: 'kod', klamry: 0, atrybut: null }]
  let i = 0
  // Indeks ostatniego znaczacego znaku kodu (bez odstepow i komentarzy): od niego zalezy sens `<`, `/` i literalu.
  let ostatni = -1
  let linia = 1
  let policzoneDo = 0

  const liniaOd = (/** @type {number} */ indeks) => {
    for (; policzoneDo < indeks; policzoneDo++) if (tekst[policzoneDo] === '\n') linia++
    return linia
  }
  const dodaj = (/** @type {string} */ tresc, /** @type {number} */ pierwsza, /** @type {'literal' | 'jsx'} */ rodzaj, /** @type {string | null} */ atrybut) => {
    tresc.split('\n').forEach((wiersz, numer) => {
      const calosc = wiersz.replaceAll(WYRAZENIE, '…').replace(/\s+/g, ' ').trim()
      for (const czesc of wiersz.split(WYRAZENIE)) {
        const czysty = czesc.replace(/\s+/g, ' ').trim()
        if (czysty) teksty.push({ tekst: czysty, calosc, linia: pierwsza + numer, rodzaj, atrybut })
      }
    })
  }
  const wstecz = () => tekst.slice(Math.max(0, ostatni + 1 - OKNO_WSTECZ), ostatni + 1)
  const dopasuj = (/** @type {RegExp} */ wzorzec, /** @type {number} */ od) => {
    wzorzec.lastIndex = od
    return wzorzec.exec(tekst)?.[0] ?? ''
  }
  const czyZnacznik = () => {
    if (!jsx) return false
    const przed = ostatni < 0 ? '' : tekst[ostatni]
    if (!PRZED_ZNACZNIKIEM.has(przed) && !(przed === '>' && tekst[ostatni - 1] === '=') && !SLOWA_PRZED_ZNACZNIKIEM.test(wstecz())) return false
    // Funkcja ogolna (`<T,>(x: T) => …`) tez tu przechodzi: rozpoznaje ja brak znacznika zamykajacego (krokZnacznika).
    return /[\p{L}_$>]/u.test(tekst[i + 1] ?? '')
  }
  /** @param {number | null} za indeks za literalem; null = koniec jeszcze nieznany (szablon) */
  const wartoscTechniczna = (za) => {
    const przed = wstecz()
    return WARTOSC_POROWNANIA.test(przed) || ARGUMENT_ZAPYTANIA.test(przed) || POLE_TECHNICZNE.test(przed)
      || (za !== null && /^\s*(?:[=!]==?|\|(?!\|))/.test(tekst.slice(za, za + OKNO_WSTECZ)))
  }
  // `/>/` w kodzie to wyrazenie regularne: koniec znacznika `/>` obsluguje krokZnacznika, a lekser ogrodnika ich nie rozroznia.
  const czyRegex = () => (tekst[i + 1] === '>' ? PRZED_REGEXEM_WIEKSZOSCI.has(tekst[ostatni]) : regexMozliwy(tekst, i))
  const otworzZnacznik = () => {
    const nazwa = dopasuj(NAZWA_ZNACZNIKA, i + 1)
    stos.push({ typ: 'znacznik', nazwa, atrybut: null })
    i += 1 + nazwa.length
  }
  const pominKomentarz = () => {
    const koniec = tekst[i + 1] === '*' ? tekst.indexOf('*/', i + 2) + 2 : tekst.indexOf('\n', i)
    i = koniec < i ? tekst.length : koniec
  }
  const komentarz = () => tekst[i] === '/' && (tekst[i + 1] === '/' || tekst[i + 1] === '*')

  /** @param {Extract<Ramka, { typ: 'znacznik' }>} ramka */
  const krokZnacznika = (ramka) => {
    const znak = tekst[i]
    if (komentarz()) pominKomentarz()
    else if (znak === '/' && tekst[i + 1] === '>') {
      stos.pop()
      ostatni = i + 1
      i += 2
    } else if (znak === '>') {
      stos.pop()
      ostatni = i
      i++
      // Bez znacznika zamykajacego dalej w pliku to byl parametr typu (`<T,>(x: T) => …`, `f: <T>(x: T) => void`), nie element.
      // Cala nazwa: `</Text>` nie zamyka parametru `<T>`.
      if (new RegExp(`</${doWzorca(ramka.nazwa)}\\s*>`).test(tekst.slice(i))) stos.push({ typ: 'dzieci' })
    } else if (znak === '<') {
      let glebokosc = 0
      do {
        if (tekst[i] === '<') glebokosc++
        else if (tekst[i] === '>' && tekst[i - 1] !== '=') glebokosc--
        i++
      } while (i < tekst.length && glebokosc > 0)
    } else if (znak === '"' || znak === '\'') {
      const zamkniecie = tekst.indexOf(znak, i + 1)
      const koniec = zamkniecie === -1 ? tekst.length : zamkniecie
      dodaj(tekst.slice(i + 1, koniec), liniaOd(i), 'literal', ramka.atrybut)
      i = koniec + 1
    } else if (znak === '{') {
      stos.push({ typ: 'kod', klamry: 0, atrybut: ramka.atrybut })
      ostatni = i
      i++
    } else {
      const nazwa = dopasuj(NAZWA_ATRYBUTU, i)
      if (nazwa) ramka.atrybut = nazwa
      i += nazwa.length || 1
    }
  }

  const krokDzieci = () => {
    let koniec = i
    while (koniec < tekst.length && tekst[koniec] !== '{' && !(tekst[koniec] === '<' && /[\p{L}_$/>]/u.test(tekst[koniec + 1] ?? ''))) koniec++
    dodaj(tekst.slice(i, koniec), liniaOd(i), 'jsx', null)
    i = koniec
    if (tekst[i] === '{') {
      stos.push({ typ: 'kod', klamry: 0, atrybut: null })
      ostatni = i
      i++
    } else if (tekst[i + 1] === '/') {
      const zamkniecie = tekst.indexOf('>', i)
      stos.pop()
      ostatni = zamkniecie === -1 ? tekst.length : zamkniecie
      i = ostatni + 1
    } else if (i < tekst.length) otworzZnacznik()
  }

  /** @param {Extract<Ramka, { typ: 'szablon' }>} ramka */
  const krokSzablonu = (ramka) => {
    const znak = tekst[i]
    if (znak === '`') {
      stos.pop()
      if (!ramka.pomin && !ZAPYTANIE_SQL.test(ramka.tresc)) dodaj(bezHtml(rozwin(ramka.tresc)), ramka.linia, 'literal', ramka.atrybut)
      ostatni = i
      i++
    } else if (znak === '$' && tekst[i + 1] === '{') {
      ramka.tresc += WYRAZENIE
      ramka.wyrazenieOd = i
      stos.push({ typ: 'kod', klamry: 0, atrybut: ramka.atrybut })
      ostatni = i + 1
      i += 2
    } else {
      const ile = znak === '\\' ? 2 : 1
      ramka.tresc += tekst.slice(i, i + ile)
      i += ile
    }
  }

  /** @param {Extract<Ramka, { typ: 'kod' }>} ramka */
  const krokKodu = (ramka) => {
    const znak = tekst[i]
    if (/\s/.test(znak)) i++
    else if (komentarz()) pominKomentarz()
    else if (znak === '"' || znak === '\'') {
      const koniec = koniecStringu(tekst, i)
      const klucz = (tekst[ostatni] === '{' || tekst[ostatni] === ',') && /^\s*:/.test(tekst.slice(koniec + 1, koniec + 1 + OKNO_WSTECZ))
      const tresc = tekst.slice(i + 1, koniec)
      if (!klucz && !PRZED_ADRESEM_IMPORTU.test(wstecz()) && !wartoscTechniczna(koniec + 1) && !ZAPYTANIE_SQL.test(tresc)) dodaj(bezHtml(rozwin(tresc)), liniaOd(i), 'literal', ramka.atrybut)
      ostatni = koniec
      i = tekst[koniec] === znak ? koniec + 1 : koniec
    } else if (znak === '`') {
      stos.push({ typ: 'szablon', linia: liniaOd(i), tresc: '', wyrazenieOd: i, atrybut: ramka.atrybut, pomin: (ostatni === i - 1 && SZABLON_JEZYKA.test(wstecz())) || wartoscTechniczna(null) })
      i++
    } else if (znak === '/' && czyRegex() && koniecRegexu(tekst, i) !== -1) {
      i = koniecRegexu(tekst, i)
      ostatni = i - 1
    } else if (znak === '<' && czyZnacznik()) otworzZnacznik()
    else if (znak === '}' && ramka.klamry === 0 && stos.length > 1) {
      stos.pop()
      const pod = stos[stos.length - 1]
      // Wyrazenie `${…}` zlamane na kilka linii przesuwa dalszy tekst szablonu o tyle linii.
      if (pod.typ === 'szablon') pod.tresc += '\n'.repeat(tekst.slice(pod.wyrazenieOd, i).split('\n').length - 1)
      ostatni = i
      i++
    } else {
      if (znak === '{') ramka.klamry++
      else if (znak === '}') ramka.klamry--
      i += dopasuj(SLOWO, i).length || 1
      ostatni = i - 1
    }
  }

  while (i < tekst.length) {
    const ramka = stos[stos.length - 1]
    if (ramka.typ === 'kod') krokKodu(ramka)
    else if (ramka.typ === 'szablon') krokSzablonu(ramka)
    else if (ramka.typ === 'znacznik') krokZnacznika(ramka)
    else krokDzieci()
  }
  return teksty
}
