// Test hooka Stop (It. 1, krok 5): komenda z .claude/settings.json uruchomiona tak, jak robi to Claude Code —
// przez powloke, z $CLAUDE_PROJECT_DIR i wejsciem hooka na stdin. HOME podstawiony, zeby nie dotykac prawdziwej telemetrii.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { odczytajRekordy } from '../zapis.mjs'
import { zbudujFixture } from './fixture-projekty.mjs'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')
const LIMIT_CZASU_HOOKA_S = 30

function komendaHooka() {
  const ustawienia = JSON.parse(readFileSync(join(REPO, '.claude', 'settings.json'), 'utf8'))
  const hooki = ustawienia.hooks.Stop.flatMap((/** @type {{ hooks: Array<{ command: string, timeout?: number }> }} */ b) => b.hooks)
  return hooki.find((/** @type {{ command: string }} */ h) => h.command.includes('telemetria/zbierz.mjs'))
}

/** @param {string} katalog @param {number} sekundy */
function postarz(katalog, sekundy) {
  for (const n of readdirSync(katalog)) {
    const p = join(katalog, n)
    if (statSync(p).isDirectory()) postarz(p, sekundy)
    utimesSync(p, sekundy, sekundy)
  }
}

/** @param {string} stdin @param {(home: string) => void} [przygotuj] */
function uruchomHook(stdin, przygotuj) {
  const home = mkdtempSync(join(tmpdir(), 'telemetria-home-'))
  const projekty = join(home, '.claude', 'projects')
  mkdirSync(projekty, { recursive: true })
  zbudujFixture(projekty)
  przygotuj?.(home)
  const hook = komendaHooka()
  const wynik = spawnSync('sh', ['-c', hook.command], {
    // os.homedir() na Windows czyta USERPROFILE, nie HOME — bez niego hook pisalby do prawdziwej telemetrii.
    input: stdin, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: REPO },
  })
  return { wynik, home, plik: join(home, '.claude', 'telemetry', 'pipeline.jsonl') }
}

test('settings.json: hook Stop wola zbierz.mjs --hook z limitem czasu', () => {
  const hook = komendaHooka()
  assert.ok(hook, 'brak hooka telemetrii w bloku Stop')
  assert.match(hook.command, /zbierz\.mjs" --hook$/)
  assert.ok(hook.timeout && hook.timeout <= LIMIT_CZASU_HOOKA_S)
})

test('hook po odpowiedzi: exit 0, pusty stdout (zero tokenow), rekord zakonczonego runu zapisany', () => {
  const { wynik, home, plik } = uruchomHook(JSON.stringify({ session_id: 'inna', hook_event_name: 'Stop', background_tasks: [] }))
  try {
    assert.equal(wynik.status, 0, wynik.stderr)
    assert.equal(wynik.stdout, '')
    assert.equal(odczytajRekordy(plik).ostatnie.get('wf_aaa-111|run|wf_aaa-111')?.status, 'OK')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('pierwszy hook bez znacznika nie robi pelnego skanu historii (tylko ostatnia doba)', () => {
  const dwieDobyTemu = Date.now() / 1000 - 2 * 24 * 3600
  const { wynik, home, plik } = uruchomHook(JSON.stringify({ session_id: 'inna' }), (h) => postarz(join(h, '.claude', 'projects'), dwieDobyTemu))
  try {
    assert.equal(wynik.status, 0)
    assert.equal(odczytajRekordy(plik).ostatnie.has('wf_aaa-111|run|wf_aaa-111'), false, 'stara historia = reczny --skan, nie hook')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// Ocena szablonu 1.01.2027 (A8): skan obejmuje wszystkie projekty komputera, wiec operator musi moc go wylaczyc jednym poleceniem.
test('wylacznik: po --wylacz hook, --skan i raport niczego nie czytaja, a dane zostaja; --wlacz przywraca zbieranie', () => {
  const home = mkdtempSync(join(tmpdir(), 'telemetria-home-'))
  try {
    const projekty = join(home, '.claude', 'projects')
    mkdirSync(projekty, { recursive: true })
    zbudujFixture(projekty)
    const plik = join(home, '.claude', 'telemetry', 'pipeline.jsonl')
    const uruchom = (/** @type {string} */ skrypt, /** @type {string[]} */ ...a) => spawnSync(process.execPath, [join(REPO, '.claude', 'scripts', 'telemetria', skrypt), ...a],
      { input: '{"session_id":"inna"}', encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } })

    const wylaczenie = uruchom('zbierz.mjs', '--wylacz')
    assert.equal(wylaczenie.status, 0, wylaczenie.stderr)
    assert.match(wylaczenie.stdout, /we wszystkich projektach na tym komputerze/)
    const hook = uruchom('zbierz.mjs', '--hook')
    assert.deepEqual([hook.status, hook.stdout], [0, ''])
    assert.match(uruchom('zbierz.mjs', '--skan').stdout, /telemetria jest wylaczona/)
    const raport = uruchom('raport.mjs', '--od', '2026-01-01', '--do', '2026-12-31', '--wyj', join(home, 'raport'))
    assert.equal(raport.status, 0, raport.stderr)
    assert.match(raport.stderr, /tylko z danych zebranych wczesniej/)
    assert.equal(existsSync(plik), false, 'nic nie zebrano')

    mkdirSync(dirname(plik), { recursive: true })
    writeFileSync(plik, '{"klucz":"stary","typ":"run"}\n')
    uruchom('zbierz.mjs', '--wylacz')
    assert.equal(readFileSync(plik, 'utf8'), '{"klucz":"stary","typ":"run"}\n', 'wylaczenie nie kasuje danych')
    assert.equal(uruchom('zbierz.mjs', '--wlacz').status, 0)
    assert.equal(uruchom('zbierz.mjs', '--skan').status, 0)
    assert.ok(odczytajRekordy(plik).ostatnie.has('wf_aaa-111|run|wf_aaa-111'))
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
