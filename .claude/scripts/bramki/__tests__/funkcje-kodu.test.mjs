// Czytnik funkcji dla bramki kopie: ktore zapisy daja ten sam odcisk, a ktore musza sie roznic (falszywy alarm kosztuje wiecej
// niz przeoczenie), i czy pomylka na trudnym kodzie nie gubi reszty pliku.

import test from 'node:test'
import assert from 'node:assert/strict'

import { funkcjeKodu } from '../funkcje-kodu.mjs'

/** @param {string} kod @returns {string} odcisk pierwszej funkcji */
const odcisk = (kod) => funkcjeKodu(kod)[0].odcisk

const SCHOWEK = `async function skopiuj(tekst: string): Promise<boolean> {
  if (!('clipboard' in navigator)) return false
  try {
    await navigator.clipboard.writeText(tekst)
    return true
  } catch (blad) {
    if (blad instanceof TypeError) return false
    throw blad
  }
}
`

test('ta sama tresc: inna nazwa funkcji, parametru i zmiennej, komentarze, formatowanie i zapis strzalkowy', () => {
  const strzalka = `/** Kopiuje adres. */
export const doSchowka = async (adres: string) => {
  // starsze przegladarki
  if (!('clipboard' in navigator)) return false;
  try { await navigator.clipboard.writeText(adres,); return true; }
  catch (e) { if (e instanceof TypeError) return false; throw e; }
};
`
  assert.equal(odcisk(strzalka), odcisk(SCHOWEK))
})

test('jeden wynik zapisany trzema sposobami: blok z return, nawiasy, samo wyrazenie', () => {
  const wzor = odcisk('const a = (x: string) => x.trim()')
  for (const kod of ['const b = (y: string) => (y.trim())', 'function c(z: string): string {\n  return z.trim()\n}', 'function d(z: string) { return (z.trim()); }']) assert.equal(odcisk(kod), wzor, kod)
  assert.notEqual(odcisk('function e(z: string) { return z.trim() || pusty() }'), wzor)
})

for (const [opis, a, b] of [
  ['inny tekst', "const f = (x) => log('a', x)", "const f = (x) => log('b', x)"],
  ['inna liczba', 'const f = (x) => x * 10', 'const f = (x) => x * 100'],
  ['inna zmienna spoza funkcji', 'const f = (x) => LIMIT_A > x', 'const f = (x) => LIMIT_B > x'],
  ['inny typ parametru', 'const f = (x: Projekt) => x.id', 'const f = (x: Konto) => x.id'],
  ['zamienione parametry', 'const f = (a, b) => a - b', 'const f = (a, b) => b - a'],
  ['async', 'const f = async (x) => x.id', 'const f = (x) => x.id'],
  ['inne pole ze skrotu { a }', 'const f = (nazwa) => zapisz({ nazwa })', 'const f = (opis) => zapisz({ opis })'],
  ['inny klucz obiektu', 'const f = (x) => ({ nazwa: x })', 'const f = (x) => ({ opis: x })'],
  ['inny atrybut JSX', 'const F = (adres) => <Pole adres={adres} />', 'const F = (tekst) => <Pole tekst={tekst} />'],
  ['inny regex', 'const f = (x) => x.replace(/a+/g, "")', 'const f = (x) => x.replace(/b+/g, "")'],
  ['tekst JSX rowny nazwie komponentu', 'const Kontakt = () => <h1 id="a">Kontakt</h1>', 'const Regulamin = () => <h1 id="a">Regulamin</h1>'],
  ['adres w tekscie JSX', 'const f = () => <a>https://a.pl/x</a>', 'const f = () => <a>https://b.pl/x</a>'],
  ['tekst JSX z apostrofem', "const f = () => <p>Don't stop</p>", "const f = () => <p>Don't go</p>"],
  ['typ zwracany strzalki w srodku', 'const f = (l) => l.map((w): Projekt => new Projekt(w.id))', 'const f = (l) => l.map((w): Konto => new Konto(w.id))'],
  ['argument w `a ? b(ARG) : () => c`', 'const f = (x) => x ? wykonaj(TRYB_A, 1) : () => 1', 'const f = (x) => x ? wykonaj(TRYB_B, 1) : () => 1'],
  ['parametr typu w srodku listy', 'const f = (x: Wynik<string, Projekt, Error>) => x.id', 'const f = (x: Wynik<string, Konto, Error>) => x.id'],
  ['.catch z inna obsluga', 'const f = (x) => x.catch(zglosBlad)', 'const f = (x) => x.catch(pominBlad)'],
  ['ta sama nazwa w dwoch zakresach', 'const f = (x) => { zapisz(adres); return x.map((adres) => adres.id) }', 'const f = (x) => { zapisz(konto); return x.map((konto) => konto.id) }'],
  ['zmienna spoza funkcji w atrybucie JSX', 'const f = () => { const dane = 1; return <Pole dane={dane} x={1} /> }', 'const f = () => { const inne = 1; return <Pole dane={dane} x={1} /> }'],
  ['inna czesc szablonu', 'const f = (x) => `a${x}b`', 'const f = (x) => `a${x}c`'],
]) {
  test(`rozna tresc: ${opis}`, () => assert.notEqual(odcisk(a), odcisk(b)))
}

