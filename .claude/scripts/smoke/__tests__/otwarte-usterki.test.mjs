// Strażnik niecofniętych usterek w `otwarte.mjs` (plan odbioru, IU-4): pole `usterki` z klucza w katalogu telemetrii i krok
// w obu skillach. Klucz budowany ręcznie, bo wariant Expo nie ma skryptu usterek; zgodność z prawdziwym kluczem sprawdza
// test tego skryptu w wariancie web.
//
// Uruchomienie: node --test .claude/scripts/smoke/__tests__/otwarte-usterki.test.mjs

import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { PREFIKS_KLUCZA, TYP_KLUCZA, otwarte } from '../otwarte.mjs'

const KATALOG = dirname(fileURLToPath(import.meta.url))
const CLI = resolve(KATALOG, '..', 'otwarte.mjs')
const COFNIJ = "node '/skrypty/usterki.mjs' cofnij --klucz '/gdzieś/klucz 1.json'"

/** @param {(k: { repo: string, telemetria: string, zapisz: (nazwa: string, zmiany?: Record<string, unknown>) => string }) => void} cialo */
function zRepo(cialo) {
  const baza = realpathSync(mkdtempSync(join(tmpdir(), 'otwarte-usterki-')))
  const [repo, telemetria] = [join(baza, 'projekt'), join(baza, 'telemetria')]
  try {
    for (const k of [join(repo, '.git'), telemetria]) mkdirSync(k, { recursive: true })
    writeFileSync(join(repo, 'Ekran.tsx'), 'z usterką\n')
    cialo({ repo, telemetria, zapisz: (nazwa, zmiany = {}) => {
      const plik = join(telemetria, `${PREFIKS_KLUCZA}${nazwa}.json`)
      writeFileSync(plik, JSON.stringify({ typ: TYP_KLUCZA, repo, korzen: repo, cofnij: COFNIJ, pliki: [{ plik: 'Ekran.tsx', przed: 'dobry\n', po: 'z usterką\n' }], cofniete: null, ...zmiany }))
      return plik
    } })
  } finally {
    rmSync(baza, { recursive: true, force: true })
  }
}

test('pole usterki: null bez klucza, a przy niecofniętym kluczu repo — pliki i polecenie przepisane z klucza', () => {
  zRepo(({ repo, telemetria, zapisz }) => {
    assert.equal(otwarte(repo, { zadanie: 'sklep', telemetria }).usterki, null)
    assert.equal(otwarte(repo, { telemetria: join(telemetria, 'nie-ma') }).usterki, null)
    const klucz = zapisz('a')
    const oczekiwane = { klucz, pliki: ['Ekran.tsx'], cofnij: COFNIJ }
    assert.deepEqual(otwarte(repo, { zadanie: 'sklep', telemetria }).usterki, oczekiwane)
    const cli = spawnSync(process.execPath, [CLI, '--zadanie', 'sklep', '--telemetria', telemetria], { encoding: 'utf8', cwd: repo })
    assert.equal(cli.status, 0, cli.stderr)
    assert.deepEqual(JSON.parse(cli.stdout).usterki, oczekiwane)
  })
})

test('klucz innego repo i klucz cofnięty nie zatrzymują; z dwóch niecofniętych skrypt podaje pierwszy', () => {
  zRepo(({ repo, telemetria, zapisz }) => {
    zapisz('obcy', { repo: '/inne/repo', korzen: '/inne/repo' })
    zapisz('dawny', { cofniete: '2026-12-18T10:00:00.000Z' })
    assert.equal(otwarte(repo, { telemetria }).usterki, null)
    const [a] = [zapisz('a'), zapisz('b')]
    assert.equal(otwarte(repo, { telemetria }).usterki?.klucz, a)
  })
})

test('klucz założony w worktree widać także z głównego katalogu repo', () => {
  zRepo(({ repo, telemetria, zapisz }) => {
    const worktree = join(repo, '.claude', 'worktrees', 'tura-1')
    mkdirSync(worktree, { recursive: true })
    writeFileSync(join(worktree, '.git'), `gitdir: ${join(repo, '.git', 'worktrees', 'tura-1')}\n`)
    const klucz = zapisz('wt', { korzen: worktree })
    for (const projekt of [repo, worktree]) assert.equal(otwarte(projekt, { telemetria }).usterki?.klucz, klucz)
  })
})

test('nieczytelny klucz i niedostępny katalog: `usterkiBlad`, a raport otwartych spraw działa dalej', { skip: process.getuid?.() === 0 && 'root czyta wszystko' }, () => {
  zRepo(({ repo, telemetria, zapisz }) => {
    assert.equal('usterkiBlad' in otwarte(repo, { telemetria }), false)
    writeFileSync(join(telemetria, `${PREFIKS_KLUCZA}a-ucięty.json`), '{"typ":')
    const klucz = zapisz('b')
    const cli = spawnSync(process.execPath, [CLI, '--projekt', repo, '--telemetria', telemetria], { encoding: 'utf8' })
    assert.equal(cli.status, 0)
    assert.equal(JSON.parse(cli.stdout).usterki.klucz, klucz)
    assert.match(JSON.parse(cli.stdout).usterkiBlad, /nie odczytałem klucza usterek — .*a-ucięty\.json/)
    if (process.platform === 'win32') return // chmod nie odbiera tam dostępu do katalogu
    chmodSync(telemetria, 0o000)
    try {
      const w = otwarte(repo, { telemetria })
      assert.match(w.usterkiBlad ?? '', /EACCES/)
      assert.match(w.zdanie, /^Otwarte: /)
    } finally {
      chmodSync(telemetria, 0o700)
    }
  })
})

test('strażnik nie zna skryptu usterek: w rdzeniu nie ma ścieżki ani importu z katalogu narzędzia makiet', () => {
  assert.doesNotMatch(readFileSync(CLI, 'utf8'), /makiet|usterki\.mjs/)
})

test('/dev-smoke i /dev-pr: krok cofnięcia przed sprawdzeniem gałęzi i drzewa', () => {
  const krok = 'Na starcie uruchom `node .claude/scripts/smoke/otwarte.mjs --zadanie <zadanie>` i przeczytaj pole `usterki`. Niepuste oznacza, że pomiar pominięć zostawił w plikach projektu celowo wprowadzone usterki: wykonaj polecenie z pola `usterki.cofnij`, zanim zrobisz cokolwiek innego, i powiedz o tym operatorowi jednym zdaniem. Plików z pola `usterki.pliki` nie commitujesz przed cofnięciem.'
  for (const [skill, dalej] of [['dev-smoke', '. Gałąź: `feature/<zadanie>`.'], ['dev-pr', '**Wznowienie.**'], ['dev-pr', '**Czyste drzewo.**']]) {
    const tekst = readFileSync(resolve(KATALOG, '../../../skills', skill, 'SKILL.md'), 'utf8').replace(/\s+/g, ' ')
    const i = tekst.indexOf(krok)
    assert.ok(i > 0, skill)
    assert.ok(i < tekst.indexOf(dalej), `${skill}: przed „${dalej}”`)
  }
})
