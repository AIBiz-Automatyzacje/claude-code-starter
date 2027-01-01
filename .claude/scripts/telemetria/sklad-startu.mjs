#!/usr/bin/env node
// Skład kontekstu na starcie sesji (znalezisko 71): z czego składa się pierwsze zapytanie głównej sesji i czyje to jest.
// Pusta sesja vibersi urosła od 65 tys. tokenów (09.10) do 121 tys. (19.12), a bez tego podziału nie widać, co ją powiększa:
// aplikacja, konektory i pluginy czy szablon z projektem.
//
// Użycie (w katalogu projektu): node .claude/scripts/telemetria/sklad-startu.mjs [<plik.jsonl albo początek id sesji>] [--json]
// Bez argumentu bierze ostatnio zapisaną sesję projektu, czyli zwykle tę, w której polecenie uruchomiono.
//
// Znaki są zmierzone: `api-request-shape` (instrukcja systemowa i definicje narzędzi) i `rendered` załączników (reszta).
// Skille i agenci z `~/.claude/` użytkownika liczą się do aplikacji: lista w zapisie sesji nie podaje, skąd pochodzą.
// Suma tokenów pochodzi z `usage` pierwszej odpowiedzi; podział na składniki to szacunek z liczby znaków, skalowany do tej sumy.

import { closeSync, existsSync, openSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { NADWYZKA_CTX_STARTU, czystyStartProjektu } from './raport-sekcje.mjs'
import { KATALOG_PROJEKTOW, katalogRepo } from './zrodla.mjs'

/** @typedef {'aplikacja' | 'konektory i pluginy' | 'szablon i projekt' | 'wiadomość'} Czyje */
/** @typedef {{ nazwa: string, czyje: Czyje, n: number, znaki: number, tokeny: number }} Pozycja */
/** @typedef {{ sesja: string, start: string, wersja: string, wejscie: string, cwd: string | null, skill: string | null, tokeny: number, pelny: boolean, pozycje: Pozycja[] }} Sklad */

// Tekst polski ma ok. 2 znaki na token, angielski i JSON ok. 3,7 (pomiar z planu znaleziska 71). Skille i agenci mieszają oba
// języki wiersz po wierszu, więc język rozpoznajemy dla wiersza, nie dla całej listy.
const ZNAKI_NA_TOKEN = { polski: 2, reszta: 3.7 }
const UDZIAL_POLSKICH_LITER = 0.01
const RE_POLSKIE = /[ąćęłńóśźż]/gi
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/
const APLIKACJA = 'aplikacja'
const PODLACZONE = 'konektory i pluginy'
const PROJEKT = 'szablon i projekt'
const WIADOMOSC = 'wiadomość'
// Start mieści się w pierwszych kilkuset KB zapisu; reszta pliku to praca sesji (bywa kilkadziesiąt MB).
const POCZATEK_B = 2 * 1024 * 1024
// Tyle wcześniejszych sesji projektu przeglądamy w poszukiwaniu czystych startów do porównania.
const ILE_SESJI_WSTECZ = 40

/** @param {unknown} x @returns {Record<string, unknown>} */
const obiekt = (x) => (x !== null && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x)) : {})
/** @param {unknown} x @returns {unknown[]} */
const lista = (x) => (Array.isArray(x) ? x : [])
/** @param {unknown} x @returns {number} */
const liczba = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)

/** @param {unknown} tresc tekst albo tablica bloków @returns {string} */
function tekst(tresc) {
  if (typeof tresc === 'string') return tresc
  return lista(tresc).map((b) => (typeof b === 'string' ? b : tekst(obiekt(b).text ?? obiekt(b).content ?? ''))).join('\n')
}

/** @param {string} t @returns {number} */
export function szacunekTokenow(t) {
  return t.split('\n').reduce((suma, wiersz) => {
    const polski = (wiersz.match(RE_POLSKIE)?.length ?? 0) > wiersz.length * UDZIAL_POLSKICH_LITER
    return suma + wiersz.length / (polski ? ZNAKI_NA_TOKEN.polski : ZNAKI_NA_TOKEN.reszta)
  }, 0)
}

