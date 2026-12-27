#!/usr/bin/env node
// Testy niestabilne (punkt 8 pakietu testow): pliki testow, ktore w runach autopilota padly na bledzie infrastruktury
// workera i przeszly w izolacji (adnotacja „flake-infra: <plik>”) albo padly w walidacji koncowej i przeszly w powtorce. Jeden flake to szum; ten sam plik w PROG_RUNOW roznych
// runach projektu to test do naprawy. Tylko odczyt telemetrii — pole `niestabilne_testy` rekordu `run` (run.mjs).
//
// Uzycie:
//   node .claude/scripts/telemetria/niestabilne.mjs [--biezace <plik,plik>] [--projekt <katalog>] [--telemetria <plik jsonl>]
//
// --biezace: pliki z flake'iem w runie, ktory jeszcze trwa (jego rekordu nie ma w telemetrii) — wynik podaje tylko je,
//   kazdy z runami liczonymi razem z biezacym. Bez --biezace: wszystkie pliki z historii projektu.
// Wynik (stdout, JSON): { projekt, prog, pliki: [{ plik, runy, ostatni, doNaprawy }] }, najpierw najczesciej niestabilne.
// Kod wyjscia: 0 = wynik, 1 = blad (JSON { blad }), 2 = zle argumenty.

import { existsSync, realpathSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { PLIK_DANYCH } from './zapis.mjs'
import { czytajJsonl } from './zrodla.mjs'

// Dwa rozne runy: jeden flake moze byc przypadkiem (przeciazona maszyna), drugi w innym runie to wzorzec.
export const PROG_RUNOW = 2
const BIEZACY = '(biezacy run)'
const KOD_BLEDU = 1
const KOD_ZLYCH_ARGUMENTOW = 2

/** @typedef {{ plik: string, runy: number, ostatni: string | null, doNaprawy: boolean }} Niestabilny */

/**
 * Liczy rozne runy autopilota projektu z flake'iem na kazdym pliku. Kolektor dopisuje kolejne wersje rekordu tego samego runu
 * (klucz), wiec liczy sie klucz, nie wpis. Tozsamosc projektu = nazwa katalogu, jak w telemetrii i w ogrodzie (prog.mjs).
 * @param {Iterable<Record<string, unknown>>} wpisy
 * @param {{ projekt: string, biezace?: string[] | null }} filtr
 * @returns {Niestabilny[]}
 */
export function niestabilneZWpisow(wpisy, filtr) {
  /** @type {Map<string, { runy: Set<string>, ostatni: string | null }>} */
  const poPliku = new Map()
  const dodaj = (/** @type {string} */ plik, /** @type {string} */ klucz, /** @type {string | null} */ start) => {
    const wpis = poPliku.get(plik) ?? { runy: new Set(), ostatni: null }
    wpis.runy.add(klucz)
    if (start && (!wpis.ostatni || start > wpis.ostatni)) wpis.ostatni = start
    poPliku.set(plik, wpis)
  }
  for (const r of wpisy) {
    if (r.typ !== 'run' || r.workflow !== 'dev-autopilot' || r.projekt !== filtr.projekt) continue
    if (!Array.isArray(r.niestabilne_testy)) continue
    const klucz = typeof r.klucz === 'string' ? r.klucz : String(r.run)
    const start = typeof r.start === 'string' ? r.start : null
    for (const plik of r.niestabilne_testy) if (typeof plik === 'string' && plik) dodaj(plik, klucz, start)
  }
  const biezace = filtr.biezace ?? null
  for (const plik of biezace ?? []) dodaj(plik, BIEZACY, null)
  const pliki = biezace ? [...new Set(biezace)] : [...poPliku.keys()]
  return pliki
    .map((plik) => {
      const w = poPliku.get(plik) ?? { runy: new Set(), ostatni: null }
      return { plik, runy: w.runy.size, ostatni: w.ostatni, doNaprawy: w.runy.size >= PROG_RUNOW }
    })
    .sort((a, b) => b.runy - a.runy || a.plik.localeCompare(b.plik))
}

/**
 * @param {{ projekt: string, biezace: string[] | null, telemetria: string }} op
 */
export function niestabilneProjektu(op) {
  const projekt = basename(resolve(op.projekt))
  const wpisy = existsSync(op.telemetria) ? czytajJsonl(op.telemetria).wpisy : []
  return { projekt, prog: PROG_RUNOW, pliki: niestabilneZWpisow(wpisy, { projekt, biezace: op.biezace }) }
}

function glowna() {
  /** @type {ReturnType<typeof parseArgs>} */
  let argumenty
  try {
    argumenty = parseArgs({
      options: {
        projekt: { type: 'string', default: process.cwd() },
        biezace: { type: 'string' },
        telemetria: { type: 'string', default: PLIK_DANYCH },
      },
    })
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`)
    process.stderr.write('Uzycie: niestabilne.mjs [--biezace <plik,plik>] [--projekt <katalog>] [--telemetria <plik>]\n')
    return KOD_ZLYCH_ARGUMENTOW
  }
  const { values } = argumenty
  const biezace = typeof values.biezace === 'string' ? values.biezace.split(',').map((p) => p.trim()).filter(Boolean) : null
  try {
    const wynik = niestabilneProjektu({ projekt: String(values.projekt), biezace, telemetria: String(values.telemetria) })
    process.stdout.write(`${JSON.stringify(wynik)}\n`)
    return 0
  } catch (e) {
    process.stdout.write(`${JSON.stringify({ blad: e instanceof Error ? e.message : String(e) })}\n`)
    return KOD_BLEDU
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = glowna()
}
