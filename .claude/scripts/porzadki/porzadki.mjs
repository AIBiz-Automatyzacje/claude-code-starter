#!/usr/bin/env node
// Porzadki na koncu zadania (paczka 8, 26.12.2026): przed walidacja koncowa autopilot usuwa martwy kod i kopie, ktore dolozylo to
// zadanie. Drobne uwagi review (P3) trafialy na liste znanych problemow i tam zostawaly: w Vibersi cztery kopie tej samej funkcji
// byly zapisane, a kod sie nie zmienil. Skrypt robi to, co musi byc pewne: liste pozycji, punkt powrotu i cofanie. Kod zmienia agent.
//
// Uzycie (z korzenia projektu):
//   porzadki.mjs kandydaci --zadanie docs/active/<zadanie>   pozycje i punkt powrotu
//   porzadki.mjs lista --zadanie docs/active/<zadanie>       pozycje i commity porzadkow jako tekst dla agentow
//   porzadki.mjs domknij --zadanie docs/active/<zadanie> [--zostaw <sha,sha>] [--powod <tekst>] [--od-nowa]
//     Cofa kazdy commit porzadkow spoza --zostaw (bez opcji: wszystkie) i odklada niezacommitowana reszte. Domyslnie wiec wygrywa
//     cofniecie: commit, ktorego kontrola nie ocenila, nie zostaje. --od-nowa: nastepny run zaczyna porzadki jeszcze raz.
//
// kandydaci i domknij: jedna linia JSON na stdout. kandydaci.status: nowe (sa pozycje albo pusto) | wznowione (run przerwany po
// porzadkach: `commity` czekaja na kontrole, a przy `ocenione` sa juz po niej). domknij.status: ok | konflikt (commity zostaly).
// Kod 0; 1 = blad ({ status: "blad", powod }); 2 = zle argumenty.

