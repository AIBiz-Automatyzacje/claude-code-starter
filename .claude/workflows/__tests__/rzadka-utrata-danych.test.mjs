// Drobna uwaga (P3) o utracie danych idzie do decyzji operatora, a nie na liste znanych problemow. Cale review-wf na atrapach agentow.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/rzadka-utrata-danych.test.mjs
//
// DLACZEGO (AA Exam, 27.12.2026): recenzent slusznie dal P3 bledowi, ktory przy zbiegu zdarzen cofa najnowsza odpowiedz zdajacego do
// starszej. Uwaga trafila miedzy nazwy i styl, a operator nie dostal pytania przed PR.

import test from 'node:test'
import assert from 'node:assert/strict'

import { uruchomWorkflow } from './atrapy-workflowow.mjs'

/** @typedef {import('./typy.mjs').Finding & { utrataDanych?: boolean }} Finding */

const DOSSIER = { pliki: [{ plik: 'src/a.ts', czegoDotyczy: 'dodany (+1)' }], warstwy: { ui: false, dane: false, typowanie: true, nowyModul: false }, e2eCheckboxy: 0 }
const DOPISEK = '[rzadka utrata danych: do wyboru „popraw przed PR” (polecane) albo „zostaw jak jest”]'

/** @param {string} opis @param {Partial<Finding>} [pola] @returns {Finding} */
const finding = (opis, pola = {}) => ({ severity: 'P3', typ: 'KOD', plik: 'src/a.ts:1', opis, utrataDanych: false, ...pola })

/** @param {Record<string, Finding[]>} osie @param {{ duplikaty?: number[][], werdykt?: string }} [opcje] */
async function review(osie, { duplikaty = [], werdykt = 'AGREE' } = {}) {
  /** @type {Finding[]} */
  let doScribe = []
  const { wynik, wywolania } = await uruchomWorkflow('dev-docs-review-wf', { sciezka: 'docs/active/x', faza: 4, dossier: DOSSIER, srodowiskoE2E: 'pominieto' }, (etykieta, prompt) => {
    if (etykieta.startsWith('review:')) return { findings: osie[etykieta.slice('review:'.length)] ?? [] }
    if (etykieta === 'dedup:semantyczny') return { duplikaty }
    if (etykieta.startsWith('verify-batch:')) return { werdykty: [0, 1, 2, 3].map((indeks) => ({ indeks, etykieta: werdykt, dowod: '', uzasadnienie: '' })) }
    if (!etykieta.startsWith('scribe:')) return null
    doScribe = JSON.parse(/Findings \(JSON\):\n([\s\S]*?)\n\nPrzebiegi/.exec(prompt)?.[1] ?? '[]')
    return { fazaNumer: 4, findings: doScribe, liczniki: {}, severityGate: 'CZYSTE', raportSciezka: 'r.md' }
  })
  return { wynik, wywolania, findingi: doScribe }
}

test('P3 o utracie danych dostaje typ DECYZJA i podpowiedz opcji; waga, zwykly P3 i brak testu zostaja bez zmian', async () => {
  const { findingi } = await review({
    correctness: [finding('odpowiedz cofa sie do starszej', { utrataDanych: true }), finding('zly komunikat', { plik: 'src/b.ts:2' })],
    'test-coverage': [finding('brak testu cofniecia', { typ: 'TEST', plik: 'src/a.test.ts:3', utrataDanych: true })],
  })
  const po = Object.fromEntries(findingi.map((f) => [f.plik, [f.severity, f.typ, f.opis]]))
  assert.deepEqual(po, {
    'src/a.ts:1': ['P3', 'DECYZJA', `odpowiedz cofa sie do starszej ${DOPISEK}`],
    'src/b.ts:2': ['P3', 'KOD', 'zly komunikat'],
    'src/a.test.ts:3': ['P3', 'TEST', 'brak testu cofniecia'],
  })
  assert.ok(findingi.every((f) => !('utrataDanych' in f)), 'pole wewnetrzne nie idzie dalej')
})

test('limit 15 drobnych uwag nie wycina utraty danych', async () => {
  const drobne = Array.from({ length: 20 }, (_, i) => finding(`nazwa ${i}`, { plik: `src/n${i}.ts:1` }))
  const { findingi } = await review({ correctness: drobne, security: [finding('link skasowany po bledzie 502', { utrataDanych: true })] })
  assert.equal(findingi.filter((f) => f.typ === 'KOD').length, 15)
  assert.equal(findingi.filter((f) => f.typ === 'DECYZJA').length, 1)
})

test('powazniejsza utrata danych idzie do naprawy jak dotad, a po obnizeniu wagi przez sceptyka do decyzji', async () => {
  const p2 = { correctness: [finding('formularz ginie po zamknieciu karty', { severity: 'P2', utrataDanych: true })] }
  assert.deepEqual((await review(p2)).findingi.map((f) => [f.severity, f.typ]), [['P2', 'KOD']])
  const obnizony = await review(p2, { werdykt: 'DISAGREE_CONCERN' })
  assert.deepEqual(obnizony.findingi.map((f) => [f.severity, f.typ]), [['P3', 'DECYZJA']])
})

test('scalanie duplikatow nie gubi znacznika: ten sam opis dwa razy i dwa rozne opisy tego samego bledu', async () => {
  const tenSam = await review({ correctness: [finding('odpowiedz cofa sie')], security: [finding('odpowiedz cofa sie', { utrataDanych: true })] })
  assert.deepEqual(tenSam.findingi.map((f) => f.typ), ['DECYZJA'])
  const inaczej = await review({ correctness: [finding('stan nadpisany')], security: [finding('odpowiedz ginie', { plik: 'src/a.ts:9', utrataDanych: true })] }, { duplikaty: [[0, 1]] })
  assert.deepEqual(inaczej.findingi.map((f) => f.typ), ['DECYZJA'])
})

test('duplikat o utracie danych zostaje, gdy grupe reprezentuje brak testu albo sprawa operatora: tam pytanie by przepadlo', async () => {
  for (const typ of ['TEST', 'OPERATOR']) {
    const { findingi } = await review({ correctness: [finding('odpowiedz ginie', { plik: 'src/a.ts:9', utrataDanych: true })], 'test-coverage': [finding('brak testu', { typ, severity: 'P2' })] }, { duplikaty: [[0, 1]] })
    assert.deepEqual(findingi.map((f) => f.typ).sort(), ['DECYZJA', typ], typ)
  }
})

test('kazdy recenzent dostaje pole w schemacie i zasade w poleceniu', async () => {
  const { wywolania } = await review({})
  const recenzenci = wywolania.filter((w) => w.etykieta.startsWith('review:'))
  assert.ok(recenzenci.length > 2)
  for (const w of recenzenci) {
    assert.ok(w.opcje.schema.properties.findings.items.required.includes('utrataDanych'), w.etykieta)
    assert.match(w.prompt, /P3 z utrataDanych=true workflow\noddaje do decyzji operatora/)
  }
})
