#!/usr/bin/env node
// Commity bez sprawdzenia w PR (punkt 7 pakietu testow): commit ze zmiana kodu ma po temacie akapit
// `Sprawdzono: <co uruchomiono i z jakim wynikiem>` albo `Sprawdzono: nie (<powod>)` (coding-rules, „Zakres zmian i bramki”).
// Skrypt wypisuje commity galezi ze zmiana kodu, ktore tej linii nie maja albo maja „nie” — /dev-pr wpisuje je do opisu PR
// i raportu, zeby operator wiedzial, ktorego kodu nic nie sprawdzilo, zanim go scali.
// Kod = plik poza wykluczeniami rozmiaru PR bez bota (dokumenty w docs/, .claude/, lockfile), poza pnpm-lock.yaml i *.md. Merge'e pomijane.
//
// Uzycie (z katalogu projektu albo z --projekt <katalog>):
//   niesprawdzone.mjs [--baza <ref>] [--czubek <ref>]   baza domyslnie najblizszy merge-base czubka z origin/main, main (albo master), czubek HEAD
// Wynik: JSON w jednej linii { baza, czubek, zKodem, niesprawdzone: [{ sha, temat, powod }] }; powod = "brak linii Sprawdzono"
//   albo "Sprawdzono: nie (...)". Kod wyjscia: 0 = ok, 2 = zle argumenty, 3 = wyjatek (JSON z polem wyjatek).

import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { bazaDomyslna, doRecenzji, FILTRY_BEZ_BOTA } from './rozmiar.mjs'

export const BRAK_STEMPLA = 'brak linii Sprawdzono'
const FILTRY_KODU = [...FILTRY_BEZ_BOTA, '!pnpm-lock.yaml', '!**/*.md']
// Rekord i pola `git log`: znaki sterujace, ktorych nie ma w tresci commita.
const KONIEC_REKORDU = '\x1e'
const KONIEC_POLA = '\x1f'
const KOD_ZLYCH_ARGUMENTOW = 2
const KOD_WYJATKU = 3

/**
 * Stempel z tresci commita: ostatnia linia zaczynajaca sie od `Sprawdzono:` (dosłownie, bez wciecia).
 * @param {string} tresc pelna wiadomosc commita
 * @returns {string | null} powod do listy albo null, gdy commit ma stempel z wynikiem
 */
export function powodBezSprawdzenia(tresc) {
  const linie = tresc.split('\n').filter((l) => l.startsWith('Sprawdzono:'))
  const stempel = linie.at(-1)?.slice('Sprawdzono:'.length).trim()
  if (!stempel) return BRAK_STEMPLA
  return /^nie\b/i.test(stempel) ? `Sprawdzono: ${stempel}` : null
}

/**
 * Rekordy `git log --name-only` w formacie z KONIEC_REKORDU i KONIEC_POLA: sha, temat, tresc, potem pliki.
 * @param {string} wyjscie
 * @returns {{ sha: string, temat: string, tresc: string, pliki: string[] }[]}
 */
export function commityZLogu(wyjscie) {
  return wyjscie.split(KONIEC_REKORDU).filter((r) => r.includes(KONIEC_POLA)).map((r) => {
    const [sha = '', temat = '', tresc = '', reszta = ''] = r.replace(/^\n+/, '').split(KONIEC_POLA)
    return { sha, temat, tresc, pliki: reszta.split('\n').map((p) => p.trim()).filter(Boolean) }
  })
}

/** @param {string} projekt @param {string[]} argumenty */
function git(projekt, argumenty) {
  const w = spawnSync('git', argumenty, { cwd: projekt, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (w.status !== 0) throw new Error(`git ${argumenty[0]}: ${(w.stderr ?? '').trim()}`)
  return w.stdout ?? ''
}

/**
 * @param {string} projekt
 * @param {string} [baza]
 * @param {string} [czubek] domyslnie HEAD
 */
export function niesprawdzone(projekt, baza, czubek = 'HEAD') {
  const sha = git(projekt, ['rev-parse', '--verify', `${czubek}^{commit}`]).trim()
  const od = baza ?? bazaDomyslna(projekt, czubek)
  const log = git(projekt, ['log', '--no-merges', '--name-only', `--format=${KONIEC_REKORDU}%H${KONIEC_POLA}%s${KONIEC_POLA}%B${KONIEC_POLA}`, `${od}..${sha}`])
  const zKodem = commityZLogu(log).filter((c) => c.pliki.some((p) => doRecenzji(p, FILTRY_KODU)))
  const lista = zKodem
    .map((c) => ({ sha: c.sha.slice(0, 8), temat: c.temat, powod: powodBezSprawdzenia(c.tresc) }))
    .filter((c) => c.powod !== null)
  return { baza: od, czubek: sha, zKodem: zKodem.length, niesprawdzone: lista }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /** @type {{ projekt?: string, baza?: string, czubek?: string }} */
  let o = {}
  try {
    o = parseArgs({ options: { projekt: { type: 'string' }, baza: { type: 'string' }, czubek: { type: 'string' } } }).values
  } catch (blad) {
    process.stderr.write(`niesprawdzone: ${blad instanceof Error ? blad.message : String(blad)}\nUzycie: niesprawdzone.mjs [--baza <ref>] [--czubek <ref>] [--projekt <katalog>]\n`)
    process.exit(KOD_ZLYCH_ARGUMENTOW)
  }
  try {
    process.stdout.write(`${JSON.stringify(niesprawdzone(o.projekt ?? process.cwd(), o.baza, o.czubek))}\n`)
  } catch (blad) {
    process.stdout.write(`${JSON.stringify({ wyjatek: blad instanceof Error ? blad.message : String(blad) })}\n`)
    process.exit(KOD_WYJATKU)
  }
}
