// Test CLI bramek na projekcie-fixture: prawdziwy ESLint i tsc szablonu, migracje w gicie, atrapy knip/size-limit/Stryker/vitest
// z nagranym wyjsciem. Wynik JSON {bramka: {status, sekundy, trafienia}}; kod 1 przy porazce, 0 bez porazki, 2 przy zlych argumentach.

import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { wariantMa } from '../narzedzia.mjs'
import { TYTUL_OSTRZEZENIA_CI } from '../uruchom.mjs'
import { FIXTURES, atrapa, commit, git, noweRepo, usun, zapisz } from './repo-testowe.mjs'

const CLI = resolve(FIXTURES, '..', '..', 'bramki.mjs')
const NODE_MODULES_SZABLONU = resolve(FIXTURES, '..', '..', '..', '..', '..', 'node_modules')
const BRAMKI = ['typecheck', 'eslint', 'formatowanie', 'polskieZnaki', 'testyTypow', 'knip', 'kopie', 'sizeLimit', 'stack', 'migracje', 'migracjeSuma', 'testyUsuniete', 'akceptacja', 'stryker']
const MIGRACJA = 'supabase/migrations/20260901000000_oferty.sql'
const KOD = 'export function wczytaj(tekst: string): unknown {\n  try {\n    return JSON.parse(tekst)\n  } catch (e) {\n    throw new Error(\'zly JSON\', { cause: e })\n  }\n}\n'

/** @param {string[]} argumenty @param {NodeJS.ProcessEnv} [env] */
function cli(argumenty, env = process.platform === 'win32' ? process.env : { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` }) {
  const p = spawnSync(process.execPath, [CLI, ...argumenty], { encoding: 'utf8', env })
  return { kod: p.status, wynik: p.stdout ? JSON.parse(p.stdout) : null, stderr: p.stderr }
}

/** @returns {{ repo: string, baza: string }} projekt z narzedziami: ESLint i tsc prawdziwe, reszta atrapy */
function projekt() {
  const repo = noweRepo()
  zapisz(repo, {
    '.gitignore': 'node_modules\nreports\n',
    'eslint.config.js': "import js from '@eslint/js'\nexport default [{ files: ['**/*.js'], ...js.configs.recommended }]\n",
    'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, noEmit: true, target: 'es2023', module: 'nodenext', types: [] }, include: ['src'] }),
    'knip.json': '{}\n',
    '.size-limit.json': '[]\n',
    'stryker.config.json': '{}\n',
    [MIGRACJA]: 'create table oferty (id int);\n',
    'src/stary.ts': 'export const stary = 1\n',
  })
  // node_modules projektu: @eslint/js szablonu, eslint i tsc przez skrypt exec (shim pnpm liczy sciezki od $0, dowiazanie by go zepsulo)
  mkdirSync(join(repo, 'node_modules', '@eslint'), { recursive: true })
  symlinkSync(join(NODE_MODULES_SZABLONU, '@eslint', 'js'), join(repo, 'node_modules', '@eslint', 'js'), 'junction')
  mkdirSync(join(repo, 'node_modules', '.bin'))
  for (const bin of ['eslint', 'tsc']) {
    writeFileSync(join(repo, 'node_modules', '.bin', bin), `#!/bin/sh\nexec "${join(NODE_MODULES_SZABLONU, '.bin', bin)}" "$@"\n`)
    chmodSync(join(repo, 'node_modules', '.bin', bin), 0o755)
  }
  atrapa(repo, { nazwa: 'knip', znacznik: 'src/stary.ts', wzorzec: 'nieuzywana', naruszenie: 'knip-naruszenie.json', czyste: 'knip-czyste.json' })
  atrapa(repo, { nazwa: 'size-limit', znacznik: 'src/stary.ts', wzorzec: 'duzy', naruszenie: 'size-limit-naruszenie.json', czyste: 'size-limit-czyste.json' })
  atrapa(repo, { nazwa: 'vitest', znacznik: 'src/stary.ts', wzorzec: 'zly-typ', naruszenie: 'vitest-typecheck-naruszenie.json', czyste: 'vitest-typecheck-czyste.json' })
  atrapa(repo, { nazwa: 'stryker', znacznik: 'src/stary.ts', wzorzec: 'slaby', naruszenie: 'stryker-przezyte.json', czyste: 'stryker-czyste.json', kodNaruszenia: 0, plikWyjscia: 'reports/mutation/mutation.json' })
  return { repo, baza: commit(repo, 'baza') }
}

