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
const naprawa = (/** @type {Obiekt} */ pola = {}) => ({ testy: [{ plik: PLIK, wynik: 'naprawiony', opis: 'asercja nie czekala na efekt', commit: A, ...pola }], stanZapisany: true })
const ocena = (werdykt = 'zostaje') => ({ commity: [{ sha: A, werdykt, dowod: 'asercja luzniejsza niz przed zmiana' }] })
const domkniete = (/** @type {Obiekt} */ pola = {}) => ({ kod: 0, stdout: JSON.stringify({ status: 'ok', powod: null, commity: [], cofniete: [], niecofniete: [], obce: [], kopie: [], ...pola }), stanZapisany: true })

/** @param {Obiekt} agenci etykieta → odpowiedz @param {Obiekt} [stan] dodatkowe pola pliku stanu */
async function autopilot(agenci, stan = {}) {
  /** @type {Obiekt} */
  let complete = {}
  const { wynik, wywolania } = await uruchomWorkflow('dev-autopilot-wf', 'docs/active/x', (etykieta) => {
    if (etykieta in agenci) return agenci[etykieta]
    if (etykieta === 'bootstrap') {
      return {
        nazwaZadania: 'x', branch: { aktualny: 'a', wymagany: 'a', zgodny: true }, bazaZielona: { sha: 'abc1234', wynik: 'PASS' }, zrodloStanu: 'state-json', rozbieznosci: [],
        wejscie: { zmiany: [], doctorKod: 0, doctorWynik: '', kodJakPrzyTescie: true, decyzje: { glowna: null, katalog: false, linie: [] }, blokery: { checklista: null, blokery: [] } },
        fazy: [{ numer: 1, nazwa: 'Faza 1', execute: 'done', review: 'done', fix: 'none', otwarteFindingi: [], baza: A }],
        zakonczenie: { walidacja: 'pending', complete: 'pending', compound: 'done' }, ...stan,
      }
    }
    if (etykieta === 'e2e:start') return { status: 'pominieto', scenariusze: 0, figmaScreens: false, envE2e: false, bazaE2e: false, serwer: 'brak', url: null, log: null, bledy: [], detal: '', naprawa: '', stdout: null, stanZapisany: true }
    if (etykieta === 'warmup:vitest') return { status: 'pominieto', detal: '' }
    if (etykieta === 'stan:zapis') return { zapisano: true, poprawnyJson: true }
    if (etykieta.startsWith('decyzje:zapis')) return { zapisano: true, commit: 'abc1234' }
    if (etykieta === 'niestabilne:pomiar') return { kod: 0, stdout: JSON.stringify({ pliki: [{ plik: PLIK, runy: 2, doNaprawy: true }] }), stderr: '' }
    if (etykieta === 'walidacja-koncowa') return LOSOWA
    if (etykieta === 'losowe:known-issues') return { zapisano: true, commit: null }
    if (etykieta === 'stop:commit-artefaktow') return { zacommitowano: true, commit: 'abc1234', brudnePozaZadaniem: [], stanZapisany: true }
    return null
  }, (nazwa, args) => {
    if (nazwa !== 'dev-docs-complete-wf') return null
    complete = args
    return { archiwum: 'docs/completed/x', commit: 'abc1234', smokeStatus: 'brak-pozycji' }
  })
  return { wynik, sekcja: complete.sekcjaOgrodu ?? '', kroki: wywolania.map((w) => w.etykieta).filter((e) => /^(losowe|walidacja|decyzje|niestabilne)/.test(e)),
    ostatniZapis: wywolania.filter((w) => w.etykieta === 'stan:zapis').at(-1)?.prompt ?? '',
    prompt: (/** @type {string} */ e) => wywolania.find((w) => w.etykieta === e)?.prompt ?? '' }
}

