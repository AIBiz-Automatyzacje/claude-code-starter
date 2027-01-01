// Stan CI pull requesta: padle checki z liniami bledow, bez checku bota recenzji. Ksztalt danych jak z `gh pr checks --json` i `gh run view
// --log-failed` (aa-exam PR #81, tresci zmienione).
//
// Uruchomienie:  node --test .claude/scripts/pr/__tests__/ci-pr.test.mjs

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { describe } from 'node:test'
import { fileURLToPath } from 'node:url'

import { TYTUL_OSTRZEZENIA_CI } from '../../bramki/uruchom.mjs'
import { linieBledow, LINII_NA_CHECK, ocenCi, stanCi } from '../ci-pr.mjs'

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'ci-pr.mjs')
const LINK = 'https://github.com/o/r/actions/runs/52359/job/16194'
const check = (/** @type {string} */ name, /** @type {string} */ bucket, link = LINK) => ({ name, bucket, link })
const LOG = [
  'quality\tTesty\t2026-12-28T18:36:01.1234567Z \u001B[32m✓\u001B[39m tests/route-error.test.tsx (7 tests) 208ms',
  'quality\tTesty\t2026-12-28T18:36:01.1234567Z {"level":50,"err":{"type":"DatabaseError"}}',
  'quality\tTesty\t2026-12-28T18:36:02.1234567Z \u001B[31m×\u001B[39m na pytaniu 2 z 4 wczytuje obrazki 159ms',
  'quality\tTesty\t2026-12-28T18:36:03.1234567Z  FAIL  tests/obrazki.test.tsx > Obrazki > na pytaniu 2 z 4 wczytuje obrazki',
  "quality\tTesty\t2026-12-28T18:36:03.1234567Z AssertionError: expected [] to deeply equal [ '/2.png' ]",
  "quality\tTesty\t2026-12-28T18:36:03.1234567Z AssertionError: expected [] to deeply equal [ '/2.png' ]",
  'quality\tTesty\t2026-12-28T18:36:03.1234567Z Zero problemow: 0 errors',
  'quality\tTesty\t2026-12-28T18:36:04.1234567Z ##[error]Process completed with exit code 1.',
].join('\n')
const LINIE = [
  '× na pytaniu 2 z 4 wczytuje obrazki 159ms',
  'FAIL  tests/obrazki.test.tsx > Obrazki > na pytaniu 2 z 4 wczytuje obrazki',
  "AssertionError: expected [] to deeply equal [ '/2.png' ]",
  '##[error]Process completed with exit code 1.',
]

describe('ocenCi', () => {
  test('stan z checkow projektu; check bota recenzji nie liczy sie w zadna strone', () => {
    const bot = check('CodeRabbit', 'pass', 'https://coderabbit.ai')
    assert.deepEqual(ocenCi([bot]), { stan: 'brak', padle: [], wToku: [] })
    assert.equal(ocenCi([bot, check('quality', 'pass'), check('docs', 'skipping')]).stan, 'zielone')
    assert.deepEqual(ocenCi([{ ...bot, bucket: 'pending' }, check('quality', 'pending')]), { stan: 'w-toku', padle: [], wToku: ['quality'] })
    assert.deepEqual(ocenCi([check('quality', 'fail'), check('build', 'pending'), check('deploy', 'cancel')]), {
      stan: 'czerwone', wToku: ['build'],
      padle: [{ nazwa: 'quality', link: LINK, linie: [] }, { nazwa: 'deploy', link: LINK, linie: [] }],
    })
  })
})

describe('linieBledow', () => {
  test('nazwa padlego testu i komunikat, bez zielonych testow, logow JSON, kolorow, czasu i powtorek', () => assert.deepEqual(linieBledow(LOG), LINIE))

  test('dlugi log: zostaje koniec z podsumowaniem runnera', () => {
    const dlugi = Array.from({ length: 40 }, (_, i) => `a\tb\t2026-12-28T18:36:04Z not ok ${i}`).join('\n')
    const linie = linieBledow(dlugi)
    assert.deepEqual([linie.length, linie.at(-1)], [LINII_NA_CHECK, 'not ok 39'])
  })
})

