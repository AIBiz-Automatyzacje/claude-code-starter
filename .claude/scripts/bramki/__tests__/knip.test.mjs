// Odbior bramki knip: atrapa wypisuje nagrane wyjscie knip 6.38 (fixtures/knip-*.json). Trafienia tylko w plikach fazy,
// reszta = zastane (liczba). Przejscie -> nieuzywany eksport -> porazka knip/exports z linia -> przejscie.

import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { zmianyFazy } from '../diff.mjs'
import { bramkaKnip } from '../knip.mjs'
import { wykryjNarzedzia } from '../narzedzia.mjs'
import { argumentyAtrapy, atrapa, commit, noweRepo, usun, zapisz } from './repo-testowe.mjs'

const SUMA = 'export function suma(a: number, b: number): number {\n  if (a < 0) {\n    return 0\n  }\n  return a + b\n}\n'

/** @returns {{ repo: string, baza: string }} */
function projekt() {
  const repo = noweRepo()
  zapisz(repo, { '.gitignore': 'node_modules\n', 'knip.json': '{}\n', 'src/suma.ts': SUMA, 'src/suma.test.ts': '', 'src/suma.test-d.ts': '' })
  atrapa(repo, { nazwa: 'knip', znacznik: 'src/suma.ts', wzorzec: 'nieuzywana', naruszenie: 'knip-naruszenie.json', czyste: 'knip-czyste.json' })
  return { repo, baza: commit(repo, 'baza') }
}

/** @param {string} repo @param {string} baza */
function bramka(repo, baza) {
  const n = wykryjNarzedzia(repo).knip
  assert.ok(n.jest)
  return bramkaKnip(repo, n, zmianyFazy(repo, baza))
}

test('przejscie -> nieuzywany eksport w pliku fazy -> porazka knip/exports -> przejscie; problemy spoza fazy = zastane', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/suma.ts': `${SUMA}// faza\n` })
    assert.equal(bramka(repo, baza).status, 'ok')
    assert.equal(argumentyAtrapy(repo, 'knip'), '--production --reporter json --no-progress', 'drugi przebieg: kod uzywany tylko w testach')

    zapisz(repo, { 'src/suma.ts': `${SUMA}\nexport const nieuzywana = 1\n` })
    const w = bramka(repo, baza)
    assert.equal(w.status, 'porazka')
    assert.deepEqual(w.trafienia, [{ plik: 'src/suma.ts', linia: 8, regula: 'knip/exports', opis: 'exports: nieuzywana' }])
    assert.equal(w.zastane, 2, 'nieuzywane pliki testow sprzed fazy')

    zapisz(repo, { 'src/suma.ts': `${SUMA}// faza\n` })
    assert.equal(bramka(repo, baza).status, 'ok')
  } finally {
    usun(repo)
  }
})

test('paczka bazy tymczasowej nie jest trafieniem: uzywa jej tylko skrypt w .claude/, a domkniecie odinstalowaloby ja', () => {
  const { repo, baza } = projekt()
  try {
    const raport = JSON.stringify({ issues: [{ file: 'package.json', devDependencies: [{ name: '@electric-sql/pglite', line: 3 }, { name: 'zbedna', line: 4 }] }] })
    writeFileSync(join(repo, 'node_modules', '.bin', 'knip'), `#!/bin/sh\necho '${raport}'\nexit 1\n`)
    chmodSync(join(repo, 'node_modules', '.bin', 'knip'), 0o755)
    zapisz(repo, { 'package.json': '{}' })
    assert.deepEqual(bramka(repo, baza).trafienia.map((t) => t.opis), ['devDependencies: zbedna'])
  } finally {
    usun(repo)
  }
})

