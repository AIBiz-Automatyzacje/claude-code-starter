#!/usr/bin/env node
// Kontrakt .coderabbit.yaml, ktorego potrzebuje pipeline /dev-pr (punkty 4, 7, 10, 18 znalezisk). Sam plik nic nie gwarantuje: aa-exam
// mial config sprzed szablonu z `request_changes_workflow: true` i bez wytycznych, a piszemy_wirale nie mial go wcale (26 z 27 watkow
// tury 1 do notatek poza kodem). Parser bez pakietu yaml, jak rozmiar.mjs: projekt nie musi go miec.
//
// Uzycie: node .claude/scripts/pr/kontrakt-bota.mjs [--projekt <katalog>] [--czubek <ref>] [--galaz <galaz docelowa>]
// Wynik: jedna linia JSON { plik, odstepstwa, ostrzezenia }. Kod wyjscia: 0 = ok, 2 = zle argumenty.

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { PLIK_INDEKSU } from '../wiedza/indeks.mjs'
import { doRecenzji, filtrySciezek } from './rozmiar.mjs'

export const WYMAGANE_WYKLUCZENIA = ['!.claude/**', '!docs/**/*.md', '!**/CLAUDE.md']
// Config sprzed 30.12.2026 wyklucza cale docs/: to nadal zgodne z kontraktem, a o niewidocznym kodzie mowi ostrzezenieKoduWDocs.
const CALE_DOCS = '!docs/**'
const PLIK_KODU = /\.(?:[cm]?[jt]sx?|py|sh|sql|rb|php|go|rs|swift|kt|ps1|service)$/
// Do 1.01.2027 bot pomijal PR synca po tym slowie w tytule. Tytul nie mowi, co PR zmienia: aa-exam PR #83 i #84 mialy to slowo i zmiany
// w package.json i w ustawieniach testow, wiec weszly bez recenzji. Teraz decyduja pliki (path_filters), a slowo w configu to ostrzezenie.
export const SLOWO_SYNCA = 'chore(szablon)'
const PLIK = '.coderabbit.yaml'
const KOD_ZLYCH_ARGUMENTOW = 2