/** Serwer narzędzia `mcp__<serwer>__<narzędzie>`; null = narzędzie wbudowane. @param {string} nazwa */
const serwer = (nazwa) => /^mcp__(.+?)__/.exec(nazwa)?.[1] ?? null
/**
 * Konektory claude.ai aplikacja podaje sesji pod identyfikatorem (UUID), a terminal jako `claude_ai_<nazwa>`; pluginy mają przedrostek.
 * Pozostałe serwery to narzędzia samej aplikacji albo serwery z ustawień użytkownika — w zapisie sesji nie da się ich rozróżnić.
 * @param {string | null} s
 */
const czyPodlaczony = (s) => s !== null && (RE_UUID.test(s) || /^(plugin[_:]|claude[_.]ai[_ ])/.test(s))

/**
 * @param {Array<Record<string, unknown>>} wpisy transkrypt głównej sesji
 * @param {(rodzaj: 'skill' | 'agent', nazwa: string) => boolean} czyZProjektu czy plik skilla albo agenta leży w `.claude/` projektu
 * @returns {Sklad | null} null = sesja bez odpowiedzi modelu
 */
export function skladStartu(wpisy, czyZProjektu) {
  const ile = wpisy.findIndex((w) => w.type === 'assistant' && kontekst(w) > 0)
  if (ile < 0) return null
  const poczatek = wpisy.slice(0, ile)
  const pierwsza = obiekt(wpisy[ile])
  /** @type {Map<string, Pozycja>} */
  const pozycje = new Map()
  /** @param {string} nazwa @param {Czyje} czyje @param {string} t @param {number} [n] */
  const dodaj = (nazwa, czyje, t, n = 1) => {
    if (!t) return
    const p = pozycje.get(`${nazwa}|${czyje}`) ?? { nazwa, czyje, n: 0, znaki: 0, tokeny: 0 }
    pozycje.set(`${nazwa}|${czyje}`, { ...p, n: p.n + n, znaki: p.znaki + t.length, tokeny: p.tokeny + szacunekTokenow(t) })
  }
  const shape = poczatek.filter((w) => w.type === 'api-request-shape').map((w) => obiekt(w.shape)).at(-1)
  if (shape) {
    dodaj('instrukcja systemowa', APLIKACJA, tekst(shape.system))
    for (const n of lista(shape.tools).map(obiekt)) dodaj('definicje narzędzi', czyPodlaczony(serwer(String(n.name))) ? PODLACZONE : APLIKACJA, JSON.stringify(n))
  }
  let skill = null
  for (const w of poczatek) {
    if (w.type === 'attachment') dodajZalacznik(obiekt(w.attachment), tekst(w.rendered), dodaj, czyZProjektu)
    if (w.type !== 'user') continue
    const t = tekst(obiekt(w.message).content)
    const tresc = /^Base directory for this skill: .*[\\/]([\w-]+)\s/.exec(t)
    if (tresc) skill = tresc[1] ?? null
    if (tresc) dodaj(`treść skilla ${skill}`, czyZProjektu('skill', String(skill)) ? PROJEKT : PODLACZONE, t)
    else dodaj('wiadomość operatora', WIADOMOSC, t)
  }
  const tokeny = kontekst(pierwsza)
  const suma = [...pozycje.values()].reduce((s, p) => s + p.tokeny, 0)
  return {
    sesja: String(pierwsza.sessionId ?? ''), start: String(pierwsza.timestamp ?? ''), wersja: String(pierwsza.version ?? ''), wejscie: String(pierwsza.entrypoint ?? ''),
    cwd: typeof pierwsza.cwd === 'string' ? pierwsza.cwd : null, skill, tokeny, pelny: shape !== undefined,
    // Bez `api-request-shape` (starsze wersje Claude Code) skalowanie rozdzieliłoby instrukcję i narzędzia na resztę składników.
    pozycje: [...pozycje.values()].map((p) => ({ ...p, tokeny: Math.round(shape && suma ? (p.tokeny * tokeny) / suma : p.tokeny) })).sort((a, b) => b.tokeny - a.tokeny),
  }
}

/** @param {Record<string, unknown>} w wpis odpowiedzi @returns {number} tokeny wejścia */
function kontekst(w) {
  const u = obiekt(obiekt(w.message).usage)
  return liczba(u.input_tokens) + liczba(u.cache_creation_input_tokens) + liczba(u.cache_read_input_tokens)
}

