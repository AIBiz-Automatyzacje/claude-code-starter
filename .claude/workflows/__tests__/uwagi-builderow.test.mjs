// Cykl zycia uwagi agenta budujacego (plan krotszego odbioru, faza 4): pole `doPodjecia` w wyniku buildera, numeracja uwag
// w execute-wf, polecenia w plikach rol.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/uwagi-builderow.test.mjs
//
// DLACZEGO: w aa-exam przyczyne rozjazdu 48 ekranow z makieta builder zapisal w dzienniku zadania i nikt jej nie podjal.
// Workflow execute biegnie tu w calosci na atrapach agentow: test widzi wynik, ktory dostaje autopilot, a nie tekst zrodla.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { Ajv } from 'ajv'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const EXECUTE = readFileSync(join(REPO, '.claude/workflows/dev-docs-execute-wf.js'), 'utf8')
const BAZA = 'abc1234abc1234abc1234abc1234abc1234abc12'
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor

/** @typedef {{ id: string, iu: string, rodzaj: string, tresc: string }} Uwaga */
/** @typedef {{ schema: { properties: Record<string, unknown> }, label: string }} Opcje */

/** @param {string} id @param {Record<string, unknown>} [pola] */
const gotowa = (id, pola = {}) => ({ id, status: 'completed', pliki: [`src/${id}.ts`], ...pola })

/**
 * Cale execute-wf na atrapach: planner oddaje jednostki z `buildery`, builder swoj wynik, domkniecie `domkniecie`.
 * @param {{ buildery: Record<string, any>[], domkniecie?: unknown, czesciowe?: unknown, args?: Record<string, unknown>, strategia?: string, iu?: string[] }} p
 * @returns {Promise<{ wynik: Record<string, any>, prompty: Map<string, string>, schematy: Map<string, any> }>}
 */
async function execute({ buildery, domkniecie = null, czesciowe = null, args = {}, strategia = 'serial', iu = buildery.map((b) => b.id) }) {
  /** @type {Map<string, string>} */
  const prompty = new Map()
  const schematy = new Map()
  const plan = { fazaNumer: 2, strategia, poza: false, baza: BAZA, iu: iu.map((id) => ({ id, nazwa: id, agentType: 'feature-builder-data', prompt: 'p' })) }
  const agent = async (/** @type {string} */ prompt, /** @type {Opcje} */ opcje) => {
    prompty.set(opcje.label, prompt)
    schematy.set(opcje.label, opcje.schema)
    if (opcje.label.startsWith('planner:')) return plan
    if (opcje.label.startsWith('build:')) return buildery.find((b) => `build:${b.id}` === opcje.label) ?? null
    return opcje.label.startsWith('domkniecie-czesciowe:') ? czesciowe : domkniecie
  }
  const parallel = (/** @type {(() => Promise<unknown>)[]} */ thunki) => Promise.all(thunki.map((t) => t()))
  const wynik = await new AsyncFunction('args', 'agent', 'parallel', 'log', 'phase', EXECUTE.replace(/^export const meta = /m, 'const meta = '))(
    { sciezka: 'docs/active/x', faza: 2, ...args }, agent, parallel, () => {}, () => {})
  return { wynik, prompty, schematy }
}

const DOMKNIETA = { fazaNumer: 2, status: 'completed', iu: [], stanZapisany: true }
const idy = (/** @type {Uwaga[]} */ uwagi) => uwagi.map((u) => u.id)

test('execute: trzy pozycje doPodjecia i jeden nastepny krok dwoch builderow = uwagi U2.1–U2.4', async () => {
  const { wynik } = await execute({
    domkniecie: DOMKNIETA,
    buildery: [
      gotowa('IU-4', { doPodjecia: ['src/a.ts — polityka bez testu na bazie', ' src/b.ts — test pada na CI '], nastepneKroki: 'indeks na posts.user_id' }),
      gotowa('IU-5', { doPodjecia: ['src/c.tsx — bez porownania z makieta'], nastepneKroki: null }),
    ],
  })
  assert.deepEqual(wynik.uwagiBuilderow, [
    { id: 'U2.1', iu: 'IU-4', rodzaj: 'do-podjecia', tresc: 'src/a.ts — polityka bez testu na bazie' },
    { id: 'U2.2', iu: 'IU-4', rodzaj: 'do-podjecia', tresc: 'src/b.ts — test pada na CI' },
    { id: 'U2.3', iu: 'IU-4', rodzaj: 'nastepny-krok', tresc: 'indeks na posts.user_id' },
    { id: 'U2.4', iu: 'IU-5', rodzaj: 'do-podjecia', tresc: 'src/c.tsx — bez porownania z makieta' },
  ])
  assert.deepEqual(wynik.iuZbudowane, ['IU-4', 'IU-5'])
})

