// Plik ustawien projektu `.claude/projekt.json`: wybory operatora i wyjatki bramek jednego projektu (recenzjaPr, listy wyjatkow).
// Szablon tego pliku nie dostarcza, wiec /sync-template go nie nadpisuje. Jeden odczyt dla wszystkich skryptow rdzenia.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const PLIK_USTAWIEN = '.claude/projekt.json'

/**
 * @param {string} projekt
 * @returns {{ dane: Record<string, unknown>, plik: boolean, blad: string | null }} zawartosc pliku ustawien projektu
 */
export function ustawieniaProjektu(projekt) {
  const sciezka = join(projekt, PLIK_USTAWIEN)
  if (!existsSync(sciezka)) return { dane: {}, plik: false, blad: null }
  try {
    const dane = JSON.parse(readFileSync(sciezka, 'utf8'))
    if (!dane || typeof dane !== 'object' || Array.isArray(dane)) return { dane: {}, plik: true, blad: `${PLIK_USTAWIEN}: oczekiwany obiekt JSON` }
    return { dane, plik: true, blad: null }
  } catch (e) {
    return { dane: {}, plik: true, blad: `${PLIK_USTAWIEN}: ${e instanceof Error ? e.message : String(e)}` }
  }
}
