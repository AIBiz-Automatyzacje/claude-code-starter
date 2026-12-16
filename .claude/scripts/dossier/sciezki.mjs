// Sciezki artefaktow fazy (deterministyczne z zadania i fazy — ponowne uruchomienie nadpisuje te same pliki).
// Ten sam wzor nazwy pliku bramek liczy dev-docs-execute-wf.js (plikBramek) — test pilnuje zgodnosci.

import { join } from 'node:path'

import { zUkosnikami } from '../system/platforma.mjs'

/**
 * @param {string} wyjscie katalog plikow
 * @param {string} sciezka katalog zadania
 * @param {number} faza
 * @returns {{ diff: string, dossier: string, bramki: string }}
 */
export function sciezkiArtefaktow(wyjscie, sciezka, faza) {
  const zadanie = sciezka.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  // `/` takze na Windows: sciezki ida do promptow reviewerow i do komend Basha, w ktorych `\` znika.
  const plik = (/** @type {string} */ nazwa) => zUkosnikami(join(wyjscie, nazwa))
  return {
    diff: plik(`review-diff-${zadanie}-faza-${faza}.diff`),
    dossier: plik(`review-ctx-${zadanie}-faza-${faza}.md`),
    bramki: plik(`bramki-${zadanie}-faza-${faza}.json`),
  }
}