test('execute: drugie podejscie numeruje od pierwszego wolnego numeru ze stanu; numer spoza zakresu = 1', async () => {
  const buildery = [gotowa('IU-6', { doPodjecia: ['a', 'b'] })]
  assert.deepEqual(idy((await execute({ buildery, domkniecie: DOMKNIETA, args: { uwagaOdNumeru: 5 } })).wynik.uwagiBuilderow), ['U2.5', 'U2.6'])
  assert.deepEqual(idy((await execute({ buildery, domkniecie: DOMKNIETA, args: { faza: 3 } })).wynik.uwagiBuilderow), ['U3.1', 'U3.2'], 'numer fazy z args')
  for (const zly of [undefined, 0, '7', null]) {
    assert.deepEqual(idy((await execute({ buildery, domkniecie: DOMKNIETA, args: { uwagaOdNumeru: zly } })).wynik.uwagiBuilderow), ['U2.1', 'U2.2'])
  }
})

// 606 wynikow builderow z dawnych runow: do tekstowego pola `nastepneKroki` nowsze modele wpisywaly tablice JSON z kilkoma sprawami.
test('execute: kilka spraw w jednym polu nastepneKroki to osobne uwagi; puste wpisy i „brak” odpadaja', async () => {
  const uwagi = async (/** @type {unknown} */ nastepneKroki, doPodjecia = /** @type {string[]} */ ([])) =>
    (await execute({ domkniecie: DOMKNIETA, buildery: [gotowa('IU-1', { nastepneKroki, doPodjecia })] })).wynik.uwagiBuilderow.map((/** @type {Uwaga} */ u) => u.tresc)
  assert.deepEqual(await uwagi(['src/a.ts:22 — obwodka niewidoczna', ' Operator: ustaw VITE_URL ']), ['src/a.ts:22 — obwodka niewidoczna', 'Operator: ustaw VITE_URL'])
  assert.deepEqual(await uwagi('["src/a.ts:22 — obwodka niewidoczna", "Operator: ustaw VITE_URL"]'), ['src/a.ts:22 — obwodka niewidoczna', 'Operator: ustaw VITE_URL'])
  assert.deepEqual(await uwagi('"jedna sprawa w cudzyslowie JSON"'), ['jedna sprawa w cudzyslowie JSON'])
  assert.deepEqual(await uwagi('[src/a.ts] to nie jest JSON'), ['[src/a.ts] to nie jest JSON'])
  assert.deepEqual(await uwagi('Przy 2. uzyciu wydziel helper'), ['Przy 2. uzyciu wydziel helper'])
  for (const puste of ['', '  ', 'Brak.', 'brak', 'Brak uwag.', 'Nic.', 'none', 'n/d', '…', '-', '[]', [], ['', null], null, undefined]) assert.deepEqual(await uwagi(puste, ['', 'nie dotyczy']), [], JSON.stringify(puste))
  assert.deepEqual(await uwagi('Brak testu na bazie'), ['Brak testu na bazie'])
})

test('execute przerwany blokerem: uwagi tylko jednostek ukonczonych, takze gdy jednostka partial ma wlasne', async () => {
  const { wynik } = await execute({
    buildery: [
      gotowa('IU-1', { doPodjecia: ['src/a.ts — x'] }),
      { id: 'IU-2', status: 'partial', pliki: ['src/b.ts'], doPodjecia: ['src/b.ts — y'] },
      { id: 'IU-3', status: 'blocked', pliki: [], pytanie: 'co dalej?', doPodjecia: ['src/c.ts — z'], nastepneKroki: 'k' },
    ],
    czesciowe: { zacommitowano: true, commit: 'fedcba9', schowek: null, plikiOdlozone: [], walidacja: 'PASS', powod: null },
    args: { uwagaOdNumeru: 4 },
  })
  assert.equal(wynik.status, 'blocked')
  assert.deepEqual(wynik.uwagiBuilderow, [{ id: 'U2.4', iu: 'IU-1', rodzaj: 'do-podjecia', tresc: 'src/a.ts — x' }])
  assert.deepEqual(wynik.iuZbudowane, ['IU-1'])
})

