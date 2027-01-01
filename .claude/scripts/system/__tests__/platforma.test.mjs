// Odbior roznic systemow (zgloszenie kursanta 2026-12-15, Windows 11). Galezie Windows sprawdzamy tu na kazdym systemie przez
// parametry `windows` i `sh`: ta sama postac polecenia dziala w sh na macOS i Linuksie.
//
// Uruchomienie: node --test .claude/scripts/system/__tests__/platforma.test.mjs

import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { bezCr, KATALOG_TYMCZASOWY, KOD_BRAKU_PROGRAMU, polecenie, powloka, sciezkaSystemu, uruchomZDemonem, zUkosnikami } from '../platforma.mjs'

const WINDOWS = { windows: true, sh: 'sh' }

/** @param {string} tresc @param {(program: string) => void} cialo skrypt z shebangiem jak shim npm, w katalogu ze spacja */
function zeSkryptem(tresc, cialo) {
  const katalog = mkdtempSync(join(tmpdir(), 'platforma spacja-'))
  const program = join(katalog, 'narzedzie')
  writeFileSync(program, `#!/bin/sh\n${tresc}\n`)
  chmodSync(program, 0o755)
  try {
    cialo(program)
  } finally {
    rmSync(katalog, { recursive: true, force: true })
  }
}

test('katalog tymczasowy: /tmp poza Windows, os.tmpdir() na Windows', () => {
  assert.equal(KATALOG_TYMCZASOWY, process.platform === 'win32' ? tmpdir() : '/tmp')
})

test('zUkosnikami: separator Windows na `/`; na POSIX `\\` w nazwie pliku zostaje', () => {
  assert.equal(zUkosnikami('src\\lib\\a.ts', '\\'), 'src/lib/a.ts')
  assert.equal(zUkosnikami('src/dziwna\\nazwa.ts', '/'), 'src/dziwna\\nazwa.ts')
})

test('sciezkaSystemu: ścieżka Git Basha na postać z dyskiem tylko na Windows, inne bez zmian', () => {
  const pary = [['/c/Users/Jan Kowalski/app', 'c:/Users/Jan Kowalski/app'], ['/cygdrive/d/x', 'd:/x'], ['/c', 'c:/'],
    ['/tmp/x', '/tmp/x'], ['C:\\app', 'C:\\app'], ['src/c/a.ts', 'src/c/a.ts']]
  for (const [wejscie = '', wynik] of pary) assert.equal(sciezkaSystemu(wejscie, true), wynik)
  assert.equal(sciezkaSystemu('/c/Users', false), '/c/Users')
})

test('bezCr: CRLF na LF, samotny CR zostaje', () => {
  assert.equal(bezCr('a\r\nb\nc\rd'), 'a\nb\nc\rd')
})

test('polecenie: poza Windows bez zmian; na Windows przez sh, z `/` w sciezce programu', () => {
  assert.deepEqual(polecenie('eslint', ['--format', 'json'], { windows: false }), ['eslint', ['--format', 'json']])
  assert.deepEqual(polecenie('C:\\p\\node_modules\\.bin\\eslint', ['src/a.ts'], WINDOWS),
    ['sh', ['-c', "exec 'C:/p/node_modules/.bin/eslint' 'src/a.ts'"]])
})

test('polecenie na Windows: argumenty ze spacja, cudzyslowem, gwiazdka i dolarem dochodza bez zmian, kod wyjscia programu zostaje', () => {
  zeSkryptem('printf "%s\\n" "$@"; exit 3', (program) => {
    const argumenty = ['a b', 'c"d', "e'f", '*', '$HOME', 'src/a.ts:1-5,src/b.ts:3-9']
    const w = spawnSync(...polecenie(program, argumenty, WINDOWS), { encoding: 'utf8' })
    assert.deepEqual([w.status, w.stdout.trimEnd().split('\n')], [3, argumenty])
  })
})