test('faza czysta: kod 0, kazda bramka z polami status, sekundy, trafienia; nieobecne dane = brak/pominieta', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/json.ts': KOD })
    const { kod, wynik, stderr } = cli(['--baza', baza, '--projekt', repo])
    assert.equal(kod, 0, stderr)
    assert.deepEqual(Object.keys(wynik), BRAMKI)
    for (const b of BRAMKI) {
      assert.deepEqual(Object.keys(wynik[b]).slice(0, 3), ['status', 'sekundy', 'trafienia'], b)
      assert.equal(typeof wynik[b].sekundy, 'number', b)
    }
    assert.deepEqual(BRAMKI.map((b) => [b, wynik[b].status]), [
      ['typecheck', 'ok'], ['eslint', 'ok'], ['formatowanie', 'pominieta'], ['polskieZnaki', 'ok'], ['testyTypow', 'pominieta'], ['knip', 'ok'], ['kopie', 'ok'], ['sizeLimit', 'ok'], ['stack', 'pominieta'], ['migracje', 'ok'],
      ['migracjeSuma', 'brak'], ['testyUsuniete', 'ok'], ['akceptacja', 'brak'], ['stryker', 'pominieta'],
    ])
  } finally {
    usun(repo)
  }
})

test('defekty mechaniczne: blad typu i edycja migracji z bazy -> kod 1, porazki z konkretna regula', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/json.ts': KOD.replace(': unknown', ': string').replace('JSON.parse(tekst)', '1'), [MIGRACJA]: 'create table oferty (id bigint);\n' })
    const { kod, wynik } = cli(['--baza', baza, '--projekt', repo])
    assert.equal(kod, 1)
    assert.deepEqual(wynik.typecheck.trafienia.map((/** @type {{ regula: string }} */ t) => t.regula), ['TS2322'])
    assert.deepEqual(wynik.migracje.trafienia.map((/** @type {{ plik: string }} */ t) => t.plik), [MIGRACJA])
  } finally {
    usun(repo)
  }
})

