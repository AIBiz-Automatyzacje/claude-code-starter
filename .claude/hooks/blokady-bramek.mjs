#!/usr/bin/env node
// Hook PreToolUse (Edit, MultiEdit, Write, NotebookEdit, Bash, PowerShell): Claude nie zmienia plikow, ktore oceniaja jego prace.
// Zasada „konfiguracji bramek nie luzujesz” stala dotad tylko w .claude/rules/coding-rules.md, czyli byla prosba: agent, ktory
// nie moze przejsc ESLint, mogl wylaczyc regule w eslint.config.ts albo obnizyc prog Strykera i dostac zielony wynik.
// Artykuly zespolu Claude Code (16.11 i 16.12.2026): „jesli zmiana moze zmienic sprawdzian, ktory ja ocenia, sprawdzian jest
// zepsuty” — twardy zakaz egzekwuje kod, nie tekst.
//
// Chronione zawsze: hooki, workflowy, skrypty i szablony bramek oraz oba pliki ustawien .claude/ (settings.local.json tez:
// `disableAllHooks` w nim wylaczylby wszystkie hooki). Chronione, gdy plik juz istnieje: konfiguracje ESLint, Strykera, knipa
// i size-limit w calym projekcie — pierwsze utworzenie (kopia z .claude/templates/bramki/ przy instalacji bramek) przechodzi.
// Komendy Bash: przekierowanie, tee, sed -i, perl -i, cp, mv, rm, ln, dd, git rm/mv i kod w `node -e`/`python -c` z zapisem.
// Luka (jak w regulach deny): skrypt z pliku, ktory sam zapisuje chroniony plik, przejdzie, bo w komendzie nie ma sciezki.
//
// PowerShell i cmd (takze wywolane z Basha): skladni nie rozbieramy, wiec komenda, ktora wymienia chroniony plik, jest zablokowana ze
// wskazaniem narzedzia Bash. Samo narzedzie PowerShell szablon wylacza (CLAUDE_CODE_USE_POWERSHELL_TOOL=0 w settings.json).
//
// Testy akceptacyjne (lista wdrozen 2026-12-21, punkt 6): pliki z manifestu .claude/akceptacja.json i sam manifest sa chronione
// jak konfiguracja bramek, a komendy `akceptacja.mjs zatwierdz` i `zdejmij` uruchamia tylko operator w terminalu. Zmiane zrobiona
// skryptem z pliku lapie bramka `akceptacja` w domknieciu fazy, bo porownuje skroty.
//
// Wylaczenie: repo szablonu (ma stacks/zbuduj.mjs — tam te pliki rozwijamy) albo zmienna CLAUDE_BLOKADY_BRAMEK=wylaczone
// w srodowisku, z ktorym operator uruchomil Claude Code. Komenda Bash tej zmiennej hookowi nie ustawi: hook dziedziczy
// srodowisko procesu Claude Code, a ustawienia z `env` (settings.local.json) sa chronione.
// Kod wyjscia 2 = blokada z powodem na stderr; nieczytelne wejscie = przepuszczenie (hook nie moze zatrzymac kazdej pracy).

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { sciezkaSystemu } from '../scripts/system/platforma.mjs'
import { bezHeredoc, POWLOKA_WINDOWS, potoki, rozbierz, tekstPowershella, tokeny, wytnijPodstawienia } from './env-wartosci.mjs'

const KOD_BLOKADY = 2
export const ZMIENNA_WYLACZENIA = 'CLAUDE_BLOKADY_BRAMEK'
// Plik, ktory ma tylko repo szablonu: /sync-template kopiuje do projektow sam katalog .claude/.
export const ZNACZNIK_SZABLONU = 'stacks/zbuduj.mjs'

