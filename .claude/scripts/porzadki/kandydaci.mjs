// Pozycje porzadkow: martwy kod i kopie, ktore dolozylo to zadanie. Trzy zrodla: knip (martwe eksporty i pliki, kod uzywany tylko
// w tescie), bramka kopie i uwagi review z known-issues.md, ktorych fix nie rusza (P3). Skrypt podaje kandydatow, nie wyroki:
// czy kod naprawde jest zbedny, rozstrzyga agent porzadkow, a po nim osobna kontrola.
// Kod sprzed zadania nie jest pozycja: jego usuniecie wymaga decyzji operatora, ktorej w tym zadaniu nikt nie podjal.

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { wczytajManifest } from '../bramki/akceptacja.mjs'
import { zmianyFazy } from '../bramki/diff.mjs'
import { czyTestowy } from '../bramki/knip-testy.mjs'
import { bramkaKnip } from '../bramki/knip.mjs'
import { grupyKopii, PLIK_POMINIETY, zFazy } from '../bramki/kopie.mjs'
import { wykryjNarzedzia } from '../bramki/narzedzia.mjs'
import { pakietyFazy, scalWyniki } from '../bramki/pakiety.mjs'

/** @typedef {'martwy-kod' | 'kopia' | 'tylko-w-tescie' | 'uwaga' | 'kopia-w-testach'} Rodzaj */
/** @typedef {{ nr: number, rodzaj: Rodzaj, miejsca: string[], opis: string }} Pozycja miejsca: "plik:linia" albo "plik" */
/** @typedef {import('../bramki/diff.mjs').ZmianyFazy} ZmianyFazy */
/** @typedef {import('../bramki/uruchom.mjs').WynikBramki} WynikBramki */
/** @typedef {Omit<Pozycja, 'nr'>} Kandydat */

// Kazda pozycja to osobna zmiana z typecheckiem i testami, wiec limit pilnuje czasu; reszta zostaje na liscie znanych problemow.
export const LIMIT_POZYCJI = 10
// Od pewnych i tanich do tych, ktore najmniej daja: kopie pomocnikow testow to wiekszosc zgloszen bramki kopie (Vibersi: 80 z 96).
/** @type {Rodzaj[]} */
const KOLEJNOSC = ['martwy-kod', 'kopia', 'uwaga', 'tylko-w-tescie', 'kopia-w-testach']
// Knip zglasza tez zaleznosci i binarki: package.json zmienia lockfile i cache testow, wiec porzadki go nie ruszaja.
const TYPY_KNIPA = new Set(['files', 'exports', 'nsExports', 'types', 'nsTypes', 'enumMembers', 'namespaceMembers', 'duplicates'])
// Migracja raz zapisana zostaje bez zmian (bramka migracje), a obiekty bazy wymagaja nowej migracji, czyli decyzji.
const PLIK_BAZY = /\.sql$|(?:^|\/)migrations\//
const MAKS_OPISU = 700

const SEKCJA_POZA_ZAKRESEM = /^##\s+(?:zamkniete|decyzje operatora)/
const WPIS_UWAGI = /^-\s.*?\[P[23](?:\/([a-z-]+))?\]\s*(.+)$/
const SLOWA = /\bkopi(?!owani)|skopiowan|duplik|zdublowan|powtorzon|powielon|martw|nieuzywan|nieuzyt|nikt (?:go |jej |ich )?nie (?:uzywa|wola|importuje)|bez uzyc|\bunused\b|\bdead code\b/

/** @param {string} tekst @returns {string} male litery bez polskich znakow */
const uproszczony = (tekst) => tekst.toLowerCase().replaceAll('ł', 'l').normalize('NFD').replace(/\p{M}/gu, '')

/** @param {string} miejsce @returns {string} */
export const plikMiejsca = (miejsce) => miejsce.replace(/:\d+$/, '')

/**
 * Uwagi review o kopiach i martwym kodzie, z plikow zmienionych w zadaniu. Os inna niz jakosc kodu odpada (np. powtorzone testy
 * maja wlasne reguly), a wpis o kodzie sprzed zadania nalezy do operatora.
 * @param {string} tresc known-issues.md
 * @param {ZmianyFazy} zmiany
 * @returns {Kandydat[]}
 */
