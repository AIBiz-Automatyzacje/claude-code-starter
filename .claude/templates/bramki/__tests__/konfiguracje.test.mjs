// Odbior konfiguracji bramek z szablonu prawdziwymi narzedziami (pakiet workspace @szablon/bramki): projekt-fixture
// z eslint.config.szablon.ts (jako eslint.config.ts), knip.json, .size-limit.json i stryker.config.json z tego katalogu, node_modules = dowiazanie do
// node_modules pakietu bramek. ESLint: kazda regula z PLAN-POPRAWY P6 lapie swoj defekt. Caly skrypt bramek: faza czysta
// -> faza z defektami (kazda bramka z wlasciwa regula) -> naprawa -> faza czysta, drzewo bez smieci, czas w budzecie.

import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, symlinkSync, unlinkSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { commit, git, noweRepo, usun, zapisz } from '../../../scripts/bramki/__tests__/repo-testowe.mjs'
import { polecenie } from '../../../scripts/system/platforma.mjs'

const BRAMKI = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SKRYPT = resolve(BRAMKI, '..', '..', 'scripts', 'bramki', 'bramki.mjs')
// Szablon ESLint ma nazwe spoza wzorca eslint.config.* — ESLint 10 szuka konfiguracji od katalogu pliku i wzialby go
// jako zagniezdzona konfiguracje .claude/templates/bramki/ (w projekcie bez zaleznosci bramek `eslint .` by padl).
const KONFIGURACJE = { 'eslint.config.szablon.ts': 'eslint.config.ts', 'knip.json': 'knip.json', '.size-limit.json': '.size-limit.json', 'stryker.config.json': 'stryker.config.json' }
// Budzet z testu review (PLAN-POPRAWY P6, smoke): wszystkie bramki razem.
const BUDZET_SEKUND = 143
// Build jak Vite (emptyOutDir): czysty dist, potem kompilacja — tsc --outDir sam nie usuwa plikow po skasowanym zrodle.
const BUILD = `node -e "require('node:fs').rmSync('dist', { recursive: true, force: true })" && tsc -p tsconfig.json --noEmit false --outDir dist/assets`

/** @typedef {{ plik: string | null, linia: number | null, regula: string, opis: string }} Trafienie */
/** @typedef {Record<string, { status: string, trafienia: Trafienie[], ostrzezenia?: Trafienie[], zastane?: number }>} WynikBramek */

const SUMA = 'export function suma(a: number, b: number): number {\n  return a + b\n}\n'
const TEST_SUMY = `import { describe, expect, it } from 'vitest'

import { suma } from './suma'

describe('suma', () => {
  it('dodaje', () => {
    expect(suma(2, 3)).toBe(5)
  })
})
`

/** @returns {string} repo projektu-fixture z konfiguracjami szablonu i jednym commitem bazy */
function projekt() {
  const repo = noweRepo()
  symlinkSync(join(BRAMKI, 'node_modules'), join(repo, 'node_modules'))
  for (const [szablon, plik] of Object.entries(KONFIGURACJE)) copyFileSync(join(BRAMKI, szablon), join(repo, plik))
  const { devDependencies } = JSON.parse(readFileSync(join(BRAMKI, 'package.json'), 'utf8'))
  zapisz(repo, {
    'package.json': JSON.stringify({ name: 'fixture', private: true, type: 'module', scripts: { build: BUILD }, devDependencies }),
    'tsconfig.json': JSON.stringify({ compilerOptions: { target: 'ES2023', module: 'ESNext', moduleResolution: 'bundler', strict: true, jsx: 'preserve', skipLibCheck: true, noEmit: true, types: [] }, include: ['src'] }),
    '.gitignore': 'node_modules\ndist\n',
    'src/suma.ts': SUMA,
    'src/suma.test.ts': TEST_SUMY,
    'src/main.ts': "import { suma } from './suma'\n\nexport const wynik = suma(1, 2)\n",
    'supabase/migrations/20260101000000_init.sql': 'create table t (id int);\n',
    // Maszyneria z sync-template: nieuzywany plik z globalem Node — lint albo knip na .claude/ dalby uwage.
    '.claude/scripts/narzedzie.mjs': 'export const kod = process.exitCode\n',
  })
  commit(repo, 'baza')
  return repo
}

