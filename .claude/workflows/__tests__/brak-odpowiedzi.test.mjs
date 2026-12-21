// Agent bez wyniku (limit konta, przeciazenie API): reviewer bez odpowiedzi to os niesprawdzona, a STOP kaze wznowic ten sam run.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/brak-odpowiedzi.test.mjs
//
// DLACZEGO: wf_4931f66f-ecb (dashboard, 2026-08-17). Limit polozyl wszystkich 8 reviewerow; review policzylo „z 0 findingow
// potwierdzono 0” i doszlo do zapisu raportu, a STOP mowil „findingi zweryfikowane” i „odpal SWIEZY run”.
// Testy wykonuja CALY skrypt workflowu z podstawionymi agentami (bez modelu), wiec lapia tez kolejnosc krokow.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const KATALOG = dirname(fileURLToPath(import.meta.url))
const SCIEZKA = 'docs/active/zadanie'

/** @typedef {{ label: string }} Opcje */
/** @typedef {(label: string, nr: number) => unknown} Agent */
/** @typedef {Record<string, any>} Wynik */

/**
 * @param {string} plik @param {unknown} args @param {Agent} odpowiedz nr = ktore to wywolanie tej etykiety
 * @param {(nazwa: string) => unknown} [podWorkflow]
 * @returns {Promise<{ wynik: Wynik, etykiety: string[], logi: string[] }>}
 */
async function uruchom(plik, args, odpowiedz, podWorkflow = () => null) {
  const kod = readFileSync(resolve(KATALOG, '..', plik), 'utf8').replace('export const meta', 'const meta')
  /** @type {string[]} */
  const etykiety = []
  /** @type {string[]} */
  const logi = []
  const agent = async (/** @type {string} */ _polecenie, /** @type {Opcje} */ { label }) => {
    etykiety.push(label)
    return odpowiedz(label, etykiety.filter((e) => e === label).length)
  }
  const parallel = (/** @type {(() => Promise<unknown>)[]} */ thunki) => Promise.all(thunki.map((t) => t().catch(() => null)))
  // eslint-disable-next-line no-new-func -- skrypt workflowu z tego repo, nie z inputu
  const skrypt = new Function('args', 'agent', 'parallel', 'phase', 'log', 'workflow', `return (async () => {${kod}\n})()`)
  const wynik = await skrypt(args, agent, parallel, () => {}, (/** @type {string} */ l) => logi.push(l), async (/** @type {string} */ n) => podWorkflow(n))
  return { wynik, etykiety, logi }
}

const SCRIBE = { fazaNumer: 1, findings: [], liczniki: { p1: 0, p2: 0, p3: 0, operator: 0, decyzje: 0 }, severityGate: 'CZYSTE', raportSciezka: 'r.md', e2e: { passed: 0, failed: 0, skipped: 0 } }
/** @param {Agent} reviewer @returns {Promise<{ wynik: Wynik, etykiety: string[], logi: string[] }>} */
const review = (reviewer) => uruchom('dev-docs-review-wf.js', { sciezka: SCIEZKA, faza: 1 }, (label, nr) => {
  if (label.startsWith('scribe:')) return SCRIBE
  if (label.startsWith('review:e2e')) return { findings: [], przebiegi: [] }
  if (label.startsWith('review:')) return reviewer(label, nr)
  return null
})
const czysty = { findings: [] }
/** @param {string[]} etykiety @returns {string[]} */
const osie = (etykiety) => etykiety.filter((e) => e.startsWith('review:') && !e.startsWith('review:e2e'))

test('review: komplet odpowiedzi — kazda os raz, raport powstaje, bez flagi', async () => {
  const { wynik, etykiety } = await review(() => czysty)
  assert.ok(osie(etykiety).length >= 4)
  assert.equal(new Set(osie(etykiety)).size, osie(etykiety).length, 'bez ponowien')
  assert.ok(etykiety.includes('scribe:faza-1'))
  assert.equal(wynik.brakReviewerow, undefined)
})

test('review: jeden reviewer bez wyniku — ponawiany tylko on, a jego finding trafia do weryfikacji pod wlasna osia', async () => {
  const finding = { severity: 'P1', typ: 'KOD', plik: 'src/a.ts:1', opis: 'brak autoryzacji' }
  const { wynik, etykiety, logi } = await review((label, nr) => (label !== 'review:security' ? czysty : nr === 1 ? null : { findings: [finding] }))
  assert.deepEqual(osie(etykiety).filter((e, i, t) => t.indexOf(e) !== i), ['review:security'])
  assert.equal(etykiety.filter((e) => e.startsWith('verify:src/a.ts')).length, 3, 'P1 z ponowienia idzie do sceptykow')
  assert.ok(logi.some((l) => /bez wyniku: security — ponawiam raz/.test(l)))
  assert.equal(wynik.brakReviewerow, undefined)
})

test('review: jeden reviewer bez wyniku takze po ponowieniu — faza niesprawdzona, bez weryfikacji i raportu', async () => {
  const { wynik, etykiety } = await review((label) => (label === 'review:security' ? null : czysty))
  assert.deepEqual(wynik.brakReviewerow.osie, ['security'])
  assert.equal(wynik.severityGate, 'BLOKUJE')
  assert.equal(etykiety.filter((e) => e === 'review:security').length, 2, 'dokladnie jedno ponowienie')
  assert.ok(!etykiety.some((e) => /^(scribe|verify|dedup)/.test(e)))
})

