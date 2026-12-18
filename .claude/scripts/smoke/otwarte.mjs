#!/usr/bin/env node
// Otwarte sprawy po automacie (punkt 40, krok 6; punkt 45). Raport konczyl sie zdaniem modelu „zamkniete w calosci”, choc smoke
// mial nieodhaczone pozycje, a sprawy odlozone w smoke'u nie trafialy nigdzie dalej. Skrypt liczy z plikow, nie z pamieci sesji:
// - pozycje smoke'u zadania: nieodhaczone checkboxy najnowszego `docs/operator/<data>-<zadanie>-smoke.md` (osobno te z dopiskiem
//   „po deployu”, ktore z definicji czekaja na wdrozenie; ich tresc w `poDeployuLista` dla raportu po merge'u — punkt 62);
// - sprawy odlozone projektu: nieodhaczone linie `- [ ] [etap: <etykieta>] …` w `docs/operator/odlozone.md` (format skilla /dev-smoke).
// - decyzje poprzednich zadan bez rozstrzygniecia (weryfikacja partii, punkt 52): wiersze `- [DECYZJA …` sekcji „## Decyzje operatora”
//   w `docs/completed/*/known-issues.md` bez dopisku „ROZSTRZYGNIĘTA” (smoke pominiety albo przerwany) — tylko bez --zadanie.
// - strażnik pomiaru pominięć: `usterki` = klucz z katalogu telemetrii, którego celowo podłożonych usterek nikt nie cofnął.
//   Polecenie cofnięcia skrypt przepisuje z klucza; w wariancie bez tego pomiaru klucz nie powstaje i pole jest puste.
// Czytaja go raporty (autopilot, archiwizacja, /dev-pr), bramka gotowosci planu i /dev-prep.
//
// Uzycie (z katalogu projektu albo z --projekt <katalog>):
//   otwarte.mjs [--zadanie <nazwa>]     bez --zadanie: tylko sprawy odlozone
// Wynik: JSON w jednej linii { ok, smoke: { plik, otwarte, poDeployu, poDeployuLista } | null, odlozone: { plik, otwarte: [{ linia, etap, tresc }] },
// usterki: { klucz, pliki, cofnij } | null, usterkiBlad?: string (klucza nie dało się odczytać), decyzje?: [{ zadanie, wiersz }] (tylko bez --zadanie), zdanie }. Nadpisanie katalogu
// kluczy (testy): --telemetria <katalog>. Kod wyjscia: 0 = ok, 2 = zle argumenty, 3 = wyjatek.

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

/**
 * @param {string} tresc zawartosc pliku smoke'u
 * @returns {{ otwarte: number, poDeployu: number, poDeployuLista: string[] }} nieodhaczone checkboxy; poDeployu = te z dopiskiem
 *   „po deployu”, poDeployuLista = ich tresc bez znacznika checkboxa (raport /dev-pr po merge'u wypisuje, co czeka na wdrozenie)
 */
export function liczSmoke(tresc) {
  const linie = tresc.replace(/\r\n/g, '\n').split('\n').filter((l) => /^\s*- \[ \]/.test(l))
  const poDeployu = linie.filter((l) => /po deployu/i.test(l)).map((l) => l.replace(/^\s*- \[ \]\s*/, '').trim())
  return { otwarte: linie.length, poDeployu: poDeployu.length, poDeployuLista: poDeployu }
}

/** @param {string} projekt @param {string} zadanie @returns {string | null} najnowszy plik smoke'u zadania wzgledem projektu */
export function plikSmoke(projekt, zadanie) {
  const katalog = join(projekt, KATALOG_OPERATORA)
  if (!existsSync(katalog)) return null
  // Data i dokladnie nazwa zadania: „maly-sklep” nie jest smoke'iem zadania „sklep”.
  const nazwy = readdirSync(katalog).filter((n) => /^\d{4}-\d{2}-\d{2}-/.test(n) && n.slice(11) === `${zadanie}-smoke.md`).sort()
  const ostatni = nazwy.at(-1)
  return ostatni ? `${KATALOG_OPERATORA}/${ostatni}` : null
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
 * @param {{ smoke: { otwarte: number, poDeployu?: number } | null, odlozone: { otwarte: unknown[] } }} w
 * @returns {string} zdanie do raportu; przy zerze mowi to wprost
 */
export function zdanieOtwartych({ smoke, odlozone }) {
  const n = smoke?.otwarte ?? 0
  const k = smoke?.poDeployu ?? 0
  const m = odlozone.otwarte.length
  if (!n && !m) return `Otwarte: brak${smoke ? ' (smoke odhaczony' : ' (bez smoke\'u'}, nic odłożonego).`
  const czesci = [smoke ? `${n} pozycji smoke'u${k > 0 ? ` (w tym ${k} po deployu)` : ''}` : null, `${m} odłożonych (${PLIK_ODLOZONYCH})`].filter(Boolean)
  return `Otwarte: ${czesci.join(', ')}.`
}

/**
 * @param {string} projekt @param {{ zadanie?: string, telemetria?: string }} [o]
 */
export function otwarte(projekt, { zadanie, telemetria } = {}) {
  const sciezkaSmoke = zadanie ? plikSmoke(projekt, zadanie) : null
  const smoke = sciezkaSmoke ? { plik: sciezkaSmoke, ...liczSmoke(readFileSync(join(projekt, sciezkaSmoke), 'utf8')) } : null
  const plikOdl = join(projekt, PLIK_ODLOZONYCH)
  const odlozone = { plik: PLIK_ODLOZONYCH, otwarte: existsSync(plikOdl) ? parsujOdlozone(readFileSync(plikOdl, 'utf8')) : [] }
  // Z --zadanie pozycje D<n> liczy juz plik smoke'u tego zadania; bez niego (planowanie, /dev-prep) — decyzje calego archiwum.
  const { klucze, blad } = niecofnieteUsterki(projekt, telemetria)
  return { ok: true, smoke, odlozone, usterki: klucze[0] ?? null, ...(blad ? { usterkiBlad: blad } : {}), ...(zadanie ? {} : { decyzje: decyzjeNierozstrzygniete(projekt) }), zdanie: zdanieOtwartych({ smoke, odlozone }) }
}

// realpath i fileURLToPath: sciezka ze spacja albo polskimi znakami jest w URL-u zakodowana (%20), /var → /private/var.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /** @type {{ projekt?: string, zadanie?: string, telemetria?: string }} */
  let o = {}
  try {
    o = parseArgs({ options: { projekt: { type: 'string' }, zadanie: { type: 'string' }, telemetria: { type: 'string' } } }).values
    if (o.zadanie !== undefined && !/^[\w.-]+$/.test(o.zadanie)) throw new Error('zla nazwa --zadanie')
  } catch (blad) {
    process.stderr.write(`otwarte: ${blad instanceof Error ? blad.message : String(blad)}\nUzycie: otwarte.mjs [--zadanie <nazwa>] [--projekt <katalog>]\n`)
    process.exit(KOD_ZLYCH_ARGUMENTOW)
  }
  try {
    process.stdout.write(`${JSON.stringify(otwarte(o.projekt ?? process.cwd(), { zadanie: o.zadanie, telemetria: o.telemetria }))}\n`)
  } catch (blad) {
    process.stdout.write(`${JSON.stringify({ ok: false, wyjatek: blad instanceof Error ? blad.message : String(blad) })}\n`)
    process.exit(KOD_WYJATKU)
  }
}
