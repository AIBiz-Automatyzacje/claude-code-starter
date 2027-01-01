// Test generatora .coderabbit.yaml (P5, ETAP1B §2): template bazowy + bloki stacku musza dac config, ktory CodeRabbit przyjmie.
// Dlaczego schemat: nieznany klucz albo za dlugie `tone_instructions` (limit 250 zn.) i bot odrzuca config — bez sladu w PR.
// Schemat: kopia https://coderabbit.ai/integrations/schema.v2.json (2026-10-03) w fixtures/ — test dziala offline;
// odswiezenie kopii = swiadoma zmiana.
//
// Uruchomienie:  node --test .claude/skills/coderabbit-setup/__tests__/generator.test.mjs

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { Ajv2020 } from 'ajv/dist/2020.js'
import { parse } from 'yaml'

const KATALOG = dirname(fileURLToPath(import.meta.url))
const SKILL = resolve(KATALOG, '..')
const czytaj = (/** @type {string} */ sciezka) => readFileSync(resolve(SKILL, sciezka), 'utf8')

const OPIS = czytaj('SKILL.md')
const BAZA = czytaj('templates/coderabbit-base.yaml')
const BLOKI = czytaj('reference/stack-blocks.md')
const SCHEMAT = JSON.parse(czytaj('__tests__/fixtures/coderabbit-schema.v2.json'))

/** @typedef {{ path: string, instructions: string }} Instrukcja */
/** @typedef {{ filtry: string[], instrukcje: Instrukcja[] }} BlokStacku */

