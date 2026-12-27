#!/usr/bin/env node
// Formatowanie plikow zadania skryptem `format:check` projektu. CI projektu sprawdza format przed testami, a zadna bramka autopilota
// tego nie robila: po zielonym autopilocie PR stawal na kilku plikach, w tym na dokumentach zadania (Exam Platform, 27.12.2026).
//
// - Bramka fazy (bramki.mjs): porazka tylko za pliki zmienione w fazie. Dokumenty (docs/) pomija: zmiana ukladu planu w trakcie runu
//   zmienia jego odcisk i zatrzymuje nastepny run, a plik stanu autopilot zapisuje od nowa.
// - Naprawa (ten plik jako skrypt): formatuje pliki zadania razem z dokumentami i robi z nich osobny commit
//   `style(<zadanie>): formatowanie`. Wola ja archiwizacja zadania i start /dev-pr.
//
// Uzycie (z katalogu projektu albo z --projekt <katalog>):
//   formatowanie.mjs --zadanie <nazwa> [--baza <commit>]   baza domyslnie merge-base z galezia glowna
//   formatowanie.mjs --pliki <a,b>   formatuje podane pliki bez commita (np. plan i testy przed zatwierdzeniem przez operatora)
// Wynik: JSON { status, commit, sformatowane, zostalo: [{ plik, powod }], zastane, powod? }.
//   status: ok (nic do zrobienia) | poprawione | zostalo (pliki do recznej naprawy) | pominieta (projekt bez format:check) | blad
//   zastane = niesformatowane pliki spoza zadania; skrypt ich nie zmienia, ale CI projektu tez je zglosi.
// Kod wyjscia: 0 = ok, poprawione, pominieta; 1 = zostalo albo blad; 2 = zle argumenty.

import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, stripVTControlCharacters } from 'node:util'

import { bazaZastepcza } from '../dossier/zmiany.mjs'
import { pakietyProjektu } from '../stack/projekt.mjs'
import { naruszeniaManifestu, wczytajManifest } from './akceptacja.mjs'
import { git, wzgledna, zmianyFazy } from './diff.mjs'
import { packageJson } from './narzedzia.mjs'
import { bladNarzedzia, uruchom } from './uruchom.mjs'

const SKRYPT = 'format:check'
const SUFIT_SEKUND = 300
const KOD_PORAZKI = 1
const KOD_ZLYCH_ARGUMENTOW = 2
const DOKUMENTY = 'docs/'
const NAZWA_ZADANIA = /^[\w.-]+$/
// Formatery, ktore umiemy uruchomic dla wybranych plikow. Skrypt `format` projektu obejmuje zwykle caly projekt, wiec go nie wolamy.
/** @type {Record<string, string[]>} */
const FORMATERY = { prettier: ['--write'], biome: ['format', '--write'] }

/** @typedef {import('./uruchom.mjs').WynikBramki} WynikBramki */
/** @typedef {{ stan: 'pominieta' | 'ok' | 'niesformatowane', pliki: string[] } | { stan: 'blad', pliki: string[], powod: string }} Sprawdzenie */
/** @typedef {{ plik: string, powod: string }} Pozostaly */
/** @typedef {{ status: 'ok' | 'poprawione' | 'zostalo' | 'pominieta' | 'blad', commit: string | null, sformatowane: string[], zostalo: Pozostaly[], zastane: number, powod?: string }} WynikNaprawy */

/** @param {string} projekt @returns {string | null} tresc skryptu format:check z package.json */
export function skryptFormatu(projekt) {
  const { scripts } = packageJson(projekt)
  const skrypt = scripts && typeof scripts === 'object' ? /** @type {Record<string, unknown>} */ (scripts)[SKRYPT] : null
  return typeof skrypt === 'string' && skrypt.trim() ? skrypt : null
}

