// Reguly z przeoczen: klasy bledow, ktore bot PR znalazl po naszym review co najmniej w dwoch pull requestach (reguly.json).
// Do grudnia 2026 propozycje z compoundu lezaly w docs/reviews/propozycje-do-reviewerow.md projektow i nie wracaly do review
// (54 od polowy listopada). Cala lista w poleceniu recenzenta bylaby szumem, wiec regula idzie do niego tylko wtedy, gdy jej
// wyzwalacz trafia w dodane linie fazy, razem z miejscami do obejrzenia.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { KOD_PLIK, PLIK_TESTU, UI_PLIK } from '../dossier/sygnaly.mjs'

export const PLIK_REGUL = fileURLToPath(new URL('./reguly.json', import.meta.url))
export const OSIE = ['correctness', 'security', 'test-coverage', 'spec-compliance', 'code-quality', 'performance']
export const GDZIE = ['kod', 'widok', 'testy', 'sql', 'wszedzie']
// Prog wejscia na liste: klasa z jednego PR to przypadek, z dwoch — wzorzec.
export const MIN_ZRODEL = 2
// Limity bloku w dossier: recenzent ma obejrzec wskazane miejsca, a nie przepisac diff.
const NA_OS = 8
const MIEJSC_NA_REGULE = 4

const SQL_PLIK = /\.sql$/i
const POZA_KODEM = /^(docs|\.claude)\//

/** @typedef {import('../dossier/sygnaly.mjs').DodaneLinie} DodaneLinie */
/** @typedef {{ id: string, os: string, klasa: string, gdzie: string, linia: string, sprawdz: string, zrodla: string[] }} Regula */
/** @typedef {{ opis: string, przejrzane: Record<string, number>, reguly: Regula[] }} ListaRegul */
/** @typedef {{ regula: Regula, miejsca: string[], wszystkich: number }} Dopasowanie */
/** @typedef {{ dobrane: Dopasowanie[], pominiete: string[] }} Dobor */

/** @param {string} [plik] @returns {ListaRegul} */
export function wczytajReguly(plik = PLIK_REGUL) {
  return JSON.parse(readFileSync(plik, 'utf8'))
}

/** @param {string} gdzie @param {string} plik @returns {boolean} czy regula dotyczy tego rodzaju pliku */
function dotyczyPliku(gdzie, plik) {
  if (POZA_KODEM.test(plik)) return false
  const test = PLIK_TESTU.test(plik)
  const sql = SQL_PLIK.test(plik)
  if (gdzie === 'testy') return test && KOD_PLIK.test(plik)
  if (test) return false
  if (gdzie === 'sql') return sql
  if (gdzie === 'widok') return UI_PLIK.test(plik)
  return KOD_PLIK.test(plik) || (gdzie === 'wszedzie' && (sql || /\.sh$/.test(plik)))
}

/**
 * Reguly pasujace do dodanych linii, najwyzej NA_OS na os: pierwszenstwo ma regula z wiekszej liczby PR.
 * @param {DodaneLinie} dodane
 * @param {Regula[]} reguly
 * @returns {Dobor}
 */
export function dobierzReguly(dodane, reguly) {
  /** @type {Dopasowanie[]} */
  const pasujace = []
  for (const regula of reguly) {
    const wzorzec = new RegExp(regula.linia, 'i')
    const miejsca = Object.keys(dodane).sort().filter((p) => dotyczyPliku(regula.gdzie, p))
      .flatMap((p) => dodane[p].filter((l) => wzorzec.test(l.tekst)).map((l) => `${p}:${l.nr}`))
    if (miejsca.length) pasujace.push({ regula, miejsca: miejsca.slice(0, MIEJSC_NA_REGULE), wszystkich: miejsca.length })
  }
  /** @type {Dopasowanie[]} */
  const dobrane = []
  /** @type {string[]} */
  const pominiete = []
  for (const os of OSIE) {
    const osi = pasujace.filter((d) => d.regula.os === os).sort((a, b) => b.regula.zrodla.length - a.regula.zrodla.length)
    dobrane.push(...osi.slice(0, NA_OS))
    pominiete.push(...osi.slice(NA_OS).map((d) => d.regula.id))
  }
  return { dobrane, pominiete }
}

/** @param {Dobor} dobor @returns {string} sekcja dossier, reguly pogrupowane wg osi */
export function blokRegul({ dobrane, pominiete }) {
  if (!dobrane.length) return 'Brak regul pasujacych do zmian.'
  const osie = OSIE.filter((os) => dobrane.some((d) => d.regula.os === os)).map((os) => [
    `### ${os}`, '',
    ...dobrane.filter((d) => d.regula.os === os).map((d) => {
      const reszta = d.wszystkich > d.miejsca.length ? ` i ${d.wszystkich - d.miejsca.length} dalszych` : ''
      return `- [${d.regula.id}] ${d.regula.sprawdz}\n  Miejsca: ${d.miejsca.join(', ')}${reszta}`
    }),
  ].join('\n'))
  return [...osie, ...(pominiete.length ? [`Poza limitem (pasuja, nie podano): ${pominiete.join(', ')}`] : [])].join('\n\n')
}
