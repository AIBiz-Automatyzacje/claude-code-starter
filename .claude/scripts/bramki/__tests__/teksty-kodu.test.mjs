// Czytnik tekstow z kodu: literaly i tekst znacznikow JSX z numerem linii. Wzorzec oczekiwanych wartosci: parser TypeScriptu
// (porownanie na pieciu projektach, 73 tys. tekstow, robione przy pisaniu czytnika); tu male przypadki, ktore go psuja.

import test from 'node:test'
import assert from 'node:assert/strict'

import { tekstyKodu } from '../teksty-kodu.mjs'

/** @param {string} kod @param {boolean} [jsx] */
const pary = (kod, jsx = true) => tekstyKodu(kod, jsx).map((t) => [t.linia, t.rodzaj, t.tekst])

test('JSX: tekst znacznika, atrybut, wyrazenie w atrybucie i w tresci, z numerami linii', () => {
  const kod = [
    'export const A = () => (',
    '  // komentarz przed elementem: Powod',
    '  <Pole placeholder="Podaj nazwę" opis={\'Opis pola\'} {...reszta}>',
    '    Pierwsza linia',
    '    druga {ile > 3 ? <b>wiele</b> : \'mało\'} po',
    '  </Pole>',
    ')',
  ].join('\n')
  assert.deepEqual(pary(kod), [
    [3, 'literal', 'Podaj nazwę'], [3, 'literal', 'Opis pola'], [4, 'jsx', 'Pierwsza linia'], [5, 'jsx', 'druga'],
    [5, 'jsx', 'wiele'], [5, 'literal', 'mało'], [5, 'jsx', 'po'],
  ])
  assert.deepEqual(tekstyKodu(kod, true).slice(0, 3).map((t) => t.atrybut), ['placeholder', 'opis', null])
})

test('apostrof i ukosnik w tekscie JSX nie otwieraja stringu ani komentarza', () => {
  assert.deepEqual(pary('const a = <p>Don\'t // stop</p>\nconst b = \'po\'\n'), [[1, 'jsx', 'Don\'t // stop'], [2, 'literal', 'po']])
})

test('porownania, strzalki i typy ogolne to kod, nie znaczniki', () => {
  for (const kod of [
    'if (blad < 3 && powod > 1) wyslij(x)\n',
    'const f = (x) => x < 3 ? haslo : y > 2\n',
    'const g = <T,>(x: T) => powod\nconst h = <T extends object>(x: T) => powod\n',
    'interface Io { wyslij: <T>(powod: T) => void; haslo: Array<string> }\n',
    'const m = useState<Map<string, Blad>>(haslo)\n',
  ]) assert.deepEqual(pary(kod), [], kod)
  assert.deepEqual(pary('const a = <HTMLElement>powod\nconst b = \'x\'\n', false), [[2, 'literal', 'x']], '.ts: rzutowanie typu')
})

test('parametr typu <T> nie jest znacznikiem, choc w pliku jest </Text> albo </Table>', () => {
  const kod = [
    'type Lista = { render: <T>(pozycja: T) => void }',
    '// Usun wpis, gdy uzytkownik nie ma dostepu',
    'const powod = blad',
    'const a = <Text>Gotowe</Text>',
    'const b = <Pole<Dane> opis="x">tekst</Pole >',
  ].join('\n')
  assert.deepEqual(pary(kod), [[4, 'jsx', 'Gotowe'], [5, 'literal', 'x'], [5, 'jsx', 'tekst']])
})

test('element po return i w strzalce bez nawiasu, fragment, komentarz i zagniezdzone klamry w znaczniku', () => {
  const kod = [
    'function A() { return <p>pierwszy</p> }',
    'const B = () => <>drugi</>',
    'const C = <Pole /* opis="nie" */ styl={{ a: { b: 1 } }} // tytul="nie"',
    '  tytul="trzeci">{ok && <b>czwarty</b>}</Pole>',
    'const D = x ? <i>piąty</i> : <Pusty/>',
    "const e = 'szósty'",
  ].join('\n')
  assert.deepEqual(pary(kod).map(([, , t]) => t), ['pierwszy', 'drugi', 'trzeci', 'czwarty', 'piąty', 'szósty'])
})