/** @param {string} repo @param {string[]} pliki @returns {{ regula: string | null, poziom: number }[]} */
function lint(repo, pliki) {
  const p = spawnSync(...polecenie(join(repo, 'node_modules', '.bin', 'eslint'), ['--format', 'json', ...pliki]), { cwd: repo, encoding: 'utf8' })
  /** @type {{ messages: { ruleId: string | null, severity: number }[] }[]} */
  const raport = JSON.parse(p.stdout)
  return raport.flatMap((r) => r.messages.map((m) => ({ regula: m.ruleId, poziom: m.severity })))
}

const BLAD = 2
const OSTRZEZENIE = 1

test('eslint.config.ts: czysty kod bez uwag, kazda regula P6 lapie swoj defekt z wlasciwym poziomem', () => {
  const repo = projekt()
  try {
    assert.deepEqual(lint(repo, ['.']), [])

    zapisz(repo, {
      'src/defekty.ts': `export function parsuj(tekst: string): number | null {
  try {
    return Number(JSON.parse(tekst))
  } catch {}
  return null
}

export async function zapisz(): Promise<void> {
  await Promise.resolve()
}

export function uruchom(): void {
  zapisz()
  console.log('start')
}

export function pierwszy(lista: string[]): string {
  return lista[0]!
}
`,
      'src/lib/supabase.ts': "export const klient = { nazwa: 'supabase' }\n",
      'src/components/logowanie.tsx': "import { klient } from '../lib/supabase'\n\nexport function Logowanie(): string {\n  return klient.nazwa\n}\n",
      'src/components/zegar.tsx': 'export function Zegar() {\n  const teraz = Date.now()\n  return <span>{teraz}</span>\n}\n',
      'src/kolejnosc.ts': "import { suma } from './suma'\nimport { wynik } from './main'\n\nexport const x = suma(1, 2) + wynik\n",
      'src/cykl-a.ts': "import { b } from './cykl-b'\n\nexport const a = (): number => b() + 1\n",
      'src/cykl-b.ts': "import { a } from './cykl-a'\n\nexport const b = (): number => 1\nexport const c = (): number => a()\n",
      'src/dlugi.ts': Array.from({ length: 361 }, (_, i) => `export const s${i} = ${i}`).join('\n') + '\n',
      'src/dluga-funkcja.ts': `export function f(): number {\n  let x = 0\n${Array.from({ length: 60 }, (_, i) => `  x += ${i}\n`).join('')}  return x\n}\n`,
      'src/slabe.test.ts': `import { describe, expect, it, vi } from 'vitest'

import { suma } from './suma'

describe('slabe', () => {
  it('bez asercji', () => {
    suma(1, 2)
  })
  it('wywolanie bez argumentow', () => {
    const f = vi.fn()
    f(1)
    expect(f).toHaveBeenCalled()
  })
})
`,
    })
    const uwagi = lint(repo, ['src'])
    const poziom = (/** @type {string} */ regula) => uwagi.find((u) => u.regula === regula)?.poziom
    for (const regula of [
      'no-empty', '@typescript-eslint/no-floating-promises', 'no-console', 'no-restricted-imports', 'import-x/order', 'import-x/no-cycle',
      'max-lines', 'max-lines-per-function', 'react-hooks/purity', 'vitest/expect-expect', 'vitest/prefer-called-with',
      // recommendedTypeChecked = error
      '@typescript-eslint/no-unnecessary-type-assertion',
    ]) assert.equal(poziom(regula), BLAD, `${regula} jako error`)
    // strictTypeChecked spoza recommended = warn
    assert.equal(poziom('@typescript-eslint/no-non-null-assertion'), OSTRZEZENIE)
  } finally {
    usun(repo)
  }
})