test('losowy test z zadania: naprawa, kontrola, commit potwierdzony zostaje, a plik schodzi z listy do naprawy', async () => {
  const r = await autopilot({ 'losowe:zmiany': naprawa(), 'losowe:kontrola': ocena(), 'losowe:domkniecie': domkniete({ commity: [COMMIT] }) })
  assert.deepEqual(r.kroki, ['walidacja-koncowa', 'losowe:zmiany', 'losowe:kontrola', 'losowe:domkniecie', 'losowe:known-issues', 'niestabilne:pomiar'])
  assert.match(r.prompt('losowe:known-issues'), new RegExp(PLIK))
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

test('losowy test z zatrzymanego runu: STOP zapisuje go w stanie, a swiezy run naprawia go bez nowej porazki i bez podwojnego liczenia', async () => {
  const stop = await autopilot({ 'walidacja-koncowa': { ...LOSOWA, wynik: 'FAIL', typecheck: 'FAIL', bledy: ['typ'] } })
  const losoweTesty = [{ plik: PLIK, testy: ['obrazy > ustawia priorytet'] }]
  const zapisany = /--- POCZATEK STANU ---\n([\s\S]*?)\n--- KONIEC STANU ---/.exec(stop.prompt('stop:commit-artefaktow'))?.[1] ?? '{}'
  assert.deepEqual(JSON.parse(zapisany).losoweTesty, losoweTesty)

  const r = await autopilot({ 'walidacja-koncowa': ZIELONA, 'losowe:zmiany': naprawa({ plik: `/repo/${PLIK}` }), 'losowe:kontrola': ocena(), 'losowe:domkniecie': domkniete({ commity: [COMMIT] }) }, { losoweTesty })
  assert.deepEqual(r.kroki, ['walidacja-koncowa', 'losowe:zmiany', 'losowe:kontrola', 'losowe:domkniecie', 'losowe:known-issues'])
  assert.match(r.prompt('losowe:zmiany'), /„obrazy > ustawia priorytet”/)
  assert.match(r.sekcja, /Z wcześniejszego, zatrzymanego przebiegu tego zadania:\n- `tests\/unit\/app\/obrazy\.test\.tsx`: naprawiony w tym zadaniu/)
  assert.deepEqual([r.wynik.status, r.wynik.niestabilneTesty], ['OK', []])
})

test('lista jest w stanie przed krokiem naprawy, wiec przerwany krok wraca w nastepnym runie; po kroku znika', async () => {
  const r = await autopilot({ 'losowe:domkniecie': domkniete() })
  assert.match(r.prompt('losowe:zmiany'), /POCZATEK STANU[\s\S]*"losoweTesty"/)
  assert.match(r.ostatniZapis, /"walidacja": "done"/)
  assert.doesNotMatch(r.ostatniZapis, /losoweTesty/)
})

test('commit bez wymaganego tematu to decyzja operatora, a nie „cofnieta”; poprawka bez commita to test bez zmian', async () => {
  const obcy = await autopilot({ 'losowe:zmiany': naprawa(), 'losowe:kontrola': ocena('cofnij'), 'losowe:domkniecie': domkniete({ obce: [{ ...COMMIT, temat: 'fix: czekanie' }] }) })
  assert.match(obcy.sekcja, /poprawka bez potwierdzenia, więc do Twojej decyzji/)
  assert.match(obcy.prompt('decyzje:zapis:faza-1'), /commit aaaaaaaaa \(„fix: czekanie”\) powstal w czasie naprawy/)
  const bez = await autopilot({ 'losowe:zmiany': naprawa({ commit: null }), 'losowe:kontrola': ocena(), 'losowe:domkniecie': domkniete() })
  assert.match(bez.sekcja, /poprawka bez commita, więc test jest bez zmian/)
})

// Dashboard, czesc C (30.12.2026): po STOP-ie podsumowanie zgubilo Strykera z bledem i liczbe testow przed poprawka, bo brano je z raportow
// jednego przebiegu, a serwer E2E z zatrzymanego przebiegu dzialal dalej po zakonczeniu zadania.
test('wznowienie po STOP-ie: kontrole i testy przed poprawka ze stanu fazy trafiaja do podsumowania, serwer z poprzedniego przebiegu jest wylaczany', async () => {
  const fazy = [
    { numer: 1, nazwa: 'Faza 1', execute: 'done', review: 'done', fix: 'done', otwarteFindingi: [], baza: A, kontrole: [{ nazwa: 'stryker', status: 'blad', powod: 'padly testy: suma' }], testyPrzedPoprawka: { p1: { wymagane: 1, zTestem: 1 }, p2: { wymagane: 3, zTestem: 2 } } },
  ]
  const start = { status: 'pominieto', scenariusze: 0, figmaScreens: false, envE2e: true, bazaE2e: false, serwer: 'uruchomione', url: null, log: null, bledy: [], detal: '', naprawa: '', stdout: null, stanZapisany: true }
  const r = await autopilot({ 'walidacja-koncowa': ZIELONA, 'e2e:start': start }, { fazy })
  assert.match(r.sekcja, /Kontrole, które nie działały[\s\S]*Stryker[^\n]*padly testy: suma/i)
  assert.match(r.sekcja, /## Test przed poprawką[\s\S]*1 z 1[\s\S]*2 z 3/)
  assert.notEqual(r.prompt('e2e:env-down'), '')
  const bez = await autopilot({ 'walidacja-koncowa': ZIELONA })
  assert.doesNotMatch(bez.sekcja, /Kontrole, które|Test przed poprawką/)
  assert.equal(bez.prompt('e2e:env-down'), '')
})
