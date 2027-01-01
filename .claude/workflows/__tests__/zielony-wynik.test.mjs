// Zielony wynik bez pokrycia: cale review-wf i autopilot na atrapach agentow.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/zielony-wynik.test.mjs
//
// DLACZEGO (ocena zewnetrzna szablonu, 1.01.2027): piec miejsc oddawalo PASS albo CZYSTE, chociaz uwaga, glos sceptyka, kontrola testu,
// build albo recenzent zniknely po drodze. Kazdy test psuje jedno ogniwo i sprawdza, ze wynik nie robi sie od tego zielony.

import test from 'node:test'
import assert from 'node:assert/strict'

import { Ajv } from 'ajv'

import { KOD_PLIK } from '../../scripts/dossier/sygnaly.mjs'
import { uruchomWorkflow } from './atrapy-workflowow.mjs'

/** @typedef {Record<string, any>} Obiekt */
/** @typedef {import('./typy.mjs').Finding} Finding */

// ── Review fazy ────────────────────────────────────────────────────────────

const ZA = { etykieta: 'AGREE', uzasadnienie: 'tak', dowod: '' }
const PRZECIW = { etykieta: 'DISAGREE_EVIDENCE', uzasadnienie: 'nie', dowod: 'src/b.ts:2' }
/** @param {string} opis @param {Partial<Finding>} [pola] @returns {Finding} */
const finding = (opis, pola = {}) => ({ severity: 'P1', typ: 'KOD', plik: 'src/a.ts:1', opis, ...pola })

/**
 * @param {{ pliki?: string[], osie?: Record<string, Finding[]>, glosy?: unknown[], przebiegi?: Obiekt[], zapis?: Obiekt }} p
 *   glosy: odpowiedzi trzech sceptykow P1 (null = sceptyk padl); P2 zawsze potwierdzone; zapis: dodatkowe pola wyniku scribe'a
 */
async function review({ pliki = ['src/a.ts'], osie = {}, glosy = [ZA, ZA, ZA], przebiegi = [], zapis = {} }) {
  const dossier = { pliki: pliki.map((plik) => ({ plik, czegoDotyczy: 'zmieniony (+3)' })), warstwy: { ui: false, dane: false, typowanie: true, nowyModul: false }, e2eCheckboxy: przebiegi.length }
  const r = await uruchomWorkflow('dev-docs-review-wf', { sciezka: 'docs/active/x', faza: 1, dossier, srodowiskoE2E: 'gotowe' }, (etykieta) => {
    if (etykieta === 'review:e2e') return { findings: osie.e2e ?? [], przebiegi }
    if (etykieta.startsWith('review:')) return { findings: osie[etykieta.slice('review:'.length)] ?? [] }
    if (etykieta === 'dedup:semantyczny') return { duplikaty: [] }
    if (etykieta.startsWith('verify-batch:')) return { werdykty: [0, 1, 2, 3].map((indeks) => ({ indeks, ...ZA })) }
    if (etykieta.startsWith('verify:')) return glosy[Number(etykieta.split(':').pop())]
    return etykieta.startsWith('scribe:') ? { fazaNumer: 1, zKsiegowania: [], raportSciezka: 'r.md', e2e: { passed: 0, failed: 0, skipped: 0 }, ...zapis } : null
  })
  const recenzenci = r.wywolania.map((w) => w.etykieta).filter((e) => e.startsWith('review:') && e !== 'review:e2e').map((e) => e.slice('review:'.length))
  return { ...r, recenzenci, uwagi: r.wynik.findings.map((/** @type {Finding} */ f) => [f.severity, f.typ, f.opis]) }
}

