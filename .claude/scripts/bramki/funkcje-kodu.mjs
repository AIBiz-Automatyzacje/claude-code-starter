// Nazwane funkcje z kodu JS/TS/JSX w postaci do porownania (bramka kopie): te same kroki daja ten sam odcisk, takze gdy kopia
// ma inna nazwe funkcji, parametru albo zmiennej, inne komentarze, lamanie linii i zapis (`function` albo `const … = () =>`).
// Wlasny czytnik zamiast parsera: bramka biegnie w projekcie bez gwarancji parsera o znanym API (jak teksty-kodu.mjs).
// Pomylka czytnika gubi najwyzej funkcje jednego pliku, nie wywraca bramki. W razie watpliwosci nazwa zostaje bez zmian:
// lepiej przeoczyc kopie, niz zglosic dwie rozne funkcje.

import { koniecRegexu, koniecStringu, regexMozliwy } from '../ogrod/leksyka.mjs'
import { tekstyJsx } from './tekst-jsx.mjs'

const NAZWA = /[\p{L}\p{M}\p{N}_$#]+/uy
const LICZBA = /^\d/
const OPERATOR = /=>|\?\.|\.\.\.|[=!]==?|&&|\|\||\?\?|[<>]=|[+\-*/%]=|\+\+|--/y
const ZAMKNIECIE = new Map([['(', ')'], ['[', ']'], ['{', '}']])
const ZAMYKAJACE = new Set(ZAMKNIECIE.values())
const DEKLARACJA = new Set(['const', 'let', 'var'])
// `if (x) {` wyglada jak funkcja bez nazwy, ale nie wprowadza `x`.
const WARUNEK = new Set(['if', 'while', 'switch', 'with'])
// Slowo, ktore zaczyna nastepna deklaracje: sygnatura przeciazenia (`function f(x: string): void`) nie ma ciala.
const POCZATEK_DEKLARACJI = new Set(['function', 'export', 'const', 'let', 'var', 'class', 'import', 'type', 'interface', ';'])
// Nowa linia konczy wyrazenie bez srednika, chyba ze jedna z sasiednich czesci laczy je w calosc.
const LACZY_W_PRZOD = new Set(['=>', '=', '(', '[', '{', ',', '.', '?.', '?', ':', '&&', '||', '??', '+', '-', '*', '/', '%', '<', '===', '!==', '==', '!=', '<=', '>=', '|', '&', '!', '...', 'await', 'new', 'typeof', 'in', 'of', 'instanceof', 'as', 'satisfies'])
const LACZY_W_TYL = new Set(['.', '?.', '?', ':', '&&', '||', '??', '+', '-', '*', '/', '%', '<', '>', '===', '!==', '==', '!=', '<=', '>=', '|', '&', '=>', 'in', 'of', 'instanceof', 'as', 'satisfies'])
// Typ zmiennej miedzy nazwa a `=` (`const f: Handler<A> = …`) ma najwyzej tyle zetonow.
const ZASIEG_TYPU = 40
// Slowa, po ktorych zaczyna sie wyrazenie: `return (x) => …` to funkcja, `wykonaj(x)` to wywolanie; `return 'x'` to tekst,
// a apostrof po kazdym innym slowie (`Don't`) nalezy do tresci JSX.
const PRZED_WYRAZENIEM = new Set(['return', 'case', 'default', 'else', 'do', 'yield', 'await', 'async', 'typeof', 'in', 'of', 'from', 'import', 'throw', 'void', 'new', 'extends', 'as'])
// Co stoi przed parametrem w `x => …`; po kazdym innym znaku nazwa przed `=>` jest koncem typu zwracanego.
const PRZED_PARAMETREM = new Set(['(', ',', '=', '=>', '?', ':', '[', '{', '&&', '||', '??', 'async', 'return', 'default'])
const DEKLARACJA_TYPU = new Set(['type', 'interface', 'class', 'enum'])

/** @typedef {{ t: string, typ: 'nazwa' | 'tekst' | 'znak', linia: number, ostatnia: number }} Zeton linia i ostatnia: pierwsza i ostatnia linia (szablon ma ich wiele) */
/** @typedef {import('./pochodzenie-nazw.mjs').Pochodzenie} Pochodzenie */
/** @typedef {{ nazwa: string, linia: number, koniec: number, odcisk: string, rozmiar: number, zOtoczenia: boolean, uzywa: Map<string, Pochodzenie> }} FunkcjaKodu
 *   rozmiar: liczba zetonow parametrow i ciala; zOtoczenia: czyta zmienna funkcji, w ktorej stoi, wiec nie da sie jej po prostu przeniesc;
 *   uzywa: nazwy z importow i deklaracji pliku */
/** @typedef {{ nazwa: string, od: number, doKonca: number }} Deklaracja nazwa wprowadzona przez funkcje i zakres zetonow, w ktorym obowiazuje */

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
    const ostatnia = linia + t.split('\n').length - 1
    wynik.push({ t, typ, linia, ostatnia })
    linia = ostatnia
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
    // `https://` w tresci JSX to adres, a nie komentarz do konca linii.
    if (znak === '/' && (tekst[i + 1] === '*' || (tekst[i + 1] === '/' && !/[a-z]:$/.test(tekst.slice(Math.max(0, i - 2), i))))) {
      const blok = tekst[i + 1] === '*'
      const zamkniecie = tekst.indexOf(blok ? '*/' : '\n', i + 2)
      const koniec = zamkniecie === -1 ? tekst.length : zamkniecie + (blok ? 2 : 0)
      linia += tekst.slice(i, koniec).split('\n').length - 1
      i = koniec
    } else if (znak === '\'' && wynik.at(-1)?.typ === 'nazwa' && !/\s/.test(tekst[i - 1]) && !PRZED_WYRAZENIEM.has(wynik.at(-1)?.t ?? '')) dodaj(i + 1, 'znak')
    else if (znak === '\'' || znak === '"') {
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
    this.jsx = tekstyJsx(z, this.pary)
    /** @type {Map<number, Set<string>>} klamra bloku -> nazwy, ktore wprowadza (bufor nazwyBloku) */
    this.nazwyBlokow = new Map()
    /** @type {Map<number, [number, number]>} klamra ciala -> zakres parametrow funkcji */
    this.parametryCial = new Map()
    for (const [od, koniec] of this.pary) {
      if (this.t(od) !== '(' || WARUNEK.has(this.t(od - 1))) continue
      const strzalka = this.zaTypemZwracanym(koniec + 1, '=>')
      const cialo = strzalka === null ? this.zaTypemZwracanym(koniec + 1, '{') : strzalka + 1
      if (cialo !== null && this.t(cialo) === '{') this.parametryCial.set(cialo, [od + 1, koniec - 1])
    }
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
      if (this.z[k + 1].linia > this.z[k].ostatnia && !LACZY_W_PRZOD.has(this.t(k)) && !LACZY_W_TYL.has(nastepny)) return k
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
   * Nazwy z listy parametrow albo z `const [a, b]`. Pola z `{ a, b }` nie wchodza, bo ich nazwa jest czescia kontraktu danych.
   * @param {number} od
   * @param {number} doKonca
   * @returns {string[]}
   */
  nazwyListy(od, doKonca) {
    /** @type {string[]} */
    const nazwy = []
    for (let k = od; k <= doKonca;) {
      const przed = k === od ? ',' : this.t(k - 1)
      if (this.z[k].typ === 'nazwa' && (przed === ',' || przed === '...') && (k === doKonca || [',', ':', '=', '?'].includes(this.t(k + 1)))) nazwy.push(this.z[k].t)
      // Typy w `<…>` (`x: Wynik<A, B>`) maja przecinki, ktore nie dziela parametrow.
      const zaTypami = this.zaTypami(k)
      k = zaTypami === k ? (this.pary.get(k) ?? k) + 1 : zaTypami
    }
    return nazwy
  }

  /** @param {number} od pierwszy zeton ciala funkcji albo petli @returns {number} ostatni */
  koniecCiala(od) {
    return this.t(od) === '{' ? this.pary.get(od) ?? od : this.koniecWyrazenia(od)
  }

  /**
   * @param {number} k indeks `(`
   * @returns {number | null} indeks `=>`, gdy nawias to parametry funkcji strzalkowej, a nie wywolanie ani czesc `a ? (b) : c`
   */
  strzalkaPo(k) {
    const przed = this.z[k - 1]
    const koniec = this.pary.get(k)
    if (koniec === undefined || (przed?.typ === 'nazwa' && !PRZED_WYRAZENIEM.has(przed.t)) || [')', ']'].includes(this.t(k - 1))) return null
    if (this.t(k - 1) === '?' && this.t(koniec + 1) === ':') return null
    return this.zaTypemZwracanym(koniec + 1, '=>')
  }

  /**
   * Nazwy, ktore funkcja sama wprowadza: ona sama, parametry, zmienne, parametry funkcji w srodku.
   * @param {string} nazwa
   * @param {{ parametry: [number, number], cialo: [number, number] }} f
   * @returns {Deklaracja[]}
   */
  deklaracje(nazwa, { parametry, cialo }) {
    /** @type {Deklaracja[]} */
    const wynik = []
    /** @param {string[]} nazwy @param {number} od @param {number} doKonca */
    const dodaj = (nazwy, od, doKonca) => { for (const n of nazwy) wynik.push({ nazwa: n, od, doKonca }) }
    dodaj([nazwa, ...this.nazwyListy(...parametry)], parametry[0], cialo[1])
    /** @type {[number, number][]} bloki `{…}` otwarte w biezacym miejscu */
    const bloki = [cialo]
    for (let k = cialo[0]; k <= cialo[1]; k++) {
      while (bloki.length > 1 && bloki[bloki.length - 1][1] < k) bloki.pop()
      if (this.jsx.teksty.has(k)) continue
      const t = this.t(k)
      const koniecPary = this.pary.get(k)
      if (t === '{' && koniecPary !== undefined) bloki.push([k, koniecPary])
      if (DEKLARACJA.has(t)) {
        const petla = this.t(k - 1) === '(' ? this.pary.get(k - 1) : undefined
        const [od, doKonca] = petla === undefined ? bloki[bloki.length - 1] : [k, this.koniecCiala(petla + 1)]
        dodaj(this.t(k + 1) === '[' ? this.nazwyListy(k + 2, (this.pary.get(k + 1) ?? k) - 1) : this.z[k + 1]?.typ === 'nazwa' ? [this.z[k + 1].t] : [], od, doKonca)
      } else if (t === 'function') {
        let j = this.t(k + 1) === '*' ? k + 2 : k + 1
        if (this.z[j]?.typ === 'nazwa') dodaj([this.z[j++].t], ...bloki[bloki.length - 1])
        j = this.zaTypami(j)
        const koniec = this.pary.get(j)
        const klamra = koniec === undefined ? null : this.zaTypemZwracanym(koniec + 1, '{')
        if (koniec !== undefined && klamra !== null) dodaj(this.nazwyListy(j + 1, koniec - 1), j, this.koniecCiala(klamra))
      } else if (t === 'catch' && this.t(k - 1) !== '.' && this.t(k + 1) === '(') {
        dodaj([this.t(k + 2)], k, this.koniecCiala((this.pary.get(k + 1) ?? k) + 1))
      } else if (t === '=>' && this.z[k - 1].typ === 'nazwa' && PRZED_PARAMETREM.has(this.t(k - 2)) && !(this.t(k - 2) === ':' && this.t(k - 3) === ')')) {
        dodaj([this.z[k - 1].t], k - 1, this.koniecCiala(k + 1))
      } else if (t === '(') {
        const strzalka = this.strzalkaPo(k)
        if (strzalka !== null) dodaj(this.nazwyListy(k + 1, (koniecPary ?? k) - 1), k, this.koniecCiala(strzalka + 1))
      }
    }
    return wynik
  }

  /**
   * Nazwy z wzorcow `{ a, b: c }` i `[a, b]` w parametrach albo po `const`.
   * @param {number} od
   * @param {number} doKonca
   * @returns {string[]}
   */
  nazwyWzorcow(od, doKonca) {
    /** @type {string[]} */
    const nazwy = []
    for (let k = od; k <= doKonca; k = (this.pary.get(k) ?? k) + 1) {
      const koniec = this.pary.get(k)
      if (koniec === undefined || this.t(k) === '(' || (k !== od && this.t(k - 1) !== ',')) continue
      for (let j = k + 1; j < koniec; j++) if (this.z[j].typ === 'nazwa' && this.t(j + 1) !== ':') nazwy.push(this.z[j].t)
    }
    return nazwy
  }

  /** @param {number} klamra `{` bloku @returns {Set<string>} zmienne, funkcje i parametry wprowadzone w tym bloku, bez blokow w srodku */
  nazwyBloku(klamra) {
    const gotowe = this.nazwyBlokow.get(klamra)
    if (gotowe) return gotowe
    const parametry = this.parametryCial.get(klamra)
    /** @type {Set<string>} */
    const nazwy = new Set(parametry ? this.nazwyListy(...parametry) : [])
    if (parametry) for (const n of this.nazwyWzorcow(...parametry)) nazwy.add(n)
    const koniec = this.pary.get(klamra) ?? klamra
    for (let k = klamra + 1; k < koniec; k = (this.pary.get(k) ?? k) + 1) {
      if (!DEKLARACJA.has(this.t(k)) && this.t(k) !== 'function') continue
      if (this.z[k + 1]?.typ === 'nazwa') nazwy.add(this.z[k + 1].t)
      else for (const n of this.nazwyWzorcow(k + 1, k + 1)) nazwy.add(n)
    }
    this.nazwyBlokow.set(klamra, nazwy)
    return nazwy
  }

  /**
   * @param {number} k indeks deklaracji funkcji
   * @param {Set<string>} wolne nazwy, ktorych funkcja uzywa, a ich nie wprowadza
   * @returns {boolean}
   */
  czytaOtoczenie(k, wolne) {
    for (const [od, koniec] of this.pary) {
      if (od > k || koniec < k || this.t(od) !== '{') continue
      const blok = this.nazwyBloku(od)
      for (const nazwa of wolne) if (blok.has(nazwa)) return true
    }
    return false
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
   * `{ return x }`, `(x)` i `x` to ten sam wynik zapisany trzema sposobami.
   * @param {[number, number]} cialo
   * @returns {[number, number]}
   */
  rdzenCiala([od, doKonca]) {
    let [a, b] = [od, doKonca]
    if (this.t(a) === '{' && this.t(a + 1) === 'return') {
      const srednik = this.t(b - 1) === ';' ? 1 : 0
      if (a + 2 < b - srednik && this.koniecWyrazenia(a + 2) === b - 1 - srednik) [a, b] = [a + 2, b - 1 - srednik]
    }
    while (this.t(a) === '(' && this.pary.get(a) === b && b - a > 1) [a, b] = [a + 1, b - 1]
    return [a, b]
  }

  /**
   * @param {string} nazwa
   * @param {NonNullable<ReturnType<CzytnikFunkcji['funkcjaOd']>>} f
   * @returns {{ postac: string[], wolne: Set<string> }} zetony z wlasnymi nazwami zastapionymi numerem deklaracji w kolejnosci uzycia;
   *   wolne: nazwy spoza funkcji
   */
  postac(nazwa, f) {
    /** @type {Map<string, Deklaracja[]>} */
    const wlasne = new Map()
    for (const d of this.deklaracje(nazwa, f)) wlasne.set(d.nazwa, [...wlasne.get(d.nazwa) ?? [], d])
    /** @type {Map<Deklaracja | undefined, string>} */
    const numery = new Map([[wlasne.get(nazwa)?.[0], '§f']])
    // Ta sama nazwa w dwoch zakresach to dwie zmienne: obowiazuje deklaracja o najmniejszym zakresie, przy rownych pozniejsza.
    const deklaracjaDla = (/** @type {string} */ t, /** @type {number} */ k) => (wlasne.get(t) ?? [])
      .filter((d) => d.od <= k && k <= d.doKonca)
      .reduce((/** @type {Deklaracja | undefined} */ m, d) => (m && m.doKonca - m.od < d.doKonca - d.od ? m : d), undefined)
    /** @type {Set<string>} */
    const wolne = new Set()
    /** @type {string[]} */
    const wynik = [f.async ? 'async' : 'sync']
    /** @type {string[]} */
    const nawiasy = []
    for (const [od, doKonca] of [f.parametry, this.rdzenCiala(f.cialo)]) {
      for (let k = od; k <= doKonca; k++) {
        const { t, typ } = this.z[k]
        if (this.jsx.teksty.has(k)) {
          wynik.push(t)
          continue
        }
        if (typ === 'znak' && ZAMKNIECIE.has(t)) nawiasy.push(this.jsx.wyrazenia.has(k) ? '' : t)
        else if (typ === 'znak' && ZAMYKAJACE.has(t)) nawiasy.pop()
        // Przecinek przed zamknieciem i srednik zaleza od formatera, nie od tresci.
        if (typ === 'znak' && (t === ';' || (t === ',' && ZAMYKAJACE.has(this.t(k + 1))))) continue
        const pole = this.czyPole(k, nawiasy.at(-1) === '{')
        const deklaracja = typ === 'nazwa' ? deklaracjaDla(t, k) : undefined
        // `{ adres }` to jednoczesnie nazwa pola i odwolanie do zmiennej.
        const skrot = pole && !['.', '?.'].includes(this.t(k - 1)) && [',', '}'].includes(this.t(k + 1))
        if (typ === 'nazwa' && !deklaracja && (!pole || skrot)) wolne.add(t)
        if (!deklaracja || (pole && !skrot)) {
          wynik.push(t)
          continue
        }
        if (!numery.has(deklaracja)) numery.set(deklaracja, `§${numery.size}`)
        wynik.push(`${skrot ? `${t}:` : ''}${numery.get(deklaracja)}`)
      }
      wynik.push('§')
    }
    for (const n of this.nazwyWzorcow(...f.parametry)) wolne.delete(n)
    return { postac: wynik, wolne }
  }

  /** @param {number} nazwa indeks nazwy po `const` albo `type` @returns {number | null} indeks za `=`, z pominieciem typu zmiennej */
  poRownosci(nazwa) {
    let k = (this.pary.get(nazwa) ?? nazwa) + 1
    while (this.t(k) !== '=' && k < nazwa + ZASIEG_TYPU && !POCZATEK_DEKLARACJI.has(this.t(k))) k = (this.pary.get(k) ?? k) + 1
    return this.t(k) === '=' ? k + 1 : null
  }

  /** @param {number} od @param {number} doKonca @returns {string} */
  tresc(od, doKonca) {
    return this.z.slice(od, doKonca + 1).map((x) => x.t).join(' ')
  }

  /**
   * Importy i deklaracje na poziomie pliku.
   * @param {Map<number, string>} odciski indeks deklaracji funkcji -> odcisk: pomocnik zapisany inaczej to nadal ten sam pomocnik
   * @returns {Map<string, Pochodzenie>}
   */
  nazwyPliku(odciski) {
    /** @type {Map<string, Pochodzenie>} */
    const nazwy = new Map()
    for (let k = 0; k < this.z.length; k = (this.pary.get(k) ?? k) + 1) {
      const t = this.t(k)
      const odcisk = odciski.get(k)
      if (odcisk !== undefined) nazwy.set(this.t(k + 1) === '*' ? this.t(k + 2) : this.t(k + 1), { tresc: odcisk })
      else if (t === 'import' && !['(', '.'].includes(this.t(k + 1))) this.czytajImport(k, nazwy)
      else if (DEKLARACJA.has(t)) {
        const wartosc = this.poRownosci(k + 1)
        const tresc = this.tresc(k + 2, wartosc === null ? k + 2 : this.koniecWyrazenia(wartosc))
        for (const n of this.pary.has(k + 1) ? this.nazwyWzorcow(k + 1, k + 1) : [this.t(k + 1)]) nazwy.set(n, { tresc })
      } else if (DEKLARACJA_TYPU.has(t) && this.z[k + 1]?.typ === 'nazwa') {
        let klamra = k + 2
        while (klamra < k + ZASIEG_TYPU && this.t(klamra) !== '{') klamra++
        const wartosc = t === 'type' ? this.poRownosci(k + 1) : null
        nazwy.set(this.t(k + 1), { tresc: this.tresc(k + 2, wartosc === null ? this.pary.get(klamra) ?? klamra : this.koniecWyrazenia(wartosc)) })
      }
    }
    return nazwy
  }

  /** @param {number} k indeks `import` @param {Map<string, Pochodzenie>} nazwy */
  czytajImport(k, nazwy) {
    let j = k + 1
    while (this.z[j] && this.z[j].typ !== 'tekst') j++
    if (!this.z[j]) return
    const zrodlo = this.z[j].t.slice(1, -1)
    for (let i = k + 1; i < j; i++) {
      if (this.z[i].typ !== 'nazwa' || this.t(i + 1) === 'as' || (['type', 'from', 'as'].includes(this.t(i)) && this.t(i - 1) !== 'as')) continue
      const wKlamrach = ['{', ','].includes(this.t(i - 1)) || this.t(i - 1) === 'type'
      const nazwa = this.t(i - 1) === 'as' ? this.t(i - 2) : wKlamrach && this.t(i + 1) !== 'from' ? this.t(i) : 'default'
      nazwy.set(this.t(i), { zrodlo, nazwa })
    }
  }

  /** @returns {FunkcjaKodu[]} */
  funkcje() {
    /** @type {Set<string>[]} nazwy spoza funkcji, w kolejnosci wyniku */
    const wolneFunkcji = []
    /** @type {Map<number, string>} */
    const odciski = new Map()
    /** @type {FunkcjaKodu[]} */
    const wynik = []
    // `const f = function g(…)` to jedna funkcja, pod nazwa z deklaracji `const`.
    const ciala = new Set()
    this.z.forEach((zeton, k) => {
      if (zeton.typ !== 'nazwa') return
      let nazwa = -1
      let poczatek = -1
      const slowo = zeton.t === 'function'
      if (slowo) {
        nazwa = this.t(k + 1) === '*' ? k + 2 : k + 1
        poczatek = nazwa + 1
      } else if (DEKLARACJA.has(zeton.t)) {
        nazwa = k + 1
        poczatek = this.poRownosci(nazwa) ?? -1
      }
      if (this.z[nazwa]?.typ !== 'nazwa' || poczatek < 0) return
      const f = this.funkcjaOd(poczatek, slowo)
      if (!f || ciala.has(f.cialo[0])) return
      ciala.add(f.cialo[0])
      if (slowo) f.async = this.t(k - 1) === 'async'
      const { postac, wolne } = this.postac(this.z[nazwa].t, f)
      wolneFunkcji.push(wolne)
      wynik.push({
        nazwa: this.z[nazwa].t, linia: zeton.linia, koniec: this.z[f.cialo[1]].ostatnia,
        odcisk: postac.join(' '), rozmiar: postac.length, zOtoczenia: this.czytaOtoczenie(k, wolne), uzywa: new Map(),
      })
      odciski.set(k, postac.join(' '))
    })
    const nazwyPliku = this.nazwyPliku(odciski)
    wynik.forEach((f, i) => {
      for (const n of wolneFunkcji[i]) {
        const pochodzenie = nazwyPliku.get(n)
        if (pochodzenie) f.uzywa.set(n, pochodzenie)
      }
    })
    return wynik
  }
}

/**
 * @param {string} tekst zawartosc pliku
 * @returns {FunkcjaKodu[]} funkcje z nazwa, takze zagniezdzone, w kolejnosci w pliku
 */
export function funkcjeKodu(tekst) {
  return new CzytnikFunkcji(zetony(tekst)).funkcje()
}