test('ta sama tresc: inne nazwy zmiennych w JSX, w petli i w funkcji w srodku', () => {
  const kod = (/** @type {string} */ a, /** @type {string} */ b) => `function Lista({ dane }) { const [${a}, ustaw] = useState(0); for (const ${b} of dane) log(${b}); return <ul onClick={() => ustaw(1)}>{${a}}{dane.map((${b}) => <li key={${b}.id}>{${b}.opis}</li>)}</ul> }`
  assert.equal(odcisk(kod('stan', 'x')), odcisk(kod('wartosc', 'element')))
})

test('uzywa: skad pochodza nazwy spoza funkcji (import, stala, pomocnik), bez nazw globalnych i wlasnych', () => {
  const kod = `import domyslny, { a as b, type T } from './m'
import * as N from 'n'
const LIMIT: Record<string, number> = { x: 10 }
function pomoc(z) { return z }
const f = (x: T) => { const y = b(x, LIMIT); return N.g(domyslny(pomoc(y)), window) }
`
  assert.deepEqual([...funkcjeKodu(kod)[1].uzywa].sort(([m], [n]) => (m < n ? -1 : 1)), [
    ['LIMIT', { tresc: ': Record < string , number > = { x : 10 }' }], ['N', { zrodlo: 'n', nazwa: '*' }], ['T', { zrodlo: './m', nazwa: 'T' }],
    ['b', { zrodlo: './m', nazwa: 'a' }], ['domyslny', { zrodlo: './m', nazwa: 'default' }], ['pomoc', { tresc: 'sync §1 § §1 §' }],
  ])
})

test('zakres linii: wyrazenie bez srednika, szablon na kilka linii, typ zwracany z obiektem, przeciazenie bez ciala', () => {
  const kod = `const a = (x) =>
  x.lista
    .map((y) => y.id)
const b = (x) => \`pierwsza \${x}
druga\`
function c(x: string): void
function c(x: string | number): { id: string } {
  return { id: String(x) }
}
export default async function* d<T extends { id: string }>(x: T): AsyncGenerator<{ y: T }> { yield { y: x } }
const nieFunkcja = [1, 2].map((x) => x)
`
  assert.deepEqual(funkcjeKodu(kod).map((f) => [f.nazwa, f.linia, f.koniec]), [['a', 1, 3], ['b', 4, 5], ['c', 7, 9], ['d', 10, 10]])
})

test('apostrof w tekscie JSX, regex z klamra i adres w tekscie nie gubia nastepnych funkcji', () => {
  const kod = `function A() {
  return <p>Don't stop <a href="https://x.pl">https://x.pl</a></p>
}
const b = (x) => x.replace(/[{(]/g, '{')
function c() { return 1 }
`
  assert.deepEqual(funkcjeKodu(kod).map((f) => f.nazwa), ['A', 'b', 'c'])
})

test('zOtoczenia: funkcja czyta parametr, wzorzec albo zmienna otaczajacej funkcji; import i wlasne nazwy sie nie licza', () => {
  const kod = `import { log } from './log'
function Okno({ onZamknij }: { onZamknij: () => void }, tytul: string) {
  const [stan, setStan] = useState(0)
  const zParametru = () => onZamknij()
  const zeStanu = () => setStan(1)
  const zTytulu = () => log({ tytul })
  const samodzielna = (e: Event) => { const stan = e.type; log(stan) }
}
`
  assert.deepEqual(funkcjeKodu(kod).map((f) => [f.nazwa, f.zOtoczenia]), [['Okno', false], ['zParametru', true], ['zeStanu', true], ['zTytulu', true], ['samodzielna', false]])
})
