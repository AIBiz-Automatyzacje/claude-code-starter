#!/usr/bin/env node
// Ryzyko i cofniecie PR: czy zmiana dotyka migracji, logowania i uprawnien, platnosci albo regul sprawdzania (CI, konfiguracja bota
// recenzji, bramki), i co trzeba zrobic, zeby ja wycofac. Trafia do opisu PR i do pytania o merge: „warunki spelnione” mowi, ze kod
// przeszedl sprawdzenie, a nie, co sie stanie, gdy okaze sie zly. Konfiguracja bota i CI dziala z galezi PR, wiec PR, ktory ja
// zmienia, sprawdzaly juz jej nowe zasady.
//
// Uzycie (z katalogu projektu albo z --projekt <katalog>):
//   ryzyko.mjs --baza <ref> [--czubek <ref, domyslnie HEAD>] [--opis]
// Wynik: JSON w jednej linii { ok, obszary: [{ obszar, pliki, opis }], cofniecie: [zdania] }; z --opis gotowa sekcja
// „## Ryzyko i cofniecie” do pliku z opisem PR (takze przy wyjatku: opis mowi wtedy, ze ryzyka nie policzono). Rozpoznanie idzie po sciezkach i zmienionych liniach: pokazuje, gdzie patrzec, nie ocenia zmiany.
// Kod wyjscia: 0 = ok, 2 = zle argumenty, 3 = wyjatek.

import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { chroniona } from '../../hooks/blokady-bramek.mjs'

const KOD_ZLYCH_ARGUMENTOW = 2
const KOD_WYJATKU = 3
const PLIKOW_W_OPISIE = 5
const NAGLOWEK = '## Ryzyko i cofnięcie'

const MIGRACJA = /(^|\/)(migrations?|migrate|alembic)\/.+\.(sql|[cm]?[jt]s|py)$|(^|\/)schema\.prisma$/i
const TEST = /(^|\/)(__tests__|tests?|e2e)\/|\.(test|spec)\.[^/]+$/
const BEZ_KODU = /^docs\/|\.(md|png|jpe?g|svg|webp|gif)$/i
const LOGOWANIE_PLIK = /auth(?!or)|login|logow|sesj|session|permission|uprawnien|password|hasl|(^|[/_.-])(rls|roles?|middleware)([/_.-]|$)/i
const LOGOWANIE_SQL = /\b(create|alter|drop)\s+policy\b|\b(grant|revoke)\s+\w|row\s+level\s+security|security\s+definer/i
const PLATNOSCI_PLIK = /platn|payment|stripe|billing|checkout|faktur|invoice|subskryp|przelewy|payu|refund|zwrot/i
const PLATNOSCI_LINIA = /\bstripe\b|\bpaymentIntent|\bcheckout\.sessions\b/i
const CI = /^\.github\/(workflows|actions)\/|^\.gitlab-ci\.ya?ml$/
const KONFIG_BOTA = /^\.coderabbit\.ya?ml$/
const SKRYPT_SPRAWDZANIA = /^[+-]\s*"(test|lint|typecheck|build|knip|stryker)[\w:-]*"\s*:/
const NISZCZACA = /\bdrop\s+(table|column|schema|type)\b|\bdelete\s+from\b|\btruncate\b|\balter\s+column\s+\S+\s+(set\s+data\s+)?type\b/i

/** @typedef {{ plik: string, status: string, zmienione: string[] }} Zmiana zmienione = linie `+`/`-` bez naglowkow */
/** @typedef {{ obszar: string, pliki: string[], opis: string }} Obszar */

