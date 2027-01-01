// Bramka Stryker diff-scoped: mutacje tylko na liniach fazy w plikach produkcyjnych, ktorych test (x.test.ts obok x.ts
// albo w osobnym katalogu testow) faza dotknela. Wynik = lista przezytych mutantow (Survived, NoCoverage) jako wejscie dla buildera i test-coverage; score nie jest
// celem, wiec bramka nie daje porazki. Raport JSON czytany i usuwany (drzewo robocze zostaje czyste).

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

import { zakresy } from './diff.mjs'
import { bladNarzedzia, uruchom } from './uruchom.mjs'

const SUFIT_SEKUND = 900
// Tryb buildera (--stryker-pliki): jedna jednostka, wiec krotszy sufit; builder nie czeka na wynik dluzej niz na wlasne testy.
export const SUFIT_SEKUND_JEDNOSTKI = 420
// Pierwszy bieg testow Strykera ma domyslnie 5 minut i w Vibersi (27.12, 5 tys. testow) 3 z 6 faz padly na tym limicie. Limit podaje bramka, bo
// konfiguracji istniejacego projektu synchronizacja nie zmienia. Wlasna wartosc w stryker.config.json wygrywa, a konfiguracji w JS nie czytamy, wiec jej nie ruszamy.
const MINUTY_PIERWSZEGO_BIEGU = 10
// W trybie buildera 10 minut to wiecej niz caly sufit: Stryker ma skonczyc sam, z komunikatem i sprzatnietym katalogiem, zamiast zostac zabity.
const MINUTY_PIERWSZEGO_BIEGU_JEDNOSTKI = 5
export const KATALOG_ROBOCZY = '.stryker-tmp'
// Buildery jednej fali pracuja w jednym katalogu, a Stryker ma wspolny raport i na koniec sprzata caly .stryker-tmp,
// wiec dwa przebiegi naraz niszcza sobie piaskownice. Blokada ustawia je w kolejce.
const CZEKANIE_NA_BLOKADE_SEKUND = 600
const BLOKADA_PORZUCONA_SEKUND = 1200
// Przejecie trwa ulamek sekundy; starsze zostawil zabity proces.
const PRZEJECIE_PORZUCONE_SEKUND = 60
const KROK_CZEKANIA_MS = 1000
const PLIK_PROCESU = 'pid'
// Windows odmawia dostepu do katalogu, ktory inny proces wlasnie usuwa albo przenosi; za chwile go nie ma. W innych systemach odmowa jest prawdziwa.
const CHWILOWA_ODMOWA = process.platform === 'win32' ? ['EPERM', 'EACCES', 'EBUSY'] : []
// Stryker czyta sciezke jak wzorzec, wiec `app/[examId]/x.ts` nie pasuje do pliku o tej nazwie, a zakresu linii przy wzorcu nie przyjmuje
// (Exam Platform: kazda strona w katalogu z nawiasem). Przecinek dzieli liste --mutate. Samo `(auth)` i `@modal` wzorcem nie jest.
const SCIEZKA_JAK_WZORZEC = /[[\]{}*?,]|[!+@]\(|^!/
const ZNAKI_WZORCA = /[[\]{}()*?,!+@]/g
const PARA_TESTU = /^(.+)\.(?:test|spec)\.([cm]?[jt]sx?)$/
// Exam Platform trzyma testy w tests/unit/…, wiec sama regula „test obok kodu” dawalaby tam zawsze `pominieta`.
const KATALOG_TESTOW = /^(?:tests?|__tests__|specs?)$/
const RODZAJ_TESTOW = /^(?:unit|integration)$/
// Te testy ida przez cala aplikacje i maja wlasna komende: Stryker ich nie uruchamia, wiec nazwa pliku nie wskazuje kodu.
const POZA_STRYKEREM = /^(?:e2e|akceptacja)$/
const RAPORT_DOMYSLNY = 'reports/mutation/mutation.json'
const STATUSY_PRZEZYTE = new Set(['Survived', 'NoCoverage'])
// Runner Strykera nie wykonal zadnego testu: testy fazy biegna innym runnerem (vibersi faza 1: `node --test` dla .mjs, Stryker
// na vitest). Nic do mutowania nie jest awaria narzedzia — bramka nie dotyczy fazy (P19).
const BRAK_TESTOW = /No tests were executed/
// Lista padlych testow pierwszego biegu (DryRunExecutor): `\t<nazwa testu>`, pod nia `\t\t<komunikat>`. Koncowka wyjscia mowi tylko
// „There were failed tests in the initial test run”, wiec bez nazwy nie wiadomo, co naprawic (dashboard, czesc C).
// Komunikat bywa wielowierszowy (roznica wartosci, zrzut ekranu w tekscie), wiec lista konczy sie dopiero na nastepnym wpisie logu: `12:00:00 (pid) `.
const PADLE_TESTY = /One or more tests failed in the initial test run:\n([\s\S]*?)(?=\n\d\d:\d\d:\d\d \(\d+\) |$)/
const PADLYCH_W_POWODZIE = 5

/** @typedef {import('./uruchom.mjs').WynikBramki} WynikBramki */
/** @typedef {{ mutatorName: string, replacement?: string, status: string, testsCompleted?: number, coveredBy?: string[], location: { start: { line: number }, end?: { line: number } } }} Mutant */
/** @typedef {{ files: Record<string, { mutants: Mutant[] }> }} RaportStrykera */

/**
 * Pliki produkcyjne, ktore moze sprawdzac dany plik testu. Test hooka `x.ts` to `x.test.tsx`: rozszerzenie testu wybiera srodowisko
 * (.tsx = udawana przegladarka), wiec nie musi byc takie samo jak kodu.
 * @param {string} test
 * @returns {string[]} puste, gdy plik nie jest testem
 */
function kodTestu(test) {
  const m = PARA_TESTU.exec(test)
  if (!m) return []
  return m[2] === 'tsx' ? [`${m[1]}.tsx`, `${m[1]}.ts`] : [`${m[1]}.${m[2]}`]
}

/** @param {string[]} a @param {string[]} b @returns {number} ile poczatkowych elementow jest wspolnych */
function wspolnyPoczatek(a, b) {
  const i = a.findIndex((x, n) => x !== b[n])
  return i === -1 ? a.length : i
}

/**
 * Kod testu z listy zmienionych plikow: plik obok, a dla testu z osobnego katalogu (`tests/unit/lib/x.test.ts`) plik o tej samej nazwie
 * z najbardziej podobna sciezka (`src/lib/x.ts`). Przy remisie wszystkie: przebieg na jednym pliku za duzo tylko dluzej trwa.
 * @param {string} test
 * @param {string[]} pliki
 * @returns {string[]}
 */
export function paryTestu(test, pliki) {
  const obok = kodTestu(test)
  const sasiad = obok.filter((kod) => pliki.includes(kod))
  const katalogi = posix.dirname(test).split('/')
  if (sasiad.length || !katalogi.some((k) => KATALOG_TESTOW.test(k)) || katalogi.some((k) => POZA_STRYKEREM.test(k))) return sasiad
  const nazwy = obok.map((kod) => posix.basename(kod))
  const sciezka = katalogi.filter((k) => !KATALOG_TESTOW.test(k) && !RODZAJ_TESTOW.test(k))
  const kandydaci = pliki.filter((p) => nazwy.includes(posix.basename(p)) && (!sciezka.length || posix.dirname(p).split('/').some((k) => sciezka.includes(k)))).map((kod) => {
    const k = posix.dirname(kod).split('/')
    return { kod, podobienstwo: wspolnyPoczatek(sciezka, k) + wspolnyPoczatek(sciezka.toReversed(), k.toReversed()) }
  })
  const najlepsze = Math.max(...kandydaci.map((k) => k.podobienstwo))
  return kandydaci.filter((k) => k.podobienstwo === najlepsze).map((k) => k.kod)
}

/** @param {import('./diff.mjs').ZmianyFazy} zmiany @returns {string[]} pliki produkcyjne z para testu zmieniona w fazie */
function plikiDoMutacji(zmiany) {
  return [...new Set(zmiany.pliki.flatMap((p) => paryTestu(p, zmiany.pliki).filter((kod) => zmiany.dodaneLinie[kod]?.length)))].sort()
}

/**
 * Argumenty --mutate `plik:od-do`. Plik, ktorego sciezke Stryker czytalby jak wzorzec, idzie w calosci, ze znakami wzorca zamienionymi na `?`
 * (dowolny jeden znak); wynik do linii fazy zaweza wtedy `mutantFazy`.
 * @param {import('./diff.mjs').ZmianyFazy} zmiany
 * @returns {string[]}
 */
export function zakresyStrykera(zmiany) {
  return plikiDoMutacji(zmiany).flatMap((p) => (SCIEZKA_JAK_WZORZEC.test(p)
    ? [p.replace(ZNAKI_WZORCA, '?')]
    : zakresy(zmiany.dodaneLinie[p]).map(([od, doLinii]) => `${p}:${od}-${doLinii}`)))
}

/**
 * Czy mutant z raportu dotyczy linii fazy. Dla plikow z zakresem rozstrzyga sam Stryker; dla plikow podanych w calosci warunek jest ten sam,
 * co u niego: caly mutant miesci sie w jednym zakresie. Pliki spoza fazy, do ktorych `?` tez pasowal, odpadaja.
 * @param {import('./diff.mjs').ZmianyFazy} zmiany
 * @returns {(plik: string, m: Mutant) => boolean}
 */
function mutantFazy(zmiany) {
  const pliki = plikiDoMutacji(zmiany)
  if (!pliki.some((p) => SCIEZKA_JAK_WZORZEC.test(p))) return () => true
  return (plik, { location: { start, end } }) => pliki.includes(plik)
    && (!SCIEZKA_JAK_WZORZEC.test(plik) || zakresy(zmiany.dodaneLinie[plik]).some(([od, doLinii]) => od <= start.line && (end ?? start).line <= doLinii))
}

/**
 * Zmiany fazy zawezone do plikow jednostki: plik z listy, test pliku z listy i plik produkcyjny testu z listy.
 * @param {import('./diff.mjs').ZmianyFazy} zmiany
 * @param {string[]} pliki sciezki wzgledem projektu
 * @returns {import('./diff.mjs').ZmianyFazy}
 */
export function zmianyPlikow(zmiany, pliki) {
  const wybrane = new Set(pliki.map((p) => p.trim().replace(/^\.\//, '')).filter(Boolean))
  const nalezy = (/** @type {string} */ p) => {
    if (wybrane.has(p)) return true
    if (PARA_TESTU.test(p)) return paryTestu(p, zmiany.pliki).some((kod) => wybrane.has(kod))
    return [...wybrane].some((w) => paryTestu(w, zmiany.pliki).includes(p))
  }
  const zostaja = zmiany.pliki.filter(nalezy)
  return { ...zmiany, pliki: zostaja, dodaneLinie: Object.fromEntries(Object.entries(zmiany.dodaneLinie).filter(([p]) => zostaja.includes(p))) }
}

/** @param {string} projekt @returns {string} katalog blokady Strykera tego projektu */
export function katalogBlokady(projekt) {
  return join(tmpdir(), `stryker-blokada-${createHash('sha256').update(resolve(projekt)).digest('hex').slice(0, 16)}`)
}

/** @param {unknown} e @param {string[]} kody @returns {boolean} */
const kodBledu = (e, kody) => e instanceof Error && 'code' in e && kody.includes(String(e.code))

/** @param {string} katalog blokada @returns {number} numer procesu, ktory ja zalozyl; 0, gdy go nie ma (takze gdy blokada wlasnie znikla) */
function wlasciciel(katalog) {
  try {
    return Number(readFileSync(join(katalog, PLIK_PROCESU), 'utf8')) || 0
  } catch (e) {
    if (kodBledu(e, ['ENOENT', ...CHWILOWA_ODMOWA])) return 0
    throw e
  }
}

/** @param {string} katalog blokada @returns {boolean} true, gdy proces, ktory ja zalozyl, juz nie istnieje; bez zapisanego numeru procesu nie wiadomo */
function wlascicielNieZyje(katalog) {
  const pid = wlasciciel(katalog)
  if (pid <= 0) return false
  try {
    process.kill(pid, 0)
    return false
  } catch (e) {
    return kodBledu(e, ['ESRCH'])
  }
}

/** @param {string} katalog blokada @returns {boolean} */
function porzucona(katalog) {
  const wiek = wiekSekund(katalog)
  return wiek !== null && (wiek > BLOKADA_PORZUCONA_SEKUND || wlascicielNieZyje(katalog))
}

/** @param {string} katalog blokada @returns {boolean} false = zajal ja ktos inny */
function zajmij(katalog) {
  try {
    mkdirSync(katalog)
    writeFileSync(join(katalog, PLIK_PROCESU), String(process.pid))
    return true
  } catch (e) {
    if (kodBledu(e, ['EEXIST', 'ENOENT', ...CHWILOWA_ODMOWA])) return false
    throw e
  }
}

/** @param {string} katalog */
const usunKatalog = (katalog) => rmSync(katalog, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })

/**
 * Usuwa porzucona blokade. Kilka czekajacych procesow widzi ja naraz, a spozniony moglby usunac juz nowa, zywa blokade. Dlatego sprawdza
 * i usuwa tylko ten, kto zalozyl katalog przejecia; pozostali czekaja.
 * @param {string} katalog blokada
 */
function usunPorzucona(katalog) {
  const przejecie = `${katalog}-przejecie`
  if (!zajmij(przejecie)) {
    if ((wiekSekund(przejecie) ?? 0) > PRZEJECIE_PORZUCONE_SEKUND) usunKatalog(przejecie)
    return
  }
  try {
    if (porzucona(katalog)) usunKatalog(katalog)
  } finally {
    usunKatalog(przejecie)
  }
}

/**
 * Jeden przebieg Strykera na projekt naraz. Blokada jest porzucona, gdy proces, ktory ja zalozyl, juz nie istnieje (zabity builder),
 * albo gdy jest starsza niz BLOKADA_PORZUCONA_SEKUND.
 * @template T
 * @param {string} projekt
 * @param {() => T} praca
 * @param {{ czekajSekund?: number }} [o]
 * @returns {T | null} null, gdy blokady nie udalo sie zajac w czasie czekania
 */
export function zBlokada(projekt, praca, o = {}) {
  const katalog = katalogBlokady(projekt)
  const koniec = Date.now() + (o.czekajSekund ?? CZEKANIE_NA_BLOKADE_SEKUND) * 1000
  while (!zajmij(katalog)) {
    if (porzucona(katalog)) {
      usunPorzucona(katalog)
      if (zajmij(katalog)) break
    }
    if (Date.now() >= koniec) return null
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, KROK_CZEKANIA_MS)
  }
  try {
    return praca()
  } finally {
    // Po 20 minutach blokade mogl przejac inny proces; jego blokady nie zwalniamy.
    if (wlasciciel(katalog) === process.pid) usunKatalog(katalog)
  }
}

/** @param {string} sciezka @returns {number | null} sekundy od ostatniej zmiany; null, gdy sciezka znikla */
function wiekSekund(sciezka) {
  try {
    return (Date.now() - statSync(sciezka).mtimeMs) / 1000
  } catch (e) {
    if (kodBledu(e, ['ENOENT', ...CHWILOWA_ODMOWA])) return null
    throw e
  }
}

/**
 * @param {string} projekt @param {string | null} konfiguracja
 * @returns {{ jsonReporter?: { fileName?: string }, dryRunTimeoutMinutes?: number } | null} null = konfiguracja w JS, ktorej nie czytamy
 */
function ustawieniaStrykera(projekt, konfiguracja) {
  return konfiguracja?.endsWith('.json') ? JSON.parse(readFileSync(join(projekt, konfiguracja), 'utf8')) ?? {} : null
}

/** @param {ReturnType<typeof ustawieniaStrykera>} ustawienia @param {number | undefined} minuty narzucone przez tryb @returns {string[]} */
function limitPierwszegoBiegu(ustawienia, minuty) {
  const limit = minuty ?? (ustawienia && ustawienia.dryRunTimeoutMinutes === undefined ? MINUTY_PIERWSZEGO_BIEGU : null)
  return limit === null ? [] : ['--dryRunTimeoutMinutes', String(limit)]
}

/**
 * Zabity Stryker nie sprzata po sobie: w Vibersi zostala kopia projektu, 554 MB. Jego procesy potomne moga jeszcze chwile pisac do katalogu,
 * a nieudane sprzatanie nie moze zabrac fazie wynikow bramek.
 * @param {string} projekt @returns {string | null} kod bledu, gdy katalog zostal
 */
function usunKatalogRoboczy(projekt) {
  try {
    rmSync(join(projekt, KATALOG_ROBOCZY), { recursive: true, force: true, maxRetries: 3, retryDelay: 500 })
    return null
  } catch (e) {
    if (!(e instanceof Error && 'code' in e)) throw e
    return String(e.code)
  }
}

/** @param {string} projekt @param {WynikBramki} wynik @returns {WynikBramki} */
function poZabiciu(projekt, wynik) {
  const kod = usunKatalogRoboczy(projekt)
  return kod ? { ...wynik, powod: `${wynik.powod}; katalog ${KATALOG_ROBOCZY} zostal (${kod}), mozna go usunac` } : wynik
}

/**
 * Usuwa kopie projektu po przerwanym Strykerze, zanim pozostale bramki wezma ja za kod (Exam Platform: 1927 falszywych bledow ESLint).
 * Pracujacego Strykera nie rusza: katalog usuwa tylko po zajeciu blokady, a na trwajacy przebieg jednostki czeka.
 * @param {string} projekt
 * @param {{ czekajSekund?: number }} [o]
 */
export function posprzatajPoStrykerze(projekt, o = {}) {
  if (!existsSync(join(projekt, KATALOG_ROBOCZY))) return
  zBlokada(projekt, () => usunKatalogRoboczy(projekt), { czekajSekund: o.czekajSekund ?? SUFIT_SEKUND_JEDNOSTKI })
}

/** @param {string} wyjscie @returns {string[]} nazwy testow, ktore padly w pierwszym biegu Strykera */
function padleTesty(wyjscie) {
  const lista = PADLE_TESTY.exec(stripVTControlCharacters(wyjscie).replaceAll('\r', ''))?.[1] ?? ''
  return [...lista.matchAll(/^\t(\S.*)\n\t\t/gm)].map((m) => m[1].trim())
}

/**
 * Mutant „przezyl”, choc nie pobiegly przy nim wszystkie testy, ktore dochodza do tej linii (coveredBy): Stryker 10.0 z Vitest 5 szukal testow
 * z describe po zlej nazwie, wiec dobre testy wygladaly na slabe (dashboard, czesc C: 5 z 14). Zdrowy Stryker uruchamia przy przezytym mutancie
 * wszystkie. NoCoverage to co innego, tam zaden test nie dochodzi do linii.
 * @param {Mutant} m @returns {boolean}
 */
const bezBiegu = (m) => m.status === 'Survived' && m.testsCompleted !== undefined && m.testsCompleted < Math.max(1, m.coveredBy?.length ?? 0)

/**
 * @param {string} projekt
 * @param {{ bin: string, konfiguracja: string | null }} narzedzie
 * @param {import('./diff.mjs').ZmianyFazy} zmiany
 * @param {{ sufitSekund?: number, minutyPierwszegoBiegu?: number }} [o]
 * @returns {WynikBramki}
 */
export function bramkaStryker(projekt, narzedzie, zmiany, o = {}) {
  const mutate = zakresyStrykera(zmiany)
  if (!mutate.length) return { status: 'pominieta', sekundy: null, trafienia: [], powod: 'faza nie zmienila pary test <-> plik produkcyjny z liniami dodanymi' }
  const ustawienia = ustawieniaStrykera(projekt, narzedzie.konfiguracja)
  const raport = join(projekt, ustawienia?.jsonReporter?.fileName ?? RAPORT_DOMYSLNY)
  rmSync(raport, { force: true })
  const p = uruchom(narzedzie.bin, ['run', '--mutate', mutate.join(','), '--reporters', 'json', ...limitPierwszegoBiegu(ustawienia, o.minutyPierwszegoBiegu)], { cwd: projekt, sufitSekund: o.sufitSekund ?? SUFIT_SEKUND })
  if (p.przekroczony) return poZabiciu(projekt, bladNarzedzia(p, 'Stryker'))
  if (p.kod !== 0 && BRAK_TESTOW.test(`${p.stdout}\n${p.stderr}`)) {
    return { status: 'pominieta', sekundy: p.sekundy, trafienia: [], powod: 'runner Strykera nie wykonal testow fazy (No tests were executed) — testy fazy biegna innym runnerem niz ten z konfiguracji Strykera' }
  }
  const padle = p.kod === 0 ? [] : padleTesty(`${p.stdout}\n${p.stderr}`)
  if (padle.length) {
    const reszta = padle.length > PADLYCH_W_POWODZIE ? ` i ${padle.length - PADLYCH_W_POWODZIE} innych` : ''
    return { status: 'blad', sekundy: p.sekundy, trafienia: [], powod: `Stryker: w pierwszym biegu, jeszcze bez zmian w kodzie, padly testy: ${padle.slice(0, PADLYCH_W_POWODZIE).join('; ')}${reszta}` }
  }
  if (p.kod !== 0 || !existsSync(raport)) return bladNarzedzia(p, 'Stryker')
  /** @type {RaportStrykera} */
  const dane = JSON.parse(readFileSync(raport, 'utf8'))
  rmSync(raport)
  const zFazy = mutantFazy(zmiany)
  const przezyte = Object.entries(dane.files).flatMap(([plik, { mutants }]) => mutants.filter((m) => STATUSY_PRZEZYTE.has(m.status) && zFazy(plik, m)).map((m) => ({ plik, m })))
  const niesprawdzone = przezyte.filter(({ m }) => bezBiegu(m))
  const trafienia = przezyte.filter(({ m }) => !bezBiegu(m))
    .map(({ plik, m }) => ({ plik, linia: m.location.start.line, regula: `stryker/${m.mutatorName}`, opis: `${m.status}: ${m.replacement ?? ''}` }))
  if (!niesprawdzone.length) return { status: 'ok', sekundy: p.sekundy, trafienia }
  return {
    status: 'blad', sekundy: p.sekundy, trafienia,
    powod: `Stryker: przy ${niesprawdzone.length} z ${przezyte.length} przezytych mutantow nie pobiegly wszystkie testy tej linii (np. ${niesprawdzone[0].plik}:${niesprawdzone[0].m.location.start.line}) — runner Strykera nie pasuje do wersji runnera testow; zaktualizuj wszystkie paczki @stryker-mutator do najnowszej wersji`,
  }
}

/**
 * bramkaStryker w kolejce przebiegow projektu, na czystym katalogu roboczym.
 * @param {string} projekt
 * @param {{ bin: string, konfiguracja: string | null }} narzedzie
 * @param {import('./diff.mjs').ZmianyFazy} zmiany
 * @param {{ czekajSekund?: number, sufitSekund?: number, minutyPierwszegoBiegu?: number }} [o]
 * @returns {WynikBramki}
 */
export function strykerWKolejce(projekt, narzedzie, zmiany, o = {}) {
  if (!zakresyStrykera(zmiany).length) return bramkaStryker(projekt, narzedzie, zmiany)
  const wynik = zBlokada(projekt, () => {
    usunKatalogRoboczy(projekt)
    return bramkaStryker(projekt, narzedzie, zmiany, o)
  }, o)
  return wynik ?? { status: 'pominieta', sekundy: null, trafienia: [], powod: 'inny przebieg Strykera w tym projekcie nie skonczyl sie w czasie czekania' }
}

/**
 * Stryker dla plikow jednej jednostki (tryb buildera): zmiany od bazy zawezone do listy, krotszy sufit.
 * @param {string} projekt
 * @param {{ bin: string, konfiguracja: string | null }} narzedzie
 * @param {import('./diff.mjs').ZmianyFazy} zmiany
 * @param {string[]} pliki
 * @param {{ czekajSekund?: number }} [o]
 * @returns {WynikBramki}
 */
export function strykerJednostki(projekt, narzedzie, zmiany, pliki, o = {}) {
  return strykerWKolejce(projekt, narzedzie, zmianyPlikow(zmiany, pliki), { ...o, sufitSekund: SUFIT_SEKUND_JEDNOSTKI, minutyPierwszegoBiegu: MINUTY_PIERWSZEGO_BIEGU_JEDNOSTKI })
}