export function uwagiZListy(tresc, zmiany) {
  let pomijana = false
  return tresc.split(/\r?\n/).flatMap((linia) => {
    if (/^##\s/.test(linia)) pomijana = SEKCJA_POZA_ZAKRESEM.test(uproszczony(linia))
    const wpis = pomijana ? null : WPIS_UWAGI.exec(linia)
    if (!wpis) return []
    const [, os, opis] = wpis
    const tekst = uproszczony(opis)
    if ((os && os !== 'code-quality') || !SLOWA.test(tekst) || tekst.includes('kod sprzed zadania')) return []
    const miejsce = /^`?([^\s`]+?)(?::(\d+)(?:[-–]\d+)?)?`?(?=[\s,;]|$)/.exec(opis)
    if (!miejsce || !zmiany.pliki.includes(miejsce[1])) return []
    return [{ rodzaj: /** @type {const} */ ('uwaga'), miejsca: [miejsce[2] ? `${miejsce[1]}:${miejsce[2]}` : miejsce[1]], opis: opis.slice(0, MAKS_OPISU) }]
  })
}

/** @param {string} projekt @param {string} baza @param {string} plik @returns {boolean} */
const nowyPlik = (projekt, baza, plik) => spawnSync('git', ['-C', projekt, 'cat-file', '-e', `${baza}:./${plik}`]).status !== 0

/**
 * @param {string} projekt @param {string} baza @param {ZmianyFazy} zmiany
 * @returns {{ status: WynikBramki['status'], powod: string | null, pozycje: Kandydat[] }}
 */
function martwyKod(projekt, baza, zmiany) {
  /** @param {string} katalog @param {ZmianyFazy} z @returns {WynikBramki} */
  const przebieg = (katalog, z) => {
    const n = wykryjNarzedzia(katalog).knip
    return n.jest ? bramkaKnip(katalog, n, z) : { status: n.nieDotyczy ? 'pominieta' : 'brak', sekundy: null, trafienia: [], powod: n.powod }
  }
  /** @type {[string, Record<string, WynikBramki>][]} */
  const przebiegi = [['.', { knip: przebieg(projekt, zmiany) }]]
  for (const k of pakietyFazy(projekt, zmiany.pliki)) przebiegi.push([k, { knip: przebieg(join(projekt, k), zmianyFazy(join(projekt, k), baza)) }])
  const { knip } = scalWyniki(przebiegi)
  // Bramka fazy liczy cale pliki zmienione w fazie; tu zostaja tylko linie zadania, bo starszy martwy kod nie jest jego.
  const zZadania = (/** @type {{ plik: string | null, linia: number | null }} */ t) => t.plik !== null
    && (t.linia === null ? nowyPlik(projekt, baza, t.plik) : (zmiany.dodaneLinie[t.plik] ?? []).includes(t.linia))
  const pozycja = (/** @type {Rodzaj} */ rodzaj, /** @type {WynikBramki['trafienia'][number]} */ t) => ({
    rodzaj, miejsca: [t.linia === null ? `${t.plik}` : `${t.plik}:${t.linia}`], opis: `knip — ${t.opis}`,
  })
  return {
    status: knip.status === 'porazka' ? 'ok' : knip.status,
    powod: knip.powod ?? null,
    pozycje: [
      ...knip.trafienia.filter((t) => TYPY_KNIPA.has(t.regula.replace('knip/', '')) && zZadania(t)).map((t) => pozycja('martwy-kod', t)),
      ...(knip.ostrzezenia ?? []).filter(zZadania).map((t) => pozycja('tylko-w-tescie', t)),
    ],
  }
}

/** @param {string} projekt @param {ZmianyFazy} zmiany @returns {Kandydat[]} */
function kopie(projekt, zmiany) {
  return grupyKopii(projekt).filter((g) => g.miejsca.some((m) => zFazy(m, zmiany))).map(({ miejsca }) => ({
    // Kopia funkcji aplikacji w samym tescie tez jest sprawa testu: test ma importowac prawdziwa funkcje.
    rodzaj: miejsca.filter((m) => !czyTestowy(m.plik)).length > 1 ? 'kopia' : 'kopia-w-testach',
    miejsca: miejsca.map((m) => `${m.plik}:${m.linia}`),
    opis: `ta sama treść funkcji: ${miejsca.map((m) => `${m.nazwa} (${m.plik}:${m.linia}, ${zFazy(m, zmiany) ? 'z tego zadania' : 'sprzed zadania'})`).join(', ')}`,
  }))
}

/** @param {string} projekt @returns {Set<string>} testy zatwierdzone przez operatora: ich zmiana wywraca bramke akceptacja */
function zatwierdzone(projekt) {
  return new Set((wczytajManifest(projekt)?.pliki ?? []).map((p) => p.plik))
}

/**
 * @param {string} projekt
 * @param {{ baza: string, knownIssues: string, brudne: string[] }} o brudne — pliki zmienione przed porzadkami i niezacommitowane
 * @returns {{ pozycje: Pozycja[], pozaLimitem: number, knip: { status: WynikBramki['status'], powod: string | null } }}
 */
export function zbierzKandydatow(projekt, { baza, knownIssues, brudne }) {
  const zmiany = zmianyFazy(projekt, baza)
  const { pozycje: martwe, ...knip } = martwyKod(projekt, baza, zmiany)
  const uwagi = existsSync(knownIssues) ? uwagiZListy(readFileSync(knownIssues, 'utf8'), zmiany) : []
  const nietykalne = new Set([...brudne, ...zatwierdzone(projekt)])
  const wolno = (/** @type {string} */ m) => {
    const plik = plikMiejsca(m)
    return !PLIK_POMINIETY.test(plik) && !PLIK_BAZY.test(plik) && !nietykalne.has(plik)
  }
  const zeSkryptow = [...martwe, ...kopie(projekt, zmiany)]
  // Recenzent i skrypt wskazuja czesto te sama linie: jedna pozycja z obydwoma opisami, zeby limit nie szedl na powtorki.
  const noweUwagi = uwagi.filter((u) => {
    const ta = zeSkryptow.find((k) => k.miejsca.includes(u.miejsca[0]))
    if (ta) ta.opis += `; recenzent: ${u.opis}`
    return !ta
  })
  const wszystkie = [...zeSkryptow, ...noweUwagi].filter((k) => k.miejsca.every(wolno))
    .sort((a, b) => KOLEJNOSC.indexOf(a.rodzaj) - KOLEJNOSC.indexOf(b.rodzaj))
  return {
    pozycje: wszystkie.slice(0, LIMIT_POZYCJI).map((k, i) => ({ nr: i + 1, ...k })),
    pozaLimitem: Math.max(0, wszystkie.length - LIMIT_POZYCJI),
    knip,
  }
}
