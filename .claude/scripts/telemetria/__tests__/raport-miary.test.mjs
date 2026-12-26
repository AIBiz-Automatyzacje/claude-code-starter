// Sekcja 10 raportu: miary zmian szablonu z listy wdrozen 2026-12-21, osobno dla faz sprzed zmian i po zmianach.

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { miaryGrupy, miaryZmian, modeleFaz, poZmianach } from '../raport-miary.mjs'

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'raport.mjs')
const TERAZ = Date.parse('2027-02-01T00:00:00.000Z')

/** @param {Record<string, unknown>} budowanie @param {Record<string, unknown>} [pola] */
const faza = (budowanie, pola = {}) => ({ typ: 'faza', run: 'wf_1', budowanie, findingi_per_os: {}, bramki: {}, ...pola })
const STARA = faza(
  { jednostki: 3, fale: null, rownolegle: false, sekundy: 1320, testy: null, uwagi_do_review: 16, notatki: { wyslane: 0, doreczone: 0 }, baza: null },
  { findingi_per_os: { 'test-coverage': { p1: 1, p2: 3, p3: 2 }, security: { p1: 1, p2: 0, p3: 0 } }, bramki: { stryker: { status: 'ok', trafienia: 9, poNaprawie: null }, akceptacja: null },
    kontrolaFixa: { pozycje: 5, listy: { 'K-1': 1, 'K-4': 2, 'K-5': 2, bramki: 0 } } },
)
const NOWA_1 = faza(
  { jednostki: 3, fale: 2, rownolegle: true, sekundy: 600, testy: { raporty: 3, stryker: { ok: 3 }, mutanty: 5, dopisane: 7 }, uwagi_do_review: 4, notatki: { wyslane: 5, doreczone: 4 }, baza: { lokalna: 0, tymczasowa: 2, brak: 1 } },
  { findingi_per_os: { 'test-coverage': { p1: 0, p2: 1, p3: 0 } }, bramki: { stryker: { status: 'ok', trafienia: 2, poNaprawie: null }, kopie: { status: 'ok', trafienia: 3, poNaprawie: null }, akceptacja: { status: 'porazka', trafienia: 1, poNaprawie: 'ok' } },
    kontrolaFixa: { pozycje: 1, listy: { 'K-1': 1, 'K-4': 0, 'K-5': 0, bramki: 0 } } },
)
const NOWA_2 = faza(
  { jednostki: 1, fale: 1, rownolegle: null, sekundy: 300, testy: { raporty: 1, stryker: { ok: 1 }, mutanty: 0, dopisane: 1 }, uwagi_do_review: 0, notatki: { wyslane: 0, doreczone: 0 }, baza: null },
  { bramki: { stryker: { status: 'pominieta', trafienia: 0, poNaprawie: null }, akceptacja: { status: 'brak', trafienia: 0, poNaprawie: null } } },
)
/** @param {string} id @param {number} tury @param {number} koszt */
const epizodPr = (id, tury, koszt) => ({ typ: 'skill', klucz: `s|skill|${id}`, sesja: id, skill: 'dev-pr', otwarty: false, start: '2027-01-10T10:00:00.000Z', koniec: '2027-01-10T11:00:00.000Z', tury, koszt_jedn: koszt, subagenci_jedn: koszt * 2, workflow_calls: 2 })

test('faza po zmianach to faza, której planner zwrócił fale; rekord bez pola budowanie liczy się jako sprzed zmian', () => {
  assert.equal(poZmianach(STARA), false)
  assert.equal(poZmianach(NOWA_1), true)
  assert.equal(poZmianach({ typ: 'faza' }), false)
})

test('miary grupy: równoległość tylko z faz wielojednostkowych, sumy testów, notatek, bazy i bramki akceptacja', () => {
  assert.deepEqual(miaryGrupy([NOWA_1, NOWA_2]), {
    fazy: 2, wieloJednostkowe: 1, rownolegle: 1, ponowione: 0, budowanieP50: 600,
    uwagiTestow: 1, mutantyDomkniecia: 2, kopie: { fazy: 1, trafienia: 3 }, testyDopisane: 8, raportyTestow: 4,
    uwagiDoReview: 4, notatkiWyslane: 5, notatkiDoreczone: 4,
    baza: { lokalna: 0, tymczasowa: 2, brak: 1 },
    fazyZKontrola: 1, pozycjeKontroli: 1, opisyKontroli: 0,
    akceptacja: { zZestawem: 1, ok: 0, porazki: 1, nienaprawione: 0 },
  })
  const stare = miaryGrupy([STARA])
  assert.equal(stare.uwagiTestow, 4, 'P1 i P2 osi testów, bez P3 i bez innych osi')
  assert.equal(stare.mutantyDomkniecia, 9)
  assert.deepEqual(stare.akceptacja, { zZestawem: 0, ok: 0, porazki: 0, nienaprawione: 0 })
})