test('execute przerwany padem buildera: uwagi ukonczonych jednostek sa w wyniku', async () => {
  const { wynik } = await execute({ strategia: 'parallel', iu: ['IU-1', 'IU-2'], buildery: [gotowa('IU-1', { nastepneKroki: 'krok' })] })
  assert.deepEqual([wynik.status, wynik.brakOdpowiedzi], ['partial', true])
  assert.deepEqual(wynik.uwagiBuilderow, [{ id: 'U2.1', iu: 'IU-1', rodzaj: 'nastepny-krok', tresc: 'krok' }])
})

test('execute: domkniecie bez odpowiedzi agenta nadal niesie uwagi; jednostka partial tez sie liczy', async () => {
  const { wynik } = await execute({
    buildery: [gotowa('IU-1', { doPodjecia: ['a'] }), { id: 'IU-2', status: 'partial', pliki: [], doPodjecia: ['b'] }],
    domkniecie: null,
  })
  assert.deepEqual([wynik.status, wynik.brakOdpowiedzi], ['partial', true])
  assert.deepEqual(idy(wynik.uwagiBuilderow), ['U2.1', 'U2.2'])
  assert.deepEqual(wynik.iuZbudowane, ['IU-1', 'IU-2'])
})

test('execute: jednostka bez uwag zostaje w iuZbudowane — po niej autopilot zdejmuje uwagi z poprzedniego podejscia', async () => {
  const { wynik } = await execute({ buildery: [gotowa('IU-1')], domkniecie: { ...DOMKNIETA, iu: [{ id: 'IU-9', status: 'completed' }] } })
  assert.deepEqual([wynik.uwagiBuilderow, wynik.iuZbudowane], [[], ['IU-1']])
})

test('execute: numer jednostki ma jedna postac takze wtedy, gdy builder zapisal go bez „IU-”', async () => {
  const { wynik } = await execute({ buildery: [gotowa('7', { doPodjecia: ['a'] })], domkniecie: DOMKNIETA })
  assert.deepEqual([wynik.uwagiBuilderow[0].iu, wynik.iuZbudowane], ['IU-7', ['IU-7']])
})

// Jednostki ukonczonej przed przerwaniem swiezy run nie buduje: jej odchylenia musi zapisac domkniecie czesciowe.
test('execute przerwany: raport jednostki ukonczonej idzie do domkniecia czesciowego i do dziennika', async () => {
  const { prompty } = await execute({
    buildery: [gotowa('IU-1', { odchylenia: ['inny plik niz w planie'], doPodjecia: ['src/a.ts — x'], nastepneKroki: ['k1', 'k2'] }), { id: 'IU-2', status: 'blocked', pliki: [], pytanie: 'co?' }],
  })
  const prompt = prompty.get('domkniecie-czesciowe:faza-2') ?? ''
  assert.ok(prompt.includes('- IU-1: src/IU-1.ts (odchylenia: inny plik niz w planie) (doPodjecia: src/a.ts — x) (nastepne kroki: k1; k2)\n'))
  assert.match(prompt, /linie na jednostke z jej odchyleniami, nastepnymi krokami i pozycjami doPodjecia z listy wyzej \(te z dopiskiem „do podjęcia”\)/)
})

