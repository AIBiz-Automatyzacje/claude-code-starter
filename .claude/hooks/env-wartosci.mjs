#!/usr/bin/env node
// Hook PreToolUse (Bash, Monitor, PowerShell, Read, Grep): blokuje komende, ktora wypisalaby wartosci z plikow .env* do transkryptu (P20 A10). Sesje vibersi
// wypisaly tak hasla bazy i konta testowego (etap 2, `grep -n "E2E_" .env.e2e`) i adres konta testowego (etap 3,
// `grep '^E2E_TEST_EMAIL=' .env.e2e | cut -d= -f2`). Wartosc w transkrypcie zostaje w nim na zawsze, a agenci workflowu
// czytaja .env* tymi samymi komendami co sesja.
//
// Dozwolone: nazwy kluczy (`grep -oE '^[A-Z0-9_]+='`, `sed 's/=.*//'`, `cut -d= -f1`), liczniki i obecnosc (`grep -c`,
// `grep -q`, `grep -l`), wynik przepuszczony przez taki filtr w potoku, wartosc wczytana do zmiennej bez wypisania
// (`set -a; . .env.e2e`, `T=$(grep … | cut -d= -f2-)`, `--env-file`), pliki wzorcowe (.env.example, .env.e2e.example).
// P22 E1: te same zasady dla komend, ktore wypisuja sekrety bez pliku .env*: `--show-sensitive` (CLI Coolify — runbook
// live-10-demo kazal `--show-sensitive | grep`, haslo bazy trafilo na stdout agenta), `printenv` i gole `env` (wartosci
// zmiennych srodowiska) oraz xtrace (`set -x`, `bash -x`: powloka wypisuje rozwiniete komendy z wartosciami zmiennych).
// Dozwolone jak przy plikach: wynik do zmiennej (`U=$(coolify … --show-sensitive | jq -r .url)`), filtr bez wartosci
// w potoku (`| jq -r 'keys[]'`, `| cut -d= -f1`), przekierowanie do pliku.
// PowerShell: skladni nie rozbieramy, wiec komenda, ktora wymienia plik .env* albo wypisuje wszystkie zmienne, jest zablokowana ze
// wskazaniem narzedzia Bash. To samo dotyczy `powershell -c` i `cmd /c` wywolanych z Basha. Samo narzedzie PowerShell szablon
// wylacza w settings.json; hook jest na wypadek, gdy ktos je wlaczy.
// A6: narzedzia Read i Grep oraz kod podany interpreterowi (`node -e`, `python3 -c`, heredoc) ocenia env-odczyt.mjs. Monitor
// uruchamia komende powloki jak Bash.
// Kod wyjscia 2 = blokada z powodem na stderr (Claude Code przekazuje go modelowi); nieczytelne wejscie = przepuszczenie.

import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { czyPlikEnv, ocenKod, odczytNarzedziem, rozwinGlob, uruchomienieKodu, ZMIENNE_JAWNE } from './env-odczyt.mjs'

const KOD_BLOKADY = 2
// Komendy, ktore wypisuja tresc czytanego pliku (calosc albo wybrane linie).
const CZYTAJACE = new Set(['cat', 'bat', 'less', 'more', 'head', 'tail', 'tac', 'nl', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'sed',
  'awk', 'gawk', 'cut', 'sort', 'uniq', 'strings', 'xxd', 'od', 'hexdump', 'diff', 'comm', 'paste', 'column', 'jq', 'yq', 'rev',
  'fold', 'base64', 'tr'])
// Komendy, ktorych argumentem bywa `$(…)` z wartoscia wypisywana wprost.
const WYPISUJACE = new Set(['echo', 'printf', 'print', 'cat', 'tee', 'logger'])
const POWLOKI = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh'])
const GREP = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag'])
const ZNACZNIK_HEREDOCA = /^__HEREDOC_(\d+)__$/
const OPERATORY = new Set(['|', '||', '&&', ';', '&', '\n', '(', ')'])

/** @typedef {'env-plik' | 'narzedzie' | 'show-sensitive' | 'zmienne' | 'xtrace' | 'powershell'} Rodzaj */
/** @typedef {{ blokada: false } | { blokada: true, plik: string, komenda: string, rodzaj: Rodzaj }} Ocena */
/** @typedef {{ nazwa: string, argumenty: string[], surowe: string[], plikiWe: string[], doPliku: boolean, stderrDoPliku: boolean, tee: boolean }} Komenda */

// Cel przekierowania, ktory trafia do transkryptu jak stdout (stderr, deskryptory, process substitution).
const TERMINAL = /^(?:\/dev\/(?:stdout|stderr|tty|fd\/\d+)|\/proc\/self\/fd\/\d+|\()$/
// Slowa powloki i opakowania przed wlasciwa komenda; `null` = bez opcji, inaczej opcje z argumentem.
const OPAKOWANIA = new Map([['then', ''], ['do', ''], ['else', ''], ['elif', ''], ['if', ''], ['while', ''], ['until', ''], ['{', ''],
  ['!', ''], ['command', ''], ['nohup', ''], ['time', ''], ['exec', ''], ['nice', 'n'], ['sudo', 'ugCDhprT'], ['env', 'uCS'],
  ['xargs', 'IEdLnPs'], ['timeout', 'sk'], ['stdbuf', '']])
// Opcje z argumentem per komenda (`grep -A 2 KLUCZ .env`, `sed -f skrypt`, `awk -F =`).
const OPCJE_Z_ARGUMENTEM = { grep: 'efmABCdD', egrep: 'efmABCdD', fgrep: 'efmABCdD', rg: 'efmABCtgM', ag: 'fmABCG', sed: 'efl',
  awk: 'Ffv', gawk: 'Ffv', cut: 'dfcb', head: 'nc', tail: 'nc' }

/** @param {string} komenda @returns {string} komenda bez tresci heredoc (cialo to dane programu, nie komendy powloki) */
export function bezHeredoc(komenda) {
  return komenda.replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, (m) => m.slice(0, m.indexOf('\n')))
}

