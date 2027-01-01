// Hook Stop stop-testy: testy powiazane ze zmienionymi plikami na koniec odpowiedzi. Tryb obserwacji tylko zapisuje wynik,
// blokada zwraca kod 2 najwyzej 3 razy w turze, autopilot i brak zmian = cisza. Runner testow to atrapa w node_modules/.bin
// (nazwa z profilu stacku), ktora zapisuje swoje argumenty i pada, gdy w projekcie jest plik `czerwone`.
//
// Uruchomienie: node --test .claude/hooks/__tests__/stop-testy.test.mjs

import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { PROFIL } from '../../scripts/stack/profil.mjs'

const HOOK = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'stop-testy.mjs')
const NARZEDZIE = PROFIL.testy.powiazane.split(/\s+/)[0] ?? ''

/**
 * @param {(s: { projekt: string, dom: string, uruchom: (aktywny?: boolean) => import('node:child_process').SpawnSyncReturns<string>, wywolania: () => string[], dziennik: () => Array<Record<string, unknown>> }) => void} cialo
 * @param {{ runner?: boolean }} [op]
 */
function wProjekcie(cialo, op = {}) {
  // Spacja jak w `C:\Users\Jan Kowalski`: sklejona bez cudzyslowow komenda dawala falszywie czerwone testy.
  const baza = mkdtempSync(join(tmpdir(), 'stop testy-'))
  const projekt = join(baza, 'projekt')
  const dom = join(baza, 'dom')
  const tmp = join(baza, 'tmp')
  try {
    mkdirSync(join(projekt, 'src'), { recursive: true })
    mkdirSync(dom)
    mkdirSync(tmp)
    execFileSync('git', ['-C', projekt, 'init', '-q'])
    writeFileSync(join(projekt, 'src', 'a.ts'), 'export const a = 1\n')
    writeFileSync(join(projekt, '.gitignore'), 'node_modules/\nczerwone\n')
    execFileSync('git', ['-C', projekt, 'add', '.'])
    execFileSync('git', ['-C', projekt, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'start'])
    if (op.runner !== false) {
      const bin = join(projekt, 'node_modules', '.bin', NARZEDZIE)
      mkdirSync(dirname(bin), { recursive: true })
      writeFileSync(bin, '#!/bin/sh\necho "$@" >> "$PWD/../wywolania.txt"\nif [ -f "$PWD/czerwone" ]; then echo "FAIL src/a.test.ts > a ma wartosc 2"; exit 1; fi\necho "1 passed"\n')
      chmodSync(bin, 0o755)
    }
    const uruchom = (aktywny = false) => spawnSync('node', [HOOK], {
      encoding: 'utf8',
      input: JSON.stringify({ session_id: 's1', hook_event_name: 'Stop', stop_hook_active: aktywny }),
      // os.homedir() i os.tmpdir() na Windows czytaja USERPROFILE i TEMP.
      env: { ...process.env, CLAUDE_PROJECT_DIR: projekt, HOME: dom, USERPROFILE: dom, TMPDIR: tmp, TEMP: tmp, TMP: tmp },
    })
    const wywolania = () => (existsSync(join(baza, 'wywolania.txt')) ? readFileSync(join(baza, 'wywolania.txt'), 'utf8').trim().split('\n') : [])
    const plik = join(dom, '.claude', 'telemetry', 'testy-na-koniec.jsonl')
    const dziennik = () => (existsSync(plik) ? readFileSync(plik, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [])
    cialo({ projekt, dom, uruchom, wywolania, dziennik })
  } finally {
    rmSync(baza, { recursive: true, force: true })
  }
}

/** @param {string} projekt @param {string} tryb */
const ustawTryb = (projekt, tryb) => {
  mkdirSync(join(projekt, '.claude'), { recursive: true })
  writeFileSync(join(projekt, '.claude', 'projekt.json'), JSON.stringify({ testyNaKoniec: tryb }))
}

test('bez zmian w kodzie: runner się nie uruchamia', () => wProjekcie(({ uruchom, wywolania, dziennik }) => {
  const w = uruchom()
  assert.equal(w.status, 0)
  assert.deepEqual(wywolania(), [])
  assert.deepEqual(dziennik(), [])
}))

test('obserwacja (domyślnie): czerwone testy trafiają do dziennika, koniec pracy przechodzi', () => wProjekcie(({ projekt, uruchom, wywolania, dziennik }) => {
  writeFileSync(join(projekt, 'src', 'a.ts'), 'export const a = 2\n')
  writeFileSync(join(projekt, 'src', 'b.ts'), 'export const b = 1\n')
  writeFileSync(join(projekt, '.claude-notatka.md'), 'x')
  writeFileSync(join(projekt, 'czerwone'), '')
  const w = uruchom()
  assert.equal(w.status, 0)
  assert.equal(w.stderr, '')
  const [argumenty] = wywolania()
  assert.match(argumenty ?? '', /--passWithNoTests src\/a\.ts src\/b\.ts$/)
  const [wpis] = dziennik()
  assert.equal(wpis?.tryb, 'obserwacja')
  assert.equal(wpis?.wynik, 'fail')
  assert.equal(wpis?.zablokowano, false)
  assert.deepEqual(wpis?.pliki, ['src/a.ts', 'src/b.ts'])
  assert.match(String(wpis?.ogon), /a ma wartosc 2/)
}))

test('blokada: kod 2 z błędami, ten sam stan zmian bez ponownego biegu, najwyżej 3 blokady w turze', () => wProjekcie(({ projekt, uruchom, wywolania, dziennik }) => {
  ustawTryb(projekt, 'blokada')
  writeFileSync(join(projekt, 'src', 'a.ts'), 'export const a = 2\n')
  writeFileSync(join(projekt, 'czerwone'), '')
  const pierwsza = uruchom(false)
  assert.equal(pierwsza.status, 2)
  assert.match(pierwsza.stderr, /blokada 1 z 3/)
  assert.match(pierwsza.stderr, /a ma wartosc 2/)
  assert.equal(uruchom(true).status, 2)
  assert.equal(uruchom(true).status, 2)
  const czwarta = uruchom(true)
  assert.equal(czwarta.status, 0)
  assert.match(czwarta.stdout, /systemMessage/)
  assert.equal(wywolania().length, 1, 'stan zmian się nie zmienił, więc wynik z pamięci')
  assert.equal(dziennik().length, 1)
  // Nowa tura (wiadomość operatora) zeruje licznik blokad.
  assert.equal(uruchom(false).status, 2)
}))

test('plik ze spacją i nawiasami w nazwie trafia do runnera jako jeden argument, zielone testy to pass', () => wProjekcie(({ projekt, uruchom, wywolania, dziennik }) => {
  mkdirSync(join(projekt, 'src', '(tabs)'), { recursive: true })
  writeFileSync(join(projekt, 'src', '(tabs)', 'moj ekran.ts'), 'export const a = 2\n')
  assert.equal(uruchom().status, 0)
  assert.match(wywolania()[0] ?? '', /src\/\(tabs\)\/moj ekran\.ts$/)
  assert.equal(dziennik()[0]?.wynik, 'pass')
}))

test('brak programu w shimie runnera (kod 127) to błąd narzędzia, nie czerwone testy', () => wProjekcie(({ projekt, uruchom, dziennik }) => {
  ustawTryb(projekt, 'blokada')
  writeFileSync(join(projekt, 'node_modules', '.bin', NARZEDZIE), '#!/bin/sh\nexit 127\n')
  writeFileSync(join(projekt, 'src', 'a.ts'), 'export const a = 2\n')
  assert.equal(uruchom().status, 0)
  assert.equal(dziennik()[0]?.wynik, 'blad')
}))

test('blokada: po naprawie zielone testy przechodzą', () => wProjekcie(({ projekt, uruchom, wywolania }) => {
  ustawTryb(projekt, 'blokada')
  writeFileSync(join(projekt, 'src', 'a.ts'), 'export const a = 2\n')
  writeFileSync(join(projekt, 'czerwone'), '')
  assert.equal(uruchom(false).status, 2)
  rmSync(join(projekt, 'czerwone'))
  writeFileSync(join(projekt, 'src', 'a.ts'), 'export const a = 3\n')
  assert.equal(uruchom(true).status, 0)
  assert.equal(wywolania().length, 2)
}))

test('cisza: tryb wyłączony, zadanie pod autopilotem, brak runnera w projekcie', () => {
  wProjekcie(({ projekt, uruchom, wywolania }) => {
    ustawTryb(projekt, 'wylaczone')
    writeFileSync(join(projekt, 'src', 'a.ts'), 'export const a = 2\n')
    assert.equal(uruchom().status, 0)
    assert.deepEqual(wywolania(), [])
  })
  wProjekcie(({ projekt, uruchom, wywolania }) => {
    ustawTryb(projekt, 'blokada')
    mkdirSync(join(projekt, 'docs', 'active', 'zadanie'), { recursive: true })
    writeFileSync(join(projekt, 'docs', 'active', 'zadanie', '.autopilot-state.json'), '{}')
    writeFileSync(join(projekt, 'src', 'a.ts'), 'export const a = 2\n')
    writeFileSync(join(projekt, 'czerwone'), '')
    assert.equal(uruchom().status, 0)
    assert.deepEqual(wywolania(), [])
  })
  wProjekcie(({ projekt, uruchom }) => {
    writeFileSync(join(projekt, 'src', 'a.ts'), 'export const a = 2\n')
    assert.equal(uruchom().status, 0)
  }, { runner: false })
})

test('--podsumowanie: biegi i czerwone per projekt z podpowiedzią włączenia blokady', () => wProjekcie(({ projekt, dom, uruchom }) => {
  writeFileSync(join(projekt, 'src', 'a.ts'), 'export const a = 2\n')
  writeFileSync(join(projekt, 'czerwone'), '')
  uruchom()
  const w = spawnSync('node', [HOOK, '--podsumowanie'], { encoding: 'utf8', env: { ...process.env, HOME: dom, USERPROFILE: dom } })
  assert.equal(w.status, 0)
  assert.match(w.stdout, /projekt: 1 biegów — zielone 0, czerwone 1/)
  assert.match(w.stdout, /"testyNaKoniec": "blokada"/)
}))

test('settings.json: hook Stop woła stop-testy.mjs z limitem czasu większym niż limit biegu testów', () => {
  const ustawienia = JSON.parse(readFileSync(join(dirname(HOOK), '..', 'settings.json'), 'utf8'))
  const hook = ustawienia.hooks.Stop.flatMap((/** @type {{ hooks: Array<{ command: string, timeout?: number }> }} */ b) => b.hooks)
    .find((/** @type {{ command: string }} */ h) => h.command.includes('stop-testy.mjs'))
  assert.ok(hook, 'brak hooka stop-testy w settings.json')
  assert.ok((hook.timeout ?? 0) > 90, `timeout ${hook.timeout}`)
})