test('wyrazenie regularne z > i apostrofem w jednej linii nie przestawia czytnika', () => {
  assert.deepEqual(pary('const a = html.split(/>/).map((x) => x + `)`).join(`/`)\n// Powod\nconst b = c / d\n'), [[1, 'literal', ')'], [1, 'literal', '/']])
})

test('wartosci techniczne: porownanie, case, unia typow, argument zapytania, pole elementu, SQL', () => {
  for (const kod of [
    "if (status === 'Zakonczone' || 'Zakonczone' !== s) {}",
    "switch (s) { case 'Zakonczone': break }",
    "type S = 'Zakonczone' | 'Usuniete'\ninterface X { s: 'Haslo' | null }",
    "baza.from('Uzytkownicy').select('id, Imie').eq('status', 'Zakonczone').in('typ', ['Blad', 'Haslo']).order('Imie desc')",
    "const s = z.enum(['Zakonczone', 'Usuniete'])",
    'el.className = `hud Blad ${x}`',
    "const q = 'SELECT id, Imie FROM Zgloszenia'\nconst w = `\n  select Imie\n  from Zgloszenia where id = ${id}`",
  ]) assert.deepEqual(pary(kod), [], kod)
  assert.deepEqual(pary("const t = a || 'Brak powodu'\nconst u = lista.map(() => 'Wybierz z listy')").map(([, , t]) => t), ['Brak powodu', 'Wybierz z listy'])
})

test('znacznik bez tresci, typ ze strzalka w znaczniku, klamry w szablonie, css i wyrazenie regularne po return', () => {
  const kod = [
    'const a = <Pole />',
    'const powod = blad',
    'const b = <Pole<(x: T) => void> opis="pierwszy">drugi</Pole>',
    'const c = `{trzeci}{} ${x}`',
    'const d = css`font: Blad`',
    "function e() { return /['\"`]/ }",
    "const f = 'czwarty'",
  ].join('\n')
  assert.deepEqual(pary(kod).map(([, , t]) => t), ['pierwszy', 'drugi', '{trzeci}{}', 'czwarty'])
})

test('szablon w atrybucie: literal w wyrazeniu zna nazwe atrybutu', () => {
  assert.deepEqual(tekstyKodu("const a = <p className={`pole ${x ? 'blad duzy' : ''}`}>t</p>", true).map((t) => [t.tekst, t.atrybut]), [['blad duzy', 'className'], ['pole', 'className'], ['t', null]])
})

test('komentarze, wyrazenia regularne, importy, klucze obiektu i szablony SQL pominiete', () => {
  const kod = [
    "import { x } from './Blad'",
    "const y = await import('./Haslo')",
    "/* „Powod” w komentarzu\n   const z = 'nie' */",
    "const r = /['\"`]/.test(a) ? 'tak' : 'nie'",
    "const o = { 'Klucz': 1, b: 'wartość' }",
    'const q = sql<number>`select powod from blokady where id = ${id}`',
    'export { z } from "./Usun"',
  ].join('\n')
  assert.deepEqual(pary(kod), [[5, 'literal', 'tak'], [5, 'literal', 'nie'], [6, 'literal', 'wartość']])
})

test('szablon: czesci miedzy wyrazeniami, linia po wyrazeniu zlamanym na kilka linii, znaczniki HTML wyciete', () => {
  const kod = [
    'const a = `Razem ${format(',
    '  kwota,',
    ')} zł',
    'druga linia`',
    'const b = `<p class="blad ${klasa}" hidden>Treść</p><style>.powod { color: red }</style>`',
    "const c = 'Pow\\u00f3d\\nnowa'",
  ].join('\n')
  assert.deepEqual(pary(kod), [[1, 'literal', 'Razem'], [3, 'literal', 'zł'], [4, 'literal', 'druga linia'], [5, 'literal', 'Treść'], [6, 'literal', 'Powód nowa']])
  assert.deepEqual(tekstyKodu('const a = `${n} razem`', true).map((t) => t.calosc), ['… razem'])
})

test('kod niedokonczony nie wywraca czytnika', () => {
  for (const kod of ['const a = <div', 'const a = `x ${', 'const a = "x', '<p>tekst', '/* x', '`${`${`', '<a b="c', '</', '<>{']) assert.doesNotThrow(() => tekstyKodu(kod, true), kod)
})
