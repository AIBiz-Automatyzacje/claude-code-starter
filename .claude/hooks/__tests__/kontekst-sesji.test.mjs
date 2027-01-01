// Hook kontekst-sesji (znalezisko 70): pomiar kontekstu glownej sesji z ogona transkryptu i informacja przy 50%, 65% i 80%
// okna, kazda raz na sesje. Transkrypty spreparowane na polach, ktore zapisuje Claude Code 2.1.353.
//
// Uruchomienie: node --test .claude/hooks/__tests__/kontekst-sesji.test.mjs

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { PROGI, informacja, ostatnieUzycie, szacunekTokenow, zmierz } from '../kontekst-sesji.mjs'

const HOOKI = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const HOOK = join(HOOKI, 'kontekst-sesji.mjs')
const SESJA = '138708cc-45c8-48eb-866c-ea1c41f01348'

/** @param {number} tokeny @param {string} [id] @param {Record<string, unknown>} [pola] @returns {string} linia odpowiedzi modelu */
const odpowiedz = (tokeny, id = 'msg_1', pola = {}) => JSON.stringify({
  type: 'assistant', isSidechain: false, ...pola,
  message: { id, model: 'claude-opus-5-5', content: [], usage: { input_tokens: 2, cache_creation_input_tokens: 1000, cache_read_input_tokens: tokeny - 1502, output_tokens: 500 } },
})

/**
 * Projekt z transkryptem i osobnym katalogiem stanu.
 * @param {import('node:test').TestContext} t @param {string[]} linie
 */
function lawka(t, linie) {
  const katalog = mkdtempSync(join(tmpdir(), 'kontekst-'))
  t.after(() => rmSync(katalog, { recursive: true, force: true }))
  const transkrypt = join(katalog, 'sesja.jsonl')
  /** @param {string[]} l */
  const zapisz = (l) => writeFileSync(transkrypt, `${l.join('\n')}\n`)
  zapisz(linie)
  const katalogStanu = join(katalog, 'stan')
  const wspolne = { session_id: SESJA, transcript_path: transkrypt, cwd: katalog }
  return {
    katalog, zapisz, transkrypt, katalogStanu,
    /** @param {unknown[]} [wyniki] @param {Record<string, unknown>} [pola] */
    partia: (wyniki = ['ok'], pola = {}) => zmierz({
      ...wspolne, hook_event_name: 'PostToolBatch', tool_calls: wyniki.map((w) => ({ tool_name: 'Read', tool_input: {}, tool_response: w })), ...pola,
    }, katalogStanu),
    /** @param {string} prompt */
    wiadomosc: (prompt) => zmierz({ ...wspolne, hook_event_name: 'UserPromptSubmit', prompt }, katalogStanu),
  }
}

test('poniżej 50% okna cisza', (t) => {
  assert.equal(lawka(t, [odpowiedz(480_000)]).partia(), null)
})

test('przekroczenie progu daje jedną informację, ten sam próg drugi raz cisza, następny próg znowu informacja', (t) => {
  const l = lawka(t, [odpowiedz(510_000)])
  const pierwsza = l.partia()
  assert.match(pierwsza ?? '', /ok\. 510 tys\. tokenów, 51% okna\. W tym projekcie sesja powyżej 50% okna/)
  assert.match(pierwsza ?? '', /punkt przekazania/)
  l.zapisz([odpowiedz(510_000), odpowiedz(560_000, 'msg_2')])
  assert.equal(l.partia(), null)
  assert.equal(l.wiadomosc('dalej'), null)
  l.zapisz([odpowiedz(660_000, 'msg_3')])
  assert.match(l.partia() ?? '', /nowego etapu nie zaczyna/)
  l.zapisz([odpowiedz(805_000, 'msg_4')])
  assert.match(l.partia() ?? '', /powyżej 80% okna zatrzymuje się od razu/)
  l.zapisz([odpowiedz(950_000, 'msg_5')])
  assert.equal(l.partia(), null)
})

test('skok przez kilka progów pokazuje tylko najwyższy, niższe już się nie odzywają', (t) => {
  const l = lawka(t, [odpowiedz(700_000)])
  assert.match(l.partia() ?? '', /70% okna\. W tym projekcie sesja powyżej 65% okna/)
  l.zapisz([odpowiedz(620_000, 'msg_2')])
  assert.equal(l.partia(), null)
})

test('subagent (agent_id): cisza i brak zapisu stanu, także ponad 80%', (t) => {
  const l = lawka(t, [odpowiedz(900_000)])
  assert.equal(l.partia(['ok'], { agent_id: 'a1b2', agent_type: 'spojnosc-planu' }), null)
  assert.equal(existsSync(l.katalogStanu), false)
  assert.match(l.partia() ?? '', /90% okna/)
})

test('22 raporty agentów w jednej partii przesuwają pomiar ponad próg, zanim pokaże to usage', (t) => {
  const raporty = Array.from({ length: 22 }, () => 'x'.repeat(14_800)) // ok. 7,4 tys. tokenow kazdy, jak w sesji vibersi
  const l = lawka(t, [odpowiedz(400_000)])
  assert.equal(l.partia(), null)
  l.zapisz([odpowiedz(400_000, 'msg_2')])
  assert.match(l.partia(raporty) ?? '', /ok\. 563 tys\./)
})

test('raporty agentów z tła przychodzą jako osobne wiadomości: sumują się do następnej odpowiedzi modelu', (t) => {
  const l = lawka(t, [odpowiedz(470_000)])
  assert.equal(l.wiadomosc('x'.repeat(30_000)), null)
  assert.equal(l.wiadomosc('x'.repeat(20_000)), null)
  assert.match(l.wiadomosc('x'.repeat(20_000)) ?? '', /ok\. 505 tys\./)
  // Nowa odpowiedz ma raporty juz w `usage`, wiec doliczanie zaczyna sie od zera.
  l.zapisz([odpowiedz(600_000, 'msg_2')])
  assert.equal(l.wiadomosc('x'.repeat(80_000)), null)
})

