#!/usr/bin/env node
// Przeglad szerokosci okna (plan krotszego odbioru, IU-6): otwiera trasy aplikacji w kilku szerokosciach i zwraca usterki
// ukladu, ktorych makieta na dwoch szerokosciach nie pokaze: przewijanie w bok, nachodzenie i znikajacy odstep.
//
// Uzycie:
//   node .claude/scripts/e2e/szerokosci.mjs --trasy </,/oferty> --url <adres aplikacji> [--sesja <nazwa>] [--projekt <katalog>] [--limit-s <n>]
//     --trasy   sciezki po przecinku, opcja powtarzalna
//     --sesja   otwarta sesja przegladarki (zalogowana); bez niej wlasna sesja, czyli tylko trasy publiczne
//     --limit-s limit jednego polecenia przegladarki w sekundach (domyslnie 30, jak probny zrzut adaptera)
//
// Wynik (stdout, JSON): { trafienia: [{ trasa, szerokosc, rodzaj, opis, elementy, takze, finding }], nieZmierzono: [{ trasa, szerokosci,
//   powod }], findingNiezmierzonych, podsumowanie: { trasy, szerokosci, trafienia, nieZmierzono, pominieteWyjatki }, uwaga?, blad? }; postep na stderr.
//   `finding` i `findingNiezmierzonych` (null, gdy zmierzono wszystko) to gotowe opisy findingow testera.
//   Jeden uklad = jedno trafienie: `takze` wymienia pozostale trasy i szerokosci z tym samym rodzajem i elementami.
// Kod wyjscia: 0 = bez trafien, 1 = trafienia, 2 = zle argumenty, 3 = narzedzie przegladarki nie dziala. Kod 0 nie mowi, ze cos
// zmierzono: niezmierzone trasy sa tylko w `nieZmierzono`.
//
// Wyjatki projektu: `.claude/projekt.json`, lista `szerokosciWyjatki`: { trasa, rodzaj, elementy: [teksty z opisu] }; trasa „*” = kazda,
// „/oferty/*” = dowolny czlon w miejscu gwiazdki.

import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { PLIK_USTAWIEN, ustawieniaProjektu } from '../stack/ustawienia-projektu.mjs'
import { uruchomZDemonem } from '../system/platforma.mjs'
import { LIMIT_ZRZUTU_SEK, NARZEDZIE_JAZDY } from './adapter.mjs'
import { adresHttp, tenSamSerwer } from './adres.mjs'
import { ocenTrase, RODZAJE, zlozTrafienia } from './szerokosci-ocena.mjs'
import { KOD_POMIARU, KOD_ZAKONCZONYCH } from './szerokosci-pomiar.mjs'

export const SZEROKOSCI_PRZEGLADU = [320, 375, 390, 768, 1024, 1280, 1440]
const WYSOKOSC_OKNA = 900
// Z numerem procesu: dwa przeglady naraz na jednej sesji zmienialyby sobie rozmiar okna.
const WLASNA_SESJA = `e2e-szerokosci-${process.pid}`
const LIMIT_ZAMKNIECIA_MS = 10_000
// Strona skonczyla wczytywanie, gdy przez tyle kolejnych odczytow nie czeka na zadna odpowiedz. `wait --load networkidle` narzedzia
// nie widzi zadan zaczetych przed jego wywolaniem i mierzyl szkielet strony, ktorej dane szly dluzej niz 1,7 s.
const ODSTEP_ODCZYTU_MS = 250
const SPOKOJNE_ODCZYTY = 3
const ZADANIA_UKLADU = new Set(['Document', 'Script', 'Stylesheet', 'Fetch', 'XHR'])
// O tych zadaniach przegladarka nie powie, ze sie skonczyly, wiec po tym czasie uznajemy je za skonczone: skrypt workera (bez statusu
// i bez wpisu) oraz zadanie przerwane na stronie z setkami modulow, gdy lista wpisow jest pelna.
const LIMIT_NIEWIADOMEGO_MS = 3000
const PIERWSZY_KOD_BLEDU = 400
const KLUCZ_WYJATKOW = 'szerokosciWyjatki'

/** @typedef {import('./szerokosci-pomiar.mjs').Pomiar} Pomiar */
/** @typedef {import('./szerokosci-ocena.mjs').PomiarSzerokosci} PomiarSzerokosci */
/** @typedef {import('./szerokosci-ocena.mjs').Uklad} Uklad */
/** @typedef {import('./szerokosci-ocena.mjs').Wyjatek} Wyjatek */
/** @typedef {{ trasa: string, szerokosci: number[], powod: string }} NieZmierzono */

