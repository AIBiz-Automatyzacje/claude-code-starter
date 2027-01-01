#!/usr/bin/env node
// Skrypt bramek domkniecia fazy (PLAN-POPRAWY P6): deterministyczne bramki mechaniczne zamiast agenta, ktory "gra lintera".
//
// Uzycie:
//   node .claude/scripts/bramki/bramki.mjs --baza <commit sprzed fazy> [--faza N] [--bez-strykera] [--popraw-format] [--projekt <katalog>]
//     (--faza: numer domykanej fazy; bramka akceptacja uruchamia wtedy testy akceptacyjne, ktore maja juz przechodzic)
//     (--bez-strykera: CI projektu; Stryker trwa najdluzej, niczego nie blokuje, a jego liste czyta builder w autopilocie)
//     (--popraw-format: domkniecie fazy; przed bramkami formatuje pliki fazy, wiec porazka formatowania zostaje tylko tam, gdzie formater nie pomogl)
//   node .claude/scripts/bramki/bramki.mjs --dopisz-sume [--projekt <katalog>]   (nowe migracje do supabase/migrations.sum)
//   node .claude/scripts/bramki/bramki.mjs --scal-sume [--projekt <katalog>]     (konflikt rebase'u w supabase/migrations.sum)
//   node .claude/scripts/bramki/bramki.mjs --posprzataj [--baza <commit>] [--projekt <katalog>]   (przed testami: kopia projektu po przerwanym Strykerze)
//   node .claude/scripts/bramki/bramki.mjs --stryker-pliki <a,b> --baza <commit> [--projekt <katalog>]
//     (builder przed oddaniem jednostki: sam Stryker na liniach dodanych w podanych plikach; wynik {stryker: {...}}, kod 0)
//
// Wynik (stdout, JSON): { <bramka>: { status, sekundy, trafienia: [{ plik, linia, regula, opis }], powod?, ostrzezenia?, zastane? } }
//   status: ok | porazka (naprawa w domknieciu) | brak (narzedzie albo dane nieobecne) | blad (narzedzie padlo) | pominieta (nie dotyczy fazy)
//   Stryker, testyUsuniete i kopie sa informacyjne: lista bez porazki. ostrzezenia ESLint i knipa = wejscie code-quality.
//   akceptacja (akceptacja.mjs): testy akceptacyjne i plan zatwierdzone przez operatora; bez manifestu status brak.
// Kod wyjscia: 0 = bez porazki, 1 = co najmniej jedna porazka, 2 = zle argumenty.
// Stan = drzewo robocze (bramki biegna przed commitem domkniecia); baza = commit sprzed fazy.
// Monorepo: z korzenia bramki biegna tez w pakietach zmienionych w fazie, ktore maja wlasne narzedzia; sciezki od korzenia.
// Advisors Supabase nie jest bramka domkniecia (P17): migracji fazy nie ma jeszcze w zadnej bazie — biegnie po db-sync na bazie e2e
// (`e2e.mjs advisors`).

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import { bramkaAkceptacja } from './akceptacja.mjs'
import { zmianyFazy } from './diff.mjs'
import { bramkaEslint } from './eslint.mjs'
import { bramkaFormatowanie, poprawFormatFazy } from './formatowanie.mjs'
import { bramkaKnip } from './knip.mjs'
import { bramkaKopie } from './kopie.mjs'
import { bramkaNiezmiennoscMigracji } from './migracje.mjs'
import { bramkaMigrationsSum, dopiszSume, scalSume } from './migrations-sum.mjs'
import { wykryjNarzedzia } from './narzedzia.mjs'
import { pakietyFazy, scalWyniki } from './pakiety.mjs'
import { bramkaPolskieZnaki } from './polskie-znaki.mjs'
import { bramkaSizeLimit } from './size-limit.mjs'
import { bramkaStacku } from './stack.mjs'
import { KATALOG_ROBOCZY, posprzatajPoStrykerze, strykerJednostki, strykerWKolejce } from './stryker.mjs'
import { bramkaTestyUsuniete } from './testy-usuniete.mjs'
import { bramkaTsc } from './tsc.mjs'
import { TYTUL_OSTRZEZENIA_CI } from './uruchom.mjs'
import { bramkaVitestTypecheck } from './vitest-typecheck.mjs'

