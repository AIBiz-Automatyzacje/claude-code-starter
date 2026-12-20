// Rownolegle etapy (punkt 10): wywolania gita i odczyt planow zadan z galezi `feature/<zadanie>`.

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

import { nazwaZadania, parsujPlan } from '../plan/plan-techniczny.mjs'

const BUFOR_GITA = 64 * 1024 * 1024

/**
 * @param {string} katalog
 * @param {string[]} argumenty
 * @returns {{ kod: number, wyjscie: string, blad: string }}
 */
export function git(katalog, argumenty) {
  const w = spawnSync('git', ['-C', katalog, ...argumenty], { encoding: 'utf8', maxBuffer: BUFOR_GITA })
  return { kod: w.status ?? 1, wyjscie: (w.stdout ?? '').trim(), blad: (w.stderr ?? '').trim() }
}

/** @param {string} projekt @returns {string} domyslna galaz (origin/HEAD), bez remote'a `main` */
export function galazGlowna(projekt) {
  const zdalna = git(projekt, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])
  if (zdalna.kod === 0 && zdalna.wyjscie) return zdalna.wyjscie.replace(/^origin\//, '')
  return git(projekt, ['rev-parse', '--verify', '--quiet', 'refs/heads/master']).kod === 0
    && git(projekt, ['rev-parse', '--verify', '--quiet', 'refs/heads/main']).kod !== 0 ? 'master' : 'main'
}

/** @param {string} projekt @param {string} galaz @returns {boolean} */
export const galazIstnieje = (projekt, galaz) => git(projekt, ['rev-parse', '--verify', '--quiet', `refs/heads/${galaz}`]).kod === 0

/** @param {string} projekt @param {string} galaz @param {string} glowna @returns {string[]} commity galezi spoza glownej */
function wlasneCommity(projekt, galaz, glowna) {
  const w = git(projekt, ['rev-list', `refs/heads/${galaz}`, `^refs/heads/${glowna}`])
  return w.kod === 0 && w.wyjscie ? w.wyjscie.split('\n') : []
}

/**
 * Wspolne commity galezi dwoch zadan spoza glownej: jeden plan powstal na galezi drugiego zamiast od glownej.
 * @param {string} projekt
 * @param {string} a
 * @param {string} b
 * @returns {number | null} liczba wspolnych commitow; null = brak ktorejs galezi albo glownej
 */
export function wspolneCommity(projekt, a, b) {
  const glowna = galazGlowna(projekt)
  if (![`feature/${a}`, `feature/${b}`, glowna].every((g) => galazIstnieje(projekt, g))) return null
  const cb = new Set(wlasneCommity(projekt, `feature/${b}`, glowna))
  return wlasneCommity(projekt, `feature/${a}`, glowna).filter((c) => cb.has(c)).length
}

/**
 * Plan techniczny zadania: sciezka pliku na dysku albo nazwa zadania (plan z `docs/plans/` na galezi `feature/<zadanie>`,
 * bo /dev-plan commituje plan na galezi zadania, a glowny katalog wraca potem na glowna).
 * @param {string} projekt
 * @param {string} wskazanie
 * @returns {{ zadanie: string, plan: import('../plan/plan-techniczny.mjs').Plan, zrodlo: string } | { blad: string }}
 */
export function wczytajPlan(projekt, wskazanie) {
  const plik = isAbsolute(wskazanie) ? wskazanie : join(projekt, wskazanie)
  if (wskazanie.endsWith('.md') && existsSync(plik)) {
    const zadanie = nazwaZadania(wskazanie)
    return { zadanie, plan: parsujPlan(readFileSync(plik, 'utf8')), zrodlo: wskazanie }
  }
  if (wskazanie.endsWith('.md')) return { blad: `nie ma pliku planu ${wskazanie}` }
  const galaz = `feature/${wskazanie}`
  if (!galazIstnieje(projekt, galaz)) return { blad: `nie ma gałęzi ${galaz} — podaj ścieżkę planu albo nazwę zadania z /dev-plan` }
  const lista = git(projekt, ['ls-tree', '-r', '--name-only', `refs/heads/${galaz}`, '--', 'docs/plans/'])
  const plany = lista.wyjscie.split('\n').filter((p) => p.endsWith('-plan.md') && nazwaZadania(p) === wskazanie).sort()
  const ostatni = plany.at(-1)
  if (!ostatni) return { blad: `gałąź ${galaz} nie ma planu docs/plans/*-${wskazanie}-plan.md` }
  const tresc = git(projekt, ['show', `refs/heads/${galaz}:${ostatni}`])
  if (tresc.kod !== 0) return { blad: `nie da się odczytać ${ostatni} z ${galaz}: ${tresc.blad}` }
  return { zadanie: wskazanie, plan: parsujPlan(tresc.wyjscie), zrodlo: `${galaz}:${ostatni}` }
}

/**
 * @param {string} projekt
 * @returns {{ sciezka: string, galaz: string | null }[]} kopie robocze repo (`git worktree list`), glowna pierwsza
 */
export function listaKopii(projekt) {
  const w = git(projekt, ['worktree', 'list', '--porcelain'])
  if (w.kod !== 0) return []
  return w.wyjscie.split(/\n\n+/).map((blok) => ({
    sciezka: /^worktree (.+)$/m.exec(blok)?.[1] ?? '',
    galaz: /^branch refs\/heads\/(.+)$/m.exec(blok)?.[1] ?? null,
  })).filter((k) => k.sciezka)
}

/** @param {string} projekt @param {string} rewizja @param {string} sciezka @returns {boolean} */
const wDrzewie = (projekt, rewizja, sciezka) => git(projekt, ['cat-file', '-e', `${rewizja}:${sciezka}`]).kod === 0

/**
 * Zadania w toku: lokalna galaz `feature/<zadanie>` z katalogiem zadania (docs/active albo docs/completed po archiwizacji),
 * ktorego archiwum nie ma jeszcze na glownej (PR nie scalony).
 * @param {string} projekt
 * @returns {string[]}
 */
export function zadaniaWToku(projekt) {
  const glowna = galazGlowna(projekt)
  const galezie = git(projekt, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/feature/']).wyjscie
  return galezie.split('\n').filter(Boolean).map((g) => g.slice('feature/'.length)).filter((z) => {
    const ref = `refs/heads/feature/${z}`
    const naGalezi = wDrzewie(projekt, ref, `docs/active/${z}`) || wDrzewie(projekt, ref, `docs/completed/${z}`)
    return naGalezi && !wDrzewie(projekt, `refs/heads/${glowna}`, `docs/completed/${z}`)
  }).sort()
}