// E5-22 (vibersi PR #12): test wyscigu sprawdzal atrape sama liczba wywolan — `vitest/prefer-called-with` nie obejmuje
// `toHaveBeenCalledTimes`. Regula lokalna: liczba wywolan atrapy w tescie tylko obok sprawdzenia argumentow tej samej atrapy.
test('eslint.config.ts: toHaveBeenCalledTimes bez toHaveBeenCalledWith tej samej atrapy w tescie = error', () => {
  const repo = projekt()
  try {
    zapisz(repo, {
      'src/atrapy.test.ts': `import { describe, expect, it, vi } from 'vitest'

describe('atrapy', () => {
  it('sama liczba', () => {
    const pobierz = vi.fn()
    pobierz(1)
    expect(pobierz).toHaveBeenCalledTimes(1)
  })
  it('argumenty innej atrapy nie licza sie', () => {
    const pobierz = vi.fn()
    const zapisz = vi.fn()
    pobierz(1)
    zapisz(2)
    expect(zapisz).toHaveBeenCalledWith(2)
    expect(pobierz).toHaveBeenCalledTimes(1)
  })
})

// zakres to jeden test: argumenty sprawdzone w innym tescie tej samej atrapy modulu nie licza sie
const wspolna = vi.fn()
// pomocnik poza testem nie sprawdza argumentow za test (zakres pliku zgasilby blad it.each nizej)
export function sprawdzWspolna(): void {
  expect(wspolna).toHaveBeenCalledWith(1)
}
describe('zakres', () => {
  it('argumenty w tym tescie', () => {
    wspolna(1)
    expect(wspolna).toHaveBeenCalledWith(1)
  })
  it('sama liczba w innym tescie', () => {
    wspolna(2)
    expect(wspolna).toHaveBeenCalledTimes(1)
  })
  it.each([1])('it.each %s: zakres to callback testu, nie plik', (n) => {
    wspolna(n)
    expect(wspolna).toHaveBeenCalledTimes(1)
  })
  it('expect.soft tez liczy', () => {
    const f = vi.fn()
    f(1)
    expect.soft(f).toHaveBeenCalledTimes(1)
  })
})
`,
      'src/atrapy-dobre.test.ts': `import { describe, expect, it, vi } from 'vitest'

const serwis = { pobierz: vi.fn() }

describe('atrapy dobre', () => {
  it('liczba i argumenty', () => {
    serwis.pobierz(1)
    expect(serwis.pobierz).toHaveBeenCalledTimes(1)
    expect(serwis.pobierz).toHaveBeenCalledWith(1)
  })
  it('ostatnie i n-te wywolanie tez sprawdzaja argumenty', () => {
    const f = vi.fn()
    f(1)
    f(2)
    expect(f).toHaveBeenCalledTimes(2)
    expect(f).toHaveBeenNthCalledWith(1, 1)
    expect(f).toHaveBeenLastCalledWith(2)
  })
  it('zero wywolan nie ma argumentow', () => {
    const f = vi.fn()
    expect(f).toHaveBeenCalledTimes(0)
    expect(f).not.toHaveBeenCalledWith(1)
  })
  it('samo n-te wywolanie sprawdza argumenty', () => {
    const f = vi.fn()
    f(1)
    expect(f).toHaveBeenCalledTimes(1)
    expect(f).toHaveBeenNthCalledWith(1, 1)
  })
  it('samo ostatnie wywolanie sprawdza argumenty', () => {
    const f = vi.fn()
    f(1)
    expect(f).toHaveBeenCalledTimes(1)
    expect(f).toHaveBeenLastCalledWith(1)
  })
  it('liczba w callbacku waitFor, argumenty w tescie; vi.mocked to ta sama atrapa', async () => {
    serwis.pobierz(3)
    await vi.waitFor(() => {
      expect(serwis.pobierz).toHaveBeenCalledTimes(2)
    })
    expect(vi.mocked(serwis.pobierz)).toHaveBeenCalledWith(3)
  })
  it.each([1, 2])('it.each %s', (n) => {
    const f = vi.fn()
    f(n)
    expect(f).toHaveBeenCalledTimes(1)
    expect(f).toHaveBeenCalledWith(n)
  })
})
`,
    })
    const zle = lint(repo, ['src/atrapy.test.ts']).filter((u) => u.regula === 'lokalne/atrapa-z-argumentami')
    assert.deepEqual(zle, Array.from({ length: 5 }, () => ({ regula: 'lokalne/atrapa-z-argumentami', poziom: BLAD })))
    assert.deepEqual(lint(repo, ['src/atrapy-dobre.test.ts']), [])
  } finally {
    usun(repo)
  }
})

