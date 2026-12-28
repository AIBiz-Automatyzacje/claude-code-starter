// Przeszkody srodowiska E2E zadania: co przeszkadzalo testerowi poza kodem i jak to obszedl. Kazda faza ma nowego testera, wiec
// bez zapisu ta sama przeszkoda byla odkrywana od nowa (dashboard E6: limit 60 zapytan/min i nieaktualny port w skillu weryfikacji
// w fazach 4, 6 i 7; recenzja czekala na testera lacznie ok. 32 min). Zapisuje tester zaraz po obejsciu, czytaja: tester nastepnej
// porcji i fazy (pole `przeszkody` polecenia `scenariusze`), naprawiacz i autor smoke'u.
// Osobny plik zadania, nie known-issues: tamte wpisy ida do opisu PR i do przegladu otwartych usterek kodu.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const PLIK_PRZESZKOD = 'przeszkody-e2e.md'
const NAGLOWEK = '# Przeszkody środowiska E2E\n\nCo przeszkadzało testerowi poza kodem i jak to obejść. Zapisuje `e2e.mjs przeszkoda`.\n\n'
const WPIS = /^- \[faza (\d+)\] (.+) → obejście: (.+)$/

/** @typedef {{ faza: number, problem: string, obejscie: string }} Przeszkoda */

/** @param {unknown} tekst @returns {string} jedna linia, bez separatora wpisu w tresci */
const jednaLinia = (tekst) => (typeof tekst === 'string' ? tekst : '').replace(/\s+/g, ' ').replaceAll(' → obejście: ', ' — obejście: ').trim()

// Plik idzie do commita i do listy smoke'u, a tester cytuje komunikat bledu doslownie: ten bywa z adresem bazy albo haslem.
const NAZWA_SEKRETU = /PASS|HASLO|SECRET|TOKEN|KEY|DB_URL|DATABASE_URL/i
const ZASLONA = '***'
const MIN_DLUGOSC_SEKRETU = 6

/** @param {string} tekst @param {Record<string, string>} env wartosci .env.e2e @returns {string} */
function bezSekretow(tekst, env) {
  const wartosci = Object.entries(env).filter(([k, v]) => NAZWA_SEKRETU.test(k) && v.length >= MIN_DLUGOSC_SEKRETU).map(([, v]) => v)
  return wartosci.sort((a, b) => b.length - a.length).reduce((t, v) => t.replaceAll(v, ZASLONA), tekst)
    .replace(/(:\/\/[^\s:/@]*):[^\s/]+@/g, `$1:${ZASLONA}@`)
    .replace(/\b(\w*(?:PASSWORD|HASLO|SECRET|TOKEN|API_KEY|_KEY)\w*)=("[^"]*"|'[^']*'|[^\s"']+)/gi, `$1=${ZASLONA}`)
}

/** @param {string} katalogZadania @returns {Przeszkoda[]} */
export function przeszkodyZadania(katalogZadania) {
  const plik = join(katalogZadania, PLIK_PRZESZKOD)
  if (!existsSync(plik)) return []
  return readFileSync(plik, 'utf8').split('\n').flatMap((l) => {
    const m = WPIS.exec(l)
    return m ? [{ faza: Number(m[1]), problem: m[2], obejscie: m[3] }] : []
  })
}

/**
 * Dopisuje przeszkode; ten sam problem (bez wielkosci liter) dostaje nowe obejscie zamiast drugiego wpisu.
 * @param {string} katalogZadania
 * @param {number} faza
 * @param {{ problem?: unknown, obejscie?: unknown }} wpis
 * @param {Record<string, string>} [env] zmienne .env.e2e: wartosci hasel i kluczy sa zaslaniane w obu polach
 * @returns {Przeszkoda[] | null} lista po zapisie; null = pusty problem albo obejscie (nic nie zapisano)
 */
export function dopiszPrzeszkode(katalogZadania, faza, wpis, env = {}) {
  const tekst = (/** @type {unknown} */ t) => bezSekretow(jednaLinia(t), env)
  const nowa = { faza, problem: tekst(wpis.problem), obejscie: tekst(wpis.obejscie) }
  if (!nowa.problem || !nowa.obejscie) return null
  const inne = przeszkodyZadania(katalogZadania).filter((p) => p.problem.toLowerCase() !== nowa.problem.toLowerCase())
  const lista = [...inne, nowa]
  writeFileSync(join(katalogZadania, PLIK_PRZESZKOD), `${NAGLOWEK}${lista.map((p) => `- [faza ${p.faza}] ${p.problem} → obejście: ${p.obejscie}`).join('\n')}\n`)
  return lista
}
