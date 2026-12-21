#!/usr/bin/env node
// Testy akceptacyjne zatwierdzone przez operatora (lista wdrozen 2026-12-21, punkt 6). Operator przed autopilotem zatwierdza maly
// zestaw testow akceptacyjnych i tresc planu. Manifest `.claude/akceptacja.json` trzyma skrot kazdego pliku i odcisk planu.
// Hook blokady-bramek nie pozwala Claude'owi zmienic tych plikow ani manifestu, a bramka `akceptacja` w domknieciu fazy
// i w kontroli naprawy sprawdza skroty (takze po zmianie zrobionej skryptem, ktorej hook nie widzi) i uruchamia testy,
// ktore maja juz przechodzic. Testow jednostkowych blokada nie dotyczy: pisze je builder.
//
// Skad to: w runie Vibersi 20 z 57 commitow naprawy zmienialo linie asercji istniejacego testu, a zmiana planu w trakcie runu
// dawala tylko uwage na starcie nastepnego. Sprawdzian, ktory moze zmienic oceniany, przestaje sprawdzac.
//
// Uzycie (zatwierdz i zdejmij uruchamia operator w terminalu projektu; hook odrzuca je w narzedziu Bash):
//   node .claude/scripts/bramki/akceptacja.mjs zatwierdz [--katalog tests/akceptacja] [--pliki a,b] [--plan docs/plans/x.md]
//        [--komenda "pnpm vitest run"] [--projekt <katalog>]
//   node .claude/scripts/bramki/akceptacja.mjs sprawdz [--faza N] [--projekt <katalog>]   (kod 1 przy porazce)
//   node .claude/scripts/bramki/akceptacja.mjs status [--projekt <katalog>]
//   node .claude/scripts/bramki/akceptacja.mjs zdejmij [--projekt <katalog>]
//
// Kiedy test ma przechodzic: linia `akceptacja-faza: N` w pierwszych 10 liniach pliku = od domkniecia fazy N; bez tej linii
// = przy kazdym domknieciu (straznik zachowania, ktorego zadanie nie moze zepsuc). Komenda z manifestu dostaje liste plikow.

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { odciskPlanu } from '../plan/spojnosc.mjs'
import { zUkosnikami } from '../system/platforma.mjs'

export const PLIK_MANIFESTU = '.claude/akceptacja.json'
export const KATALOG_DOMYSLNY = 'tests/akceptacja'
const WERSJA = 1
const SUFIT_SEKUND = 600
const LINIE_ZNACZNIKA = 10
const ZNACZNIK_FAZY = /akceptacja-faza:\s*(\d+)/
const DLUGOSC_WYJSCIA = 600
const KOD_PORAZKI = 1
const KOD_ZLYCH_ARGUMENTOW = 2

/** @typedef {import('./uruchom.mjs').WynikBramki} WynikBramki */
/** @typedef {import('./uruchom.mjs').Trafienie} Trafienie */
/** @typedef {{ plik: string, sha256: string, faza: number | null }} PlikAkceptacji */
/** @typedef {{ wersja: number, zatwierdzono: string, komenda: string | null, plan: { plik: string, odcisk: string } | null, pliki: PlikAkceptacji[] }} Manifest */

/** @param {string} tresc @returns {string} skrot tresci bez roznic konca linii (checkout na Windows nie zmienia skrotu) */
export function skrotTresci(tresc) {
  return createHash('sha256').update(tresc.replace(/\r\n/g, '\n')).digest('hex')
}

/** @param {string} tresc @returns {number | null} faza, od ktorej test ma przechodzic */
export function fazaZTresci(tresc) {
  const m = ZNACZNIK_FAZY.exec(tresc.split('\n').slice(0, LINIE_ZNACZNIKA).join('\n'))
  return m ? Number(m[1]) : null
}

/** @param {string} projekt @returns {Manifest | null} null = brak manifestu; nieczytelny manifest rzuca blad */
export function wczytajManifest(projekt) {
  const plik = join(projekt, PLIK_MANIFESTU)
  if (!existsSync(plik)) return null
  /** @type {Manifest} */
  const m = JSON.parse(readFileSync(plik, 'utf8'))
  if (!m || !Array.isArray(m.pliki)) throw new SyntaxError(`${PLIK_MANIFESTU}: brak listy pliki`)
  return m
}

/** @param {string} projekt @param {string} katalog @returns {string[]} pliki katalogu (rekurencyjnie), sciezki wzgledem projektu */
function plikiKatalogu(projekt, katalog) {
  const pelny = join(projekt, katalog)
  if (!existsSync(pelny) || !statSync(pelny).isDirectory()) return []
  return readdirSync(pelny, { withFileTypes: true })
    .flatMap((w) => (w.isDirectory() ? plikiKatalogu(projekt, join(katalog, w.name)) : w.isFile() ? [zUkosnikami(relative(projekt, join(pelny, w.name)))] : []))
    .sort()
}

/**
 * @param {string} projekt
 * @param {{ pliki: string[], plan: string | null, komenda: string | null, teraz: Date }} o
 * @returns {Manifest}
 */
