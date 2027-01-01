// Roznice systemow w jednym miejscu: uruchamianie narzedzi z npm, katalog tymczasowy i zapis sciezek na Windows (Git Bash).
// Zgloszenie kursanta z 2026-12-15 (Windows 11): skrypty zakladaly macOS i autopilot stawal przed faza 1.
//
// - Narzedzie z npm (node_modules/.bin/<nazwa>, globalne <nazwa>) to na Windows skrypt z shebangiem i <nazwa>.cmd. Node uruchamia
//   bez powloki tylko pliki .exe, wiec spawn konczyl sie ENOENT — `polecenie` uruchamia plik JS z shimu wprost przez node,
//   a inne programy przez sh z Git Basha.
// - `/tmp` w node na Windows to C:\tmp (zwykle nie istnieje), a `/tmp` Git Basha to katalog tymczasowy uzytkownika (os.tmpdir()).
// - relative() i join() daja na Windows `\`, a git, plany i raporty uzywaja `/` — porownanie po cichu nie trafia.

import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, sep, win32 } from 'node:path'

export const NA_WINDOWS = process.platform === 'win32'
export const KATALOG_TYMCZASOWY = NA_WINDOWS ? tmpdir() : '/tmp'

/** @param {string} sciezka @param {string} [separator] separator systemu @returns {string} sciezka z `/` (jak w gicie i planach) */
export const zUkosnikami = (sciezka, separator = sep) => (separator === '/' ? sciezka : sciezka.split(separator).join('/'))

/**
 * Sciezka bezwzgledna z Git Basha (`/c/Users/x`, `/cygdrive/c/…`) w postaci, ktora zna node na Windows (`c:/Users/x`). Bez tego
 * resolve() robi z niej `C:\\c\\Users\\x`, czyli plik spoza projektu. Poza Windows bez zmian: tam `/c/…` to zwykly katalog.
 * @param {string} sciezka @param {boolean} [windows] @returns {string}
 */
export const sciezkaSystemu = (sciezka, windows = NA_WINDOWS) => (windows ? sciezka.replace(/^\/(?:cygdrive\/)?([A-Za-z])(?=\/|$)/, '$1:').replace(/^([A-Za-z]:)$/, '$1/') : sciezka)

/** @param {string} tekst @returns {string} tekst z koncami linii LF (Git for Windows domyslnie zapisuje pliki z CRLF) */
export const bezCr = (tekst) => tekst.replace(/\r\n/g, '\n')

/**
 * Powloka sh. Na Windows z PATH, a gdy skrypt startuje z PowerShella (w PATH jest tylko `Git\cmd`) — z CLAUDE_CODE_GIT_BASH_PATH
 * albo z katalogu instalacji Gita.
 * @param {{ windows?: boolean, env?: NodeJS.ProcessEnv, istnieje?: (plik: string) => boolean }} [o]
 * @returns {string}
 */
export function powloka({ windows = NA_WINDOWS, env = process.env, istnieje = existsSync } = {}) {
  if (!windows) return 'sh'
  const katalogi = (env.PATH ?? env.Path ?? '').split(';').filter(Boolean)
  if (katalogi.some((k) => istnieje(win32.join(k, 'sh.exe')))) return 'sh'
  const git = katalogi.filter((k) => istnieje(win32.join(k, 'git.exe')))
  const kandydaci = [
    ...(env.CLAUDE_CODE_GIT_BASH_PATH ? [win32.join(win32.dirname(env.CLAUDE_CODE_GIT_BASH_PATH), 'sh.exe')] : []),
    ...git.map((k) => win32.join(k, '..', 'bin', 'sh.exe')),
  ]
  return kandydaci.find((k) => istnieje(k)) ?? 'sh'
}

/**
 * Plik JS, ktory uruchamia shim z node_modules/.bin (npm i pnpm: `exec node "$basedir/../eslint/bin/eslint.js" "$@"`). Node wola
 * go bez powloki: limit czasu zabija wtedy samo narzedzie, a nie sh, po ktorym ESLint albo Stryker dzialalby dalej.
 * @param {string} program @returns {string | null}
 */
