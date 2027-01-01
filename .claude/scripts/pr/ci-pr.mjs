#!/usr/bin/env node
// Checki CI pull requesta: ktore padly i czego dotycza (28.12.2026, aa-exam PR #81: petla tur widziala czerwone CI, ale lista padlych
// testow nie docierala ani do agenta naprawczego, ani do sesji; vibersi PR #59: PR stal czerwony, dopoki operator nie zajrzal).
// Check bota recenzji pomijamy: jego stan czyta czekaj-na-bota.mjs. Tylko odczyt GitHuba przez `gh`.
//
// Uzycie: node .claude/scripts/pr/ci-pr.mjs [--pr <numer>] [--czekaj-min 0, najwyzej 9] [--co-s 20]
//   bez --pr: PR biezacej galezi; --czekaj-min: czeka, az checki sie skoncza, najwyzej tyle minut.
// Wynik: jedna linia JSON { stan, padle: [{ nazwa, link, linie }], wToku: [nazwy], niesprawdzone?: [teksty] } albo { stan: 'blad', powod }.
//   stan: zielone | czerwone | w-toku | brak (PR bez checkow poza botem) | blad
//   niesprawdzone = kontrole, ktore padly w zielonym checku i niczego nie sprawdzily (ostrzezenia bramki.mjs); pole tylko, gdy sa
//   linie = linie bledow z logu padlego zadania GitHub Actions (najwyzej LINII_NA_CHECK); pusta lista = log niedostepny albo inne CI
// Kod wyjscia: 0 = stan ustalony, 2 = zle argumenty.

import { execFile } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { setTimeout as spij } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'

import { TYTUL_OSTRZEZENIA_CI } from '../bramki/uruchom.mjs'
import { LOGIN_BOTA } from './bot.mjs'

const KOD_ZLYCH_ARGUMENTOW = 2
const CZEKAJ_NAJWYZEJ_MIN = 9
const CO_S_DOMYSLNIE = 20
const LIMIT_WYWOLANIA_GH_MS = 60_000
export const LINII_NA_CHECK = 15
const ZNAKOW_NA_LINIE = 300
/** Log konczy sie podsumowaniem runnera, wiec z dlugiego logu bierzemy koniec. */
const CHECKOW_Z_LOGIEM = 5

