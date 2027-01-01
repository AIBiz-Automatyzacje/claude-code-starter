// Stryker diff-scoped: zakresy --mutate z linii dodanych w plikach produkcyjnych, ktorych test (x.test.ts obok x.ts) faza dotknela
// (funkcja czysta), oraz bramka na atrapie z nagranym raportem Strykera 10 (fixtures/stryker-*.json): przezyte mutanty = lista.

import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { execFile, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import test from 'node:test'
import assert from 'node:assert/strict'

import { zmianyFazy } from '../diff.mjs'
import { wykryjNarzedzia } from '../narzedzia.mjs'
import { bramkaStryker, katalogBlokady, posprzatajPoStrykerze, strykerJednostki, strykerWKolejce, zBlokada, zakresyStrykera, zmianyPlikow } from '../stryker.mjs'
import { argumentyAtrapy, atrapa, commit, noweRepo, usun, zapisz } from './repo-testowe.mjs'

test('zakresyStrykera: tylko pary test <-> plik produkcyjny z liniami fazy, zakresy scalone', () => {
  const zmiany = {
    pliki: ['src/a.ts', 'src/a.test.ts', 'src/b.ts', 'src/c.test.tsx', 'src/c.tsx', 'src/d.ts'],
    dodaneLinie: { 'src/a.ts': [1, 2, 3, 7], 'src/a.test.ts': [1], 'src/b.ts': [4], 'src/c.tsx': [10, 11], 'src/c.test.tsx': [2], 'src/d.ts': [1] },
    diffU0: '',
  }
  assert.deepEqual(zakresyStrykera(zmiany), ['src/a.ts:1-3', 'src/a.ts:7-7', 'src/c.tsx:10-11'])
})

test('zakresyStrykera: test zmieniony, plik produkcyjny bez linii fazy = brak zakresu', () => {
  const zmiany = { pliki: ['src/a.test.ts'], dodaneLinie: { 'src/a.test.ts': [3] }, diffU0: '' }
  assert.deepEqual(zakresyStrykera(zmiany), [])
})

test('zakresyStrykera: hook x.ts z testem x.test.tsx (test w udawanej przegladarce) tez jest para', () => {
  const zmiany = {
    pliki: ['src/use-a.ts', 'src/use-a.test.tsx', 'src/b.tsx', 'src/b.test.ts'],
    dodaneLinie: { 'src/use-a.ts': [1, 2], 'src/use-a.test.tsx': [1], 'src/b.tsx': [3], 'src/b.test.ts': [1] },
    diffU0: '',
  }
  assert.deepEqual(zakresyStrykera(zmiany), ['src/use-a.ts:1-2'])
  assert.deepEqual(zmianyPlikow(zmiany, ['src/use-a.ts']).pliki, ['src/use-a.ts', 'src/use-a.test.tsx'])
  assert.deepEqual(zmianyPlikow(zmiany, ['src/use-a.test.tsx']).pliki, ['src/use-a.ts', 'src/use-a.test.tsx'])
})

// Exam Platform 2026-12-30: kazda strona w `[examId]` wypadala z testow mutacyjnych, bo Stryker czyta nawias jak wzorzec.
test('zakresyStrykera: sciezka, ktora Stryker czyta jak wzorzec, idzie w calosci ze znakiem `?`; (grupa) i @slot zostaja z zakresem', () => {
  const pliki = ['app/(auth)/a.ts', 'app/@modal/b.ts', 'app/[examId]/c.ts', 'app/(panel)/[[...slug]]/d.ts', 'app/x,y/e.ts']
  const zmiany = { pliki: pliki.flatMap((p) => [p, p.replace('.ts', '.test.ts')]), dodaneLinie: Object.fromEntries(pliki.map((p) => [p, [2, 3]])), diffU0: '' }
  assert.deepEqual(zakresyStrykera(zmiany), ['app/(auth)/a.ts:2-3', 'app/?panel?/??...slug??/d.ts', 'app/@modal/b.ts:2-3', 'app/?examId?/c.ts', 'app/x?y/e.ts'])
})

const SUMA = 'export function suma(a: number, b: number): number {\n  if (a < 0) {\n    return 0\n  }\n  return a + b\n}\n'
const RAPORT = 'reports/mutation/mutation.json'

/** @returns {{ repo: string, baza: string }} */
function projekt() {
  const repo = noweRepo()
  zapisz(repo, { '.gitignore': 'node_modules\nreports\n', 'stryker.config.json': '{ "testRunner": "vitest" }\n' })
  atrapa(repo, {
    nazwa: 'stryker', znacznik: 'src/suma.test.ts', wzorzec: 'typeof', naruszenie: 'stryker-przezyte.json', czyste: 'stryker-czyste.json',
    kodNaruszenia: 0, plikWyjscia: RAPORT,
  })
  return { repo, baza: commit(repo, 'baza') }
}

/** @param {string} repo */
function narzedzie(repo) {
  const n = wykryjNarzedzia(repo).stryker
  assert.ok(n.jest)
  return n
}

/** @param {string} repo @param {string} baza */
function bramka(repo, baza) {
  return bramkaStryker(repo, narzedzie(repo), zmianyFazy(repo, baza))
}

test('test slaby -> przezyte mutanty z linia i mutatorem; test mocny -> pusta lista; raport sprzatniety', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/suma.ts': SUMA, 'src/suma.test.ts': "it('dodaje', () => expect(typeof suma(2, 3)).toBe('number'))\n" })
    const slaby = bramka(repo, baza)
    assert.equal(slaby.status, 'ok', 'Stryker jest informacyjny — score nie jest celem')
    assert.equal(argumentyAtrapy(repo, 'stryker'), 'run --mutate src/suma.ts:1-6 --reporters json --dryRunTimeoutMinutes 10')
    assert.equal(slaby.trafienia.length, 6)
    assert.deepEqual(slaby.trafienia.find((t) => t.linia === 5), { plik: 'src/suma.ts', linia: 5, regula: 'stryker/ArithmeticOperator', opis: 'Survived: a - b' })
    assert.equal(existsSync(join(repo, RAPORT)), false)

    zapisz(repo, { 'src/suma.test.ts': "it('dodaje', () => expect(suma(2, 3)).toBe(5))\n" })
    assert.deepEqual(bramka(repo, baza).trafienia, [])
  } finally {
    usun(repo)
  }
})