export function skryptShimu(program) {
  if (!/[\\/]node_modules[\\/]\.bin[\\/][^\\/]+$/.test(program) || !existsSync(program)) return null
  const cel = /"\$basedir\/([^"]+)"\s+"\$@"/.exec(readFileSync(program, 'utf8'))?.[1]
  const plik = cel ? join(dirname(program), cel) : null
  if (!plik || !existsSync(plik)) return null
  // Plik bez rozszerzenia (typescript/bin/tsc) tylko z shebangiem node: shim bywa tez dla skryptu powloki albo programu .exe.
  return /\.[cm]?js$/.test(plik) || /^#!.*\bnode\b/.test(readFileSync(plik, 'utf8').slice(0, 100)) ? plik : null
}

/** @param {string} tekst @returns {string} argument w apostrofach powloki POSIX */
const wApostrofach = (tekst) => `'${tekst.replaceAll("'", `'\\''`)}'`

/**
 * Program z argumentami w postaci dla spawn/execFile: na macOS i Linuksie bez zmian, na Windows shim npm przez node, reszta przez sh.
 * Argumenty sa czescia jednego skryptu `-c` w apostrofach: osobne argumenty sh z Git Basha rozwija sam (`*`, `{a,b}`, apostrof).
 * Brak programu na Windows = kod 127 powloki, nie blad ENOENT.
 * @param {string} program @param {string[]} argumenty @param {{ windows?: boolean, sh?: string }} [o]
 * @returns {[string, string[]]}
 */
export function polecenie(program, argumenty, { windows = NA_WINDOWS, sh } = {}) {
  if (!windows) return [program, argumenty]
  const skrypt = skryptShimu(program)
  if (skrypt) return [process.execPath, [skrypt, ...argumenty]]
  return [sh ?? powloka(), ['-c', `exec ${[zUkosnikami(program, '\\'), ...argumenty].map(wApostrofach).join(' ')}`]]
}

export const KOD_BRAKU_PROGRAMU = 127

/**
 * Narzedzie, ktore zostawia w tle demona (sterownik przegladarki). Na Windows demon dziedziczy potoki wyjscia i spawnSync czekalby na niego
 * do limitu (zgloszone w PR #4), wiec wyjscie idzie do plikow tymczasowych — tresc bledu zostaje dostepna.
 * @param {string} program @param {string[]} argumenty @param {{ limitMs?: number, windows?: boolean, sh?: string }} [o]
 * @returns {{ kod: number | null, stdout: string, stderr: string, blad: Error | undefined }}
 */
export function uruchomZDemonem(program, argumenty, { limitMs, windows = NA_WINDOWS, sh } = {}) {
  const opcje = /** @type {const} */ ({ encoding: 'utf8', killSignal: 'SIGKILL' })
  if (!windows) {
    const w = spawnSync(program, argumenty, { ...opcje, timeout: limitMs })
    return { kod: w.status, stdout: w.stdout ?? '', stderr: w.stderr ?? '', blad: w.error }
  }
  const katalog = mkdtempSync(join(tmpdir(), 'narzedzie-'))
  const pliki = [join(katalog, 'stdout'), join(katalog, 'stderr')]
  const [out, err] = pliki.map((p) => openSync(p, 'w'))
  try {
    const w = spawnSync(...polecenie(program, argumenty, { windows, sh }), { ...opcje, timeout: limitMs, stdio: ['ignore', out, err], windowsHide: true })
    const [stdout, stderr] = pliki.map((p) => readFileSync(p, 'utf8'))
    const blad = w.error ?? (w.status === KOD_BRAKU_PROGRAMU ? new Error(`brak programu ${program} w PATH`) : undefined)
    return { kod: w.status, stdout, stderr, blad }
  } finally {
    closeSync(out)
    closeSync(err)
    try {
      rmSync(katalog, { recursive: true, force: true })
    } catch {
      // Demon trzyma otwarte pliki wyjscia, a Windows nie usuwa otwartych plikow — zostaja w katalogu tymczasowym systemu.
    }
  }
}
