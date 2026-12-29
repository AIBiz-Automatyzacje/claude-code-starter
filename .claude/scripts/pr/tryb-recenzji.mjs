#!/usr/bin/env node
// Tryb recenzji PR projektu (znaleziska szablonu, punkt 39): z botem (CodeRabbit) albo bez bota.
//
// CodeRabbit jest opcjonalny (decyzja operatora 2026-11-08), ale braku bota nie da sie wykryc: brak `.coderabbit.yaml` ani brak
// check-runu po pushu nie dowodza, ze aplikacji nie ma (bot bywa wstrzymany, pomija PR, wyczerpal limit). Wybor zapisuje
// operator raz, w pliku projektu `.claude/projekt.json`. Szablon tego pliku nie dostarcza, wiec /sync-template go nie nadpisuje.
// Czytaja go: /dev-pr (tryb bez bota), /dev-plan i archiwizacja (prog 150 plikow to limit recenzji bota), doctor.
//
// Uzycie (z katalogu projektu albo z --projekt <katalog>):
//   tryb-recenzji.mjs                     odczyt: { recenzjaPr: "bot" | "bez-bota", plik, konfigBota, blad }
//   tryb-recenzji.mjs --ustaw bez-bota    zapis pola recenzjaPr w .claude/projekt.json (inne pola pliku zostaja); commit robi wolajacy
//   tryb-recenzji.mjs --ustaw bot
//   tryb-recenzji.mjs --prosby tak|nie    zapis pola prosbyDoBota: stala odpowiedz operatora, czy sesja sama prosi bota po limicie planu
//   tryb-recenzji.mjs --strona <adres> --widac <co>   zapis pola stronaPoWdrozeniu; --strona brak = operator nie ma takiej strony
//   tryb-recenzji.mjs --zadanie <zadanie> odczyt; stalej odpowiedzi, ktorej nie ma w drzewie, szuka na galezi feature/<zadanie>
//                                         (PR w czesciach: zapis jedzie na glowna dopiero z ostatnia czescia)
// Odczyt podaje tez prosbyDoBota (true | false | null = nie pytano) i stronaPoWdrozeniu ({ adres, widac } | "brak" | null = nie pytano).
// Wynik: JSON w jednej linii. Kod wyjscia: 0 = ok, 1 = plik ustawien nieczytelny, 2 = zle argumenty.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { PLIK_USTAWIEN, ustawieniaProjektu } from '../stack/ustawienia-projektu.mjs'

export { PLIK_USTAWIEN }
export const TRYBY_RECENZJI = /** @type {const} */ (['bot', 'bez-bota'])
const PLIK_KONFIGU_BOTA = '.coderabbit.yaml'

/** @typedef {{ recenzjaPr: 'bot' | 'bez-bota', plik: boolean, konfigBota: boolean, blad: string | null }} TrybRecenzji */

/**
 * Brak pliku, brak pola i plik nieczytelny daja „bot”: bramki recenzji bota zostaja, dopoki operator jawnie ich nie zdejmie.
 * @param {string} projekt
 * @returns {TrybRecenzji}
 */
export function trybRecenzji(projekt) {
  const { dane, plik, blad } = ustawieniaProjektu(projekt)
  const konfigBota = existsSync(join(projekt, PLIK_KONFIGU_BOTA))
  const wartosc = dane.recenzjaPr
  if (blad) return { recenzjaPr: 'bot', plik, konfigBota, blad }
  if (wartosc === undefined) return { recenzjaPr: 'bot', plik, konfigBota, blad: null }
  if (wartosc !== 'bot' && wartosc !== 'bez-bota') {
    return { recenzjaPr: 'bot', plik, konfigBota, blad: `${PLIK_USTAWIEN}: recenzjaPr = ${JSON.stringify(wartosc)} — dozwolone: ${TRYBY_RECENZJI.join(', ')}` }
  }
  return { recenzjaPr: wartosc, plik, konfigBota, blad: null }
}

/** @typedef {{ adres: string, widac: string } | 'brak'} Strona */

/**
 * Adres trafia do repo i do raportow, wiec bez hasla i bez parametrow, w ktorych bywa token.
 * @param {string} adres
 * @returns {string | null} powod odmowy
 */
export function bladAdresu(adres) {
  const u = URL.canParse(adres) ? new URL(adres) : null
  if (!u || !['http:', 'https:'].includes(u.protocol)) return `„${adres.slice(0, 80)}” to nie jest adres http(s)`
  if (u.username || u.password || u.search || u.hash) return 'adres bez loginu, hasła i części po „?” albo „#”'
  return null
}

