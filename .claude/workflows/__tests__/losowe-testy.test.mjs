// Naprawa losowych testow z biezacego zadania: caly autopilot na atrapach agentow.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/losowe-testy.test.mjs
//
// DLACZEGO (AA Exam, 27.12.2026): test dodany w zadaniu padl w pelnym biegu, przeszedl w powtorce, przyczyna byla znana, a zostal
// na liscie znanych problemow. Naprawa nie moze oslabic testu ani zatrzymac gotowego zadania.

import test from 'node:test'
import assert from 'node:assert/strict'

import { uruchomWorkflow } from './atrapy-workflowow.mjs'

/** @typedef {Record<string, any>} Obiekt */

const A = 'a'.repeat(40)
const PLIK = 'tests/unit/app/obrazy.test.tsx'
const COMMIT = { sha: A.slice(0, 12), temat: `test(x): losowy test — ${PLIK}` }
const ZIELONA = { wynik: 'PASS', typecheck: 'PASS', testy: 'PASS 10/10', build: 'PASS', decyzjeOtwarte: ['[DECYZJA · faza 1 · fix] stara'], stanZapisany: true }
const LOSOWA = { ...ZIELONA, testyPadniete: [{ plik: PLIK, test: 'obrazy > ustawia priorytet', powtorka: 'przeszedl' }] }
const naprawa = (/** @type {Obiekt} */ pola = {}) => ({ testy: [{ plik: PLIK, wynik: 'naprawiony', opis: 'asercja nie czekala na efekt', commit: A, ...pola }] })
const ocena = (werdykt = 'zostaje') => ({ commity: [{ sha: A, werdykt, dowod: 'asercja luzniejsza niz przed zmiana' }] })
const domkniete = (/** @type {Obiekt} */ pola = {}) => ({ kod: 0, stdout: JSON.stringify({ status: 'ok', powod: null, commity: [], cofniete: [], niecofniete: [], kopie: [], ...pola }), stanZapisany: true })

/** @param {Obiekt} agenci etykieta → odpowiedz */
async function autopilot(agenci) {
  /** @type {Obiekt} */
  let complete = {}
  const { wynik, wywolania } = await uruchomWorkflow('dev-autopilot-wf', 'docs/active/x', (etykieta) => {
    if (etykieta in agenci) return agenci[etykieta]
    if (etykieta === 'bootstrap') {
      return {
        nazwaZadania: 'x', branch: { aktualny: 'a', wymagany: 'a', zgodny: true }, bazaZielona: { sha: 'abc1234', wynik: 'PASS' }, zrodloStanu: 'state-json', rozbieznosci: [],
        wejscie: { zmiany: [], doctorKod: 0, doctorWynik: '', kodJakPrzyTescie: true, decyzje: { glowna: null, katalog: false, linie: [] }, blokery: { checklista: null, blokery: [] } },
        fazy: [{ numer: 1, nazwa: 'Faza 1', execute: 'done', review: 'done', fix: 'none', otwarteFindingi: [], baza: A }],
        zakonczenie: { walidacja: 'pending', complete: 'pending', compound: 'done' },
      }
    }
    if (etykieta === 'e2e:start') return { status: 'pominieto', scenariusze: 0, figmaScreens: false, envE2e: false, bazaE2e: false, serwer: 'brak', url: null, log: null, bledy: [], detal: '', naprawa: '', stdout: null, stanZapisany: true }
    if (etykieta === 'warmup:vitest') return { status: 'pominieto', detal: '' }
    if (etykieta === 'stan:zapis') return { zapisano: true, poprawnyJson: true }
    if (etykieta.startsWith('decyzje:zapis')) return { zapisano: true, commit: 'abc1234' }
    if (etykieta === 'niestabilne:pomiar') return { kod: 0, stdout: JSON.stringify({ pliki: [{ plik: PLIK, runy: 2, doNaprawy: true }] }), stderr: '' }
    if (etykieta === 'walidacja-koncowa') return LOSOWA
    return null
  }, (nazwa, args) => {
    if (nazwa !== 'dev-docs-complete-wf') return null
    complete = args
    return { archiwum: 'docs/completed/x', commit: 'abc1234', smokeStatus: 'brak-pozycji' }
  })
  return { wynik, sekcja: complete.sekcjaOgrodu ?? '', kroki: wywolania.map((w) => w.etykieta).filter((e) => /^(losowe|walidacja|decyzje|niestabilne)/.test(e)),
    prompt: (/** @type {string} */ e) => wywolania.find((w) => w.etykieta === e)?.prompt ?? '' }
}