// Paczka 3 z audytow (26.12.2026): prog 360 linii konczyl sie drugim plikiem testow z kopia przygotowania, a testy klas odstepow
// i kolorow padaly przy kazdej zmianie wygladu.
test('eslint.config.ts: dlugi plik testow bez uwagi; asercja wygladu = ostrzezenie, zwykle klasy i teksty bez uwagi', () => {
  const repo = projekt()
  try {
    const naglowek = "import { expect, it } from 'vitest'\n\nconst el = { className: 'x' }\n\n"
    const testy = (/** @type {string[]} */ asercje) => naglowek + asercje.map((a, i) => `it('t${i}', () => {\n  ${a}\n})\n`).join('')
    const wyglad = [
      "expect(el).toHaveClass('gap-3.5', 'md:gap-3')", "expect(el.className).toContain('text-red-600')", "expect(el).toHaveClass('flex bg-marka/10')",
      "expect(el).not.toHaveClass('-mt-2')", "expect(el).toHaveClass('border-[#fff]')", "expect(el).toHaveStyle({ backgroundColor: 'red' })",
      "expect(el.className).toBe('p-4 flex')", "expect(el.className).toMatch(/text-red-600/)", "expect(el).toHaveClass('w-full')",
    ]
    const zwykle = [
      "expect(el).toHaveClass('sr-only', 'text-sm', 'border-b', 'flex')", "expect(el.className).toContain('to-do')", "expect('Suma: 12-5 zł').toContain('12-5')",
      "expect(el).toHaveStyle({ display: 'none' })", "expect('text').toMatch('text')",
      "expect('text-plain; bg-image.png').toContain('text-plain')", "expect('p-1').toBe('p-1')",
    ]
    zapisz(repo, {
      'src/dlugi.test.ts': testy(Array.from({ length: 150 }, (_, i) => `expect(${i}).toBe(${i})`)),
      'src/wyglad.test.ts': testy(wyglad),
      'src/zwykle.test.ts': testy(zwykle),
    })
    const bezTypow = (/** @type {{ regula: string | null }[]} */ uwagi) => uwagi.filter((u) => !u.regula?.startsWith('@typescript-eslint/'))
    assert.deepEqual(bezTypow(lint(repo, ['src/dlugi.test.ts', 'src/zwykle.test.ts'])), [])
    assert.deepEqual(bezTypow(lint(repo, ['src/wyglad.test.ts'])), Array.from({ length: wyglad.length + 1 }, () => ({ regula: 'no-restricted-syntax', poziom: OSTRZEZENIE })))
  } finally {
    usun(repo)
  }
})

// Projekt sprawdza typy plikow konfiguracji (`include` z `*.config.ts`, vibersi) — szablon ESLint musi przejsc tsc.
// Typy Node z korzenia szablonu: pakiet bramek ich nie instaluje, a projekt Vite ma je zawsze.
test('eslint.config.ts z szablonu przechodzi tsc (projekt z *.config.ts w include)', () => {
  const repo = projekt()
  try {
    const typy = resolve(BRAMKI, '..', '..', '..', 'node_modules', '@types')
    zapisz(repo, {
      'tsconfig.konfiguracja.json': JSON.stringify({
        compilerOptions: { target: 'ES2023', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, noEmit: true, types: ['node'], typeRoots: [typy] },
        include: ['eslint.config.ts'],
      }),
    })
    const p = spawnSync(...polecenie(join(repo, 'node_modules', '.bin', 'tsc'), ['-p', 'tsconfig.konfiguracja.json']), { cwd: repo, encoding: 'utf8' })
    assert.equal(p.status, 0, p.stdout + p.stderr)
  } finally {
    usun(repo)
  }
})

