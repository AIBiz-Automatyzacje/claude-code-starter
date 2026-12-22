// Ten sam blad w innych miejscach: naprawiacz szuka przyczyny findingu w plikach zadania, a kontrola fixa nie cofa tych poprawek.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/ten-sam-blad.test.mjs
//
// DLACZEGO: 24 z 55 uwag P1/P2 bota w dalszych czesciach zadan mialo klase znaleziona juz wczesniej. Naprawiacz mial zakaz ruszania
// plikow spoza findingow, a K-7 cofalaby taka poprawke, wiec blizniak czekal na bota PR.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { Ajv } from 'ajv'

const zrodlo = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../dev-autopilot-wf.js'), 'utf8')

/** @param {string} kotwica @param {string} koniec @returns {string} */
function wytnij(kotwica, koniec) {
  const start = zrodlo.indexOf(kotwica)
  assert.notEqual(start, -1, `nie znaleziono "${kotwica}" — kotwica testu wymaga aktualizacji`)
  return zrodlo.slice(start, zrodlo.indexOf(koniec, start) + koniec.length)
}

// eslint-disable-next-line no-new-func -- ekstrakcja funkcji z pliku workflowu tego repo, nie z inputu
const { fixPrompt, kontrolaFixaPrompt, FIX_RESULT } = new Function('BLOK_DLUGIE_KOMENDY', 'POLE_STANU', 'BLOK_STEMPLA',
  `${wytnij('function blokZwinieciaDoPoprawy(', '\n}')}
   ${wytnij('function fixPrompt(', '\n}')}
   ${wytnij('const OSI_TESTU_PRZED_POPRAWKA =', '\n')}
   ${wytnij('function wymagaTestuPrzedPoprawka(', '\n}')}
   ${wytnij('function zakresFixa(', '\n}')}
   ${wytnij('function kontrolaFixaPrompt(', '\n}')}
   ${wytnij('const FIX_RESULT = {', '\n}')}
   return { fixPrompt, kontrolaFixaPrompt, FIX_RESULT }`,
)('', {}, '')

const FINDINGI = [{ severity: 'P2', typ: 'KOD', os: 'correctness', plik: 'src/a.ts:9', opis: 'data bez zakresu' }]
const BLIZNIAK = { nr: 1, wzorzec: 'data z parametru bez zakresu; grep new Date(', poprawione: ['src/b.ts:4'], pozaZadaniem: [] }

test('naprawiacz: szuka przyczyny w plikach zadania, naprawia ja z testem, miejsca spoza zadania tylko zapisuje', () => {
  const p = fixPrompt('docs/active/x', 3, FINDINGI, 'gotowe')
  const blok = p.slice(p.indexOf('TA SAMA PRZYCZYNA W INNYCH MIEJSCACH'), p.indexOf('OPISY I STARE NAZWY'))
  assert.match(blok, /git diff --name-only \$\(git merge-base HEAD origin\/main/)
  assert.match(blok, /podobny zapis bez tego bledu zostaje bez zmian/)
  assert.match(blok, /w tym samym commicie ta sama metoda, z testem, ktory pada bez poprawki/)
  assert.match(blok, /docs\/active\/x\/known-issues\.md w sekcji "## P3 faza 3"/)
  assert.match(blok, /brak wpisu znaczy, ze nie szukales/)
})

test('kontrola fixa: poprawione miejsce z tym samym defektem nie jest K-1 ani K-7; pominiete wraca jako K-3; bez raportu szuka kontrola', () => {
  const p = kontrolaFixaPrompt('docs/active/x', 3, ['abc1234'], FINDINGI, [], [BLIZNIAK])
  assert.match(p, /TEN SAM DEFEKT W INNYCH MIEJSCACH \(raport fixa/)
  assert.match(p, /src\/b\.ts:4/)
  assert.match(p, /defekt tam byl = zmiana dozwolona i nie jest\npozycja K-1 ani K-7; defektu nie bylo = pozycja K-7 do cofniecia/)
  assert.match(p, /ktorego fix nie poprawil ani nie wymienil, to pozycja K-3 z numerem findingu/)
  const bezRaportu = kontrolaFixaPrompt('docs/active/x', 3, ['abc1234'], FINDINGI)
  assert.doesNotMatch(bezRaportu, /raport fixa; fix mial zlecone/)
  assert.match(bezRaportu, /fix nie podal, czy go szukal\): dla kazdego findingu typu KOD szukasz Ty/)
  assert.doesNotMatch(kontrolaFixaPrompt('docs/active/x', 3, ['abc1234'], [{ ...FINDINGI[0], typ: 'TEST' }]), /TEN SAM DEFEKT W INNYCH MIEJSCACH/)
})

test('wynik fixa: blizniaki[] przechodzi schemat, a brak pola tez (tura poprawek, starsze wyniki)', () => {
  const ajv = new Ajv({ strict: false })
  const sprawdz = ajv.compile({ ...FIX_RESULT, required: FIX_RESULT.required.filter((/** @type {string} */ k) => k !== 'stanZapisany') })
  const wynik = { naprawione: 1, pozostaje: 0, walidacja: 'PASS', nierozwiazaneP1: 0, nierozwiazaneP2: 0, plikiBinarne: [] }
  assert.equal(sprawdz(wynik), true)
  assert.equal(sprawdz({ ...wynik, blizniaki: [BLIZNIAK] }), true)
  assert.equal(sprawdz({ ...wynik, blizniaki: [{ nr: 1 }] }), false)
})
