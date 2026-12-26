// Szablon CI projektu (punkt 2 listy testów, 20.12.2026): plik jest poprawnym workflowem, nazwa checka zgadza się
// z instrukcją ochrony gałęzi, kontrole biegną naraz, a końcowy check nie przepuszcza żadnej porażki.
//
// Uruchomienie:  node --test .claude/templates/ci/__tests__/ci.test.mjs

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { parse } from 'yaml'

import { NA_WINDOWS } from '../../../scripts/system/platforma.mjs'

const KATALOG = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const tekst = readFileSync(resolve(KATALOG, 'ci.yml'), 'utf8')
const readme = readFileSync(resolve(KATALOG, 'README.md'), 'utf8')
/** @type {any} */
const ci = parse(tekst)

const kontrole = ['zakres', 'statyka', 'testy', 'bramki']
/** @param {string} job @param {string} nazwa @returns {any} */
const krok = (job, nazwa) => ci.jobs[job].steps.find((/** @type {any} */ k) => k.name === nazwa)

/**
 * Krok „Wynik wszystkich kontroli” uruchomiony tak jak na GitHubie.
 * @param {Record<string, string>} wyniki job -> result
 */
function koncowyWynik(wyniki) {
  const needs = Object.fromEntries(kontrole.map((k) => [k, { result: wyniki[k] ?? 'success', outputs: {} }]))
  return spawnSync('bash', ['-e', '-o', 'pipefail', '-c', krok('sprawdzenie', 'Wynik wszystkich kontroli').run], { encoding: 'utf8', env: { ...process.env, WYNIKI: JSON.stringify(needs) } }).status
}

test('ci.yml: PR i push na main bez filtra sciezek, tylko odczyt repo, bez anulowania przebiegow na main', () => {
  assert.deepEqual(ci.on, { pull_request: null, push: { branches: ['main'] } })
  assert.deepEqual(ci.permissions, { contents: 'read', actions: 'read' })
  assert.equal(ci.concurrency['cancel-in-progress'], "${{ github.event_name == 'pull_request' }}")
})

test('check „sprawdzenie” czeka na wszystkie joby, biegnie zawsze i ma te sama nazwe w instrukcji ochrony galezi', () => {
  assert.deepEqual(Object.keys(ci.jobs), [...kontrole, 'sprawdzenie'])
  const { name, needs, if: warunek } = ci.jobs.sprawdzenie
  assert.deepEqual([name, needs, warunek], ['sprawdzenie', kontrole, 'always()'])
  assert.match(readme, /wpisz `sprawdzenie`/)
})

test('sprawdzenie: czerwone przy porazce, anulowaniu i bez wyniku zakresu; joby pominiete przez zakres przechodza', { skip: NA_WINDOWS && 'krok biegnie na ubuntu' }, () => {
  assert.equal(koncowyWynik({}), 0)
  assert.equal(koncowyWynik({ statyka: 'skipped', testy: 'skipped', bramki: 'skipped' }), 0)
  assert.equal(koncowyWynik({ testy: 'failure' }), 1)
  assert.equal(koncowyWynik({ bramki: 'cancelled' }), 1)
  assert.equal(koncowyWynik({ zakres: 'failure', statyka: 'skipped', testy: 'skipped', bramki: 'skipped' }), 1)
  assert.equal(koncowyWynik({ zakres: 'skipped' }), 1)
})

test('slad zielonej kontroli powstaje po sprawdzeniu wynikow i ma nazwe, ktorej szuka skrypt zakresu', () => {
  const kroki = ci.jobs.sprawdzenie.steps
  const slad = kroki.findIndex((/** @type {any} */ k) => k.uses?.startsWith('actions/upload-artifact@'))
  assert.ok(slad > kroki.indexOf(krok('sprawdzenie', 'Wynik wszystkich kontroli')))
  assert.equal(kroki[slad].with.name, 'zielone-${{ needs.zakres.outputs.drzewo }}')
  assert.match(readFileSync(resolve(KATALOG, '../../scripts/bramki/ci.mjs'), 'utf8'), /artifacts\?name=zielone-\$\{skrot\}/)
})

test('joby po zakresie biegna naraz; statyka i bramki tylko w pelnej kontroli, bramki od merge-base i bez Strykera', () => {
  assert.deepEqual(['statyka', 'testy', 'bramki'].map((j) => ci.jobs[j].needs), ['zakres', 'zakres', 'zakres'])
  assert.equal(ci.jobs.statyka.if, "needs.zakres.outputs.tryb == 'pelny'")
  assert.equal(ci.jobs.testy.if, "needs.zakres.outputs.testy == 'true'")
  assert.equal(ci.jobs.bramki.if, "github.event_name == 'pull_request' && needs.zakres.outputs.tryb == 'pelny'")
  assert.equal(ci.jobs.zakres.steps[0].with['fetch-depth'], 0)
  assert.match(krok('statyka', 'Typecheck, lint i build').run, /for skrypt in typecheck lint build/)
  const { run } = krok('bramki', 'Bramki domknięcia')
  assert.match(run, /git merge-base "origin\/\$GALAZ_DOCELOWA" HEAD/)
  assert.match(run, /node \.claude\/scripts\/bramki\/bramki\.mjs --baza "\$baza" --bez-strykera/)
  assert.match(run, /exit "\$kod"/)
})

test('akcje przypiete do dokladnych wersji, instalacja tylko z pliku blokady', () => {
  const akcje = Object.values(ci.jobs).flatMap((/** @type {any} */ j) => j.steps).flatMap((/** @type {any} */ k) => k.uses ?? [])
  for (const a of akcje) assert.match(a, /@v\d+\.\d+\.\d+$/)
  const { run } = krok('testy', 'Instalacja zależności')
  for (const polecenie of ['pnpm install --frozen-lockfile', 'bun install --frozen-lockfile', 'yarn install --immutable', 'npm ci']) assert.ok(run.includes(polecenie), polecenie)
})

test('instrukcja: bez wymaganej akceptacji i bez blokady pushy administratora (dev-pr wypycha na main po merge)', () => {
  assert.match(readme, /\*\*Require a pull request before merging\*\* i \*\*Do not allow bypassing the above settings\*\* zostaw odznaczone/)
  assert.match(readme, /bez `--admin`/)
})