// Ocena szablonu 1.01.2027 (A7): kontrola, ktora padla, ma status `blad` i kod 0, wiec check w CI byl zielony bez slowa o niej.
test('GitHub Actions: kontrola, ktora padla, daje ostrzezenie na stderr w jednej linii i nadal kod 0; poza CI cisza', () => {
  const { repo, baza } = projekt()
  try {
    writeFileSync(join(repo, 'node_modules', '.bin', 'knip'), '#!/bin/sh\necho "Unable to load 100% vitest.config.ts" >&2\necho "druga linia" >&2\nexit 2\n')
    const srodowisko = process.platform === 'win32' ? process.env : { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` }
    const wCi = cli(['--baza', baza, '--projekt', repo], { ...srodowisko, GITHUB_ACTIONS: 'true' })
    assert.deepEqual([wCi.kod, wCi.wynik.knip.status], [0, 'blad'])
    assert.deepEqual(wCi.stderr.split('\n').filter((l) => l.startsWith('::')),
      [`::warning title=${TYTUL_OSTRZEZENIA_CI}::knip: knip: kod 2, Unable to load 100%25 vitest.config.ts%0Adruga linia`])
    assert.doesNotMatch(cli(['--baza', baza, '--projekt', repo], { ...srodowisko, GITHUB_ACTIONS: '' }).stderr, /::warning/)
  } finally {
    usun(repo)
  }
})

test('--posprzataj: kopia projektu po przerwanym Strykerze znika przed testami; drugi raz nie ma czego usuwac', () => {
  const { repo } = projekt()
  try {
    zapisz(repo, { '.stryker-tmp/sandbox-1/src/a.test.ts': 'x\n' })
    assert.deepEqual(cli(['--posprzataj', '--projekt', repo]).wynik, { usuniete: ['.'], zostaly: [] })
    assert.equal(existsSync(join(repo, '.stryker-tmp')), false)
    assert.deepEqual(cli(['--posprzataj', '--projekt', repo]).wynik, { usuniete: [], zostaly: [] })
  } finally {
    usun(repo)
  }
})

// Exam Platform 2026-12-30: faza stanela na pustej linii w pliku testu, a kopia projektu po zabitym Strykerze dala 1927 falszywych bledow ESLint.
test('--popraw-format: niesformatowany plik fazy i porzucony .stryker-tmp nie daja porazki; bez opcji format blokuje', () => {
  const { repo } = projekt()
  try {
    const bin = join(repo, 'node_modules', '.bin', 'prettier')
    writeFileSync(bin, `#!/bin/sh\nexec "${join(NODE_MODULES_SZABLONU, '.bin', 'prettier')}" "$@"\n`)
    chmodSync(bin, 0o755)
    zapisz(repo, { 'package.json': '{ "scripts": { "format:check": "prettier --check src" } }\n', '.prettierrc': '{ "semi": false, "singleQuote": true }\n' })
    const baza = commit(repo, 'formater')
    zapisz(repo, { 'src/json.ts': KOD.replace('  try {', '\n\n  try {'), '.stryker-tmp/sandbox-1/src/zepsuty.js': 'var x = ;\n' })
    const bez = cli(['--baza', baza, '--projekt', repo])
    assert.deepEqual([bez.kod, bez.wynik.formatowanie.status], [1, 'porazka'])
    zapisz(repo, { '.stryker-tmp/sandbox-1/src/zepsuty.js': 'var x = ;\n' })
    const { kod, wynik, stderr } = cli(['--baza', baza, '--projekt', repo, '--popraw-format'])
    assert.equal(kod, 0, stderr || JSON.stringify(wynik))
    assert.deepEqual([wynik.formatowanie.status, wynik.formatowanie.powod], ['ok', 'sformatowano: src/json.ts'])
    assert.equal(typeof wynik.formatowanie.sekundy, 'number')
    assert.equal(readFileSync(join(repo, 'src/json.ts'), 'utf8'), KOD)
    assert.equal(existsSync(join(repo, '.stryker-tmp')), false)
  } finally {
    usun(repo)
  }
})

test('tekst bez polskich znakow: kod 1 i trafienie bramki polskieZnaki; po dopisaniu wyjatku kod 0', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/etykieta.ts': "export const etykieta = 'Powod: brak'\n" })
    const { kod, wynik } = cli(['--baza', baza, '--projekt', repo])
    assert.equal(kod, 1)
    assert.deepEqual(Object.entries(wynik).filter(([, w]) => w.status === 'porazka').map(([b]) => b), ['polskieZnaki'])
    assert.deepEqual(wynik.polskieZnaki.trafienia.map((/** @type {{ plik: string, linia: number }} */ t) => [t.plik, t.linia]), [['src/etykieta.ts', 1]])
    zapisz(repo, { '.claude/projekt.json': '{ "polskieZnakiWyjatki": ["Powod: brak"] }\n' })
    assert.equal(cli(['--baza', baza, '--projekt', repo]).kod, 0)
  } finally {
    usun(repo)
  }
})

