// Test analizy transkryptu agenta (It. 1, krok 1) — koszt, kontekst startowy, efort, narzedzia.
// Uruchomienie: pnpm test  (albo: node --test .claude/scripts/telemetria/__tests__/transkrypt.test.mjs)
//
// Dlaczego te przypadki: przeglad D5 (d5-telemetria-rekord.txt §8 pkt 6) pokazal, ze jedna odpowiedz API
// zapisuje sie w transkrypcie jako kilka wpisow z tym samym message.id, a output_tokens rosnie miedzy nimi
// (49% odpowiedzi). Pierwszy wpis zanizal output ~5x — model kosztu etapu 0 byl przez to bledny o 10%.

import test from 'node:test'
import assert from 'node:assert/strict'

import { analizujTranskrypt } from '../transkrypt.mjs'

/** @param {Record<string, unknown>} pola */
const zalacznik = (pola) => ({ type: 'attachment', attachment: pola })

/**
 * @param {string} id
 * @param {{ in: number, cw: number, cr: number, out: number, thinking?: number }} u
 * @param {Array<Record<string, unknown>>} [content]
 * @param {Record<string, unknown>} [dodatkowe]
 */
const odpowiedz = (id, u, content = [], dodatkowe = {}) => ({
  type: 'assistant',
  timestamp: '2026-09-23T10:00:00.000Z',
  version: '2.1.283',
  effort: 'high',
  ...dodatkowe,
  message: {
    id,
    model: 'claude-opus-5-5',
    content,
    usage: {
      input_tokens: u.in,
      cache_creation_input_tokens: u.cw,
      cache_read_input_tokens: u.cr,
      output_tokens: u.out,
      output_tokens_details: { thinking_tokens: u.thinking ?? 0 },
    },
  },
})

const PROMPT = 'Jestes reviewerem fazy 2 w folderze docs/active/x.'

const TRANSKRYPT = [
  { type: 'user', timestamp: '2026-09-23T10:00:00.000Z', message: { role: 'user', content: PROMPT } },
  zalacznik({ type: 'deferred_tools_delta', addedNames: ['A', 'B', 'mcp__x__y'], addedLines: ['A', 'B', 'mcp__x__y'] }),
  zalacznik({ type: 'skill_listing', skillCount: 2, content: 'skill-a\nskill-b' }),
  zalacznik({
    type: 'instructions',
    files: [
      { path: '/Users/u/.claude/CLAUDE.md', type: 'User', content: 'x'.repeat(10) },
      { path: '/Users/u/p/CLAUDE.md', type: 'Project', content: 'x'.repeat(100) },
      { path: '/Users/u/p/.claude/rules/coding-rules.md', type: 'Project', content: 'x'.repeat(20) },
      { path: '/Users/u/p/.claude/rules/learned-patterns.md', type: 'Project', content: 'x'.repeat(30) },
      { path: '/Users/u/.claude/projects/p/memory/MEMORY.md', type: 'AutoMem', content: 'x'.repeat(5) },
    ],
  }),
  zalacznik({ type: 'prompt_snapshot', systemPrompt: [], tools: [{ name: 'Read' }, { name: 'Bash' }] }),
  // Odpowiedz 1 w trzech wpisach: output rosnie, input/cache identyczne.
  odpowiedz('m1', { in: 2, cw: 1000, cr: 0, out: 10 }, [{ type: 'thinking' }]),
  odpowiedz('m1', { in: 2, cw: 1000, cr: 0, out: 150, thinking: 20 }, [{ type: 'tool_use', id: 't1', name: 'Read' }]),
  odpowiedz('m1', { in: 2, cw: 1000, cr: 0, out: 185, thinking: 30 }, [{ type: 'tool_use', id: 't2', name: 'Bash' }]),
  { type: 'user', timestamp: '2026-09-23T10:00:30.000Z', message: { role: 'user', content: [{ type: 'tool_result' }] } },
  odpowiedz('m2', { in: 1, cw: 200, cr: 1000, out: 50 }, [{ type: 'tool_use', id: 't3', name: 'mcp__x__y' }], {
    timestamp: '2026-09-23T10:01:40.000Z',
  }),
]

