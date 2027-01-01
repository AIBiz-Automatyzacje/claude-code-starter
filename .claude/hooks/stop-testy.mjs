#!/usr/bin/env node
// Hook Stop: gdy Claude konczy odpowiedz, uruchamia testy powiazane ze zmienionymi plikami (komenda `testy.powiazane`
// z profilu stacku, np. `jest --findRelatedTests`). Poza autopilotem jedynym automatycznym sprawdzianem
// na koncu pracy byl tsc; testow nikt nie uruchamial, a „na koniec odpal testy” w prompcie to prosba, ktora model pomija
// (artykuly zespolu Claude Code, 16.11 i 16.12.2026).
//
// Tryb z `.claude/projekt.json`, klucz `testyNaKoniec`:
//   obserwacja (domyslnie) — testy biegna, wynik trafia do dziennika, nic nie jest blokowane;
//   blokada — czerwone testy zwracaja kod 2: Claude dostaje bledy na stderr i wraca do poprawek;
//   wylaczone — hook nic nie robi.
// Nowa blokada startuje w obserwacji, zeby fałszywe alarmy wyszly w dzienniku, zanim zatrzymaja prace (zalecenie artykulu).
// Przeglad dziennika: `node .claude/hooks/stop-testy.mjs --podsumowanie`.
//
// Granice:
// - Zmienione pliki = rozne od HEAD (sledzone i nowe). Praca zacommitowana w tej turze nie wraca do sprawdzenia.
// - Zadanie pod autopilotem (docs/active/*/.autopilot-state.json) = hook pomija testy: autopilot ma bramki domkniecia fazy,
//   a drzewo zmieniaja wtedy agenci workflowu, nie sesja.
// - Limit 90 s; dluzszy bieg konczy sie wpisem `za-dlugo` bez blokady (hook nie moze trzymac sesji).
// - W jednej turze najwyzej 3 blokady (licznik zeruje sie, gdy tura zaczyna sie od wiadomosci operatora: stop_hook_active
//   false); czwarta porazka przepuszcza i zostawia operatorowi komunikat, zeby nierozwiazywalny test nie trzymal sesji.
// - Ten sam stan zmian co przy ostatnim biegu = wynik z pamieci, bez ponownego uruchamiania.
// Dziennik i stan poza drzewem projektu (doctor: hook piszacy w drzewie brudzi je i zatrzymuje autopilota).

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { PROFIL } from '../scripts/stack/profil.mjs'
import { ustawieniaProjektu } from '../scripts/stack/ustawienia-projektu.mjs'
import { KOD_BRAKU_PROGRAMU, polecenie, sciezkaSystemu } from '../scripts/system/platforma.mjs'

const KOD_BLOKADY = 2
export const KLUCZ_TRYBU = 'testyNaKoniec'
export const TRYBY = ['obserwacja', 'blokada', 'wylaczone']
export const MAKS_BLOKAD_W_TURZE = 3
const LIMIT_MS = 90_000
const OGON_WYJSCIA = 40
const PLIK_KODU = /\.(?:[cm]?[jt]sx?)$/
const POMIJANE = /^(?:\.claude|node_modules|dist|build|coverage)\//

/** @returns {string} dziennik przebiegow (staly katalog telemetrii maszyny) */
export const plikDziennika = () => join(homedir(), '.claude', 'telemetry', 'testy-na-koniec.jsonl')

/** @param {string} projekt @param {string} sesja @returns {string} */
function plikStanu(projekt, sesja) {
  const klucz = `${basename(projekt)}-${createHash('sha1').update(projekt).digest('hex').slice(0, 10)}`
  return join(tmpdir(), 'claude-testy-na-koniec', klucz, `${sesja.replace(/[^A-Za-z0-9_-]/g, '') || 'domyslna'}.json`)
}

/** @param {string} projekt @param {string[]} args @returns {string} */
function git(projekt, args) {
  const w = spawnSync('git', ['-C', projekt, ...args], { encoding: 'utf8' })
  return w.status === 0 ? w.stdout : ''
}

/** @param {string} projekt @returns {string[]} pliki kodu rozne od HEAD, ktore istnieja (bez .claude/ i katalogow wynikowych) */
export function zmienionePliki(projekt) {
  const sciezki = [...git(projekt, ['diff', '--name-only', 'HEAD']).split('\n'), ...git(projekt, ['ls-files', '--others', '--exclude-standard']).split('\n')]
  return [...new Set(sciezki.map((s) => s.trim()).filter((s) => PLIK_KODU.test(s) && !POMIJANE.test(s) && existsSync(join(projekt, s))))].sort()
}

/** @param {string} projekt @param {string[]} pliki @returns {string} odcisk stanu zmian (diff sledzonych + tresc nowych) */
function odcisk(projekt, pliki) {
  const h = createHash('sha1').update(git(projekt, ['diff', 'HEAD', '--no-color', '--', ...pliki]))
  for (const p of pliki) h.update(p).update(readFileSync(join(projekt, p)))
  return h.digest('hex')
}

