#!/usr/bin/env node
// Losowe testy z biezacego zadania (AA Exam, 27.12.2026): test dodany w zadaniu padl w pelnym biegu, przeszedl w powtorce, przyczyna byla
// znana (asercja zaraz po pojawieniu sie czegos innego), a zostal na liscie znanych problemow. Autopilot naprawia go po zielonej
// walidacji koncowej. Skrypt robi to, co musi byc pewne: ktore pliki sa z tego zadania, ktore commity sa poprawkami i cofniecie tych,
// ktorych kontrola nie potwierdzila. Test zmienia agent.
//
// Uzycie (z korzenia projektu):
//   losowe.mjs lista --zadanie docs/active/<zadanie> --pliki <plik,plik>   pliki z zadania i spoza niego oraz commity poprawek (tekst)
//   losowe.mjs domknij --zadanie docs/active/<zadanie> [--zostaw <sha,sha>]
//     Cofa kazda poprawke spoza --zostaw (bez opcji: wszystkie) i odklada niezacommitowana reszte do kopii w katalogu gita.
//
// domknij: jedna linia JSON. `obce` = commity kodu od pierwszej `lista` bez tematu poprawki: nie wiadomo, czyje sa, wiec skrypt ich nie cofa. status: ok | konflikt (cofniecie sie nie udalo, `niecofniete` zostaly w kodzie).
// Kod 0; 1 = blad ({ status: "blad", powod }); 2 = zle argumenty.

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { git } from '../bramki/diff.mjs'
import { bazaZadania, brudnePliki, cofnijCommity, commityKodu, commityZTematem, krotkie, odlozReszte, przodek } from './punkt.mjs'

const KOD_BLEDU = 1
const KOD_ZLYCH_ARGUMENTOW = 2
const NAZWA_ZADANIA = /^[\w.-]+$/
const SHA = /^[0-9a-f]{7,40}$/
const CO = 'poprawek losowych testow'

/** @typedef {{ projekt: string, sciezka: string, zadanie: string, pliki: string[], zostaw: string[] }} Opcje */

/** @param {Opcje} o */
const poprawki = ({ projekt, sciezka, zadanie }) => commityZTematem(projekt, bazaZadania({ projekt, sciezka }), zadanie, `test(${zadanie}): losowy test`, CO)

/** HEAD i brudne pliki sprzed pracy agenta, zeby domkniecie nie ruszylo cudzej pracy. @param {Opcje} o */
const plikPunktu = ({ projekt, zadanie }) => resolve(projekt, git(projekt, ['rev-parse', '--git-path', `losowe-${zadanie}.json`]).trim())

/** @param {Opcje} o @returns {string} */
function lista(o) {
  const { projekt } = o
  const punkt = plikPunktu(o)
  // Istniejacy punkt jest z przerwanej proby: teraz w drzewie moze lezec juz jej reszta, wiec stary stan jest wlasciwy.
  if (!existsSync(punkt)) writeFileSync(punkt, JSON.stringify({ head: git(projekt, ['rev-parse', 'HEAD']).trim(), brudne: brudnePliki(projekt).map((b) => b.plik) }))
  const baza = bazaZadania(o)
  const zmienione = git(projekt, ['diff', '--name-only', '--relative', '-z', baza, 'HEAD']).split('\0').filter(Boolean)
  // Runner w pakiecie monorepo podaje sciezke od pakietu.
  const zZadania = o.pliki.flatMap((plik) => {
    const trafienia = zmienione.includes(plik) ? [plik] : zmienione.filter((z) => z.endsWith(`/${plik}`))
    return trafienia.map((z) => ({ plik, sciezka: z }))
  })
  const spoza = o.pliki.filter((plik) => !zZadania.some((z) => z.plik === plik))
  const commity = poprawki(o).reverse()
  return [
    `Commit sprzed zadania: ${baza}`,
    `PLIKI Z TEGO ZADANIA (${zZadania.length}):`, ...zZadania.map((z) => `- ${z.sciezka}`),
    `PLIKI SPOZA ZADANIA (${spoza.length}):`, ...spoza.map((p) => `- ${p}`),
    `COMMITY POPRAWEK (${commity.length}), od najstarszego:`, ...commity.map((c) => `- ${c.sha} ${c.temat}`),
  ].join('\n')
}

