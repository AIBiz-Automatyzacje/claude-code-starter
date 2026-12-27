// Bramka knip: martwe eksporty, pliki i zaleznosci. Knip patrzy na caly projekt; porazka tylko za problemy w plikach
// zmienionych w fazie (faza dotknela pliku = naprawia jego martwy kod), reszta to liczba `zastane`.
// Drugi przebieg (`--production`) szuka kodu, ktorego uzywa tylko jego test. Takie trafienie idzie do `ostrzezenia`, a nie do porazki:
// funkcje z fazy 1 bywa ze podlacza dopiero faza 3 i domkniecie skasowaloby zaplanowany kod. Rozstrzyga review, ktore zna plan.

import { PACZKA as PACZKA_BAZY } from '../baza/baza-testowa.mjs'
import { tylkoWTestach } from './knip-testy.mjs'
import { bladNarzedzia, uruchom } from './uruchom.mjs'

const SUFIT_SEKUND = 300
// Raport bywa wtedy pelny, ale bez pliku, ktorego knip nie wczytal (np. config testow): zywe testy wychodza w nim na nieuzywane.
const KOD_BLEDU_KONFIGURACJI = 2

/** @typedef {import('./uruchom.mjs').WynikBramki} WynikBramki */
/** @typedef {import('./knip-testy.mjs').Kandydat} Kandydat */
/** @typedef {{ name: string, line?: number }} ElementKnip */
/** @typedef {{ issues: ({ file: string } & Record<string, unknown>)[] }} RaportKnip */

/** @param {unknown} x @returns {x is (ElementKnip | ElementKnip[])[]} */
const czyElementy = (x) => Array.isArray(x)

/**
 * Wszystkie problemy z raportu: kazdy klucz problemu poza `file` to lista elementow (duplikaty = lista list).
 * @param {RaportKnip} raport
 * @returns {Kandydat[]}
 */
function problemy(raport) {
  return raport.issues.flatMap((problem) =>
    Object.entries(problem)
      .flatMap(([typ, elementy]) => {
        if (typ === 'file' || !czyElementy(elementy)) return []
        return elementy.map((element) => {
          const grupa = Array.isArray(element) ? element : [element]
          return { plik: problem.file, linia: grupa[0]?.line ?? null, typ, nazwa: grupa.map((e) => e.name).join(', ') }
        })
      }),
    // Paczki bazy tymczasowej uzywa tylko skrypt w .claude/, ktorego knip nie sprawdza. Bez tego domkniecie fazy by ja odinstalowalo.
  ).filter((k) => k.nazwa !== PACZKA_BAZY)
}

/**
 * Raport zaczyna sie od pierwszej linii z `{`: konfiguracja projektu wczytana przez knipa potrafi wypisac cos wczesniej na stdout
 * (dotenv w Exam Platform: „injected env”), a wtedy cale wyjscie nie jest JSON-em.
 * @param {string} bin @param {string} projekt @param {string[]} dodatkowe
 * @returns {{ przebieg: import('./uruchom.mjs').Przebieg, lista: Kandydat[] | null }} lista null = brak raportu
 */
function przebiegKnip(bin, projekt, dodatkowe) {
  const przebieg = uruchom(bin, [...dodatkowe, '--reporter', 'json', '--no-progress'], { cwd: projekt, sufitSekund: SUFIT_SEKUND })
  if (przebieg.kod === KOD_BLEDU_KONFIGURACJI) return { przebieg, lista: null }
  try {
    return { przebieg, lista: problemy(JSON.parse(przebieg.stdout.slice(Math.max(0, przebieg.stdout.search(/^\{/m))))) }
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return { przebieg, lista: null }
  }
}

/** @param {Kandydat} k */
const klucz = (k) => JSON.stringify([k.typ, k.plik, k.nazwa])

/**
 * @param {string} projekt
 * @param {{ bin: string }} narzedzie
 * @param {import('./diff.mjs').ZmianyFazy} zmiany
 * @returns {WynikBramki}
 */
export function bramkaKnip(projekt, narzedzie, zmiany) {
  const zwykly = przebiegKnip(narzedzie.bin, projekt, [])
  if (!zwykly.lista) return bladNarzedzia(zwykly.przebieg, 'knip')
  const plikiFazy = new Set(zmiany.pliki)
  const trafienia = zwykly.lista.filter((k) => plikiFazy.has(k.plik))
    .map((k) => ({ plik: k.plik, linia: k.linia, regula: `knip/${k.typ}`, opis: `${k.typ}: ${k.nazwa}` }))
  /** @type {WynikBramki} */
  const wynik = { status: trafienia.length ? 'porazka' : 'ok', sekundy: zwykly.przebieg.sekundy, trafienia, zastane: zwykly.lista.length - trafienia.length }
  const produkcyjny = przebiegKnip(narzedzie.bin, projekt, ['--production'])
  if (!produkcyjny.lista) return { ...wynik, powod: `kod uzywany tylko w testach niesprawdzony: ${bladNarzedzia(produkcyjny.przebieg, 'knip --production').powod}` }
  const zwykle = new Set(zwykly.lista.map(klucz))
  const kandydaci = produkcyjny.lista.filter((k) => plikiFazy.has(k.plik) && !zwykle.has(klucz(k)))
  return { ...wynik, ostrzezenia: tylkoWTestach(projekt, kandydaci) }
}