test('faza bez pary test <-> kod = pominieta; Stryker bez raportu = blad', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/suma.ts': SUMA })
    assert.equal(bramka(repo, baza).status, 'pominieta')

    zapisz(repo, { 'src/suma.test.ts': "it('x', () => {})\n" })
    writeFileSync(join(repo, 'node_modules', '.bin', 'stryker'), '#!/bin/sh\necho "ERROR Stryker Something went wrong in the initial test run" >&2\nexit 1\n')
    chmodSync(join(repo, 'node_modules', '.bin', 'stryker'), 0o755)
    const w = bramka(repo, baza)
    assert.equal(w.status, 'blad')
    assert.match(w.powod ?? '', /initial test run/)
  } finally {
    usun(repo)
  }
})

// P19 (vibersi etap 2, faza 1): testy fazy w `node --test` (pliki .mjs), Stryker na vitest — „No tests were executed” to brak
// testow w runnerze Strykera, nie awaria narzedzia. Nagrane wyjscie Strykera 10 z runu wf_97e2f216-487.
test('Stryker „No tests were executed” (nagrane wyjscie) = pominieta z powodem, nie blad', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/suma.ts': SUMA, 'src/suma.test.ts': "it('x', () => {})\n" })
    const bin = join(repo, 'node_modules', '.bin', 'stryker')
    writeFileSync(`${bin}.wyjscie`, readFileSync(join(import.meta.dirname, 'fixtures', 'stryker-brak-testow.txt'), 'utf8'))
    writeFileSync(bin, `#!/bin/sh\ncat "${bin}.wyjscie" >&2\nexit 1\n`)
    chmodSync(bin, 0o755)
    const w = bramka(repo, baza)
    assert.equal(w.status, 'pominieta', w.powod)
    assert.match(w.powod ?? '', /^runner Strykera nie wykonal testow fazy \(No tests were executed\)/)
    assert.deepEqual(w.trafienia, [])
    assert.equal(typeof w.sekundy, 'number')
  } finally {
    usun(repo)
  }
})