/** @param {string} projekt @param {string[]} argumenty @returns {string} */
function git(projekt, argumenty) {
  const w = spawnSync('git', argumenty, { cwd: projekt, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (w.status !== 0) throw new Error(`git ${argumenty.join(' ')}: ${(w.stderr ?? '').trim()}`)
  return w.stdout ?? ''
}

/** @param {string} projekt @param {string} zakres @returns {Zmiana[]} */
function zmianyPr(projekt, zakres) {
  const opcje = ['--no-color', '--no-renames', '--no-ext-diff']
  const pliki = git(projekt, ['diff', '--name-status', ...opcje, zakres]).split('\n').filter(Boolean).map((l) => l.split('\t'))
  /** @type {Map<string, string[]>} */
  const linie = new Map()
  let plik = ''
  let wNaglowku = false
  for (const l of git(projekt, ['diff', '--unified=0', ...opcje, zakres]).split('\n')) {
    if (l.startsWith('diff --git ')) wNaglowku = true
    else if (wNaglowku && l.startsWith('--- a/')) plik = l.slice(6)
    else if (wNaglowku && l.startsWith('+++ b/')) plik = l.slice(6)
    else if (l.startsWith('@@')) wNaglowku = false
    else if (!wNaglowku && /^[+-]/.test(l)) linie.set(plik, [...(linie.get(plik) ?? []), l])
  }
  return pliki.map(([status, sciezka]) => ({ plik: sciezka, status, zmienione: linie.get(sciezka) ?? [] }))
}

/**
 * @param {Zmiana[]} zmiany
 * @param {(plik: string) => boolean} jestBramka plik z listy hooka blokady-bramek
 * @returns {{ obszary: Obszar[], cofniecie: string[] }}
 */
export function ocenRyzyko(zmiany, jestBramka) {
  const kod = zmiany.filter((z) => !TEST.test(z.plik) && !BEZ_KODU.test(z.plik))
  const wsrod = (/** @type {Zmiana[]} */ lista, /** @type {(z: Zmiana) => boolean} */ warunek) => lista.filter(warunek).map((z) => z.plik)
  const migracje = kod.filter((z) => MIGRACJA.test(z.plik))
  const niszczace = wsrod(migracje, (z) => z.zmienione.some((l) => l.startsWith('+') && NISZCZACA.test(l)))
  const logowanie = wsrod(kod, (z) => !z.plik.startsWith('.claude/') && (LOGOWANIE_PLIK.test(z.plik)
    || (z.plik.endsWith('.sql') && z.zmienione.some((l) => LOGOWANIE_SQL.test(l)))))
  const platnosci = wsrod(kod, (z) => !z.plik.startsWith('.claude/') && (PLATNOSCI_PLIK.test(z.plik) || z.zmienione.some((l) => PLATNOSCI_LINIA.test(l))))
  const sprawdzanie = wsrod(zmiany, (z) => CI.test(z.plik) || KONFIG_BOTA.test(z.plik) || jestBramka(z.plik)
    || (/(^|\/)package\.json$/.test(z.plik) && z.zmienione.some((l) => SKRYPT_SPRAWDZANIA.test(l))))

  /** @type {Obszar[]} */
  const obszary = []
  if (migracje.length) {
    obszary.push({
      obszar: 'migracje bazy', pliki: migracje.map((z) => z.plik),
      opis: niszczace.length ? `usuwa albo przepisuje dane: ${niszczace.join(', ')}` : 'zmienia schemat bazy, bez poleceń usuwających dane',
    })
  }
  if (logowanie.length) obszary.push({ obszar: 'logowanie i uprawnienia', pliki: logowanie, opis: 'błąd wpuszcza niewłaściwą osobę albo blokuje właściwą' })
  if (platnosci.length) obszary.push({ obszar: 'płatności', pliki: platnosci, opis: 'błąd kosztuje pieniądze klienta albo firmy' })
  if (sprawdzanie.length) obszary.push({ obszar: 'reguły sprawdzania', pliki: sprawdzanie, opis: 'ten PR był sprawdzany już według zmienionych zasad: porównaj je z główną gałęzią' })

  const cofniecie = ['Kod: `git revert <commit merge\'a>` na głównej gałęzi i ponowne wdrożenie.']
  if (migracje.length) cofniecie.push('Baza: revert kodu nie cofa migracji. Potrzebna jest nowa migracja odwracająca zmianę, wgrana przed wdrożeniem starego kodu albo razem z nim.')
  if (niszczace.length) cofniecie.push('Danych usuniętych przez migrację nie odtworzy żadna migracja: przed merge\'em sprawdź, czy jest świeża kopia bazy.')
  if (platnosci.length) cofniecie.push('Płatności: transakcje przyjęte między wdrożeniem a cofnięciem zostają u operatora płatności, trzeba je porównać z bazą ręcznie.')
  return { obszary, cofniecie }
}

/** @param {{ obszary: Obszar[], cofniecie: string[] }} r @returns {string} */
export function sekcjaRyzyka({ obszary, cofniecie }) {
  const wiersze = obszary.map((o) => {
    const pliki = o.pliki.slice(0, PLIKOW_W_OPISIE).map((p) => `\`${p}\``).join(', ')
    const reszta = o.pliki.length > PLIKOW_W_OPISIE ? ` i ${o.pliki.length - PLIKOW_W_OPISIE} innych` : ''
    return `- **${o.obszar}** — ${o.opis}. Pliki: ${pliki}${reszta}.`
  })
  return [
    NAGLOWEK, '',
    ...(wiersze.length ? wiersze : ['- Zmiana nie dotyka migracji, logowania, płatności ani reguł sprawdzania.']),
    '', 'Jak cofnąć:', ...cofniecie.map((c) => `- ${c}`),
  ].join('\n')
}

/** @param {string} projekt @param {{ baza: string, czubek?: string }} o */
export function ryzykoPr(projekt, { baza, czubek = 'HEAD' }) {
  // Trzy kropki: diff od merge-base, czyli to, co pokazuje PR, bez cudzych commitow z glownej.
  return ocenRyzyko(zmianyPr(projekt, `${baza}...${czubek}`), (plik) => chroniona(plik, projekt))
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /** @type {{ projekt?: string, baza?: string, czubek?: string, opis?: boolean }} */
  let o = {}
  try {
    o = parseArgs({ options: { projekt: { type: 'string' }, baza: { type: 'string' }, czubek: { type: 'string' }, opis: { type: 'boolean' } } }).values
    if (!o.baza) throw new Error('brak --baza')
  } catch (blad) {
    process.stderr.write(`ryzyko: ${blad instanceof Error ? blad.message : String(blad)}\nUzycie: ryzyko.mjs --baza <ref> [--czubek <ref>] [--opis] [--projekt <katalog>]\n`)
    process.exit(KOD_ZLYCH_ARGUMENTOW)
  }
  try {
    const r = ryzykoPr(o.projekt ?? process.cwd(), { baza: o.baza ?? '', czubek: o.czubek })
    process.stdout.write(o.opis ? `\n${sekcjaRyzyka(r)}\n` : `${JSON.stringify({ ok: true, ...r })}\n`)
  } catch (blad) {
    const wyjatek = blad instanceof Error ? blad.message : String(blad)
    process.stdout.write(o.opis ? `\n${NAGLOWEK}\n\nNie policzono: ${wyjatek}\n` : `${JSON.stringify({ ok: false, wyjatek })}\n`)
    process.exit(KOD_WYJATKU)
  }
}