/** @param {Opcje} o */
function domknij(o) {
  const plik = plikPunktu(o)
  // Bez punktu nie wiadomo, co bylo brudne przed agentem, wiec niczego nie odkladamy.
  /** @type {{ head: string, brudne: string[] } | null} */
  const punkt = existsSync(plik) ? JSON.parse(readFileSync(plik, 'utf8')) : null
  const reszta = punkt ? odlozReszte(o.projekt, { zadanie: o.zadanie, brudne: punkt.brudne }) : null
  const wszystkie = poprawki(o)
  const obce = punkt && przodek(o.projekt, punkt.head) ? commityKodu(o.projekt, punkt.head, o.zadanie, CO).filter((c) => !wszystkie.some((w) => w.sha === c.sha)) : []
  const doCofniecia = wszystkie.filter((c) => !o.zostaw.some((z) => c.sha.startsWith(z)))
  const blad = cofnijCommity(o.projekt, o.zadanie, doCofniecia, 'kontrola nie potwierdzila', CO)
  rmSync(plik, { force: true })
  return {
    status: blad ? 'konflikt' : 'ok', powod: blad, commity: krotkie(wszystkie.filter((c) => !doCofniecia.includes(c))),
    cofniete: krotkie(blad ? [] : doCofniecia), niecofniete: krotkie(blad ? doCofniecia : []), obce: krotkie(obce), kopie: reszta ? [reszta.kopia] : [],
  }
}

/** @param {string} komunikat @returns {never} */
function zleArgumenty(komunikat) {
  process.stderr.write(`losowe: ${komunikat}\nUzycie: losowe.mjs lista|domknij --zadanie docs/active/<zadanie> [--pliki <plik,plik>] [--zostaw <sha,sha>] [--projekt <katalog>]\n`)
  process.exit(KOD_ZLYCH_ARGUMENTOW)
}

/** @returns {{ polecenie: string, opcje: Opcje }} */
function argumenty() {
  /** @type {{ positionals: string[], values: { projekt?: string, zadanie?: string, pliki?: string, zostaw?: string } }} */
  let a
  try {
    a = parseArgs({ allowPositionals: true, options: { projekt: { type: 'string' }, zadanie: { type: 'string' }, pliki: { type: 'string' }, zostaw: { type: 'string' } } })
  } catch (e) {
    if (!(e instanceof TypeError)) throw e
    return zleArgumenty(e.message)
  }
  const [polecenie, ...nadmiar] = a.positionals
  if (nadmiar.length || !['lista', 'domknij'].includes(polecenie)) return zleArgumenty('jedno polecenie: lista albo domknij')
  const sciezka = (a.values.zadanie ?? '').replace(/\/+$/, '')
  if (!sciezka || !NAZWA_ZADANIA.test(basename(sciezka))) return zleArgumenty('brak --zadanie docs/active/<zadanie>')
  const lista = (/** @type {string | undefined} */ t) => (t ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const [pliki, zostaw] = [lista(a.values.pliki), lista(a.values.zostaw)]
  if (polecenie === 'lista' && !pliki.length) return zleArgumenty('lista wymaga --pliki <plik,plik>')
  // Krotki albo pusty skrot pasowalby do wielu commitow, czyli zostawialby niezatwierdzone.
  const zly = zostaw.find((s) => !SHA.test(s))
  if (zly !== undefined) return zleArgumenty(`--zostaw: "${zly}" nie jest skrotem commita`)
  return { polecenie, opcje: { projekt: resolve(a.values.projekt ?? process.cwd()), sciezka, zadanie: basename(sciezka), pliki, zostaw } }
}

const { polecenie, opcje } = argumenty()
try {
  process.stdout.write(`${polecenie === 'lista' ? lista(opcje) : JSON.stringify(domknij(opcje))}\n`)
} catch (e) {
  process.stdout.write(`${JSON.stringify({ status: 'blad', powod: e instanceof Error ? e.message : String(e) })}\n`)
  process.exitCode = KOD_BLEDU
}