/** @param {string} s */
const bezCudzyslowu = (s) => s.trim().replace(/^(['"])(.*)\1$/, '$2')

/**
 * Wartosc pierwszego klucza o tej nazwie (bez komentarza) albo null.
 * @param {string} tresc @param {string} klucz @param {number} [odLinii]
 * @returns {string | null}
 */
function wartosc(tresc, klucz, odLinii = 0) {
  for (const l of tresc.split('\n').slice(odLinii)) {
    const m = new RegExp(`^\\s*${klucz}:\\s*(.*?)\\s*(?:#.*)?$`).exec(l)
    if (m) return bezCudzyslowu(m[1])
  }
  return null
}

/**
 * Elementy listy pod kluczem albo null, gdy klucza nie ma.
 * @param {string} tresc @param {string} klucz
 * @returns {string[] | null}
 */
function lista(tresc, klucz) {
  const linie = tresc.split('\n')
  // Lista w jednej linii (`klucz: [a, "b"]`) — weryfikacja partii, punkt 55 (28): dawala falszywe ostrzezenie synca.
  for (const l of linie) {
    const w = new RegExp(`^\\s*${klucz}:\\s*\\[(.*)\\]\\s*(?:#.*)?$`).exec(l)
    if (w) return (w[1] ?? '').split(',').map((e) => bezCudzyslowu(e)).filter(Boolean)
  }
  const start = linie.findIndex((l) => new RegExp(`^\\s*${klucz}:\\s*(#.*)?$`).test(l))
  if (start === -1) return null
  const wynik = []
  for (const l of linie.slice(start + 1)) {
    if (!l.trim() || l.trim().startsWith('#')) continue
    const m = /^\s*-\s+(.*?)\s*(?:\s#.*)?$/.exec(l)
    if (!m) break
    wynik.push(bezCudzyslowu(m[1]))
  }
  return wynik
}

/**
 * Wpisy `filePatterns`: sam tekst albo obiekt `{ files, applyTo }` (w bloku albo w klamrach). `files` moze miec kilka sciezek po przecinku.
 * @param {string} tresc
 * @returns {Array<{ pliki: string[], obiekt: boolean }>}
 */
export function wytyczneBota(tresc) {
  const linie = tresc.split('\n')
  const start = linie.findIndex((l) => /^\s*filePatterns:\s*(#.*)?$/.test(l))
  if (start === -1) return (lista(tresc, 'filePatterns') ?? []).map((p) => ({ pliki: [p], obiekt: false }))
  /** @type {string[]} */
  const wpisy = []
  const wciecieKlucza = linie[start].search(/\S/)
  for (const l of linie.slice(start + 1)) {
    if (!l.trim() || l.trim().startsWith('#')) continue
    const m = /^\s*-\s+(.*)$/.exec(l)
    if (m) wpisy.push(m[1])
    // Dalsze pole obiektu stoi glebiej niz klucz listy; inaczej to juz nastepny klucz configu.
    else if (wpisy.length && l.search(/\S/) > wciecieKlucza) wpisy[wpisy.length - 1] += `\n${l.trim()}`
    else break
  }
  return wpisy.map((w) => {
    const files = /(?:^|[{,\n])\s*files:\s*("[^"]*"|'[^']*'|[^,}\n#]+)/.exec(w)
    if (files) return { pliki: bezCudzyslowu(files[1]).split(',').map((p) => p.trim()).filter(Boolean), obiekt: true }
    return { pliki: [bezCudzyslowu(w.replace(/\s#.*$/, ''))], obiekt: false }
  })
}

/** @param {string} tresc @param {string} sekcja @param {string} klucz */
function wSekcji(tresc, sekcja, klucz) {
  const start = tresc.split('\n').findIndex((l) => new RegExp(`^\\s*${sekcja}:\\s*(#.*)?$`).test(l))
  return start === -1 ? null : wartosc(tresc, klucz, start + 1)
}

/**
 * Odstepstwa configu od kontraktu pipeline'u.
 * @param {string} tresc
 * @param {{ galaz?: string | null, istnieje?: (plik: string) => boolean }} [opcje]
 * @returns {string[]}
 */
export function odstepstwaKontraktu(tresc, { galaz = null, istnieje = () => true } = {}) {
  const wynik = []
  const filtry = filtrySciezek(tresc)
  const brakujace = WYMAGANE_WYKLUCZENIA.filter((f) => !filtry.includes(f) && !(f.startsWith('!docs/') && filtry.includes(CALE_DOCS)))
  if (brakujace.length) wynik.push(`path_filters bez wykluczen: ${brakujace.join(', ')}`)
  if (wartosc(tresc, 'request_changes_workflow') !== 'false') wynik.push('request_changes_workflow nie jest false: otwarty watek trzyma CHANGES_REQUESTED')
  if (wSekcji(tresc, 'auto_review', 'enabled') !== 'true') wynik.push('auto_review.enabled nie jest true')
  if (wartosc(tresc, 'auto_incremental_review') !== 'true') wynik.push('auto_incremental_review nie jest true: tury nie dostana recenzji przyrostowej')
  if (wartosc(tresc, 'review_status') !== 'true') wynik.push('review_status nie jest true')
  if (wartosc(tresc, 'language') !== 'pl-PL') wynik.push('language nie jest pl-PL')
  const galezie = lista(tresc, 'base_branches')
  if (galaz && galezie && !galezie.includes(galaz)) wynik.push(`base_branches nie obejmuje galezi docelowej ${galaz}`)
  const wytyczne = wytyczneBota(tresc).flatMap((w) => w.pliki)
  if (!wytyczne.length) wynik.push('knowledge_base.code_guidelines.filePatterns puste: bot nie zna regul projektu')
  else {
    const martwe = wytyczne.filter((p) => !p.includes('*') && !istnieje(p))
    if (martwe.length) wynik.push(`filePatterns wskazuje nieistniejace pliki: ${martwe.join(', ')}`)
  }
  return wynik
}

/**
 * Sprzecznosc CLAUDE.md z baza PR (aa-exam PR #48: dokument kazal PR-y do develop, a start tworzyl je do main).
 * @param {string} claudeMd @param {string | null} galaz
 * @returns {string[]}
 */
export function ostrzezeniaBazy(claudeMd, galaz) {
  if (!galaz) return []
  const inne = [...claudeMd.matchAll(/\b(?:PR-y|PR|branche?|gałęzie|feature\S*)\b[^\n]{0,40}\bdo\s+`?(develop|dev|staging)`?/gi)].map((m) => m[1])
  return [...new Set(inne)].filter((g) => g !== galaz).map((g) => `CLAUDE.md kieruje PR-y do ${g}, a baza PR to ${galaz}`)
}

/**
 * O pominieciu recenzji decyduja zmienione pliki, nie tytul. PR z samym .coderabbit.yaml zuzywal recenzje z limitu (vibersi PR #70,
 * dashboard PR #258, 0 uwag). Ostrzezenia, nie odstepstwa: odstepstwo zatrzymaloby start /dev-pr w kazdym projekcie ze starszym configiem.
 * @param {string} tresc
 * @returns {string[]}
 */
export function ostrzezeniaSynca(tresc) {
  const wynik = []
  // Bot szuka slowa w tytule bez wzgledu na wielkosc liter, wiec samo „chore” tez pomija PR synca.
  const slowo = lista(tresc, 'ignore_title_keywords')?.find((s) => s && SLOWO_SYNCA.includes(s.toLowerCase()))
  if (slowo) {
    wynik.push(`ignore_title_keywords ma "${slowo}", wiec bot pomija PR z tym tytulem takze wtedy, gdy zmienia kod albo package.json: usun ten wiersz`)
  }
  if (doRecenzji(PLIK, filtrySciezek(tresc))) {
    wynik.push(`path_filters bez "!${PLIK}", wiec PR z samymi ustawieniami bota zuzywa recenzje z limitu: dopisz ten wiersz`)
  }
  return wynik
}

/**
 * Kod w docs/, ktorego bot nie recenzuje, bo config wyklucza caly katalog (dashboard: skrypty serwera w docs/setup/).
 * @param {string} tresc
 * @param {string[]} plikiDocs sledzone pliki z docs/
 * @returns {string[]}
 */
export function ostrzezenieKoduWDocs(tresc, plikiDocs) {
  const kod = plikiDocs.filter((p) => PLIK_KODU.test(p))
  if (!kod.length || !filtrySciezek(tresc).includes(CALE_DOCS)) return []
  return [`path_filters ma "${CALE_DOCS}", wiec bot nie recenzuje kodu w docs/ (plikow: ${kod.length}, np. ${kod[0]}): zamien ten wiersz na wykluczenia dokumentow z .claude/skills/coderabbit-setup/templates/coderabbit-base.yaml`]
}

/**
 * Wytyczne z docs/, ktorych bot nie stosuje do kodu. Plik wpisany samym tekstem obowiazuje tylko w swoim katalogu, wiec spis regul z docs/
 * nie dotyczyl zadnego pliku kodu (dashboard, 1.01.2027); dziala dopiero wpis { files, applyTo }. Ostrzezenie, nie odstepstwo, jak przy synchronizacji.
 * @param {string} tresc
 * @param {(plik: string) => boolean} istnieje
 * @returns {string[]}
 */
export function ostrzezenieWytycznychZDocs(tresc, istnieje) {
  const wpisy = wytyczneBota(tresc)
  const wzor = (/** @type {string} */ p) => `- files: "${p}" i pod nim applyTo: "**/*"`
  const tekstem = wpisy.filter((w) => !w.obiekt).flatMap((w) => w.pliki).filter((p) => p.startsWith('docs/'))
  if (tekstem.length) return [`filePatterns podaje ${tekstem.join(', ')} samym tekstem, wiec bot nie stosuje tych regul do kodu: zamien na ${wzor(tekstem[0])}`]
  if (wpisy.some((w) => w.pliki.includes(PLIK_INDEKSU)) || !istnieje(PLIK_INDEKSU)) return []
  return [`filePatterns nie ma ${PLIK_INDEKSU}, wiec bot nie zna spisu regul projektu: dopisz ${wzor(PLIK_INDEKSU)}`]
}

/** @param {string} projekt @param {string} [czubek] @returns {string[]} sledzone pliki z docs/ (puste poza repozytorium) */
export function plikiDocs(projekt, czubek) {
  const wyjscie = czubek ? git(projekt, ['ls-tree', '-r', '-z', '--name-only', czubek, '--', 'docs']) : git(projekt, ['ls-files', '-z', '--', 'docs'])
  return (wyjscie ?? '').split('\0').filter(Boolean)
}

/** @param {string} projekt @param {string[]} argumenty */
function git(projekt, argumenty) {
  const w = spawnSync('git', argumenty, { cwd: projekt, encoding: 'utf8' })
  return w.status === 0 ? w.stdout : null
}

/**
 * @param {string} projekt
 * @param {{ czubek?: string, galaz?: string }} [opcje]
 * @returns {{ plik: boolean, odstepstwa: string[], ostrzezenia: string[] }}
 */
export function kontraktBota(projekt, { czubek, galaz } = {}) {
  const czytaj = (/** @type {string} */ p) => (czubek ? git(projekt, ['show', `${czubek}:${p}`]) : (existsSync(join(projekt, p)) ? readFileSync(join(projekt, p), 'utf8') : null))
  const tresc = czytaj(PLIK)
  const ostrzezenia = ostrzezeniaBazy(czytaj('CLAUDE.md') ?? '', galaz ?? null)
  if (tresc === null) return { plik: false, odstepstwa: [`brak ${PLIK}`], ostrzezenia }
  const istnieje = (/** @type {string} */ p) => czytaj(p) !== null
  return {
    plik: true,
    odstepstwa: odstepstwaKontraktu(tresc, { galaz: galaz ?? null, istnieje }),
    ostrzezenia: [...ostrzezenia, ...ostrzezeniaSynca(tresc), ...ostrzezenieKoduWDocs(tresc, plikiDocs(projekt, czubek)), ...ostrzezenieWytycznychZDocs(tresc, istnieje)],
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /** @type {{ projekt?: string, czubek?: string, galaz?: string }} */
  let o = {}
  try {
    o = parseArgs({ options: { projekt: { type: 'string' }, czubek: { type: 'string' }, galaz: { type: 'string' } } }).values
  } catch (blad) {
    process.stderr.write(`kontrakt-bota: ${blad instanceof Error ? blad.message : String(blad)}\n`)
    process.exit(KOD_ZLYCH_ARGUMENTOW)
  }
  process.stdout.write(`${JSON.stringify(kontraktBota(o.projekt ?? process.cwd(), { czubek: o.czubek, galaz: o.galaz }))}\n`)
}