/** @param {string} projekt @param {string} zadanie @returns {Record<string, unknown>} plik ustawien z galezi zadania; {} = brak albo nieczytelny */
function ustawieniaZGalezi(projekt, zadanie) {
  try {
    const dane = JSON.parse(execFileSync('git', ['show', `feature/${zadanie}:${PLIK_USTAWIEN}`], { cwd: projekt, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
    return dane && typeof dane === 'object' && !Array.isArray(dane) ? dane : {}
  } catch {
    return {}
  }
}

/**
 * Stale odpowiedzi operatora dla /dev-pr. Wartosc zlego typu = nie pytano, wiec skill zapyta jeszcze raz.
 * @param {string} projekt
 * @param {string} [zadanie] odpowiedzi, ktorych nie ma w drzewie, bierzemy z galezi zadania
 * @returns {{ prosbyDoBota: boolean | null, stronaPoWdrozeniu: Strona | null }}
 */
export function odpowiedziOperatora(projekt, zadanie) {
  const { dane } = ustawieniaProjektu(projekt)
  const { prosbyDoBota, stronaPoWdrozeniu: s } = zadanie ? { ...ustawieniaZGalezi(projekt, zadanie), ...dane } : dane
  const strona = /** @type {{ adres?: unknown, widac?: unknown } | null} */ (s && typeof s === 'object' ? s : null)
  const jest = strona && typeof strona.adres === 'string' && typeof strona.widac === 'string' && !bladAdresu(strona.adres)
  return {
    prosbyDoBota: typeof prosbyDoBota === 'boolean' ? prosbyDoBota : null,
    stronaPoWdrozeniu: s === 'brak' ? 'brak' : jest ? { adres: String(strona.adres), widac: String(strona.widac) } : null,
  }
}

/** @param {string} projekt @returns {boolean} projekt z jawnym wyborem „bez bota recenzji” */
export function projektBezBota(projekt) {
  return trybRecenzji(projekt).recenzjaPr === 'bez-bota'
}

/**
 * @param {string} projekt
 * @param {'bot' | 'bez-bota'} tryb
 * @returns {TrybRecenzji} stan po zapisie; plik nieczytelny nie jest nadpisywany (blad)
 */
export function ustawTrybRecenzji(projekt, tryb) {
  return zapiszUstawienia(projekt, { recenzjaPr: tryb })
}

/**
 * @param {string} projekt
 * @param {{ recenzjaPr?: 'bot' | 'bez-bota', prosbyDoBota?: boolean, stronaPoWdrozeniu?: Strona }} pola
 * @returns {TrybRecenzji}
 */
export function zapiszUstawienia(projekt, pola) {
  const { dane, blad } = ustawieniaProjektu(projekt)
  if (blad) return { ...trybRecenzji(projekt), blad: `${blad} — popraw plik ręcznie, nie nadpisuję go` }
  const sciezka = join(projekt, PLIK_USTAWIEN)
  mkdirSync(dirname(sciezka), { recursive: true })
  writeFileSync(sciezka, `${JSON.stringify({ ...dane, ...pola }, null, 2)}\n`)
  return trybRecenzji(projekt)
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /** @type {{ projekt?: string, ustaw?: string, prosby?: string, strona?: string, widac?: string, zadanie?: string }} */
  let o = {}
  /** @type {Parameters<typeof zapiszUstawienia>[1]} */
  const pola = {}
  try {
    o = parseArgs({ options: { projekt: { type: 'string' }, ustaw: { type: 'string' }, prosby: { type: 'string' }, strona: { type: 'string' }, widac: { type: 'string' }, zadanie: { type: 'string' } } }).values
    if (o.zadanie !== undefined && !/^[\w.-]+$/.test(o.zadanie)) throw new Error('--zadanie: nazwa folderu zadania')
    if (o.ustaw === 'bot' || o.ustaw === 'bez-bota') pola.recenzjaPr = o.ustaw
    else if (o.ustaw !== undefined) throw new Error(`--ustaw ${o.ustaw}: dozwolone ${TRYBY_RECENZJI.join(', ')}`)
    if (o.prosby === 'tak' || o.prosby === 'nie') pola.prosbyDoBota = o.prosby === 'tak'
    else if (o.prosby !== undefined) throw new Error(`--prosby ${o.prosby}: dozwolone tak, nie`)
    if (o.strona === 'brak') pola.stronaPoWdrozeniu = 'brak'
    else if (o.strona !== undefined) {
      const odmowa = bladAdresu(o.strona)
      if (odmowa) throw new Error(`--strona: ${odmowa}`)
      if (!o.widac?.trim()) throw new Error('--strona wymaga --widac „<jakie dane z bazy widać na stronie>”')
      pola.stronaPoWdrozeniu = { adres: o.strona, widac: o.widac.trim() }
    }
  } catch (e) {
    process.stderr.write(`tryb-recenzji: ${e instanceof Error ? e.message : String(e)}\nUzycie: tryb-recenzji.mjs [--ustaw bot|bez-bota] [--prosby tak|nie] [--strona <adres>|brak --widac <co>] [--zadanie <zadanie>] [--projekt <katalog>]\n`)
    process.exit(2)
  }
  const projekt = o.projekt ?? process.cwd()
  const wynik = Object.keys(pola).length ? zapiszUstawienia(projekt, pola) : trybRecenzji(projekt)
  process.stdout.write(`${JSON.stringify({ ...wynik, ...odpowiedziOperatora(projekt, o.zadanie), plikUstawien: PLIK_USTAWIEN })}\n`)
  process.exit(wynik.blad ? 1 : 0)
}
