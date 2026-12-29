// Prosby o recenzje po limicie planu bota, na osi czasu z 28.12.2026: check-run „Review rate limited” o 12:16:31, potem trzy komentarze
// `@coderabbitai review` (dwa odbite bez nowego check-runu, trzeci przeszedl). GitHub i zegar sa podstawione.
//
// Uruchomienie:  node --test .claude/scripts/pr/__tests__/prosby.test.mjs

import assert from 'node:assert/strict'
import test, { describe } from 'node:test'

import { czekajNaBota } from '../bot.mjs'
import { BRAK_REAKCJI_MIN, MAKS_PROSB, planProsby, PROSBA, PRZERWA_BEZ_CZASU_MIN, ZAPAS_MIN } from '../prosby.mjs'

const CZUBEK = 'b1addf5f71787812fcee6d404163701cbeceb2a3'
const LIMIT_OD = '2026-12-28T12:16:31Z'
const CO_S = 30
const OKNO_MIN = 8

const chwila = (/** @type {number} */ min) => new Date(Date.parse(LIMIT_OD) + min * 60_000).toISOString()
const komunikat = (/** @type {number} */ min, /** @type {number | null} */ czekaj) => ({
  login: 'coderabbitai[bot]', created_at: chwila(-20), updated_at: chwila(min),
  body: `## Review limit reached${czekaj === null ? '' : `\n> **Or wait ${czekaj} minutes for your next included review.**`}`,
})
const prosba = (/** @type {number} */ min) => ({ login: 'operator', created_at: chwila(min), updated_at: chwila(min), body: PROSBA })
const poMinutach = (/** @type {number} */ ms) => Math.round((ms - Date.parse(LIMIT_OD)) / 60_000)

describe('planProsby: termin kolejnej prosby', () => {
  const plan = (/** @type {any[]} */ komentarze, /** @type {number} */ min) => {
    const p = planProsby({ komentarze, limitOd: LIMIT_OD, teraz: Date.parse(chwila(min)) })
    return { ...p, termin: poMinutach(p.termin) }
  }

  test('przed pierwsza prosba: czas z komunikatu plus zapas; bez czasu stala przerwa', () => {
    assert.deepEqual(plan([komunikat(0, 30)], 1), { prosby: 0, wyczerpane: false, czekaNaReakcje: false, termin: 30 + ZAPAS_MIN })
    assert.equal(plan([komunikat(0, null)], 1).termin, PRZERWA_BEZ_CZASU_MIN)
    assert.equal(plan([], 1).termin, PRZERWA_BEZ_CZASU_MIN)
  })

  test('po prosbie czekamy na reakcje; odmowa (nowszy komunikat) daje termin od nowego czasu', () => {
    assert.equal(plan([komunikat(0, 30), prosba(34)], 35).czekaNaReakcje, true)
    assert.equal(plan([komunikat(34.5, 12), prosba(34)], 35).czekaNaReakcje, true, 'pierwsza edycja podsumowania to jeszcze nie odmowa')
    assert.deepEqual(plan([komunikat(35, 12), prosba(34)], 37), { prosby: 1, wyczerpane: false, czekaNaReakcje: false, termin: 35 + 12 + ZAPAS_MIN })
  })

  test('brak reakcji na prosbe: po oknie reakcji stala przerwa od prosby', () => {
    assert.equal(plan([komunikat(0, 30), prosba(34)], 34 + BRAK_REAKCJI_MIN - 1).czekaNaReakcje, true)
    assert.deepEqual(plan([komunikat(0, 30), prosba(34)], 34 + BRAK_REAKCJI_MIN), { prosby: 1, wyczerpane: false, czekaNaReakcje: false, termin: 34 + PRZERWA_BEZ_CZASU_MIN })
  })

  test('licza sie tylko prosby po tym limicie i mlodsze niz 6 h, a rozmowa o prosbie nia nie jest', () => {
    const rozmowa = { ...prosba(5), body: `Napisz ${PROSBA}, gdy limit minie` }
    assert.equal(plan([prosba(-30), rozmowa, komunikat(0, 10)], 6).prosby, 0)
    const cztery = [10, 30, 50, 70].map(prosba)
    assert.equal(plan([...cztery, komunikat(71, 15)], 80).wyczerpane, true)
    assert.equal(plan([...cztery, komunikat(71, 15)], 80 + 24 * 60).wyczerpane, false, 'nastepnego dnia prosby licza sie od nowa')
  })
})

/**
 * Bot z limitem: prosba przed `wolneOd` = odmowa (edycja podsumowania, bez check-runu), po nim = check-run w toku i gotowa recenzja.
 * @param {{ wolneOd: number, czekaj?: number, milczy?: boolean, headRefOid?: string }} op
 */