const KOD_PORAZKI = 1
// --posprzataj biegnie, gdy zaden builder juz nie pracuje, wiec na Strykera w toku nie ma po co dlugo czekac.
const CZEKANIE_SPRZATANIA_SEKUND = 60
const KOD_ZLYCH_ARGUMENTOW = 2

/** @typedef {import('./uruchom.mjs').WynikBramki} WynikBramki */
/** @typedef {import('./narzedzia.mjs').Narzedzie} Narzedzie */

/**
 * Bramka narzedziowa: brak narzedzia = status brak z powodem z wykrycia, a tam, gdzie narzedzia nie oczekujemy — pominieta.
 * @param {Narzedzie} n
 * @param {(n: { bin: string, konfiguracja: string | null }) => WynikBramki} bramka
 * @returns {WynikBramki}
 */
function zNarzedziem(n, bramka) {
  return n.jest ? bramka(n) : { status: n.nieDotyczy ? 'pominieta' : 'brak', sekundy: null, trafienia: [], powod: n.powod }
}

/**
 * Bramki projektu; pakiety monorepo zmienione w fazie z wlasnymi narzedziami (pakiety.mjs) dostaja osobny przebieg,
 * wynik scalony. Po kolei: typecheck pierwszy (w monorepo buduje typy wspolnych pakietow, bez tego typowany ESLint widzi
 * any), Stryker ostatni (najdluzszy). Czas kazdej bramki mierzony tutaj, takze dla bramek bez narzedzia.
 * @param {string} projekt
 * @param {string} baza
 * @param {number | null} faza numer domykanej fazy albo null
 * @param {{ bezStrykera: boolean, poprawFormat: boolean }} opcje
 * @returns {Promise<Record<string, WynikBramki>>}
 */
async function uruchomBramki(projekt, baza, faza, opcje) {
  const pakiety = pakietyFazy(projekt, zmianyFazy(projekt, baza).pliki)
  for (const k of ['.', ...pakiety]) posprzatajPoStrykerze(join(projekt, k))
  // Formatowanie przesuwa linie, wiec zmiany fazy dla bramek liczymy dopiero po nim.
  const ustawienia = { ...opcje, format: opcje.poprawFormat ? poprawFormatFazy(projekt, baza) : null }
  const zmiany = zmianyFazy(projekt, baza)
  if (!pakiety.length) return bramkiKatalogu(projekt, baza, zmiany, projekt, faza, ustawienia)
  /** @type {[string, Record<string, WynikBramki>][]} */
  const przebiegi = [['.', await bramkiKatalogu(projekt, baza, zmiany, projekt, faza, ustawienia)]]
  for (const k of pakiety) {
    const katalog = join(projekt, k)
    przebiegi.push([k, await bramkiKatalogu(katalog, baza, zmianyFazy(katalog, baza), projekt, faza, ustawienia)])
  }
  return scalWyniki(przebiegi)
}

/**
 * Bramki jednego katalogu (projekt albo pakiet monorepo) po kolei.
 * @param {string} projekt
 * @param {string} baza
 * @param {import('./diff.mjs').ZmianyFazy} zmiany
 * @param {string} korzen projekt z plikiem ustawien (pakiet monorepo go nie ma)
 * @param {number | null} faza
 * @param {{ bezStrykera: boolean, format: WynikBramki | null }} opcje format = wynik formatowania zrobionego przed bramkami
 * @returns {Promise<Record<string, WynikBramki>>}
 */
