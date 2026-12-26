// Bramka tsc: `tsc --noEmit` calego projektu (konfiguracja z wykrycia). Kazdy blad TS = porazka — typecheck ma byc zielony
// niezaleznie od tego, ktora faza blad wprowadzila.

import { bladNarzedzia, uruchom } from './uruchom.mjs'

const SUFIT_SEKUND = 600
// `plik(linia,kolumna): error TSnnnn: opis` albo blad bez pliku (`error TS5058: ...`).
const BLAD_TS = /^(?:(.+?)\((\d+),\d+\): )?error (TS\d+): (.*)$/gm

/** @typedef {import('./uruchom.mjs').WynikBramki} WynikBramki */

/**
 * Konfiguracja po rozwinieciu przez sam tsc (komentarze, `extends`); null, gdy jej nie rozwinal — blad pokaze wtedy zwykly przebieg.
 * @param {string} projekt @param {string} bin @param {string} konfiguracja
 * @returns {{ files?: string[], include?: string[], references?: { path: string }[] } | null}
 */
function rozwinieta(projekt, bin, konfiguracja) {
  const p = uruchom(bin, ['--showConfig', '-p', konfiguracja], { cwd: projekt, sufitSekund: SUFIT_SEKUND })
  try {
    return p.kod === 0 ? JSON.parse(p.stdout) : null
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return null
  }
}

/**
 * Konfiguracje do sprawdzenia. Szablon Vite ma w tsconfig.json puste `files` i same `references`, a `tsc -p` nie wchodzi w references:
 * w dashboardzie bramka konczyla sie wtedy w 0,2 s zielonym wynikiem, choc nie sprawdzila zadnego pliku.
 * @param {string} projekt @param {string} bin @param {string} konfiguracja
 * @returns {string[] | null} null = projekty z references zaleza od siebie, wiec osobno ich nie sprawdzimy
 */
function konfiguracje(projekt, bin, konfiguracja) {
  const glowna = rozwinieta(projekt, bin, konfiguracja)
  if (!glowna?.references?.length || glowna.files?.length || glowna.include?.length) return [konfiguracja]
  const wskazane = glowna.references.map((r) => r.path)
  return wskazane.some((w) => rozwinieta(projekt, bin, w)?.references?.length) ? null : wskazane
}

/**
 * @param {string} projekt
 * @param {{ bin: string, konfiguracja: string | null }} narzedzie
 * @returns {WynikBramki}
 */
export function bramkaTsc(projekt, narzedzie) {
  const lista = konfiguracje(projekt, narzedzie.bin, narzedzie.konfiguracja ?? 'tsconfig.json')
  if (!lista) return { status: 'brak', sekundy: null, trafienia: [], powod: 'tsconfig.json nie wskazuje plikow, a projekty z references zaleza od siebie: typow nie sprawdzono' }
  /** @type {WynikBramki} */
  const wynik = { status: 'ok', sekundy: 0, trafienia: [] }
  for (const konfiguracja of lista) {
    const p = uruchom(narzedzie.bin, ['--noEmit', '-p', konfiguracja, '--pretty', 'false'], { cwd: projekt, sufitSekund: SUFIT_SEKUND })
    wynik.sekundy = Math.round(((wynik.sekundy ?? 0) + p.sekundy) * 10) / 10
    if (p.kod === 0) continue
    const trafienia = [...p.stdout.matchAll(BLAD_TS)].map((m) => ({ plik: m[1] ?? null, linia: m[2] ? Number(m[2]) : null, regula: m[3], opis: m[4] }))
    if (!trafienia.length) return bladNarzedzia(p, 'tsc')
    wynik.status = 'porazka'
    wynik.trafienia.push(...trafienia)
  }
  return wynik
}
