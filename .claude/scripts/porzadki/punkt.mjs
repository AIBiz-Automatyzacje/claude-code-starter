// Punkt powrotu porzadkow i cofanie. Punkt lezy w katalogu gita (nie w drzewie roboczym), wiec nie brudzi repo i nie wchodzi do PR.
// Cofamy tylko commity porzadkow rozpoznane po temacie i zakresie: w repo moga byc commity operatora z tego samego czasu.
// Niezacommitowana reszta po agencie idzie najpierw do kopii w katalogu gita, dopiero potem drzewo wraca do HEAD.

import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { git } from '../bramki/diff.mjs'
import { bazaZastepcza } from '../dossier/zmiany.mjs'

const ZNAKOW_SHA_W_WYNIKU = 12

/** @typedef {{ sha: string, temat: string }} Commit */
/** @typedef {{ pliki: string[], kopia: string }} Odlozone niezacommitowane zmiany i katalog ich kopii */
/**
 * @typedef {object} Punkt
 * @property {string} zadanie
 * @property {string} baza
 * @property {string} head commit sprzed porzadkow
 * @property {string[]} brudne sciezki od korzenia repo, zmienione przed porzadkami
 * @property {import('./kandydaci.mjs').Pozycja[]} pozycje
 * @property {number} pozaLimitem
 * @property {{ status: string, powod: string | null }} knip
 * @property {string[] | null} zostaly sha commitow porzadkow po kontroli; null = kontroli jeszcze nie bylo
 * @property {string[]} niecofniete sha z `zostaly`, ktorych kontrola nie potwierdzila, a cofniecie sie nie udalo
 * @property {Odlozone[]} odlozone
 */

/** @param {string} zadanie @returns {string} temat, po ktorym rozpoznajemy commity porzadkow */
export const poczatekTematu = (zadanie) => `refactor(${zadanie}): porzadki`
// Drugi krok, ktory cofa po temacie: poprawki losowych testow (losowe.mjs).
const poczatekCofniecia = (/** @type {string} */ zadanie, co = 'porzadkow') => `revert(${zadanie}): cofniecie ${co}`

/** Hook potrafi dopisac przed tematem numer zgloszenia, a agent napisac „porządki”. @param {string} temat @param {string} poczatek */
const zawiera = (temat, poczatek) => temat.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().includes(poczatek.toLowerCase())

/** @param {string} repo @param {string[]} argumenty @returns {boolean} */
const udane = (repo, argumenty) => spawnSync('git', ['-C', repo, ...argumenty], { stdio: 'ignore' }).status === 0

/** @param {string} projekt @param {string} nazwa @returns {string} */
const wKataloguGita = (projekt, nazwa) => resolve(projekt, git(projekt, ['rev-parse', '--git-path', nazwa]).trim())
/** @param {string} projekt @param {string} zadanie */
const plikPunktu = (projekt, zadanie) => wKataloguGita(projekt, `porzadki-${zadanie}.json`)

/** @param {string} projekt @param {string} commit @param {string} [potomek] @returns {boolean} */
export const przodek = (projekt, commit, potomek = 'HEAD') => udane(projekt, ['merge-base', '--is-ancestor', commit, potomek])

/**
 * Commit sprzed zadania: baza pierwszej fazy ze stanu autopilota, a bez niej merge-base z galezia glowna. Merge-base wygrywa tez, gdy
 * jest nowszy od bazy fazy: w trakcie zadania wciagnieto main i od bazy fazy liczylby sie takze kod innych osob.
 * @param {{ projekt: string, sciezka: string }} o
 * @returns {string}
 */