// Next.js: nazwy plikow w .next/ sa losowe, wiec wzor z Vite nic by nie zmierzyl (egzamin nie mial zadnego limitu).
test('size-limit.next.mjs: kazda strona osobno ze swoim limitem; bez listy stron suma calego JS', () => {
  const repo = projekt()
  try {
    unlinkSync(join(repo, '.size-limit.json'))
    copyFileSync(join(BRAMKI, 'size-limit.next.mjs'), join(repo, '.size-limit.mjs'))
    // Dane, ktorych brotli nie sciska: 1 kB zrodla = ok. 1 kB wyniku.
    const js = (/** @type {number} */ kB) => randomBytes(kB * 1000).toString('latin1')
    const chunk = (/** @type {string} */ nazwa) => `.next/static/chunks/${nazwa}.js`
    zapisz(repo, {
      [chunk('wspolny')]: js(100), [chunk('edytor')]: js(250), [chunk('lekki')]: js(5),
      '.next/diagnostics/route-bundle-stats.json': JSON.stringify([
        { route: '/', firstLoadChunkPaths: [chunk('wspolny'), chunk('lekki')] },
        { route: '/proba/[id]', firstLoadChunkPaths: [chunk('wspolny'), chunk('edytor')] },
      ]),
    })
    const zmierz = () => {
      const p = spawnSync(...polecenie(join(repo, 'node_modules', '.bin', 'size-limit'), ['--json']), { cwd: repo, encoding: 'utf8' })
      return JSON.parse(p.stdout).map((/** @type {{ name: string, passed: boolean }} */ s) => [s.name, s.passed])
    }
    assert.deepEqual(zmierz(), [['strona /', true], ['strona /proba/[id]', false]])
    unlinkSync(join(repo, '.next/diagnostics/route-bundle-stats.json'))
    assert.deepEqual(zmierz().map((/** @type {[string, boolean]} */ s) => s[0]), ['cały JS aplikacji'])
  } finally {
    usun(repo)
  }
})

/** @param {string} repo @param {string} baza @returns {{ kod: number | null, wynik: WynikBramek, sekundy: number }} */
function bramki(repo, baza) {
  const start = performance.now()
  const p = spawnSync(process.execPath, [SKRYPT, '--baza', baza], { cwd: repo, encoding: 'utf8' })
  return { kod: p.status, wynik: JSON.parse(p.stdout), sekundy: (performance.now() - start) / 1000 }
}

/** @param {WynikBramek} wynik @param {string} bramka @returns {string[]} */
const reguly = (wynik, bramka) => wynik[bramka].trafienia.map((t) => t.regula)

/** Dane, ktorych brotli nie sciska: lancuch skrotow SHA-256, ~290 kB po kompresji (budzet 250 kB). */
function duzaPaczka() {
  let skrot = 'x'
  const czesci = []
  for (let i = 0; i < 9000; i++) {
    skrot = createHash('sha256').update(skrot).digest('hex')
    czesci.push(skrot)
  }
  return `export const DANE = ${JSON.stringify(czesci.join(''))}\n`
}

