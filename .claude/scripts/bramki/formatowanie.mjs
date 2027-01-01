#!/usr/bin/env node
// Formatowanie plikow zadania skryptem `format:check` projektu. CI projektu sprawdza format przed testami, a zadna bramka autopilota
// tego nie robila: po zielonym autopilocie PR stawal na kilku plikach, w tym na dokumentach zadania (Exam Platform, 27.12.2026).
//
// - Bramka fazy (bramki.mjs): porazka tylko za pliki zmienione w fazie. Dokumenty (docs/) pomija: zmiana ukladu planu w trakcie runu
//   zmienia jego odcisk i zatrzymuje nastepny run, a plik stanu formatuje agent, ktory go zapisal (--plik-stanu).
//   Z --popraw-format skrypt bramek sam formatuje pliki fazy, zanim cokolwiek sprawdzi: pusta linia nie jest powodem STOP-u (Exam Platform).
// - Naprawa (ten plik jako skrypt): formatuje pliki zadania razem z dokumentami i robi z nich osobny commit
//   `style(<zadanie>): formatowanie`. Wola ja archiwizacja zadania i start /dev-pr.
//
// Uzycie (z katalogu projektu albo z --projekt <katalog>):
//   formatowanie.mjs --zadanie <nazwa> [--baza <commit>]   baza domyslnie merge-base z galezia glowna
//   formatowanie.mjs --zadanie <nazwa> --sprawdz           sama lista, bez zmian (czesc PR, w ktorej dodatkowy commit przeszkadza)
//   formatowanie.mjs --pliki <a,b>   formatuje podane pliki bez commita (np. plan i testy przed zatwierdzeniem przez operatora)
//   formatowanie.mjs --plik-stanu <sciezka>   uklada .autopilot-state.json formaterem projektu; zawsze kod 0, tresc bez zmian
// Wynik: JSON { status, commit, sformatowane, zostalo: [{ plik, powod }], zastane, powod? }.
//   status: ok (nic do zrobienia) | poprawione | zostalo (pliki do recznej naprawy) | pominieta (projekt bez format:check) | blad
//   zastane = niesformatowane pliki spoza zadania; skrypt ich nie zmienia, ale CI projektu tez je zglosi.
// Kod wyjscia: 0 = ok, poprawione, pominieta; 1 = zostalo albo blad; 2 = zle argumenty.

import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { delimiter, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs, stripVTControlCharacters } from 'node:util'

import { bazaZastepcza } from '../dossier/zmiany.mjs'
import { bazaZadania } from '../porzadki/punkt.mjs'
import { pakietyProjektu } from '../stack/projekt.mjs'
import { powloka } from '../system/platforma.mjs'
import { naruszeniaManifestu, wczytajManifest } from './akceptacja.mjs'
import { git, wzgledna, zmianyFazy } from './diff.mjs'
import { packageJson } from './narzedzia.mjs'
import { bladNarzedzia, uruchom } from './uruchom.mjs'