/**
 * Załącznik startu: listy nazw rozdzielone na właścicieli, pozostałe w całości.
 * @param {Record<string, unknown>} a @param {string} tresc tekst wysłany do modelu; pusty = załącznik tylko w zapisie sesji
 * @param {(nazwa: string, czyje: Czyje, t: string, n?: number) => void} dodaj
 * @param {(rodzaj: 'skill' | 'agent', nazwa: string) => boolean} czyZProjektu
 */
function dodajZalacznik(a, tresc, dodaj, czyZProjektu) {
  if (!tresc) return
  if (a.type === 'deferred_tools_delta') {
    for (const n of lista(a.addedNames).map(String)) dodaj('nazwy narzędzi na żądanie', czyPodlaczony(serwer(n)) ? PODLACZONE : APLIKACJA, `${n}\n`)
  } else if (a.type === 'mcp_instructions_delta') {
    lista(a.addedBlocks).forEach((b, i) => dodaj('instrukcje serwerów', czyPodlaczony(String(lista(a.addedNames)[i])) ? PODLACZONE : APLIKACJA, tekst(b)))
  } else if (a.type === 'skill_listing' || a.type === 'agent_listing_delta') {
    const rodzaj = a.type === 'skill_listing' ? 'skill' : 'agent'
    // Wpis listy zaczyna się od `- nazwa: opis` i bywa wielowierszowy; nazwa z pluginu ma postać `plugin:skill`.
    for (const wpis of tresc.split(/\n(?=- )/)) {
      const nazwa = /^- ((?:[\w-]+:)?[\w-]+)/.exec(wpis)?.[1]
      const czyje = !nazwa ? APLIKACJA : nazwa.includes(':') ? PODLACZONE : czyZProjektu(rodzaj, nazwa) ? PROJEKT : APLIKACJA
      dodaj(rodzaj === 'skill' ? 'lista skilli' : 'lista agentów', czyje, `${wpis}\n`)
    }
  } else if (a.type === 'instructions') {
    dodaj('CLAUDE.md, reguły i pamięć', PROJEKT, tresc)
  } else {
    dodaj('pozostałe dopiski aplikacji', APLIKACJA, tresc)
  }
}

/** @param {string} plik @returns {Array<Record<string, unknown>>} wpisy z początku zapisu; ostatnia, ucięta linia odpada */
function czytajPoczatek(plik) {
  const bufor = Buffer.alloc(Math.min(POCZATEK_B, statSync(plik).size))
  const fd = openSync(plik, 'r')
  const n = readSync(fd, bufor, 0, bufor.length, 0)
  closeSync(fd)
  return bufor.subarray(0, n).toString('utf8').split('\n').flatMap((linia) => {
    try {
      return [obiekt(JSON.parse(linia))]
    } catch {
      return []
    }
  })
}

/**
 * Mediana startów wcześniejszych sesji projektu z tego samego programu: aplikacja dokłada do sesji kilkadziesiąt tysięcy tokenów
 * więcej niż terminal, więc mieszanie ich fałszuje porównanie. Próg i wybór tego samego skilla — jak w raporcie telemetrii.
 * @param {string} transkrypt @param {Sklad} s @returns {number | null}
 */
export function zwyklyStart(transkrypt, s) {
  const katalog = dirname(transkrypt)
  const starty = readdirSync(katalog).filter((n) => n.endsWith('.jsonl') && n !== basename(transkrypt))
    .map((n) => ({ plik: join(katalog, n), ms: statSync(join(katalog, n)).mtimeMs })).sort((a, b) => b.ms - a.ms).slice(0, ILE_SESJI_WSTECZ)
    .flatMap(({ plik }) => skladStartu(czytajPoczatek(plik), () => false) ?? [])
    .filter((x) => x.wejscie === s.wejscie && x.start < s.start)
  return czystyStartProjektu(starty.map((x) => ({ projekt: katalog, skill: x.skill, start: x.start, ctx_start: x.tokeny, czysty_start: true })), { projekt: katalog, skill: s.skill, start: s.start })
}

/** @param {number} x */
const tys = (x) => `${(x / 1000).toFixed(1).replace('.', ',')} tys.`