test('bramki.mjs na konfiguracjach szablonu: czysto -> defekty (kazda bramka z regula) -> naprawa -> czysto', () => {
  const repo = projekt()
  try {
    execFileSync(process.execPath, [SKRYPT, '--dopisz-sume'], { cwd: repo })
    const baza = commit(repo, 'suma migracji')
    const czysto = bramki(repo, baza)
    assert.equal(czysto.kod, 0, JSON.stringify(czysto.wynik))
    assert.equal(czysto.wynik.knip.zastane, 0)

    zapisz(repo, {
      'src/defekty.ts': "export function parsuj(t: string): number | null {\n  try {\n    return Number(JSON.parse(t))\n  } catch {}\n  return null\n}\n",
      'src/suma.ts': `${SUMA.replace('  return a + b', '  if (a < 0) return 0\n  return a + b')}\nexport const martwy = 1\n`,
      'src/suma.test.ts': TEST_SUMY.replace("it('dodaje'", "it('dodaje liczby'").replace('expect(suma(2, 3)).toBe(5)', "expect(typeof suma(2, 3)).toBe('number')"),
      'src/suma.test-d.ts': "import { expectTypeOf, test } from 'vitest'\n\nimport { suma } from './suma'\n\ntest('typ sumy', () => {\n  expectTypeOf(suma(1, 2)).toEqualTypeOf<number>()\n})\n",
      'src/duzy.ts': duzaPaczka(),
      'src/main.ts': "import { DANE } from './duzy'\nimport { suma } from './suma'\n\nexport const wynik = suma(1, 2) + DANE.length\n",
      'supabase/migrations/20260101000000_init.sql': 'create table t (id int);\n-- edycja wypchnietej migracji\n',
    })
    const defekty = bramki(repo, baza)
    assert.equal(defekty.kod, 1)
    const w = defekty.wynik
    assert.deepEqual(reguly(w, 'eslint'), ['no-empty'])
    assert.deepEqual(reguly(w, 'knip').sort(), ['knip/exports', 'knip/files'])
    assert.deepEqual(reguly(w, 'sizeLimit'), ['size-limit'])
    assert.deepEqual(reguly(w, 'migracje'), ['niezmiennosc-migracji'])
    assert.deepEqual(reguly(w, 'migracjeSuma'), ['migrations-sum'])
    assert.equal(w.testyTypow.status, 'ok')
    assert.deepEqual(w.testyUsuniete.trafienia.map((t) => t.opis), ['dodaje'])
    // Stryker mutuje tylko linie fazy: dodany warunek przezywa przy tescie `typeof`.
    assert.ok(w.stryker.trafienia.length > 0)
    assert.ok(w.stryker.trafienia.every((t) => t.plik === 'src/suma.ts' && t.linia === 2), JSON.stringify(w.stryker.trafienia))

    zapisz(repo, {
      'src/defekty.ts': "export function parsuj(t: string): number | null {\n  try {\n    return Number(JSON.parse(t))\n  } catch (e) {\n    throw new Error('zly JSON', { cause: e })\n  }\n}\n",
      'src/suma.ts': SUMA,
      'src/suma.test.ts': TEST_SUMY,
      'src/main.ts': "import { parsuj } from './defekty'\nimport { suma } from './suma'\n\nexport const wynik = suma(1, 2) + (parsuj('1') ?? 0)\n",
      'supabase/migrations/20260101000000_init.sql': 'create table t (id int);\n',
    })
    usun(join(repo, 'src', 'duzy.ts'))
    const naprawa = bramki(repo, baza)
    assert.equal(naprawa.kod, 0, JSON.stringify(naprawa.wynik))

    assert.equal(git(repo, ['status', '--porcelain', '--ignored', '--', '.', ':!node_modules', ':!dist']).split('\n').filter((l) => l.startsWith('!!')).length, 0)
    assert.equal(existsSync(join(repo, '.stryker-tmp')), false)
    assert.ok(defekty.sekundy < BUDZET_SEKUND, `bramki ${defekty.sekundy} s`)
  } finally {
    usun(repo)
  }
})

// Exam Platform 2026-12-30: strony w `app/[examId]/` nie mialy testow mutacyjnych, bo Stryker czyta nawias jak wzorzec.
test('stryker: plik w katalogu z nawiasem jest mutowany, a wynik zawiera tylko linie fazy', () => {
  const repo = projekt()
  const katalog = 'src/(panel)/[examId]'
  try {
    zapisz(repo, { [`${katalog}/suma.ts`]: `${SUMA}export const inna = (a: number): boolean => a > 1\n`, [`${katalog}/suma.test.ts`]: TEST_SUMY })
    const baza = commit(repo, 'strona')
    zapisz(repo, {
      [`${katalog}/suma.ts`]: `${SUMA.replace('  return a + b', '  if (a < 0) return 0\n  return a + b')}export const inna = (a: number): boolean => a > 1\n`,
      [`${katalog}/suma.test.ts`]: TEST_SUMY.replace("it('dodaje'", "it('dodaje liczby'"),
    })
    const p = spawnSync(process.execPath, [SKRYPT, '--baza', baza, '--projekt', repo, '--stryker-pliki', `${katalog}/suma.ts`], { encoding: 'utf8' })
    const { stryker } = JSON.parse(p.stdout)
    assert.equal(stryker.status, 'ok', JSON.stringify(stryker))
    assert.ok(stryker.trafienia.length > 0)
    assert.ok(stryker.trafienia.every((/** @type {Trafienie} */ t) => t.plik === `${katalog}/suma.ts` && t.linia === 2), JSON.stringify(stryker.trafienia))
  } finally {
    usun(repo)
  }
})