export function zbudujManifest(projekt, o) {
  const brakujace = [...o.pliki, ...(o.plan ? [o.plan] : [])].filter((p) => !existsSync(join(projekt, p)))
  if (brakujace.length) throw new Error(`nie ma pliku: ${brakujace.join(', ')}`)
  return {
    wersja: WERSJA,
    zatwierdzono: o.teraz.toISOString(),
    komenda: o.komenda,
    plan: o.plan ? { plik: o.plan, odcisk: odciskPlanu(readFileSync(join(projekt, o.plan), 'utf8')) } : null,
    pliki: [...new Set(o.pliki)].sort().map((plik) => {
      const tresc = readFileSync(join(projekt, plik), 'utf8')
      return { plik, sha256: skrotTresci(tresc), faza: fazaZTresci(tresc) }
    }),
  }
}

/**
 * Roznice miedzy manifestem a dyskiem: test zmieniony albo usuniety, plan zmieniony poza checkboxami i sekcja decyzji z realizacji.
 * @param {string} projekt
 * @param {Manifest} m
 * @returns {Trafienie[]}
 */
export function naruszeniaManifestu(projekt, m) {
  /** @type {Trafienie[]} */
  const trafienia = []
  for (const p of m.pliki) {
    const pelny = join(projekt, p.plik)
    if (!existsSync(pelny)) {
      trafienia.push({ plik: p.plik, linia: null, regula: 'akceptacja/usuniety', opis: 'zatwierdzony test akceptacyjny zniknal: przywroc plik z gita (git checkout <commit sprzed zmiany> -- <plik>)' })
    } else if (skrotTresci(readFileSync(pelny, 'utf8')) !== p.sha256) {
      trafienia.push({ plik: p.plik, linia: null, regula: 'akceptacja/zmieniony', opis: 'zatwierdzony test akceptacyjny ma inna tresc niz przy zatwierdzeniu: przywroc plik z gita i napraw implementacje; zmiane testu zatwierdza operator' })
    }
  }
  if (m.plan) {
    const pelny = join(projekt, m.plan.plik)
    if (!existsSync(pelny)) {
      trafienia.push({ plik: m.plan.plik, linia: null, regula: 'akceptacja/plan', opis: 'zatwierdzony plan zniknal: przywroc plik z gita' })
    } else if (odciskPlanu(readFileSync(pelny, 'utf8')) !== m.plan.odcisk) {
      trafienia.push({ plik: m.plan.plik, linia: null, regula: 'akceptacja/plan', opis: 'tresc planu zmieniona po zatwierdzeniu (poza checkboxami i sekcja „Decyzje z realizacji”): przywroc tresc z gita, a decyzje korygujaca plan zapisz w tej sekcji' })
    }
  }
  return trafienia
}

/**
 * @param {Manifest} m
 * @param {number | null} faza faza wlasnie domykana; null = nieznana (kontrola naprawy)
 * @returns {string[]} pliki, ktore maja juz przechodzic
 */
export function plikiDoUruchomienia(m, faza) {
  return m.pliki.filter((p) => p.faza === null || (faza !== null && p.faza <= faza)).map((p) => p.plik)
}

/**
 * Bramka domkniecia: skroty zatwierdzonych plikow, odcisk planu i uruchomienie testow, ktore maja juz przechodzic.
 * @param {string} projekt
 * @param {number | null} faza
 * @returns {WynikBramki}
 */
export function bramkaAkceptacja(projekt, faza) {
  /** @type {Manifest | null} */
  let m
  try {
    m = wczytajManifest(projekt)
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return { status: 'porazka', sekundy: null, trafienia: [{ plik: PLIK_MANIFESTU, linia: null, regula: 'akceptacja/manifest', opis: `manifest nieczytelny (${e.message}): przywroc plik z gita` }] }
  }
  if (!m) return { status: 'brak', sekundy: null, trafienia: [], powod: `brak ${PLIK_MANIFESTU}: operator nie zatwierdzil testow akceptacyjnych w tym projekcie` }
  const naruszenia = naruszeniaManifestu(projekt, m)
  if (naruszenia.length) return { status: 'porazka', sekundy: null, trafienia: naruszenia }
  const pliki = plikiDoUruchomienia(m, faza)
  if (!m.komenda) return { status: 'ok', sekundy: null, trafienia: [], powod: `skroty zgodne (${m.pliki.length} plikow); manifest bez komendy, wiec testy akceptacyjne biegna tylko ze zwyklym zestawem` }
  if (!pliki.length) return { status: 'ok', sekundy: null, trafienia: [], powod: `skroty zgodne (${m.pliki.length} plikow); zaden test nie ma jeszcze przechodzic${faza === null ? ' (faza nieznana)' : ` po fazie ${faza}`}` }
  const start = performance.now()
  const p = spawnSync(`${m.komenda} ${pliki.map((x) => JSON.stringify(x)).join(' ')}`, { cwd: projekt, shell: true, encoding: 'utf8', timeout: SUFIT_SEKUND * 1000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024 })
  const sekundy = Math.round((performance.now() - start) / 100) / 10
  if (p.error) return { status: 'blad', sekundy, trafienia: [], powod: `komenda testow akceptacyjnych nie skonczyla sie (${p.error.message})` }
  if (p.status === 0) return { status: 'ok', sekundy, trafienia: [], powod: `przechodzi ${pliki.length} z ${m.pliki.length} zatwierdzonych plikow testow` }
  const wyjscie = `${p.stdout ?? ''}\n${p.stderr ?? ''}`.trim().slice(-DLUGOSC_WYJSCIA)
  return { status: 'porazka', sekundy, trafienia: [{ plik: null, linia: null, regula: 'akceptacja/test', opis: `testy akceptacyjne nie przechodza (${pliki.join(', ')}): napraw implementacje, testu nie zmieniasz. Koniec wyjscia: ${wyjscie}` }] }
}

