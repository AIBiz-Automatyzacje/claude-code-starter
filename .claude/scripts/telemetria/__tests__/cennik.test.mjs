// Koszt wg modelu (audyt pod Opus 5.6, 2026-12-22): jednostka = token wejscia Opusa 5.6, ceny z cennika platformy.
//
// Uruchomienie: node --test .claude/scripts/telemetria/__tests__/cennik.test.mjs

import test from 'node:test'
import assert from 'node:assert/strict'

import { WERSJA_CENNIKA, koszt, kosztOdpowiedzi, zAktualnymCennikiem } from '../cennik.mjs'
import { WERSJA_REKORDU } from '../zbieranie.mjs'

const MLN = 1_000_000
const TOKENY = { in: MLN, cache_w: 0, cache_r: MLN, out: MLN }
/** Koszt miliona tokenow wejscia, odczytu cache i wyjscia w USD; prompt ponizej progu Haiku. @param {string | null} model */
const usd = (model) => Math.round(koszt(TOKENY, model, 0) * 4 / MLN * 1000) / 1000

test('ceny modeli: wejscie + odczyt cache + wyjscie za milion tokenow', () => {
  const oczekiwane = {
    'claude-opus-5-6': 4 + 0.2 + 20, 'claude-opus-5-5': 4 + 0.2 + 20, 'claude-opus-5': 5 + 0.5 + 25, 'claude-opus-5-20260801': 5 + 0.5 + 25,
    'claude-opus-4-8': 5 + 0.5 + 25, 'claude-sonnet-5-6': 2 + 0.1 + 10, 'claude-sonnet-5': 2 + 0.2 + 10, 'claude-sonnet-4-6': 3 + 0.3 + 15,
    'claude-haiku-5-5': 0.1 + 0.01 + 0.5, 'claude-haiku-4-5-20251001': 1 + 0.1 + 5,
    'claude-fable-5-2': 8 + 0.2 + 40, 'claude-fable-5-1': 10 + 0.25 + 50, 'claude-fable-5': 10 + 1 + 50,
  }
  assert.deepEqual(Object.fromEntries(Object.keys(oczekiwane).map((m) => [m, usd(m)])), oczekiwane)
})

test('nowszy model rodziny bierze stawke najnowszego znanego, nieznany model i brak modelu stawke Opusa', () => {
  assert.equal(usd('claude-opus-6'), usd('claude-opus-5-6'))
  assert.equal(usd('claude-sonnet-6[1m]'), usd('claude-sonnet-5-6'))
  assert.equal(usd('claude-inny-1'), usd('claude-opus-5-6'))
  assert.equal(usd(null), usd('claude-opus-5-6'))
})

test('Haiku: prompt ponad 100 tys. tokenow liczony drozsza stawka na kazda odpowiedz osobno', () => {
  const odpowiedz = (/** @type {number} */ odczyt) => ({ uzycie: { cache_read_input_tokens: odczyt }, model: 'claude-haiku-5-5' })
  // 100 000 * 0,01 / 4 = 250; 100 001 * 0,05 / 4 = 1250,01. Suma promptow ponad prog nie zmienia stawki malych odpowiedzi.
  assert.equal(kosztOdpowiedzi([odpowiedz(100_000)]), 250)
  assert.equal(kosztOdpowiedzi([odpowiedz(100_000), odpowiedz(100_000)]), 500)
  assert.equal(kosztOdpowiedzi([odpowiedz(100_001)]), 1250)
})

test('rekord sprzed cennika wg modelu: koszt z tokenow rekordu; nowy rekord i typ bez tokenow bez zmian', () => {
  assert.ok(WERSJA_CENNIKA <= WERSJA_REKORDU, 'skan musi zapisac nowy koszt w rekordach, ktore maja jeszcze transkrypt')
  const stary = { v: 13, typ: 'agent', model: 'claude-opus-5-5', in: 100, cache_w: 1000, cache_r: 10_000, out: 200, koszt_jedn: 3350, ctx_sr: 5000 }
  assert.equal(zAktualnymCennikiem(stary).koszt_jedn, 100 + 1250 + 500 + 1000)
  assert.equal(zAktualnymCennikiem({ ...stary, model: 'claude-haiku-5-5' }).koszt_jedn, Math.round((1350 * 0.1 + 10_000 * 0.01 + 200 * 0.5) / 4))
  assert.equal(zAktualnymCennikiem({ ...stary, typ: 'skill', model: undefined }).koszt_jedn, 2850)
  const nowy = { ...stary, v: WERSJA_CENNIKA }
  assert.equal(zAktualnymCennikiem(nowy), nowy)
  const run = { v: 13, typ: 'run', koszt: { jedn: 5 } }
  assert.equal(zAktualnymCennikiem(run), run)
  const bezTokenow = { v: 13, typ: 'agent', koszt_jedn: 7 }
  assert.equal(zAktualnymCennikiem(bezTokenow), bezTokenow)
})