test('knip bez raportu JSON = blad', () => {
  const { repo, baza } = projekt()
  try {
    writeFileSync(join(repo, 'node_modules', '.bin', 'knip'), '#!/bin/sh\necho "ERROR: Unable to find package.json" >&2\nexit 2\n')
    chmodSync(join(repo, 'node_modules', '.bin', 'knip'), 0o755)
    const w = bramka(repo, baza)
    assert.equal(w.status, 'blad')
    assert.match(w.powod ?? '', /Unable to find package\.json/)

    // Config testow, ktory rzuca wyjatek: raport jest pelny, ale zywe testy sa w nim „nieuzywane”, a domkniecie by je skasowalo.
    writeFileSync(join(repo, 'node_modules', '.bin', 'knip'), `#!/bin/sh\necho '${raport([{ file: 'src/suma.test.ts', exports: [] }])}'\nexit 2\n`)
    assert.equal(bramka(repo, baza).status, 'blad')
  } finally {
    usun(repo)
  }
})

/**
 * Atrapa z osobnym raportem dla przebiegu produkcyjnego; raport poprzedza linia, ktora wypisuje konfiguracja projektu.
 * @param {string} repo @param {{ zwykly: string, produkcyjny: string }} wyjscia
 */
function atrapaDwochPrzebiegow(repo, { zwykly, produkcyjny }) {
  const bin = join(repo, 'node_modules', '.bin', 'knip')
  writeFileSync(bin, `#!/bin/sh\necho "injected env (3) from .env"\ncase "$*" in *--production*) echo '${produkcyjny}';; *) echo '${zwykly}';; esac\n`)
  chmodSync(bin, 0o755)
}

/** @param {{ file: string, exports: { name: string, line: number }[] }[]} issues */
const raport = (issues) => JSON.stringify({ issues })

// Audyt dashboardu: `describeReminder` zyl w projekcie tylko dzieki wlasnemu testowi, a zwykly knip liczyl test jako uzycie.
test('eksport uzywany tylko przez wlasny test = ostrzezenie, bez porazki; plik spoza fazy i pozycja zwyklego przebiegu nie', () => {
  const { repo } = projekt()
  try {
    zapisz(repo, { 'src/stare.ts': 'export const dawne = 1\n', 'src/stare.test.ts': "import { dawne } from './stare'\ndawne\n" })
    const baza = commit(repo, 'drugi modul')
    zapisz(repo, { 'src/suma.ts': `${SUMA}export const martwe = 1\n`, 'src/suma.test.ts': "import { suma } from './suma'\nsuma(1, 2)\n" })
    const martwe = { name: 'martwe', line: 7 }
    atrapaDwochPrzebiegow(repo, {
      zwykly: raport([{ file: 'src/suma.ts', exports: [martwe] }]),
      produkcyjny: raport([{ file: 'src/suma.ts', exports: [{ name: 'suma', line: 1 }, martwe] }, { file: 'src/stare.ts', exports: [{ name: 'dawne', line: 1 }] }]),
    })
    const w = bramka(repo, baza)
    assert.deepEqual(w.trafienia.map((t) => t.opis), ['exports: martwe'])
    assert.deepEqual(w.ostrzezenia, [{ plik: 'src/suma.ts', linia: 1, regula: 'knip/tylko-w-tescie', opis: 'suma — uzywa go tylko test src/suma.test.ts' }])

    atrapaDwochPrzebiegow(repo, { zwykly: raport([]), produkcyjny: raport([{ file: 'src/suma.ts', exports: [{ name: 'suma', line: 1 }] }]) })
    assert.deepEqual([bramka(repo, baza).status, bramka(repo, baza).ostrzezenia?.length], ['ok', 1])
  } finally {
    usun(repo)
  }
})

test('drugi przebieg bez raportu: wynik zwyklego zostaje, powod mowi, czego nie sprawdzono', () => {
  const { repo, baza } = projekt()
  try {
    atrapaDwochPrzebiegow(repo, { zwykly: raport([]), produkcyjny: 'ERROR: no production entries' })
    const w = bramka(repo, baza)
    assert.deepEqual([w.status, w.ostrzezenia], ['ok', undefined])
    assert.match(w.powod ?? '', /tylko w testach niesprawdzony.*no production entries/s)
  } finally {
    usun(repo)
  }
})