test('A1: uwaga potwierdzona przez sceptykow zostaje w wyniku takze wtedy, gdy autor raportu jej nie oddal', async () => {
  const r = await review({ osie: { security: [finding('brak autoryzacji')] }, zapis: { findings: [], liczniki: { p1: 0, p2: 0, p3: 0 }, severityGate: 'CZYSTE' } })
  assert.deepEqual(r.wynik.findings, [finding('brak autoryzacji', { os: 'security' })])
  assert.deepEqual([r.wynik.severityGate, r.wynik.liczniki.p1], ['BLOKUJE', 1])
})

test('A1: nowe uwagi z ksiegowania dochodza do listy i do licznikow, a przepisana kopia nie daje drugiej naprawy ani nizszej wagi', async () => {
  const komenda = finding('Weryfikacja `pnpm build` FAIL', { severity: 'P2', plik: 'docs/active/x/x-zadania.md:9' })
  const decyzja = finding('czy wlaczyc platny plan dostawcy', { severity: 'P2', typ: 'DECYZJA', plik: 'src/b.ts:2' })
  const kopie = [finding('Brak autoryzacji', { severity: 'P2' }), { ...decyzja, typ: 'KOD' }]
  const r = await review({ osie: { security: [finding('brak autoryzacji'), decyzja] }, glosy: [null, null, null], zapis: { zKsiegowania: [komenda, ...kopie], e2e: { passed: 2, failed: 0, skipped: 1 } } })
  assert.deepEqual(r.uwagi.map((/** @type {string[]} */ u) => u.slice(0, 2)), [['P1', 'KOD'], ['P2', 'DECYZJA'], ['P2', 'KOD']])
  assert.equal(r.uwagi[2][2], komenda.opis)
  assert.deepEqual([r.wynik.liczniki.p1, r.wynik.liczniki.p2, r.wynik.liczniki.decyzje, r.wynik.e2e.passed], [1, 1, 1, 2])
})

test('A1: czerwona komenda z ksiegowania zostaje, chociaz recenzent dal drobna uwage o tej samej linii', async () => {
  const linia = { plik: 'docs/active/x/x-zadania.md:9' }
  const poczatek = 'Weryfikacja: `pnpm test src/modul/publikacja/handler` w pliku zadan '
  const r = await review({ osie: { security: [finding(`${poczatek}nie ma asercji`, { ...linia, severity: 'P3' })] }, zapis: { zKsiegowania: [finding(`${poczatek}FAIL`, { ...linia, severity: 'P2' })] } })
  assert.deepEqual([r.wynik.severityGate, r.wynik.liczniki.p2, r.wynik.liczniki.p3], ['ZASTRZEZENIA', 1, 1])
})

test('A1: autor raportu zna umowe — schemat wymaga nowych uwag P2 i P3, listy uwag nie przyjmuje, a polecenie mowi, czego nie przepisywac', async () => {
  const { opcje, prompt } = (await review({})).wywolania.find((w) => w.etykieta.startsWith('scribe:')) ?? assert.fail('brak scribe')
  const schemat = new Ajv({ strict: false }).compile(opcje.schema)
  const wynik = (/** @type {string} */ severity) => ({ fazaNumer: 1, raportSciezka: 'r.md', zKsiegowania: [finding('x', { severity })] })
  assert.deepEqual(['P2', 'P3', 'P1'].map((w) => schemat(wynik(w))), [true, true, false])
  assert.equal(schemat({ fazaNumer: 1, raportSciezka: 'r.md' }), false)
  assert.equal(schemat({ ...wynik('P2'), findings: [] }), false)
  assert.match(prompt, /zKsiegowania = tylko nowe uwagi z punktu 3b \(P2 i P3\); listy Findings nie przepisuj/)
})

