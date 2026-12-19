// Test zatrzymań operatora i kosztu podagentów per typ w rekordzie skilla (plan odbioru, IU-3). Epizod liczony prawdziwym
// `epizodySesji` z wpisów w kształcie transkryptu Claude Code.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { epizodySesji, rekordSkilla, scalEpizody } from '../skill.mjs'
import { KATEGORIE_ZATRZYMAN, LIMIT_CZEKANIA_S, podsumowanieZatrzyman, zatrzymaniaOperatora } from '../zatrzymania.mjs'

const SKILLE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../skills')

/** @param {string} godzina HH:MM:SS @param {string} [dzien] */
const czas = (godzina, dzien = '2026-12-18') => `${dzien}T${godzina}.000Z`
/** @param {string} uuid @param {string | unknown[]} content @param {string} [kiedy] */
const user = (uuid, content, kiedy = czas('10:00:00')) => ({ type: 'user', uuid, timestamp: kiedy, message: { content } })
/** @param {string} id @param {unknown[]} content @param {string} [kiedy] */
const asystent = (id, content = [], kiedy = czas('10:00:00')) => ({
  type: 'assistant', timestamp: kiedy,
  message: { id, content, usage: { input_tokens: 0, cache_creation_input_tokens: 10, cache_read_input_tokens: 0, output_tokens: 0 } },
})
/** @param {string} id @param {...string} naglowki */
const pytanie = (id, ...naglowki) => ({ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions: naglowki.map((header) => ({ header, question: '?', options: [] })) } })
/** @param {string} id @param {string} kiedy @param {string} [content] */
const odpowiedz = (id, kiedy, content = 'Your questions have been answered: "?"="Popraw"') => user(`odp-${id}`, [{ type: 'tool_result', tool_use_id: id, content }], kiedy)
/** @param {string} id @param {string} nazwa */
const skill = (id, nazwa) => ({ type: 'tool_use', id, name: 'Skill', input: { skill: nazwa } })
const ODBIOR = user('u1', '<command-name>/dev-smoke</command-name>')

/** @param {ReturnType<typeof epizodySesji>[number]} e */
const lista = (e) => zatrzymaniaOperatora(e.pytania.values())

test('trzy pytania z odpowiedziami: trzy zatrzymania z kategoriami z nagłówków i czasem z różnicy znaczników', () => {
  const [e] = epizodySesji([
    ODBIOR,
    asystent('m1', [pytanie('q1', 'Decyzja')], czas('10:00:00')), odpowiedz('q1', czas('10:00:42')),
    asystent('m2', [pytanie('q2', 'Wygląd')], czas('10:05:00')), odpowiedz('q2', czas('10:07:00')),
    asystent('m3', [pytanie('q3', 'Wygląd', 'Decyzja')], czas('10:10:00')), odpowiedz('q3', czas('10:10:05')),
  ], 's')
  assert.deepEqual(lista(e), [
    { kategoria: 'Decyzja', czekanie_s: 42 }, { kategoria: 'Wygląd', czekanie_s: 120 }, { kategoria: 'Wygląd', czekanie_s: 5 },
  ], 'jedno wywołanie z dwoma pytaniami to jedno zatrzymanie')
  assert.deepEqual(rekordSkilla(e, () => 0).zatrzymania,
    { n: 3, bez_odpowiedzi: 0, kategorie: { Decyzja: 1, 'Wygląd': 2 }, czekanie_s: 167, czekanie_obciete_s: 167 })
})

test('pytanie czekające 576 minut: czas surowy w rekordzie, do sumy obciętej wchodzi 900 s', () => {
  const [e] = epizodySesji([
    ODBIOR,
    asystent('m1', [pytanie('q1', 'Decyzja')], czas('22:00:00')), odpowiedz('q1', czas('07:36:00', '2026-12-19')),
    asystent('m2', [pytanie('q2', 'PR')], czas('07:40:00', '2026-12-19')), odpowiedz('q2', czas('07:41:00', '2026-12-19')),
  ], 's')
  const z = rekordSkilla(e, () => 0).zatrzymania
  assert.equal(z.czekanie_s, 576 * 60 + 60)
  assert.equal(z.czekanie_obciete_s, 960)
  assert.equal(LIMIT_CZEKANIA_S, 900)
})

test('nagłówek spoza listy = „Inne”; pytanie bez odpowiedzi i sesja zamknięta przed odpowiedzią liczą się bez czasu', () => {
  const [e] = epizodySesji([
    ODBIOR,
    asystent('m1', [pytanie('q1', 'D4 admin')], czas('10:00:00')), odpowiedz('q1', czas('10:01:00')),
    asystent('m2', [pytanie('q2', 'Poczta')], czas('10:02:00')),
    odpowiedz('q2', czas('18:00:00'), "[Tool call interrupted: the session ended before this call's result was recorded, so its outcome is unknown."),
    asystent('m3', [pytanie('q3', 'Hasło')], czas('18:01:00')),
  ], 's')
  assert.deepEqual(lista(e), [
    { kategoria: 'Inne', czekanie_s: 60 }, { kategoria: 'Poczta', czekanie_s: null }, { kategoria: 'Hasło', czekanie_s: null },
  ])
  assert.deepEqual(podsumowanieZatrzyman(lista(e)),
    { n: 3, bez_odpowiedzi: 2, kategorie: { Inne: 1, Poczta: 1, 'Hasło': 1 }, czekanie_s: 60, czekanie_obciete_s: 60 })
})