/** Narzedzie nie daje sie uruchomic: dalsze trasy skoncza sie tak samo (kod 3). */
class BladNarzedzia extends Error {}
/** Jedna trasa bez pomiaru; pozostale biegna dalej. */
class BrakPomiaru extends Error {}
/** Przegladarka zawisla na stronie i sesja przez dluzszy czas nie przyjmie polecen. */
class PrzekroczonyLimit extends BrakPomiaru {}

/** @param {unknown} w @returns {w is Wyjatek} */
function czyWyjatek(w) {
  if (!w || typeof w !== 'object' || !('trasa' in w) || !('rodzaj' in w) || !('elementy' in w)) return false
  return typeof w.trasa === 'string' && RODZAJE.some((r) => r === w.rodzaj) && Array.isArray(w.elementy) && w.elementy.length > 0 && w.elementy.every((e) => typeof e === 'string')
}

/** @param {string} projekt @returns {{ wyjatki: Wyjatek[], uwaga: string | null }} zly wpis nie dziala i jest wymieniony w uwadze */
function wyjatkiProjektu(projekt) {
  const { dane, blad } = ustawieniaProjektu(projekt)
  const lista = dane[KLUCZ_WYJATKOW] ?? []
  if (blad) return { wyjatki: [], uwaga: blad }
  if (!Array.isArray(lista)) return { wyjatki: [], uwaga: `${PLIK_USTAWIEN}: ${KLUCZ_WYJATKOW} — oczekiwana lista` }
  const zle = lista.filter((w) => !czyWyjatek(w))
  const uwaga = zle.length ? `${PLIK_USTAWIEN}: ${KLUCZ_WYJATKOW} — pominięte wpisy bez pól trasa, rodzaj (${RODZAJE.join(', ')}), elementy (teksty): ${JSON.stringify(zle)}` : null
  return { wyjatki: lista.filter(czyWyjatek), uwaga }
}

/** @typedef {{ nazwa: string, limitS: number }} Sesja */

/**
 * Jedno polecenie narzedzia przegladarki z limitem czasu. Limit i odmowa strony = brak pomiaru tej trasy.
 * @param {Sesja} sesja @param {string[]} argumenty
 * @returns {Record<string, unknown>} pole `data` odpowiedzi
 */
function krok({ nazwa, limitS }, argumenty) {
  const w = uruchomZDemonem(NARZEDZIE_JAZDY.nazwa, ['--session', nazwa, '--json', ...argumenty], { limitMs: limitS * 1000 })
  if (w.blad?.message.includes('ETIMEDOUT')) {
    // Rozmiar okna nie zalezy od strony: bez odpowiedzi na ten krok stoi cala przegladarka, nie trasa.
    const komunikat = `przeglądarka nie odpowiedziała w ${limitS} s`
    throw argumenty[0] === 'set' ? new BladNarzedzia(komunikat) : new PrzekroczonyLimit(komunikat)
  }
  if (w.blad) throw new BladNarzedzia(`${NARZEDZIE_JAZDY.nazwa}: ${w.blad.message}`)
  /** @type {{ success?: boolean, data?: Record<string, unknown> | null, error?: unknown }} */
  let odpowiedz
  try {
    odpowiedz = JSON.parse(w.stdout)
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    throw new BladNarzedzia(`${NARZEDZIE_JAZDY.nazwa} ${argumenty[0]}: kod ${w.kod}, odpowiedź nie jest JSON: ${(w.stderr || w.stdout).trim().slice(0, 300)}`)
  }
  const komunikat = String(odpowiedz.error ?? `kod ${w.kod}`).split('\n')[0]
  const powod = /dialog is blocking/.test(komunikat) ? 'strona otworzyła okno alert albo confirm, które blokuje przeglądarkę' : komunikat
  if (!odpowiedz.success) throw argumenty[0] === 'set' ? new BladNarzedzia(`${NARZEDZIE_JAZDY.nazwa}: ${powod}`) : new BrakPomiaru(powod)
  return odpowiedz.data ?? {}
}