test('odpowiedz API w kilku wpisach liczona RAZ, output z OSTATNIEGO wpisu', () => {
  const t = analizujTranskrypt(TRANSKRYPT)
  assert.equal(t.tury, 2)
  assert.equal(t.out, 185 + 50)
  assert.equal(t.thinking, 30)
  assert.equal(t.cache_w, 1200)
  assert.equal(t.cache_r, 1000)
  assert.equal(t.in, 3)
  assert.equal(t.koszt_jedn, 3 + 1200 * 1.25 + 1000 * 0.05 + 235 * 5)
})

test('ctx_start to kontekst PIERWSZEJ tury, ctx_sr i ctx_max z wszystkich tur', () => {
  const t = analizujTranskrypt(TRANSKRYPT)
  assert.equal(t.ctx_start, 1002)
  assert.equal(t.ctx_max, 1201)
  assert.equal(t.ctx_sr, Math.round((1002 + 1201) / 2))
})

test('efort, model, wersja Claude Code i czas pracy z wpisow transkryptu', () => {
  const t = analizujTranskrypt(TRANSKRYPT)
  assert.equal(t.effort, 'high')
  assert.equal(t.model, 'claude-opus-5-5')
  assert.equal(t.cc_wersja, '2.1.283')
  assert.equal(t.sekundy, 100)
})

test('agent haiku nie ma efortu — pole null, nie domyslna wartosc', () => {
  const haiku = TRANSKRYPT.map((w) => (w.type === 'assistant' ? { ...w, effort: undefined } : w))
  assert.equal(analizujTranskrypt(haiku).effort, null)
})

test('narzedzia liczone po blokach tool_use, z MCP osobno', () => {
  const t = analizujTranskrypt(TRANSKRYPT)
  assert.deepEqual(t.narzedzia, { razem: 3, bash: 1, read: 1, grep: 0, edit: 0, write: 0, structured: 0, mcp: 1 })
})

test('kontekst startowy z zalacznikow przed pierwsza odpowiedzia', () => {
  const k = analizujTranskrypt(TRANSKRYPT).kontekst
  assert.equal(k.claude_md_zn, 110)
  assert.equal(k.rules_zn, 20)
  assert.equal(k.learned_zn, 30)
  assert.equal(k.pamiec_zn, 5)
  assert.equal(k.narzedzia_n, 3)
  assert.equal(k.odroczone_zn, 'A\nB\nmcp__x__y'.length)
  assert.equal(k.skille_n, 2)
  assert.equal(k.skille_zn, 'skill-a\nskill-b'.length)
  assert.equal(k.tools_zn, JSON.stringify([{ name: 'Read' }, { name: 'Bash' }]).length)
  assert.equal(k.instrukcje?.['/Users/u/p/CLAUDE.md'], 100)
})

test('kontekst startowy: ścieżki Windows (\\) liczą się jak ścieżki z /', () => {
  const plik = (/** @type {string} */ path, /** @type {number} */ zn) => ({ path, type: 'Project', content: 'x'.repeat(zn) })
  const k = analizujTranskrypt([zalacznik({
    type: 'instructions',
    files: [plik('C:\\Users\\u\\p\\CLAUDE.md', 100), plik('C:\\Users\\u\\p\\.claude\\rules\\coding-rules.md', 20), plik('C:\\Users\\u\\p\\.claude\\rules\\learned-patterns.md', 30)],
  }), ...TRANSKRYPT.slice(-1)]).kontekst
  assert.deepEqual([k.claude_md_zn, k.rules_zn, k.learned_zn], [100, 20, 30])
})

test('prompt delegacji: dlugosc w znakach z pierwszej wiadomosci user', () => {
  const t = analizujTranskrypt(TRANSKRYPT)
  assert.equal(t.prompt_zn, PROMPT.length)
  assert.equal(t.prompt, PROMPT)
})

test('stary transkrypt bez zalacznikow: kontekst ma klucze z null, nie znika', () => {
  const stary = TRANSKRYPT.filter((w) => w.type !== 'attachment')
  const k = analizujTranskrypt(stary).kontekst
  assert.deepEqual(Object.keys(k).sort(), [
    'claude_md_zn', 'instrukcje', 'learned_zn', 'narzedzia_n', 'narzedzia_zapytania_n', 'odroczone_zn', 'pamiec_zn', 'rules_zn', 'skille_n', 'skille_zn', 'tools_zn',
  ])
  assert.equal(k.claude_md_zn, null)
  assert.equal(k.narzedzia_n, null)
})

