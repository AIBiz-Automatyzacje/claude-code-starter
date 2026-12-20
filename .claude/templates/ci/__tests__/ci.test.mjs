// Szablon CI projektu (punkt 2 listy testów, 20.12.2026): plik jest poprawnym workflowem, nazwa checka zgadza się
// z instrukcją ochrony gałęzi, a bramki biegną na PR-ze od punktu rozejścia z gałęzią docelową.
//
// Uruchomienie:  node --test .claude/templates/ci/__tests__/ci.test.mjs

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { parse } from 'yaml'

const KATALOG = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const tekst = readFileSync(resolve(KATALOG, 'ci.yml'), 'utf8')
const readme = readFileSync(resolve(KATALOG, 'README.md'), 'utf8')
/** @type {any} */
const ci = parse(tekst)

test('ci.yml: PR i push na main, tylko odczyt repo, bez anulowania przebiegow na main', () => {
  assert.deepEqual(Object.keys(ci.on).sort(), ['pull_request', 'push'])
  assert.deepEqual(ci.on.push.branches, ['main'])
  assert.deepEqual(ci.permissions, { contents: 'read' })
  assert.equal(ci.concurrency['cancel-in-progress'], "${{ github.event_name == 'pull_request' }}")
})

test('nazwa checka „sprawdzenie” jest ta sama w workflowie i w instrukcji ochrony galezi', () => {
  assert.deepEqual(Object.keys(ci.jobs), ['sprawdzenie'])
  assert.equal(ci.jobs.sprawdzenie.name, 'sprawdzenie')
  assert.match(readme, /wpisz `sprawdzenie`/)
})

test('kroki: pelna historia, skrypty z package.json, bramki tylko na PR od merge-base', () => {
  const kroki = ci.jobs.sprawdzenie.steps
  assert.equal(kroki[0].with['fetch-depth'], 0)
  const skrypty = kroki.find((/** @type {any} */ k) => k.name === 'Typecheck, lint, testy i build')
  assert.match(skrypty.run, /for skrypt in typecheck lint test build/)
  const bramki = kroki.find((/** @type {any} */ k) => k.name === 'Bramki domknięcia')
  assert.equal(bramki.if, "github.event_name == 'pull_request'")
  assert.match(bramki.run, /git merge-base "origin\/\$\{\{ github\.base_ref \}\}" HEAD/)
  assert.match(bramki.run, /node \.claude\/scripts\/bramki\/bramki\.mjs --baza "\$baza"/)
  assert.match(bramki.run, /exit "\$kod"/)
})

test('instrukcja: bez wymaganej akceptacji i bez blokady pushy administratora (dev-pr wypycha na main po merge)', () => {
  assert.match(readme, /\*\*Require a pull request before merging\*\* i \*\*Do not allow bypassing the above settings\*\* zostaw odznaczone/)
  assert.match(readme, /bez `--admin`/)
})