/** Bloki ```yaml z reference/stack-blocks.md, kazdy pod naglowkiem `## <stack>`. @returns {Map<string, BlokStacku>} */
function blokiStackow() {
  /** @type {Map<string, BlokStacku>} */
  const wynik = new Map()
  for (const sekcja of BLOKI.split(/^## /m).slice(1)) {
    const nazwa = sekcja.slice(0, sekcja.indexOf('\n')).trim()
    const kod = /```yaml\n([\s\S]*?)```/.exec(sekcja)
    assert.ok(kod, `stack "${nazwa}" bez bloku yaml`)
    const [filtry, instrukcje] = kod[1].split(/^# path_instructions.*$/m)
    wynik.set(nazwa, {
      filtry: parse(filtry.replace(/^# path_filters.*$/m, '')) ?? [],
      instrukcje: parse(instrukcje ?? '') ?? [],
    })
  }
  return wynik
}

// Sciezka regul kodu zyje w jednej stalej w SKILL.md (P12 ja zmieni); template ma w jej miejscu {{CODING_RULES}}.
const STALA = /`CODING_RULES = ([^`]+)`/.exec(OPIS)?.[1]
// Reguly stacku (IU-1.9): mechanizm zalezny od stacku (np. wyjatki od zakazu `as`) bot czyta z rules/stack.md wariantu.
const STALA_STACKU = /`STACK_RULES = ([^`]+)`/.exec(OPIS)?.[1]

/** Config tak, jak skleja go skill: baza ze stalymi + bloki wybranych stackow. @param {BlokStacku[]} bloki */
function zbuduj(bloki) {
  const config = parse(BAZA.replaceAll('{{CODING_RULES}}', STALA ?? '{{CODING_RULES}}')
    .replaceAll('{{STACK_RULES}}', STALA_STACKU ?? '{{STACK_RULES}}'))
  for (const b of bloki) {
    config.reviews.path_filters.push(...b.filtry)
    config.reviews.path_instructions.push(...b.instrukcje)
  }
  return config
}

const ajv = new Ajv2020({ allErrors: true })
ajv.addKeyword('enumNames') // adnotacja edytora w schemacie CodeRabbit, bez znaczenia dla walidacji
const waliduj = ajv.compile(SCHEMAT)

/** @param {unknown} config */
function bledySchematu(config) {
  return waliduj(config) ? [] : (waliduj.errors ?? []).map((e) => `${e.instancePath} ${e.message}`)
}

test('baza i kazdy blok stacku daja config zgodny ze schematem CodeRabbit', () => {
  const stacki = blokiStackow()
  assert.ok(stacki.size >= 5, `oczekiwano 5 stackow, jest ${stacki.size}`)
  assert.deepEqual(bledySchematu(zbuduj([])), [], 'sama baza')
  assert.deepEqual(zbuduj([]).reviews.auto_review.ignore_title_keywords, ['WIP', 'DO NOT MERGE'])
  for (const [nazwa, blok] of stacki) {
    assert.ok(blok.instrukcje.length > 0, `stack "${nazwa}" bez path_instructions`)
    assert.deepEqual(bledySchematu(zbuduj([blok])), [], `baza + ${nazwa}`)
  }
})

// aa-exam PR #52: check `quality` padl na format:check, bo template mial komentarze w linii po kilku spacjach, a Prettier
// zostawia jedna. Asercja regexem zamiast Prettiera: szablon nie ma go w zaleznosciach.
test('komentarz w linii stoi po jednej spacji (Prettier): baza i bloki YAML stackow', () => {
  const zle = (/** @type {string} */ yaml) => yaml.split('\n').filter((l) => /\S {2,}#/.test(l))
  assert.deepEqual(zle(BAZA), [], 'templates/coderabbit-base.yaml')
  const bloki = [...BLOKI.matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1])
  assert.ok(bloki.length >= 5, `oczekiwano 5 blokow yaml, jest ${bloki.length}`)
  assert.deepEqual(bloki.flatMap(zle), [], 'reference/stack-blocks.md')
})

// Projekt z Prettierem ma wlasna konfiguracje (np. singleQuote), ktorej template nie zna — skill formatuje wynik jego Prettierem.
test('skill formatuje wygenerowany config Prettierem projektu, gdy projekt go ma', () => {
  assert.match(OPIS, /prettier --write \.coderabbit\.yaml/)
  assert.match(OPIS, /format:check/)
})

// Schemat zabrania nieznanych kluczy tylko w korzeniu (literowka `reveiws` gubi cala sekcje review).
test('schemat lapie za dlugie tone_instructions i nieznany klucz w korzeniu', () => {
  const config = zbuduj([])
  config.tone_instructions = 'x'.repeat(251)
  config.reveiws = config.reviews
  const bledy = bledySchematu(config)
  assert.ok(bledy.some((b) => b.startsWith('/tone_instructions')), bledy.join('\n'))
  assert.ok(bledy.some((b) => b.includes('additional properties')), bledy.join('\n'))
})

/** Instrukcje bloku glownego `**\/*.{ts,tsx}` — dotycza kazdego pliku TS, takze testow i texts.ts. @returns {string} */
function blokGlowny() {
  const glowny = zbuduj([]).reviews.path_instructions.find((/** @type {Instrukcja} */ i) => i.path === '**/*.{ts,tsx}')
  assert.ok(glowny, 'brak bloku glownego **/*.{ts,tsx}')
  return glowny.instructions
}

// ETAP1B §2: prog 300/50 dal 80 uwag szumu (przekroczenia o <20%, np. 305 vs 300) — prog 360/60, ten sam co ESLint (P6).
test('prog rozmiaru 360/60 w bloku glownym, bez progu 300/50 w zadnej instrukcji', () => {
  assert.match(blokGlowny(), /360 linii/)
  assert.match(blokGlowny(), /60 linii/)
  /** @type {[string, BlokStacku][]} */
  const warianty = [['baza', { filtry: [], instrukcje: [] }], ...blokiStackow()]
  for (const [nazwa, blok] of warianty) {
    for (const i of zbuduj([blok]).reviews.path_instructions) {
      assert.doesNotMatch(i.instructions, /\b(300|50) linii/, `${nazwa}: ${i.path}`)
    }
  }
})

// Instrukcje per glob SUMUJA sie, nie nadpisuja: wyjatek w `**/*.test.{ts,tsx}` nie zdejmuje progu z bloku glownego
// (template-assets.test.ts 1185 linii zgloszony mimo wyjatku; texts.ts 515 linii) — wyjatek musi stac w bloku glownym.
test('wyjatki od progu rozmiaru (pliki testowe, texts.ts) stoja w bloku glownym', () => {
  assert.match(blokGlowny(), /\*\.test\./)
  assert.match(blokGlowny(), /texts\.ts/)
})

test('sciezka regul kodu wystepuje w skillu raz — w stalej CODING_RULES, z ktorej skill podstawia ja do template', () => {
  assert.ok(STALA, 'SKILL.md bez stalej `CODING_RULES = <sciezka>`')
  const wystapienia = [OPIS, BAZA, BLOKI].flatMap((t) => t.match(/coding-rules/g) ?? [])
  assert.equal(wystapienia.length, 1, 'sciezka regul kodu poza stala')
  const config = zbuduj([...blokiStackow().values()])
  assert.ok(config.knowledge_base.code_guidelines.filePatterns.includes(STALA))
  assert.ok(blokGlowny().includes(STALA))
  assert.doesNotMatch(JSON.stringify(config), /\{\{CODING_RULES\}\}/, 'niepodstawiony znacznik w configu')
})

test('reguly stacku: stala STACK_RULES podstawiona w bloku glownym i knowledge_base, baza bez mechanizmu stacku web', () => {
  assert.equal(STALA_STACKU, '.claude/rules/stack.md', 'SKILL.md bez stalej `STACK_RULES = <sciezka>`')
  const config = zbuduj([])
  assert.ok(config.knowledge_base.code_guidelines.filePatterns.includes(STALA_STACKU))
  assert.ok(blokGlowny().includes(STALA_STACKU))
  assert.doesNotMatch(JSON.stringify(config), /\{\{STACK_RULES\}\}/, 'niepodstawiony znacznik w configu')
  assert.doesNotMatch(BAZA, /\bDOM\b/)
})

// nav-icons.tsx zgloszony w PR 1 i znow 9 PR-ow pozniej: regula „jeden eksport per plik” bez wyjatku dla kolekcji.
test('regula „jeden eksport per plik” dotyczy ekranow, kolekcje sa wyjatkiem w tej samej instrukcji', () => {
  const zRegula = [...blokiStackow().values()].flatMap((b) => b.instrukcje).filter((i) => /jeden (eksport|export)/i.test(i.instructions))
  assert.ok(zRegula.length > 0, 'zadna instrukcja nie niesie reguly — test do aktualizacji')
  for (const i of zRegula) assert.match(i.instructions, /kolekcj/, i.path)
})

// Seedy E2E nie mialy instrukcji (wpis dla scripts/**/*.ts ich nie obejmuje) — uwaga P1: straznik seeda nie potwierdzal
// pochodzenia konta przed `delete from auth.users`. Seedy to konwencja pipeline'u (e2e/seeds/), wiec wpis stoi w bazie.
test('seedy e2e/seeds/*.sql maja w bazie instrukcje granicy zaufania', () => {
  const seedy = zbuduj([]).reviews.path_instructions.find((/** @type {Instrukcja} */ i) => i.path === 'e2e/seeds/**/*.sql')
  assert.ok(seedy, 'brak wpisu dla e2e/seeds/**/*.sql')
  assert.match(seedy.instructions, /granic\S* zaufania/)
  assert.match(seedy.instructions, /potwierdza/)
})

// ~8 uwag szumu: preferencje bota bez wplywu na wykrywalnosc regresji. Blok testow nie moze ich jednoczesnie zadac.
test('tone_instructions wylacza uklad Arrange-Act-Assert, docstringi i DRY w testach, a blok testow ich nie wymaga', () => {
  const config = zbuduj([])
  for (const fraza of [/Arrange-Act-Assert/, /docstring/, /DRY w testach/]) assert.match(config.tone_instructions, fraza)
  const testy = config.reviews.path_instructions.find((/** @type {Instrukcja} */ i) => i.path === '**/*.test.{ts,tsx}')
  assert.ok(testy, 'brak bloku testow')
  assert.doesNotMatch(testy.instructions, /Arrange-Act-Assert/)
})

test('template spelnia kontrakt pipeline\'u /dev-pr (CLAUDE.md poza recenzja)', async () => {
  const { odstepstwaKontraktu } = await import('../../../scripts/pr/kontrakt-bota.mjs')
  assert.deepEqual(odstepstwaKontraktu(BAZA, { galaz: 'main' }), [])
})

// CodeRabbit wycofal ustawienia docstrings 11.11.2026 (changelog: ignorowane, mozna usunac), a kontrakt nadal ich wymagal.
test('wycofane ustawienia docstrings: nie ma ich w bazie, a config bez nich i config z nimi spelnia kontrakt', async () => {
  const { odstepstwaKontraktu } = await import('../../../scripts/pr/kontrakt-bota.mjs')
  assert.doesNotMatch(BAZA, /^\s*docstrings:/m)
  assert.deepEqual(odstepstwaKontraktu(`${BAZA}\ncode_generation:\n  docstrings:\n    language: pl-PL\n`, { galaz: 'main' }), [])
})

test('wytyczne z docs/: baza podaje je z applyTo, a kontrakt czyta obie postaci wpisu i sprawdza istnienie plikow', async () => {
  const { odstepstwaKontraktu, ostrzezenieWytycznychZDocs, wytyczneBota } = await import('../../../scripts/pr/kontrakt-bota.mjs')
  const SPIS = 'docs/learned-patterns.md'
  const tak = () => true
  assert.deepEqual(zbuduj([]).knowledge_base.code_guidelines.filePatterns.at(-1), { files: SPIS, applyTo: '**/*' })
  for (const w of zbuduj([...blokiStackow().values()]).knowledge_base.code_guidelines.filePatterns) assert.ok(typeof w !== 'string' || !w.startsWith('docs/'), String(w))
  assert.deepEqual(wytyczneBota(BAZA).at(-1), { pliki: [SPIS], obiekt: true })
  assert.deepEqual(ostrzezenieWytycznychZDocs(BAZA, tak), [])
  // Wpis-obiekt liczy sie jak kazdy inny: martwa sciezka to odstepstwo, a zywa nie moze nim byc (stary parser bral „files: ...” za nazwe pliku).
  assert.match(odstepstwaKontraktu(BAZA, { istnieje: (p) => p !== SPIS }).join(), /nieistniejace pliki: docs\/learned-patterns\.md$/)

  const z = (/** @type {string} */ wpisy) => `  code_guidelines:\n    filePatterns:${wpisy}\n  learnings:\n    scope: auto\n`
  /** @type {Array<[string, ReturnType<typeof wytyczneBota>]>} */
  const postacie = [
    ['\n      - applyTo: "src/**/*.{ts,tsx}, lib/**"\n        files: "docs/a.md, docs/b.md" # komentarz', [{ pliki: ['docs/a.md', 'docs/b.md'], obiekt: true }]],
    ["\n      - { files: 'docs/a.md', applyTo: '**/*' }\n      - CLAUDE.md # komentarz", [{ pliki: ['docs/a.md'], obiekt: true }, { pliki: ['CLAUDE.md'], obiekt: false }]],
    ['\n    - "docs/a.md"', [{ pliki: ['docs/a.md'], obiekt: false }]],
    [' ["CLAUDE.md", docs/a.md]', [{ pliki: ['CLAUDE.md'], obiekt: false }, { pliki: ['docs/a.md'], obiekt: false }]],
  ]
  for (const [wpisy, oczekiwane] of postacie) assert.deepEqual(wytyczneBota(z(wpisy)), oczekiwane, wpisy)
  assert.match(ostrzezenieWytycznychZDocs(z('\n      - "docs/a.md"'), tak).join(), /docs\/a\.md samym tekstem/)
  assert.match(ostrzezenieWytycznychZDocs(z('\n      - CLAUDE.md'), tak).join(), /nie ma docs\/learned-patterns\.md/)
  assert.deepEqual(ostrzezenieWytycznychZDocs(z('\n      - CLAUDE.md'), () => false), [], 'projekt bez spisu')
})

// PR-y z samym .coderabbit.yaml zuzyly caly limit recenzji (vibersi PR #70, dashboard PR #258), a slowo w tytule wylaczylo recenzje PR-om
// ze zmiana package.json i testow (aa-exam PR #83, #84). O pominieciu decyduja wiec pliki, nie tytul. Stary config to ostrzezenie, nie
// odstepstwo: odstepstwo zatrzymaloby start /dev-pr w kazdym projekcie.
test('pominiecie recenzji decyduja pliki: synchronizacja i ustawienia bota poza recenzja, kod zawsze w recenzji, tytul bez znaczenia', async (t) => {
  const { kontraktBota, odstepstwaKontraktu, ostrzezeniaSynca } = await import('../../../scripts/pr/kontrakt-bota.mjs')
  const { doRecenzji, filtrySciezek } = await import('../../../scripts/pr/rozmiar.mjs')
  const pomijane = ['.coderabbit.yaml', '.claude/.template-version', '.claude/settings.json', '.claude/scripts/bramki/ci.mjs', 'CLAUDE.md']
  const recenzowane = ['src/a.ts', 'package.json', 'vitest.config.ts', '.github/workflows/ci.yml', '.gitignore']
  assert.deepEqual([...pomijane, ...recenzowane].filter((p) => doRecenzji(p, filtrySciezek(BAZA))), recenzowane)
  assert.deepEqual(ostrzezeniaSynca(BAZA), [])

  const bezFiltra = BAZA.replace('    - "!.coderabbit.yaml"\n', '')
  const zeSlowem = (/** @type {string} */ slowo) => BAZA.replace('      - "WIP"\n', `      - "WIP"\n      - "${slowo}"\n`)
  assert.equal(ostrzezeniaSynca(bezFiltra).length, 1)
  assert.match(ostrzezeniaSynca(bezFiltra)[0], /^path_filters bez "!\.coderabbit\.yaml"/)
  assert.deepEqual(ostrzezeniaSynca(BAZA.replace('"!.coderabbit.yaml"', '"!**/.coderabbit.*"')), [], 'inny wzorzec tego samego wykluczenia')
  for (const slowo of ['chore(szablon)', 'Chore(Szablon)', 'chore']) assert.ok(ostrzezeniaSynca(zeSlowem(slowo)).join().startsWith(`ignore_title_keywords ma "${slowo}"`), slowo)
  assert.deepEqual(ostrzezeniaSynca(zeSlowem('chore(deps)')), [], 'inne slowo zaczynajace sie od chore')
  for (const stary of [bezFiltra, zeSlowem('chore(szablon)')]) assert.deepEqual(odstepstwaKontraktu(stary, { galaz: 'main' }), [], 'stary config nie zatrzymuje startu /dev-pr')

  const projekt = mkdtempSync(join(tmpdir(), 'kontrakt-bota-'))
  t.after(() => rmSync(projekt, { recursive: true, force: true }))
  assert.deepEqual(kontraktBota(projekt).ostrzezenia, [], 'brak pliku to odstepstwo, bez ostrzezenia')
  writeFileSync(join(projekt, '.coderabbit.yaml'), bezFiltra)
  assert.equal(kontraktBota(projekt, { galaz: 'main' }).ostrzezenia.length, 1)
  writeFileSync(join(projekt, '.coderabbit.yaml'), BAZA)
  assert.deepEqual(kontraktBota(projekt, { galaz: 'main' }).ostrzezenia, [])
})

test('bloki stackow: Node dziala obok frontendu, Drizzle wyklucza pliki generowane', () => {
  assert.match(BLOKI, /także obok frontendu/)
  assert.ok(blokiStackow().get('Drizzle (migracje SQL)')?.filtry.includes('!drizzle/meta/**'))
})

test('instalacja bota: 403 nie znaczy braku aplikacji, rozstrzygaja komentarze takze przy kodzie', () => {
  assert.match(OPIS, /Błąd 403[\s\S]*nie że aplikacji brak/)
  assert.match(OPIS, /pulls\/<nr>\/comments/)
})