/** @param {string} adres @param {URL} cel @returns {boolean} strona stoi na zadanej trasie (parametry zapytania moga sie roznic) */
function naTrasie(adres, cel) {
  const u = adresHttp(adres)
  const sciezka = (/** @type {URL} */ x) => x.pathname.replace(/\/+$/, '')
  const naKotwicy = cel.hash ? u?.hash === cel.hash : !/^#!?\/./.test(u?.hash ?? '')
  return !!u && tenSamSerwer(u, cel) && sciezka(u) === sciezka(cel) && naKotwicy
}

/** @param {string} adres @returns {string} adres bez parametrow i kotwicy (zostaje sciezka routera na kotwicy): przekierowanie logowania niesie w nich tokeny */
const bezParametrow = (adres) => adres.replace(/\?[^#]*/, '').replace(/#(?!!?\/).*$/s, '').replace(/\?.*$/s, '')

/** @param {unknown} wynik @returns {wynik is Pomiar} */
const czyPomiar = (wynik) => !!wynik && typeof wynik === 'object' && 'interaktywne' in wynik && Array.isArray(wynik.interaktywne) && 'dokument' in wynik && typeof wynik.dokument === 'number'

/**
 * Adres zadania, na ktore strona nadal czeka, albo null. Narzedzie nie odroznia zadania w toku od przerwanego przez aplikacje
 * (podwojny efekt Reacta) i odrzuconego — oba sa bez statusu — wiec odpowiada przegladarka: zadanie zakonczone bledem ma wpis na jej liscie.
 * @param {Sesja} sesja @param {number} terazMs
 * @returns {string | null}
 */
function zadanieWToku(sesja, terazMs) {
  const lista = krok(sesja, ['network', 'requests']).requests
  const zadania = /** @type {{ url: string, method: string, resourceType: string, status?: number, timestamp: number }[]} */ (Array.isArray(lista) ? lista : [])
  // Dokument, z ktorego serwer przekierowal, zostaje na liscie bez statusu: liczy sie ostatni. Worker z adresu `blob:` statusu nie dostaje nigdy.
  const dokument = zadania.findLastIndex((z) => z.resourceType === 'Document')
  const wazne = zadania.filter((z, i) => ZADANIA_UKLADU.has(z.resourceType) && !z.url.startsWith('blob:') && (z.resourceType !== 'Document' || i === dokument))
  const bezStatusu = wazne.filter((z) => z.status === undefined)
  if (!bezStatusu.length) return null
  const { ile, pelna, poczatek } = /** @type {{ ile: Record<string, number>, pelna: boolean, poczatek: number }} */ (krok(sesja, ['eval', KOD_ZAKONCZONYCH]).result)
  const wToku = bezStatusu.find((z) => {
    // Zadanie poprzedniego dokumentu (przekierowanie po stronie klienta, przeladowanie) tej strony nie dotyczy.
    if (z.timestamp < poczatek || ((pelna || z.resourceType === 'Script') && terazMs - z.timestamp > LIMIT_NIEWIADOMEGO_MS)) return false
    const razem = wazne.filter((x) => x.url === z.url)
    // Adres, ktory juz raz odpowiedzial, to odpytywanie w petli: pierwsza odpowiedz dala stronie dane. Kilka POST-ow na jeden adres
    // (GraphQL, funkcja brzegowa) to rozne zapytania, wiec licza sie wszystkie.
    return (z.method !== 'GET' || razem.every((x) => x.status === undefined)) && razem.length > (ile[z.url] ?? 0)
  })
  return wToku?.url ?? null
}

/** @param {Sesja} sesja @returns {Promise<void>} po zakonczeniu wczytywania danych strony; limit = brak pomiaru */
async function czekajNaDane(sesja) {
  const termin = Date.now() + sesja.limitS * 1000
  for (let spokojne = 0; spokojne < SPOKOJNE_ODCZYTY;) {
    const adres = zadanieWToku(sesja, Date.now())
    spokojne = adres === null ? spokojne + 1 : 0
    if (adres !== null && Date.now() > termin) throw new BrakPomiaru(`strona po ${sesja.limitS} s nadal czeka na odpowiedź ${bezParametrow(adres)}`)
    if (spokojne < SPOKOJNE_ODCZYTY) await new Promise((gotowe) => setTimeout(gotowe, ODSTEP_ODCZYTU_MS))
  }
}

/**
 * Serwer odpowiada na trase. Sprawdzane spoza przegladarki, bo trasa bez odpowiedzi blokuje jej sesje na minuty i psuje kolejne trasy.
 * Inny blad niz brak odpowiedzi (np. certyfikat) rozstrzyga dopiero przegladarka.
 * @param {URL} cel @param {number} limitS
 */
async function sprawdzSerwer(cel, limitS) {
  try {
    const odpowiedz = await fetch(cel, { redirect: 'manual', signal: AbortSignal.timeout(limitS * 1000) })
    await odpowiedz.body?.cancel()
  } catch (e) {
    if (!(e instanceof Error)) throw e
    if (e.name === 'TimeoutError') throw new BrakPomiaru(`serwer nie odpowiedział w ${limitS} s`)
    const kod = e.cause && typeof e.cause === 'object' && 'code' in e.cause ? String(e.cause.code) : ''
    if (/^(?:ECONN|ENOTFOUND|EHOST|UND_ERR_SOCKET)/.test(kod)) throw new BrakPomiaru(`serwer nie odpowiada (${kod})`)
  }
}

/** @param {Sesja} sesja @param {URL} cel @param {number} szerokosc @returns {Promise<Pomiar>} */
async function zmierz(sesja, cel, szerokosc) {
  krok(sesja, ['set', 'viewport', String(szerokosc), String(WYSOKOSC_OKNA)])
  krok(sesja, ['network', 'requests', '--clear'])
  krok(sesja, ['open', cel.href])
  await czekajNaDane(sesja)
  const adres = String(krok(sesja, ['get', 'url']).url ?? '')
  if (!naTrasie(adres, cel)) throw new BrakPomiaru(`strona zatrzymała się na ${bezParametrow(adres)}`)
  const pomiar = krok(sesja, ['eval', KOD_POMIARU]).result
  if (!czyPomiar(pomiar)) throw new BrakPomiaru('pomiar na stronie nie zwrócił wyniku')
  if (pomiar.status >= PIERWSZY_KOD_BLEDU) throw new BrakPomiaru(`strona odpowiada kodem ${pomiar.status}`)
  // Przekierowanie po stronie klienta bywa pozniejsze niz koniec ruchu sieci.
  if (!naTrasie(pomiar.adres, cel)) throw new BrakPomiaru(`strona zatrzymała się na ${bezParametrow(pomiar.adres)}`)
  return pomiar
}

/**
 * @param {{ trasa: string, cel: URL }[]} trasy
 * @param {{ nazwa: string | null, limitS: number }} o nazwa: sesja podana przez wolajacego; null = wlasna, zamykana po przegladzie
 * @returns {Promise<{ zmierzone: { trasa: string, uklady: Uklad[] }[], nieZmierzono: NieZmierzono[], blad: string | null }>}
 */
async function przejrzyj(trasy, { nazwa, limitS }) {
  /** @type {{ trasa: string, uklady: Uklad[] }[]} */
  const zmierzone = []
  /** @type {NieZmierzono[]} */
  const nieZmierzono = []
  /** @type {string | null} */
  let blad = null
  const wlasne = [WLASNA_SESJA]
  for (const [nr, { trasa, cel }] of trasy.entries()) {
    process.stderr.write(`szerokosci: trasa ${nr + 1} z ${trasy.length}: ${trasa}\n`)
    /** @type {PomiarSzerokosci[]} */
    const pomiary = []
    let wPrzegladarce = false
    try {
      if (blad !== null) throw new BladNarzedzia(blad)
      await sprawdzSerwer(cel, limitS)
      wPrzegladarce = true
      for (const szerokosc of SZEROKOSCI_PRZEGLADU) pomiary.push({ szerokosc, pomiar: await zmierz({ nazwa: nazwa ?? wlasne[0], limitS }, cel, szerokosc) })
    } catch (e) {
      if (!(e instanceof BrakPomiaru || e instanceof BladNarzedzia)) throw e
      if (e instanceof BladNarzedzia) blad = e.message
      // Okno `confirm()` zostawione przez strone blokuje kazde nastepne polecenie w tej sesji.
      else if (wPrzegladarce) uruchomZDemonem(NARZEDZIE_JAZDY.nazwa, ['--session', nazwa ?? wlasne[0], '--json', 'dialog', 'dismiss'], { limitMs: LIMIT_ZAMKNIECIA_MS })
      if (e instanceof PrzekroczonyLimit) wlasne.unshift(`${WLASNA_SESJA}-${wlasne.length}`)
      // Kolejna szerokosc tej samej trasy skonczylaby sie tak samo, a kazda probna kosztuje limit czasu.
      nieZmierzono.push({ trasa, szerokosci: SZEROKOSCI_PRZEGLADU.slice(pomiary.length), powod: e.message })
    }
    if (pomiary.length) zmierzone.push({ trasa, uklady: ocenTrase(pomiary) })
  }
  // Sesje wolajacego zostawiamy otwarta; wlasne zamykamy, zeby przegladarka nie zostala w tle.
  if (nazwa === null) for (const w of wlasne) uruchomZDemonem(NARZEDZIE_JAZDY.nazwa, ['--session', w, '--json', 'close'], { limitMs: LIMIT_ZAMKNIECIA_MS })
  return { zmierzone, nieZmierzono, blad }
}

/** @param {NieZmierzono[]} nieZmierzono @returns {string | null} brak pomiaru nie moze wygladac jak brak usterek: trasy oglada operator */
function findingNiezmierzonych(nieZmierzono) {
  if (!nieZmierzono.length) return null
  return `Operator: przegląd szerokości nie zmierzył tras: ${nieZmierzono.map((n) => `${n.trasa} — ${n.powod}`).join('; ')}. Otwórz je w kilku szerokościach okna i sprawdź, czy nic się nie nakłada i strona nie przewija się w bok.`
}

const UZYCIE = 'Uzycie: szerokosci.mjs --trasy </a,/b> --url <adres aplikacji> [--sesja <nazwa>] [--projekt <katalog>] [--limit-s <n>]'

/** @returns {{ trasy: { trasa: string, cel: URL }[], sesja: string | null, projekt: string, limitS: number }} */
function argumenty() {
  const { values } = parseArgs({ options: { trasy: { type: 'string', multiple: true }, url: { type: 'string' }, sesja: { type: 'string' }, projekt: { type: 'string' }, 'limit-s': { type: 'string' } } })
  const url = values.url ? adresHttp(values.url) : null
  if (!url) throw new TypeError(`--url ${values.url ?? '(brak)'}: oczekiwany adres http(s) aplikacji`)
  if (values.sesja !== undefined && !/^[\w.-]+$/.test(values.sesja)) throw new TypeError(`--sesja ${values.sesja}: dozwolone litery, cyfry i znaki . _ -`)
  const limitS = Number(values['limit-s'] ?? LIMIT_ZRZUTU_SEK)
  if (!(Number.isInteger(limitS) && limitS > 0)) throw new TypeError(`--limit-s ${values['limit-s']}: oczekiwana liczba sekund`)
  const podane = [...new Set((values.trasy ?? []).flatMap((t) => t.split(',')).map((t) => t.trim()).filter(Boolean))]
  if (!podane.length) throw new TypeError('brak --trasy')
  const trasy = podane.map((t) => {
    const cel = /^(?:\/|https?:\/\/)/.test(t) && URL.canParse(t, url) ? new URL(t, url) : null
    if (!cel || !tenSamSerwer(cel, url)) throw new TypeError(`--trasy ${t}: oczekiwana ścieżka aplikacji od „/”`)
    return { trasa: `${cel.pathname}${cel.search}${cel.hash}`, cel }
  })
  return { trasy, sesja: values.sesja ?? null, projekt: values.projekt ?? process.cwd(), limitS }
}

/** @returns {Promise<number>} kod wyjscia */
async function main() {
  /** @type {ReturnType<typeof argumenty>} */
  let a
  try {
    a = argumenty()
  } catch (e) {
    if (!(e instanceof TypeError)) throw e
    process.stderr.write(`szerokosci: ${e.message}\n${UZYCIE}\n`)
    return 2
  }
  const { wyjatki, uwaga } = wyjatkiProjektu(a.projekt)
  const w = await przejrzyj(a.trasy, { nazwa: a.sesja, limitS: a.limitS })
  const { trafienia, pominieteWyjatki } = zlozTrafienia(w.zmierzone, wyjatki)
  const podsumowanie = { trasy: a.trasy.length, szerokosci: SZEROKOSCI_PRZEGLADU, trafienia: trafienia.length, nieZmierzono: w.nieZmierzono.length, pominieteWyjatki }
  process.stdout.write(`${JSON.stringify({ trafienia, nieZmierzono: w.nieZmierzono, findingNiezmierzonych: findingNiezmierzonych(w.nieZmierzono), podsumowanie, ...(uwaga ? { uwaga } : {}), ...(w.blad ? { blad: w.blad } : {}) }, null, 1)}\n`)
  if (w.blad) {
    process.stderr.write(`szerokosci: ${w.blad}\n`)
    return 3
  }
  return trafienia.length ? 1 : 0
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main()
}