describe('stanCi', () => {
  /** @param {ReturnType<typeof check>[][]} kolejne @param {Record<string, { title?: string | null, message?: string }[]>} [adnotacje] */
  function zrodlo(kolejne, adnotacje = {}) {
    let teraz = 0
    let nr = 0
    /** @type {string[]} */
    const logi = []
    return {
      logi,
      czas: () => teraz,
      zegar: { teraz: () => teraz, spij: async (/** @type {number} */ ms) => { teraz += ms } },
      gh: {
        checki: async () => kolejne[Math.min(nr++, kolejne.length - 1)],
        log: async (/** @type {string} */ run, /** @type {string} */ zadanie) => { logi.push(`${run}/${zadanie}`); return LOG },
        adnotacje: async (/** @type {string} */ zadanie) => adnotacje[zadanie] ?? [],
      },
    }
  }

  test('czeka na koniec checkow, a log czyta tylko dla padlych zadan GitHub Actions', async () => {
    const z = zrodlo([[check('quality', 'pending')], [check('quality', 'pending')], [check('quality', 'fail'), check('inne-ci', 'fail', 'https://ci.example/1')]])
    const stan = await stanCi(z.gh, z.zegar, { czekajMin: 9, coS: 20 })
    assert.equal(stan.stan, 'czerwone')
    assert.deepEqual(stan.padle.map((p) => p.linie), [LINIE, []])
    assert.deepEqual([z.logi, z.czas()], [['52359/16194'], 40_000])
  })

  test('kontrola, ktora padla w zielonym checku, trafia do niesprawdzone; inne ostrzezenia i checki spoza Actions nie', async () => {
    const zielone = [check('bramki domknięcia', 'pass'), check('inne-ci', 'pass', 'https://ci.example/1')]
    const z = zrodlo([zielone], { 16194: [{ title: TYTUL_OSTRZEZENIA_CI, message: 'knip: kod 2' }, { title: null, message: 'Node 20 is deprecated' }] })
    assert.deepEqual(await stanCi(z.gh, z.zegar, { czekajMin: 0, coS: 20 }), { stan: 'zielone', padle: [], wToku: [], niesprawdzone: ['knip: kod 2'] })
    const bez = zrodlo([zielone])
    assert.deepEqual(await stanCi(bez.gh, bez.zegar, { czekajMin: 0, coS: 20 }), { stan: 'zielone', padle: [], wToku: [] })
  })

  test('koniec okna przy trwajacych checkach: w-toku; bez okna ani razu nie spi', async () => {
    const z = zrodlo([[check('quality', 'pending')]])
    assert.equal((await stanCi(z.gh, z.zegar, { czekajMin: 1, coS: 20 })).stan, 'w-toku')
    assert.equal(z.czas(), 60_000)
    const od = z.czas()
    await stanCi(z.gh, z.zegar, { czekajMin: 0, coS: 20 })
    assert.equal(z.czas(), od)
  })
})

describe('CLI', { skip: process.platform === 'win32' && 'atrapa gh to skrypt z shebangiem: na Windows ruszylby prawdziwy gh' }, () => {
  /** @param {string} trescGh @param {...string} argumenty */
  function uruchom(trescGh, ...argumenty) {
    const katalog = mkdtempSync(join(tmpdir(), 'ci-pr-'))
    try {
      writeFileSync(join(katalog, 'gh'), `#!${process.execPath}\nconst a = process.argv.slice(2).join(' ')\n${trescGh}`)
      chmodSync(join(katalog, 'gh'), 0o755)
      const w = spawnSync(process.execPath, [CLI, ...argumenty], { encoding: 'utf8', env: { ...process.env, PATH: `${katalog}:${process.env.PATH}` } })
      return { status: w.status, wynik: JSON.parse(w.stdout) }
    } finally {
      rmSync(katalog, { recursive: true, force: true })
    }
  }

  test('kod 1 z gh przy czerwonych checkach to nie blad: liczy sie JSON', () => {
    const gh = `if (a === 'pr checks 7 --json name,bucket,link') { process.stdout.write(${JSON.stringify(JSON.stringify([check('quality', 'fail')]))}); process.exit(1) }
if (a === 'run view 52359 --job 16194 --log-failed') process.stdout.write(${JSON.stringify(LOG)})`
    assert.deepEqual(uruchom(gh, '--pr', '7'), { status: 0, wynik: { stan: 'czerwone', padle: [{ nazwa: 'quality', link: LINK, linie: LINIE }], wToku: [] } })
  })

  test('ostrzezenia zielonego checku z API; blad ich odczytu nie psuje stanu CI', () => {
    const checki = `if (a.startsWith('pr checks')) process.stdout.write(${JSON.stringify(JSON.stringify([check('bramki domknięcia', 'pass')]))})\n`
    const adnotacje = JSON.stringify(JSON.stringify([{ title: TYTUL_OSTRZEZENIA_CI, message: 'sizeLimit: build padł' }]))
    const api = `else if (a === 'api repos/{owner}/{repo}/check-runs/16194/annotations?per_page=100') process.stdout.write(${adnotacje})`
    assert.deepEqual(uruchom(checki + api).wynik, { stan: 'zielone', padle: [], wToku: [], niesprawdzone: ['sizeLimit: build padł'] })
    assert.deepEqual(uruchom(`${checki}else { process.stderr.write('HTTP 403'); process.exit(1) }`).wynik, { stan: 'zielone', padle: [], wToku: [] })
  })

  test('PR bez checkow = brak; blad gh i zle argumenty nie udaja zielonego CI', () => {
    const blad = (/** @type {string} */ t) => `process.stderr.write(${JSON.stringify(t)}); process.exit(1)`
    assert.deepEqual(uruchom(blad("no checks reported on the 'x' branch")).wynik, { stan: 'brak', padle: [], wToku: [] })
    assert.deepEqual(uruchom(blad('HTTP 502')).wynik, { stan: 'blad', powod: 'gh pr checks: HTTP 502' })
    const zle = uruchom('', '--czekaj-min', '30')
    assert.deepEqual([zle.status, zle.wynik.stan], [2, 'blad'])
  })
})