const KATALOGI_ZAWSZE = ['.claude/hooks', '.claude/workflows', '.claude/scripts/bramki', '.claude/templates/bramki']
export const PLIK_AKCEPTACJI = '.claude/akceptacja.json'
const PLIKI_ZAWSZE = ['.claude/settings.json', '.claude/settings.local.json', PLIK_AKCEPTACJI]
// Tryby skryptu akceptacji, ktore zmieniaja manifest: zatwierdza i zdejmuje tylko operator.
const SKRYPT_AKCEPTACJI = /(?:^|\/)akceptacja\.mjs$/
const TRYBY_OPERATORA = new Set(['zatwierdz', 'zdejmij'])
export const SPOSOB_POWERSHELL = 'PowerShell'
export const SPOSOB_AKCEPTACJI = 'zatwierdzenie testów akceptacyjnych'
// Konfiguracje bramek w dowolnym katalogu projektu (monorepo ma je w pakietach).
const KONFIGURACJE = [
  /^eslint\.config\.[cm]?[jt]s$/i,
  /^\.eslintrc(?:\.(?:json|ya?ml|[cm]?js))?$/i,
  /^stryker\.(?:config|conf)\.(?:json|[cm]?[jt]s)$/i,
  /^\.?knip\.jsonc?$/i,
  /^knip\.config\.[cm]?[jt]s$/i,
  /^\.size-limit(?:\.(?:json|[cm]?[jt]s))?$/i,
]
/** @param {string} sciezka @returns {boolean} plik konfiguracji bramki; hook chroni go, gdy juz istnieje */
export const konfiguracjaBramki = (sciezka) => KONFIGURACJE.some((w) => w.test(basename(ukosniki(sciezka))))

const POMIJANE = /^(?:node_modules|\.git)(?:\/|$)|\/node_modules\//

const NARZEDZIA_PLIKOW = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])
// Komendy, ktore zmieniaja albo usuwaja kazdy plik z argumentow pozycyjnych.
const ZMIENIAJA_ARGUMENTY = new Set(['mv', 'rm', 'unlink', 'truncate', 'shred', 'chmod', 'chown'])
// Komendy, ktore pisza tylko do ostatniego argumentu (cel kopii albo dowiazania).
const PISZA_DO_OSTATNIEGO = new Set(['cp', 'install', 'rsync', 'ln'])
const EDYCJA_W_MIEJSCU = new Set(['sed', 'gsed', 'perl', 'ruby'])
const INTERPRETERY = new Map([['node', /^-(?:e|p|-eval|-print)$/], ['bun', /^-(?:e|-eval)$/], ['deno', /^eval$/],
  ['python', /^-c$/], ['python3', /^-c$/]])