test('obraz w wyniku narzędzia liczy się stałą liczbą, nie długością base64', (t) => {
  const zrzut = [{ type: 'image', source: { type: 'base64', data: 'A'.repeat(2_000_000) } }, { type: 'text', text: 'zrzut' }]
  assert.ok(szacunekTokenow(zrzut) < 5_000)
  assert.equal(lawka(t, [odpowiedz(200_000)]).partia([zrzut]), null)
})

test('okno z wejścia hooka; wiadomość operatora (bez tego pola) bierze je ze stanu po ostatniej partii', (t) => {
  const l = lawka(t, [odpowiedz(90_000)])
  assert.equal(l.wiadomosc('start'), null) // okno jeszcze nieznane = domyslne
  assert.equal(l.partia(['ok'], { context_window: { context_window_size: 200_000 } }), null)
  l.zapisz([odpowiedz(140_000, 'msg_2')])
  assert.match(l.wiadomosc('dalej') ?? '', /140 tys\. tokenów, 70% okna/)
})

test('pomiar bierze ostatnią odpowiedź głównej sesji: bez sidechain, komunikatu błędu API i uciętych linii', () => {
  const zerowe = JSON.stringify({ type: 'assistant', message: { id: 'blad', model: '<synthetic>', usage: { input_tokens: 0, output_tokens: 0 } } })
  const kawalek = ['0,"usage":{"input_tokens":9}}}', odpowiedz(300_000, 'msg_a'), odpowiedz(900_000, 'msg_b', { isSidechain: true }), zerowe,
    JSON.stringify({ type: 'user', message: { content: 'tekst ze słowem "usage"' } }), '{"type":"assistant","message":{"usage":{"input'].join('\n')
  assert.deepEqual(ostatnieUzycie(kawalek), { id: 'msg_a', tokeny: 300_000 })
  assert.equal(ostatnieUzycie(zerowe), null)
})

test('usage dalej niż pierwszy kawałek ogona (duży wynik po odpowiedzi) jest znajdowane', (t) => {
  const duzy = JSON.stringify({ type: 'user', message: { content: 'x'.repeat(3_000_000) } })
  assert.match(lawka(t, [odpowiedz(520_000), duzy]).partia() ?? '', /52% okna/)
})

test('brak transkryptu i obce zdarzenie: cisza; identyfikator sesji ze ścieżką nie trafia do nazwy pliku', (t) => {
  const l = lawka(t, [odpowiedz(900_000)])
  assert.equal(l.partia(['ok'], { session_id: '../../x' }), null)
  assert.equal(l.partia(['ok'], { hook_event_name: 'Stop' }), null)
  l.zapisz([])
  assert.equal(l.partia(), null)
  assert.equal(existsSync(l.katalogStanu), false)
})

test('stan zapisany atomowo: po kilku pomiarach w katalogu jest jeden plik sesji', (t) => {
  const l = lawka(t, [odpowiedz(510_000)])
  l.partia(); l.partia(); l.wiadomosc('x')
  assert.deepEqual(readdirSync(l.katalogStanu), [`${SESJA}.json`])
})

test('CLI: JSON z additionalContext dla zdarzenia, a przy błędnym wejściu i braku pliku kod 0 bez wyjścia', (t) => {
  const l = lawka(t, [odpowiedz(510_000)])
  /** @param {string} input */
  const uruchom = (input) => spawnSync(process.execPath, [HOOK], { encoding: 'utf8', input, env: { ...process.env, TMPDIR: l.katalog, TEMP: l.katalog, TMP: l.katalog } })
  const wejscie = { session_id: SESJA, transcript_path: l.transkrypt, cwd: l.katalog, hook_event_name: 'UserPromptSubmit', prompt: 'dalej' }
  const w = uruchom(JSON.stringify(wejscie))
  assert.equal(w.status, 0, w.stderr)
  const wynik = JSON.parse(w.stdout).hookSpecificOutput
  assert.equal(wynik.hookEventName, 'UserPromptSubmit')
  assert.match(wynik.additionalContext, /51% okna/)
  for (const zle of ['nie-json', JSON.stringify({ ...wejscie, transcript_path: join(l.katalog, 'brak.jsonl') })]) {
    const cisza = uruchom(zle)
    assert.deepEqual([cisza.status, cisza.stdout, cisza.stderr], [0, '', ''])
  }
})

test('progi rosną, a treść mieści się w limicie additionalContext', () => {
  assert.deepEqual(PROGI.map((p) => p.ulamek), [0.5, 0.65, 0.8])
  for (const p of PROGI) assert.ok((informacja(p.ulamek * 1_000_000, 1_000_000, 0)?.tekst.length ?? Infinity) < 1_000)
})

test('settings.json wpina hook raz w PostToolBatch i raz w UserPromptSubmit, nigdzie indziej', () => {
  /** @type {{ hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }} */
  const { hooks } = JSON.parse(readFileSync(join(HOOKI, '..', 'settings.json'), 'utf8'))
  const gdzie = Object.entries(hooks).flatMap(([zdarzenie, grupy]) =>
    grupy.flatMap((g) => g.hooks).filter((h) => h.command.includes('kontekst-sesji.mjs')).map(() => zdarzenie))
  assert.deepEqual(gdzie.sort(), ['PostToolBatch', 'UserPromptSubmit'])
})
