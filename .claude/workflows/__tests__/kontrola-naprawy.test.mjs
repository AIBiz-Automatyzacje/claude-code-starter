// Kontrola naprawy (lista wdrozen 2026-12-21, pozycja z „drobnych”).
//
// Uruchomienie:  node --test .claude/workflows/__tests__/kontrola-naprawy.test.mjs
//
// DLACZEGO: z 424 pozycji kontroli fixa w 117 fazach 227 to listy K-4 i K-5 — stara nazwa zostawiona w repo i komentarz albo
// dokumentacja niezgodna z kodem po poprawce. Kazda taka pozycja uruchamiala ture poprawek na wysokim eforcie. Naprawiacz
// robi te dwie rzeczy od razu, kontrola nie cofa ich jako zmian spoza findingow, a tura z samymi opisami idzie na niskim eforcie.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const zrodlo = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../dev-autopilot-wf.js'), 'utf8')

/** @param {string} kotwica @param {string} koniec @returns {string} */
function wytnij(kotwica, koniec) {
  const start = zrodlo.indexOf(kotwica)
  assert.notEqual(start, -1, `nie znaleziono "${kotwica}" — kotwica testu wymaga aktualizacji`)
  const stop = zrodlo.indexOf(koniec, start)
  assert.notEqual(stop, -1, `nie znaleziono konca fragmentu "${kotwica}"`)
  return zrodlo.slice(start, stop + koniec.length)
}

// eslint-disable-next-line no-new-func -- ekstrakcja funkcji z pliku workflowu tego repo, nie z inputu
const { fixPrompt, kontrolaFixaPrompt, tylkoOpisy } = new Function('BLOK_DLUGIE_KOMENDY', 'POLE_STANU', 'BLOK_STEMPLA',
  `${wytnij('function blokZwinieciaDoPoprawy(', '\n}')}
   ${wytnij('function fixPrompt(', '\n}')}
   ${wytnij('const OSI_TESTU_PRZED_POPRAWKA =', '\n')}
   ${wytnij('function wymagaTestuPrzedPoprawka(', '\n}')}
   ${wytnij('function zakresFixa(', '\n}')}
   ${wytnij('function kontrolaFixaPrompt(', '\n}')}
   ${wytnij('const PLIK_DOKUMENTACJI =', '\n')}
   ${wytnij('function tylkoOpisy(', '\n}')}
   return { fixPrompt, kontrolaFixaPrompt, tylkoOpisy }`,
)('', {}, '')

const FINDINGI = [{ severity: 'P2', typ: 'KOD', plik: 'src/cennik.ts:9', opis: 'zla nazwa pola' }]

test('naprawiacz przed commitem poprawia opis zmienionego kodu i szuka starej nazwy w całym repo', () => {
  const p = fixPrompt('docs/active/x', 2, FINDINGI, 'gotowe')
  const blok = p.slice(p.indexOf('OPISY I STARE NAZWY'), p.indexOf('REGULY PROJEKTU'))
  assert.ok(blok.length > 0, 'blok stoi przed regulami projektu')
  assert.match(blok, /komentarz nad nim, JSDoc i akapit dokumentacji/)
  assert.match(blok, /`git grep -n '<stara nazwa>'` w calym repo,\s+w tym docs\/ i CLAUDE\.md/)
  assert.match(blok, /Kazde trafienie aktualizujesz w tym samym commicie/)
  assert.match(blok, /W pliku, ktorego nie wskazuje finding, zmieniasz wtedy tylko linie z opisem albo ze stara nazwa/)
  assert.match(blok, /K-4 i K-5/)
})

test('kontrola: K-7 nie cofa pliku, w którym fix zmienił tylko starą nazwę albo opis; K-4 i K-5 dalej sprawdzają pominięcia', () => {
  const p = kontrolaFixaPrompt('docs/active/x', 2, ['abc1234'], FINDINGI)
  const k7 = p.slice(p.indexOf('\nK-7:'), p.indexOf('Bramki mechaniczne'))
  assert.match(k7, /Pomin tez plik, w ktorym fix zmienil tylko odwolania do nazwy zmienionej przez fix albo opis kodu zmienionego przez fix/)
  assert.match(k7, /Kazda inna zmiana w takim pliku zostaje pozycja/)
  assert.match(p, /^K-4 \(gdy fix zmienil albo usunal nazwe/m)
  assert.match(p, /^K-5: dla kazdej funkcji i bloku zmienionego przez fix/m)
})

test('tura z samymi opisami: K-5 i stara nazwa w pliku dokumentacji; stara nazwa w kodzie i inne listy już nie', () => {
  /** @param {string} zrodloPozycji @param {string} plik */
  const pozycja = (zrodloPozycji, plik) => ({ zrodlo: zrodloPozycji, plik, opis: 'x' })
  assert.equal(tylkoOpisy([pozycja('K-5', 'src/cennik.ts:12'), pozycja('K-4', 'docs/api.md:40'), pozycja('K-4', 'CLAUDE.md')]), true)
  assert.equal(tylkoOpisy([pozycja('K-5', 'src/cennik.ts:12'), pozycja('K-4', 'src/koszyk.ts:3')]), false, 'stara nazwa w kodzie moze zmieniac zachowanie')
  assert.equal(tylkoOpisy([pozycja('K-5', 'src/cennik.ts:12'), pozycja('K-1', 'src/cennik.ts:20')]), false)
  assert.equal(tylkoOpisy([pozycja('bramki', 'docs/api.md:1')]), false)
  assert.equal(tylkoOpisy([]), false)
})