async function bramkiKatalogu(projekt, baza, zmiany, korzen, faza, { bezStrykera, format }) {
  const n = wykryjNarzedzia(projekt)
  /** @type {[string, () => WynikBramki | Promise<WynikBramki>][]} */
  const kolejka = [
    ['typecheck', () => zNarzedziem(n.tsc, (t) => bramkaTsc(projekt, t))],
    ['eslint', () => zNarzedziem(n.eslint, (t) => bramkaEslint(projekt, t, zmiany))],
    // Skrypty formatowania w pakietach tez uruchamia przebieg korzenia.
    ['formatowanie', () => (projekt === korzen ? format ?? bramkaFormatowanie(projekt, zmiany) : { status: 'pominieta', sekundy: null, trafienia: [], powod: 'formatowanie sprawdza przebieg korzenia projektu' })],
    ['polskieZnaki', () => bramkaPolskieZnaki(projekt, zmiany, korzen)],
    ['testyTypow', () => zNarzedziem(n.vitest, (t) => bramkaVitestTypecheck(projekt, t))],
    ['knip', () => zNarzedziem(n.knip, (t) => bramkaKnip(projekt, t, zmiany))],
    // Kopia moze lezec w innym pakiecie, wiec porownanie obejmuje caly projekt i biegnie raz, w przebiegu korzenia.
    ['kopie', () => (projekt === korzen ? bramkaKopie(korzen, zmiany) : { status: 'pominieta', sekundy: null, trafienia: [], powod: 'kopie szuka przebieg korzenia projektu' })],
    ['sizeLimit', () => zNarzedziem(n.sizeLimit, (t) => bramkaSizeLimit(projekt, t))],
    ['stack', () => bramkaStacku(projekt, zmiany)],
    ['migracje', () => bramkaNiezmiennoscMigracji(projekt, baza)],
    ['migracjeSuma', () => bramkaMigrationsSum(projekt)],
    ['testyUsuniete', () => bramkaTestyUsuniete(projekt, zmiany)],
    // Manifest testow akceptacyjnych jest jeden na projekt, wiec bramka biegnie tylko w przebiegu korzenia.
    ['akceptacja', () => (projekt === korzen ? bramkaAkceptacja(korzen, faza) : { status: 'pominieta', sekundy: null, trafienia: [], powod: 'manifest testow akceptacyjnych jest w korzeniu projektu' })],
    ['stryker', () => (bezStrykera ? { status: 'pominieta', sekundy: null, trafienia: [], powod: 'wylaczona opcja --bez-strykera' } : zNarzedziem(n.stryker, (t) => strykerWKolejce(projekt, t, zmiany)))],
  ]
  /** @type {Record<string, WynikBramki>} */
  const wyniki = {}
  for (const [nazwa, bramka] of kolejka) {
    const start = performance.now()
    const wynik = await bramka()
    wyniki[nazwa] = { ...wynik, sekundy: wynik === format ? wynik.sekundy : Math.round((performance.now() - start) / 100) / 10 }
  }
  return wyniki
}

/**
 * Kontrola, ktora padla (`blad`), nie daje porazki, wiec w CI check jest zielony, choc nikt nic nie sprawdzil. Ostrzezenie idzie na
 * stderr, bo ci.yml zapisuje stdout do pliku, a GitHub czyta polecenia z obu strumieni: dziala tez w projektach ze starsza kopia ci.yml.
 * Po tytule poznaje je ci-pr.mjs (raport /dev-pr).
 * @param {Record<string, WynikBramki>} wyniki
 */
function ostrzezWCi(wyniki) {
  const tresc = (/** @type {string} */ t) => t.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
  for (const [nazwa, w] of Object.entries(wyniki)) {
    if (w.status === 'blad') process.stderr.write(`::warning title=${TYTUL_OSTRZEZENIA_CI}::${tresc(`${nazwa}: ${w.powod ?? 'bez powodu'}`)}\n`)
  }
}

/** @param {string} komunikat @returns {never} */
function zleArgumenty(komunikat) {
  process.stderr.write(`bramki: ${komunikat}\nUzycie: bramki.mjs --baza <commit> [--faza N] [--bez-strykera] [--popraw-format] [--stryker-pliki <a,b>] [--projekt <katalog>] | --dopisz-sume | --scal-sume | --posprzataj [--projekt <katalog>]\n`)
  process.exit(KOD_ZLYCH_ARGUMENTOW)
}

/**
 * Tryb buildera: Stryker dla plikow jednej jednostki. Informacyjny jak bramka stryker, wiec bez porazki.
 * @param {string} projekt
 * @param {string} baza
 * @param {string[]} pliki
 * @returns {{ stryker: WynikBramki }}
 */
function strykerDlaPlikow(projekt, baza, pliki) {
  const n = wykryjNarzedzia(projekt)
  const start = performance.now()
  const wynik = zNarzedziem(n.stryker, (t) => strykerJednostki(projekt, t, zmianyFazy(projekt, baza), pliki))
  return { stryker: { ...wynik, sekundy: Math.round((performance.now() - start) / 100) / 10 } }
}