test('polecenie na Windows: shim npm i pnpm z node_modules/.bin idzie wprost przez node, bez powloki', () => {
  const katalog = mkdtempSync(join(tmpdir(), 'platforma-shim-'))
  try {
    const bin = join(katalog, 'node_modules', '.bin')
    const js = join(katalog, 'node_modules', 'eslint', 'bin', 'eslint.js')
    mkdirSync(bin, { recursive: true })
    mkdirSync(dirname(js), { recursive: true })
    writeFileSync(js, 'process.stdout.write(JSON.stringify(process.argv.slice(2)))\n')
    const shim = (/** @type {string} */ nazwa, /** @type {string} */ cel) => {
      writeFileSync(join(bin, nazwa), `#!/bin/sh\nbasedir=$(dirname "$0")\nif [ -x "$basedir/node" ]; then\n  exec "$basedir/node"  "$basedir/${cel}" "$@"\nelse\n  exec node  "$basedir/${cel}" "$@"\nfi\n`)
      return join(bin, nazwa)
    }
    const eslint = shim('eslint', '../eslint/bin/eslint.js')
    assert.deepEqual(polecenie(eslint, ['a*'], WINDOWS), [process.execPath, [js, 'a*']])
    const w = spawnSync(...polecenie(eslint, ['a*', "e'f"], WINDOWS), { encoding: 'utf8' })
    assert.deepEqual(JSON.parse(w.stdout), ['a*', "e'f"])
    assert.equal(polecenie(shim('bez-pliku', '../nie-ma/x.js'), [], WINDOWS)[0], 'sh', 'shim bez celu: przez sh')
  } finally {
    rmSync(katalog, { recursive: true, force: true })
  }
})

test('powloka: sh z PATH; z PowerShella (w PATH tylko Git\\cmd) sh z instalacji Gita albo z CLAUDE_CODE_GIT_BASH_PATH', () => {
  /** @param {string[]} pliki */
  const istnieje = (...pliki) => (/** @type {string} */ p) => pliki.includes(p)
  const sh = 'C:\\Program Files\\Git\\bin\\sh.exe'
  const git = 'C:\\Program Files\\Git\\cmd\\git.exe'
  assert.equal(powloka({ windows: false }), 'sh')
  assert.equal(powloka({ windows: true, env: { PATH: 'C:\\Git\\usr\\bin' }, istnieje: istnieje('C:\\Git\\usr\\bin\\sh.exe') }), 'sh')
  assert.equal(powloka({ windows: true, env: { Path: 'C:\\Windows;C:\\Program Files\\Git\\cmd' }, istnieje: istnieje(git, sh) }), sh)
  assert.equal(powloka({ windows: true, env: { PATH: 'C:\\Windows', CLAUDE_CODE_GIT_BASH_PATH: 'D:\\Git\\bin\\bash.exe' }, istnieje: istnieje('D:\\Git\\bin\\sh.exe') }), 'D:\\Git\\bin\\sh.exe')
  assert.equal(powloka({ windows: true, env: { PATH: 'C:\\Windows' }, istnieje: istnieje() }), 'sh')
})

test('uruchomZDemonem na Windows: demon w tle z odziedziczonym wyjsciem nie wstrzymuje wyniku, tresc bledu zostaje', () => {
  zeSkryptem('sleep 20 &\necho wynik; echo powod >&2; exit 2', (program) => {
    const start = Date.now()
    const w = uruchomZDemonem(program, [], { limitMs: 15_000, ...WINDOWS })
    assert.ok(Date.now() - start < 10_000, 'czekal na demona')
    assert.deepEqual([w.kod, w.stdout.trim(), w.stderr.trim(), w.blad], [2, 'wynik', 'powod', undefined])
  })
})

test('uruchomZDemonem: brak programu = blad na kazdym systemie', () => {
  const windows = uruchomZDemonem('nie-ma-takiego-programu', [], WINDOWS)
  assert.equal(windows.kod, KOD_BRAKU_PROGRAMU)
  assert.match(windows.blad?.message ?? '', /brak programu nie-ma-takiego-programu/)
  assert.ok(uruchomZDemonem('nie-ma-takiego-programu', []).blad)
})

test('uruchomZDemonem na Windows: przekroczony limit = ETIMEDOUT, jak w spawnSync', () => {
  zeSkryptem('exec sleep 20', (program) => {
    assert.match(uruchomZDemonem(program, [], { limitMs: 300, ...WINDOWS }).blad?.message ?? '', /ETIMEDOUT/)
  })
})