// Stryker bez `disableTypeChecks` dopisuje `// @ts-nocheck` do kazdego pliku JS w sandboksie (wzorzec `**/*`), a runner vitest
// uruchamia testy powiazane z mutowanym plikiem. Test, ktory czyta fixture .js (vibersi: atrapa zbudowanej aplikacji
// w testach serwera), dostaje zmieniona tresc i pierwszy przebieg pada — bramka `blad` w fazie 2 (6a pkt 80).
test('stryker.config.json: fixture .js czytany przez test mutowanego pliku zostaje nietkniety, bramka stryker bez bledu', () => {
  const repo = projekt()
  const odczytFixture = "\n  it('czyta fixture bez zmian', () => {\n    expect(readFileSync(new URL('./fixtures/strona.js', import.meta.url), 'utf8')).toBe(\"export const tresc = 'strona'\\n\")\n  })\n"
  const testZFixture = (/** @type {string} */ tresc) => `import { readFileSync } from 'node:fs'\n\n${tresc.replace('})\n})\n', `})${odczytFixture}})\n`)}`
  try {
    zapisz(repo, { 'src/fixtures/strona.js': "export const tresc = 'strona'\n", 'src/suma.test.ts': testZFixture(TEST_SUMY) })
    execFileSync(process.execPath, [SKRYPT, '--dopisz-sume'], { cwd: repo })
    const baza = commit(repo, 'fixture .js')
    zapisz(repo, {
      'src/suma.ts': SUMA.replace('  return a + b', '  if (a < 0) return 0\n  return a + b'),
      'src/suma.test.ts': testZFixture(TEST_SUMY.replace('expect(suma(2, 3)).toBe(5)', 'expect(suma(2, 3)).toBe(5)\n    expect(suma(-1, 3)).toBe(0)')),
    })
    const { wynik } = bramki(repo, baza)
    assert.equal(wynik.stryker.status, 'ok', JSON.stringify(wynik.stryker))
  } finally {
    usun(repo)
  }
})

// Uklad smoke'a P6 (kopia oferty-online): migracje w korzeniu repo, konfiguracje i narzedzia bramek w pakiecie workspace.
test('monorepo: bramki z korzenia biegna tez w pakiecie z narzedziami, trafienia ze sciezka od korzenia', () => {
  const repo = noweRepo()
  try {
    const pakiet = join(repo, 'packages', 'app')
    zapisz(repo, { 'package.json': JSON.stringify({ name: 'mono', private: true }), '.gitignore': 'node_modules\ndist\n', 'supabase/migrations/1_init.sql': 'create table t (id int);\n' })
    symlinkSync(join(BRAMKI, 'node_modules'), join(repo, 'node_modules'))
    zapisz(pakiet, {
      'package.json': JSON.stringify({ name: 'app', private: true, type: 'module' }),
      'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, module: 'ESNext', moduleResolution: 'bundler', noEmit: true, types: [] }, include: ['src'] }),
      'src/suma.ts': SUMA,
    })
    symlinkSync(join(BRAMKI, 'node_modules'), join(pakiet, 'node_modules'))
    copyFileSync(join(BRAMKI, 'eslint.config.szablon.ts'), join(pakiet, 'eslint.config.ts'))
    const baza = commit(repo, 'baza')

    zapisz(repo, {
      'packages/app/src/defekty.ts': "export function parsuj(t: string): number | null {\n  try {\n    return Number(JSON.parse(t))\n  } catch {}\n  return null\n}\n",
      'supabase/migrations/1_init.sql': 'create table t (id bigint);\n',
    })
    const { kod, wynik } = bramki(repo, baza)
    assert.equal(kod, 1)
    assert.deepEqual(wynik.eslint.trafienia.map((t) => [t.plik, t.regula]), [['packages/app/src/defekty.ts', 'no-empty']])
    assert.deepEqual(wynik.migracje.trafienia.map((t) => t.plik), ['supabase/migrations/1_init.sql'])
  } finally {
    usun(repo)
  }
})