/** @param {string} repo @param {string} tresc skrypt powloki zamiast Strykera */
function podstaw(repo, tresc) {
  const bin = join(repo, 'node_modules', '.bin', 'stryker')
  writeFileSync(bin, `#!/bin/sh\n${tresc}\n`)
  chmodSync(bin, 0o755)
}

// Dashboard, czesc C (30.12.2026): powod „There were failed tests in the initial test run” bez nazwy testu nie mowil, co naprawic.
test('padniety pierwszy bieg: powod podaje nazwy testow, nie sama koncowke wyjscia', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/suma.ts': SUMA, 'src/suma.test.ts': "it('x', () => {})\n" })
    const testy = Array.from({ length: 7 }, (_, i) => `\tsuma > przypadek ${i + 1}\n\t\texpected 1 to be 2\n\n- Expected\n+ Received\n    at src/suma.test.ts:${i}`)
    writeFileSync(join(repo, 'node_modules', 'wyjscie.txt'), `12:00:00 (1) INFO DryRunExecutor Starting initial test run\n12:00:01 (1) ERROR DryRunExecutor One or more tests failed in the initial test run:\n${testy.slice(0, 2).join('\n')}\n\u001b[91m12:00:01 (1) ERROR Stryker\u001b[39m There were failed tests in the initial test run.\n`)
    podstaw(repo, `cat "${join(repo, 'node_modules', 'wyjscie.txt')}"\nexit 1`)
    const w = bramka(repo, baza)
    assert.equal(w.status, 'blad')
    assert.match(w.powod ?? '', /padly testy: suma > przypadek 1; suma > przypadek 2$/)
    writeFileSync(join(repo, 'node_modules', 'wyjscie.txt'), `One or more tests failed in the initial test run:\r\n${testy.join('\r\n')}\r\n`)
    assert.match(bramka(repo, baza).powod ?? '', /przypadek 5 i 2 innych$/)
  } finally {
    usun(repo)
  }
})

// Dashboard, czesc C: 5 z 14 „przezytych” mutantow mialo testsCompleted 0, bo runner Strykera szukal testow po nazwie w starym formacie.
test('mutant „Survived” bez uruchomionych testow swojej linii = blad z powodem, a prawdziwe trafienia zostaja na liscie', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/suma.ts': SUMA, 'src/suma.test.ts': "it('x', () => {})\n" })
    const mutant = (/** @type {string} */ status, /** @type {number} */ linia, /** @type {number | undefined} */ testsCompleted, /** @type {string[]} */ ...coveredBy) => ({ mutatorName: 'BooleanLiteral', replacement: 'true', status, testsCompleted, coveredBy, location: { start: { line: linia } } })
    const raport = (/** @type {object[]} */ mutants) => writeFileSync(join(repo, 'node_modules', 'raport.json'), JSON.stringify({ files: { 'src/suma.ts': { mutants } } }))
    podstaw(repo, `mkdir -p "${join(repo, 'reports/mutation')}" && cp "${join(repo, 'node_modules', 'raport.json')}" "${join(repo, RAPORT)}"`)
    // Linia 4: pobiegl test z poziomu pliku, a test z describe nie (proba na Strykerze 10.0.0 i Vitest 5.1.2).
    raport([mutant('Survived', 2, 0), mutant('Survived', 3, 4, '1', '2'), mutant('Survived', 4, 1, '1', '2'), mutant('NoCoverage', 5, 0), mutant('Killed', 1, 1, '1', '2')])
    const w = bramka(repo, baza)
    assert.equal(w.status, 'blad')
    assert.match(w.powod ?? '', /przy 2 z 4 przezytych mutantow nie pobiegly wszystkie testy tej linii \(np\. src\/suma\.ts:2\)/)
    assert.deepEqual(w.trafienia.map((t) => t.linia), [3, 5])
    raport([mutant('Survived', 3, 4), mutant('Survived', 4, undefined), mutant('NoCoverage', 5, undefined)])
    const zdrowy = bramka(repo, baza)
    assert.deepEqual([zdrowy.status, zdrowy.powod, zdrowy.trafienia.length], ['ok', undefined, 3])
  } finally {
    usun(repo)
  }
})