test('transkrypt bez zadnej odpowiedzi API: zero tur i koszt 0, ctx_start null', () => {
  const t = analizujTranskrypt(TRANSKRYPT.slice(0, 1))
  assert.equal(t.tury, 0)
  assert.equal(t.koszt_jedn, 0)
  assert.equal(t.ctx_start, null)
})

// P17 (6a pkt 80 j): Claude Code zapisuje liste odroczonych narzedzi jako `deferred_tools_record` z `entries` — agenci workflow
// maja ja pusta. Wczesniej pole zostawalo null i raport pokazywal „—” zamiast 0.
test('narzedzia_n z deferred_tools_record (entries); stary deferred_tools_delta ma pierwszenstwo', () => {
  const nowy = [TRANSKRYPT[0], zalacznik({ type: 'deferred_tools_record', entries: [], toolInputCopies: [] }), ...TRANSKRYPT.slice(2)]
  assert.equal(analizujTranskrypt(nowy).kontekst.narzedzia_n, 0)
  const zDwoma = [TRANSKRYPT[0], zalacznik({ type: 'deferred_tools_record', entries: [{ name: 'A' }, { name: 'B' }] }), ...TRANSKRYPT.slice(2)]
  assert.equal(analizujTranskrypt(zDwoma).kontekst.narzedzia_n, 2)
  assert.equal(analizujTranskrypt(TRANSKRYPT).kontekst.narzedzia_n, 3)
})

// P19 (vibersi etap 2): od CC 2.1.296 agent workflowu dostaje najpierw przekazana prosbe operatora („Uruchom”), potem zadanie
// skryptu z naglowkiem harnessu i wcieciem — parser bral pierwsza wiadomosc: prompt_zn = 377 u wszystkich 144 agentow.
test('transkrypt CC 2.1.296: prompt = zadanie skryptu bez naglowka i wciecia harnessu, nie przekazana prosba operatora', async () => {
  const { readFileSync } = await import('node:fs')
  const tresc = readFileSync(new URL('./fixtures/transkrypt-harness-2.1.296.jsonl', import.meta.url), 'utf8')
  const a = analizujTranskrypt(tresc.trim().split('\n').map((l) => JSON.parse(l)))
  const zadanie = 'Zadanie: docs/active/etap-2-katalog-publiczny — Faza 1 (Dane katalogu), jednostka IU-1.\nPlik zadań (checkboxy tej jednostki): docs/active/etap-2-katalog-publiczny/etap-2-katalog-publiczny-zadania.md, sekcja `### IU-1`.\n\n## IU-1: Funkcje katalogu, liczniki i bucket mediów\n  - wciecie wlasne zadania zostaje'
  assert.equal(a.prompt, zadanie)
  assert.equal(a.prompt_zn, zadanie.length)
  assert.equal(a.start, '2026-10-11T14:00:00.100Z', 'czas startu od zadania agenta, nie od przekazanej prosby operatora')
})

// Vibersi 27.12: przekazana prosba niosla godzine startu calego runu, wiec wszystkich 151 agentow dostalo ten sam start.
test('start agenta: wpis przekazanej prosby operatora sie nie liczy; sama prosba = brak czasow', () => {
  const prosba = { type: 'user', timestamp: '2026-12-27T15:31:58.000Z', message: { content: '[Workflow harness — user request] x:\n  Uruchom' } }
  const a = analizujTranskrypt([
    prosba,
    { type: 'user', timestamp: '2026-12-27T17:32:00.000Z', message: { content: '[Workflow harness — computed task] y' } },
    { type: 'assistant', timestamp: '2026-12-27T17:42:00.000Z', message: { id: 'm1', content: [], usage: {} } },
  ])
  assert.equal(a.start, '2026-12-27T17:32:00.000Z')
  assert.equal(a.sekundy, 600)
  const samaProsba = analizujTranskrypt([prosba])
  assert.deepEqual([samaProsba.start, samaProsba.koniec, samaProsba.sekundy], [null, null, null])
})