/** @param {Sklad} s @param {number | null} czysty mediana startów wcześniejszych sesji projektu @returns {string} */
export function opisSkladu(s, czysty) {
  const out = [`Start sesji ${s.sesja.slice(0, 8)} (${s.start.slice(0, 16)}, Claude Code ${s.wersja}${s.skill ? `, /${s.skill}` : ''}): ${tys(s.tokeny)} tokenów`]
  if (!s.pelny) out.push('Zapis bez instrukcji systemowej i definicji narzędzi (starsza wersja Claude Code): składniki poniżej to tylko część startu.')
  out.push('', `${'Składnik'.padEnd(34)} ${'Czyje'.padEnd(20)} ${'Sztuk'.padStart(6)} ${'Znaki'.padStart(9)} ${'Tokeny (szac.)'.padStart(15)}`)
  for (const p of s.pozycje) out.push(`${p.nazwa.padEnd(34)} ${p.czyje.padEnd(20)} ${String(p.n).padStart(6)} ${String(p.znaki).padStart(9)} ${tys(p.tokeny).padStart(15)}`)
  out.push('', 'Podział:')
  const razem = s.pozycje.reduce((x, p) => x + p.tokeny, 0)
  for (const [czyje, l] of [...Map.groupBy(s.pozycje, (p) => p.czyje)].map(([c, l]) => /** @type {const} */ ([c, l.reduce((x, p) => x + p.tokeny, 0)])).sort((a, b) => b[1] - a[1])) {
    out.push(`  ${czyje.padEnd(20)} ${tys(l).padStart(11)} (${Math.round((l / (razem || 1)) * 100)}%)`)
  }
  if (czysty === null) out.push('', 'Brak wcześniejszych sesji tego projektu, więc nie ma z czym porównać.')
  else if (s.tokeny > czysty + NADWYZKA_CTX_STARTU) out.push('', `UWAGA: start o ${tys(s.tokeny - czysty)} wyższy niż zwykle (mediana ostatnich startów w tym projekcie: ${tys(czysty)}).`)
  else out.push('', `Start w normie (mediana ostatnich startów w tym projekcie: ${tys(czysty)}, uwaga od +${tys(NADWYZKA_CTX_STARTU)}).`)
  return out.join('\n')
}

/**
 * @param {string} projekty katalog transkryptów @param {string} cwd @param {string | undefined} wskazanie plik albo początek id sesji
 * @returns {string | null}
 */
function znajdzTranskrypt(projekty, cwd, wskazanie) {
  if (wskazanie && existsSync(wskazanie)) return wskazanie
  const katalogi = wskazanie ? (existsSync(projekty) ? readdirSync(projekty).map((n) => join(projekty, n)) : []) : [join(projekty, realpathSync(cwd).replace(/[^a-zA-Z0-9]/g, '-'))]
  const pliki = katalogi.filter((k) => existsSync(k) && statSync(k).isDirectory()).flatMap((k) => readdirSync(k).filter((n) => n.endsWith('.jsonl') && n.startsWith(wskazanie ?? '')).map((n) => join(k, n)))
  return pliki.map((p) => ({ p, ms: statSync(p).mtimeMs })).sort((a, b) => b.ms - a.ms)[0]?.p ?? null
}

/** @param {string[]} argv @returns {number} kod wyjścia */
function main(argv) {
  const { values: op, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: { projekty: { type: 'string', default: KATALOG_PROJEKTOW }, json: { type: 'boolean', default: false } },
  })
  const transkrypt = znajdzTranskrypt(op.projekty, process.cwd(), positionals[0])
  if (!transkrypt) {
    process.stderr.write(`Nie ma zapisu sesji ${positionals[0] ?? `dla katalogu ${process.cwd()}`} w ${op.projekty}\n`)
    return 1
  }
  const wpisy = czytajPoczatek(transkrypt)
  const cwd = wpisy.map((w) => w.cwd).find((c) => typeof c === 'string')
  const repo = katalogRepo(typeof cwd === 'string' ? cwd : null)
  const sklad = skladStartu(wpisy, (rodzaj, nazwa) => repo !== null && (rodzaj === 'agent'
    ? existsSync(join(repo, '.claude', 'agents', `${nazwa}.md`))
    : existsSync(join(repo, '.claude', 'skills', nazwa)) || existsSync(join(repo, '.claude', 'workflows', `${nazwa}.js`))))
  if (!sklad) {
    process.stderr.write(`Sesja ${basename(transkrypt)} nie ma jeszcze odpowiedzi modelu\n`)
    return 1
  }
  const czysty = zwyklyStart(transkrypt, sklad)
  process.stdout.write(op.json ? `${JSON.stringify({ ...sklad, czysty })}\n` : `${opisSkladu(sklad, czysty)}\n`)
  return 0
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2))
}
