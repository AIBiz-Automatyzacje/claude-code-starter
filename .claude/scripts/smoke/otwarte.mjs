#!/usr/bin/env node
// Otwarte sprawy po automacie (punkt 40, krok 6; punkt 45). Raport konczyl sie zdaniem modelu „zamkniete w calosci”, choc smoke
// mial nieodhaczone pozycje, a sprawy odlozone w smoke'u nie trafialy nigdzie dalej. Skrypt liczy z plikow, nie z pamieci sesji:
// - pozycje smoke'u zadania: nieodhaczone checkboxy najnowszego `docs/operator/<data>-<zadanie>-smoke.md` (osobno te z dopiskiem
//   „po deployu”, ktore z definicji czekaja na wdrozenie; ich tresc w `poDeployuLista` dla raportu po merge'u — punkt 62; osobno te
//   ze znacznikiem „(przed merge'em)”, ktore bramka merge'a /dev-pr pokazuje operatorowi przed scaleniem). Nieostatnia czesc PR nie ma
//   pliku smoke'u w drzewie: skrypt czyta go wtedy z galezi feature/<zadanie> (pole `galaz`);
// - sprawy odlozone projektu: nieodhaczone linie `- [ ] [etap: <etykieta>] …` w `docs/operator/odlozone.md` (format skilla /dev-smoke).
// - decyzje poprzednich zadan bez rozstrzygniecia (weryfikacja partii, punkt 52): wiersze `- [DECYZJA …` sekcji „## Decyzje operatora”
//   w `docs/completed/*/known-issues.md` bez dopisku „ROZSTRZYGNIĘTA” (smoke pominiety albo przerwany) — tylko bez --zadanie.
// - strażnik pomiaru pominięć: `usterki` = klucz z katalogu telemetrii, którego celowo podłożonych usterek nikt nie cofnął.
//   Polecenie cofnięcia skrypt przepisuje z klucza; w wariancie bez tego pomiaru klucz nie powstaje i pole jest puste.
// Czytaja go raporty (autopilot, archiwizacja, /dev-pr), bramka gotowosci planu i /dev-prep.
//
// Uzycie (z katalogu projektu albo z --projekt <katalog>):
//   otwarte.mjs [--zadanie <nazwa> [--czesc <N>]]     bez --zadanie: tylko sprawy odlozone; --czesc: przedMergemLista bez pozycji dalszych czesci
// Wynik: JSON w jednej linii { ok, smoke: { plik, galaz?, otwarte, poDeployu, poDeployuLista, przedMergem, przedMergemLista } | null, odlozone: { plik, otwarte: [{ linia, etap, tresc }] },
// usterki: { klucz, pliki, cofnij } | null, usterkiBlad?: string (klucza nie dało się odczytać), decyzje?: [{ zadanie, wiersz }] (tylko bez --zadanie), zdanie }. Nadpisanie katalogu
// kluczy (testy): --telemetria <katalog>. Kod wyjscia: 0 = ok, 2 = zle argumenty, 3 = wyjatek.

import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { PLIK_DANYCH } from '../telemetria/zapis.mjs'
import { katalogRepo } from '../telemetria/zrodla.mjs'

const KOD_ZLYCH_ARGUMENTOW = 2
const KOD_WYJATKU = 3
export const PLIK_ODLOZONYCH = 'docs/operator/odlozone.md'
const KATALOG_OPERATORA = 'docs/operator'
const KATALOG_ARCHIWUM = 'docs/completed'
const SEKCJA_DECYZJI = '## Decyzje operatora'
export const KATALOG_KLUCZY = dirname(PLIK_DANYCH)
export const PREFIKS_KLUCZA = 'usterki-'
export const TYP_KLUCZA = 'klucz-usterek'

/**
 * @param {string} tresc zawartosc docs/operator/odlozone.md
 * @returns {{ linia: number, etap: string, tresc: string }[]} nieodhaczone pozycje z etykieta etapu
 */