// Tryb buildera (lista wdrozen 21.12, punkt 2): Stryker dla plikow jednej jednostki, zanim builder odda prace.

test('zmianyPlikow: zostaja pliki z listy, ich testy i pliki produkcyjne testow z listy', () => {
  const zmiany = {
    pliki: ['src/a.ts', 'src/a.test.ts', 'src/b.ts', 'src/b.test.ts', 'src/c.tsx', 'src/c.spec.tsx'],
    dodaneLinie: { 'src/a.ts': [1], 'src/a.test.ts': [2], 'src/b.ts': [3], 'src/b.test.ts': [4], 'src/c.tsx': [5], 'src/c.spec.tsx': [6] },
    diffU0: '',
  }
  const zawezone = zmianyPlikow(zmiany, ['./src/a.ts', ' src/c.spec.tsx '])
  assert.deepEqual(zawezone.pliki, ['src/a.ts', 'src/a.test.ts', 'src/c.tsx', 'src/c.spec.tsx'])
  assert.deepEqual(Object.keys(zawezone.dodaneLinie), ['src/a.ts', 'src/a.test.ts', 'src/c.tsx', 'src/c.spec.tsx'])
  assert.deepEqual(zakresyStrykera(zawezone), ['src/a.ts:1-1', 'src/c.tsx:5-5'])
})

test('strykerJednostki: mutuje tylko pliki jednostki, choc faza zmienila tez inne', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, {
      'src/suma.ts': SUMA, 'src/suma.test.ts': "it('dodaje', () => expect(typeof suma(2, 3)).toBe('number'))\n",
      'src/inna.ts': 'export const inna = (a: number) => a > 1\n', 'src/inna.test.ts': "it('x', () => expect(inna(2)).toBe(true))\n",
    })
    const wynik = strykerJednostki(repo, narzedzie(repo), zmianyFazy(repo, baza), ['src/suma.ts'])
    assert.equal(wynik.status, 'ok')
    assert.equal(argumentyAtrapy(repo, 'stryker'), 'run --mutate src/suma.ts:1-6 --reporters json --dryRunTimeoutMinutes 5', 'limit krotszy niz sufit jednostki')
    assert.equal(wynik.trafienia.length, 6)
    assert.equal(existsSync(katalogBlokady(repo)), false, 'blokada zwolniona po przebiegu')
  } finally {
    usun(repo)
  }
})

// Vibersi 2026-12-27: 3 z 6 faz bez wyniku, bo pierwszy bieg testow nie miescil sie w domyslnych 5 minutach Strykera.
test('pierwszy bieg testow: bramka fazy daje 10 minut, a limit wpisany w konfiguracji projektu wygrywa', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/suma.ts': SUMA, 'src/suma.test.ts': "it('dodaje', () => expect(suma(2, 3)).toBe(5))\n" })
    bramka(repo, baza)
    assert.match(argumentyAtrapy(repo, 'stryker'), / --dryRunTimeoutMinutes 10$/)
    zapisz(repo, { 'stryker.config.json': '{ "testRunner": "vitest", "dryRunTimeoutMinutes": 20 }\n' })
    bramka(repo, baza)
    assert.doesNotMatch(argumentyAtrapy(repo, 'stryker'), /dryRun/)
  } finally {
    usun(repo)
  }
})