test('promptAgenta: zwykla wiadomosc bez zmian; sama przekazana prosba = null; naglowek zadania bez znacznika konca = bez zmian', async () => {
  const { promptAgenta } = await import('../transkrypt.mjs')
  assert.equal(promptAgenta('Review fazy 2'), 'Review fazy 2')
  assert.equal(promptAgenta('[Workflow harness — user request] ...:\n  Uruchom'), null)
  assert.equal(promptAgenta('[Workflow harness — computed task] inny format'), '[Workflow harness — computed task] inny format')
  assert.equal(analizujTranskrypt([{ type: 'user', message: { content: '[Workflow harness — user request] x:\n  Uruchom' } }]).prompt, null)
})

// E5-18 (etap 5 vibersi): od CC 2.1.30x agent workflowu nie ma listy odroczonych narzedzi w kontekscie startowym
// (`deferred_tools_record` pusty i dopiero po pierwszej odpowiedzi), a `prompt_snapshot` z `tools` przychodzi po pierwszej
// odpowiedzi — narzedzia_n i tools_zn byly null u 200/200 agentow. Narzedzia pierwszego zapytania sa w `api-request-shape`.
test('transkrypt CC 2.1.304 (wycinek wf_e17cca34-115): narzedzia_n i tools_zn z api-request-shape przed pierwsza odpowiedzia', async () => {
  const { readFileSync } = await import('node:fs')
  const wpisy = readFileSync(new URL('./fixtures/transkrypt-harness-2.1.304.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  const ksztalt = wpisy.find((w) => w.type === 'api-request-shape')
  const k = analizujTranskrypt(wpisy).kontekst
  // Recenzja S4 (F3): narzedzia_n = odroczone nazwy (stary format, 322–390), narzedzia zapytania (4–13) to inna miara — osobne pole.
  assert.equal(k.narzedzia_zapytania_n, 4)
  assert.equal(k.narzedzia_n, null)
  assert.equal(k.tools_zn, JSON.stringify(ksztalt.shape.tools).length)
})

test('api-request-shape bez tools nie wywraca analizy; tools_zn z prompt_snapshot ma pierwszenstwo przed shape', () => {
  const bezTools = [TRANSKRYPT[0], { type: 'api-request-shape', shape: { system: [] } }, ...TRANSKRYPT.slice(2)]
  assert.equal(analizujTranskrypt(bezTools).kontekst.narzedzia_zapytania_n, null)
  const ksztalt = { type: 'api-request-shape', shape: { system: [], tools: [{ name: 'X', description: 'dluga definicja' }] } }
  const k = analizujTranskrypt([...TRANSKRYPT.slice(0, 5), ksztalt, ...TRANSKRYPT.slice(5)]).kontekst
  assert.equal(k.tools_zn, JSON.stringify([{ name: 'Read' }, { name: 'Bash' }]).length)
  assert.equal(k.narzedzia_zapytania_n, 1)
})

test('api-request-shape po pierwszej odpowiedzi nie zmienia kontekstu startowego; stary deferred_tools_delta ma pierwszenstwo', () => {
  const ksztalt = { type: 'api-request-shape', shape: { system: [], tools: [{ name: 'Read' }, { name: 'Bash' }, { name: 'Write' }, { name: 'Edit' }, { name: 'Grep' }] } }
  const poOdpowiedzi = [TRANSKRYPT[0], ...TRANSKRYPT.slice(2).filter((w) => w.type !== 'attachment'), ksztalt]
  assert.equal(analizujTranskrypt(poOdpowiedzi).kontekst.narzedzia_n, null)
  const zDelta = [...TRANSKRYPT.slice(0, 2), ksztalt, ...TRANSKRYPT.slice(2)]
  assert.equal(analizujTranskrypt(zDelta).kontekst.narzedzia_n, 3)
  assert.equal(analizujTranskrypt(zDelta).kontekst.narzedzia_zapytania_n, 5)
  assert.equal(analizujTranskrypt(poOdpowiedzi).kontekst.narzedzia_zapytania_n, null)
})

test('koszt wg modelu z transkryptu: te same tokeny na Haiku 5.5 kosztuja 1/40 Opusa', () => {
  const na = (/** @type {string} */ model) => analizujTranskrypt([
    { type: 'assistant', message: { id: 'm1', model, content: [], usage: { input_tokens: 40_000, output_tokens: 4000 } } },
  ]).koszt_jedn
  assert.equal(na('claude-opus-5-6'), 60_000)
  assert.equal(na('claude-haiku-5-5'), 1500)
})
