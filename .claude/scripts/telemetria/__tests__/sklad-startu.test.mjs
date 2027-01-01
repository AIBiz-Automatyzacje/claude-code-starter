// Testy składu startu sesji (znalezisko 71): podział pierwszego zapytania na składniki i właścicieli, porównanie z wcześniejszymi startami.

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { opisSkladu, skladStartu, szacunekTokenow, zwyklyStart } from '../sklad-startu.mjs'

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'sklad-startu.mjs')
const KONEKTOR = 'be92b7ec-6180-46b4-8f1c-e4729842496b'
const SKILL = 'Base directory for this skill: /repo/.claude/skills/dev-plan\n\nPlanowanie zadania'

/** @param {string} type @param {Record<string, unknown>} pola @param {string} [tresc] tekst wysłany do modelu */
const zalacznik = (type, pola, tresc) => ({ type: 'attachment', attachment: { type, ...pola }, ...(tresc ? { rendered: [{ type: 'text', text: tresc }] } : {}) })

/** @param {{ tokeny?: number, start?: string, wejscie?: string, skill?: boolean, trescSkilla?: string, shape?: boolean, cwd?: string, sesja?: string }} [o] */
function zapis({ tokeny = 100_000, start = '2026-12-19T12:00:00.000Z', wejscie = 'claude-desktop', skill = true, trescSkilla = SKILL, shape = true, cwd = '/repo', sesja = 'sesja-1' } = {}) {
  return [
    { type: 'user', message: { content: '/dev-plan wymagania.md' } },
    ...(skill ? [{ type: 'user', isMeta: true, message: { content: [{ type: 'text', text: trescSkilla }] } }] : []),
    zalacznik('deferred_tools_delta', { addedNames: ['CronCreate', `mcp__${KONEKTOR}__search_issues`, 'mcp__plugin_figma_figma__whoami', 'mcp__ccd_pr__bind_pr'] }, 'nazwy'),
    zalacznik('mcp_instructions_delta', { addedNames: [KONEKTOR, 'plugin:figma:figma', 'computer-use'], addedBlocks: ['## Sentry', '## Figma', '## Ekran'] }, 'instrukcje'),
    zalacznik('skill_listing', {}, 'The following skills are available:\n\n- dev-plan: Planowanie zadania\n  drugi wiersz opisu\n- figma:figma-use: Use Figma\n- loop: Run a prompt'),
    zalacznik('agent_listing_delta', {}, 'Available agent types:\n- spojnosc-planu: Przegląd\n- Explore: Search'),
    zalacznik('instructions', { files: [{}] }, '# CLAUDE.md'),
    zalacznik('credential_org', { organizationUuid: 'x' }),
    ...(shape ? [{ type: 'api-request-shape', shape: { system: [{ type: 'text', text: 'You are Claude Code' }], tools: [{ name: 'Bash' }, { name: `mcp__${KONEKTOR}__batch` }] } }] : []),
    { type: 'assistant', sessionId: sesja, timestamp: start, version: '2.1.353', entrypoint: wejscie, cwd, message: { usage: { input_tokens: 10, cache_creation_input_tokens: tokeny - 10 - 40_000, cache_read_input_tokens: 40_000 } } },
    zalacznik('instructions', { files: [{}] }, 'późniejszy załącznik'),
    { type: 'assistant', message: { usage: { input_tokens: 900_000 } } },
  ]
}
/** @param {'skill' | 'agent'} rodzaj @param {string} nazwa */
const zProjektu = (rodzaj, nazwa) => (rodzaj === 'skill' ? nazwa === 'dev-plan' : nazwa === 'spojnosc-planu')
/** @param {import('../sklad-startu.mjs').Sklad | null} s @returns {import('../sklad-startu.mjs').Sklad} */
function jest(s) {
  assert.ok(s)
  return s
}

test('skład dzieli listy na właścicieli: aplikacja, konektory z pluginami, szablon z projektem', () => {
  const s = jest(skladStartu(zapis(), zProjektu))
  const sztuki = Object.fromEntries(s.pozycje.map((p) => [`${p.nazwa} | ${p.czyje}`, p.n]))
  assert.deepEqual(sztuki, {
    'instrukcja systemowa | aplikacja': 1,
    'definicje narzędzi | aplikacja': 1, 'definicje narzędzi | konektory i pluginy': 1,
    'nazwy narzędzi na żądanie | aplikacja': 2, 'nazwy narzędzi na żądanie | konektory i pluginy': 2,
    'instrukcje serwerów | aplikacja': 1, 'instrukcje serwerów | konektory i pluginy': 2,
    // Nagłówek listy to tekst aplikacji.
    'lista skilli | szablon i projekt': 1, 'lista skilli | konektory i pluginy': 1, 'lista skilli | aplikacja': 2,
    'lista agentów | szablon i projekt': 1, 'lista agentów | aplikacja': 2,
    'CLAUDE.md, reguły i pamięć | szablon i projekt': 1,
    'treść skilla dev-plan | szablon i projekt': 1, 'wiadomość operatora | wiadomość': 1,
  })
  const skille = s.pozycje.find((p) => p.nazwa === 'lista skilli' && p.czyje === 'szablon i projekt')
  assert.equal(skille?.znaki, '- dev-plan: Planowanie zadania\n  drugi wiersz opisu\n'.length, 'wielowierszowy opis należy do jednego skilla')
})