test('zabity po sufit czasu: status blad, a katalog roboczy Strykera znika', async () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/suma.ts': SUMA, 'src/suma.test.ts': "it('dodaje', () => expect(suma(2, 3)).toBe(5))\n" })
    const bin = join(repo, 'wolny-stryker')
    writeFileSync(bin, '#!/bin/sh\nmkdir -p .stryker-tmp/sandbox-1\nexec sleep 2\n')
    chmodSync(bin, 0o755)
    const wynik = bramkaStryker(repo, { bin, konfiguracja: null }, zmianyFazy(repo, baza), { sufitSekund: 0.5 })
    assert.equal(wynik.status, 'blad')
    assert.equal(existsSync(join(repo, '.stryker-tmp')), false)
    // Proces potomny, ktory przezyl zabicie Strykera i dalej pisze: wynik zamiast wyjatku, bo wyjatek zabralby wyniki wszystkich bramek.
    writeFileSync(bin, '#!/bin/sh\n(i=0; while [ ! -e stop ] && [ $i -lt 40000 ]; do mkdir -p .stryker-tmp/s$i; i=$((i+1)); done; : > koniec) >/dev/null 2>&1 &\nexec sleep 2\n')
    assert.equal(bramkaStryker(repo, { bin, konfiguracja: null }, zmianyFazy(repo, baza), { sufitSekund: 0.5 }).status, 'blad')
    // Zanim test usunie katalog, potomek musi przestac w nim pisac. Bez asercji: na wolnej maszynie zabicie moze wyprzedzic jego start.
    writeFileSync(join(repo, 'stop'), '')
    for (let i = 0; i < 100 && !existsSync(join(repo, 'koniec')); i++) await setTimeout(100)
  } finally {
    usun(repo)
  }
})

test('strykerJednostki: pliki bez pary z testem = pominieta bez blokady i bez uruchomienia narzedzia', () => {
  const { repo, baza } = projekt()
  try {
    zapisz(repo, { 'src/suma.ts': SUMA, 'src/suma.test.ts': "it('dodaje', () => expect(suma(2, 3)).toBe(5))\n", 'docs/opis.md': 'x\n' })
    const wynik = strykerJednostki(repo, narzedzie(repo), zmianyFazy(repo, baza), ['docs/opis.md'])
    assert.equal(wynik.status, 'pominieta')
    assert.equal(existsSync(join(repo, 'node_modules', '.bin', 'stryker.argumenty')), false)
  } finally {
    usun(repo)
  }
})

test('zBlokada: zajeta blokada = null po czasie czekania; porzucona jest przejmowana; wyjatek ja zwalnia', () => {
  const { repo } = projekt()
  try {
    const blokada = katalogBlokady(repo)
    mkdirSync(blokada)
    assert.equal(zBlokada(repo, () => 'praca', { czekajSekund: 0 }), null)
    assert.equal(strykerJednostkiZajety(repo).status, 'pominieta')
    const dawno = new Date(Date.now() - 2 * 3600 * 1000)
    utimesSync(blokada, dawno, dawno)
    assert.equal(zBlokada(repo, () => 'praca', { czekajSekund: 0 }), 'praca')
    assert.equal(existsSync(blokada), false)
    assert.throws(() => zBlokada(repo, () => { throw new Error('pada') }), /pada/)
    assert.equal(existsSync(blokada), false)
  } finally {
    rmSync(katalogBlokady(repo), { recursive: true, force: true })
    usun(repo)
  }
})

/** @returns {number} numer procesu, ktory juz sie skonczyl */
function numerMartwegoProcesu() {
  return spawnSync(process.execPath, ['-e', '']).pid
}

test('zBlokada: blokada po zabitym procesie jest przejmowana od razu, a zywego procesu nie', () => {
  const { repo } = projekt()
  const blokada = katalogBlokady(repo)
  try {
    mkdirSync(blokada)
    writeFileSync(join(blokada, 'pid'), String(process.pid))
    assert.equal(zBlokada(repo, () => 'praca', { czekajSekund: 0 }), null)
    writeFileSync(join(blokada, 'pid'), String(numerMartwegoProcesu()))
    assert.equal(zBlokada(repo, () => readFileSync(join(blokada, 'pid'), 'utf8'), { czekajSekund: 0 }), String(process.pid))
    assert.equal(existsSync(blokada), false)
  } finally {
    rmSync(blokada, { recursive: true, force: true })
    usun(repo)
  }
})

