// Bramka polskich znakow: tekst interfejsu zapisany bez nich („Powod:”, „lacznie 5 pozycji”) w liniach dodanych w fazie.
// Stawia na pewnosc trafienia: slowo ze slownika (polskie-znaki-slownik.mjs) jako cale slowo w tekscie dla czlowieka. Sciezki,
// klucze, identyfikatory i nazwy polecen skryptu (`usun <adres>` w jego instrukcji) pomija. Tekst celowo bez znakow stoi w `.claude/projekt.json`, lista `polskieZnakiWyjatki`
// (dokladne teksty; trafienie podaje tekst do przepisania).

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { PROFIL } from '../stack/profil.mjs'
import { PLIK_USTAWIEN, ustawieniaProjektu } from '../stack/ustawienia-projektu.mjs'
import { pakietPliku } from './pakiety.mjs'
import { SLOWNIK } from './polskie-znaki-slownik.mjs'
import { tekstyKodu } from './teksty-kodu.mjs'

const KLUCZ_WYJATKOW = 'polskieZnakiWyjatki'
const PLIK_KODU = /\.(?:[cm]?[jt]s|[jt]sx)$/
const PLIK_BEZ_JSX = /\.[cm]?ts$/
const PLIK_TESTU_LUB_SEEDA = /(?:^|\/)(?:__tests__|__mocks__|tests?|fixtures|seeds?)\/|\.(?:test|spec)\.|(?:^|[/._-])seeds?[._-]/i
const ZRODLA = new RegExp(PROFIL.zrodla.frontend)