test('monorepo: pakiet z wlasnym narzedziem czyta wyjatki z korzenia projektu, trafienie wspolne liczone raz', () => {
  const { repo, baza } = projekt()
  try {
    const bin = 'packages/panel/node_modules/.bin'
    zapisz(repo, { 'packages/panel/package.json': '{}', 'packages/panel/tsconfig.json': '{ "files": [] }', [`${bin}/tsc`]: '#!/bin/sh\nexit 0\n', 'packages/panel/src/a.ts': "export const a = 'Haslo'\n" })
    chmodSync(join(repo, bin, 'tsc'), 0o755)
    assert.deepEqual(cli(['--baza', baza, '--projekt', repo]).wynik.polskieZnaki.trafienia.map((/** @type {{ plik: string }} */ t) => t.plik), ['packages/panel/src/a.ts'])
    zapisz(repo, { '.claude/projekt.json': '{ "polskieZnakiWyjatki": ["Haslo"] }\n' })
    // Kopia miedzy pakietem a korzeniem: widzi ja tylko przebieg korzenia, wiec trafienie jest jedno.
    zapisz(repo, { 'src/json.ts': KOD, 'packages/panel/src/json.ts': KOD.replaceAll('tekst', 'tresc') })
    const { wynik } = cli(['--baza', baza, '--projekt', repo])
    assert.equal(wynik.polskieZnaki.status, 'ok')
    assert.deepEqual(wynik.kopie.trafienia.map((/** @type {{ plik: string }} */ t) => t.plik), ['packages/panel/src/json.ts'])
  } finally {
    usun(repo)
  }
})

test('projekt bez narzedzi: wszystkie bramki narzedziowe = brak z powodem, kod 0', () => {
  const repo = noweRepo()
  try {
    const baza = git(repo, ['rev-parse', 'HEAD'])
    zapisz(repo, { 'package.json': '{"dependencies":{"react-dom":"19.0.0"}}', 'src/a.ts': 'export const a = 1\n' })
    const { kod, wynik } = cli(['--baza', baza, '--projekt', repo])
    assert.equal(kod, 0)
    // Wariant szablonu bez danego narzedzia (np. Expo bez limitu rozmiaru strony) nie zglasza jego braku.
    for (const [b, klucz] of /** @type {const} */ ([['typecheck', 'tsc'], ['eslint', 'eslint'], ['testyTypow', 'vitest'], ['knip', 'knip'], ['sizeLimit', 'sizeLimit'], ['stryker', 'stryker']])) {
      assert.equal(wynik[b].status, wariantMa(klucz) ? 'brak' : 'pominieta', b)
      assert.match(wynik[b].powod, wariantMa(klucz) ? /node_modules\/\.bin/ : /wariant szablonu/, b)
    }
  } finally {
    usun(repo)
  }
})

test('korzen bez package.json: braki zglasza pakiet w podkatalogu, a faza samego backendu ma bramki narzedziowe pominiete', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { 'frontend/package.json': '{"dependencies":{"react-dom":"19.0.0"}}' })
    const baza = commit(repo, 'baza')
    zapisz(repo, { 'backend/api.py': 'x = 1\n' })
    assert.equal(cli(['--baza', baza, '--projekt', repo]).wynik.knip.status, 'pominieta')
    zapisz(repo, { 'frontend/src/a.ts': 'export const a = 1\n' })
    const { wynik } = cli(['--baza', baza, '--projekt', repo])
    assert.deepEqual([wynik.knip.status, wynik.sizeLimit.status], ['brak', wariantMa('sizeLimit') ? 'brak' : 'pominieta'])
  } finally {
    usun(repo)
  }
})