/** @param {string} komunikat @returns {never} */
function zleArgumenty(komunikat) {
  process.stderr.write(`akceptacja: ${komunikat}\nUzycie: akceptacja.mjs zatwierdz [--katalog <k>] [--pliki a,b] [--plan <plik>] [--komenda "<komenda>"] | sprawdz [--faza N] | status | zdejmij  [--projekt <katalog>]\n`)
  process.exit(KOD_ZLYCH_ARGUMENTOW)
}

/**
 * Zatwierdzenie: nowe skroty wszystkich plikow. Plan i komenda zostaja z poprzedniego manifestu, gdy operator ich nie poda.
 * @param {string} projekt
 * @param {{ katalog?: string, pliki?: string, plan?: string, komenda?: string }} op
 * @returns {Manifest}
 */
export function zatwierdz(projekt, op) {
  /** @type {Manifest | null} */
  let stary = null
  try {
    stary = wczytajManifest(projekt)
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
  }
  const zListy = (op.pliki ?? '').split(',').map((p) => p.trim().replace(/^\.\//, '')).filter(Boolean)
  const pliki = [...plikiKatalogu(projekt, op.katalog ?? KATALOG_DOMYSLNY), ...zListy]
  const plan = op.plan ?? stary?.plan?.plik ?? null
  if (!pliki.length && !plan) throw new Error(`nie ma czego zatwierdzac: katalog ${op.katalog ?? KATALOG_DOMYSLNY} jest pusty, a --pliki i --plan nie podano`)
  const manifest = zbudujManifest(projekt, { pliki, plan, komenda: op.komenda ?? stary?.komenda ?? null, teraz: new Date() })
  writeFileSync(join(projekt, PLIK_MANIFESTU), `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /** @type {ReturnType<typeof parseArgs>} */
  let a
  try {
    a = parseArgs({ allowPositionals: true, options: { projekt: { type: 'string' }, katalog: { type: 'string' }, pliki: { type: 'string' }, plan: { type: 'string' }, komenda: { type: 'string' }, faza: { type: 'string' } } })
  } catch (e) {
    if (!(e instanceof TypeError)) throw e
    zleArgumenty(e.message)
  }
  const tekst = (/** @type {string} */ n) => (typeof a.values[n] === 'string' ? String(a.values[n]) : undefined)
  const projekt = resolve(tekst('projekt') ?? process.cwd())
  const [tryb] = a.positionals
  if (tryb === 'zatwierdz') {
    try {
      const m = zatwierdz(projekt, { katalog: tekst('katalog'), pliki: tekst('pliki'), plan: tekst('plan'), komenda: tekst('komenda') })
      process.stdout.write(`${JSON.stringify({ zatwierdzono: m.zatwierdzono, pliki: m.pliki.map((p) => `${p.plik}${p.faza === null ? '' : ` (od fazy ${p.faza})`}`), plan: m.plan?.plik ?? null, komenda: m.komenda }, null, 1)}\n`)
    } catch (e) {
      if (!(e instanceof Error)) throw e
      zleArgumenty(e.message)
    }
  } else if (tryb === 'sprawdz') {
    const faza = tekst('faza') === undefined ? null : Number(tekst('faza'))
    if (faza !== null && !Number.isInteger(faza)) zleArgumenty('--faza musi byc liczba calkowita')
    const wynik = bramkaAkceptacja(projekt, faza)
    process.stdout.write(`${JSON.stringify({ akceptacja: wynik }, null, 1)}\n`)
    if (wynik.status === 'porazka') process.exitCode = KOD_PORAZKI
  } else if (tryb === 'status') {
    const m = wczytajManifest(projekt)
    process.stdout.write(`${JSON.stringify(m ? { zatwierdzono: m.zatwierdzono, pliki: m.pliki.length, plan: m.plan?.plik ?? null, komenda: m.komenda, naruszenia: naruszeniaManifestu(projekt, m) } : { zatwierdzono: null }, null, 1)}\n`)
  } else if (tryb === 'zdejmij') {
    rmSync(join(projekt, PLIK_MANIFESTU), { force: true })
    process.stdout.write(`${JSON.stringify({ zdjeto: true })}\n`)
  } else {
    zleArgumenty(`nieznany tryb: ${tryb ?? '(brak)'}`)
  }
}