export function bazaZadania({ projekt, sciezka }) {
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

/** Wynik przepisuje agent, wiec bez zbednych znakow. @param {Commit[]} commity */
export const krotkie = (commity) => commity.map((c) => ({ sha: c.sha.slice(0, ZNAKOW_SHA_W_WYNIKU), temat: c.temat }))

/** @param {string} projekt @param {string} zadanie @returns {Punkt | null} punkt tego brancha; null = brak albo z innej historii */
export function wczytajPunkt(projekt, zadanie) {
  const plik = plikPunktu(projekt, zadanie)
  if (!existsSync(plik)) return null
  /** @type {Punkt} */
  const p = JSON.parse(readFileSync(plik, 'utf8'))
  return przodek(projekt, p.head) ? p : null
}

/** @param {string} projekt @param {Punkt} punkt */
export function zapiszPunkt(projekt, punkt) {
  writeFileSync(plikPunktu(projekt, punkt.zadanie), `${JSON.stringify(punkt, null, 1)}\n`)
}

/**
 * @param {string} projekt @param {string} od @param {string} zadanie @param {string} [co] krok, ktorego commity cofajace rozpoznajemy
 * @returns {Commit[]} commity po `od`, najnowszy pierwszy, bez commitow cofajacych ten krok i tych, ktore one cofnely
 */
function commityOd(projekt, od, zadanie, co) {
  const wszystkie = git(projekt, ['log', '--no-merges', '--format=%H%x09%s%x09%b%x00', `${od}..HEAD`]).split('\0').map((w) => w.trim()).filter(Boolean).map((w) => {
    const [sha, temat, ...tresc] = w.split('\t')
    return { sha, temat, tresc: tresc.join('\t') }
  })
  const cofajace = wszystkie.filter((c) => zawiera(c.temat, poczatekCofniecia(zadanie, co)))
  const cofniete = new Set(cofajace.flatMap((c) => c.tresc.match(/^[0-9a-f]{40}$/gm) ?? []))
  return wszystkie.filter((c) => !cofajace.includes(c) && !cofniete.has(c.sha)).map(({ sha, temat }) => ({ sha, temat }))
}

/**
 * @param {string} projekt @param {string} od @param {string} zadanie
 * @param {string} temat poczatek tematu commitow @param {string} co jak w cofnijCommity
 * @returns {Commit[]} commity z tym tematem, ktore nadal obowiazuja, najnowszy pierwszy
 */
export const commityZTematem = (projekt, od, zadanie, temat, co) => commityOd(projekt, od, zadanie, co).filter((c) => zawiera(c.temat, temat))

/** @param {string} projekt @param {Punkt} punkt @returns {Commit[]} commity porzadkow, ktore nadal obowiazuja, najnowszy pierwszy */
export function commityPorzadkow(projekt, punkt) {
  const { zostaly } = punkt
  return commityOd(projekt, punkt.head, punkt.zadanie).filter((c) => (zostaly ? zostaly.includes(c.sha) : zawiera(c.temat, poczatekTematu(punkt.zadanie))))
}

/**
 * Punkt przepadl (swiezy klon, rebase), a commity porzadkow sa w galezi: bez tego zostalyby na zawsze bez kontroli.
 * @param {string} projekt @param {string} zadanie @param {string} baza
 * @returns {Punkt | null} punkt przed najstarszym z nich
 */
export function odtworzPunkt(projekt, zadanie, baza) {
  const najstarszy = commityOd(projekt, baza, zadanie).filter((c) => zawiera(c.temat, poczatekTematu(zadanie))).at(-1)
  if (!najstarszy) return null
  const head = git(projekt, ['rev-parse', `${najstarszy.sha}^`]).trim()
  return { zadanie, baza, head, brudne: brudnePliki(projekt).map((b) => b.plik), pozycje: [], pozaLimitem: 0, knip: { status: 'pominieta', powod: null }, zostaly: null, niecofniete: [], odlozone: [] }
}

/** @param {string} projekt @param {string} od @param {string} zadanie @param {string} [co] jak w commityOd @returns {Commit[]} commity, ktore zmieniaja cos poza docs/ i .claude/ */
export function commityKodu(projekt, od, zadanie, co) {
  return commityOd(projekt, od, zadanie, co).filter((c) => git(projekt, ['show', '--format=', '--name-only', '--relative', c.sha]).split('\n').some((p) => p && !/^(?:docs|\.claude)\//.test(p)))
}

/** Commity kodu od punktu bez tematu porzadkow: nie wiadomo, czyje sa, wiec ich nie cofamy, tylko zglaszamy. @param {string} projekt @param {Punkt} punkt @returns {Commit[]} */
export function obceCommity(projekt, punkt) {
  const nasze = new Set(commityPorzadkow(projekt, punkt).map((c) => c.sha))
  return commityKodu(projekt, punkt.head, punkt.zadanie).filter((c) => !nasze.has(c.sha))
}

/** @param {string} projekt */
const korzen = (projekt) => git(projekt, ['rev-parse', '--show-toplevel']).trim()

/**
 * Zmiany niezacommitowane w katalogu projektu, poza ksiegowoscia pipeline'u (docs/ i .claude/). Zagniezdzone repo i submodul git podaje
 * jako katalog: nie jest nasz, wiec go nie ma na liscie.
 * @param {string} projekt
 * @returns {{ plik: string, nowy: boolean }[]} sciezki od korzenia repo
 */
export function brudnePliki(projekt) {
  const przedrostek = git(projekt, ['rev-parse', '--show-prefix']).trim()
  const top = korzen(projekt)
  return git(top, ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all']).split('\0').filter(Boolean)
    .map((w) => ({ plik: w.slice(3), nowy: w.startsWith('??') }))
    .filter(({ plik }) => plik.startsWith(przedrostek) && ![`${przedrostek}docs/`, `${przedrostek}.claude/`].some((k) => plik.startsWith(k))
      && !lstatSync(join(top, plik), { throwIfNoEntry: false })?.isDirectory())
}

/**
 * Reszta po agencie porzadkow, ktory padl albo nie zacommitowal: kopia w katalogu gita, drzewo wraca do HEAD.
 * @param {string} projekt @param {Pick<Punkt, 'zadanie' | 'brudne'>} punkt
 * @returns {Odlozone | null}
 */
export function odlozReszte(projekt, punkt) {
  const reszta = brudnePliki(projekt).filter((b) => !punkt.brudne.includes(b.plik))
  if (!reszta.length) return null
  const top = korzen(projekt)
  const kopia = mkdtempSync(wKataloguGita(projekt, `porzadki-${punkt.zadanie}-kopia-`))
  for (const { plik } of reszta) {
    const zrodlo = join(top, plik)
    if (!lstatSync(zrodlo, { throwIfNoEntry: false })) continue
    mkdirSync(dirname(join(kopia, plik)), { recursive: true })
    cpSync(zrodlo, join(kopia, plik), { recursive: true })
  }
  for (const { plik } of reszta) {
    const wHead = udane(top, ['cat-file', '-e', `HEAD:${plik}`])
    if (wHead) git(top, ['restore', '--staged', '--worktree', '--source=HEAD', '--', `:(literal)${plik}`])
    else {
      // Plik dodany do indeksu, ale nie do HEAD; w kopii juz jest.
      git(top, ['reset', '-q', '--', `:(literal)${plik}`])
      rmSync(join(top, plik), { force: true, recursive: true })
    }
  }
  return { pliki: reszta.map((b) => b.plik), kopia }
}

/**
 * Pliki cofane wracaja do HEAD takze wtedy, gdy hook commita zdazyl je przeformatowac; niezacommitowana ksiegowosc w docs/ zostaje.
 * @param {string} top @param {Commit[]} commity
 */
function przerwijCofanie(top, commity) {
  udane(top, ['revert', '--quit'])
  git(top, ['reset', '-q'])
  const pliki = new Set(commity.flatMap((c) => git(top, ['show', '--format=', '--name-only', '--no-renames', '-z', c.sha]).split('\0').filter(Boolean)))
  for (const plik of pliki) {
    if (udane(top, ['cat-file', '-e', `HEAD:${plik}`])) git(top, ['restore', '--worktree', '--source=HEAD', '--', `:(literal)${plik}`])
    // Pliku nie ma w HEAD: wrocil dopiero z tym cofnieciem (git nie nadpisalby niesledzonego), wiec jego tresc jest w historii.
    else rmSync(join(top, plik), { force: true })
  }
}

/**
 * Cofniecie commitow jednym commitem odwracajacym (bez przepisywania historii).
 * @param {string} projekt @param {string} zadanie
 * @param {Commit[]} commity od najnowszego
 * @param {string} powod
 * @param {string} [co] ktory krok cofamy (temat commita)
 * @returns {string | null} null = cofniete; tekst = dlaczego sie nie udalo (repo jak przed proba)
 */
export function cofnijCommity(projekt, zadanie, commity, powod, co) {
  if (!commity.length) return null
  const top = korzen(projekt)
  // Zmiany dodane do indeksu przez kogos innego nie moga wejsc do tego commita; pliki zostaja bez zmian.
  git(top, ['reset', '-q'])
  const cofanie = spawnSync('git', ['-C', top, 'revert', '--no-commit', ...commity.map((c) => c.sha)], { encoding: 'utf8' })
  if (cofanie.status !== 0) {
    przerwijCofanie(top, commity)
    return `git revert: ${(cofanie.stderr || cofanie.stdout).trim().split('\n')[0]}`
  }
  if (udane(top, ['diff', '--cached', '--quiet'])) return null
  // Same hashe: dlugie linie odrzuca commitlint, a po pelnych hashach rozpoznajemy pozniej, co juz cofniete.
  const lista = commity.map((c) => c.sha).join('\n')
  const zapis = spawnSync('git', ['-C', top, 'commit', '-q', '-m', `${poczatekCofniecia(zadanie, co)} (${powod})`, '-m', lista,
    '-m', `Sprawdzono: nie (automatyczne cofniecie; ${co ? 'wraca tresc sprawdzona w walidacji koncowej' : 'pelne testy uruchamia walidacja koncowa'})`], { encoding: 'utf8' })
  if (zapis.status !== 0) {
    przerwijCofanie(top, commity)
    return `git commit: ${(zapis.stderr || zapis.stdout).trim().slice(-300)}`
  }
  return null
}

/** @param {string} projekt @param {Commit[]} commity @returns {{ dodane: number, usuniete: number }} */
export function linie(projekt, commity) {
  const suma = { dodane: 0, usuniete: 0 }
  for (const c of commity) {
    for (const wiersz of git(projekt, ['show', '--format=', '--numstat', c.sha]).split('\n').filter(Boolean)) {
      const [dodane, usuniete] = wiersz.split('\t')
      suma.dodane += Number(dodane) || 0
      suma.usuniete += Number(usuniete) || 0
    }
  }
  return suma
}