// Atrybuty JSX, ktorych wartosc czyta kod albo przegladarka, nie czlowiek.
const ATRYBUT_TECHNICZNY = /^(?:data-.*|aria-(?:describedby|labelledby|controls|owns|details|errormessage|activedescendant|flowto)|className|class|id|key|value|defaultValue|htmlFor|for|form|href|to|path|src|download|rel|type|role|style|testID|nativeID)$/
// `…` to miejsce wyrazenia w szablonie: „…-blad” jest identyfikatorem, „… lacznie” juz nie.
const IDENTYFIKATOR = /^(?:[a-z0-9_\-./:…]+|[A-Z0-9_…]+)$/
// Zapis techniczny bez odstepow: zapytanie w adresie, sciezka JSON bazy, wyrazenie regularne, trasa z `/*`, nazwa pliku.
const ZAPIS_TECHNICZNY = /^\S*(?:[=<>|^$\\]|\/\*)\S*$|^\S+\.[a-z0-9]{2,5}$/
// `id, powod, utworzonoDnia, profil(imie)` i `powod desc` — kolumny zapytania, nie zdanie.
const LISTA_KOLUMN = /^(?=.*(?:,|\w\())(?:[a-z0-9_*!…][\w\-.:!*…]*[,()]*)+$/
const KOLEJNOSC = /^[a-z0-9_.]+ (?:asc|desc)$/
const ADRES = /^(?:[./@~#]|[a-z][a-z0-9+.-]*:\/\/)\S*$/i
// Czlon zdania ze znakiem technicznym w srodku: „/blad”, „haslo.txt”, „?powod=x”.
const CZLON_TECHNICZNY = /^(?:[/.#@?&$\\-]|[^A-Z]*(?:[\w)][/_.:=@#\\-]\w|--))[^A-Z]*$/
const MAKS_CZLON = 100
const ENCJA_HTML = /&(?:[a-z]+|#\d+);/gi
// Miejsce na wartosc w tekscie tlumaczenia: „Powód: {powod}”, „{{powod}}”, „{data, date}”.
const MIEJSCE_WARTOSCI = /\{+\s*[\w.-]+\s*(?:,[^{}]*)?\}+/g
const OPAKOWANIE_CZLONU = /^["'„«([{*]+|["'”»)\]}*.,:;!?…]+$/g

// Skrypt uruchamiany z terminala czyta swoje argumenty; tylko w nim szukamy nazw polecen.
const SKRYPT_TERMINALA = /\bprocess\.argv\b|\bparseArgs\s*\(/
const NAZWA_POLECENIA = /(?:\bcase\s+|[!=]==?\s*)["'`]([a-z][\w-]*)["'`]/g
const LISTA_POLECEN = /\[([^[\]]*)\]\s*\.includes\(/g
// Slowo, po ktorym stoi nazwa polecenia: „Polecenie ponow czyta…”, „w trybie usun”.
const ZAPOWIEDZ_POLECENIA = /^(?:polece[nń]\p{L}*|komend\p{L}*|tryb\p{L}*|command|argument\p{L}*)$/iu
const W_CUDZYSLOWIE = /^["'`„«][^\s]*["'`”»][.,:;)]*$/

/** @typedef {import('./uruchom.mjs').WynikBramki} WynikBramki */
/** @typedef {import('./uruchom.mjs').Trafienie} Trafienie */
/** @typedef {import('./teksty-kodu.mjs').TekstKodu} TekstKodu */

/** @param {string} tekst */
const normalizuj = (tekst) => tekst.normalize('NFC').replace(/\s+/g, ' ').trim()

/** @param {TekstKodu} t @returns {boolean} tekst czyta czlowiek; tekst znacznika JSX zawsze, literal — gdy nie jest identyfikatorem */
function dlaCzlowieka({ calosc, rodzaj, atrybut }) {
  if (rodzaj === 'jsx') return true
  if (atrybut && ATRYBUT_TECHNICZNY.test(atrybut)) return false
  return ![IDENTYFIKATOR, ZAPIS_TECHNICZNY, KOLEJNOSC, ADRES].some((w) => w.test(calosc)) && !LISTA_KOLUMN.test(calosc.replace(/\s*([,()])\s*/g, '$1'))
}

/** @param {string} wzor @param {string} zapis @returns {string} poprawna pisownia z wielkoscia liter zapisu */
function zWielkosciaLiter(wzor, zapis) {
  if (zapis.length > 1 && zapis === zapis.toUpperCase()) return wzor.toUpperCase()
  return zapis[0] === zapis[0].toUpperCase() ? wzor[0].toUpperCase() + wzor.slice(1) : wzor
}

/**
 * Nazwy polecen skryptu: napisy, z ktorymi porownuje on swoj argument (`case "usun":`, `=== 'ponow'`, `['usun'].includes(`).
 * @param {string} kod @returns {Set<string>} puste dla pliku, ktory nie czyta argumentow z terminala
 */
export function nazwyPolecen(kod) {
  if (!SKRYPT_TERMINALA.test(kod)) return new Set()
  const zListy = [...kod.matchAll(LISTA_POLECEN)].flatMap((m) => [...m[1].matchAll(/["'`]([a-z][\w-]*)["'`]/g)].map((n) => n[1]))
  return new Set([...[...kod.matchAll(NAZWA_POLECENIA)].map((m) => m[1]), ...zListy])
}

/**
 * Czlon zdania stoi na miejscu nazwy polecenia: na poczatku wiersza instrukcji, za sciezka skryptu, za innym poleceniem, w cudzyslowie
 * albo po zapowiedzi „polecenie”. To samo slowo w srodku zdania („Nie udalo sie usun…”) jest zwyklym bledem.
 * @param {string[]} czlony @param {number} i @param {Set<string>} polecenia @returns {boolean}
 */
function miejscePolecenia(czlony, i, polecenia) {
  const poprzedni = i > 0 ? czlony[i - 1] : null
  if (poprzedni === null || W_CUDZYSLOWIE.test(czlony[i]) || /[|]/.test(czlony[i])) return true
  const goly = poprzedni.replace(OPAKOWANIE_CZLONU, '')
  return CZLON_TECHNICZNY.test(goly) || goly === '|' || polecenia.has(goly) || ZAPOWIEDZ_POLECENIA.test(goly)
}

/**
 * @param {string} tekst
 * @param {Set<string>} [polecenia] nazwy polecen skryptu, w ktorym stoi tekst
 * @returns {{ zapis: string, poprawnie: string }[]} slowa ze slownika bez polskich znakow, bez powtorzen
 */
export function slowaBezZnakow(tekst, polecenia = new Set()) {
  /** @type {Map<string, string>} */
  const wynik = new Map()
  let poprzednie = ''
  const czlony = tekst.replace(MIEJSCE_WARTOSCI, ' ').replace(ENCJA_HTML, ' ').trim().split(/\s+/)
  for (const [i, czlon] of czlony.entries()) {
    if (czlon.length > MAKS_CZLON || CZLON_TECHNICZNY.test(czlon.replace(OPAKOWANIE_CZLONU, ''))) {
      poprzednie = ''
      continue
    }
    for (const slowo of czlon.match(/[\p{L}\p{M}\p{N}_]+/gu) ?? []) {
      for (const zapis of [slowo, `${poprzednie} ${slowo}`]) {
        const wzor = SLOWNIK.get(zapis.toLowerCase())
        if (wzor && !(polecenia.has(zapis) && miejscePolecenia(czlony, i, polecenia))) wynik.set(zapis, zWielkosciaLiter(wzor, zapis))
      }
      poprzednie = slowo
    }
  }
  return [...wynik].map(([zapis, poprawnie]) => ({ zapis, poprawnie }))
}

/** @param {string} korzen @returns {{ wyjatki: Set<string>, powod: string | null }} nieczytelna lista = brak wyjatkow i powod */
function wyjatkiProjektu(korzen) {
  const { dane, blad } = ustawieniaProjektu(korzen)
  const lista = dane[KLUCZ_WYJATKOW] ?? []
  if (blad) return { wyjatki: new Set(), powod: blad }
  if (!Array.isArray(lista) || lista.some((t) => typeof t !== 'string')) {
    return { wyjatki: new Set(), powod: `${PLIK_USTAWIEN}: ${KLUCZ_WYJATKOW} — oczekiwana lista tekstów` }
  }
  return { wyjatki: new Set(lista.map(normalizuj)), powod: null }
}

/**
 * Plik zrodlowy wg wzorca profilu stacku: liczony od korzenia projektu albo od pakietu monorepo, w ktorym lezy plik.
 * @param {string} projekt
 * @param {string} plik
 * @returns {boolean}
 */
function zrodlowy(projekt, plik) {
  if (!PLIK_KODU.test(plik) || PLIK_TESTU_LUB_SEEDA.test(plik)) return false
  if (ZRODLA.test(plik)) return true
  const pakiet = pakietPliku(projekt, plik)
  return pakiet !== '.' && ZRODLA.test(plik.slice(pakiet.length + 1))
}

/**
 * @param {string} projekt
 * @param {import('./diff.mjs').ZmianyFazy} zmiany
 * @param {string} [korzen] katalog z plikiem ustawien projektu (pakiet monorepo go nie ma)
 * @returns {WynikBramki}
 */
export function bramkaPolskieZnaki(projekt, zmiany, korzen = projekt) {
  const pliki = zmiany.pliki.filter((p) => zrodlowy(projekt, p) && existsSync(join(projekt, p)))
  if (!pliki.length) return { status: 'pominieta', sekundy: null, trafienia: [], powod: 'faza bez zmienionych plików źródłowych' }
  const { wyjatki, powod } = wyjatkiProjektu(korzen)
  /** @type {Trafienie[]} */
  const trafienia = []
  for (const plik of pliki) {
    const linieFazy = new Set(zmiany.dodaneLinie[plik] ?? [])
    const kod = readFileSync(join(projekt, plik), 'utf8')
    const polecenia = nazwyPolecen(kod)
    for (const t of tekstyKodu(kod, !PLIK_BEZ_JSX.test(plik))) {
      const tekst = normalizuj(t.tekst)
      if (!linieFazy.has(t.linia) || !dlaCzlowieka(t) || wyjatki.has(tekst)) continue
      for (const { zapis, poprawnie } of slowaBezZnakow(tekst, polecenia)) {
        trafienia.push({ plik, linia: t.linia, regula: 'polskie-znaki', opis: `„${zapis}” bez polskich znaków, poprawnie „${poprawnie}”; dokładny tekst: „${tekst}”` })
      }
    }
  }
  return { status: trafienia.length ? 'porazka' : 'ok', sekundy: null, trafienia, ...(powod ? { powod } : {}) }
}