// Dashboard, zadanie E2, faza 6: recenzent zgodnosci czytal plik zadan, zanim tester skonczyl; oba scenariusze dostaly potem PASS.
test('A1, wyjatek: „checkbox [E2E] nieodhaczony” odpada tylko wtedy, gdy tester w tym samym review dal PASS kazdemu nazwanemu scenariuszowi', async () => {
  const przebieg = (/** @type {string} */ flow, wynik = 'PASS') => ({ checkbox: `Test: [E2E] \`${flow}\``, flow, wynik, przyczyna: wynik === 'SKIP' ? 'harness' : 'nie-dotyczy', dowod: 'zrzut' })
  const opis = 'IU-20, checkbox „[E2E] panel” był nieodhaczony i bez przebiegu'
  const zostaje = async (/** @type {string} */ o, /** @type {Obiekt[]} */ przebiegi, pola = {}, os = 'spec-compliance') =>
    (await review({ osie: { [os]: [finding(o, { severity: 'P2', typ: 'E2E', ...pola })] }, przebiegi })).wynik.findings.length === 1
  const pass = [przebieg('panel')]
  for (const o of [opis, `${opis} (klik w wiersz „3 z 3”, ponowne otwarcie).`, 'linia Test: [E2E] `panel` nie jest odhaczona', 'checkbox [E2E] `panel` niezaznaczony']) assert.equal(await zostaje(o, pass), false, o)
  assert.equal(await zostaje(opis, [...pass, przebieg('lista', 'FAIL')]), false, 'porazka innego scenariusza ma wlasna uwage testera')

  assert.equal(await zostaje(opis, [...pass, przebieg('panel', 'FAIL')]), true, 'FAIL tego samego scenariusza')
  assert.equal(await zostaje(opis, [przebieg('panel', 'SKIP')]), true, 'SKIP to nie dowod')
  assert.equal(await zostaje(opis, [przebieg('panel-dark')]), true, 'inny scenariusz o podobnej nazwie')
  for (const pola of [{ typ: 'KOD' }, { severity: 'P1' }]) assert.equal(await zostaje(opis, pass, pola), true, JSON.stringify(pola))
  assert.equal(await zostaje(opis, pass, {}, 'e2e'), true, 'uwaga samego testera')
  for (const o of [
    'Linie [E2E] `panel` i `lista` sa nieodhaczone', 'Scenariusz [E2E] `panel`: zgoda jest domyslnie zaznaczona, a wg planu ma byc niezaznaczona',
    '[E2E] `panel` nie sprawdza, ze checkbox zgody jest po wejsciu niezaznaczony', `${opis}, a seed nie obejmuje pustej listy z R4`, '[E2E] panel ladowania nieodhaczony', 'checkboxy [E2E] fazy nieodhaczone',
  ]) assert.equal(await zostaje(o, pass), true, o)

  const raport = (await review({ osie: { 'spec-compliance': [finding(opis, { severity: 'P2', typ: 'E2E' })] }, przebiegi: pass })).wywolania.find((w) => w.etykieta.startsWith('scribe:'))?.prompt ?? ''
  assert.match(raport, /"powodObalenia": "tester E2E dal PASS temu scenariuszowi w tym review"/, 'slad zostaje w raporcie')
})