test('--dopisz-sume tworzy supabase/migrations.sum; potem bramka migracjeSuma = ok', () => {
  const { repo, baza } = projekt()
  try {
    const dopisz = cli(['--dopisz-sume', '--projekt', repo])
    assert.equal(dopisz.kod, 0)
    assert.deepEqual(dopisz.wynik, { dopisane: ['20260901000000_oferty.sql'] })
    assert.match(readFileSync(join(repo, 'supabase', 'migrations.sum'), 'utf8'), /^[0-9a-f]{64} {2}20260901000000_oferty\.sql\n$/)
    assert.equal(cli(['--baza', baza, '--projekt', repo]).wynik.migracjeSuma.status, 'ok')
  } finally {
    usun(repo)
  }
})

test('zle argumenty: brak --baza albo baza spoza repo = kod 2 z komunikatem na stderr', () => {
  const repo = noweRepo()
  try {
    const bezBazy = cli(['--projekt', repo])
    assert.equal(bezBazy.kod, 2)
    assert.match(bezBazy.stderr, /--baza/)
    const zlaBaza = cli(['--baza', 'nie-ma-takiej', '--projekt', repo])
    assert.equal(zlaBaza.kod, 2)
    assert.match(zlaBaza.stderr, /nie-ma-takiej/)
  } finally {
    usun(repo)
  }
})

// Wzor CI projektu: Stryker trwa najdluzej, a w CI nikt nie czyta jego listy.
test('--bez-strykera: Stryker pominiety z powodem, pozostale bramki bez zmian', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/json.test.ts': 'export const t = 1\n', 'src/json.ts': KOD })
    const pelny = cli(['--baza', baza, '--projekt', repo]).wynik
    const { kod, wynik } = cli(['--baza', baza, '--bez-strykera', '--projekt', repo])
    assert.equal(kod, 0)
    assert.notEqual(pelny.stryker.status, 'pominieta')
    assert.deepEqual([wynik.stryker.status, wynik.stryker.powod], ['pominieta', 'wylaczona opcja --bez-strykera'])
    assert.deepEqual(BRAMKI.map((b) => (b === 'stryker' ? '' : wynik[b].status)), BRAMKI.map((b) => (b === 'stryker' ? '' : pelny[b].status)))
  } finally {
    usun(repo)
  }
})

// Tryb buildera (lista wdrozen 21.12, punkt 2): sam Stryker dla plikow jednostki, zawsze kod 0.
test('--stryker-pliki: wynik tylko z bramka stryker dla plikow jednostki; bez narzedzia = brak; zle argumenty = kod 2', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/json.ts': KOD, 'src/json.test.ts': "it('slaby', () => expect(1).toBe(1))\n", 'src/inny.ts': 'export const inny = 1\n', 'src/inny.test.ts': 'slaby\n' })
    const { kod, wynik, stderr } = cli(['--stryker-pliki', 'src/json.ts', '--baza', baza, '--projekt', repo])
    assert.equal(kod, 0, stderr)
    assert.deepEqual(Object.keys(wynik), ['stryker'])
    assert.equal(wynik.stryker.status, 'ok')
    assert.equal(typeof wynik.stryker.sekundy, 'number')
    assert.equal(readFileSync(join(repo, 'node_modules', '.bin', 'stryker.argumenty'), 'utf8').trim(), 'run --mutate src/json.ts:1-7 --reporters json --dryRunTimeoutMinutes 5')
    assert.equal(cli(['--stryker-pliki', 'src/json.ts', '--projekt', repo]).kod, 2)
    assert.equal(cli(['--stryker-pliki', ' , ', '--baza', baza, '--projekt', repo]).kod, 2)
  } finally {
    usun(repo)
  }
  const pusty = noweRepo()
  try {
    const baza = git(pusty, ['rev-parse', 'HEAD'])
    zapisz(pusty, { 'package.json': '{}', 'src/a.ts': 'export const a = 1\n' })
    const { kod, wynik } = cli(['--stryker-pliki', 'src/a.ts', '--baza', baza, '--projekt', pusty])
    assert.equal(kod, 0)
    assert.equal(wynik.stryker.status, 'brak')
  } finally {
    usun(pusty)
  }
})