test('schemat buildera: doPodjecia opcjonalne, lista tekstow; nastepneKroki lista, tekst albo null', async () => {
  const { schematy } = await execute({ buildery: [gotowa('IU-1')], domkniecie: DOMKNIETA })
  const sprawdz = new Ajv({ strict: false }).compile(schematy.get('build:IU-1'))
  assert.equal(sprawdz({ id: 'IU-1', status: 'completed' }), true, JSON.stringify(sprawdz.errors))
  assert.equal(sprawdz({ id: 'IU-1', status: 'completed', doPodjecia: ['src/a.ts — x'] }), true)
  assert.equal(sprawdz({ id: 'IU-1', status: 'completed', doPodjecia: 'src/a.ts — x' }), false)
  for (const nastepneKroki of [['a', 'b'], 'a', null]) assert.equal(sprawdz({ id: 'IU-1', status: 'completed', nastepneKroki }), true)
})

test('domkniecie: pozycje doPodjecia w raporcie buildera i zdanie o dzienniku', async () => {
  const { prompty } = await execute({ buildery: [gotowa('IU-1', { doPodjecia: ['src/a.ts — x', 'src/b.ts — y'] }), gotowa('IU-2')], domkniecie: DOMKNIETA })
  const prompt = prompty.get('domkniecie:faza-2') ?? ''
  assert.ok(prompt.includes('- IU-1: completed (doPodjecia: src/a.ts — x; src/b.ts — y)\n- IU-2: completed\n'))
  assert.ok(prompt.includes('Pozycje `doPodjecia` przepisz do dziennika zadania pod jednostką, z dopiskiem „do podjęcia”.'))
})

// ── Pliki rol ────────────────────────────────────────────────────────────────
// W zbudowanym wariancie stacku nakladka jest juz nalozona na .claude/agents, wiec katalogu nakladki tam nie ma.
const KATALOGI_ROL = ['.claude/agents', 'stacks/expo/nakladka/.claude/agents'].filter((k) => existsSync(join(REPO, k)))
const ROLE = KATALOGI_ROL.flatMap((k) => readdirSync(join(REPO, k)).filter((p) => /^feature-builder-.*\.md$/.test(p)).map((p) => `${k}/${p}`))

test('role builderow: po piec plikow w kazdym katalogu', () => {
  assert.equal(ROLE.length, KATALOGI_ROL.length * 5)
})

for (const rola of ROLE) {
  test(`rola ${rola}: niewykonane sprawdzenie idzie do doPodjecia, nie do odchylen; brak srodowiska nie zmienia statusu`, () => {
    const linie = readFileSync(join(REPO, rola), 'utf8').split('\n')
    const odchylenia = linie.filter((l) => l.startsWith('- W `odchylenia` wpisujesz'))
    const doPodjecia = linie.filter((l) => l.startsWith('- W `doPodjecia` wpisujesz'))
    assert.deepEqual([odchylenia.length, doPodjecia.length], [1, 1])
    assert.ok(doPodjecia[0].includes('W `doPodjecia` wpisujesz każde sprawdzenie, którego nie wykonałeś, i każdą znaną usterkę, której nie naprawiłeś: plik i jedno zdanie, co zostało. Po fazie recenzent rozlicza każdą taką pozycję: naprawa, pozycja na liście odbioru albo decyzja operatora.'))
    assert.match(doPodjecia[0], /([Bb]rak lokalnej bazy albo Deno nie zmienia|[Bb]raki środowiska nie zmieniają) statusu, bo autopilot zatrzymuje run przy każdym statusie innym niż `completed`/)
    // 22% niewykonanych sprawdzen w dawnych wynikach to praca testera i domkniecia: bez wylaczenia kazda jednostka dawalaby uwage.
    assert.match(doPodjecia[0], /Scenariuszy `\[E2E\]` i `\[Manual\]`, porównania ekranu z makietą, budowania, pełnego zestawu testów i bramek tu nie wpisujesz/)
    assert.match(doPodjecia[0], /Jedna sprawa stoi w jednym polu: praca dla innej jednostki i defekt sprzed zmiany w `nastepneKroki`, pozostałe tutaj\./)
    assert.ok(linie.some((l) => l.includes('każdy pozostały błąd leży poza plikami jednostki i jest w `doPodjecia`')), 'blad po samosprawdzeniu jest sledzony')
    assert.doesNotMatch(odchylenia[0], /sprawdzeni|nie pozwoliło wykonać|bez testu na bazie|czego nie sprawdzono/)
    assert.match(odchylenia[0], /a w `nastepneKroki` pracę spoza jednostki/)
  })
}