const HEREDOC = /<<-?\s*(?:\\|(['"]?))([A-Za-z_][\w.-]*)\1([^\n]*)\n([\s\S]*?)\n[ \t]*\2[ \t]*(?=\n|$)/g

/**
 * Zamienia heredoc na wejscie z pliku-znacznika (`python3 - <<EOF` → `python3 - < __HEREDOC_0__`), zeby ocenic cialo, gdy jest
 * kodem interpretera albo powloki.
 * @param {string} komenda @param {string[]} ciala dopisywane ciala heredocow @returns {string}
 */
function heredocNaWejscie(komenda, ciala) {
  // Znacznik w samym ciele (tekst o tym hooku) nie moze wskazac z powrotem na cialo.
  return komenda.replace(HEREDOC, (_, _cudzyslow, _znacznik, resztaLinii, cialo) => ` < __HEREDOC_${ciala.push(cialo.replaceAll('__HEREDOC_', '__heredoc_')) - 1}__${resztaLinii}`)
}

/**
 * Wycina `$(…)` i `…` (poza apostrofami; apostrof w cudzyslowie to zwykly znak) i zamienia je na znacznik `__PODSTAWIENIE_n__`.
 * @param {string} s
 * @returns {{ zewnetrzna: string, podstawienia: string[] }}
 */
export function wytnijPodstawienia(s) {
  /** @type {string[]} */
  const podstawienia = []
  let wynik = ''
  let apostrof = false
  let cudzyslow = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '\\' && !apostrof) { wynik += c + (s[i + 1] ?? ''); i++; continue }
    if (c === "'" && !cudzyslow) apostrof = !apostrof
    if (c === '"' && !apostrof) cudzyslow = !cudzyslow
    const start = !apostrof && ((c === '$' && s[i + 1] === '(' && s[i + 2] !== '(') || c === '`')
    if (!start) { wynik += c; continue }
    let glebokosc = 1
    let j = c === '`' ? i + 1 : i + 2
    const poczatek = j
    for (; j < s.length && glebokosc; j++) {
      if (c === '`') { if (s[j] === '`') glebokosc = 0 } else if (s[j] === '(') glebokosc++
      else if (s[j] === ')') glebokosc--
    }
    podstawienia.push(s.slice(poczatek, j - 1))
    wynik += ` __PODSTAWIENIE_${podstawienia.length - 1}__ `
    i = j - 1
  }
  return { zewnetrzna: wynik, podstawienia }
}

const OPERATOR = /^(?:\d*>&\d+|\d*>[>|]?|&>>?|<|\|\||&&|[|;&()\n])$/

/**
 * Tokeny powloki: slowa (cudzyslowy zdjete), operatory i przekierowania (`>`, `>>`, `>|`, `<`, `2>`, `2>&1`).
 * @param {string} s
 * @returns {{ tokeny: string[], reszta: string }} reszta = tekst, ktorego tokenizer nie przeczytal (niedomkniety cudzyslow)
 */
export function tokeny(s) {
  /** @type {string[]} */
  const wynik = []
  // Odstep bez nowej linii: nowa linia rozdziela komendy jak `;`; `\` + nowa linia to kontynuacja.
  const tekst = s.replace(/\\\r?\n/g, ' ')
  const re = /[ \t\r]*(\d*>&\d+|\d*>[>|]?|&>>?|<|\|\||&&|[|;&()\n]|(?:[^\s|;&()<>'"\\]|\\.|'[^']*'|"(?:[^"\\]|\\.)*")+)/gy
  let m
  let koniec = 0
  while (re.lastIndex < tekst.length && (m = re.exec(tekst))) {
    koniec = re.lastIndex
    const t = m[1] ?? ''
    wynik.push(OPERATOR.test(t) ? t : t.replace(/'([^']*)'|"((?:[^"\\]|\\.)*)"|\\(.)/g, (_, a, b, c) => a ?? (b === undefined ? c : b.replace(/\\([$`"\\])/g, '$1'))))
  }
  return { tokeny: wynik, reszta: tekst.slice(koniec).trim() }
}

/** @param {string[]} t @returns {string[][][]} komendy (lista potokow, potok = lista komend) */
export function potoki(t) {
  /** @type {string[][][]} */
  const wynik = [[[]]]
  for (const tok of t) {
    const potok = wynik[wynik.length - 1]
    if (tok === '|') potok.push([])
    else if (OPERATORY.has(tok)) wynik.push([[]])
    else potok[potok.length - 1].push(tok)
  }
  return wynik.map((p) => p.filter((k) => k.length)).filter((p) => p.length)
}

/** @param {string[]} argumenty @returns {string[]} argumenty bez przypisan, slow powloki i opakowan (`sudo -u x`, `env -i`) */
function bezOpakowan(argumenty) {
  const a = [...argumenty]
  for (;;) {
    if (a.length && /^[A-Za-z_]\w*=/.test(a[0])) { a.shift(); continue }
    const opakowanie = (a[0] ?? '').replace(/^.*\//, '')
    const zArgumentem = OPAKOWANIA.get(opakowanie)
    if (zArgumentem === undefined) return a
    a.shift()
    while (a.length && /^-/.test(a[0])) {
      const flaga = a.shift() ?? ''
      // `env -S 'node x.mjs'`: argument -S to komenda z argumentami, nie opcja.
      if (opakowanie === 'env' && flaga === '-S') { a.unshift(...(a.shift() ?? '').split(/\s+/).filter(Boolean)); break }
      if (/^-[A-Za-z]$/.test(flaga) && zArgumentem.includes(flaga[1])) a.shift()
    }
    // `timeout 5 cmd`: pierwszy argument pozycyjny to czas.
    if (opakowanie === 'timeout' && /^\d/.test(a[0] ?? '')) a.shift()
  }
}

/** @param {string[]} k @returns {Komenda} */
export function rozbierz(k) {
  /** @type {string[]} */
  const argumenty = []
  /** @type {string[]} */
  const plikiWe = []
  let doPliku = false
  let stderrDoPliku = false
  for (let i = 0; i < k.length; i++) {
    const t = k[i]
    if (t === '<') { if (k[i + 1]) plikiWe.push(k[++i]); continue }
    if (/^(?:\d*|&)>[>|]?$/.test(t)) {
      const cel = k[++i] ?? ''
      if (!/^\d/.test(t) || t.startsWith('1')) doPliku = doPliku || !TERMINAL.test(cel)
      if (t.startsWith('2') || t.startsWith('&')) stderrDoPliku = stderrDoPliku || !TERMINAL.test(cel)
      continue
    }
    if (/^\d*>&\d+$/.test(t)) continue
    argumenty.push(t)
  }
  const wlasciwe = bezOpakowan(argumenty)
  // Gole `env` (bez komendy po przypisaniach i opcjach) wypisuje cale srodowisko — to komenda, nie opakowanie.
  const goleEnv = !wlasciwe.length && argumenty.some((a) => a.replace(/^.*\//, '') === 'env')
  const nazwa = goleEnv ? 'env' : (wlasciwe.shift() ?? '').replace(/^.*\//, '')
  return { nazwa, argumenty: wlasciwe, surowe: argumenty, plikiWe, doPliku, stderrDoPliku, tee: nazwa === 'tee' && wlasciwe.some((a) => TERMINAL.test(a)) }
}

/**
 * @param {string} nazwa komenda (opcje z argumentem z OPCJE_Z_ARGUMENTEM)
 * @param {string[]} a
 * @returns {{ flagi: Map<string, string>, pozycyjne: string[], wzorce: string[], globy: string[] }} wzorce = `-e`; flaga `-f` = skrypt
 *   z pliku; globy = `--include`, `--glob`, `-g`
 */
function opcje(nazwa, a) {
  const zArgumentem = OPCJE_Z_ARGUMENTEM[/** @type {keyof typeof OPCJE_Z_ARGUMENTEM} */ (nazwa)] ?? ''
  /** @type {Map<string, string>} */
  const flagi = new Map()
  /** @type {string[]} */
  const pozycyjne = []
  /** @type {string[]} */
  const wzorce = []
  /** @type {string[]} */
  const globy = []
  for (let i = 0; i < a.length; i++) {
    const t = a[i]
    if (/^--(?:regexp|expression)$/.test(t)) { wzorce.push(a[++i] ?? ''); continue }
    if (/^--(?:regexp|expression)=/.test(t)) { wzorce.push(t.slice(t.indexOf('=') + 1)); continue }
    if (/^--(?:include|i?glob)(?:=|$)/.test(t)) { globy.push(t.includes('=') ? t.slice(t.indexOf('=') + 1) : (a[++i] ?? '')); continue }
    if (/^--/.test(t)) { flagi.set(t.replace(/=.*$/, ''), t.includes('=') ? t.slice(t.indexOf('=') + 1) : ''); continue }
    if (!/^-[A-Za-z]/.test(t)) { pozycyjne.push(t); continue }
    for (let j = 1; j < t.length; j++) {
      const f = t[j]
      if (!zArgumentem.includes(f)) { flagi.set(`-${f}`, ''); continue }
      const wartosc = t.slice(j + 1) || (a[++i] ?? '')
      if (f === 'e') wzorce.push(wartosc)
      else if (f === 'g') globy.push(wartosc)
      else flagi.set(`-${f}`, wartosc)
      break
    }
  }
  return { flagi, pozycyjne, wzorce, globy }
}

/** @param {string} p @returns {boolean} wzorzec grep -o, ktory nie obejmie wartosci po `=` (najwyzej kilka znakow, np. host) */
function wzorzecBezWartosci(p) {
  const i = p.indexOf('=')
  // Bez `=`: tez powtarzana klasa ze znakami adresu z haslem albo base64 (`[a-zA-Z0-9:@_-]*`, `[A-Za-z0-9+/=]+`) obejmuje wartosc;
  // nazwy kluczy (`^[A-Z0-9_]+`) i host (`https://[a-z]*\.supabase\.co`) przechodza.
  if (i === -1) return !/(?:^|[^\\])\.|\[\^|\[\[:(?:graph|print|alnum|punct):\]\]|\\[SWw]|\[[^\]]*[:@/%+=][^\]]*\][*+]/.test(p)
  return !/(?:^|[^\\])[*+]|\{\d*,\d*\}|\{\d{2,}\}/.test(p.slice(i + 1))
}

// Podstawienie usuwajace wartosc kazdej linii: lewa strona to `=.*` z prefiksem pustym, `^` albo klasa nazwy klucza, prawa bez `&`.
const PREFIKS_KLUCZA = String.raw`\^?(?:\\?\(?\[[A-Za-z0-9_-]+\][*+]\\?\)?)?`
const PODSTAWIENIE = new RegExp(String.raw`^s(.)(${PREFIKS_KLUCZA})=\.\*\$?\1([^]*?)\1[gp]*$`)

/** @param {string} skrypt @returns {boolean} skrypt sed z podstawieniem usuwajacym wartosci; usuwanie linii (`/^#/d`) tylko obok niego */
function sedBezWartosci(skrypt) {
  const polecenia = skrypt.split(/[;\n]/).map((s) => s.trim()).filter(Boolean)
  const podstawienie = (/** @type {string} */ s) => {
    const m = PODSTAWIENIE.exec(s)
    return Boolean(m && !(m[3] ?? '').includes('&') && !(m[3] ?? '').includes(m[1] ?? '/'))
  }
  return polecenia.some(podstawienie) && polecenia.every((s) => podstawienie(s) || /^\/[^/]*\/d$/.test(s) || /^\d+d$/.test(s))
}

/**
 * Komenda z potoku nie wypisuje wartosci: liczy, sprawdza obecnosc, zostawia nazwy kluczy albo ucina wartosc.
 * @param {Komenda} k
 * @param {boolean} zPliku true = komenda sama czyta plik .env (inaczej filtr na wyjsciu poprzedniej komendy)
 * @returns {boolean}
 */
function bezWartosci(k, zPliku) {
  const { flagi, pozycyjne, wzorce } = opcje(k.nazwa, k.argumenty)
  if (GREP.has(k.nazwa)) {
    if (['-c', '-l', '-L', '-q', '--count', '--files-with-matches', '--files-without-match', '--quiet', '--files'].some((f) => flagi.has(f))) return true
    if (flagi.has('-f')) return false
    const wzorzec = wzorce[0] ?? pozycyjne[0] ?? ''
    return (flagi.has('-o') || flagi.has('--only-matching')) && wzorzecBezWartosci(wzorzec)
  }
  if (k.nazwa === 'sed') {
    if (flagi.has('-i') && zPliku) return true
    if (flagi.has('-f')) return false
    const skrypty = wzorce.length ? wzorce : pozycyjne.slice(0, 1)
    return skrypty.length > 0 && skrypty.every(sedBezWartosci)
  }
  const separator = flagi.get('-d') ?? flagi.get('-F')
  if (k.nazwa === 'cut') return separator === '=' && flagi.get('-f') === '1'
  if (k.nazwa === 'awk' || k.nazwa === 'gawk') {
    return separator === '=' && !flagi.has('-f') && /^(?:!?\/[^/]*\/)?\s*\{\s*print \$1;?\s*\}$/.test(pozycyjne[0] ?? '')
  }
  if (k.nazwa === 'perl') {
    const u = uruchomienieKodu(k.nazwa, k.argumenty)
    return Boolean(u?.drukuje && u.kod.length && u.kod.every(sedBezWartosci))
  }
  // jq z sama lista kluczy albo licznikiem (wynik `--show-sensitive --format json` bez wartosci): `keys[]`, `.[].key`, `map(.key)`.
  if (k.nazwa === 'jq') return !zPliku && pozycyjne.length === 1 && FILTR_JQ_BEZ_WARTOSCI.test(pozycyjne[0] ?? '')
  // Skrot (shasum, md5) zamiast wartosci — porownanie bez wypisania.
  return ['wc', 'true', 'test', '[', 'shasum', 'sha1sum', 'sha256sum', 'md5', 'md5sum'].includes(k.nazwa) && !zPliku
}

const FILTR_JQ_BEZ_WARTOSCI = /^\s*(?:\.(?:\[\d*\])?\s*\|\s*)?(?:keys(?:_unsorted)?(?:\[\])?|length|type|\.\[\]\.key|map\(\.key\))\s*$/

/**
 * Filtr, ktory nie wypisze wartosci z tabeli albo JSON-a `--show-sensitive`: licznik, obecnosc, klucze jq. Filtry linii
 * KLUCZ=WARTOSC (`cut -d=`, sed z podstawieniem `=` do konca linii, `awk -F=`) przepuszczaja linie tabeli bez `=` w calosci.
 * @param {Komenda} k @returns {boolean}
 */
function maskaTabeli(k) {
  const { flagi } = opcje(k.nazwa, k.argumenty)
  if (GREP.has(k.nazwa)) {
    // grep -o z wzorcem nazwy klucza: zakonczonym `=` (`^[A-Z_]+=`) albo z samych wielkich liter (`\bVITE_[A-Z_]+`).
    const { wzorce, pozycyjne } = opcje(k.nazwa, k.argumenty)
    const wzorzec = wzorce[0] ?? pozycyjne[0] ?? ''
    const nazwa = /=\$?$/.test(wzorzec) || !/a-z|0-9|\\[wdSW]/.test(wzorzec)
    return ['-c', '-l', '-L', '-q', '--count', '--quiet'].some((f) => flagi.has(f)) || (flagi.has('-o') && nazwa && bezWartosci(k, false))
  }
  return k.nazwa === 'wc' || (k.nazwa === 'jq' && bezWartosci(k, false))
}

/** @param {Komenda} k @returns {Rodzaj | null} komenda sama wypisuje sekrety (bez pliku .env*) */
function zrodloSekretow(k) {
  // Flaga CLI (Coolify, krotko `-s`), nie tekst: w wzorcu grep, liscie petli for albo argumencie echo nic nie wypisuje.
  const tekstowe = CZYTAJACE.has(k.nazwa) || WYPISUJACE.has(k.nazwa) || ['for', 'case', 'test', '[', 'git'].includes(k.nazwa)
  const flaga = (/** @type {string} */ a) => a === '--show-sensitive' || a.startsWith('--show-sensitive=') || (k.nazwa === 'coolify' && a === '-s')
  if (!tekstowe && k.argumenty.some(flaga)) return 'show-sensitive'
  if (k.nazwa === 'env') return 'zmienne'
  const nazwy = k.argumenty.filter((a) => !a.startsWith('-'))
  if (k.nazwa === 'printenv') return nazwy.length && nazwy.every((n) => ZMIENNE_JAWNE.has(n)) ? null : 'zmienne'
  // `export`, `export -p`, `declare -x`, `declare -p KLUCZ`, `typeset -x`, gole `set` — wypisuja zmienne z wartosciami.
  if (k.nazwa === 'export') return nazwy.length ? null : 'zmienne'
  if (k.nazwa === 'declare' || k.nazwa === 'typeset') {
    return nazwy.some((n) => n.includes('=')) || k.argumenty.some((a) => /^-[a-z]*f/.test(a)) ? null : 'zmienne'
  }
  if (k.nazwa === 'set') return k.argumenty.length ? null : 'zmienne'
  // `docker inspect … .Config.Env` — zmienne kontenera.
  if (k.nazwa === 'docker' && k.argumenty[0] === 'inspect' && k.argumenty.some((a) => a.includes('.Config.Env'))) return 'zmienne'
  return null
}

/**
 * Komenda uruchamiana gdzie indziej, ktorej wynik wraca na stdout: `ssh host <komenda>`, `docker|podman exec <kontener>
 * <komenda>`, `docker compose exec <usluga> <komenda>`, `kubectl exec … -- <komenda>`.
 * @param {Komenda} k @returns {string | null}
 */
function komendaZdalna(k) {
  const a = k.argumenty
  /** @param {number} od @param {string} zArgumentem @returns {string | null} reszta po pierwszym argumencie pozycyjnym (cel) */
  const poCelu = (od, zArgumentem) => {
    for (let i = od; i < a.length; i++) {
      const t = a[i] ?? ''
      if (['--env', '--user', '--workdir', '--env-file', '--index'].includes(t)) { i++; continue }
      if (t.startsWith('-')) { if (/^-[A-Za-z]$/.test(t) && zArgumentem.includes(t[1] ?? '')) i++; continue }
      return zlozona(a.slice(i + 1)) || null
    }
    return null
  }
  // ssh skleja argumenty spacja i oddaje powloce; docker i kubectl przekazuja je osobno, wiec cudzyslowy wracaja. Heredoc idzie dalej.
  const zlozona = (/** @type {string[]} */ reszta) => [
    ...reszta.map((x) => (k.nazwa === 'ssh' || /^[\w./:=@%+-]+$/.test(x) ? x : `'${x.replaceAll("'", "'\\''")}'`)),
    ...(reszta.length ? k.plikiWe.filter((p) => ZNACZNIK_HEREDOCA.test(p)).map((p) => `< ${p}`) : []),
  ].join(' ')
  if (k.nazwa === 'ssh') return poCelu(0, 'bcDEeFIiJLlmOopQRSWw')
  if ((k.nazwa === 'docker' || k.nazwa === 'podman') && a[0] === 'exec') return poCelu(1, 'euw')
  if (k.nazwa === 'docker' && a[0] === 'compose' && a[1] === 'exec') return poCelu(2, 'euw')
  if (k.nazwa === 'docker-compose' && a[0] === 'exec') return poCelu(1, 'euw')
  if (k.nazwa === 'kubectl' && a[0] === 'exec' && a.includes('--')) return zlozona(a.slice(a.indexOf('--') + 1)) || null
  return null
}

/** @param {Komenda} k @returns {boolean} komenda wlacza xtrace (`set -x`, `set -eux`, `set -o xtrace`, `bash -x skrypt`) */
function wlaczaXtrace(k) {
  const krotkie = (/** @type {string} */ a) => /^-[A-Za-z]*x[A-Za-z]*$/.test(a)
  const xtrace = (/** @type {string[]} */ flagi) => flagi.some((a, i) => krotkie(a) || (/^-[A-Za-z]*o$/.test(a) && flagi[i + 1] === 'xtrace'))
  if (k.nazwa === 'set') return xtrace(k.argumenty)
  if (POWLOKI.has(k.nazwa)) {
    // Opcje powloki tylko przed skryptem (`bash skrypt.sh -x` to argument skryptu); xtrace ze stderr w pliku nie trafia do transkryptu.
    const skrypt = k.argumenty.findIndex((a, i) => !a.startsWith('-') && !a.startsWith('+') && !/^-[A-Za-z]*o$/.test(k.argumenty[i - 1] ?? ''))
    return !k.stderrDoPliku && xtrace(skrypt === -1 ? k.argumenty : k.argumenty.slice(0, skrypt))
  }
  return false
}

/**
 * Wynik komendy `i` z potoku trafia do transkryptu: bez filtra bez wartosci dalej w potoku i bez przekierowania do pliku;
 * `tee` na terminal przed filtrem tez wypisuje.
 * @param {Komenda[]} komendy @param {number} i @param {boolean} [tabela] wynik to tabela albo JSON (`--show-sensitive`)
 * @returns {boolean}
 */
function wypiszeWynik(komendy, i, tabela = false) {
  const dalej = komendy.slice(i + 1)
  const maska = dalej.findIndex((d) => (tabela ? maskaTabeli(d) : bezWartosci(d, false)))
  const przedMaska = maska === -1 ? dalej : dalej.slice(0, maska)
  if (przedMaska.some((d) => d.tee)) return true
  return maska === -1 && ![komendy[i], ...dalej].some((d) => d?.doPliku)
}

/** @param {Komenda} k @returns {string[]} pliki czytane przez komende (argumenty pozycyjne poza wzorcem i skryptem, wejscie `<`) */
function plikiKomendy(k) {
  const { flagi, pozycyjne, wzorce, globy } = opcje(k.nazwa, k.argumenty)
  const pierwszyToWzorzec = (GREP.has(k.nazwa) || ['sed', 'awk', 'gawk', 'jq'].includes(k.nazwa)) && !wzorce.length && !flagi.has('-f')
  // `grep -r --include='.env*' KLUCZ .`, `rg -g '.env*' KLUCZ`: glob wskazuje plik tak samo jak argument.
  return [...(pierwszyToWzorzec ? pozycyjne.slice(1) : pozycyjne), ...k.plikiWe, ...globy.flatMap(rozwinGlob)]
}

/**
 * Zmienne przypisane z podstawienia, ktore czyta sekret bez pliku (`U=$(… --show-sensitive …)`, `U=$(printenv KLUCZ)`):
 * podstawienie wypisane wprost zostaloby zablokowane.
 * @param {Komenda} k @param {string[]} podstawienia @param {string[]} ciala @returns {Array<[string, Ocena & { blokada: true }]>}
 */
function zmienneZSekretem(k, podstawienia, ciala) {
  /** @type {Array<[string, Ocena & { blokada: true }]>} */
  const wynik = []
  for (const [i, a] of k.surowe.entries()) {
    const nazwa = /^([A-Za-z_]\w*)=$/.exec(a)?.[1]
    const znacznik = /^__PODSTAWIENIE_(\d+)__$/.exec(k.surowe[i + 1] ?? '')
    if (!nazwa || !znacznik) continue
    const ocena = ocenKomende(podstawienia[Number(znacznik[1])] ?? '', true, ciala)
    // Tylko sekrety bez pliku: wartosc z .env* w zmiennej (`T=$(grep … .env | cut -d= -f2-)`) to dozwolony wzorzec od P20.
    if (ocena.blokada && ocena.rodzaj !== 'env-plik') wynik.push([nazwa, ocena])
  }
  return wynik
}

/** @param {Komenda} k @param {Map<string, string>} sciezki @returns {Komenda} komenda ze zmienna zastapiona plikiem .env* */
function podstawSciezki(k, sciezki) {
  if (!sciezki.size) return k
  const podstaw = (/** @type {string} */ a) => a.replace(/\$(?:\{(\w+)\}|(\w+))$/, (calosc, x, y) => sciezki.get(x ?? y) ?? calosc)
  return { ...k, argumenty: k.argumenty.map(podstaw), plikiWe: k.plikiWe.map(podstaw) }
}

/** @param {Komenda[]} komendy @param {Map<string, string>} sciezki dopisywane zmienne */
function zapamietajSciezki(komendy, sciezki) {
  const k = komendy[0]
  if (komendy.length !== 1 || !k) return
  if (k.nazwa === 'for' && k.argumenty[1] === 'in') {
    const plik = k.argumenty.slice(2).find(czyPlikEnv)
    if (plik) sciezki.set(k.argumenty[0] ?? '', plik)
    else sciezki.delete(k.argumenty[0] ?? '')
  }
  // Samo przypisanie: `E=.env.e2e`, `export E=.env.e2e`.
  if (k.nazwa && k.nazwa !== 'export') return
  for (const a of k.surowe) {
    const m = /^(\w+)=(.*)$/.exec(a)
    if (m && czyPlikEnv(m[2] ?? '')) sciezki.set(m[1] ?? '', m[2] ?? '')
    else if (m) sciezki.delete(m[1] ?? '')
  }
}

/** @param {Komenda} k @param {string[]} ciala @returns {string[]} ciala heredocow podanych komendzie na wejscie */
const heredocyKomendy = (k, ciala) => k.plikiWe.flatMap((p) => ciala[Number(ZNACZNIK_HEREDOCA.exec(p)?.[1] ?? -1)] ?? [])

/**
 * Heredoc wykonany przez powloke: `bash <<EOF`, `bash -s <<EOF`, `ssh host <<EOF`. Ze skryptem albo `-c` heredoc to dane, a nie kod.
 * @param {Komenda} k @param {string | null} kod komenda z `-c` albo uruchamiana zdalnie @param {string[]} ciala @returns {string[]}
 */
function wejsciePowloki(k, kod, ciala) {
  const powloka = POWLOKI.has(k.nazwa) && (k.argumenty.includes('-s') || k.argumenty.every((a) => a.startsWith('-')))
  return !kod && (powloka || k.nazwa === 'ssh') ? heredocyKomendy(k, ciala).map((c) => c.replace(/^[ \t]*#.*$/gm, '')) : []
}

/**
 * Interpreter z kodem w komendzie (`node -e`, `python3 - <<EOF`, `echo '…' | node`), ktory wypisze wartosci z .env* albo zmienne.
 * @param {Komenda[]} komendy potok @param {number} i @param {string[]} ciala @param {string[]} podstawienia
 * @returns {{ plik: string, rodzaj: Rodzaj } | null}
 */
function ocenInterpreter(komendy, i, ciala, podstawienia) {
  const k = komendy[i]
  const u = k ? uruchomienieKodu(k.nazwa, k.argumenty) : null
  if (!k || !u || u.wMiejscu || bezWartosci(k, true)) return null
  const poprzednia = komendy[i - 1]
  // `python3 -c "$(cat <<'EOF' … EOF)"`: kodem jest cialo heredoca.
  const kody = u.kod.map((kod) => kod.replace(/__PODSTAWIENIE_(\d+)__/g, (znacznik, n) => {
    const heredoc = /^\s*cat\s*<\s*__HEREDOC_(\d+)__\s*$/.exec(podstawienia[Number(n)] ?? '')
    return heredoc ? (ciala[Number(heredoc[1])] ?? '') : znacznik
  }))
  if (!kody.length && !u.skrypt) {
    // Program na wejsciu: heredoc, `<<<` albo tekst z poprzedniej komendy potoku.
    kody.push(...heredocyKomendy(k, ciala), ...k.plikiWe)
    if (poprzednia && WYPISUJACE.has(poprzednia.nazwa)) kody.push(poprzednia.argumenty.join(' '), ...heredocyKomendy(poprzednia, ciala))
  }
  const plikWejscia = kody.length ? ([...u.pliki, ...k.plikiWe].find(czyPlikEnv) ?? null) : null
  const plikZPowloki = (/** @type {string} */ komenda) => {
    // Zdanie z apostrofem (`Don't commit .env`) to nie komenda.
    if (tokeny(komenda).reszta) return null
    const ocena = ocenKomende(komenda)
    return ocena.blokada && (ocena.rodzaj === 'env-plik' || /^\s*(?:env|printenv)\b/.test(komenda)) ? ocena.plik : null
  }
  for (const kod of kody) {
    const trafienie = ocenKod(kod, { jezyk: u.jezyk, drukuje: u.drukuje, plikWejscia }, plikZPowloki)
    if (trafienie) return trafienie
  }
  return null
}

/**
 * @param {string} komenda tresc wywolania narzedzia Bash
 * @param {boolean} [wypisuje] komenda jest argumentem komendy wypisujacej (`echo $(…)`)
 * @param {string[]} [ciala] ciala heredocow calej komendy (znacznik w podstawieniu wskazuje te sama liste)
 * @returns {Ocena}
 */
export function ocenKomende(komenda, wypisuje = true, ciala = []) {
  const { zewnetrzna, podstawienia } = wytnijPodstawienia(heredocNaWejscie(komenda, ciala))
  const { tokeny: t, reszta } = tokeny(zewnetrzna)
  // Tekst, ktorego tokenizer nie przeczytal (niedomkniety cudzyslow), z odwolaniem do .env = blokada zamiast cichego konca.
  const nieprzeczytany = /(?:^|[\s/'"])\.env/.exec(reszta)
  if (wypisuje && nieprzeczytany) return { blokada: true, plik: '.env*', komenda: reszta.slice(0, 80), rodzaj: 'env-plik' }
  /** @type {Map<string, Ocena & { blokada: true }>} zmienne z sekretem przypisane wczesniej w tej komendzie */
  const skazone = new Map()
  /** @type {Map<string, string>} zmienne powloki ze sciezka pliku .env* (`E=.env.e2e; grep X $E`, `for f in .env*; do cat "$f"`) */
  const sciezki = new Map()
  for (const potok of potoki(t)) {
    const komendy = potok.map(rozbierz).map((k) => podstawSciezki(k, sciezki))
    zapamietajSciezki(komendy, sciezki)
    for (const [i, k] of komendy.entries()) {
      // `U=$(… sekret …); echo "$U"` — wartosc wraca do transkryptu w drugim kroku (pelna wartosc: $U, ${U}; ${#U} to dlugosc).
      const wypisanaZmienna = WYPISUJACE.has(k.nazwa) && [...skazone.keys()].find((n) => k.argumenty.some((a) => new RegExp(`\\$(?:${n}\\b|\\{${n}\\})`).test(a)))
      if (wypisuje && wypisanaZmienna && wypiszeWynik(komendy, i)) return skazone.get(wypisanaZmienna) ?? { blokada: false }
      for (const [nazwa, ocena] of zmienneZSekretem(k, podstawienia, ciala)) skazone.set(nazwa, ocena)
      // Podstawienie w przypisaniu (`T=$(…)`) nie wypisuje wyniku, ale jego xtrace idzie na stderr — oceniane bez wypisania.
      for (const a of k.surowe) {
        const wypisujeWynik = wypisuje && WYPISUJACE.has(k.nazwa) && k.argumenty.includes(a)
        for (const m of a.matchAll(/__PODSTAWIENIE_(\d+)__/g)) {
          const wnetrze = ocenKomende(podstawienia[Number(m[1])] ?? '', wypisujeWynik, ciala)
          if (wnetrze.blokada) return wnetrze
        }
      }
      // `bash -c`, `bash -lc`, `sh -ec`, `eval`, `ssh host …`, `docker exec …` — kod oceniany jak komenda lokalna.
      const zC = k.argumenty.findIndex((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a))
      const kod = k.nazwa === 'eval' ? k.argumenty.join(' ')
        : POWLOKI.has(k.nazwa) && zC !== -1 ? (k.argumenty[zC + 1] ?? '') : komendaZdalna(k)
      for (const tekstPowloki of [kod, ...wejsciePowloki(k, kod, ciala)]) {
        const wnetrze = tekstPowloki ? ocenKomende(tekstPowloki, wypisuje, ciala) : null
        if (wnetrze?.blokada) return wnetrze
      }
      if (wypisuje && POWLOKA_WINDOWS.test(k.nazwa)) {
        const wWindows = ocenPowershell(k.argumenty.join(' '))
        if (wWindows.blokada) return wWindows
      }
      const tekst = [k.nazwa, ...k.argumenty].join(' ')
      if (wlaczaXtrace(k)) return { blokada: true, plik: k.nazwa, komenda: tekst, rodzaj: 'xtrace' }
      if (!wypisuje) continue
      const zrodlo = zrodloSekretow(k)
      if (zrodlo && wypiszeWynik(komendy, i, zrodlo === 'show-sensitive')) return { blokada: true, plik: zrodlo === 'show-sensitive' ? '--show-sensitive' : k.nazwa, komenda: tekst, rodzaj: zrodlo }
      const zKodu = ocenInterpreter(komendy, i, ciala, podstawienia)
      if (zKodu && wypiszeWynik(komendy, i)) return { blokada: true, ...zKodu, komenda: tekst.slice(0, 200) }
      if (!CZYTAJACE.has(k.nazwa)) continue
      const plik = plikiKomendy(k).find(czyPlikEnv)
      if (!plik || bezWartosci(k, true)) continue
      if (wypiszeWynik(komendy, i)) return { blokada: true, plik, komenda: tekst, rodzaj: 'env-plik' }
    }
  }
  return { blokada: false }
}

// Powloki Windows wywolane z Basha: ich skladni nie rozbieramy, komende ocenia `ocenPowershell`.
export const POWLOKA_WINDOWS = /^(?:powershell|pwsh|cmd)(?:\.exe)?$/i

/** @param {string} komenda @returns {string} komenda PowerShell albo cmd z `/` w sciezkach i bez znaku ucieczki PowerShella */
export const tekstPowershella = (komenda) => komenda.replaceAll('`', '').replaceAll('\\', '/')

/**
 * Komenda PowerShell albo cmd: skladni nie rozbieramy, wiec blokuje ja samo wymienienie pliku .env* albo zmiennej srodowiska spoza
 * listy jawnych (przypisanie `$env:CI = "1"` przechodzi). Falszywa blokada kosztuje jedno powtorzenie narzedziem Bash.
 * @param {string} komenda tresc wywolania narzedzia PowerShell albo argumenty `powershell -c` @returns {Ocena}
 */
export function ocenPowershell(komenda) {
  const tekst = tekstPowershella(komenda)
  const plik = tekst.split(/[\s"';|&(){}<>,=@:]+/).find(czyPlikEnv)
  const zmienna = [...tekst.matchAll(/(?<![\w/.-])env:\/?([\w*?]*)(?:\}?\s*=(?!=))?/gi)].find((m) => !m[0].endsWith('=') && !ZMIENNE_JAWNE.has((m[1] ?? '').toUpperCase()))?.[0]
  const wszystkie = /GetEnvironmentVariables?\b|(?:^|\s)\/{1,2}c\s+"?set(?=["\s]|$)|--show-sensitive\b/i.exec(tekst)?.[0].trim()
  const cel = plik ?? zmienna ?? wszystkie
  if (cel) return { blokada: true, plik: cel, komenda: komenda.slice(0, 80), rodzaj: 'powershell' }
  // Komendy wspolne z Bashem (`printenv`, `bash -c "env"`).
  return ocenKomende(komenda)
}

/**
 * @param {unknown} wejscie JSON z PreToolUse @returns {Ocena}
 */
export function ocenWejscie(wejscie) {
  const w = /** @type {{ tool_name?: unknown, tool_input?: Record<string, unknown> | null, cwd?: unknown } | null} */ (wejscie)
  const narzedzie = typeof w?.tool_name === 'string' ? w.tool_name : ''
  const we = w?.tool_input ?? {}
  const plik = odczytNarzedziem(narzedzie, we, typeof w?.cwd === 'string' ? w.cwd : process.cwd(), wzorzecBezWartosci)
  if (plik) return { blokada: true, plik, komenda: narzedzie, rodzaj: 'narzedzie' }
  if (typeof we.command !== 'string') return { blokada: false }
  return narzedzie === 'PowerShell' ? ocenPowershell(we.command) : ocenKomende(we.command)
}

/** @param {Ocena & { blokada: true }} ocena @returns {string} powod blokady z bezpieczna alternatywa */
export function powodOceny(ocena) {
  if (ocena.rodzaj === 'show-sensitive') {
    return 'Hook env-wartosci: --show-sensitive wypisałoby sekrety do transkryptu (zostają w nim na zawsze).\n'
      + 'Wartość do komendy bez wypisania: U=$(coolify app env list <uuid> --format json --show-sensitive | jq -r \'.[] | select(.key=="KLUCZ") | .value\'). '
      + "Nazwy: coolify app env list <uuid> --format json | jq -r '.[].key' (bez --show-sensitive CLI maskuje wartości)."
  }
  if (ocena.rodzaj === 'zmienne') {
    const zrodlo = /^(?:printenv|env|export|declare|typeset|set|docker)$/.test(ocena.plik) ? ocena.plik : `wypisanie zmiennej (${ocena.plik})`
    return `Hook env-wartosci: ${zrodlo} wypisałoby wartości zmiennych środowiska (także sekrety) do transkryptu.\n`
      + "Nazwy: env | grep -oE '^[A-Za-z_][A-Za-z0-9_]*='. Obecność: [ -n \"$KLUCZ\" ] && echo ustawiona. Wartość do komendy: używaj \"$KLUCZ\" bez wypisania."
  }
  if (ocena.rodzaj === 'xtrace') {
    return 'Hook env-wartosci: xtrace (set -x, bash -x) wypisuje rozwinięte komendy z wartościami zmiennych, także wczytanych z .env*.\n'
      + 'Diagnostyka bez xtrace: echo z nazwą kroku i kodem wyjścia ($?), wartości zmiennych tylko jako obecność ([ -n "$KLUCZ" ]).'
  }
  if (ocena.rodzaj === 'powershell') {
    return `Hook env-wartosci: komenda PowerShell albo cmd używa ${ocena.plik}, a hook nie umie ocenić, czy nie wypisze sekretów do transkryptu.\n`
      + 'Zrób to narzędziem Bash, bez powershell i cmd: tam nazwy kluczy, obecność i wartość do zmiennej przechodzą.'
  }
  if (ocena.rodzaj === 'narzedzie') {
    return `Hook env-wartosci: ${ocena.komenda} wczytałby wartości z ${ocena.plik} do transkryptu (sekrety zostają w nim na zawsze).\n`
      + `${alternatywy(ocena.plik)}\nWyszukiwanie w kodzie: Grep z węższym glob (np. *.ts) albo bez output_mode content. Nie czytaj tego pliku inną drogą.`
  }
  return powodBlokady(ocena.plik)
}

/** @param {string} plik @returns {string} zadania na pliku .env* bez wypisania wartosci, narzedziem Bash */
function alternatywy(plik) {
  // Glob, wstawka z kodu (`.env.${tryb}`) albo sam koniec sciezki (`base + '/.env'`) nie sa nazwa pliku do komendy.
  const nazwa = /[*?{}$!]/.test(plik) || /^\/\.env/.test(plik) ? '.env' : plik
  const p = /[^\w./~:-]/.test(nazwa) ? `"${nazwa}"` : nazwa
  const zrodlo = nazwa.includes('/') || nazwa.includes('\\') ? p : `./${nazwa}`
  return `Nazwy kluczy: grep -oE '^[A-Z0-9_]+=' ${p}. Obecność wartości: grep -c '^KLUCZ=.' ${p}.\n`
    + `Wartość do komendy albo skryptu bez wypisania: set -a; . ${zrodlo}; set +a — albo T=$(grep '^KLUCZ=' ${p} | cut -d= -f2-).\n`
    + `Zmiana wartości bez odczytu: perl -i -pe 's|^KLUCZ=.*|KLUCZ=nowa|' ${p}. Dopisanie: printf 'KLUCZ=%s\\n' wartość >> ${p}. `
    + "Skrypt, który zmienia plik, wypisuje tylko stały tekst, np. print('ok')."
}

/** @param {string} plik @returns {string} */
export function powodBlokady(plik) {
  return `Hook env-wartosci: ta komenda wypisałaby wartości z ${plik} do transkryptu (sekrety zostają w nim na zawsze).\n${alternatywy(plik)}`
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /** @type {unknown} */
  let wejscie = null
  try {
    wejscie = JSON.parse(readFileSync(0, 'utf8'))
  } catch {
    process.stderr.write('env-wartosci: nieczytelne wejście hooka — narzędzie przepuszczone\n')
    process.exit(0)
  }
  /** @type {Ocena} */
  let ocena = { blokada: false }
  try {
    ocena = ocenWejscie(wejscie)
  } catch {
    // Komenda, ktorej nie da sie ocenic (np. tysiace zagniezdzen): bez `.env` przechodzi, z nim nie.
    if (/\.env/i.test(JSON.stringify(wejscie))) ocena = { blokada: true, plik: '.env', komenda: '', rodzaj: 'env-plik' }
  }
  if (ocena.blokada) {
    process.stderr.write(`${powodOceny(ocena)}\n`)
    process.exit(KOD_BLOKADY)
  }
}