export function parsujOdlozone(tresc) {
  return tresc.replace(/\r\n/g, '\n').split('\n').flatMap((l, i) => {
    const m = /^\s*- \[ \] \[etap: ([^\]]+)\]\s*(.+)$/.exec(l)
    return m ? [{ linia: i + 1, etap: (m[1] ?? '').trim(), tresc: (m[2] ?? '').trim() }] : []
  })
}

/** Znacznik pozycji do zrobienia przed scaleniem; w PR wieloczesciowym z numerem czesci. Zdanie o merge'u bez nawiasu nim nie jest. */
const PRZED_MERGEM = /\(przed merge['’]em(?:,\s*część\s+(\d+))?\)/i

/** @typedef {{ otwarte: number, poDeployu: number, poDeployuLista: string[], przedMergem: number, przedMergemLista: string[] }} LiczbySmoke */

/**
 * @param {string} tresc zawartosc pliku smoke'u @param {number | null} [czesc] czesc PR, ktora ma sie scalic
 * @returns {LiczbySmoke} nieodhaczone checkboxy; poDeployu = te z dopiskiem „po deployu”, *Lista = tresc bez znacznika checkboxa
 *   (raport /dev-pr po merge'u wypisuje, co czeka na wdrozenie). Pozycja ze znacznikiem „(przed merge'em)” nalezy tylko do przedMergem,
 *   takze gdy w tresci wspomina deploy; przedMergemLista pomija pozycje czesci pozniejszych niz `czesc`
 */
export function liczSmoke(tresc, czesc = null) {
  const pozycje = tresc.replace(/\r\n/g, '\n').split('\n').filter((l) => /^\s*- \[ \]/.test(l)).map((l) => l.replace(/^\s*- \[ \]\s*/, '').trim())
  const przedMergem = pozycje.filter((l) => PRZED_MERGEM.test(l))
  const poDeployuLista = pozycje.filter((l) => /po deployu/i.test(l) && !PRZED_MERGEM.test(l))
  const przedMergemLista = przedMergem.filter((l) => czesc === null || Number(PRZED_MERGEM.exec(l)?.[1] ?? 0) <= czesc)
  return { otwarte: pozycje.length, poDeployu: poDeployuLista.length, poDeployuLista, przedMergem: przedMergem.length, przedMergemLista }
}

/** @param {string} projekt @param {string} zadanie @returns {string | null} najnowszy plik smoke'u zadania wzgledem projektu */
export function plikSmoke(projekt, zadanie) {
  const katalog = join(projekt, KATALOG_OPERATORA)
  return existsSync(katalog) ? najnowszySmoke(readdirSync(katalog), zadanie) : null
}

/** @param {string[]} nazwy pliki katalogu operatora @param {string} zadanie @returns {string | null} */
function najnowszySmoke(nazwy, zadanie) {
  // Data i dokladnie nazwa zadania: „maly-sklep” nie jest smoke'iem zadania „sklep”.
  const ostatni = nazwy.filter((n) => /^\d{4}-\d{2}-\d{2}-/.test(n) && n.slice(11) === `${zadanie}-smoke.md`).sort().at(-1)
  return ostatni ? `${KATALOG_OPERATORA}/${ostatni}` : null
}

/**
 * Plik smoke'u z galezi zadania, gdy w drzewie go nie ma: smoke powstaje po archiwizacji, wiec galaz nieostatniej czesci PR go nie zawiera.
 * @param {string} projekt @param {string} zadanie
 * @returns {{ plik: string, galaz: string, tresc: string } | null} null takze poza repo i bez galezi zadania
 */
function smokeZGalezi(projekt, zadanie) {
  const git = (/** @type {string[]} */ ...a) => execFileSync('git', ['-C', projekt, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  // Lokalna galaz ma najnowsze odhaczenia; zdalna ratuje swiezy klon, w ktorym lokalnej jeszcze nie ma.
  for (const galaz of [`feature/${zadanie}`, `origin/feature/${zadanie}`]) {
    try {
      const nazwy = git('ls-tree', '--name-only', `${galaz}:${KATALOG_OPERATORA}`).split('\n').filter(Boolean)
      const plik = najnowszySmoke(nazwy, zadanie)
      if (plik) return { plik, galaz, tresc: git('show', `${galaz}:${plik}`) }
    } catch {
      // Brak galezi albo katalogu operatora: nastepna galaz.
    }
  }
  return null
}

/**
 * Decyzje zadan z archiwum, ktorych nikt nie rozstrzygnal: smoke pominiety albo przerwany zostawia wiersz sekcji decyzji bez dopisku.
 * @param {string} projekt
 * @returns {{ zadanie: string, wiersz: string }[]} wiersz bez „- ” na poczatku
 */
export function decyzjeNierozstrzygniete(projekt) {
  const katalog = join(projekt, KATALOG_ARCHIWUM)
  if (!existsSync(katalog)) return []
  return readdirSync(katalog, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().flatMap((zadanie) => {
    const plik = join(katalog, zadanie, 'known-issues.md')
    if (!existsSync(plik)) return []
    let wSekcji = false
    return readFileSync(plik, 'utf8').replace(/\r\n/g, '\n').split('\n').flatMap((l) => {
      if (l.startsWith('## ')) wSekcji = l.trimEnd() === SEKCJA_DECYZJI
      if (!wSekcji || !l.startsWith('- [DECYZJA') || l.includes('ROZSTRZYGNIĘTA')) return []
      return [{ zadanie, wiersz: l.slice(2).trim() }]
    })
  })
}

/** @param {string} projekt @returns {string | null} repo główne projektu (worktree do niego należy), po dowiązaniach */
export function repoProjektu(projekt) {
  const repo = katalogRepo(projekt)
  return repo && existsSync(repo) ? realpathSync(repo) : repo
}

/**
 * Celowo podłożone usterki tego repo, których nikt nie cofnął. Nieczytelny klucz nie może przejść za brak usterek, więc wraca w `blad`.
 * @param {string} projekt @param {string} [telemetria] katalog kluczy
 * @returns {{ klucze: Array<{ klucz: string, pliki: string[], cofnij: string }>, blad: string | null }}
 */
export function niecofnieteUsterki(projekt, telemetria = KATALOG_KLUCZY) {
  const repo = repoProjektu(projekt)
  /** @type {Array<{ klucz: string, pliki: string[], cofnij: string }>} */
  const klucze = []
  /** @type {string[]} */
  const bledy = []
  const proba = (/** @type {string} */ sciezka, /** @type {() => void} */ odczyt) => {
    try {
      odczyt()
    } catch (blad) {
      bledy.push(`${sciezka}: ${blad instanceof Error ? blad.message : String(blad)}`)
    }
  }
  if (repo && existsSync(telemetria)) {
    proba(telemetria, () => {
      for (const nazwa of readdirSync(telemetria).filter((n) => n.startsWith(PREFIKS_KLUCZA) && n.endsWith('.json')).sort()) {
        const klucz = join(telemetria, nazwa)
        proba(klucz, () => {
          const k = JSON.parse(readFileSync(klucz, 'utf8'))
          if (k?.typ !== TYP_KLUCZA || !Array.isArray(k.pliki)) throw new Error('to nie jest klucz usterek')
          if (k.repo === repo && !k.cofniete) klucze.push({ klucz, pliki: k.pliki.map((/** @type {{ plik: string }} */ p) => p.plik), cofnij: k.cofnij })
        })
      }
    })
  }
  return { klucze, blad: bledy.length ? `nie odczytałem klucza usterek — ${bledy.join('; ')}` : null }
}

/**
 * Punkt 52: `poDeployu` liczyl sie, a nikt go nie czytal — zdanie podaje teraz, ile otwartych pozycji czeka na wdrozenie.
 * Zdanie zaczyna sie zawsze od „Otwarte: ” (archiwizacja przyjmuje tylko taki poczatek).
 * @param {{ smoke: { otwarte: number, poDeployu?: number, przedMergem?: number } | null, odlozone: { otwarte: unknown[] } }} w
 * @returns {string} zdanie do raportu; przy zerze mowi to wprost
 */
export function zdanieOtwartych({ smoke, odlozone }) {
  const n = smoke?.otwarte ?? 0
  const wTym = [smoke?.przedMergem ? `${smoke.przedMergem} przed merge'em` : null, smoke?.poDeployu ? `${smoke.poDeployu} po deployu` : null].filter(Boolean)
  const m = odlozone.otwarte.length
  if (!n && !m) return `Otwarte: brak${smoke ? ' (smoke odhaczony' : ' (bez smoke\'u'}, nic odłożonego).`
  const czesci = [smoke ? `${n} pozycji smoke'u${wTym.length ? ` (w tym ${wTym.join(', ')})` : ''}` : null, `${m} odłożonych (${PLIK_ODLOZONYCH})`].filter(Boolean)
  return `Otwarte: ${czesci.join(', ')}.`
}

/**
 * @param {string} projekt @param {{ zadanie?: string, czesc?: number | null, telemetria?: string }} [o]
 */
export function otwarte(projekt, { zadanie, czesc = null, telemetria } = {}) {
  const sciezkaSmoke = zadanie ? plikSmoke(projekt, zadanie) : null
  const zGalezi = zadanie && !sciezkaSmoke ? smokeZGalezi(projekt, zadanie) : null
  const smoke = sciezkaSmoke
    ? { plik: sciezkaSmoke, ...liczSmoke(readFileSync(join(projekt, sciezkaSmoke), 'utf8'), czesc) }
    : zGalezi ? { plik: zGalezi.plik, galaz: zGalezi.galaz, ...liczSmoke(zGalezi.tresc, czesc) } : null
  const plikOdl = join(projekt, PLIK_ODLOZONYCH)
  const odlozone = { plik: PLIK_ODLOZONYCH, otwarte: existsSync(plikOdl) ? parsujOdlozone(readFileSync(plikOdl, 'utf8')) : [] }
  // Z --zadanie pozycje D<n> liczy juz plik smoke'u tego zadania; bez niego (planowanie, /dev-prep) — decyzje calego archiwum.
  const { klucze, blad } = niecofnieteUsterki(projekt, telemetria)
  return { ok: true, smoke, odlozone, usterki: klucze[0] ?? null, ...(blad ? { usterkiBlad: blad } : {}), ...(zadanie ? {} : { decyzje: decyzjeNierozstrzygniete(projekt) }), zdanie: zdanieOtwartych({ smoke, odlozone }) }
}

// realpath i fileURLToPath: sciezka ze spacja albo polskimi znakami jest w URL-u zakodowana (%20), /var → /private/var.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /** @type {{ projekt?: string, zadanie?: string, czesc?: string, telemetria?: string }} */
  let o = {}
  try {
    o = parseArgs({ options: { projekt: { type: 'string' }, zadanie: { type: 'string' }, czesc: { type: 'string' }, telemetria: { type: 'string' } } }).values
    if (o.zadanie !== undefined && !/^[\w.-]+$/.test(o.zadanie)) throw new Error('zla nazwa --zadanie')
    if (o.czesc !== undefined && !/^[1-9]\d*$/.test(o.czesc)) throw new Error('--czesc: oczekiwany numer czesci')
  } catch (blad) {
    process.stderr.write(`otwarte: ${blad instanceof Error ? blad.message : String(blad)}\nUzycie: otwarte.mjs [--zadanie <nazwa> [--czesc <N>]] [--projekt <katalog>]\n`)
    process.exit(KOD_ZLYCH_ARGUMENTOW)
  }
  try {
    process.stdout.write(`${JSON.stringify(otwarte(o.projekt ?? process.cwd(), { zadanie: o.zadanie, czesc: o.czesc ? Number(o.czesc) : null, telemetria: o.telemetria }))}\n`)
  } catch (blad) {
    process.stdout.write(`${JSON.stringify({ ok: false, wyjatek: blad instanceof Error ? blad.message : String(blad) })}\n`)
    process.exit(KOD_WYJATKU)
  }
}