/** Linia mowiaca, co padlo: runnery testow, tsc, eslint, pytest, komunikat GitHub Actions. */
const LINIA_BLEDU = /\bFAIL(?:ED|URE)?\b|\bnot ok\b|[✕✖✘×✗]|\b[A-Za-z]*Error\b|\berror\b|##\[error\]|\bAssertion/i
/** Zielone testy z „error” w nazwie, logi aplikacji w JSON-ie (aa-exam: 11 z 25 linii) i liczniki bez bledow. */
const LINIA_SZUMU = /^(?:[✓✔]|ok \d|\{)|\b0 (?:errors?|failed|failures?)\b|node:internal|npm (?:ERR!|error) (?:A complete log|Lifecycle)/i
/** Kolory terminala i znacznik czasu, ktory GitHub dokleja do kazdej linii logu. */
// eslint-disable-next-line no-control-regex -- sekwencje ANSI zaczynaja sie znakiem sterujacym
const KOLORY = /\u001B\[[0-9;]*[A-Za-z]/g
const CZAS_LINII = /^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/
const ZADANIE_ACTIONS = /\/actions\/runs\/(\d+)\/job\/(\d+)/

const wykonaj = promisify(execFile)

/** @typedef {{ name: string, bucket: string, link: string }} Check */
/** @typedef {{ nazwa: string, link: string, linie: string[] }} PadlyCheck */
/** @typedef {{ stan: 'zielone' | 'czerwone' | 'w-toku' | 'brak', padle: PadlyCheck[], wToku: string[], niesprawdzone?: string[] }} StanCi */
/** @typedef {{ title?: string | null, message?: string | null }} Adnotacja */

/**
 * @param {Check[]} checki z `gh pr checks --json name,bucket,link`
 * @returns {StanCi} padly check rozstrzyga takze wtedy, gdy inne jeszcze trwaja: naprawa nie musi na nie czekac
 */
export function ocenCi(checki) {
  const nasze = checki.filter((c) => !LOGIN_BOTA.test(c.name))
  const padle = nasze.filter((c) => c.bucket === 'fail' || c.bucket === 'cancel').map((c) => ({ nazwa: c.name, link: c.link, linie: [] }))
  const wToku = nasze.filter((c) => c.bucket === 'pending').map((c) => c.name)
  return { stan: padle.length ? 'czerwone' : wToku.length ? 'w-toku' : nasze.length ? 'zielone' : 'brak', padle, wToku }
}

/**
 * Linie bledow z `gh run view --log-failed` („<zadanie>\t<krok>\t<czas> <tresc>”), bez powtorek i kolorow, z konca logu.
 * @param {string} log
 * @returns {string[]}
 */
export function linieBledow(log) {
  const tresci = log.split('\n').map((l) => (l.split('\t').at(-1) ?? '').replace(KOLORY, '').replace(CZAS_LINII, '').trim())
  const bledy = [...new Set(tresci.filter((t) => LINIA_BLEDU.test(t) && !LINIA_SZUMU.test(t)))]
  return bledy.slice(-LINII_NA_CHECK).map((t) => t.slice(0, ZNAKOW_NA_LINIE))
}

/**
 * @param {{ checki: () => Promise<Check[]>, log: (run: string, zadanie: string) => Promise<string>, adnotacje: (zadanie: string) => Promise<Adnotacja[]> }} zrodlo
 * @param {{ teraz: () => number, spij: (ms: number) => Promise<void> }} zegar
 * @param {{ czekajMin: number, coS: number }} op
 * @returns {Promise<StanCi>}
 */
export async function stanCi(zrodlo, zegar, { czekajMin, coS }) {
  const koniec = zegar.teraz() + czekajMin * 60_000
  let checki = await zrodlo.checki()
  let stan = ocenCi(checki)
  while (stan.wToku.length && zegar.teraz() + coS * 1000 <= koniec) {
    await zegar.spij(coS * 1000)
    checki = await zrodlo.checki()
    stan = ocenCi(checki)
  }
  for (const p of stan.padle.slice(0, CHECKOW_Z_LOGIEM)) {
    const m = ZADANIE_ACTIONS.exec(p.link)
    if (m) p.linie = linieBledow(await zrodlo.log(m[1], m[2]))
  }
  const zielone = checki.filter((c) => c.bucket === 'pass').flatMap((c) => ZADANIE_ACTIONS.exec(c.link)?.[2] ?? [])
  const adnotacje = (await Promise.all(zielone.map((id) => zrodlo.adnotacje(id)))).flat()
  const niesprawdzone = adnotacje.filter((a) => a.title === TYTUL_OSTRZEZENIA_CI).map((a) => (a.message ?? '').slice(0, ZNAKOW_NA_LINIE))
  return niesprawdzone.length ? { ...stan, niesprawdzone } : stan
}

/** @param {string[]} argumenty @returns {Promise<{ stdout: string, blad: string | null }>} */
async function gh(argumenty) {
  try {
    const { stdout } = await wykonaj('gh', argumenty, { timeout: LIMIT_WYWOLANIA_GH_MS, maxBuffer: 64 * 1024 * 1024 })
    return { stdout, blad: null }
  } catch (e) {
    const { stdout, stderr } = /** @type {{ stdout?: unknown, stderr?: unknown }} */ (e)
    return { stdout: String(stdout ?? ''), blad: String(stderr ?? '').trim().split('\n')[0] || (e instanceof Error ? e.message : String(e)) }
  }
}

/** @param {string | null} numer */
function zrodloGh(numer) {
  return {
    async checki() {
      // Kod wyjscia != 0 przy czerwonych (1) i trwajacych (8) checkach jest normalny: liczy sie JSON na stdout.
      const { stdout, blad } = await gh(['pr', 'checks', ...(numer ? [numer] : []), '--json', 'name,bucket,link'])
      if (stdout.trim()) return JSON.parse(stdout)
      if (blad && !/no checks reported/i.test(blad)) throw new Error(`gh pr checks: ${blad}`)
      return []
    },
    /** @param {string} run @param {string} zadanie */
    async log(run, zadanie) {
      const { stdout, blad } = await gh(['run', 'view', run, '--job', zadanie, '--log-failed'])
      if (blad) process.stderr.write(`ci-pr: log zadania ${zadanie}: ${blad}\n`)
      return stdout
    },
    /** Id zadania Actions = id check-runu. Blad odczytu nie zmienia stanu CI. @param {string} zadanie @returns {Promise<Adnotacja[]>} */
    async adnotacje(zadanie) {
      const { stdout, blad } = await gh(['api', `repos/{owner}/{repo}/check-runs/${zadanie}/annotations?per_page=100`])
      if (blad) process.stderr.write(`ci-pr: ostrzezenia zadania ${zadanie}: ${blad}\n`)
      return blad || !stdout.trim() ? [] : JSON.parse(stdout)
    },
  }
}

/** @param {string | undefined} tekst @param {number} domyslnie @param {string} nazwa */
function liczba(tekst, domyslnie, nazwa) {
  const n = tekst === undefined ? domyslnie : Number(tekst)
  if (!Number.isFinite(n) || n < 0) throw new Error(`${nazwa}: oczekiwana liczba, jest „${tekst}”`)
  return n
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const wypisz = (/** @type {object} */ w) => process.stdout.write(`${JSON.stringify(w)}\n`)
  /** @type {{ pr: string | null, czekajMin: number, coS: number } | null} */
  let op = null
  try {
    const { values } = parseArgs({ options: { pr: { type: 'string' }, 'czekaj-min': { type: 'string' }, 'co-s': { type: 'string' } } })
    if (values.pr !== undefined && !/^\d+$/.test(values.pr)) throw new Error(`--pr: oczekiwany numer, jest „${values.pr}”`)
    const czekajMin = liczba(values['czekaj-min'], 0, '--czekaj-min')
    if (czekajMin > CZEKAJ_NAJWYZEJ_MIN) throw new Error(`--czekaj-min: najwyzej ${CZEKAJ_NAJWYZEJ_MIN} na wywolanie, jest ${czekajMin}`)
    op = { pr: values.pr ?? null, czekajMin, coS: liczba(values['co-s'], CO_S_DOMYSLNIE, '--co-s') }
  } catch (e) {
    wypisz({ stan: 'blad', powod: e instanceof Error ? e.message : String(e) })
    process.exitCode = KOD_ZLYCH_ARGUMENTOW
  }
  if (op) {
    try {
      wypisz(await stanCi(zrodloGh(op.pr), { teraz: () => Date.now(), spij: (ms) => spij(ms) }, op))
    } catch (e) {
      wypisz({ stan: 'blad', powod: e instanceof Error ? e.message : String(e) })
    }
  }
}