test('suma pochodzi z pierwszej odpowiedzi, a szacunek składników jest do niej skalowany', () => {
  const s = jest(skladStartu(zapis({ tokeny: 121_457 }), zProjektu))
  assert.equal(s.tokeny, 121_457)
  assert.equal(s.skill, 'dev-plan')
  assert.equal(jest(skladStartu(zapis({ trescSkilla: SKILL.replace('/repo/.claude/skills/', 'C:\\repo\\.claude\\skills\\') }), zProjektu)).skill, 'dev-plan', 'ścieżka Windows')
  const suma = s.pozycje.reduce((x, p) => x + p.tokeny, 0)
  assert.ok(Math.abs(suma - 121_457) <= s.pozycje.length, `suma składników ${suma}`)
})

test('tekst polski liczy się gęściej niż angielski tej samej długości', () => {
  const polski = 'Zażółć gęślą jaźń, proszę. '.repeat(10)
  assert.ok(szacunekTokenow(polski) > 1.5 * szacunekTokenow('x'.repeat(polski.length)))
})

test('zapis bez api-request-shape: bez skalowania i z informacją, że to część startu', () => {
  const s = jest(skladStartu(zapis({ shape: false }), zProjektu))
  assert.equal(s.pelny, false)
  assert.ok(s.pozycje.reduce((x, p) => x + p.tokeny, 0) < 1_000, 'reszta składników nie dostaje tokenów instrukcji i narzędzi')
  assert.match(opisSkladu(s, null), /Zapis bez instrukcji systemowej/)
})

test('sesja bez odpowiedzi modelu: null', () => {
  assert.equal(skladStartu(zapis().slice(0, 5), zProjektu), null)
})

/** @param {(k: string) => void} proba */
function zKatalogiem(proba) {
  const k = realpathSync(mkdtempSync(join(tmpdir(), 'sklad-startu-')))
  try {
    proba(k)
  } finally {
    rmSync(k, { recursive: true, force: true })
  }
}
/** @param {string} plik @param {Array<Record<string, unknown>>} wpisy @param {number} [dzien] dzień zapisu pliku */
function zapiszSesje(plik, wpisy, dzien = 19) {
  writeFileSync(plik, `${wpisy.map((w) => JSON.stringify(w)).join('\n')}\n{"uciety`)
  const czas = new Date(Date.UTC(2026, 11, dzien))
  utimesSync(plik, czas, czas)
}

test('porównanie bierze wcześniejsze sesje projektu z tym samym skillem i programem; uwaga od 30 tys. nadwyżki', () => zKatalogiem((k) => {
  const badana = join(k, 'badana.jsonl')
  zapiszSesje(badana, zapis({ tokeny: 131_000 }))
  const s = jest(skladStartu(zapis({ tokeny: 131_000 }), zProjektu))
  assert.equal(zwyklyStart(badana, s), null, 'bez wcześniejszych sesji nie ma z czym porównać')
  for (const [i, tokeny] of [90_000, 100_000, 110_000].entries()) zapiszSesje(join(k, `plan-${i}.jsonl`), zapis({ tokeny, start: `2026-12-1${i}T12:00:00.000Z` }), 10 + i)
  zapiszSesje(join(k, 'terminal.jsonl'), zapis({ tokeny: 50_000, start: '2026-12-15T12:00:00.000Z', wejscie: 'sdk-cli' }))
  zapiszSesje(join(k, 'bez-skilla.jsonl'), zapis({ tokeny: 70_000, start: '2026-12-15T12:00:00.000Z', skill: false }))
  zapiszSesje(join(k, 'pozniejsza.jsonl'), zapis({ tokeny: 200_000, start: '2026-12-20T12:00:00.000Z' }))
  assert.equal(zwyklyStart(badana, s), 100_000)
  assert.match(opisSkladu(s, 100_000), /UWAGA: start o 31,0 tys\. wyższy niż zwykle \(mediana ostatnich startów w tym projekcie: 100,0 tys\.\)/)
  assert.match(opisSkladu({ ...s, tokeny: 130_000 }, 100_000), /Start w normie/)
}))

test('CLI bez argumentu bierze ostatnią sesję projektu z bieżącego katalogu, a skille projektu poznaje po plikach', () => zKatalogiem((k) => {
  const repo = join(k, 'moj_projekt')
  mkdirSync(join(repo, '.git'), { recursive: true })
  mkdirSync(join(repo, '.claude', 'skills', 'dev-plan'), { recursive: true })
  const sesje = join(k, 'projekty', repo.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(sesje, { recursive: true })
  zapiszSesje(join(sesje, 'aaa.jsonl'), zapis({ cwd: repo, sesja: 'aaa', start: '2026-12-10T12:00:00.000Z' }), 10)
  zapiszSesje(join(sesje, 'bbb.jsonl'), zapis({ cwd: repo, sesja: 'bbb' }), 19)
  /** @param {string[]} argv */
  const uruchom = (...argv) => spawnSync(process.execPath, [CLI, '--projekty', join(k, 'projekty'), ...argv], { cwd: repo, encoding: 'utf8' })
  const ostatnia = uruchom()
  assert.equal(ostatnia.status, 0, ostatnia.stderr)
  assert.match(ostatnia.stdout, /^Start sesji bbb \(2026-12-19T12:00, Claude Code 2\.1\.353, \/dev-plan\): 100,0 tys\. tokenów/)
  assert.match(ostatnia.stdout, /treść skilla dev-plan\s+szablon i projekt/)
  assert.equal(JSON.parse(uruchom('aa', '--json').stdout).sesja, 'aaa', 'początek id wskazuje sesję')
  const brak = uruchom('zzz')
  assert.equal(brak.status, 1)
  assert.match(brak.stderr, /Nie ma zapisu sesji zzz/)
}))