function bot({ wolneOd, czekaj = 20, milczy = false, headRefOid = CZUBEK }) {
  let teraz = Date.parse(chwila(1))
  /** @type {any[]} */
  let komentarze = [komunikat(0, czekaj)]
  /** @type {any[]} */
  const statusy = [{ context: 'CodeRabbit', state: 'rate-limit', description: 'Review rate limited', created_at: LIMIT_OD }]
  /** @type {number[]} */
  const prosby = []
  return {
    prosby,
    zegar: { teraz: () => teraz, spij: async (/** @type {number} */ ms) => { teraz += ms } },
    zrodlo: {
      pr: async () => ({ number: 7, state: 'OPEN', headRefOid }),
      dataCommita: async () => chwila(-1),
      statusy: async () => statusy.filter((s) => Date.parse(s.created_at) <= teraz),
      komentarze: async () => komentarze.filter((k) => Date.parse(k.updated_at) <= teraz),
      recenzje: async () => [],
      popros: async () => {
        const min = (teraz - Date.parse(LIMIT_OD)) / 60_000
        prosby.push(Math.round(min))
        const k = prosba(min)
        komentarze = [...komentarze.filter((x) => milczy || min >= wolneOd || !x.login.startsWith('coderabbit')), k]
        if (min >= wolneOd) {
          statusy.push({ context: 'CodeRabbit', state: 'pending', description: 'Review in progress', created_at: chwila(min + 0.2) })
          statusy.push({ context: 'CodeRabbit', state: 'success', description: 'Finished', created_at: chwila(min + 3) })
        } else if (!milczy) komentarze.push(komunikat(min + 0.2, czekaj))
        return k
      },
    },
  }
}

/** Kolejne okna tej samej komendy, jak w agencie workflowu. @param {ReturnType<typeof bot>} b @param {number} okna */
async function oknami(b, okna) {
  const stany = []
  for (let i = 0; i < okna; i += 1) {
    const w = await czekajNaBota({ zrodlo: b.zrodlo, zegar: b.zegar, sha: CZUBEK, limitMin: OKNO_MIN, coS: CO_S, planuj: planProsby })
    stany.push(w)
    if (w.stan !== 'czeka-na-limit' && w.stan !== 'limit') break
  }
  return stany
}

test('planProsby: komunikat o limicie sprzed limitu tego czubka nie wyznacza terminu', () => {
  const teraz = Date.parse(chwila(1))
  const stary = planProsby({ komentarze: [komunikat(-90, 20)], limitOd: LIMIT_OD, teraz })
  assert.equal(stary.termin, Date.parse(chwila(20)), 'przerwa bez czasu, a nie termin z poprzedniego limitu')
  assert.equal(planProsby({ komentarze: [komunikat(-1, 30)], limitOd: LIMIT_OD, teraz }).termin, Date.parse(chwila(33)), 'komunikat tuz przed koncem check-runu jest tego limitu')
})

describe('czekajNaBota z --popros', () => {
  test('odmowy i w koncu recenzja: okna pamietaja termin z PR, kazda prosba idzie raz', async () => {
    const b = bot({ wolneOd: 60 })
    const stany = await oknami(b, 20)
    assert.deepEqual(b.prosby, [24, 48, 73])
    assert.equal(stany.at(-1)?.stan, 'gotowa')
    assert.ok(stany.slice(0, -1).every((w) => w.stan === 'czeka-na-limit' && Number(w.czekajMin) >= 1))
  })

  test('bot milczy na prosby: po MAKS_PROSB konczy stanem limit-recenzji z liczba prosb', async () => {
    const b = bot({ wolneOd: Infinity, milczy: true })
    const stany = await oknami(b, 40)
    assert.equal(b.prosby.length, MAKS_PROSB)
    assert.deepEqual([stany.at(-1)?.stan, stany.at(-1)?.prosby], ['limit-recenzji', MAKS_PROSB])
    assert.match(String(stany.at(-1)?.powod), /prosb o recenzje: 4, wszystkie bez skutku/)
  })

  test('bez zgody (bez planuj) i dla commita, ktory nie jest czubkiem PR: zadnej prosby', async () => {
    const bezZgody = bot({ wolneOd: 0 })
    assert.equal((await czekajNaBota({ zrodlo: bezZgody.zrodlo, zegar: bezZgody.zegar, sha: CZUBEK, limitMin: OKNO_MIN, coS: CO_S })).stan, 'limit-recenzji')
    const innyCzubek = bot({ wolneOd: 0, headRefOid: 'c'.repeat(40) })
    assert.equal((await oknami(innyCzubek, 3)).at(-1)?.stan, 'limit-recenzji')
    assert.deepEqual([bezZgody.prosby, innyCzubek.prosby], [[], []])
  })

  test('nowa prosba jeszcze niewidoczna na liscie komentarzy nie daje drugiej pod rzad', async () => {
    const b = bot({ wolneOd: 0 })
    const { komentarze } = b.zrodlo
    b.zrodlo.komentarze = async () => (await komentarze()).filter((k) => k.body !== PROSBA)
    b.zrodlo.statusy = async () => [{ context: 'CodeRabbit', state: 'rate-limit', description: 'Review rate limited', created_at: LIMIT_OD }]
    await czekajNaBota({ zrodlo: b.zrodlo, zegar: b.zegar, sha: CZUBEK, limitMin: 28, coS: CO_S, planuj: planProsby })
    assert.deepEqual(b.prosby, [24])
  })

  test('tresc prosby to zwykla recenzja w ramach planu', () => assert.equal(PROSBA, '@coderabbitai review'))
})