import { readFileSync, existsSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { git } from '../bramki/diff.mjs'
import { bazaZastepcza } from '../dossier/zmiany.mjs'
import { zbierzKandydatow } from './kandydaci.mjs'
import { brudnePliki, cofnijCommity, commityPorzadkow, linie, obceCommity, odlozReszte, odtworzPunkt, przodek, wczytajPunkt, zapiszPunkt } from './punkt.mjs'

const KOD_BLEDU = 1
const KOD_ZLYCH_ARGUMENTOW = 2
const NAZWA_ZADANIA = /^[\w.-]+$/
const MIN_ZNAKOW_SHA = 7
const ZNAKOW_SHA_W_WYNIKU = 12

/** @typedef {{ projekt: string, sciezka: string, zadanie: string, zostaw: string[], powod: string, odNowa: boolean }} Opcje */

/**
 * Commit sprzed zadania: baza pierwszej fazy ze stanu autopilota, a bez niej merge-base z galezia glowna. Merge-base wygrywa tez, gdy
 * jest nowszy od bazy fazy: w trakcie zadania wciagnieto main i od bazy fazy liczylby sie takze kod innych osob.
 * @param {Opcje} o
 * @returns {string}
 */
function bazaZadania({ projekt, sciezka }) {
  const plik = join(projekt, sciezka, '.autopilot-state.json')
  const fazy = existsSync(plik) ? JSON.parse(readFileSync(plik, 'utf8')).fazy : null
  const pierwsza = Array.isArray(fazy) ? [...fazy].sort((a, b) => a.numer - b.numer)[0] : null
  const baza = pierwsza?.baza
  const zGlownej = bazaZastepcza(projekt)
  if (typeof baza !== 'string' || !/^[0-9a-f]{7,40}$/.test(baza) || !przodek(projekt, baza)) return zGlownej
  // Merge-base rowny HEAD znaczy prace prosto na galezi glownej (albo jej brak): nie mowi, co jest z zadania.
  const pelny = (/** @type {string} */ c) => git(projekt, ['rev-parse', c]).trim()
  return pelny(zGlownej) !== pelny('HEAD') && przodek(projekt, baza, zGlownej) ? zGlownej : baza
}

/** Wynik przepisuje agent, wiec bez zbednych znakow. @param {import('./punkt.mjs').Commit[]} commity */
const krotkie = (commity) => commity.map((c) => ({ sha: c.sha.slice(0, ZNAKOW_SHA_W_WYNIKU), temat: c.temat }))

/** @param {Opcje} o */
function kandydaci(o) {
  const { projekt, zadanie } = o
  let poprzedni = wczytajPunkt(projekt, zadanie)
  if (!poprzedni) {
    poprzedni = odtworzPunkt(projekt, zadanie, bazaZadania(o))
    if (poprzedni) zapiszPunkt(projekt, poprzedni)
  }
  const commity = poprzedni ? commityPorzadkow(projekt, poprzedni) : []
  // Porzadki sa raz na zadanie: po STOP-ie i naprawie kolejny run ich nie powtarza, najwyzej konczy przerwana kontrole.
  if (poprzedni && (poprzedni.zostaly || commity.length)) {
    return {
      status: 'wznowione', ocenione: poprzedni.zostaly !== null, pozycje: poprzedni.pozycje.length, pozaLimitem: poprzedni.pozaLimitem, knip: poprzedni.knip.status,
      commity: krotkie(commity), niecofniete: krotkie(commity.filter((c) => poprzedni.niecofniete.includes(c.sha))),
    }
  }
  const baza = bazaZadania(o)
  const brudne = brudnePliki(projekt).map((b) => b.plik)
  const przedrostek = git(projekt, ['rev-parse', '--show-prefix']).trim()
  const zebrane = zbierzKandydatow(projekt, {
    baza, knownIssues: join(projekt, o.sciezka, 'known-issues.md'),
    brudne: brudne.filter((p) => p.startsWith(przedrostek)).map((p) => p.slice(przedrostek.length)),
  })
  zapiszPunkt(projekt, { zadanie, baza, head: git(projekt, ['rev-parse', 'HEAD']).trim(), brudne, ...zebrane, zostaly: null, niecofniete: [], odlozone: poprzedni?.odlozone ?? [] })
  return { status: 'nowe', ocenione: false, pozycje: zebrane.pozycje.length, pozaLimitem: zebrane.pozaLimitem, knip: zebrane.knip.status, commity: [], niecofniete: [] }
}

/** @param {Opcje} o @returns {string} */
function lista(o) {
  const punkt = wczytajPunkt(o.projekt, o.zadanie)
  if (!punkt) throw new Error(`brak punktu porzadkow dla ${o.zadanie}: najpierw polecenie kandydaci`)
  const commity = commityPorzadkow(o.projekt, punkt).reverse()
  const reszta = brudnePliki(o.projekt).filter((b) => !punkt.brudne.includes(b.plik))
  return [
    `Commit sprzed zadania: ${punkt.baza}`,
    `Commit sprzed porzadkow: ${punkt.head}`,
    '',
    `POZYCJE (${punkt.pozycje.length}):`,
    ...punkt.pozycje.map((p) => `${p.nr}. [${p.rodzaj}] ${p.miejsca.join(', ')}\n   ${p.opis}`),
    '',
    `COMMITY PORZADKOW (${commity.length}), od najstarszego:`,
    ...commity.map((c) => `- ${c.sha} ${c.temat}`),
    ...(reszta.length ? ['', `NIEZACOMMITOWANE (zostana odlozone poza repo): ${reszta.map((b) => b.plik).join(', ')}`] : []),
  ].join('\n')
}

/** @param {Opcje} o */
function domknij(o) {
  const punkt = wczytajPunkt(o.projekt, o.zadanie)
  if (!punkt) throw new Error(`brak punktu porzadkow dla ${o.zadanie}: nie ma czego cofnac`)
  const reszta = odlozReszte(o.projekt, punkt)
  // Zapis od razu: proces ubity w srodku nie zgubi sciezki kopii.
  if (reszta) zapiszPunkt(o.projekt, { ...punkt, odlozone: [...punkt.odlozone, reszta] })
  const odlozone = reszta ? [...punkt.odlozone, reszta] : punkt.odlozone
  const obce = obceCommity(o.projekt, punkt).filter(() => punkt.zostaly === null)
  const wszystkie = commityPorzadkow(o.projekt, punkt)
  const zatwierdzony = (/** @type {{ sha: string }} */ c) => o.zostaw.some((z) => c.sha.startsWith(z))
  let doCofniecia = wszystkie.filter((c) => !zatwierdzony(c))
  let blad = cofnijCommity(o.projekt, o.zadanie, doCofniecia, o.powod)
  if (blad && doCofniecia.length < wszystkie.length) {
    // Commit zostajacy zmienil te same linie co cofany: lepiej stracic porzadki niz zostawic zmiane, ktorej kontrola nie przepuscila.
    doCofniecia = wszystkie
    blad = cofnijCommity(o.projekt, o.zadanie, doCofniecia, `${o.powod}; konflikt, wiec wszystkie`)
  }
  const cofniete = blad ? [] : doCofniecia
  const zostaly = wszystkie.filter((c) => !cofniete.includes(c))
  const niecofniete = blad ? doCofniecia : []
  zapiszPunkt(o.projekt, { ...punkt, zostaly: o.odNowa && !blad ? null : zostaly.map((c) => c.sha), niecofniete: niecofniete.map((c) => c.sha), odlozone })
  return {
    status: blad ? 'konflikt' : 'ok', powod: blad, commity: krotkie(zostaly), cofniete: krotkie(cofniete), niecofniete: krotkie(niecofniete),
    linie: linie(o.projekt, zostaly), kopie: odlozone.map((k) => k.kopia), obce: krotkie(obce),
  }
}

/** @param {string} komunikat @returns {never} */
function zleArgumenty(komunikat) {
  process.stderr.write(`porzadki: ${komunikat}\nUzycie: porzadki.mjs kandydaci|lista|domknij --zadanie docs/active/<zadanie> [--zostaw <sha,sha>] [--powod <tekst>] [--od-nowa] [--projekt <katalog>]\n`)
  process.exit(KOD_ZLYCH_ARGUMENTOW)
}

/** @returns {{ polecenie: string, opcje: Opcje }} */
function argumenty() {
  /** @type {{ positionals: string[], values: { projekt?: string, zadanie?: string, zostaw?: string, powod?: string, 'od-nowa'?: boolean } }} */
  let a
  try {
    a = parseArgs({ allowPositionals: true, options: { projekt: { type: 'string' }, zadanie: { type: 'string' }, zostaw: { type: 'string' }, powod: { type: 'string' }, 'od-nowa': { type: 'boolean' } } })
  } catch (e) {
    if (!(e instanceof TypeError)) throw e
    return zleArgumenty(e.message)
  }
  const [polecenie, ...nadmiar] = a.positionals
  if (nadmiar.length || !['kandydaci', 'lista', 'domknij'].includes(polecenie)) return zleArgumenty('jedno polecenie: kandydaci, lista albo domknij')
  const sciezka = (a.values.zadanie ?? '').replace(/\/+$/, '')
  if (!sciezka || !NAZWA_ZADANIA.test(basename(sciezka))) return zleArgumenty('brak --zadanie docs/active/<zadanie>')
  const zostaw = (a.values.zostaw ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  // Krotki albo pusty skrot pasowalby do wielu commitow, czyli zostawialby niezatwierdzone.
  const zly = zostaw.find((s) => s.length < MIN_ZNAKOW_SHA || !/^[0-9a-f]+$/.test(s))
  if (zly !== undefined) return zleArgumenty(`--zostaw: "${zly}" nie jest skrotem commita (co najmniej ${MIN_ZNAKOW_SHA} znakow)`)
  return { polecenie, opcje: { projekt: resolve(a.values.projekt ?? process.cwd()), sciezka, zadanie: basename(sciezka), zostaw, powod: a.values.powod ?? 'kontrola porzadkow', odNowa: a.values['od-nowa'] ?? false } }
}

const { polecenie, opcje } = argumenty()
try {
  if (polecenie === 'lista') process.stdout.write(`${lista(opcje)}\n`)
  else process.stdout.write(`${JSON.stringify(polecenie === 'kandydaci' ? kandydaci(opcje) : domknij(opcje))}\n`)
} catch (e) {
  process.stdout.write(`${JSON.stringify({ status: 'blad', powod: e instanceof Error ? e.message : String(e) })}\n`)
  process.exitCode = KOD_BLEDU
}