test('A2: P1 nie znika ani nie traci wagi po jednym glosie, gdy dwoch sceptykow padlo; dwa dowody nadal wystarcza', async () => {
  const osie = { security: [finding('brak autoryzacji')] }
  const jeden = await review({ osie, glosy: [PRZECIW, null, null] })
  assert.equal(jeden.wynik.severityGate, 'BLOKUJE')
  assert.match(jeden.uwagi[0][2], /^\[NIEZWERYFIKOWANY — 1 glos[\s\S]*dowod: src\/b\.ts:2/)
  assert.equal(jeden.wynik.przebieg.niezweryfikowane, 1)
  assert.deepEqual((await review({ osie, glosy: [PRZECIW, PRZECIW, null] })).uwagi, [])
})

test('A5: kod w kazdym jezyku i rozszerzeniu budzi pelny sklad, takze rozszerzenie, ktorego szablon nie zna', async () => {
  const PELNY = ['security', 'code-quality', 'correctness', 'spec-compliance', 'test-coverage']
  for (const plik of ['src/a.ts', 'src/a.mts', 'src/a.cts', 'src/A.java', 'src/A.kt', 'src/a.php', 'src/A.astro', 'src/a.nowyjezyk', 'schema.prisma', 'Dockerfile', '.husky/pre-commit', 'supabase/migrations/1.sql']) {
    assert.deepEqual((await review({ pliki: [plik] })).recenzenci, PELNY, plik)
  }
})

test('A5: dokumenty, zasoby i konfiguracja nie budza nikogo, a sam arkusz stylow tylko recenzenta zgodnosci', async () => {
  const bezKodu = ['README.md', 'docs/plans/plan.md', 'LICENSE', 'public/logo.svg', 'public/a.woff2', 'pnpm-lock.yaml', 'package.json', '.gitignore', '.env.e2e.example', '.env.e2e', 'bun.lockb', 'assets/a.glb', 'LICENSE-MIT']
  assert.deepEqual((await review({ pliki: bezKodu })).recenzenci, [])
  for (const plik of ['src/index.css', 'src/x.module.scss']) assert.deepEqual((await review({ pliki: [plik] })).recenzenci, ['spec-compliance'], plik)
})

test('A5: kazde rozszerzenie kodu z sygnalow dossier jest kodem takze przy wyborze recenzentow', async () => {
  const rozszerzenia = /\(([^)]+)\)/.exec(KOD_PLIK.source)?.[1].split('|') ?? []
  assert.ok(rozszerzenia.includes('ts') && rozszerzenia.length > 5, 'lista odczytana ze wzorca')
  const r = await review({ pliki: rozszerzenia.map((x) => `src/a.${x}`) })
  assert.equal(r.wynik.przebieg.plikiKodu, rozszerzenia.length)
})

// ── Autopilot ──────────────────────────────────────────────────────────────

const A = 'a'.repeat(40)
const ZIELONA = { wynik: 'PASS', typecheck: 'PASS', lint: 'PASS', testy: 'PASS 10/10', build: 'PASS', decyzjeOtwarte: [], stanZapisany: true }
const lista = { sprawdzono: 'x', pozycje: [] }
const kontrola = (/** @type {Obiekt[]} */ testy) => ({ listy: { 'K-1': lista, 'K-2': lista, 'K-3': lista, 'K-4': lista, 'K-5': lista, 'K-6': { sprawdzono: 'x', testy }, 'K-7': lista }, bramki: lista })
const FIX = { naprawione: 1, pozostaje: 0, typy: { kod: 1, test: 0, e2e: 0 }, e2eReweryfikacja: 'n/a', walidacja: 'PASS', commity: ['abc1234'], nienaprawione: [], zostaly: [], nierozwiazaneP1: 0, nierozwiazaneP2: 0, stanZapisany: true }

/** @param {Obiekt} agenci etykieta → odpowiedz @param {Obiekt} [faza] pola fazy w stanie */
async function autopilot(agenci, faza = {}) {
  const { wynik, wywolania, logi } = await uruchomWorkflow('dev-autopilot-wf', 'docs/active/x', (etykieta) => {
    if (etykieta in agenci) return agenci[etykieta]
    if (etykieta === 'bootstrap') {
      return {
        nazwaZadania: 'x', branch: { aktualny: 'a', wymagany: 'a', zgodny: true }, bazaZielona: { sha: 'abc1234', wynik: 'PASS' }, zrodloStanu: 'state-json', rozbieznosci: [],
        wejscie: { zmiany: [], doctorKod: 0, doctorWynik: '', kodJakPrzyTescie: true, decyzje: { glowna: null, katalog: false, linie: [] }, blokery: { checklista: null, blokery: [] } },
        fazy: [{ numer: 1, nazwa: 'Faza 1', execute: 'done', review: 'done', fix: 'none', otwarteFindingi: [], baza: A, ...faza }],
        zakonczenie: { walidacja: 'pending', complete: 'pending', compound: 'done' },
      }
    }
    if (etykieta === 'e2e:start') return { status: 'pominieto', scenariusze: 0, figmaScreens: false, envE2e: false, bazaE2e: false, serwer: 'brak', url: null, log: null, bledy: [], detal: '', naprawa: '', stdout: null, stanZapisany: true }
    if (etykieta === 'warmup:vitest') return { status: 'pominieto', detal: '' }
    if (etykieta === 'stan:zapis') return { zapisano: true, poprawnyJson: true }
    if (etykieta === 'walidacja-koncowa') return { ...ZIELONA }
    if (etykieta === 'stop:commit-artefaktow') return { zacommitowano: true, commit: 'abc1234', brudnePozaZadaniem: [], stanZapisany: true }
    return null
  }, (nazwa) => (nazwa === 'dev-docs-complete-wf' ? { archiwum: 'docs/completed/x', commit: 'abc1234', smokeStatus: 'brak-pozycji' } : null))
  return { wynik, logi, prompt: (/** @type {string} */ e) => wywolania.find((w) => w.etykieta === e)?.prompt }
}