/**
 * Kopia projektu w `.stryker-tmp/` ma wlasne pliki testow, wiec runner bez wykluczenia uruchamia je razem z testami projektu.
 * @param {string} projekt
 * @param {string | undefined} baza commit sprzed fazy; z nim sprzatane sa tez pakiety monorepo zmienione w fazie
 * @returns {{ usuniete: string[], zostaly: string[] }} katalogi wzgledem projektu; zostaly = Stryker jeszcze pracuje
 */
function posprzataj(projekt, baza) {
  const katalogi = ['.', ...(baza ? pakietyFazy(projekt, zmianyFazy(projekt, baza).pliki) : [])].filter((k) => existsSync(join(projekt, k, KATALOG_ROBOCZY)))
  for (const k of katalogi) posprzatajPoStrykerze(join(projekt, k), { czekajSekund: CZEKANIE_SPRZATANIA_SEKUND })
  const jest = (/** @type {string} */ k) => existsSync(join(projekt, k, KATALOG_ROBOCZY))
  return { usuniete: katalogi.filter((k) => !jest(k)), zostaly: katalogi.filter(jest) }
}

/** @returns {{ baza: string | undefined, projekt: string, dopiszSume: boolean, scalSume: boolean, posprzataj: boolean, strykerPliki: string[] | null, faza: number | null, bezStrykera: boolean, poprawFormat: boolean }} */
function argumenty() {
  try {
    const { values } = parseArgs({ options: { baza: { type: 'string' }, projekt: { type: 'string' }, 'dopisz-sume': { type: 'boolean' }, 'scal-sume': { type: 'boolean' }, posprzataj: { type: 'boolean' }, 'stryker-pliki': { type: 'string' }, faza: { type: 'string' }, 'bez-strykera': { type: 'boolean' }, 'popraw-format': { type: 'boolean' } } })
    const strykerPliki = values['stryker-pliki'] === undefined ? null : values['stryker-pliki'].split(',').map((p) => p.trim()).filter(Boolean)
    const faza = values.faza === undefined ? null : Number(values.faza)
    if (faza !== null && !Number.isInteger(faza)) return zleArgumenty('--faza musi byc liczba calkowita')
    return { baza: values.baza, projekt: values.projekt ?? process.cwd(), dopiszSume: values['dopisz-sume'] ?? false, scalSume: values['scal-sume'] ?? false, posprzataj: values.posprzataj ?? false, strykerPliki, faza, bezStrykera: values['bez-strykera'] ?? false, poprawFormat: values['popraw-format'] ?? false }
  } catch (e) {
    if (!(e instanceof TypeError)) throw e
    return zleArgumenty(e.message)
  }
}

const a = argumenty()
if (a.dopiszSume) {
  process.stdout.write(`${JSON.stringify({ dopisane: dopiszSume(a.projekt) })}\n`)
} else if (a.scalSume) {
  process.stdout.write(`${JSON.stringify(scalSume(a.projekt))}\n`)
} else if (a.posprzataj) {
  process.stdout.write(`${JSON.stringify(posprzataj(a.projekt, a.baza))}\n`)
} else if (a.strykerPliki) {
  if (!a.baza) zleArgumenty('brak --baza (commit sprzed fazy)')
  if (!a.strykerPliki.length) zleArgumenty('pusta lista --stryker-pliki')
  try {
    process.stdout.write(`${JSON.stringify(strykerDlaPlikow(a.projekt, a.baza, a.strykerPliki), null, 1)}\n`)
  } catch (e) {
    if (!(e instanceof Error && /baza fazy/.test(e.message))) throw e
    zleArgumenty(e.message)
  }
} else {
  if (!a.baza) zleArgumenty('brak --baza (commit sprzed fazy)')
  /** @type {Record<string, WynikBramki>} */
  let wyniki
  try {
    wyniki = await uruchomBramki(a.projekt, a.baza, a.faza, a)
  } catch (e) {
    if (!(e instanceof Error && /baza fazy/.test(e.message))) throw e
    zleArgumenty(e.message)
  }
  process.stdout.write(`${JSON.stringify(wyniki, null, 1)}\n`)
  if (process.env.GITHUB_ACTIONS === 'true') ostrzezWCi(wyniki)
  if (Object.values(wyniki).some((w) => w.status === 'porazka')) process.exitCode = KOD_PORAZKI
}
