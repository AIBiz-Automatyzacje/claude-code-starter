// Odczyt kodu w sesji i u agenta badawczego (dev-plan 1.1, znalezisko 68): ktore wywolania licza sie jako czytanie kodu, zrzut
// duzego wyniku Basha czytany narzedziem Read, scalanie wznowionej sesji i flaga raportu ponad 20% odczytu agenta.
//
// Uruchomienie: node --test .claude/scripts/telemetria/__tests__/odczyt-kodu.test.mjs

import test from 'node:test'
import assert from 'node:assert/strict'

import { nowyOdczytKodu, przyjmijWywolanieOdczytu, znakiKoduTranskryptu } from '../odczyt-kodu.mjs'
import { PROG_KODU_SESJI, kodWPlanowaniu } from '../raport-sekcje.mjs'
import { epizodySesji, rekordSkilla, scalEpizody } from '../skill.mjs'

/** @param {string} name @param {Record<string, unknown>} input */
const czyta = (name, input) => {
  const odczyt = nowyOdczytKodu()
  przyjmijWywolanieOdczytu(odczyt, { type: 'tool_use', id: 't', name, input })
  return odczyt.wywolania.has('t')
}

test('pliki kodu i wyszukiwanie w kodzie sie licza, dokumenty, testy i git nie', () => {
  for (const command of ['cat src/a.ts src/b.tsx', 'cd x && sed -n 1,80p supabase/migrations/1.sql', "grep -rn 'foo' src/features", 'git log -1; head -50 "src/a.ts"', 'wc -l x; nl -ba src/a.test.ts | head']) {
    assert.equal(czyta('Bash', { command }), true, command)
  }
  for (const command of ['cat docs/plan.md', 'pnpm vitest run src/a.test.ts | tail -20', 'git status', 'cat .claude/scripts/plan/plan.mjs', 'grep -n R1 docs/x-requirements.md', 'grep -c x /dev/null', 'ls src/']) {
    assert.equal(czyta('Bash', { command }), false, command)
  }
  assert.equal(czyta('Read', { file_path: '/repo/src/a.ts' }), true)
  assert.equal(czyta('Read', { file_path: '/repo/docs/plans/x-badania/mapa-kodu.md' }), false)
  assert.equal(czyta('Bash', { command: 'rg x "C:\\repo\\src"' }), true)
  assert.equal(czyta('Bash', { command: 'rg x "C:\\repo\\docs"' }), false)
  assert.equal(czyta('Read', { file_path: 'C:\\repo\\src\\a.ts' }), true)
  assert.equal(czyta('Read', { file_path: 'C:\\repo\\docs\\plans\\a.ts' }), false)
  assert.equal(czyta('Grep', { pattern: 'x', path: 'C:\\repo\\.claude\\scripts' }), false)
  assert.equal(czyta('Grep', { pattern: 'x', path: 'src' }), true)
  assert.equal(czyta('Grep', { pattern: 'x', path: 'docs/brainstorms' }), false)
  assert.equal(czyta('Write', { file_path: 'src/a.ts' }), false)
})

/** @param {string} id @param {string} name @param {Record<string, unknown>} input */
const wywolanie = (id, name, input) => ({ type: 'assistant', timestamp: '2026-12-19T12:00:00Z', message: { id: `m-${id}`, usage: { input_tokens: 10 }, content: [{ type: 'tool_use', id, name, input }] } })
/** @param {string} id @param {unknown} content */
const wynik = (id, content) => ({ type: 'user', timestamp: '2026-12-19T12:00:01Z', message: { content: [{ type: 'tool_result', tool_use_id: id, content }] } })

test('zrzut duzego wyniku Basha: odczyt pliku z pelnym wynikiem to tez kod', () => {
  const zrzut = '/x/tool-results/b1.txt'
  const poczatek = `Output too large. Full output saved to: ${zrzut}\n\nPreview`
  assert.equal(znakiKoduTranskryptu([
    wywolanie('a', 'Bash', { command: 'cat src/a.ts' }), wynik('a', poczatek),
    wywolanie('b', 'Read', { file_path: zrzut }), wynik('b', [{ type: 'text', text: 'x'.repeat(500) }]),
    wywolanie('c', 'Read', { file_path: '/x/tool-results/inny.txt' }), wynik('c', 'y'.repeat(900)),
  ]), poczatek.length + 500)
})

test('rekord epizodu: znaki kodu sesji i agenta badawczego; kopia we wznowionej sesji nie liczy sie drugi raz', () => {
  const wpisy = [
    { type: 'user', uuid: 'u1', timestamp: '2026-12-19T11:59:00Z', message: { content: '<command-name>/dev-plan</command-name>' } },
    wywolanie('ag', 'Agent', { subagent_type: 'repo-research-analyst' }), wywolanie('le', 'Agent', { subagent_type: 'learnings-researcher' }),
    wywolanie('a', 'Read', { file_path: '/r/src/a.ts' }), wynik('a', 'x'.repeat(300)),
  ]
  const kopia = [...wpisy, wywolanie('b', 'Read', { file_path: '/r/src/b.ts' }), wynik('b', 'x'.repeat(100))]
  const [e] = scalEpizody([...epizodySesji(wpisy, 's1'), ...epizodySesji(kopia, 's2')])
  const r = rekordSkilla(e, () => 1, (id) => (id === 'ag' ? 1000 : 77))
  assert.deepEqual([r.kod_zn, r.kod_badaczy_zn], [400, 1000])
  assert.equal(rekordSkilla(e, () => 1, () => null).kod_badaczy_zn, null, 'agent bez transkryptu = brak danych')
})

test('raport: epizod /dev-plan ponad 20% odczytu agenta jest oznaczony; kontynuacja sumuje sesje i bierze wiekszy szczyt', () => {
  const e = { typ: 'skill', v: 11, projekt: 'p', skill: 'dev-plan', koszt_jedn: 1, subagenci_jedn: 1, zagniezdzone: [], otwarty: false }
  const lista = [
    { ...e, sesja: 'a', start: '2026-12-19T10:00:00Z', koniec: '2026-12-19T11:00:00Z', ctx_max: 969000, kod_zn: 380, kod_badaczy_zn: 1000 },
    { ...e, sesja: 'b', start: '2026-12-20T10:00:00Z', koniec: '2026-12-20T11:00:00Z', ctx_max: 400000, kod_zn: 100, kod_badaczy_zn: 1000, otwarty: true },
    { ...e, sesja: 'c', start: '2026-12-20T11:10:00Z', koniec: '2026-12-20T12:00:00Z', ctx_max: 300000, kod_zn: 50, kod_badaczy_zn: null },
    { ...e, sesja: 'd', start: '2026-12-21T10:00:00Z', koniec: '2026-12-21T11:00:00Z', ctx_max: 1, kod_zn: 900, kod_badaczy_zn: null },
    { ...e, sesja: 'f', start: '2026-12-01T10:00:00Z', koniec: '2026-12-01T11:00:00Z', ctx_max: 1 },
  ]
  assert.equal(PROG_KODU_SESJI, 0.2)
  assert.deepEqual(kodWPlanowaniu(lista, Date.parse('2026-12-31T00:00:00Z')).map((x) => [x.sesja, x.ctxMax, x.kodSesji, x.ponadProg]),
    [['a', 969000, 380, true], ['c', 400000, 150, false]])
})