const SKRYPT = 'format:check'
const SUFIT_SEKUND = 300
const SUFIT_SEKUND_PLIKU_STANU = 60
const KOD_PORAZKI = 1
const KOD_ZLYCH_ARGUMENTOW = 2
const DOKUMENTY = 'docs/'
const NAZWA_ZADANIA = /^[\w.-]+$/
const FORMATERY = ['prettier', 'biome']
// Skrypt korzenia, ktory tylko przekazuje polecenie do pakietow: uruchamiamy wtedy skrypty pakietow, bo sciezki w wyjsciu sa od pakietu.
const PRZEKAZANIE = /\b(?:turbo|nx|lerna)\b|\s(?:-r|--recursive|--workspaces|--workspace|-w|--filter|-F|--prefix|--dir|-C)\b/
const WYBRANY_PAKIET = /\s(?:--workspace|-w|--filter|-F|--prefix|--dir|-C)[= ]+['"]?([^\s'"]+)/

/** @typedef {import('./uruchom.mjs').WynikBramki} WynikBramki */
/** @typedef {{ katalog: string, baza: string, skrypt: string }} Miejsce katalog skryptu i katalog, od ktorego formater podaje sciezki */
/** @typedef {{ stan: 'pominieta' | 'ok' | 'niesformatowane' | 'blad', pliki: string[], powod: string }} Sprawdzenie przy niepustym `powod` lista plikow moze byc niepelna */
/** @typedef {{ plik: string, powod: string }} Pozostaly */
/** @typedef {{ status: 'ok' | 'poprawione' | 'zostalo' | 'pominieta' | 'blad', commit: string | null, sformatowane: string[], zostalo: Pozostaly[], zastane: number, powod?: string }} WynikNaprawy */

/** @param {string} katalog @returns {string | null} tresc skryptu format:check z package.json */
function skryptFormatu(katalog) {
  const { scripts } = packageJson(katalog)
  const skrypt = scripts && typeof scripts === 'object' ? /** @type {Record<string, unknown>} */ (scripts)[SKRYPT] : null
  return typeof skrypt === 'string' && skrypt.trim() ? skrypt : null
}

/** @param {string} projekt @returns {Miejsce[]} pusta lista = projekt nie sprawdza formatu */
function miejsca(projekt) {
  const pakiety = () => pakietyProjektu(projekt).filter((k) => k !== '.').flatMap((k) => {
    const skrypt = skryptFormatu(join(projekt, k))
    return skrypt ? [{ katalog: k, baza: k, skrypt }] : []
  })
  const skrypt = skryptFormatu(projekt)
  if (!skrypt) return pakiety()
  const nazwany = FORMATERY.some((f) => new RegExp(`\\b${f}\\b`).test(skrypt))
  if (!nazwany && PRZEKAZANIE.test(skrypt)) {
    const cel = WYBRANY_PAKIET.exec(skrypt)?.[1]
    const wybrane = pakiety().filter((p) => !cel || p.katalog === posix.normalize(cel) || packageJson(join(projekt, p.katalog)).name === cel)
    if (wybrane.length) return wybrane
  }
  const cd = /^\s*cd\s+['"]?([^\s'"]+)['"]?\s*&&/.exec(skrypt)?.[1]
  return [{ katalog: '.', baza: cd ? posix.normalize(cd).replace(/\/$/, '') : '.', skrypt }]
}

/**
 * Pliki projektu wymienione w wyjsciu formatera. Kazdy formater pisze inaczej (`[warn] src/a.ts`, `src/a.ts format ━━`), wiec zamiast
 * parsowac jego format szukamy w liniach sciezek, ktore zna git. Linie z `│` to podglad tresci pliku (biome), a nie lista.
 * @param {string} projekt
 * @param {string} wyjscie
 * @param {string} [baza] katalog, od ktorego formater podaje sciezki
 * @returns {string[]} posortowane, bez powtorzen
 */
export function plikiZWyjscia(projekt, wyjscie, baza = '.') {
  const znane = new Set(git(projekt, ['ls-files', '--cached', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean))
  const pliki = stripVTControlCharacters(wyjscie).split('\n').filter((l) => !l.includes('│')).flatMap((linia) => {
    // Obok slow takze reszta linii za znacznikiem i przed nazwa kontroli: nazwa pliku moze miec spacje.
    const kandydaci = [linia.trim(), linia.replace(/^.*?\[\w+\]\s*/, '').trim(), linia.replace(/ (?:format|assist\/\S+) .*━.*$/, '').trim(), ...linia.split(/\s+/)].filter(Boolean)
    return kandydaci.map((k) => posix.join(baza, wzgledna(join(projekt, baza), k.replace(/:(?:\d+(?::\d+)?)?$/, ''))))
  })
  return [...new Set(pliki)].filter((p) => znane.has(p)).sort()
}

/**
 * Skrypt projektu uruchomiony tak, jak robi to menedzer paczek, ale bez niego: `npm run` w projekcie pnpm z `devEngines` konczy sie bledem.
 * Biome domyslnie wypisuje 20 plikow, a lista ma byc pelna.
 * @param {string} projekt @param {Miejsce} m
 */
function uruchomSkrypt(projekt, { katalog, skrypt }) {
  const klucz = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
  const sciezka = [...new Set([katalog, '.'])].map((k) => join(projekt, k, 'node_modules', '.bin'))
  return uruchom(powloka(), ['-c', skrypt.replace(/\bbiome (format|check|ci)\b/g, 'biome $1 --max-diagnostics=none')], {
    cwd: join(projekt, katalog), sufitSekund: SUFIT_SEKUND, env: { ...process.env, [klucz]: [...sciezka, process.env[klucz] ?? ''].join(delimiter) },
  })
}

/** @param {string} projekt @returns {Sprawdzenie} */
export function sprawdzFormat(projekt) {
  const wszystkie = miejsca(projekt)
  if (!wszystkie.length) return { stan: 'pominieta', pliki: [], powod: `package.json bez skryptu ${SKRYPT}` }
  /** @type {Set<string>} */
  const pliki = new Set()
  let powod = ''
  for (const m of wszystkie) {
    const p = uruchomSkrypt(projekt, m)
    if (p.kod === 0) continue
    const wskazane = p.przekroczony ? [] : plikiZWyjscia(projekt, `${p.stdout}\n${p.stderr}`, m.baza)
    for (const plik of wskazane) pliki.add(plik)
    // Kod 1 = sa niesformatowane pliki. Inny kod to blad skladni w pliku albo zepsuta konfiguracja, ktorej sciezka tez jest w komunikacie.
    if (p.kod !== 1 || !wskazane.length) powod ||= bladNarzedzia(p, SKRYPT).powod ?? SKRYPT
  }
  return { stan: pliki.size ? 'niesformatowane' : powod ? 'blad' : 'ok', pliki: [...pliki].sort(), powod }
}

/** @param {string} skrypt @param {string} opcja @returns {string[]} opcja konfiguracji ze skryptu projektu */
function zeSkryptu(skrypt, opcja) {
  const wartosc = new RegExp(`${opcja}[= ]+['"]?([^\\s'"]+)`).exec(skrypt)?.[1]
  return wartosc ? [`${opcja}=${wartosc}`] : []
}

/**
 * Formatery, ktore umiemy uruchomic dla wybranych plikow: nazwane w skrypcie, a gdy zadnego nie nazywa, te z package.json. Binarka w node_modules
 * bez wpisu w package.json bywa cudza zaleznoscia i sformatowalaby pliki w obcym stylu.
 * @param {string} projekt @param {Miejsce} m
 * @returns {{ bin: string, argumenty: string[] }[]}
 */
function formatery(projekt, { baza, skrypt }) {
  const katalogi = [...new Set([baza, '.'])]
  const paczki = katalogi.flatMap((k) => ['dependencies', 'devDependencies'].flatMap((pole) => Object.keys(packageJson(join(projekt, k))[pole] ?? {})))
  const nazwane = FORMATERY.filter((f) => new RegExp(`\\b${f}\\b`).test(skrypt))
  return (nazwane.length ? nazwane : FORMATERY.filter((f) => paczki.includes(f) || paczki.includes(`@${f}js/${f}`))).flatMap((f) => {
    const bin = katalogi.map((k) => join(projekt, k, 'node_modules', '.bin', f)).find((b) => existsSync(b))
    if (!bin) return []
    if (f === 'prettier') return [{ bin, argumenty: ['--write', ...zeSkryptu(skrypt, '--config')] }]
    // `biome check` pilnuje tez kolejnosci importow; lintera nie wlaczamy, bo jego poprawki zmieniaja kod.
    const polecenie = /\bbiome (?:check|ci)\b/.test(skrypt) ? ['check', '--write', '--linter-enabled=false'] : ['format', '--write']
    return [{ bin, argumenty: [...polecenie, ...zeSkryptu(skrypt, '--config-path')] }]
  })
}

/** @param {string[]} pliki @returns {string} polecenie dla agenta domkniecia */
function polecenieNaprawy(pliki) {
  const lista = pliki.join(',')
  return `node .claude/scripts/bramki/formatowanie.mjs --pliki ${/^[\w./@,-]+$/.test(lista) ? lista : `'${lista.replaceAll("'", `'\\''`)}'`}`
}

/**
 * Bramka domkniecia: pliki fazy poza dokumentami.
 * @param {string} projekt
 * @param {import('./diff.mjs').ZmianyFazy} zmiany
 * @returns {WynikBramki}
 */
export function bramkaFormatowanie(projekt, zmiany) {
  const s = sprawdzFormat(projekt)
  if (s.stan === 'pominieta' || s.stan === 'blad') return { status: s.stan, sekundy: null, trafienia: [], powod: s.powod }
  const fazy = new Set(zmiany.pliki)
  const pliki = s.pliki.filter((p) => fazy.has(p) && !p.startsWith(DOKUMENTY))
  const zastane = s.pliki.filter((p) => !fazy.has(p)).length
  if (!pliki.length) return s.powod ? { status: 'blad', sekundy: null, trafienia: [], zastane, powod: s.powod } : { status: 'ok', sekundy: null, trafienia: [], zastane }
  const opis = `plik niesformatowany; popraw wszystkie naraz: ${polecenieNaprawy(pliki)}`
  return { status: 'porazka', sekundy: null, trafienia: pliki.map((plik) => ({ plik, linia: null, regula: SKRYPT, opis })), zastane }
}

/** @param {string} projekt @returns {Set<string>} zatwierdzone przez operatora pliki, ktorych tresc nie zgadza sie z manifestem */
function naruszone(projekt) {
  try {
    const m = wczytajManifest(projekt)
    return new Set(m ? naruszeniaManifestu(projekt, m).flatMap((t) => (t.plik ? [t.plik] : [])) : [])
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return new Set() // nieczytelny manifest zglasza bramka akceptacja
  }
}

/**
 * Formatuje pliki w miejscu. Zmiana zostaje tylko wtedy, gdy `format:check` przestal zglaszac plik: inny styl albo konfiguracja, ktorej nie
 * rozpoznalismy, dalyby commit w obcym stylu. Do poprzedniej tresci wraca tez plik zatwierdzony przez operatora, ktorego odcisk by sie zmienil.
 * @param {string} projekt
 * @param {string[]} pliki niesformatowane pliki do zmiany
 * @returns {{ zmienione: string[], zostalo: Pozostaly[], przywroc: (pliki: string[]) => void, po: Sprawdzenie | null }} po = ostatnie sprawdzenie calego projektu
 */
function sformatuj(projekt, pliki) {
  const przed = new Map(pliki.map((p) => [p, readFileSync(join(projekt, p))]))
  const przywroc = (/** @type {string[]} */ lista) => lista.forEach((p) => writeFileSync(join(projekt, p), przed.get(p) ?? ''))
  const zepsuteWczesniej = naruszone(projekt)
  let powod = `nie rozpoznano formatera w skrypcie ${SKRYPT}`
  let zle = pliki
  /** @type {Sprawdzenie | null} */
  let po = null
  for (const m of miejsca(projekt)) {
    for (const f of formatery(projekt, m)) {
      const cel = zle.filter((p) => m.baza === '.' || p.startsWith(`${m.baza}/`))
      if (!cel.length) continue
      // Zawijanie akapitow lamie wiersze, ktore pipeline czyta po jednym (decyzje w known-issues).
      const grupy = [{ lista: cel.filter((p) => !p.startsWith(DOKUMENTY)), dodatki: /** @type {string[]} */ ([]) }, { lista: cel.filter((p) => p.startsWith(DOKUMENTY)), dodatki: f.bin.endsWith('prettier') ? ['--prose-wrap=preserve'] : [] }]
      for (const { lista, dodatki } of grupy.filter((g) => g.lista.length)) {
        const p = uruchom(f.bin, [...f.argumenty, ...dodatki, '--', ...lista.map((l) => posix.relative(m.baza, l))], { cwd: join(projekt, m.baza), sufitSekund: SUFIT_SEKUND })
        powod = p.kod === 0 ? `${SKRYPT} nadal zglasza plik po sformatowaniu` : bladNarzedzia(p, f.bin.split(/[\\/]/).at(-1) ?? '').powod ?? ''
      }
      po = sprawdzFormat(projekt)
      const { pliki: nadal, stan } = po
      zle = stan === 'blad' ? zle : zle.filter((p) => nadal.includes(p))
    }
  }
  const zatwierdzone = [...naruszone(projekt)].filter((p) => przed.has(p) && !zepsuteWczesniej.has(p))
  const cofniete = [...new Set([...zle, ...zatwierdzone])].sort()
  przywroc(cofniete)
  return {
    zmienione: pliki.filter((p) => !cofniete.includes(p) && !readFileSync(join(projekt, p)).equals(przed.get(p) ?? Buffer.alloc(0))), przywroc, po,
    zostalo: cofniete.map((plik) => ({ plik, powod: zatwierdzone.includes(plik) ? 'plik zatwierdzony przez operatora: po sformatowaniu wymaga ponownego zatwierdzenia' : powod })),
  }
}

/** @param {string} projekt @param {string} zadanie @returns {string} commit sprzed zadania; praca prosto na galezi glownej bierze go ze stanu autopilota */
function bazaDomyslna(projekt, zadanie) {
  const zGlownej = bazaZastepcza(projekt)
  if (git(projekt, ['rev-parse', zGlownej]) !== git(projekt, ['rev-parse', 'HEAD'])) return zGlownej
  const sciezka = ['docs/active', 'docs/completed'].map((k) => `${k}/${zadanie}`).find((k) => existsSync(join(projekt, k, '.autopilot-state.json')))
  return sciezka ? bazaZadania({ projekt, sciezka }) : zGlownej
}

/**
 * Bramka domkniecia z naprawa: najpierw formatuje pliki fazy, a porazke daje tylko za te, ktorych formater nie umial poprawic.
 * @param {string} projekt
 * @param {string} baza
 * @returns {WynikBramki}
 */
export function poprawFormatFazy(projekt, baza) {
  const start = performance.now()
  const przed = bramkaFormatowanie(projekt, zmianyFazy(projekt, baza))
  const pliki = przed.status === 'porazka' ? przed.trafienia.flatMap((t) => (t.plik ? [t.plik] : [])) : []
  const { zmienione, zostalo } = pliki.length ? sformatuj(projekt, pliki) : { zmienione: [], zostalo: [] }
  const sekundy = Math.round((performance.now() - start) / 100) / 10
  if (!pliki.length) return { ...przed, sekundy }
  return {
    status: zostalo.length ? 'porazka' : 'ok', sekundy, zastane: przed.zastane,
    trafienia: zostalo.map(({ plik, powod }) => ({ plik, linia: null, regula: SKRYPT, opis: `formater nie poprawil pliku: ${powod}` })),
    ...(zmienione.length ? { powod: `sformatowano: ${zmienione.join(', ')}` } : {}),
  }
}

/**
 * Uklada plik stanu autopilota formaterem projektu: `JSON.stringify` rozbija kazda liste na wiersze, a Prettier krotkie listy trzyma w jednym, wiec
 * `format:check` w CI zglaszal plik po kazdym zapisie. Nieudane formatowanie nie moze zabrac stanu: wtedy zostaje tresc sprzed proby.
 * @param {string} projekt
 * @param {string} plik sciezka wzgledem projektu
 * @returns {WynikNaprawy}
 */
export function formatujPlikStanu(projekt, plik) {
  /** @type {WynikNaprawy} */
  const wynik = { status: 'ok', commit: null, sformatowane: [], zostalo: [], zastane: 0 }
  const przed = readFileSync(join(projekt, plik), 'utf8')
  const stan = JSON.parse(przed)
  for (const m of miejsca(projekt).filter(({ baza }) => baza === '.' || plik.startsWith(`${baza}/`))) {
    for (const f of formatery(projekt, m)) {
      const p = uruchom(f.bin, [...f.argumenty, '--', posix.relative(m.baza, plik)], { cwd: join(projekt, m.baza), sufitSekund: SUFIT_SEKUND_PLIKU_STANU })
      const powod = p.kod === 0 ? '' : bladNarzedzia(p, 'formater').powod ?? 'formater padl'
      if (!powod && tenSamJson(readFileSync(join(projekt, plik), 'utf8'), stan)) continue
      writeFileSync(join(projekt, plik), przed)
      return { ...wynik, status: 'zostalo', zostalo: [{ plik, powod: powod || 'formater zmienil tresc pliku' }] }
    }
  }
  return readFileSync(join(projekt, plik), 'utf8') === przed ? wynik : { ...wynik, status: 'poprawione', sformatowane: [plik] }
}

/** @param {string} tekst @param {unknown} oczekiwany @returns {boolean} */
function tenSamJson(tekst, oczekiwany) {
  try {
    return isDeepStrictEqual(JSON.parse(tekst), oczekiwany)
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return false
  }
}

/**
 * @param {string} projekt
 * @param {{ pliki: string[] } | { zadanie: string, baza?: string, tylkoSprawdz?: boolean }} o
 * @returns {WynikNaprawy}
 */
export function naprawFormat(projekt, o) {
  /** @type {WynikNaprawy} */
  const pusty = { status: 'ok', commit: null, sformatowane: [], zostalo: [], zastane: 0 }
  const s = sprawdzFormat(projekt)
  if (s.stan === 'pominieta' || s.stan === 'blad') return { ...pusty, status: s.stan, powod: s.powod }
  const zakres = new Set('pliki' in o ? o.pliki : zmianyFazy(projekt, o.baza ?? bazaDomyslna(projekt, o.zadanie)).pliki)
  const zadania = s.pliki.filter((p) => zakres.has(p))
  const zastane = s.pliki.length - zadania.length
  if (!zadania.length) return s.powod ? { ...pusty, status: 'blad', zastane, powod: s.powod } : { ...pusty, zastane }
  if ('zadanie' in o && o.tylkoSprawdz) return { ...pusty, status: 'zostalo', zastane, zostalo: zadania.map((plik) => ({ plik, powod: 'niesformatowany' })) }
  // Commit obejmuje tylko pliki bez cudzych zmian: niezacommitowana praca nie moze wejsc do commita z formatowaniem.
  const brudne = new Set('pliki' in o ? [] : git(projekt, ['status', '--porcelain', '--untracked-files=all', '--no-renames', '-z', '--', ...zadania]).split('\0').filter(Boolean).map((l) => wzgledemProjektu(projekt, l.slice(3))))
  const { zmienione, zostalo, przywroc, po } = sformatuj(projekt, zadania.filter((p) => !brudne.has(p)))
  zostalo.push(...zadania.filter((p) => brudne.has(p)).map((plik) => ({ plik, powod: 'plik ma niezacommitowane zmiany' })))
  // Plik zadania, ktorego pierwszy bieg nie wypisal (narzedzie skraca liste): operator ma go zobaczyc.
  zostalo.push(...(po?.pliki ?? []).filter((p) => zakres.has(p) && !zadania.includes(p)).map((plik) => ({ plik, powod: 'niesformatowany; uruchom skrypt jeszcze raz' })))
  if (zmienione.length && 'zadanie' in o) {
    const reszta = zastane + zostalo.length
    try {
      git(projekt, ['commit', '--quiet', '-m', `style(${o.zadanie}): formatowanie`, '-m', `Sprawdzono: ${SKRYPT} ${reszta ? `zgłasza jeszcze plików: ${reszta}` : 'OK'}`, '--', ...zmienione])
    } catch (e) {
      // Hook projektu odrzucil commit: drzewo ma zostac czyste, inaczej /dev-pr stanie na bramce wejscia.
      przywroc(zmienione)
      return { ...pusty, status: 'blad', zostalo, zastane, powod: `commit z formatowaniem odrzucony: ${(e instanceof Error ? e.message : String(e)).trim().slice(-300)}` }
    }
    return { status: zostalo.length ? 'zostalo' : 'poprawione', commit: git(projekt, ['rev-parse', 'HEAD']).trim(), sformatowane: zmienione, zostalo, zastane }
  }
  return { status: zostalo.length ? 'zostalo' : 'poprawione', commit: null, sformatowane: zmienione, zostalo, zastane }
}

/** @param {string} projekt @param {string} plik sciezka z `git status` (od korzenia repo) @returns {string} sciezka od katalogu projektu */
function wzgledemProjektu(projekt, plik) {
  const przedrostek = git(projekt, ['rev-parse', '--show-prefix']).trim()
  return plik.startsWith(przedrostek) ? plik.slice(przedrostek.length) : plik
}

/** @param {string} komunikat @returns {never} */
function zleArgumenty(komunikat) {
  process.stderr.write(`formatowanie: ${komunikat}\nUzycie: formatowanie.mjs --zadanie <nazwa> [--baza <commit>] [--sprawdz] | --pliki <a,b> | --plik-stanu <sciezka>  [--projekt <katalog>]\n`)
  process.exit(KOD_ZLYCH_ARGUMENTOW)
}

/** @returns {{ projekt: string, opcje: Parameters<typeof naprawFormat>[1] | { plikStanu: string } }} */
function argumenty() {
  try {
    const { values: v } = parseArgs({ options: { projekt: { type: 'string' }, zadanie: { type: 'string' }, baza: { type: 'string' }, sprawdz: { type: 'boolean' }, pliki: { type: 'string' }, 'plik-stanu': { type: 'string' } } })
    const projekt = resolve(v.projekt ?? process.cwd())
    if (v['plik-stanu'] !== undefined) {
      const plikStanu = wzgledna(projekt, v['plik-stanu']).replace(/^\.\//, '')
      return existsSync(join(projekt, plikStanu)) ? { projekt, opcje: { plikStanu } } : zleArgumenty(`brak pliku ${plikStanu}`)
    }
    if (v.pliki !== undefined) {
      const pliki = v.pliki.split(',').map((p) => p.trim().replace(/^\.\//, '')).filter(Boolean)
      return pliki.length ? { projekt, opcje: { pliki } } : zleArgumenty('pusta lista --pliki')
    }
    if (!v.zadanie || !NAZWA_ZADANIA.test(v.zadanie)) return zleArgumenty('brak albo zla nazwa --zadanie')
    return { projekt, opcje: { zadanie: v.zadanie, baza: v.baza, tylkoSprawdz: v.sprawdz } }
  } catch (e) {
    if (!(e instanceof TypeError)) throw e
    return zleArgumenty(e.message)
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { projekt, opcje } = argumenty()
  const wynik = 'plikStanu' in opcje ? formatujPlikStanu(projekt, opcje.plikStanu) : naprawFormat(projekt, opcje)
  process.stdout.write(`${JSON.stringify(wynik)}\n`)
  if (!('plikStanu' in opcje) && (wynik.status === 'zostalo' || wynik.status === 'blad')) process.exitCode = KOD_PORAZKI
}