/**
 * Pakiet, ktorego dotyczy linia. Turbo i `pnpm -r` poprzedzaja linie nazwa albo katalogiem pakietu, a sciezki podaja wzgledem niego.
 * @param {string} projekt
 * @returns {(linia: string) => string} katalog pakietu, '.' = korzen
 */
function pakietLinii(projekt) {
  const pakiety = pakietyProjektu(projekt).filter((k) => k !== '.').map((katalog) => ({ katalog, nazwa: packageJson(join(projekt, katalog)).name }))
  return (linia) => pakiety.find((p) => linia.startsWith(`${p.katalog} `) || (typeof p.nazwa === 'string' && linia.startsWith(`${p.nazwa}:`)))?.katalog ?? '.'
}

/**
 * Pliki projektu wymienione w wyjsciu formatera. Kazdy formater pisze inaczej (`[warn] src/a.ts`, `src/a.ts format ━━`), wiec zamiast
 * parsowac jego format szukamy w liniach sciezek, ktore zna git. Linie z `│` to podglad tresci pliku (biome), a nie lista.
 * @param {string} projekt
 * @param {string} wyjscie
 * @returns {string[]} posortowane, bez powtorzen
 */
export function plikiZWyjscia(projekt, wyjscie) {
  const znane = new Set(git(projekt, ['ls-files', '--cached', '--others', '--exclude-standard']).split('\n').filter(Boolean))
  const pakiet = pakietLinii(projekt)
  const pliki = stripVTControlCharacters(wyjscie).split('\n').filter((l) => !l.includes('│')).flatMap((linia) => {
    const katalog = pakiet(linia)
    // Obok slow takze reszta linii za znacznikiem i przed slowem `format`: nazwa pliku moze miec spacje.
    const kandydaci = [linia.trim(), linia.replace(/^.*?\[\w+\]\s*/, '').trim(), linia.replace(/ format ━.*$/, '').trim(), ...linia.split(/\s+/)].filter(Boolean)
    return kandydaci.map((k) => wzgledna(projekt, k.replace(/:(?:\d+(?::\d+)?)?$/, '')).replace(/^\.\//, '')).map((k) => (katalog === '.' ? k : posix.join(katalog, k)))
  })
  return [...new Set(pliki)].filter((p) => znane.has(p)).sort()
}

/** @param {string} projekt @returns {Sprawdzenie} */
export function sprawdzFormat(projekt) {
  if (!skryptFormatu(projekt)) return { stan: 'pominieta', pliki: [] }
  // `--silent`: bez niego npm wypisuje tresc skryptu, a w niej bywaja nazwy plikow.
  const p = uruchom('npm', ['run', '--silent', SKRYPT], { cwd: projekt, sufitSekund: SUFIT_SEKUND })
  if (p.kod === 0) return { stan: 'ok', pliki: [] }
  const pliki = p.przekroczony ? [] : plikiZWyjscia(projekt, `${p.stdout}\n${p.stderr}`)
  return pliki.length ? { stan: 'niesformatowane', pliki } : { stan: 'blad', pliki, powod: bladNarzedzia(p, SKRYPT).powod ?? '' }
}

/** @param {string} projekt @returns {{ nazwa: string, bin: string } | null} formater ze skryptu projektu, a gdy skrypt go nie nazywa, zainstalowany */
function formater(projekt) {
  const skrypt = skryptFormatu(projekt) ?? ''
  const jest = Object.keys(FORMATERY).map((nazwa) => ({ nazwa, bin: join(projekt, 'node_modules', '.bin', nazwa) })).filter((f) => existsSync(f.bin))
  return jest.find((f) => new RegExp(`\\b${f.nazwa}\\b`).test(skrypt)) ?? jest[0] ?? null
}

/** @param {string} projekt @param {string[]} pliki @returns {string} polecenie dla agenta domkniecia */
function polecenieNaprawy(projekt, pliki) {
  const f = formater(projekt)
  const lista = pliki.map((p) => (/^[\w./@-]+$/.test(p) ? p : `'${p.replaceAll("'", `'\\''`)}'`)).join(' ')
  return f ? `node_modules/.bin/${f.nazwa} ${FORMATERY[f.nazwa].join(' ')} ${lista}` : `formaterem ze skryptu ${SKRYPT}, tylko pliki: ${lista}`
}

/**
 * Bramka domkniecia: pliki fazy poza dokumentami.
 * @param {string} projekt
 * @param {import('./diff.mjs').ZmianyFazy} zmiany
 * @returns {WynikBramki}
 */
export function bramkaFormatowanie(projekt, zmiany) {
  const s = sprawdzFormat(projekt)
  if (s.stan === 'pominieta') return { status: 'pominieta', sekundy: null, trafienia: [], powod: `package.json bez skryptu ${SKRYPT}` }
  if (s.stan === 'blad') return { status: 'blad', sekundy: null, trafienia: [], powod: s.powod }
  const fazy = new Set(zmiany.pliki)
  const pliki = s.pliki.filter((p) => fazy.has(p) && !p.startsWith(DOKUMENTY))
  const zastane = s.pliki.filter((p) => !fazy.has(p)).length
  if (!pliki.length) return { status: 'ok', sekundy: null, trafienia: [], zastane }
  const opis = `plik niesformatowany; popraw wszystkie naraz: ${polecenieNaprawy(projekt, pliki)}`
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
 * Formatuje pliki w miejscu. Plik zatwierdzony przez operatora, ktorego odcisk by sie zmienil, wraca do poprzedniej tresci.
 * @param {string} projekt
 * @param {string[]} pliki niesformatowane pliki do zmiany
 * @returns {{ zmienione: string[], zostalo: Pozostaly[] }}
 */
function sformatuj(projekt, pliki) {
  const f = formater(projekt)
  if (!f) return { zmienione: [], zostalo: pliki.map((plik) => ({ plik, powod: `nie rozpoznano formatera w skrypcie ${SKRYPT}` })) }
  const przed = new Map(pliki.map((p) => [p, readFileSync(join(projekt, p), 'utf8')]))
  const zepsuteWczesniej = naruszone(projekt)
  const przebieg = uruchom(f.bin, [...FORMATERY[f.nazwa], '--', ...pliki], { cwd: projekt, sufitSekund: SUFIT_SEKUND })
  const cofniete = [...naruszone(projekt)].filter((p) => przed.has(p) && !zepsuteWczesniej.has(p))
  for (const p of cofniete) writeFileSync(join(projekt, p), przed.get(p) ?? '')
  const zmienione = pliki.filter((p) => readFileSync(join(projekt, p), 'utf8') !== przed.get(p))
  const powod = przebieg.kod === 0 ? 'formater nie zmienil pliku' : bladNarzedzia(przebieg, f.nazwa).powod ?? ''
  return {
    zmienione,
    zostalo: pliki.filter((p) => !zmienione.includes(p)).map((plik) => ({ plik, powod: cofniete.includes(plik) ? 'plik zatwierdzony przez operatora: po sformatowaniu wymaga ponownego zatwierdzenia' : powod })),
  }
}

/**
 * @param {string} projekt
 * @param {{ pliki: string[] } | { zadanie: string, baza?: string }} o
 * @returns {WynikNaprawy}
 */
export function naprawFormat(projekt, o) {
  /** @type {WynikNaprawy} */
  const pusty = { status: 'ok', commit: null, sformatowane: [], zostalo: [], zastane: 0 }
  const s = sprawdzFormat(projekt)
  if (s.stan === 'pominieta') return { ...pusty, status: 'pominieta', powod: `package.json bez skryptu ${SKRYPT}` }
  if (s.stan === 'blad') return { ...pusty, status: 'blad', powod: s.powod }
  const zakres = new Set('pliki' in o ? o.pliki : zmianyFazy(projekt, o.baza ?? bazaZastepcza(projekt)).pliki)
  const zadania = s.pliki.filter((p) => zakres.has(p))
  const zastane = s.pliki.length - zadania.length
  if (!zadania.length) return { ...pusty, zastane }
  // Commit obejmuje tylko pliki bez cudzych zmian: niezacommitowana praca nie moze wejsc do commita z formatowaniem.
  const brudne = new Set('pliki' in o ? [] : git(projekt, ['status', '--porcelain', '--untracked-files=all', '--no-renames', '-z', '--', ...zadania]).split('\0').filter(Boolean).map((l) => wzgledemProjektu(projekt, l.slice(3))))
  const { zmienione, zostalo } = sformatuj(projekt, zadania.filter((p) => !brudne.has(p)))
  zostalo.push(...zadania.filter((p) => brudne.has(p)).map((plik) => ({ plik, powod: 'plik ma niezacommitowane zmiany' })))
  let commit = null
  if (zmienione.length && 'zadanie' in o) {
    const po = sprawdzFormat(projekt)
    zostalo.push(...zmienione.filter((p) => po.pliki.includes(p)).map((plik) => ({ plik, powod: `${SKRYPT} nadal zglasza plik po sformatowaniu` })))
    git(projekt, ['commit', '--quiet', '-m', `style(${o.zadanie}): formatowanie`, '-m', `Sprawdzono: ${SKRYPT} ${po.stan === 'ok' ? 'OK' : po.stan === 'blad' ? 'nie dał wyniku' : `zgłasza jeszcze plików: ${po.pliki.length}`}`, '--', ...zmienione])
    commit = git(projekt, ['rev-parse', 'HEAD']).trim()
  }
  return { status: zostalo.length ? 'zostalo' : 'poprawione', commit, sformatowane: zmienione, zostalo, zastane }
}

/** @param {string} projekt @param {string} plik sciezka z `git status` (od korzenia repo) @returns {string} sciezka od katalogu projektu */
function wzgledemProjektu(projekt, plik) {
  const przedrostek = git(projekt, ['rev-parse', '--show-prefix']).trim()
  return plik.startsWith(przedrostek) ? plik.slice(przedrostek.length) : plik
}

/** @param {string} komunikat @returns {never} */
function zleArgumenty(komunikat) {
  process.stderr.write(`formatowanie: ${komunikat}\nUzycie: formatowanie.mjs --zadanie <nazwa> [--baza <commit>] | --pliki <a,b>  [--projekt <katalog>]\n`)
  process.exit(KOD_ZLYCH_ARGUMENTOW)
}

/** @returns {{ projekt: string, opcje: Parameters<typeof naprawFormat>[1] }} */
function argumenty() {
  try {
    const { values: v } = parseArgs({ options: { projekt: { type: 'string' }, zadanie: { type: 'string' }, baza: { type: 'string' }, pliki: { type: 'string' } } })
    const projekt = resolve(v.projekt ?? process.cwd())
    if (v.pliki !== undefined) {
      const pliki = v.pliki.split(',').map((p) => p.trim().replace(/^\.\//, '')).filter(Boolean)
      return pliki.length ? { projekt, opcje: { pliki } } : zleArgumenty('pusta lista --pliki')
    }
    if (!v.zadanie || !NAZWA_ZADANIA.test(v.zadanie)) return zleArgumenty('brak albo zla nazwa --zadanie')
    return { projekt, opcje: { zadanie: v.zadanie, baza: v.baza } }
  } catch (e) {
    if (!(e instanceof TypeError)) throw e
    return zleArgumenty(e.message)
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { projekt, opcje } = argumenty()
  const wynik = naprawFormat(projekt, opcje)
  process.stdout.write(`${JSON.stringify(wynik)}\n`)
  if (wynik.status === 'zostalo' || wynik.status === 'blad') process.exitCode = KOD_PORAZKI
}