test('A3: czerwony typecheck, lint albo build zatrzymuje zadanie, chociaz agent wpisal wynik PASS', async () => {
  assert.equal((await autopilot({})).wynik.status, 'OK', 'proba kontrolna: zielona walidacja konczy zadanie')
  for (const krok of ['typecheck', 'lint', 'build']) {
    const r = await autopilot({ 'walidacja-koncowa': { ...ZIELONA, [krok]: 'FAIL' } })
    assert.deepEqual([r.wynik.status, r.wynik.powod], ['STOP', 'walidacja koncowa FAIL'], krok)
    assert.match(r.wynik.naprawa, new RegExp(`${krok}: FAIL`), 'operator widzi, co padlo')
  }
  for (const pola of [{ lint: 'SKIPPED' }, { build: 'n/a' }]) assert.equal((await autopilot({ 'walidacja-koncowa': { ...ZIELONA, ...pola } })).wynik.status, 'OK')
})

test('A4: naprawa, o ktorej kontrola nic nie napisala, idzie do tury poprawek; z wpisem, zostawiona operatorowi albo nieaktualna nie', async () => {
  const faza = { fix: 'pending', otwarteFindingi: [finding('styl', { severity: 'P2', os: 'code-quality' }), finding('wyscig zapisow', { severity: 'P2', os: 'correctness' })] }
  const poprawka = async (/** @type {Obiekt} */ fix, /** @type {Obiekt | null} */ k) => (await autopilot({ 'fix:faza-1': fix, 'fix:kontrola:faza-1': k, 'decyzje:zapis:faza-1': { zapisano: true, commit: 'abc1234' }, 'fix:poprawka:faza-1': FIX }, faza)).prompt('fix:poprawka:faza-1')
  const polecenie = await poprawka(FIX, kontrola([]))
  assert.match(polecenie ?? '', /"zrodlo": "K-6",\s+"plik": "src\/a\.ts:1",\s+"opis": "naprawa P2 bez wyniku kontroli testu/)
  assert.equal(await poprawka(FIX, kontrola([{ nr: 2, finding: 'src/a.ts:1', waga: 'P2', test: 'src/a.test.ts', czerwonyPrzedPoprawka: true }])), undefined)
  const bezTestu = kontrola([{ nr: 2, finding: 'src/a.ts:1', waga: 'P2', test: null, czerwonyPrzedPoprawka: false }])
  for (const fix of [{ ...FIX, zostaly: [2], nienaprawione: ['OPERATOR: src/a.ts:1 — platny plan'] }, { ...FIX, zamknieteBezZmiany: [2] }]) {
    for (const k of [kontrola([]), bezTestu]) assert.equal(await poprawka(fix, k), undefined)
  }
  assert.equal(await poprawka(FIX, null), undefined, 'kontrola padla: jak dotad faza idzie dalej')
})
