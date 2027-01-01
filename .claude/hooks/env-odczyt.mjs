// Odczyt pliku .env* inna droga niz komenda powloki, ktora wypisuje plik — czesc hooka env-wartosci (luka A6 z oceny szablonu
// 1.01.2027: `cat .env` byl zablokowany, a narzedzie Read, `node -e` i `python -c` oddawaly te same hasla):
//   1. narzedzia Read i Grep (Grep tylko z trescia linii; lista plikow i licznik przechodza),
//   2. kod podany interpreterowi w komendzie: `node -e`, `python3 -c`, `perl -ne`, heredoc albo potok na wejscie.
// Kodu nie wykonujemy ani nie rozbieramy skladniowo. Blokada wymaga dwoch rzeczy naraz: kod siega po tresc pliku .env*
// i cos wypisuje. Przechodzi kod, ktory plik tylko zmienia albo sprawdza, czy jest (`existsSync('.env')`), ktory wczytuje go do
// procesu (`--env-file`, dotenv), i komunikat z samego tekstu (`print("gotowe")`).
// Luka (jak w regulach deny Claude Code): skrypt z pliku, ktory sam czyta .env*, przejdzie, bo w komendzie nie ma sciezki.

import { readdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Plik .env* z wartosciami (takze glob `.env*`); wzorce bez wartosci przechodza.
// Bez wielkosci liter: dysk Maca i Windows ich nie rozroznia (`cat .ENV`).
const PLIK_ENV = /(?:^|\/)\.env[\w.*?~-]*$/i
const WZORZEC = /\.(?:example|sample|template|dist)$/i

/** @param {string} t takze sciezka Windows (`C:\\app\\.env`) @returns {boolean} */
export const czyPlikEnv = (t) => PLIK_ENV.test(t.replaceAll('\\', '/')) && !WZORZEC.test(t)

// Nazwy zmiennych srodowiska bez sekretow (sciezki, jezyk, terminal) — `printenv PATH` przechodzi.
export const ZMIENNE_JAWNE = new Set(['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'PWD', 'OLDPWD', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE',
  'TERM', 'HOSTNAME', 'NODE_ENV', 'CLAUDE_PROJECT_DIR', 'CLAUDE_JOB_DIR', 'EDITOR', 'PAGER', 'CI', 'PORT', 'E2E_URL', 'PYTHONPATH',
  'VIRTUAL_ENV', 'NODE_OPTIONS', 'GITHUB_SHA', 'GITHUB_REF'])

// --- Narzedzia Read i Grep ---

/** @param {string} sciezka @param {string} cwd @returns {boolean} plik .env* albo dowiazanie, ktore do niego prowadzi */
function prowadziDoEnv(sciezka, cwd) {
  if (czyPlikEnv(sciezka)) return true
  try {
    return czyPlikEnv(realpathSync(resolve(cwd, sciezka)))
  } catch {
    return false
  }
}

/** @param {string} glob @returns {string[]} globy bez klamer (`{.env,.env.local}`, `*.ts,.env`) i bez wykluczen (`!.env`) */
export function rozwinGlob(glob) {
  /** @type {(g: string) => string[]} */
  const klamry = (g) => {
    const m = /^([^{]*)\{([^{}]*)\}([^]*)$/.exec(g)
    return m ? (m[2] ?? '').split(',').flatMap((w) => klamry(`${m[1]}${w}${m[3]}`)) : [g]
  }
  return klamry(glob).flatMap((g) => g.split(/[\s,]+/)).filter((g) => g && !g.startsWith('!'))
}

// Tyle katalogow najwyzej przegladamy, zanim szeroki glob przejdzie: hook ma limit czasu, a pliki .env* leza plytko.
const MAX_KATALOGOW = 300
const MAX_GLEBOKOSC = 3
const POMIJANE_KATALOGI = new Set(['node_modules', '.git', 'dist', 'build', 'coverage'])

/** @param {string} katalog @param {RegExp} nazwa @returns {boolean} w katalogu albo plytko pod nim jest plik .env* o tej nazwie */
function jestPlikEnv(katalog, nazwa) {
  /** @type {Array<[string, number]>} */
  const kolejka = [[katalog, 0]]
  for (let n = 0; n < kolejka.length && n < MAX_KATALOGOW; n++) {
    const [k, glebokosc] = kolejka[n] ?? ['', 0]
    try {
      for (const e of readdirSync(k, { withFileTypes: true })) {
        if (!e.isDirectory() && czyPlikEnv(e.name) && nazwa.test(e.name)) return true
        if (e.isDirectory() && glebokosc < MAX_GLEBOKOSC && !POMIJANE_KATALOGI.has(e.name)) kolejka.push([join(k, e.name), glebokosc + 1])
      }
    } catch {
      // Katalogu nie ma albo nie da sie go odczytac: Grep tez z niego nic nie odda.
    }
  }
  return false
}

/**
 * Glob narzedzia Grep obejmuje plik .env* z wartosciami. Glob podany wprost znosi .gitignore, wiec `*.local` i `*` trafiaja w
 * istniejacy .env.local; gdy pod stalym poczatkiem globu (`src/**`) takiego pliku nie ma, szeroki glob przechodzi.
 * @param {string} glob @param {string} katalog katalog wyszukiwania @returns {boolean}
 */
export function globObejmujeEnv(glob, katalog) {
  return rozwinGlob(glob).some((g) => {
    if (czyPlikEnv(g)) return true
    const segmenty = g.split('/')
    const ostatni = (segmenty.pop() ?? '').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.')
    const pierwszyZGlobem = segmenty.findIndex((x) => /[*?[]/.test(x))
    return jestPlikEnv(resolve(katalog, ...segmenty.slice(0, pierwszyZGlobem === -1 ? segmenty.length : pierwszyZGlobem).filter(Boolean)), new RegExp(`^${ostatni}$`, 'i'))
  })
}

/**
 * @param {string} narzedzie @param {Record<string, unknown>} we tool_input @param {string} cwd
 * @param {(wzorzec: string) => boolean} wzorzecBezWartosci wzorzec `-o`, ktory nie obejmie wartosci
 * @returns {string | null} plik .env*, ktorego wartosci narzedzie oddaloby do transkryptu
 */
export function odczytNarzedziem(narzedzie, we, cwd, wzorzecBezWartosci) {
  const tekst = (/** @type {string} */ pole) => (typeof we[pole] === 'string' ? /** @type {string} */ (we[pole]) : '')
  if (narzedzie === 'Read') return tekst('file_path') && prowadziDoEnv(tekst('file_path'), cwd) ? tekst('file_path') : null
  // Domyslny tryb Grepa to lista plikow; wartosci oddaje tylko `content`.
  if (narzedzie !== 'Grep' || tekst('output_mode') !== 'content') return null
  if (we['-o'] === true && wzorzecBezWartosci(tekst('pattern'))) return null
  if (tekst('path') && prowadziDoEnv(tekst('path'), cwd)) return tekst('path')
  return tekst('glob') && globObejmujeEnv(tekst('glob'), resolve(cwd, tekst('path'))) ? tekst('glob') : null
}

// --- Kod podany interpreterowi ---

const INTERPRETER = /^(?:node|nodejs|bun|deno|tsx|ts-node|py|python[\d.]*|pypy[\d.]*|perl|ruby|php)(?:\.exe)?$/i
// `npx tsx -e`, `pnpm exec node -e`, `uv run python -c`: interpreter jest jednym z pierwszych argumentow.
const URUCHAMIACZE = new Set(['npx', 'npm', 'pnpm', 'pnpx', 'yarn', 'bunx', 'uv', 'poetry', 'pipenv'])
const Z_WARTOSCIA = new Set(['-r', '--require', '--import', '--loader', '-C', '--conditions', '--env-file', '--env-file-if-exists', '-W', '-X', '--tsconfig'])

/**
 * @typedef {{ jezyk: string, kod: string[], skrypt: boolean, wejscie: boolean, drukuje: boolean, wMiejscu: boolean, pliki: string[] }} Uruchomienie
 *   kod = tresc z flag; skrypt = kod jest w pliku; wejscie = kod idzie ze standardowego wejscia (`python3 -`); drukuje = flaga wypisuje wynik (`node -p`, `perl -pe`);
 *   wMiejscu = wynik wraca do pliku (`perl -i`); pliki = pozostale argumenty
 */

/** @param {string} nazwa @param {string[]} argumenty @returns {Uruchomienie | null} null = komenda nie uruchamia interpretera */
export function uruchomienieKodu(nazwa, argumenty) {
  if (URUCHAMIACZE.has(nazwa)) {
    const i = argumenty.slice(0, 10).findIndex((a) => INTERPRETER.test(a))
    return i === -1 ? null : uruchomienieKodu(argumenty[i] ?? '', argumenty.slice(i + 1))
  }
  if (!INTERPRETER.test(nazwa)) return null
  const jezyk = nazwa.toLowerCase().replace(/\.exe$/, '').replace(/^(?:py|pypy|python)[\d.]*$/, 'python').replace(/^(?:nodejs|bun|tsx|ts-node)$/, 'node')
  /** @type {Uruchomienie} */
  const u = { jezyk, kod: [], skrypt: false, wejscie: false, drukuje: false, wMiejscu: false, pliki: [] }
  for (let i = 0; i < argumenty.length; i++) {
    const t = argumenty[i] ?? ''
    if (jezyk === 'deno' && t === 'eval') {
      while (/^-/.test(argumenty[i + 1] ?? '')) if (/^-(?:p|-print)$/.test(argumenty[++i] ?? '')) u.drukuje = true
      u.kod.push(argumenty[++i] ?? '')
      continue
    }
    if (jezyk === 'node' && /^-(?:e|p|pe|-eval|-print)(?:=|$)/.test(t)) {
      if (/^-(?:p|-print)/.test(t)) u.drukuje = true
      u.kod.push(t.includes('=') ? t.slice(t.indexOf('=') + 1) : (argumenty[++i] ?? ''))
      continue
    }
    if ((jezyk === 'python' && /^-[A-Za-z]*c$/.test(t)) || (jezyk === 'php' && t === '-r')) {
      u.kod.push(argumenty[++i] ?? '')
      continue
    }
    // `-MPOSIX`, `-Ilib`, `-rjson` to modul albo katalog, nie zestaw krotkich flag.
    if ((jezyk === 'perl' || jezyk === 'ruby') && /^-[^-MIr]/.test(t)) {
      if (/^-[A-Za-z0-9]*i/.test(t)) u.wMiejscu = true
      if (/^-[A-Za-z0-9]*p/.test(t)) u.drukuje = true
      if (/^-[A-Za-z0-9]*[eE]$/.test(t)) u.kod.push(argumenty[++i] ?? '')
      continue
    }
    if (!u.kod.length && !u.skrypt && (t === '-' || t === '/dev/stdin')) { u.wejscie = true; continue }
    if (Z_WARTOSCIA.has(t)) { i++; continue }
    if (t.startsWith('-')) {
      if (jezyk === 'python' && t === '-m') u.skrypt = true
      continue
    }
    if (!u.kod.length && !u.skrypt && !u.wejscie) u.skrypt = true
    else u.pliki.push(t)
  }
  return u
}

// Literal ze sciezka pliku .env* w kodzie (`'.env'`, `"apps/web/.env.local"`, `` `.env.${tryb}` ``).
const LITERAL_ENV = /(["'`])((?:[^"'`\n^]{0,300}\/)?\.env[\w.*?~${}-]*)\1/gi
// Kod czyta pliki albo uruchamia programy, ktore je czytaja.
const CZYTA = /\b[rR]ead(?!dir)\w*|\bopen\b|ReadStream|\.text\(|\bfile\(|file_get_contents|parse_ini_file|\bforeach\(|dotenv_values|\bfileinput\b/
const URUCHAMIA = /\b(?:exec\w*|spawn\w*|system|popen|Popen|subprocess|check_output|shell_exec|passthru|qx|capture2e?)\b/
const WYPISUJE = /\bconsole\.\w+|\bprint\w*|\bputs\b|\becho\b|\bsay\b|\bvar_dump\b|\bstd(?:out|err)\b|\bSTD(?:OUT|ERR)\b|\/dev\/(?:std|tty|fd)|writeSync\(\s{0,9}[12]\b|\bos\.write\(|\blogg(?:er|ing)\b|\bwarn\b|\bdie\b|\breadfile\(|\bsys\.exit\(|['"]inherit['"]|\b(?:throw|raise)\b[^;\n]{0,80}[rR]ead/
// Programy uruchomione tak pisza na stdout bez osobnego wypisania.
const WYPISUJE_PROGRAM = /\bsubprocess\.(?:run|call|check_call|Popen)\b|\bsystem\b|\bpassthru\b/
// Wypisanie bez nawiasu (`puts ENV["X"]`, `echo 'ok'`): argumenty do konca instrukcji.
const WYPISANIE_BEZ_NAWIASU = /\b(?:print|puts|echo|say)[ \t]{1,9}([^(;\n][^;\n]*)/g
const WYWOLANIE_WYPISANIA = /\b(?:console\.\w+|print|puts|process\.std(?:out|err)\.write|sys\.std(?:out|err)\.write)[ \t]{0,9}\(/g

// Funkcje, ktorych argument ze sciezka nie oddaje tresci: obecnosc, kopia, zapis, porownanie i zamiana tekstu, wczytanie do procesu.
const BEZ_TRESCI = /^(?:\w*exists?(?:Sync)?|is_?file|\w*[sS]tat(?:Sync)?|access(?:Sync)?|\w*[cC]opy\w*|cp(?:Sync)?|rename\w*|move|unlink\w*|remove|rm(?:Sync)?|append\w*|write\w*|file_put_contents|replace\w*|sub|includes|indexOf|basename|chmod\w*|touch|config|loadEnvFile|load_dotenv)$/
const PRZED_POROWNANIEM = /(?:[!=]==?\s{0,9}|(?<!\bfor\s{1,9}\w{1,40}\s{1,9})\bin\s{0,9}[[({][^\])}]{0,200})$/
const PO_BEZ_TRESCI = /^(?:\s{0,9}(?:,\s{0,9}(?:mode\s{0,9}=\s{0,9})?["'][wax][+bt]{0,2}["']|\)\s{0,9}\.(?:exists|is_file|stat|touch|write_text|unlink|rename)\b|[!=]==?|(?:not\s{1,9})?in\b)|[^\]\n]{0,200}\]\s{0,9}\.(?:includes|indexOf)\()/
// Warunek z nazwa pliku jest bez odczytu tylko wtedy, gdy pliki o tej nazwie pomija.
const POMIJA = /^["'`]\s{0,9}\)\s{0,9}\)?\s{0,9}:?\s{0,9}(?:continue|return(?:\s+false)?\s{0,9}[;\n])/

/** @param {string} kod @param {number} od @returns {string[]} nazwy wywolan, w ktorych argumentach lezy miejsce `od`, od wewnetrznego */
function wywolaniaWokol(kod, od) {
  /** @type {string[]} */
  const nazwy = []
  let zamkniete = 0
  for (let i = od - 1; i >= 0 && i > od - 400; i--) {
    const c = kod[i]
    if (c === ';') break
    if (c === ')') zamkniete++
    else if (c === '(' && zamkniete) zamkniete--
    else if (c === '(') nazwy.push(/([A-Za-z_$][\w$]*)[?!]?\s{0,9}$/.exec(kod.slice(Math.max(0, i - 60), i))?.[1] ?? '')
  }
  return nazwy
}

/** @param {string} kod @returns {string | null} plik .env*, po ktorego tresc kod moze siegnac */
function plikWKodzie(kod) {
  for (const m of kod.matchAll(LITERAL_ENV)) {
    const plik = m[2] ?? ''
    if (!czyPlikEnv(plik.replace(/\$?\{[^}]*\}|[${}]/g, 'x'))) continue
    const koniec = m.index + m[0].length
    const przed = kod.slice(Math.max(0, m.index - 250), m.index)
    const wokol = wywolaniaWokol(kod, m.index)
    const bezTresci = wokol.findIndex((n) => BEZ_TRESCI.test(n))
    const czyta = wokol.findIndex((n) => CZYTA.test(`${n}(`))
    if (bezTresci !== -1 && (czyta === -1 || bezTresci < czyta)) continue
    if (/^(?:starts|ends)_?[wW]ith$/.test(wokol[0] ?? '') && (/(?:!|\bnot )[\w.]{1,60}\(\s{0,9}$/.test(przed) || POMIJA.test(kod.slice(koniec - 1, koniec + 80)))) continue
    if (PRZED_POROWNANIEM.test(przed) || PO_BEZ_TRESCI.test(kod.slice(koniec, koniec + 300))) continue
    return plik
  }
  return /\bdotenv_values\(\s{0,9}\)/.test(kod) ? '.env' : null
}

// --- Co wypisuje wywolanie `print(…)` albo `console.log(…)` ---

const LITERAL = /([fFrRbB]{0,2})(?:"((?:[^"\\\n]|\\[^])*)"|'((?:[^'\\\n]|\\[^])*)')|`((?:[^`\\]|\\[^])*)`/g
const NAWIAS = String.raw`\((?:[^()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*\)`
// Ciag wywolan: `s`, `open(p).read()`, `require("fs").readFileSync(p)`.
const CIAG = String.raw`(?<![\w.])[\w.]+(?:${NAWIAS}[\w.]*){0,4}`
const SEKRET = '__SEKRET__'
const ZMIENNE_JEZYKA = {
  node: String.raw`(?:process\.env|import\.meta\.env|Bun\.env)`,
  deno: String.raw`(?:Deno\.env(?:\.toObject\(\))?|process\.env)`,
  python: String.raw`(?:os\.environ|os\.getenv(?=\()|(?<![\w.])environ)`,
  ruby: String.raw`\bENV\b`,
  perl: String.raw`[$%]ENV\b`,
  php: String.raw`(?:\$_ENV\b|\bgetenv(?=\())`,
}
const KLUCZ = String.raw`(?:\.(?!(?:get|items|values|keys|toObject)\b)(\w+)|(?:\.get)?\s{0,3}[[({]\s{0,3}["']?(\w+)["']?[^\])}\n]{0,80}[\])}])?`

/** @param {string} jezyk @returns {RegExp} odwolanie do zmiennej srodowiska albo calego srodowiska */
const wzorZmiennej = (jezyk) => new RegExp((ZMIENNE_JEZYKA[/** @type {keyof typeof ZMIENNE_JEZYKA} */ (jezyk)] ?? ZMIENNE_JEZYKA.node) + KLUCZ, 'g')

/** @param {string} s @param {number} od miejsce za `(` @returns {number} miejsce zamykajacego `)` albo -1 */
function koniecNawiasu(s, od) {
  let glebokosc = 1
  let cudzyslow = ''
  for (let i = od; i < s.length && i < od + 4000; i++) {
    const c = s[i] ?? ''
    if (c === '\\') { i++; continue }
    if (cudzyslow) { if (c === cudzyslow) cudzyslow = ''; continue }
    if (c === '"' || c === "'" || c === '`') cudzyslow = c
    else if (c === '(') glebokosc++
    else if (c === ')' && !--glebokosc) return i
  }
  return -1
}

/**
 * Upraszcza argumenty wypisania: znikaja napisy, liczniki, warunki i porownania, czyli to, co wartosci nie pokaze.
 * @param {string} argumenty @param {Set<string>} jawne zmienne z nazwa albo sciezka pliku @returns {string}
 */
function uprosc(argumenty, jawne) {
  // Nazwa klucza z linii KLUCZ=WARTOSC.
  let t = argumenty.replace(/(?<![\w.])[\w.]+(?:\.strip\(\))?\.split\(\s?(["'])=\1(?:,\s?\d)?\)\[0\]/g, '0')
  // Napis ze wstawkami (`${x}`, f"{x}") zostawia same wstawki; w nich tez bywaja napisy.
  for (let n = 0; n < 3; n++) {
    t = t.replace(LITERAL, (_, prefiks, a, b, szablon) => {
      const tresc = String(szablon ?? a ?? b ?? '')
      const wstawki = szablon !== undefined ? [...tresc.matchAll(/\$\{([^{}]*)\}/g)] : /f/i.test(prefiks ?? '') ? [...tresc.matchAll(/\{([^{}]*)\}/g)] : []
      return wstawki.length ? `(${wstawki.map((w) => (w[1] ?? '').replace(/(?:![rsa])?(?::[^"'()[\]?]*)?$/, '')).join(',')})` : '""'
    })
  }
  const kroki = /** @type {Array<[RegExp, string]>} */ ([
    [new RegExp(String.raw`\b(?:len|bool|Boolean|Object\.keys|type|typeof)\s?${NAWIAS}`, 'g'), '0'],
    [new RegExp(String.raw`${CIAG}\.(?:count|includes|starts_?with|startsWith|ends_?with|endsWith|test|exists|existsSync|is_file|isfile|keys)${NAWIAS}`, 'g'), '0'],
    [new RegExp(String.raw`${CIAG}(?:\[[^\]]*\])?\??\.(?:length|size)\b`, 'g'), '0'],
    [new RegExp(String.raw`""\s(?:not\s)?in\s${CIAG}`, 'g'), '0'],
    [/!{1,2}[\w.]+/g, '0'],
    [/(?<![\w."])[\w."]+\s?(?:[!=]==?|[<>]=?)\s?[\w."]+/g, '0'],
    [/(?:0|"")\s+if\s[^,]{1,200}?\selse\s+(?:0|"")/g, '0'],
    [/[^,?(]{1,200}\?(?![?.])\s*(?:0|"")\s*:\s*(?:0|"")/g, '0'],
  ])
  for (let n = 0; n < 4; n++) {
    const przed = t
    for (const [wzor, na] of kroki) t = t.replace(wzor, na)
    if (t === przed) break
  }
  return t.replace(/(?<![\w.])[A-Za-z_$][\w$]*(?![\w$(.[])/g, (nazwa) => (jawne.has(nazwa) ? '0' : nazwa))
}

// Nazwy, ktore moga zostac w uproszczonych argumentach, a wartosci nie niosa (`file=sys.stderr`, `sep=""`, `list(0)`).
const NAZWY_OBOJETNE = new Set(['sep', 'end', 'file', 'flush', 'sys', 'stderr', 'stdout', 'list', 'sorted', 'str', 'String', 'JSON', 'stringify',
  'True', 'False', 'None', 'true', 'false', 'null', 'undefined', 'not', 'and', 'or'])
/** @param {string} uproszczone @returns {boolean} */
const bezZmiennych = (uproszczone) => (uproszczone.match(/[A-Za-z_$][\w$]*/g) ?? []).every((n) => NAZWY_OBOJETNE.has(n))

/** @param {string} kod @returns {Set<string>} zmienne, ktore maja tylko napis (sciezka, nazwa klucza), takze z petli po liscie napisow */
function zmienneZNapisem(kod) {
  const napis = String.raw`(?:Path\(\s?)?(?:"[^"\n$]*"|'[^'\n]*')\)?`
  /** @type {Set<string>} */
  const wynik = new Set()
  for (const m of kod.matchAll(new RegExp(String.raw`\b(\w+)\s?=\s?${napis}\s?(?=[;\n,]|$)`, 'g'))) wynik.add(m[1] ?? '')
  for (const m of kod.matchAll(/\bfor\s\(?(?:(?:const|let|var)\s)?(\w+)\s(?:in|of)\s[[(](?:\s?(?:"[^"\n]*"|'[^'\n]*')\s?,?)+[\])]/g)) wynik.add(m[1] ?? '')
  // Zmienna przypisana tez czyms innym nie jest juz sama nazwa.
  for (const m of kod.matchAll(new RegExp(String.raw`\b(\w+)\s?[+]?=(?![=>])\s?(?!${napis}\s?(?:[;\n,]|$))`, 'g'))) wynik.delete(m[1] ?? '')
  return wynik
}

// Nazwa przypisana z wyrazenia, ktore niesie sekret: `u = os.environ["X"]`, `const { X } = process.env`, `const r = dotenv.config()`.
const PRZYPISANIE = String.raw`(?:\{([^{}=]{1,200})\}|\b(\w+))\s?=\s?(?:await\s)?(?:require\(\s?["']dotenv["']\s?\)|dotenv)?\.?`

/**
 * Zmienna srodowiska wypisana wprost — odpowiednik zablokowanego `printenv`.
 * @param {string} kod @param {boolean} drukuje @param {string} jezyk @param {string[]} wypisania argumenty wywolan wypisujacych @param {Set<string>} jawne
 * @returns {string | null}
 */
function zmiennaWKodzie(kod, drukuje, jezyk, wypisania, jawne) {
  const wzor = wzorZmiennej(jezyk)
  const ostatnia = kod.trim().replace(/;$/, '').split(/;|\n/).pop() ?? ''
  /** @type {Map<string, string>} nazwa w kodzie -> zmienna srodowiska */
  const skazone = new Map()
  for (const m of kod.matchAll(new RegExp(`${PRZYPISANIE}(?:(config\\()|${wzor.source}\\s?(?=[;\\n,|?]|$))`, 'g'))) {
    const klucz = m[4] ?? m[5]
    if (klucz && ZMIENNE_JAWNE.has(klucz)) continue
    const nazwy = m[1] ? m[1].split(',').map((n) => n.replace(/^.*:/, '').trim()) : [m[2] ?? '']
    for (const n of nazwy) if (/^\w+$/.test(n) && !ZMIENNE_JAWNE.has(n)) skazone.set(n, m[3] ? '.env' : (klucz ?? (m[1] ? n : 'całe środowisko')))
  }
  const calosc = /\b(?:environ\.(?:items|values)\(|Object\.(?:entries|values)\(\s?process\.env\s?\))/.test(kod)
  for (const argumenty of drukuje ? [...wypisania, ostatnia] : wypisania) {
    /** @type {string[]} */
    const trafienia = []
    const oznaczone = argumenty.replace(wzor, (_, a, b) => {
      const nazwa = a ?? b
      if (nazwa && ZMIENNE_JAWNE.has(nazwa)) return '0'
      trafienia.push(nazwa ?? 'całe środowisko')
      return SEKRET
    }).replace(/(?<![\w.])\w+(?![\w(])/g, (n) => {
      const cel = skazone.get(n)
      if (cel) trafienia.push(cel)
      return cel ? SEKRET : n
    })
    if (calosc && !bezZmiennych(uprosc(argumenty, jawne))) return 'całe środowisko'
    if (!trafienia.length) continue
    // Wynik wlasnej funkcji (`fetch(process.env.URL)`, `new URL(…).host`) to nie wartosc zmiennej; `String(…)` i `.slice(…)` to nadal ona.
    const reszta = uprosc(oznaczone, jawne).replace(new RegExp(String.raw`(?<![\w.])(?!(?:String|str|repr|dict|list|JSON\.stringify|json\.dumps|Object\.(?:entries|values))\()[A-Za-z_][\w.]*(?<!${SEKRET}[\w.]*)${NAWIAS}`, 'g'), '0')
    if (reszta.includes(SEKRET)) return trafienia[0] ?? null
  }
  return null
}

/**
 * @param {string} kod tresc programu
 * @param {{ jezyk: string, drukuje: boolean, plikWejscia: string | null }} jak plikWejscia = plik .env* podany w argumencie albo na wejscie
 * @param {(komenda: string) => string | null} plikZPowloki plik .env*, ktorego wartosci wypisze komenda uruchomiona z kodu
 * @returns {{ plik: string, rodzaj: 'env-plik' | 'zmienne' } | null}
 */
export function ocenKod(kod, { jezyk, drukuje, plikWejscia }, plikZPowloki) {
  if (!plikWejscia && !/env/i.test(kod)) return null
  // Sciezka Windows w literale: `C:\\app\\.env`.
  const tekst = kod.replace(/(?<!\\)\\{1,4}(?=[\w.])(?![nrt]\b)/g, '/')
  const jawne = zmienneZNapisem(tekst)
  /** @type {string[]} */
  const wypisania = []
  let reszta = ''
  let od = 0
  for (const m of tekst.matchAll(WYWOLANIE_WYPISANIA)) {
    if (m.index < od) continue
    const start = m.index + m[0].length
    const koniec = koniecNawiasu(tekst, start)
    if (koniec === -1) continue
    const argumenty = tekst.slice(start, koniec)
    wypisania.push(argumenty)
    reszta += tekst.slice(od, bezZmiennych(uprosc(argumenty, jawne)) ? m.index : koniec + 1)
    od = koniec + 1
  }
  reszta = (reszta + tekst.slice(od)).replace(WYPISANIE_BEZ_NAWIASU, (calosc, /** @type {string} */ argumenty) => {
    wypisania.push(argumenty)
    return bezZmiennych(uprosc(argumenty, jawne)) ? '' : calosc
  })
  const uruchamia = URUCHAMIA.test(tekst)
  if (drukuje || WYPISUJE.test(reszta) || (uruchamia && WYPISUJE_PROGRAM.test(tekst))) {
    if (plikWejscia) return { plik: plikWejscia, rodzaj: 'env-plik' }
    const zPowloki = uruchamia ? komendyWKodzie(kod).map(plikZPowloki).find(Boolean) : null
    if (zPowloki) return { plik: zPowloki, rodzaj: 'env-plik' }
    const ostatnia = tekst.trim().replace(/;$/, '').split(/;|\n/).pop() ?? ''
    // `node -p`: wypisuje tylko ostatnie wyrazenie.
    const wynikBezTresci = drukuje && jezyk === 'node' && !WYPISUJE.test(reszta) && bezZmiennych(uprosc(ostatnia, jawne))
    const plik = CZYTA.test(tekst) && !wynikBezTresci ? plikWKodzie(tekst) : null
    if (plik) return { plik, rodzaj: 'env-plik' }
    // `dotenv.config()` oddaje wczytane wartosci w polu `parsed`.
    if (/dotenv/.test(tekst) && (/\.parsed\b/.test(reszta) || wypisania.some((w) => /\bconfig\(/.test(w)))) return { plik: '.env', rodzaj: 'env-plik' }
  }
  const zmienna = zmiennaWKodzie(tekst, drukuje, jezyk, wypisania, jawne)
  return zmienna ? { plik: zmienna, rodzaj: 'zmienne' } : null
}

/**
 * Komendy uruchamiane z kodu: napis ze spacja (`execSync('cat .env')`) i lista napisow (`['cat', '.env']`, `'cat', ['.env']`).
 * @param {string} kod @returns {string[]}
 */
function komendyWKodzie(kod) {
  const napisy = [...kod.matchAll(LITERAL)].map((m) => m[2] ?? m[3] ?? m[4] ?? '').filter((l) => /\s/.test(l))
  const listy = [...kod.matchAll(/(?:(["'])([^"'\n]{1,200})\1\s?,\s?)?\[([^[\]]{1,2000})\]/g)].map((m) => {
    const elementy = [...(m[3] ?? '').matchAll(/(["'])([^"'\n]*)\1/g)].map((e) => e[2] ?? '')
    return [...(m[2] ? [m[2]] : []), ...elementy].map((e) => (/[^\w./=-]/.test(e) ? `'${e}'` : e)).join(' ')
  })
  return [...napisy, ...listy]
}
