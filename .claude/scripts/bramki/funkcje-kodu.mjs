// Nazwane funkcje z kodu JS/TS/JSX w postaci do porownania (bramka kopie): te same kroki daja ten sam odcisk, takze gdy kopia
// ma inna nazwe funkcji, parametru albo zmiennej, inne komentarze, lamanie linii i zapis (`function` albo `const … = () =>`).
// Wlasny czytnik zamiast parsera: bramka biegnie w projekcie bez gwarancji parsera o znanym API (jak teksty-kodu.mjs).
// Przyblizenie swiadome: tekst JSX czytamy jak kod, wiec pomylka gubi najwyzej funkcje jednego pliku, nie wywraca bramki.
// W razie watpliwosci nazwa zostaje bez zmian: lepiej przeoczyc kopie, niz zglosic dwie rozne funkcje.

import { koniecRegexu, koniecStringu, regexMozliwy } from '../ogrod/leksyka.mjs'

const NAZWA = /[\p{L}\p{M}\p{N}_$#]+/uy
const LICZBA = /^\d/
const OPERATOR = /=>|\?\.|\.\.\.|[=!]==?|&&|\|\||\?\?|[<>]=|[+\-*/%]=|\+\+|--/y
const ZAMKNIECIE = new Map([['(', ')'], ['[', ']'], ['{', '}']])
const ZAMYKAJACE = new Set(ZAMKNIECIE.values())
const DEKLARACJA = new Set(['const', 'let', 'var'])
// Slowo, ktore zaczyna nastepna deklaracje: sygnatura przeciazenia (`function f(x: string): void`) nie ma ciala.
const POCZATEK_DEKLARACJI = new Set(['function', 'export', 'const', 'let', 'var', 'class', 'import', 'type', 'interface', ';'])
// Nowa linia konczy wyrazenie bez srednika, chyba ze jedna z sasiednich czesci laczy je w calosc.
const LACZY_W_PRZOD = new Set(['=>', '=', '(', '[', '{', ',', '.', '?.', '?', ':', '&&', '||', '??', '+', '-', '*', '/', '%', '<', '===', '!==', '==', '!=', '<=', '>=', '|', '&', '!', '...', 'await', 'new', 'typeof', 'in', 'of', 'instanceof', 'as', 'satisfies'])
const LACZY_W_TYL = new Set(['.', '?.', '?', ':', '&&', '||', '??', '+', '-', '*', '/', '%', '<', '>', '===', '!==', '==', '!=', '<=', '>=', '|', '&', '=>', 'in', 'of', 'instanceof', 'as', 'satisfies'])

/** @typedef {{ t: string, typ: 'nazwa' | 'tekst' | 'znak', linia: number }} Zeton */
/** @typedef {{ nazwa: string, linia: number, koniec: number, odcisk: string, rozmiar: number }} FunkcjaKodu rozmiar: liczba zetonow parametrow i ciala */

/**
 * @param {string} tekst zawartosc pliku
 * @returns {Zeton[]} kod bez odstepow i komentarzy; tresc stringow, szablonow i regexow doslownie
 */
export function zetony(tekst) {
  /** @type {Zeton[]} */
  const wynik = []
  // Klamry otwarte w wyrazeniu `${…}`; szczyt stosu = biezace wyrazenie, pusty stos = kod poza szablonem.
  /** @type {number[]} */
  const wyrazenia = []
  let linia = 1
  let i = 0
  /** @param {number} koniec @param {Zeton['typ']} typ */
  const dodaj = (koniec, typ) => {
    const t = tekst.slice(i, koniec)
    wynik.push({ t, typ, linia })
    linia += t.split('\n').length - 1
    i = koniec
  }
  /** @param {number} od pierwszy znak tresci szablonu; zeton obejmuje tresc do `${` albo zamkniecia */
  const czescSzablonu = (od) => {
    let k = od
    while (k < tekst.length && tekst[k] !== '`' && !(tekst[k] === '$' && tekst[k + 1] === '{')) k += tekst[k] === '\\' ? 2 : 1
    if (tekst[k] === '$') wyrazenia.push(0)
    dodaj(Math.min(tekst.length, k + (tekst[k] === '$' ? 2 : 1)), 'tekst')
  }
  while (i < tekst.length) {
    const znak = tekst[i]
    if (znak === '\n') linia++
    if (/\s/.test(znak)) {
      i++
      continue
    }
    if (znak === '/' && (tekst[i + 1] === '/' || tekst[i + 1] === '*')) {
      const blok = tekst[i + 1] === '*'
      const zamkniecie = tekst.indexOf(blok ? '*/' : '\n', i + 2)
      const koniec = zamkniecie === -1 ? tekst.length : zamkniecie + (blok ? 2 : 0)
      linia += tekst.slice(i, koniec).split('\n').length - 1
      i = koniec
    } else if (znak === '\'' || znak === '"') {
      const koniec = koniecStringu(tekst, i)
      dodaj(tekst[koniec] === znak ? koniec + 1 : Math.max(koniec, i + 1), 'tekst')
    } else if (znak === '`') czescSzablonu(i + 1)
    else if (znak === '}' && wyrazenia.at(-1) === 0) {
      wyrazenia.pop()
      czescSzablonu(i + 1)
    } else if (znak === '/' && regexMozliwy(tekst, i) && koniecRegexu(tekst, i) !== -1) dodaj(koniecRegexu(tekst, i), 'tekst')
    else {
      if (wyrazenia.length && znak === '{') wyrazenia[wyrazenia.length - 1]++
      if (wyrazenia.length && znak === '}') wyrazenia[wyrazenia.length - 1]--
      NAZWA.lastIndex = i
      const nazwa = NAZWA.exec(tekst)?.[0]
      OPERATOR.lastIndex = i
      if (nazwa) dodaj(i + nazwa.length, LICZBA.test(nazwa) ? 'znak' : 'nazwa')
      else dodaj(i + (OPERATOR.exec(tekst)?.[0].length ?? 1), 'znak')
    }
  }
  return wynik
}

/**
 * Pary nawiasow: indeks otwarcia -> zamkniecia. Nawias bez pary (pomylka czytnika) nie ma wpisu, reszta pliku zostaje.
 * @param {Zeton[]} z
 * @returns {Map<number, number>}
 */
function paryNawiasow(z) {
  /** @type {Map<number, number>} */
  const pary = new Map()
  /** @type {number[]} */
  const stos = []
  z.forEach(({ t, typ }, k) => {
    if (typ !== 'znak') return
    if (ZAMKNIECIE.has(t)) stos.push(k)
    else if (ZAMYKAJACE.has(t)) {
      const otwarcie = stos.findLastIndex((o) => ZAMKNIECIE.get(z[o].t) === t)
      if (otwarcie === -1) return
      pary.set(stos[otwarcie], k)
      stos.length = otwarcie
    }
  })
  return pary
}

/** Czyta sygnatury i ciala funkcji z zetonow jednego pliku. */
class CzytnikFunkcji {
  /** @param {Zeton[]} z */
  constructor(z) {
    this.z = z
    this.pary = paryNawiasow(z)
  }

  /** @param {number} k @returns {string} */
  t(k) {
    return this.z[k]?.typ === 'tekst' ? '' : this.z[k]?.t ?? ''
  }

  /** @param {number} k indeks `<` @returns {number} indeks za parametrami typu albo k, gdy ich nie ma */
  zaTypami(k) {
    if (this.t(k) !== '<') return k
    let glebokosc = 0
    for (let j = k; j < this.z.length; j = (this.pary.get(j) ?? j) + 1) {
      if (this.t(j) === '<') glebokosc++
      else if (this.t(j) === '>' && --glebokosc === 0) return j + 1
    }
    return k
  }

  /**
   * Pomija typ zwracany. Klamra zaraz po `:`, `|` albo `&` otwiera typ obiektu, inna klamra cialo funkcji.
   * @param {number} k indeks za nawiasem parametrow
   * @param {'{' | '=>'} cel
   * @returns {number | null} indeks celu
   */
  zaTypemZwracanym(k, cel) {
    if (this.t(k) === cel) return k
    if (this.t(k) !== ':') return null
    for (let j = k + 1; j < this.z.length;) {
      const t = this.t(j)
      if (t === '<') {
        const za = this.zaTypami(j)
        if (za === j) return null
        j = za
      } else if (t === cel && !(cel === '{' && [':', '|', '&', 'is'].includes(this.t(j - 1)))) return j
      else if (POCZATEK_DEKLARACJI.has(t) || ZAMYKAJACE.has(t)) return null
      else j = (this.pary.get(j) ?? j) + 1
    }
    return null
  }

  /** @param {number} od pierwszy zeton wyrazenia @returns {number} ostatni zeton wyrazenia bez klamr (`x => x.id`) */
  koniecWyrazenia(od) {
    let k = this.pary.get(od) ?? od
    while (k + 1 < this.z.length) {
      const nastepny = this.t(k + 1)
      if (nastepny === ';' || nastepny === ',' || ZAMYKAJACE.has(nastepny)) return k
      if (this.z[k + 1].linia > this.z[k].linia && !LACZY_W_PRZOD.has(this.t(k)) && !LACZY_W_TYL.has(nastepny)) return k
      k = this.pary.get(k + 1) ?? k + 1
    }
    return k
  }

  /**
   * @param {number} k pierwszy zeton po nazwie (`function f` …) albo po `=` (`const f = ` …)
   * @param {boolean} zNazwa zapis `function f(…)`
   * @returns {{ async: boolean, parametry: [number, number], cialo: [number, number] } | null}
   */
  funkcjaOd(k, zNazwa) {
    let j = k
    const async = this.t(j) === 'async'
    if (async) j++
    const slowo = zNazwa || this.t(j) === 'function'
    if (slowo && !zNazwa) j += this.z[j + 1]?.typ === 'nazwa' ? 2 : 1
    j = this.zaTypami(j)
    // `x => …`: parametr bez nawiasow.
    const bezNawiasow = !slowo && this.z[j]?.typ === 'nazwa' && this.t(j + 1) === '=>'
    const koniecParametrow = bezNawiasow ? j : this.t(j) === '(' ? this.pary.get(j) : undefined
    if (koniecParametrow === undefined) return null
    const cel = this.zaTypemZwracanym(koniecParametrow + 1, slowo ? '{' : '=>')
    if (cel === null) return null
    const poczatek = slowo ? cel : cel + 1
    if (!this.z[poczatek]) return null
    const koniec = this.t(poczatek) === '{' ? this.pary.get(poczatek) : this.koniecWyrazenia(poczatek)
    if (koniec === undefined) return null
    return { async, parametry: bezNawiasow ? [j, j] : [j + 1, koniecParametrow - 1], cialo: [poczatek, koniec] }
  }

  /**
   * Nazwy, ktore funkcja sama wprowadza: parametry, zmienne, parametry funkcji w srodku. Pola z `{ a, b }` nie wchodza,
   * bo ich nazwa jest czescia kontraktu danych.
   * @param {[number, number][]} zakresy
   * @returns {Set<string>}
   */
  wlasneNazwy(zakresy) {
    /** @type {Set<string>} */
    const nazwy = new Set()
    /** @param {number} od @param {number} doKonca */
    const lista = (od, doKonca) => {
      for (let k = od; k <= doKonca; k = (this.pary.get(k) ?? k) + 1) {
        const przed = k === od ? ',' : this.t(k - 1)
        if (this.z[k].typ === 'nazwa' && (przed === ',' || przed === '...') && (k === doKonca || [',', ':', '=', '?'].includes(this.t(k + 1)))) nazwy.add(this.z[k].t)
      }
    }
    const [parametry, cialo] = zakresy
    lista(...parametry)
    for (let k = cialo[0]; k <= cialo[1]; k++) {
      const t = this.t(k)
      if (DEKLARACJA.has(t) && this.t(k + 1) === '[') lista(k + 2, (this.pary.get(k + 1) ?? k) - 1)
      else if ((DEKLARACJA.has(t) || t === 'function') && this.z[k + 1]?.typ === 'nazwa') nazwy.add(this.z[k + 1].t)
      else if (t === 'catch' && this.t(k + 1) === '(') nazwy.add(this.t(k + 2))
      else if (t === '=>' && this.z[k - 1].typ === 'nazwa') nazwy.add(this.z[k - 1].t)
      else if (t === '(' || t === 'function') {
        const otwarcie = t === '(' ? k : k + 1
        const koniec = this.pary.get(otwarcie)
        if (koniec !== undefined && this.zaTypemZwracanym(koniec + 1, t === '(' ? '=>' : '{') !== null) lista(otwarcie + 1, koniec - 1)
      }
    }
    return nazwy
  }

  /**
   * @param {number} k
   * @param {boolean} wKlamrach najblizszy otwarty nawias to `{`
   * @returns {boolean} nazwa jest polem, kluczem albo atrybutem, a nie odwolaniem do zmiennej
   */
  czyPole(k, wKlamrach) {
    const przed = this.t(k - 1)
    const po = this.t(k + 1)
    if (przed === '.' || przed === '?.') return true
    if (wKlamrach && (przed === '{' || przed === ',') && [':', ',', '}'].includes(po)) return true
    // Atrybut JSX `adres={adres}`: nazwa atrybutu nalezy do komponentu.
    return po === '=' && !DEKLARACJA.has(przed) && (this.t(k + 2) === '{' || this.z[k + 2]?.typ === 'tekst')
  }

  /**
   * @param {string} nazwa
   * @param {NonNullable<ReturnType<CzytnikFunkcji['funkcjaOd']>>} f
   * @returns {string[]} zetony z wlasnymi nazwami zastapionymi numerem w kolejnosci wystapienia
   */
  postac(nazwa, f) {
    const wlasne = this.wlasneNazwy([f.parametry, f.cialo]).add(nazwa)
    /** @type {Map<string, string>} */
    const numery = new Map([[nazwa, '§f']])
    /** @type {string[]} */
    const wynik = [f.async ? 'async' : 'sync']
    /** @type {string[]} */
    const nawiasy = []
    for (const [od, doKonca] of [f.parametry, f.cialo]) {
      for (let k = od; k <= doKonca; k++) {
        const { t, typ } = this.z[k]
        if (typ === 'znak' && ZAMKNIECIE.has(t)) nawiasy.push(t)
        else if (typ === 'znak' && ZAMYKAJACE.has(t)) nawiasy.pop()
        // Przecinek przed zamknieciem i srednik zaleza od formatera, nie od tresci.
        if (typ === 'znak' && (t === ';' || (t === ',' && ZAMYKAJACE.has(this.t(k + 1))))) continue
        if (typ !== 'nazwa' || !wlasne.has(t) || this.czyPole(k, nawiasy.at(-1) === '{')) {
          wynik.push(t)
          continue
        }
        if (!numery.has(t)) numery.set(t, `§${numery.size}`)
        wynik.push(numery.get(t) ?? t)
      }
      wynik.push('§')
    }
    return wynik
  }

  /** @returns {FunkcjaKodu[]} */
  funkcje() {
    /** @type {FunkcjaKodu[]} */
    const wynik = []
    this.z.forEach((zeton, k) => {
      if (zeton.typ !== 'nazwa') return
      let nazwa = -1
      let poczatek = -1
      const slowo = zeton.t === 'function'
      if (slowo) {
        nazwa = this.t(k + 1) === '*' ? k + 2 : k + 1
        poczatek = nazwa + 1
        // `const f = function g(…)`: funkcje podaje deklaracja `const`.
        if (this.t(k - 1) === '=' || (this.t(k - 1) === 'async' && this.t(k - 2) === '=')) return
      } else if (DEKLARACJA.has(zeton.t)) {
        nazwa = k + 1
        poczatek = k + 2
        while (this.t(poczatek) !== '=' && poczatek < k + ZASIEG_TYPU && !POCZATEK_DEKLARACJI.has(this.t(poczatek))) poczatek = (this.pary.get(poczatek) ?? poczatek) + 1
        if (this.t(poczatek) !== '=') return
        poczatek++
      }
      if (this.z[nazwa]?.typ !== 'nazwa') return
      const f = this.funkcjaOd(poczatek, slowo)
      if (!f) return
      if (slowo) f.async = this.t(k - 1) === 'async'
      const postac = this.postac(this.z[nazwa].t, f)
      wynik.push({ nazwa: this.z[nazwa].t, linia: zeton.linia, koniec: this.z[f.cialo[1]].linia, odcisk: postac.join(' '), rozmiar: postac.length })
    })
    return wynik
  }
}

// Typ zmiennej miedzy nazwa a `=` (`const f: Handler<A> = …`) ma najwyzej tyle zetonow.
const ZASIEG_TYPU = 40

/**
 * @param {string} tekst zawartosc pliku
 * @returns {FunkcjaKodu[]} funkcje z nazwa, takze zagniezdzone, w kolejnosci w pliku
 */
export function funkcjeKodu(tekst) {
  return new CzytnikFunkcji(zetony(tekst)).funkcje()
}