/** @param {string} projekt @returns {boolean} zadanie z docs/active/ ma stan autopilota */
export function autopilotWToku(projekt) {
  const katalog = join(projekt, 'docs', 'active')
  if (!existsSync(katalog)) return false
  return readdirSync(katalog).some((z) => existsSync(join(katalog, z, '.autopilot-state.json')))
}

/** @param {string} projekt @returns {string} tryb hooka z .claude/projekt.json (nieznana wartosc = obserwacja) */
export function trybProjektu(projekt) {
  const t = ustawieniaProjektu(projekt).dane[KLUCZ_TRYBU]
  return typeof t === 'string' && TRYBY.includes(t) ? t : 'obserwacja'
}

/**
 * @param {string} projekt @param {string[]} pliki
 * @returns {{ wynik: 'pass' | 'fail' | 'za-dlugo' | 'blad', ogon: string, sekundy: number }}
 */
function uruchomTesty(projekt, pliki) {
  const [narzedzie = '', ...argumenty] = PROFIL.testy.powiazane.split(/\s+/).filter(Boolean)
  const start = Date.now()
  // `polecenie`, nie `shell: true`: powloka sklejala sciezke bez cudzyslowow i `C:\Users\Jan Kowalski\…` dawalo falszywie czerwone testy.
  const w = spawnSync(...polecenie(join(projekt, 'node_modules', '.bin', narzedzie), [...argumenty, '--passWithNoTests', ...pliki]), {
    cwd: projekt, encoding: 'utf8', timeout: LIMIT_MS, windowsHide: true,
    env: { ...process.env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' },
  })
  const sekundy = Math.round((Date.now() - start) / 1000)
  const ogon = `${w.stdout ?? ''}${w.stderr ?? ''}`.split('\n').filter((l) => l.trim()).slice(-OGON_WYJSCIA).join('\n')
  if (w.error && /** @type {NodeJS.ErrnoException} */ (w.error).code === 'ETIMEDOUT') return { wynik: 'za-dlugo', ogon, sekundy }
  if (w.error || w.status === null) return { wynik: 'blad', ogon: w.error ? w.error.message : ogon, sekundy }
  // Brak programu (na Windows zawsze, gdzie indziej w shimie `.bin`) to kod powloki, nie w.error: awaria narzedzia nie jest czerwonym testem.
  if (w.status === KOD_BRAKU_PROGRAMU) return { wynik: 'blad', ogon, sekundy }
  return { wynik: w.status === 0 ? 'pass' : 'fail', ogon, sekundy }
}

/** @param {string} plik @returns {Record<string, unknown>} */
function czytajStan(plik) {
  try {
    return JSON.parse(readFileSync(plik, 'utf8'))
  } catch {
    return {}
  }
}

/** @param {string} plik @param {unknown} dane */
function zapiszJson(plik, dane) {
  mkdirSync(resolve(plik, '..'), { recursive: true })
  writeFileSync(plik, JSON.stringify(dane))
}

/**
 * @param {{ session_id?: unknown, stop_hook_active?: unknown, cwd?: unknown }} wejscie
 * @param {string} projekt
 * @returns {{ kod: 0 | 2, stderr: string, stdout: string }}
 */
export function ocenStop(wejscie, projekt) {
  const nic = { kod: /** @type {0} */ (0), stderr: '', stdout: '' }
  const tryb = trybProjektu(projekt)
  if (tryb === 'wylaczone' || autopilotWToku(projekt)) return nic
  const narzedzie = PROFIL.testy.powiazane.split(/\s+/)[0] ?? ''
  const bin = join(projekt, 'node_modules', '.bin', narzedzie)
  if (!narzedzie || !existsSync(bin)) return nic
  const pliki = zmienionePliki(projekt)
  if (!pliki.length) return nic

  const sesja = typeof wejscie.session_id === 'string' ? wejscie.session_id : 'domyslna'
  const stanPlik = plikStanu(projekt, sesja)
  const stan = czytajStan(stanPlik)
  const ods = odcisk(projekt, pliki)
  const zPamieci = stan.odcisk === ods && (stan.wynik === 'pass' || stan.wynik === 'fail')
  const bieg = zPamieci
    ? { wynik: /** @type {'pass' | 'fail'} */ (stan.wynik), ogon: String(stan.ogon ?? ''), sekundy: 0 }
    : uruchomTesty(projekt, pliki)
  const kontynuacja = wejscie.stop_hook_active === true
  const blokadyWTurze = kontynuacja && Number.isInteger(stan.blokady) ? Number(stan.blokady) : 0
  const porazka = bieg.wynik === 'fail'
  const zablokuj = porazka && tryb === 'blokada' && blokadyWTurze < MAKS_BLOKAD_W_TURZE
  zapiszJson(stanPlik, { odcisk: ods, wynik: bieg.wynik, ogon: bieg.ogon, blokady: zablokuj ? blokadyWTurze + 1 : blokadyWTurze })
  if (!zPamieci) {
    const wpis = { czas: new Date().toISOString(), projekt: basename(projekt), sesja, tryb, wynik: bieg.wynik, sekundy: bieg.sekundy,
      pliki, zablokowano: zablokuj, ...(porazka ? { ogon: bieg.ogon.split('\n').slice(-12).join('\n') } : {}) }
    try {
      mkdirSync(resolve(plikDziennika(), '..'), { recursive: true })
      appendFileSync(plikDziennika(), `${JSON.stringify(wpis)}\n`)
    } catch {
      // Dziennik to dane do przegladu trybu obserwacji; brak zapisu nie zmienia wyniku hooka.
    }
  }
  if (zablokuj) {
    return {
      kod: KOD_BLOKADY,
      stdout: '',
      stderr: `Hook stop-testy: testy powiązane ze zmienionymi plikami nie przechodzą (blokada ${blokadyWTurze + 1} z ${MAKS_BLOKAD_W_TURZE} w tej turze).\n`
        + `Pliki: ${pliki.join(', ')}\n${bieg.ogon}\n`
        + 'Czerwony test naprawia się w implementacji; test zmienia się tylko razem ze zmianą zamówionego zachowania (coding-rules.md, sekcja Testowanie).',
    }
  }
  if (porazka && tryb === 'blokada') {
    return { kod: 0, stderr: '', stdout: JSON.stringify({ systemMessage: `Testy powiązane ze zmianami nadal nie przechodzą po ${MAKS_BLOKAD_W_TURZE} próbach poprawki w tej turze — hook stop-testy przepuścił koniec pracy, sprawdź je ręcznie.` }) }
  }
  return nic
}

/** @param {string} plik @returns {string} podsumowanie dziennika per projekt */
export function podsumowanie(plik) {
  if (!existsSync(plik)) return `Brak dziennika ${plik} — hook jeszcze nie uruchomił testów.`
  /** @type {Map<string, { biegi: number, pass: number, fail: number, zaDlugo: number, blad: number, zablokowano: number, sekundy: number[], porazki: string[] }>} */
  const projekty = new Map()
  for (const linia of readFileSync(plik, 'utf8').split('\n')) {
    if (!linia.trim()) continue
    /** @type {Record<string, unknown>} */
    let w
    try { w = JSON.parse(linia) } catch { continue }
    const p = projekty.get(String(w.projekt)) ?? { biegi: 0, pass: 0, fail: 0, zaDlugo: 0, blad: 0, zablokowano: 0, sekundy: [], porazki: [] }
    p.biegi++
    if (w.wynik === 'pass') p.pass++
    if (w.wynik === 'fail') { p.fail++; p.porazki.push(`${String(w.czas).slice(0, 16)} ${Array.isArray(w.pliki) ? w.pliki.join(', ') : ''}`) }
    if (w.wynik === 'za-dlugo') p.zaDlugo++
    if (w.wynik === 'blad') p.blad++
    if (w.zablokowano === true) p.zablokowano++
    if (typeof w.sekundy === 'number') p.sekundy.push(w.sekundy)
    projekty.set(String(w.projekt), p)
  }
  const linie = [`Dziennik: ${plik}`]
  for (const [nazwa, p] of projekty) {
    const s = [...p.sekundy].sort((a, b) => a - b)
    const mediana = s.length ? s[Math.floor(s.length / 2)] : 0
    linie.push('', `${nazwa}: ${p.biegi} biegów — zielone ${p.pass}, czerwone ${p.fail} (zablokowane ${p.zablokowano}), za długo ${p.zaDlugo}, błąd narzędzia ${p.blad}; mediana ${mediana} s`)
    for (const porazka of p.porazki.slice(-10)) linie.push(`  czerwone: ${porazka}`)
  }
  linie.push('', 'Czerwone biegi w trybie obserwacji to blokady, które hook by założył. Gdy to prawdziwe błędy, włącz blokadę: "testyNaKoniec": "blokada" w .claude/projekt.json.')
  return linie.join('\n')
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--podsumowanie')) {
    process.stdout.write(`${podsumowanie(plikDziennika())}\n`)
    process.exit(0)
  }
  /** @type {Record<string, unknown>} */
  let wejscie = {}
  try {
    wejscie = JSON.parse(readFileSync(0, 'utf8'))
  } catch {
    process.exit(0)
  }
  const projekt = resolve(sciezkaSystemu(process.env.CLAUDE_PROJECT_DIR || (typeof wejscie.cwd === 'string' ? wejscie.cwd : process.cwd())))
  try {
    if (!statSync(projekt).isDirectory()) process.exit(0)
    const w = ocenStop(wejscie, projekt)
    if (w.stdout) process.stdout.write(`${w.stdout}\n`)
    if (w.stderr) process.stderr.write(`${w.stderr}\n`)
    process.exit(w.kod)
  } catch (e) {
    // Awaria samego hooka nie zatrzymuje pracy (kod 1 = blad hooka, Claude konczy).
    process.stderr.write(`stop-testy: ${e instanceof Error ? e.message : String(e)}\n`)
    process.exit(1)
  }
}