test('wywołanie odrzucone przez walidację narzędzia nie jest zatrzymaniem; odmowa operatora jest, z czasem', () => {
  const [e] = epizodySesji([
    ODBIOR,
    asystent('m1', [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { __unparsedToolInput: '{' } }], czas('10:00:00')),
    odpowiedz('q1', czas('10:00:00'), '<tool_use_error>InputValidationError: AskUserQuestion was called with input that could not be parsed as JSON.'),
    asystent('m2', [pytanie('q2', 'Decyzja')], czas('10:00:10')),
    odpowiedz('q2', czas('10:03:10'), "The user doesn't want to proceed with this tool use. The tool use was rejected"),
  ], 's')
  assert.deepEqual(lista(e), [{ kategoria: 'Decyzja', czekanie_s: 180 }])
})

test('kategoria wywołania z kilkoma pytaniami: pierwsza konkretna, także po „Inne” i po nagłówku spoza listy', () => {
  const [e] = epizodySesji([ODBIOR, asystent('m1', [pytanie('q1', 'Tura 1', 'Inne', 'Wygląd')], czas('10:00:00')),
    user('r', [{ type: 'tool_result', tool_use_id: 'q1', content: [{ type: 'text', text: 'Your questions have been answered' }] }], czas('10:00:09'))], 's')
  assert.deepEqual(lista(e), [{ kategoria: 'Wygląd', czekanie_s: 9 }])
  const [odrzucone] = epizodySesji([ODBIOR, asystent('m1', [pytanie('q1', 'PR')], czas('10:00:00')),
    user('r', [{ type: 'tool_result', tool_use_id: 'q1', content: [{ type: 'text', text: '<tool_use_error>InputValidationError' }] }], czas('10:00:00'))], 's')
  assert.deepEqual(lista(odrzucone), [], 'treść wyniku jako tablica bloków')
})

test('kopia wznowionej sesji: to samo pytanie raz, z odpowiedzią z kopii, która ją ma', () => {
  const poczatek = [ODBIOR, asystent('m1', [pytanie('q1', 'Konsola')], czas('10:00:00'))]
  const pierwsza = epizodySesji(poczatek, 's1')
  const wznowiona = epizodySesji([...poczatek, odpowiedz('q1', czas('10:02:00'))], 's2')
  for (const kolejnosc of [[...pierwsza, ...wznowiona], [...wznowiona, ...pierwsza]]) {
    const [e, ...reszta] = scalEpizody(kolejnosc)
    assert.equal(reszta.length, 0)
    assert.deepEqual(lista(e), [{ kategoria: 'Konsola', czekanie_s: 120 }])
  }
})

test('podagenci per typ: dwa wywołania oceniacza i jedno innego typu = dwa wpisy z sumą kosztu; brak typu = general-purpose', () => {
  /** @param {string} id @param {Record<string, unknown>} input */
  const agent = (id, input) => ({ type: 'tool_use', id, name: 'Agent', input })
  const [e] = epizodySesji([
    ODBIOR,
    asystent('m1', [agent('a1', { subagent_type: 'oceniacz-wizualny' }), agent('a2', { subagent_type: 'oceniacz-wizualny' })]),
    asystent('m2', [agent('a3', { subagent_type: 'correctness-reviewer' })]),
  ], 's')
  /** @type {Record<string, number>} */
  const koszty = { a1: 100, a2: 250, a3: 7 }
  assert.deepEqual(rekordSkilla(e, (id) => koszty[id]).subagenci_per_typ, {
    'oceniacz-wizualny': { n: 2, jedn: 350 }, 'correctness-reviewer': { n: 1, jedn: 7 },
  })
  assert.deepEqual(rekordSkilla(e, (id) => (id === 'a1' ? null : koszty[id])).subagenci_per_typ, {
    'oceniacz-wizualny': { n: 2, jedn: null }, 'correctness-reviewer': { n: 1, jedn: 7 },
  }, 'brak transkryptu jednego wywołania = koszt typu nieznany, nie zaniżony')
  const [bezTypu] = epizodySesji([ODBIOR, asystent('m1', [agent('a1', { prompt: 'x' })])], 's')
  assert.deepEqual(rekordSkilla(bezTypu, () => 1).subagenci_per_typ, { 'general-purpose': { n: 1, jedn: 1 } })
})