const ZAPIS_W_KODZIE = /writeFile|appendFile|createWriteStream|rmSync|unlink|renameSync|rename\(|copyFile|cpSync|truncate|open\([^)]*['"][wa+]|write_text|write_bytes|os\.remove|shutil\.|\.write\(/
const POWLOKI = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh'])
const TERMINAL = /^\/dev\//

/** @typedef {{ plik: string, sposob: string }} Trafienie */

/** @param {string} s @returns {string} */
const ukosniki = (s) => s.split(sep).join('/').replace(/\\/g, '/')

/**
 * @param {string} projekt
 * @returns {string[]} pliki testow akceptacyjnych z manifestu; manifest nieobecny albo nieczytelny = pusta lista (manifest
 *   i tak jest chroniony, a nieczytelny zatrzymuje bramka akceptacja)
 */
export function plikiAkceptacji(projekt) {
  try {
    const m = JSON.parse(readFileSync(join(projekt, PLIK_AKCEPTACJI), 'utf8'))
    const pliki = m && Array.isArray(m.pliki) ? m.pliki : []
    return pliki.map((/** @type {unknown} */ p) => (p && typeof p === 'object' && 'plik' in p && typeof p.plik === 'string' ? p.plik : '')).filter(Boolean)
  } catch {
    return []
  }
}

/**
 * @param {string} rel sciezka wzgledem projektu, z `/`
 * @param {string} projekt
 * @param {boolean} [drzewo] komenda zmienia cale drzewo pod sciezka (rm, mv): chroniony jest tez katalog nadrzedny
 *   chronionych (`rm -rf .claude`); zapis do katalogu (`cp x .`) nie
 * @returns {boolean} plik albo katalog, ktory ocenia prace
 */
export function chroniona(rel, projekt, drzewo = false) {
  const r = rel.replace(/^(?:\.\/+)+/, '').replace(/\/+$/, '').replace(/^\.$/, '')
  if (POMIJANE.test(r)) return false
  // Dysk Maca i Windows nie rozroznia wielkosci liter: `.CLAUDE/hooks` to ten sam katalog.
  const male = r.toLowerCase()
  const zawsze = [...KATALOGI_ZAWSZE, ...PLIKI_ZAWSZE]
  if (zawsze.some((z) => male === z || male.startsWith(`${z}/`))) return true
  if (drzewo && (r === '' || zawsze.some((z) => z.startsWith(`${male}/`)))) return true
  const akceptacja = plikiAkceptacji(projekt)
  if (akceptacja.includes(r) || (drzewo && akceptacja.some((p) => p.startsWith(`${r}/`)))) return true
  const nazwa = basename(r)
  if (/[*?[]/.test(nazwa)) return pasujaceIstniejace(r, projekt).some((p) => chroniona(p, projekt, drzewo))
  return konfiguracjaBramki(nazwa) && existsSync(join(projekt, r))
}

/** @param {string} rel sciezka z globem w ostatnim segmencie @param {string} projekt @returns {string[]} istniejace trafienia */
function pasujaceIstniejace(rel, projekt) {
  const katalog = dirname(rel)
  const wzorzec = new RegExp(`^${basename(rel).replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`)
  try {
    return readdirSync(join(projekt, katalog)).filter((n) => wzorzec.test(n)).map((n) => (katalog === '.' ? n : `${katalog}/${n}`))
  } catch {
    return []
  }
}

/**
 * @param {string} sciezka sciezka z narzedzia albo komendy
 * @param {string} projekt katalog projektu
 * @param {string} cwd katalog, w ktorym biegnie komenda
 * @returns {string | null} sciezka wzgledem projektu albo null, gdy plik jest poza projektem
 */
export function wzgledemProjektu(sciezka, projekt, cwd) {
  const s = sciezkaSystemu(sciezka.replace(/^\$\{?CLAUDE_PROJECT_DIR\}?(?=\/|$)/, () => projekt))
  if (!s || s.startsWith('~') || /^\$/.test(s)) return null
  const pelna = isAbsolute(s) ? s : resolve(cwd, s)
  const rel = ukosniki(relative(projekt, pelna))
  if (rel.startsWith('../') || rel === '..' || isAbsolute(rel)) return null
  return rel
}

/** @param {string[]} a @returns {string[]} argumenty bez opcji (do `--` wlacznie wszystkie po nim) */
function pozycyjne(a) {
  const koniec = a.indexOf('--')
  const przed = (koniec === -1 ? a : a.slice(0, koniec)).filter((x) => !x.startsWith('-'))
  return koniec === -1 ? przed : [...przed, ...a.slice(koniec + 1)]
}

/** @param {string} nazwa @param {string[]} a @returns {boolean} */
function edycjaWMiejscu(nazwa, a) {
  if (nazwa === 'sed' || nazwa === 'gsed') return a.some((x) => x === '--in-place' || x.startsWith('--in-place=') || /^-[A-Za-z]*i/.test(x))
  return a.some((x) => /^-[A-Za-z]*i/.test(x))
}

/**
 * Cele zapisu jednej komendy: przekierowania i argumenty komend zmieniajacych pliki.
 * @param {string[]} k tokeny komendy (z przekierowaniami)
 * @returns {{ cele: Array<{ cel: string, sposob: string, drzewo?: boolean, zrodla?: string[] }>, kod: string | null, nazwa: string, argumenty: string[] }}
 *   drzewo = komenda zmienia cale drzewo pod celem; zrodla = pliki kopiowane do celu (cel bywa katalogiem)
 */
function celeKomendy(k) {
  /** @type {Array<{ cel: string, sposob: string, drzewo?: boolean, zrodla?: string[] }>} */
  const cele = []
  for (let i = 0; i < k.length; i++) {
    const t = k[i] ?? ''
    if (/^(?:\d*|&)>[>|]?$/.test(t)) {
      const cel = k[i + 1] ?? ''
      if (cel && !TERMINAL.test(cel)) cele.push({ cel, sposob: `przekierowanie ${t}` })
    }
  }
  const { nazwa, argumenty } = rozbierz(k)
  const poz = pozycyjne(argumenty)
  /** @type {string | null} */
  let kod = null
  if (nazwa === 'tee') for (const cel of poz) if (!TERMINAL.test(cel)) cele.push({ cel, sposob: 'tee' })
  if (EDYCJA_W_MIEJSCU.has(nazwa) && edycjaWMiejscu(nazwa, argumenty)) for (const cel of poz) cele.push({ cel, sposob: `${nazwa} -i` })
  if (ZMIENIAJA_ARGUMENTY.has(nazwa)) for (const cel of poz) cele.push({ cel, sposob: nazwa, drzewo: true })
  if (PISZA_DO_OSTATNIEGO.has(nazwa) && poz.length >= 2) cele.push({ cel: poz[poz.length - 1] ?? '', sposob: nazwa, zrodla: poz.slice(0, -1) })
  if (nazwa === 'dd') for (const a of argumenty) if (a.startsWith('of=')) cele.push({ cel: a.slice(3), sposob: 'dd' })
  if (nazwa === 'git' && ['rm', 'mv'].includes(argumenty[0] ?? '')) for (const cel of pozycyjne(argumenty.slice(1))) cele.push({ cel, sposob: `git ${argumenty[0]}`, drzewo: true })
  const flagaKodu = INTERPRETERY.get(nazwa)
  if (flagaKodu) {
    const i = argumenty.findIndex((a) => flagaKodu.test(a))
    if (i !== -1) kod = argumenty[i + 1] ?? null
  }
  return { cele, kod, nazwa, argumenty }
}

/**
 * @param {string} komenda tresc wywolania narzedzia Bash
 * @param {string} projekt
 * @param {string} cwd
 * @returns {Trafienie | null} pierwszy zapis do chronionego pliku
 */
export function ocenKomende(komenda, projekt, cwd) {
  const { zewnetrzna, podstawienia } = wytnijPodstawienia(bezHeredoc(komenda))
  for (const p of podstawienia) {
    const w = ocenKomende(p, projekt, cwd)
    if (w) return w
  }
  let katalog = cwd
  for (const potok of potoki(tokeny(zewnetrzna).tokeny)) {
    for (const k of potok) {
      const { cele, kod, nazwa, argumenty } = celeKomendy(k)
      if ([nazwa, ...argumenty].some((t) => SKRYPT_AKCEPTACJI.test(t)) && argumenty.some((t) => TRYBY_OPERATORA.has(t))) {
        return { plik: PLIK_AKCEPTACJI, sposob: SPOSOB_AKCEPTACJI }
      }
      if (nazwa === 'cd' && argumenty.length === 1 && potok.length === 1) {
        const cel = (argumenty[0] ?? '').replace(/^\$\{?CLAUDE_PROJECT_DIR\}?(?=\/|$)/, projekt)
        if (!cel.startsWith('$') && !cel.startsWith('~') && cel !== '-') katalog = resolve(katalog, sciezkaSystemu(cel))
        continue
      }
      if (POWLOKA_WINDOWS.test(nazwa)) {
        const w = ocenPowershell(argumenty.join(' '), projekt)
        if (w) return w
      }
      for (const { cel, sposob, drzewo, zrodla } of cele) {
        for (const rel of celeZapisu(cel, zrodla, projekt, katalog)) {
          if (chroniona(rel, projekt, drzewo)) return { plik: rel || '.', sposob }
        }
      }
      const zC = argumenty.findIndex((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a))
      const wnetrze = nazwa === 'eval' ? argumenty.join(' ') : POWLOKI.has(nazwa) && zC !== -1 ? (argumenty[zC + 1] ?? '') : null
      if (wnetrze) {
        const w = ocenKomende(wnetrze, projekt, katalog)
        if (w) return w
      }
      if (kod && ZAPIS_W_KODZIE.test(kod)) {
        const plik = sciezkaWKodzie(kod, projekt, katalog)
        if (plik) return { plik, sposob: `${nazwa} z kodem zapisu` }
      }
    }
  }
  return null
}

/**
 * @param {string} cel @param {string[] | undefined} zrodla @param {string} projekt @param {string} cwd
 * @returns {string[]} pliki w projekcie, ktore zapis zmieni: cel, a gdy cel jest istniejacym katalogiem kopii — cel/<nazwa zrodla>
 */
function celeZapisu(cel, zrodla, projekt, cwd) {
  const rel = wzgledemProjektu(cel, projekt, cwd)
  if (rel === null) return []
  if (!zrodla || !czyKatalog(join(projekt, rel))) return [rel]
  return zrodla.map((z) => (rel === '' ? basename(z) : `${rel}/${basename(z)}`))
}

/** @param {string} p @returns {boolean} */
function czyKatalog(p) {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

// Chronione miejsca w tekscie komendy, niezaleznie od katalogu i zapisu poczatku sciezki; takze katalogi nadrzedne (`.claude`,
// `.claude/scripts`, `.claude/*`), bo `Remove-Item -Recurse .claude` usuwa tez bramki.
const CHRONIONE_W_TEKSCIE = /(?<![\w.-])\.claude(?:\/(?:(?:hooks|workflows|scripts\/bramki|templates\/bramki)(?![\w-])(?:\/[\w.-]+)*|(?:settings(?:\.local)?|akceptacja)\.json|(?:scripts|templates)\/?(?![\w/.-])|\*))?\/?(?![\w/.-])/i

/**
 * Komenda PowerShell albo cmd: skladni nie rozbieramy, wiec blokuje ja samo wymienienie chronionego pliku, takze przy odczycie.
 * @param {string} komenda tresc wywolania narzedzia PowerShell albo argumenty `powershell -c` @param {string} projekt
 * @returns {Trafienie | null}
 */
export function ocenPowershell(komenda, projekt) {
  const tekst = tekstPowershella(komenda)
  const plik = CHRONIONE_W_TEKSCIE.exec(tekst)?.[0]
    ?? tekst.split(/[\s"';|&(){}<>,=@:]+/).find(konfiguracjaBramki)
    ?? plikiAkceptacji(projekt).find((p) => tekst.toLowerCase().includes(p.toLowerCase()))
  return plik ? { plik: plik.replace(/\/$/, ''), sposob: SPOSOB_POWERSHELL } : null
}

/** @param {string} kod @param {string} projekt @param {string} cwd @returns {string | null} chroniona sciezka wymieniona w kodzie */
function sciezkaWKodzie(kod, projekt, cwd) {
  // Druga postac: tekst miedzy para tych samych cudzyslowow, ze spacja w srodku (`C:/Users/Jan Kowalski/…`).
  const teksty = [...kod.matchAll(/["'`]([^"'`\s]+)["'`]/g), ...kod.matchAll(/(?<c>["'`])(.+?)\k<c>/g)].map((m) => m[m.length - 1] ?? '')
  for (const t of teksty) {
    const rel = wzgledemProjektu(t, projekt, cwd)
    if (rel !== null && rel !== '' && chroniona(rel, projekt)) return rel
  }
  return null
}

/**
 * @param {{ tool_name?: unknown, tool_input?: Record<string, unknown>, cwd?: unknown }} wejscie
 * @param {string} projekt
 * @param {NodeJS.ProcessEnv} env
 * @returns {Trafienie | null}
 */
export function ocenWejscie(wejscie, projekt, env) {
  if (env[ZMIENNA_WYLACZENIA] === 'wylaczone') return null
  if (existsSync(join(projekt, ZNACZNIK_SZABLONU))) return null
  const narzedzie = typeof wejscie.tool_name === 'string' ? wejscie.tool_name : ''
  const we = wejscie.tool_input ?? {}
  const cwd = typeof wejscie.cwd === 'string' && wejscie.cwd ? sciezkaSystemu(wejscie.cwd) : projekt
  if (NARZEDZIA_PLIKOW.has(narzedzie)) {
    const sciezka = typeof we.file_path === 'string' ? we.file_path : typeof we.notebook_path === 'string' ? we.notebook_path : ''
    const rel = sciezka ? wzgledemProjektu(sciezka, projekt, cwd) : null
    return rel !== null && rel !== '' && chroniona(rel, projekt) ? { plik: rel, sposob: narzedzie } : null
  }
  if (narzedzie === 'Bash' && typeof we.command === 'string') return ocenKomende(we.command, projekt, cwd)
  if (narzedzie === 'PowerShell' && typeof we.command === 'string') return ocenPowershell(we.command, projekt)
  return null
}

/** @param {Trafienie} t @param {string} [projekt] katalog projektu: z nim komunikat rozpoznaje test akceptacyjny @returns {string} */
export function powod(t, projekt) {
  if (t.sposob === SPOSOB_POWERSHELL) {
    return `Hook blokady-bramek: ${t.plik} należy do plików, które oceniają pracę Claude'a, a komendy PowerShell i cmd hook nie umie ocenić.\n`
      + 'Odczyt i uruchomienie skryptu zrób narzędziem Bash, bez powershell i cmd. Zmianę tego pliku opisz operatorowi.'
  }
  if (t.sposob === SPOSOB_AKCEPTACJI) {
    return 'Hook blokady-bramek: zestaw testów akceptacyjnych zatwierdza i zdejmuje tylko operator, bo to sprawdzian, którym ocenia pracę Claude\'a.\n'
      + 'Operator uruchamia `node .claude/scripts/bramki/akceptacja.mjs zatwierdz` w terminalu projektu. Gdy test akceptacyjny wymaga zmiany, '
      + 'opisz ją operatorowi; agent workflowu zwraca wtedy status blocked z tą prośbą.'
  }
  if (projekt && t.plik !== PLIK_AKCEPTACJI && plikiAkceptacji(projekt).includes(t.plik)) {
    return `Hook blokady-bramek: ${t.plik} to test akceptacyjny zatwierdzony przez operatora (${t.sposob}). Gdy nie przechodzi, naprawiasz implementację. `
      + 'Gdy test jest błędny albo plan się zmienił, opisz to operatorowi: poprawi test i zatwierdzi go ponownie '
      + '(`node .claude/scripts/bramki/akceptacja.mjs zatwierdz` w terminalu projektu). Agent workflowu zwraca wtedy status blocked z pytaniem.'
  }
  return `Hook blokady-bramek: ${t.plik} ocenia pracę Claude'a (hook, ustawienia, workflow, skrypt albo konfiguracja bramki), `
    + `więc w tym projekcie zmienia go tylko operator (${t.sposob}). Zmiana sprawdzianu zamiast kodu dałaby zielony wynik bez naprawy.\n`
    + 'Błąd bramki naprawia się w kodzie. Gdy zmiana tego pliku jest naprawdę potrzebna (np. operator chce nowej reguły), '
    + 'opisz ją operatorowi: zrobi ją sam albo uruchomi Claude Code ze zmienną CLAUDE_BLOKADY_BRAMEK=wylaczone. '
    + 'Agent workflowu zwraca wtedy status blocked z tą prośbą. Obejście inną komendą łamie regułę „Zakres zmian i bramki”.'
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /** @type {Record<string, unknown>} */
  let wejscie = {}
  try {
    wejscie = JSON.parse(readFileSync(0, 'utf8'))
  } catch {
    process.stderr.write('blokady-bramek: nieczytelne wejście hooka — narzędzie przepuszczone\n')
    process.exit(0)
  }
  const projekt = resolve(sciezkaSystemu(process.env.CLAUDE_PROJECT_DIR || (typeof wejscie.cwd === 'string' ? wejscie.cwd : process.cwd())))
  const trafienie = ocenWejscie(/** @type {Parameters<typeof ocenWejscie>[0]} */ (wejscie), projekt, process.env)
  if (trafienie) {
    process.stderr.write(`${powod(trafienie, projekt)}\n`)
    process.exit(KOD_BLOKADY)
  }
}