test('zBlokada: kilka procesow przejmuje naraz porzucona blokade; zaden nie pada i nigdy nie pracuja dwa', async () => {
  const { repo } = projekt()
  const blokada = katalogBlokady(repo)
  const martwy = String(numerMartwegoProcesu())
  // Kazda praca zostawia blokade martwego procesu, wiec nastepna zawsze zaczyna sie od przejecia.
  const kod = `
    import { rmdirSync, mkdirSync, writeFileSync } from 'node:fs'
    import { zBlokada } from ${JSON.stringify(new URL('../stryker.mjs', import.meta.url).href)}
    const [, repo, blokada, martwy] = process.argv
    let prac = 0
    for (let i = 0; i < 150; i++) zBlokada(repo, () => {
      mkdirSync(repo + '/sam')
      rmdirSync(repo + '/sam')
      writeFileSync(blokada + '/pid', martwy)
      prac++
    }, { czekajSekund: 0 })
    console.log(prac)`
  try {
    mkdirSync(blokada)
    writeFileSync(join(blokada, 'pid'), martwy)
    const wyniki = await Promise.all(Array.from({ length: 6 }, () => new Promise((gotowe) => {
      execFile(process.execPath, ['--input-type=module', '-e', kod, repo, blokada, martwy], (_, stdout, stderr) => gotowe({ prac: Number(stdout), stderr }))
    })))
    assert.deepEqual(wyniki.map((w) => w.stderr), Array(6).fill(''))
    assert.ok(wyniki.reduce((n, w) => n + w.prac, 0) > 6, JSON.stringify(wyniki))
  } finally {
    rmSync(blokada, { recursive: true, force: true })
    usun(repo)
  }
})

test('zBlokada: blokady przejetej w trakcie pracy przez inny proces nie zwalnia', () => {
  const { repo } = projekt()
  const blokada = katalogBlokady(repo)
  try {
    zBlokada(repo, () => writeFileSync(join(blokada, 'pid'), '1'))
    assert.equal(existsSync(blokada), true)
  } finally {
    rmSync(blokada, { recursive: true, force: true })
    usun(repo)
  }
})

test('posprzatajPoStrykerze: porzucony katalog znika, a pracujacego Strykera nie rusza', () => {
  const { repo } = projekt()
  const blokada = katalogBlokady(repo)
  try {
    zapisz(repo, { '.stryker-tmp/sandbox-1/src/a.ts': 'x\n' })
    mkdirSync(blokada)
    writeFileSync(join(blokada, 'pid'), String(process.pid))
    posprzatajPoStrykerze(repo, { czekajSekund: 0 })
    assert.equal(existsSync(join(repo, '.stryker-tmp/sandbox-1/src/a.ts')), true, 'inny przebieg trwa')
    writeFileSync(join(blokada, 'pid'), String(numerMartwegoProcesu()))
    posprzatajPoStrykerze(repo, { czekajSekund: 0 })
    assert.equal(existsSync(join(repo, '.stryker-tmp')), false)
    assert.equal(existsSync(blokada), false)
  } finally {
    rmSync(blokada, { recursive: true, force: true })
    usun(repo)
  }
})

test('strykerWKolejce: bramka fazy tez zajmuje blokade i zwalnia ja po przebiegu', () => {
  const { repo, baza } = projekt()
  const blokada = katalogBlokady(repo)
  try {
    zapisz(repo, { 'src/suma.ts': SUMA, 'src/suma.test.ts': "it('dodaje', () => expect(suma(2, 3)).toBe(5))\n" })
    mkdirSync(blokada)
    const zajeta = strykerWKolejce(repo, narzedzie(repo), zmianyFazy(repo, baza), { czekajSekund: 0 })
    assert.equal(zajeta.status, 'pominieta')
    assert.match(zajeta.powod ?? '', /inny przebieg Strykera/)
    rmSync(blokada, { recursive: true })
    assert.equal(strykerWKolejce(repo, narzedzie(repo), zmianyFazy(repo, baza)).status, 'ok')
    assert.equal(existsSync(blokada), false)
  } finally {
    rmSync(blokada, { recursive: true, force: true })
    usun(repo)
  }
})

/** @param {string} repo */
function strykerJednostkiZajety(repo) {
  zapisz(repo, { 'src/suma.ts': SUMA, 'src/suma.test.ts': "it('dodaje', () => expect(suma(2, 3)).toBe(5))\n" })
  const zmiany = { pliki: ['src/suma.ts', 'src/suma.test.ts'], dodaneLinie: { 'src/suma.ts': [1], 'src/suma.test.ts': [1] }, diffU0: '' }
  return strykerJednostki(repo, narzedzie(repo), zmiany, ['src/suma.ts'], { czekajSekund: 0 })
}