test('review (wf_4931f66f-ecb): limit kladzie wszystkich — faza niesprawdzona zamiast „0 findingow”', async () => {
  const { wynik, etykiety, logi } = await uruchom('dev-docs-review-wf.js', { sciezka: SCIEZKA, faza: 1 }, () => null)
  assert.equal(wynik.brakReviewerow.osie.length, wynik.brakReviewerow.zIlu)
  assert.ok(!etykiety.some((e) => e.startsWith('scribe')))
  assert.ok(!logi.some((l) => /potwierdzono 0/.test(l)))
})

// ── Autopilot ──
/** @param {Record<string, unknown>} faza @returns {Wynik} */
const stan = (faza) => ({
  nazwaZadania: 'zadanie', branch: { aktualny: 'f', wymagany: 'f', zgodny: true }, zrodloStanu: 'state-json', rozbieznosci: [],
  fazy: [{ numer: 1, nazwa: 'A', execute: 'done', review: 'pending', fix: 'none', otwarteFindingi: [], baza: 'abc1234', ...faza }],
  zakonczenie: { walidacja: 'pending', complete: 'pending', compound: 'pending' }, bazaZielona: null, walidacjaTesty: null,
  wejscie: { zmiany: [], doctorKod: 0, doctorWynik: 'OK', kodJakPrzyTescie: null, decyzje: { glowna: 'main', katalog: false, linie: [] }, blokery: { checklista: null, blokery: [] } },
})
/** @param {Record<string, unknown>} faza @param {(nazwa: string) => unknown} pod */
const autopilot = (faza, pod) => uruchom('dev-autopilot-wf.js', SCIEZKA, (label) => {
  if (label === 'bootstrap') return stan(faza)
  if (label === 'start:testy') return { wynik: 'PASS', sha: 'abc1234', komenda: 'npm test', bledy: [] }
  if (label.startsWith('e2e:start')) return { status: 'pominieto', serwer: 'brak', scenariusze: 0, detal: '', naprawa: '', bazaE2e: false, stanZapisany: true, stdout: '' }
  if (label === 'warmup:vitest') return { status: 'zbedne', detal: 'brak' }
  return null
}, pod)
/** @param {Wynik} w */
const wznowienie = (w) => {
  assert.equal(w.status, 'STOP')
  assert.match(w.powod, /Najczestsza przyczyna to limit konta/)
  assert.match(w.naprawa, /wznow TEN SAM run w tej samej sesji.*resumeFromRunId: "<runId tego runu>", args: "docs\/active\/zadanie"/)
}

test('autopilot: review bez reviewerow — STOP mowi wprost, ze kod nie jest sprawdzony, i kaze wznowic ten sam run', async () => {
  const { wynik, etykiety } = await autopilot({}, () => ({ findings: [], brakReviewerow: { osie: ['security', 'correctness'], zIlu: 6 } }))
  wznowienie(wynik)
  assert.match(wynik.powod, /^Faza 1: kod NIE jest sprawdzony — 2 z 6 reviewerow nie oddalo wyniku mimo ponowienia \(security, correctness\); review pozostaje pending/)
  assert.equal(wynik.fazyUkonczone, 0)
  assert.ok(!etykiety.some((e) => e.startsWith('fix:')))
})

test('autopilot: scribe, review, fix, execute i bootstrap bez wyniku — ta sama instrukcja wznowienia', async () => {
  const scribe = (await autopilot({}, () => ({ findings: [], scribeFail: true }))).wynik
  wznowienie(scribe)
  assert.match(scribe.powod, /^Faza 1: scribe padl 2x — kod sprawdzony/)
  wznowienie((await autopilot({}, () => null)).wynik)
  wznowienie((await autopilot({ review: 'done', fix: 'pending', otwarteFindingi: [{ severity: 'P2', typ: 'KOD', plik: 'a.ts:1', opis: 'x' }] }, () => null)).wynik)
  wznowienie((await autopilot({ execute: 'pending' }, () => ({ status: 'partial', iu: [], problem: 'builder(y) bez wyniku: IU-2', brakOdpowiedzi: true }))).wynik)
  wznowienie((await uruchom('dev-autopilot-wf.js', SCIEZKA, () => null)).wynik)
})

test('autopilot: pytanie blokera i zapisane domkniecie czesciowe nie udaja limitu — bez rady wznowienia', async () => {
  const bloker = (await autopilot({ execute: 'pending' }, () => ({ status: 'blocked', iu: [], problem: 'imie w mailu?' }))).wynik
  assert.equal(bloker.naprawa, undefined)
  assert.doesNotMatch(bloker.powod, /limit konta/)
  const czesciowe = (await autopilot({ execute: 'pending' }, () => ({ status: 'partial', iu: [], problem: 'builder(y) bez wyniku: IU-2', brakOdpowiedzi: true, iuUkonczone: ['IU-1'], czesciowe: { zacommitowano: true, commit: 'abc', schowek: null, plikiOdlozone: [] } }))).wynik
  assert.equal(czesciowe.naprawa, undefined)
  assert.match(czesciowe.powod, /swiezy run zacznie od przerwanej/)
})

test('execute-wf: planner i builder bez wyniku niosa flage brakOdpowiedzi', async () => {
  const args = { sciezka: SCIEZKA, faza: 1 }
  assert.equal((await uruchom('dev-docs-execute-wf.js', args, () => null)).wynik.brakOdpowiedzi, true)
  const plan = { poza: false, fale: [['IU-1']], baza: 'abc1234', iu: [{ id: 'IU-1', nazwa: 'A', agentType: 'feature-builder-data', pliki: ['src/a.ts'], prompt: 'p' }] }
  const builder = (await uruchom('dev-docs-execute-wf.js', args, (label) => (label.startsWith('planner') ? plan : null))).wynik
  assert.deepEqual([builder.status, builder.brakOdpowiedzi, builder.baza], ['partial', true, 'abc1234'])
})
