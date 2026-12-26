// Kod uzywany tylko przez testy (paczka 4, 2026-12-26). Zwykly przebieg knipa liczy test jako uzycie, wiec funkcja, ktorej aplikacja juz
// nie wola, zostaje w projekcie razem ze swoim testem. `knip --production` pomija testy, ale pomija tez skrypty, konfiguracje i wejscia
// bez `!` (np. serwer budowany osobna komenda): w Vibersi sam z siebie zglosil 83 zywe pliki. Dlatego jego roznica wobec zwyklego przebiegu
// to tylko kandydaci, a rozstrzyga wyszukanie nazwy w kodzie: zostaje pozycja, ktora wymienia co najmniej jeden test i nic poza testami.
// Pomylka idzie w strone ciszy: ta sama nazwa w innym pliku produkcyjnym wystarcza, zeby pozycji nie zglosic.

import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'

import { git } from './diff.mjs'

/** @typedef {import('./uruchom.mjs').Trafienie} Trafienie */
/** @typedef {{ plik: string, typ: string, nazwa: string, linia: number | null }} Kandydat */

const TEST = /\.(?:test|spec|test-d)\.[cm]?[jt]sx?$/
// Zaplecze testow (pomocniki, atrapy, przygotowanie) ma sluzyc tylko testom, wiec nie jest kandydatem, a jego uzycie liczy sie jak test.
// Sam `setup` w nazwie to za malo: `server/setup.ts` bywa startem aplikacji.
const ZAPLECZE = /(?:^|\/)(?:tests?|__tests__|__mocks__|e2e|fixtures)\/|(?:^|\/)(?:[^/]*(?:(?:vitest|jest|tests?)[.-]?setup|setup[.-]?tests?|[.-](?:mocks?|fixtures?|atrapy?))|(?:mocks?|fixtures?|atrapy?)(?:[.-][^/]*)?)\.[cm]?[jt]sx?$/i
const KOD = /\.[cm]?[jt]sx?$/
// Poza kodem plik bywa wejsciem po sciezce: skrypt w package.json, Dockerfile, krok CI, index.html.
const WSKAZANIA = /\.(?:json|jsonc|ya?ml|html|sh|toml)$|(?:^|\/)Dockerfile[^/]*$/
const TYPY = new Set(['exports', 'nsExports', 'types', 'nsTypes', 'files'])

/** @param {string} plik */
export const czyTestowy = (plik) => TEST.test(plik) || ZAPLECZE.test(plik)

/** @param {string} plik @returns {string} nazwa modulu bez rozszerzenia */
const modul = (plik) => posix.basename(plik).replace(KOD, '')

/** @param {string} tekst */
const doslownie = (tekst) => tekst.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** @param {string} nazwa @param {string} [flagi] */
const slowo = (nazwa, flagi) => new RegExp(`(?<![\\w$])${doslownie(nazwa)}(?![\\w$])`, flagi)

/** Uruchamiany recznie, wiec nikt go nie importuje i nie jest to oznaka martwego kodu. @param {string} plik */
const czySkrypt = (plik) => /(?:^|\/)scripts\//.test(plik)

/** Pliki repo wzgledem projektu, takze niesledzone (bramki biegna przed commitem). @param {string} projekt @returns {string[]} */
function plikiProjektu(projekt) {
  return git(projekt, ['ls-files', '--cached', '--others', '--exclude-standard']).split('\n').filter((p) => p && !p.startsWith('.claude/'))
}

/** @param {string} projekt @returns {Map<string, string>} plik -> tresc: kod i pliki, ktore wskazuja kod sciezka */
function trescProjektu(projekt) {
  return new Map(plikiProjektu(projekt).filter((p) => KOD.test(p) || WSKAZANIA.test(p)).flatMap((p) => {
    try {
      return [[p, readFileSync(join(projekt, p), 'utf8')]]
    } catch {
      return [] // skasowany w drzewie roboczym, jeszcze w indeksie gita
    }
  }))
}

/**
 * Eksporty pliku, ktorego przebieg produkcyjny nie dosiega (np. serwer budowany osobna komenda): knip zglasza wtedy tylko caly plik.
 * Nazwa uzyta takze w srodku pliku odpada, jak przy `ignoreExportsUsedInFile`, a eksport z `@internal` w komentarzu nad nim jak w knipie.
 * @param {string} plik @param {string} tresc @returns {Kandydat[]}
 */
function eksporty(plik, tresc) {
  return [...tresc.matchAll(/^export (?:async )?(?:const|function\*?|class|enum) ([\w$]+)/gm)]
    .filter(([, nazwa]) => (tresc.match(slowo(nazwa, 'g')) ?? []).length === 1)
    .filter((m) => !/\/\*\*(?:(?!\*\/)[\s\S])*@internal(?:(?!\*\/)[\s\S])*\*\/\s*$/.test(tresc.slice(0, m.index)))
    .map((m) => ({ plik, typ: 'exports', nazwa: m[1], linia: tresc.slice(0, m.index).split('\n').length }))
}

/**
 * @param {string} projekt
 * @param {Kandydat[]} kandydaci problemy z przebiegu produkcyjnego, ktorych zwykly przebieg nie ma
 * @returns {Trafienie[]}
 */
export function tylkoWTestach(projekt, kandydaci) {
  const kod = kandydaci.filter((k) => TYPY.has(k.typ) && KOD.test(k.plik) && !czyTestowy(k.plik) && !czySkrypt(k.plik))
  if (!kod.length) return []
  const tresci = trescProjektu(projekt)
  /** @param {Kandydat} k @returns {string[]} pliki, ktore wymieniaja kandydata */
  const uzycia = (k) => {
    const wzor = k.typ === 'files' ? new RegExp(`['"\`][^'"\`\\n]*/${doslownie(modul(k.plik))}(?:\\.[cm]?[jt]sx?)?['"\`]`) : slowo(k.nazwa)
    return [...tresci].filter(([p, tresc]) => p !== k.plik && (KOD.test(p) ? wzor.test(tresc) : k.typ === 'files' && tresc.includes(k.plik))).map(([p]) => p)
  }
  /** @param {Kandydat} k @returns {Trafienie[]} */
  const ocen = (k) => {
    const caly = k.typ === 'files'
    // Plik index importuje sie nazwa katalogu, wiec jego nazwa niczego nie rozstrzyga.
    const gdzie = caly && modul(k.plik) === 'index' ? ['index'] : uzycia(k)
    if (gdzie.some((p) => !czyTestowy(p))) return caly ? eksporty(k.plik, tresci.get(k.plik) ?? '').flatMap(ocen) : []
    const testy = gdzie.filter((p) => TEST.test(p))
    const wlasny = testy.find((p) => modul(p).startsWith(`${modul(k.plik)}.`))
    // Caly plik bez wlasnego testu to zwykle pomocnik testow lezacy obok kodu.
    if (!testy.length || (caly && !wlasny)) return []
    const inne = testy.length > 1 ? `, plikow testow: ${testy.length}` : ''
    return [{ plik: k.plik, linia: k.linia, regula: 'knip/tylko-w-tescie', opis: `${caly ? 'caly plik' : k.nazwa} — uzywa go tylko test ${wlasny ?? testy[0]}${inne}` }]
  }
  return kod.flatMap(ocen)
}