test('sekcja 10: obok siebie fazy przed i po, a przy pustej grupie „brak faz”', () => {
  const linie = miaryZmian([STARA, NOWA_1, NOWA_2], [epizodPr('a', 12, 2_000_000), epizodPr('b', 20, 4_000_000), { ...epizodPr('c', 99, 9), skill: 'dev-plan' }], TERAZ).join('\n')
  assert.match(linie, /fazy przed zmianami: 1, po zmianach: 2/)
  assert.match(linie, /przed: równolegle 0 z 1 faz wielojednostkowych, budowanie p50 22 min, jednostki ponowione po kolizji plików 0 \| po: równolegle 1 z 1 faz wielojednostkowych, budowanie p50 10 min/)
  assert.match(linie, /przed: uwagi P1\/P2 osi testów 4\.0 na fazę, mutanty w domknięciu 9\.0 na fazę, testy dopisane przez builderów 0 \(raportów 0\) \| po: uwagi P1\/P2 osi testów 0\.5 na fazę, mutanty w domknięciu 1\.0 na fazę, testy dopisane przez builderów 8 \(raportów 4\)/)
  assert.match(linie, /przed: uwagi builderów do review 16\.0 na fazę, notatki doręczone 0 z 0 \| po: uwagi builderów do review 2\.0 na fazę, notatki doręczone 4 z 5/)
  assert.match(linie, /po: jednostki z bazą lokalną 0, tymczasową 2, bez bazy 1/)
  assert.match(linie, /po: fazy z zatwierdzonym zestawem 1 z 2, zielone od razu 0, porażki 1 \(po naprawie dalej czerwone: 0\)/)
  assert.match(linie, /epizody 2: tury sesji p50 20, koszt sesji p50 4\.0 M, koszt agentów p50 8\.0 M, wywołania workflowu p50 2/)
  assert.match(linie, /przed: pozycje K-4 i K-5 4\.0 na fazę z kontrolą naprawy \(4 z 5 pozycji, faz z kontrolą 1\) \| po: pozycje K-4 i K-5 0\.0 na fazę z kontrolą naprawy \(0 z 1 pozycji, faz z kontrolą 1\)/)
  assert.match(linie, /po: powtórzone funkcje zgłoszone w fazach 3, sprawdzone fazy 1/)
  assert.match(miaryZmian([STARA], [], TERAZ).join('\n'), /\| po: brak faz/)
})

test('punkt i: porządki sumują się z runów, które je miały, a czas liczy się z ich agentów', () => {
  const run = (/** @type {string} */ id, /** @type {unknown} */ porzadki) => ({ typ: 'run', run: id, porzadki })
  const agent = (/** @type {string} */ id, /** @type {string} */ rola, /** @type {number} */ od, /** @type {number} */ doMin) => ({ typ: 'agent', run: id, rola, start: `2027-01-05T10:${od}:00.000Z`, koniec: `2027-01-05T10:${doMin}:00.000Z`, faza: null })
  const runy = [
    run('a', { status: 'ok', pozycje: 5, zrobione: 3, zostawione: 1, cofniete: 1, pozaLimitem: 2, linie_usuniete: 60, linie_dodane: 9 }),
    run('b', { status: 'cofniete-po-walidacji', pozycje: 2, zrobione: 0, zostawione: 0, cofniete: 2, pozaLimitem: 0, linie_usuniete: null, linie_dodane: null }),
    run('c', null),
  ]
  const agenci = [agent('a', 'porzadki:zmiany', 10, 18), agent('a', 'porzadki:kontrola', 18, 20), agent('a', 'fix', 10, 55), agent('b', 'porzadki:zmiany', 20, 30), agent('b', 'porzadki:cofniecie', 50, 51)]
  assert.match(miaryZmian([], [], TERAZ, agenci, runy).join('\n'), /runy 2: pozycje 7, zrobione 3, zostawione 1, cofnięte 3 \(runy cofnięte przez czerwoną walidację: 1\), poza limitem 2, linie −60 i \+9, czas p50 10 min/)
  assert.match(miaryZmian([], [], TERAZ, [], [run('c', null)]).join('\n'), /brak runów z porządkami/)
})

