// Rownolegle etapy (punkt 10): stan autopilotow w kopiach repo z ich `.autopilot-state.json` — jedna tabela dla koordynatora.
// Stan sesji w tle (pracuje, czeka, skonczona) skill bierze z `claude agents --json`; tu tylko to, co zapisal pipeline.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { git } from './git.mjs'
import { kopieZadan } from './kopie.mjs'

const PLIK_STANU = '.autopilot-state.json'

/**
 * @typedef {{ numer: number, nazwa?: string, execute: string, review: string, fix: string }} FazaStanu
 * @typedef {{ fazy?: FazaStanu[], zakonczenie?: { walidacja?: string, compound?: string, complete?: string } }} StanAutopilota
 * @typedef {{ zadanie: string | null, kopia: string, galaz: string | null, etap: string, faza: string | null, gotoweDoSmoke: boolean,
 *   zmiany: number, niewypchniete: number | null, uwaga: string | null }} WierszStanu
 */

/**
 * @param {StanAutopilota | null} stan
 * @param {boolean} zarchiwizowane zadanie przeniesione do docs/completed/ (archiwizacja po zielonym automacie)
 * @returns {{ etap: string, faza: string | null, gotoweDoSmoke: boolean }}
 */
export function etapAutopilota(stan, zarchiwizowane) {
  if (zarchiwizowane) return { etap: 'gotowe do smoke\'u', faza: null, gotoweDoSmoke: true }
  if (!stan || !Array.isArray(stan.fazy)) return { etap: 'nie ruszył', faza: null, gotoweDoSmoke: false }
  const biezaca = stan.fazy.find((f) => f.execute !== 'done' || f.review !== 'done' || f.fix === 'pending')
  if (biezaca) {
    const krok = biezaca.execute !== 'done' ? 'budowa' : biezaca.review !== 'done' ? 'review' : 'poprawki'
    return { etap: krok, faza: `${biezaca.numer}/${stan.fazy.length}${biezaca.nazwa ? ` ${biezaca.nazwa}` : ''}`, gotoweDoSmoke: false }
  }
  const z = stan.zakonczenie ?? {}
  const krok = z.walidacja !== 'done' ? 'walidacja końcowa' : z.compound !== 'done' ? 'compound' : 'archiwizacja'
  return { etap: krok, faza: null, gotoweDoSmoke: false }
}

/** @param {string} plik @returns {StanAutopilota | null} */
function czytajStan(plik) {
  if (!existsSync(plik)) return null
  try {
    return JSON.parse(readFileSync(plik, 'utf8'))
  } catch {
    return null
  }
}

/** @param {string} projekt @returns {WierszStanu[]} */
export function stanKopii(projekt) {
  return kopieZadan(projekt).map((k) => {
    const aktywny = k.zadanie ? join(k.sciezka, 'docs/active', k.zadanie, PLIK_STANU) : ''
    const zarchiwizowane = Boolean(k.zadanie) && existsSync(join(k.sciezka, 'docs/completed', k.zadanie ?? ''))
    const odczyt = aktywny ? czytajStan(aktywny) : null
    const etap = k.poMerge ? { etap: 'scalone, do sprzątnięcia', faza: null, gotoweDoSmoke: false } : etapAutopilota(odczyt, zarchiwizowane)
    const uwaga = aktywny && existsSync(aktywny) && !odczyt ? `nieczytelny ${PLIK_STANU}` : k.zadanie ? null : 'kopia bez gałęzi feature/<zadanie>'
    const zmiany = git(k.sciezka, ['status', '--porcelain']).wyjscie
    const przod = git(k.sciezka, ['rev-list', '--count', '@{upstream}..HEAD'])
    return {
      zadanie: k.zadanie, kopia: k.sciezka, galaz: k.galaz, ...etap, uwaga,
      zmiany: zmiany ? zmiany.split('\n').length : 0,
      niewypchniete: przod.kod === 0 ? Number(przod.wyjscie) : null,
    }
  })
}