test('losowy test z zadania: naprawa, kontrola, commit potwierdzony zostaje, a plik schodzi z listy do naprawy', async () => {
  const r = await autopilot({ 'losowe:zmiany': naprawa(), 'losowe:kontrola': ocena(), 'losowe:domkniecie': domkniete({ commity: [COMMIT] }) })
  assert.deepEqual(r.kroki, ['walidacja-koncowa', 'losowe:zmiany', 'losowe:kontrola', 'losowe:domkniecie', 'niestabilne:pomiar'])
  assert.match(r.prompt('losowe:zmiany'), new RegExp(`- ${PLIK} \\(„obrazy > ustawia priorytet”\\)`))
  assert.match(r.prompt('losowe:zmiany'), new RegExp(`losowe\\.mjs lista --zadanie docs/active/x --pliki '${PLIK}'`))
  assert.match(r.prompt('losowe:domkniecie'), new RegExp(`losowe\\.mjs domknij --zadanie docs/active/x --zostaw ${A}\\n`))
  assert.match(r.sekcja, /obrazy\.test\.tsx` \(„obrazy > ustawia priorytet”\): 2 runy; naprawiony w tym zadaniu: asercja nie czekala na efekt\n/)
  assert.deepEqual([r.wynik.status, r.wynik.testyDoNaprawy, r.wynik.niestabilneTesty], ['OK', [], [PLIK]])
})

test('zielony przebieg bez losowych testow nie kosztuje zadnego agenta', async () => {
  const r = await autopilot({ 'walidacja-koncowa': ZIELONA })
  assert.deepEqual([r.wynik.status, r.kroki], ['OK', ['walidacja-koncowa']])
})

test('czerwona walidacja konczy run bez poprawiania losowych testow', async () => {
  const r = await autopilot({ 'walidacja-koncowa': { ...LOSOWA, wynik: 'FAIL', typecheck: 'FAIL', bledy: ['typ'] } })
  assert.deepEqual([r.wynik.status, r.kroki], ['STOP', ['walidacja-koncowa']])
})

test('poprawka odrzucona przez kontrole nie idzie do --zostaw, a podsumowanie mowi, ze jest cofnieta', async () => {
  const r = await autopilot({ 'losowe:zmiany': naprawa(), 'losowe:kontrola': ocena('cofnij'), 'losowe:domkniecie': domkniete({ cofniete: [COMMIT] }) })
  assert.doesNotMatch(r.prompt('losowe:domkniecie'), /--zostaw/)
  assert.match(r.sekcja, /do naprawy; poprawka bez potwierdzenia, więc cofnięta: asercja luzniejsza niz przed zmiana/)
  assert.equal(r.wynik.testyDoNaprawy.length, 1)
})

test('blad w kodzie aplikacji jest decyzja operatora: wiersz w known-issues i w nastepnych krokach', async () => {
  const opis = 'src/obrazy.ts:9 — dwa zapisy sie scigaja, uzytkownik widzi stary obraz'
  const r = await autopilot({ 'losowe:zmiany': naprawa({ wynik: 'w-kodzie', opis, commit: null }), 'losowe:domkniecie': domkniete() })
  assert.deepEqual(r.kroki, ['walidacja-koncowa', 'losowe:zmiany', 'losowe:domkniecie', 'decyzje:zapis:faza-1', 'niestabilne:pomiar'])
  assert.match(r.prompt('decyzje:zapis:faza-1'), new RegExp(`- \\[DECYZJA · faza 1 · losowy test\\] ${opis}`))
  assert.deepEqual(r.wynik.walidacja.decyzjeOtwarte, ['[DECYZJA · faza 1 · fix] stara', `[DECYZJA · faza 1 · losowy test] ${opis}`])
})

test('awaria kroku nie zatrzymuje zadania: padniety agent poprawek, nieudane cofniecie, skrypt bez wyniku', async () => {
  const bezAgenta = await autopilot({ 'losowe:domkniecie': domkniete({ cofniete: [COMMIT] }) })
  assert.deepEqual([bezAgenta.wynik.status, bezAgenta.kroki.includes('losowe:kontrola')], ['OK', false])
  assert.match(bezAgenta.sekcja, /naprawa się nie odbyła/)

  const konflikt = await autopilot({ 'losowe:zmiany': naprawa(), 'losowe:kontrola': ocena('cofnij'), 'losowe:domkniecie': domkniete({ status: 'konflikt', powod: 'git revert', niecofniete: [COMMIT] }) })
  assert.match(konflikt.prompt('decyzje:zapis:faza-1'), /losowy test\] commit aaaaaaaaa .*kontrola go nie potwierdzila/)

  const bezSkryptu = await autopilot({ 'losowe:zmiany': naprawa(), 'losowe:kontrola': ocena() })
  assert.equal(bezSkryptu.wynik.status, 'OK')
  assert.match(bezSkryptu.prompt('decyzje:zapis:faza-1'), /nie wiadomo, czy te bez potwierdzenia/)
})
