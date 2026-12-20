// Punkt 6 listy testow (20.12.2026): skutecznosc recenzentow w telemetrii — rekord fazy `osie`, ucieczki do bota z zarzutow
// obalonych przez sceptyka i zestawienie per os w raporcie.

import test from 'node:test'
import assert from 'node:assert/strict'

import { rekordyFaz } from '../faza.mjs'
import { skutecznoscRecenzentow } from '../raport-sekcje.mjs'
import { findingiRaportow, kubelekWatku } from '../ucieczki.mjs'

/** @type {(commity: string[]) => import('../git.mjs').ZmianyCommitow} */
const BEZ_GITA = () => ({ ok: false, powod: 'brak' })

test('rekord fazy: osie lacza bilans sceptyka z przebiegu i naprawione z fixa; faza sprzed punktu 6 = null', () => {
  const [nowa, stara] = rekordyFaz({
    wynikRunu: { status: 'OK', raporty: [
      { faza: 1, przebieg: { osie: { security: { zgloszone: 3, obronione: 2, obalone: 1, obnizone: 1, bezGlosow: 0, bezSceptyka: 0 } } },
        fix: { naprawione: 3, nierozwiazaneP2: 0, perOs: { security: { doNaprawy: 2, naprawione: 1 }, 'bez-osi': { doNaprawy: 1, naprawione: 1 } } } },
      { faza: 2, przebieg: {}, fix: { naprawione: 1, nierozwiazaneP2: 0 } },
    ] },
    agenci: [], journal: new Map(), zmianyFixa: BEZ_GITA,
  })
  assert.deepEqual(nowa.osie, {
    'bez-osi': { zgloszone: null, obronione: null, obalone: null, obnizone: null, bez_glosow: null, bez_sceptyka: null, do_naprawy: 1, naprawione: 1 },
    security: { zgloszone: 3, obronione: 2, obalone: 1, obnizone: 1, bez_glosow: 0, bez_sceptyka: 0, do_naprawy: 2, naprawione: 1 },
  })
  assert.equal(stara.osie, null)
})

const RAPORT = `### P2 · KOD · \`src/a.ts:10\`

opis

## Obalone przez verify (nie do naprawy)
- [P2/KOD] src/a.ts:40 — brak sprawdzenia roli · obalone: rola sprawdzana w middleware (zrodlo: security)
- [P1/TEST] src/a.test.ts:5 — test bez asercji · obalone: asercja w linii 9 (zrodlo: test-coverage)

## Przebieg review
- [P2/KOD] src/x.ts:1 — poza sekcja · obalone: nie liczy sie (zrodlo: security)`

test('findingiRaportow czyta zarzuty obalone tylko z sekcji obalonych, z osia w nazewnictwie bota', () => {
  const f = findingiRaportow([{ nazwa: 'review-faza-1.md', tresc: RAPORT }])
  assert.deepEqual(f, [
    { zrodlo: 'review-faza-1.md', waga: 'P2', os: null, plik: 'src/a.ts', linia: 10 },
    { zrodlo: 'review-faza-1.md', waga: 'P2', os: 'security', plik: 'src/a.ts', linia: 40, obalony: true },
    { zrodlo: 'review-faza-1.md', waga: 'P1', os: 'test', plik: 'src/a.test.ts', linia: 5, obalony: true },
  ])
})

test('watek bota przy zarzucie obalonym = obalone-sceptyk; obalony daleko w pliku nie lapie watku tej samej osi', () => {
  const kontekst = { findingi: findingiRaportow([{ nazwa: 'review-faza-1.md', tresc: RAPORT }]), zadanie: 'z', czasArchiwum: null }
  const blame = { temat: 'feat(z): faza 1', czas: 1 }
  assert.equal(kubelekWatku({ plik: 'src/a.ts:42', os: 'security' }, blame, kontekst).kubelek, 'obalone-sceptyk')
  assert.equal(kubelekWatku({ plik: 'src/a.ts:12', os: 'correctness' }, blame, kontekst).kubelek, 'review-P1P2')
  assert.equal(kubelekWatku({ plik: 'src/a.ts:200', os: 'security' }, blame, kontekst).kubelek, 'nowy')
})

test('skutecznoscRecenzentow: sumy faz per os, ucieczki bota przypisane do osi reviewera, watek liczony raz na zadanie', () => {
  const fazy = [
    { osie: { security: { zgloszone: 3, obronione: 2, obalone: 1, obnizone: 1, bez_glosow: 0, do_naprawy: 2, naprawione: 2 } } },
    { osie: { security: { zgloszone: 1, obronione: 1, obalone: 0, obnizone: 0, bez_glosow: 0, do_naprawy: null, naprawione: null },
      'test-coverage': { zgloszone: 2, obronione: 2, obalone: 0, obnizone: 0, bez_glosow: 0, do_naprawy: 2, naprawione: 1 } } },
    { osie: null },
  ]
  /** @param {string} id @param {string} os @param {string | null} kubelek */
  const watek = (id, os, kubelek) => ({ id, os, ucieczka: kubelek ? { kubelek } : null })
  const runy = [
    { zadanie: 'z', start: '2026-12-01', pr: { klasy: [watek('t1', 'security', 'nowy'), watek('t2', 'test', 'nowy'), watek('t3', 'security', 'obalone-sceptyk')] } },
    { zadanie: 'z', start: '2026-12-02', pr: { klasy: [watek('t1', 'security', 'kod-tury-PR'), watek('t4', 'correctness', 'review-P1P2'), watek('t5', 'brak', 'nowy')] } },
  ]
  const { osie, sceptyk } = skutecznoscRecenzentow(fazy, runy)
  /** @param {string} nazwa */
  const os = (nazwa) => osie.find((w) => w.os === nazwa)
  assert.deepEqual(osie.map((w) => w.os), ['correctness', 'security', 'test-coverage'])
  assert.deepEqual(os('security'), {
    os: 'security', zgloszone: 4, obronione: 3, obalone: 1, obnizone: 1, bez_glosow: 0, do_naprawy: 2, naprawione: 2,
    przepuszczone: 1, wrocily: 0, obalone_u_bota: 1, fazy_z_danymi: 2, fazy_z_fixem: 1,
  })
  assert.equal(os('test-coverage')?.przepuszczone, 1)
  assert.equal(os('test-coverage')?.naprawione, 1)
  assert.equal(os('correctness')?.wrocily, 1)
  assert.deepEqual(sceptyk, { obalone: 1, obalone_u_bota: 1 })
})
