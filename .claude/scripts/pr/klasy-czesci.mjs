#!/usr/bin/env node
// Klasy bledow z wczesniejszych czesci PR zadania, do sprawdzenia w czesci N przed wyslaniem. Dashboard E2: 13 z 21 uwag P1/P2
// w dalszych czesciach mialo klase, ktora bot zglosil juz we wczesniejszej. Kod czesci N powstal, zanim wczesniejsza czesc
// przeszla recenzje bota, wiec reguly z jej compoundu nie widzial ani builder, ani recenzent fazy.
//
// Uzycie (z katalogu projektu albo z --projekt <katalog>):
//   klasy-czesci.mjs --zadanie <nazwa> --czesc N [--glowna <ref, domyslnie origin/main>]
// Reguly: wpisy docs/solutions/ na glownej z polem `zrodlo` wskazujacym zadanie. Zakres czesci: tabela „Części PR”
// z podsumowania na galezi feature/<zadanie> (ta sama, z ktorej etap `start` bierze galaz czesci).
// Wynik: JSON w jednej linii { ok, czesc, zakres, plikiKodu, reguly: [{ klasa, regula, wpis }], sprawdz }.
// sprawdz = false: pierwsza czesc, brak wpisow albo brak plikow kodu. Kod wyjscia: 0 = ok, 2 = zle argumenty, 3 = wyjatek.

import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { czytajFrontmatter } from '../wiedza/frontmatter.mjs'
import { plikKodu } from './po-archiwum.mjs'

const KOD_ZLYCH_ARGUMENTOW = 2
const KOD_WYJATKU = 3
const SHA = /^[0-9a-f]{7,40}$/i

/** @param {string} projekt @param {string[]} argumenty @returns {string} */
function git(projekt, argumenty) {
  const w = spawnSync('git', argumenty, { cwd: projekt, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (w.status !== 0) throw new Error(`git ${argumenty.join(' ')}: ${(w.stderr ?? '').trim()}`)
  return w.stdout ?? ''
}

/**
 * Granice czesci N z tabeli „Części PR”: | Część | Fazy | Od | Do | Plików |. Ostatnia czesc konczy sie na czubku galezi.
 * @param {string} podsumowanie @param {number} czesc @param {string} galaz
 * @returns {{ od: string, do: string }}
 */
export function graniceCzesci(podsumowanie, czesc, galaz) {
  const sekcja = /^## Części PR[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(podsumowanie.replace(/\r\n/g, '\n'))?.[1] ?? ''
  const wiersze = sekcja.split('\n').map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((k) => k.replace(/[`*]/g, '').trim()))
    .filter((k) => k.length >= 5 && /^\d+$/.test(k[0]))
  const wiersz = wiersze.find((k) => Number(k[0]) === czesc)
  if (!wiersz || !SHA.test(wiersz[2])) throw new Error(`brak części ${czesc} w tabeli „Części PR” podsumowania`)
  return { od: wiersz[2], do: SHA.test(wiersz[3]) ? wiersz[3] : galaz }
}

/**
 * @param {string} projekt
 * @param {{ zadanie: string, czesc: number, glowna?: string }} o
 */
export function klasyCzesci(projekt, { zadanie, czesc, glowna = 'origin/main' }) {
  const galaz = `feature/${zadanie}`
  if (czesc < 2) return { ok: true, czesc, zakres: null, plikiKodu: [], reguly: [], sprawdz: false }
  const granice = graniceCzesci(git(projekt, ['show', `${galaz}:docs/completed/${zadanie}/${zadanie}-podsumowanie.md`]), czesc, galaz)
  const plikiKodu = git(projekt, ['diff', '--name-only', '--diff-filter=d', `${granice.od}..${granice.do}`]).split('\n').filter((p) => p && plikKodu(p))
  // Nazwa zadania jako cale slowo: „etap-5” nie lapie „etap-5-interakcje”.
  const zTegoZadania = new RegExp(`(?:^|[^\\w-])${zadanie.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^\\w-])`)
  const reguly = git(projekt, ['ls-tree', '-r', '--name-only', glowna, '--', 'docs/solutions']).split('\n')
    .filter((p) => p.endsWith('.md') && !p.includes('/_archived/'))
    .flatMap((wpis) => {
      const pola = czytajFrontmatter(git(projekt, ['show', `${glowna}:${wpis}`]))?.pola ?? {}
      const zrodlo = typeof pola.zrodlo === 'string' ? pola.zrodlo : ''
      return zTegoZadania.test(zrodlo) && /\bPR\b/.test(zrodlo) ? [{ klasa: String(pola.klasa ?? ''), regula: String(pola.regula ?? ''), wpis }] : []
    })
  return { ok: true, czesc, zakres: `${granice.od}..${granice.do}`, plikiKodu, reguly, sprawdz: reguly.length > 0 && plikiKodu.length > 0 }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /** @type {{ projekt?: string, zadanie?: string, czesc?: string, glowna?: string }} */
  let o = {}
  try {
    o = parseArgs({ options: { projekt: { type: 'string' }, zadanie: { type: 'string' }, czesc: { type: 'string' }, glowna: { type: 'string' } } }).values
    if (!o.zadanie || !/^[\w.-]+$/.test(o.zadanie)) throw new Error('brak albo zla nazwa --zadanie')
    if (!o.czesc || !/^[1-9]\d*$/.test(o.czesc)) throw new Error('--czesc musi byc numerem czesci')
  } catch (blad) {
    process.stderr.write(`klasy-czesci: ${blad instanceof Error ? blad.message : String(blad)}\nUzycie: klasy-czesci.mjs --zadanie <nazwa> --czesc N [--glowna <ref>] [--projekt <katalog>]\n`)
    process.exit(KOD_ZLYCH_ARGUMENTOW)
  }
  try {
    process.stdout.write(`${JSON.stringify(klasyCzesci(o.projekt ?? process.cwd(), { zadanie: o.zadanie, czesc: Number(o.czesc), glowna: o.glowna }))}\n`)
  } catch (blad) {
    process.stdout.write(`${JSON.stringify({ ok: false, wyjatek: blad instanceof Error ? blad.message : String(blad) })}\n`)
    process.exit(KOD_WYJATKU)
  }
}