test('kopia wznowionej sesji: typy podagentów z obu plików, a epizod zna obie sesje', () => {
  /** @param {string} id */
  const agent = (id) => ({ type: 'tool_use', id, name: 'Agent', input: { subagent_type: 'oceniacz-wizualny' } })
  const poczatek = [ODBIOR, asystent('m1', [agent('a1')])]
  const [e] = scalEpizody([...epizodySesji(poczatek, 's1'), ...epizodySesji([...poczatek, asystent('m2', [agent('a2')])], 's2')])
  assert.deepEqual([...e.sesje], ['s1', 's2'])
  assert.deepEqual(rekordSkilla(e, () => 5).subagenci_per_typ, { 'oceniacz-wizualny': { n: 2, jedn: 10 } })
})

test('odbiór otwarty narzędziem Skill: skill makiet i skill przeglądarki nie zamykają epizodu, pytanie po nich należy do odbioru', () => {
  const epizody = epizodySesji([
    user('o1', 'przejdźmy smoke'),
    asystent('m1', [skill('s1', 'dev-smoke')]),
    user('o2', 'zalogowałem się, dalej'),
    asystent('m2', [skill('s2', 'agent-browser')]),
    asystent('m3', [skill('s3', 'makieta')]),
    asystent('m4', [pytanie('q1', 'Wygląd')], czas('10:00:00')), odpowiedz('q1', czas('10:30:00')),
    asystent('m5'),
  ], 's')
  assert.deepEqual(epizody.map((e) => e.skill), ['dev-smoke'])
  assert.deepEqual([...epizody[0].zagniezdzone], ['agent-browser', 'makieta'])
  assert.deepEqual([...epizody[0].odpowiedzi.keys()], ['m1', 'm2', 'm3', 'm4', 'm5'])
  assert.deepEqual(lista(epizody[0]), [{ kategoria: 'Wygląd', czekanie_s: 1800 }])
})

test('odbiór otwarty narzędziem kończy się na skillu spoza odbioru, a otwarty komendą na następnej komendzie operatora', () => {
  const inny = epizodySesji([
    user('o1', 'smoke'), asystent('m1', [skill('s1', 'dev-smoke')]), user('o2', 'napisz post na bloga'), asystent('m2', [skill('s2', 'wpis-blog')]),
    asystent('m3', [pytanie('q1', 'Decyzja')], czas('10:00:00')), odpowiedz('q1', czas('10:30:00')),
  ], 's')
  assert.deepEqual(inny.map((e) => [e.skill, lista(e).length]), [['dev-smoke', 0], ['wpis-blog', 1]])
  const komenda = epizodySesji([ODBIOR, asystent('m1'), user('u2', '<command-name>/dev-pr</command-name>'), asystent('m2', [pytanie('q1', 'PR')])], 's')
  assert.deepEqual(komenda.map((e) => [e.skill, lista(e).length]), [['dev-smoke', 0], ['dev-pr', 1]])
})

test('komenda makiet wpisana przez operatora nie zamyka odbioru otwartego komendą ani narzędziem; poza odbiorem otwiera własny epizod', () => {
  const makieta = user('u2', '<command-name>/makieta</command-name>')
  const dalej = [asystent('m2', [pytanie('q1', 'Wygląd')], czas('10:00:00')), odpowiedz('q1', czas('10:01:00'))]
  for (const otwarcie of [[ODBIOR, asystent('m1')], [user('o1', 'smoke'), asystent('m1', [skill('s1', 'dev-smoke')])]]) {
    const epizody = epizodySesji([...otwarcie, makieta, ...dalej], 's')
    assert.deepEqual(epizody.map((e) => e.skill), ['dev-smoke'])
    assert.equal(epizody[0].zamkniety, false)
    assert.deepEqual([...epizody[0].zagniezdzone], ['makieta'])
    assert.deepEqual(lista(epizody[0]), [{ kategoria: 'Wygląd', czekanie_s: 60 }])
  }
  const planIMakieta = epizodySesji([user('u1', '<command-name>/dev-plan</command-name>'), asystent('m1'), makieta, ...dalej], 's')
  assert.deepEqual(planIMakieta.map((e) => e.skill), ['dev-plan', 'makieta'])
  assert.deepEqual(lista(planIMakieta[0]), [])
})

test('/dev-smoke i /dev-pr: reguła zatrzymania wymienia kategorie z KATEGORIE_ZATRZYMAN w tej kolejności i krok ręczny', () => {
  for (const nazwa of ['dev-smoke', 'dev-pr']) {
    const tekst = readFileSync(resolve(SKILLE, nazwa, 'SKILL.md'), 'utf8').replace(/\s+/g, ' ')
    assert.ok(tekst.includes(`Każde zatrzymanie na operatorze zadajesz narzędziem \`AskUserQuestion\` z nagłówkiem (\`header\`) z listy: ${KATEGORIE_ZATRZYMAN.join(', ')}.`), nazwa)
    assert.ok(tekst.includes('Prośbę o wykonanie kroku ręcznego też zadajesz tym narzędziem, z odpowiedziami „Zrobione”, „Nie udało się” i „Odłóż”; opis tego, co widać, operator wpisuje przez „Other”.'), nazwa)
  }
})