/** @param {number} nr @param {string} model @param {number} koszt */
const agentFazy = (nr, model, koszt) => ({ typ: 'agent', run: 'wf_1', faza: nr, model, koszt_jedn: koszt })

test('model fazy to model o największym koszcie; agent bez fazy albo bez modelu nie liczy się', () => {
  const modele = modeleFaz([agentFazy(1, 'claude-haiku-5-5', 10), agentFazy(1, 'claude-opus-5-5', 60), agentFazy(1, 'claude-opus-5-5', 60), agentFazy(1, 'claude-opus-5-6', 100), { typ: 'agent', run: 'wf_1', faza: null, model: 'claude-opus-5-6', koszt_jedn: 9 }, { typ: 'agent', run: 'wf_1', faza: 2, model: null, koszt_jedn: 9 }])
  assert.deepEqual([...modele], [['wf_1|1', 'opus-5-5']])
})

test('sekcja 10: fazy z różnych modeli mają osobne kolumny i wskazówkę, co wolno porównywać', () => {
  const fazy = [{ ...STARA, faza: 1 }, { ...NOWA_1, faza: 2 }]
  const rozne = miaryZmian(fazy, [], TERAZ, [agentFazy(1, 'claude-opus-5-5', 9), agentFazy(2, 'claude-opus-5-6', 9)]).join('\n')
  assert.match(rozne, /fazy per model: przed, opus-5-5: 1 \| po, opus-5-6: 1/)
  assert.match(rozne, /UWAGA: żaden model nie ma faz i przed, i po zmianach/)
  assert.match(rozne, /przed, opus-5-5: równolegle 0 z 1 [^|]*\| po, opus-5-6: równolegle 1 z 1 /)

  const wspolny = miaryZmian([...fazy, { ...NOWA_2, faza: 3 }], [], TERAZ, [agentFazy(1, 'claude-opus-5-5', 9), agentFazy(2, 'claude-opus-5-6', 9), agentFazy(3, 'claude-opus-5-5', 9)]).join('\n')
  assert.match(wspolny, /porównuj przed i po na tym samym modelu \(opus-5-5\)/)
  assert.doesNotMatch(wspolny, /UWAGA/)

  const jeden = miaryZmian(fazy, [], TERAZ, [agentFazy(1, 'claude-opus-5-6', 9), agentFazy(2, 'claude-opus-5-6', 9)]).join('\n')
  assert.doesNotMatch(jeden, /per model|UWAGA/)
  assert.match(jeden, /przed: równolegle 0 z 1/)
})

test('raport.mjs wypisuje sekcję 10 po sekcji 9', () => {
  const k = mkdtempSync(join(tmpdir(), 'telemetria-miary-'))
  try {
    const plik = join(k, 'pipeline.jsonl')
    const start = '2027-01-10T10:00:00.000Z'
    const rekordy = [
      { typ: 'run', klucz: 'wf_1|run|wf_1', run: 'wf_1', projekt: 'p', workflow: 'dev-autopilot', status: 'OK', start, pr: null },
      { ...STARA, klucz: 'wf_1|faza|1', faza: 1, start }, { ...NOWA_1, klucz: 'wf_1|faza|2', faza: 2, start },
      { ...agentFazy(1, 'claude-opus-5-5', 9), klucz: 'wf_1|agent|a', start, rola: 'build', klasa_roli: 'builder' }, { ...agentFazy(2, 'claude-opus-5-6', 9), klucz: 'wf_1|agent|b', start, rola: 'build', klasa_roli: 'builder' },
    ]
    writeFileSync(plik, rekordy.map((r) => JSON.stringify(r)).join('\n') + '\n')
    const w = spawnSync(process.execPath, [CLI, '--od', '2027-01-01', '--do', '2027-01-31', '--bez-skanu', '--plik', plik, '--wyj', k], { encoding: 'utf8' })
    assert.equal(w.status, 0, w.stderr)
    const txt = readFileSync(join(k, 'raport-2027-01-01_2027-01-31.txt'), 'utf8')
    assert.ok(txt.indexOf('9. Pomiar') < txt.indexOf('10. Miary zmian szablonu'))
    assert.match(txt, /fazy przed zmianami: 1, po zmianach: 1/)
    assert.match(txt, /po, opus-5-6: równolegle 1 z 1 faz wielojednostkowych, budowanie p50 10 min/)
  } finally {
    rmSync(k, { recursive: true, force: true })
  }
})
