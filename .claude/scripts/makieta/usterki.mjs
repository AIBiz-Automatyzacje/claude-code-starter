#!/usr/bin/env node
// Pomiar pominięć oceny wyglądu (plan odbioru, IU-4): skrypt podkłada w plikach ekranów znane usterki, cofa je i zapisuje, ile
// z nich ocena wykryła. Usterki powstają w drzewie roboczym projektu, bo odbiór ma już działającą aplikację. Zabezpieczenia:
// - start tylko na plikach śledzonych i bez zmian w gicie, gdy repo nie ma niecofniętego klucza;
// - klucz (pełna treść plików przed i po) zapisany w katalogu telemetrii, zanim zmieni się pierwszy plik;
// - na czas pomiaru git nie widzi zmian w tych plikach (`skip-worktree`): `commit -a`, `add -A` ani `stash` ich nie zabiorą,
//   a przełączenie gałęzi na inną wersję pliku odmówi;
// - cofanie patrzy tylko na treść: przywraca plik o treści, którą sam zapisał, także po commicie, a cudzej zmiany nie nadpisuje;
// - klucz zamyka się dopiero, gdy usterek nie ma w drzewie, w indeksie, na gałęziach ani w schowku; wtedy znika z niego treść plików;
// - niecofnięty klucz widzi `smoke/otwarte.mjs` (pole `usterki`), czytane na starcie /dev-smoke i /dev-pr oraz w bramce planu.
//
// Użycie (z katalogu projektu albo z --projekt <katalog>):
//   usterki.mjs podloz --zadanie <zadanie> --pliki <ścieżka,ścieżka> [--ziarno <tekst>]   liczby i ścieżka klucza, bez opisu usterek
//   usterki.mjs cofnij --klucz <plik> [--recznie | --zamknij]   --recznie: usterki z plików zmienionych po podłożeniu cofnąłeś sam;
//                                                    --zamknij: operator obejrzał wskazane miejsca i to jego kod, nie usterki
//   usterki.mjs wynik --klucz <plik> --wykryte <numery> [--niepotwierdzone <numery>]   numery po przecinku; nic nie wykryto: --wykryte brak
//   usterki.mjs stan                                 liczba pomiarów zapisanych dla tego repo i tych, które rozstrzygają
// Wynik: JSON w jednej linii. Niepuste `komunikat` z `cofnij` mówi, co jeszcze zrobić; potem powtórz polecenie. Kod wyjścia: 0 = ok, 1 = odmowa albo plik do ręcznego cofnięcia (`blad`), 2 = złe argumenty, 3 = wyjątek.
// Nadpisanie ścieżki (testy): --telemetria <katalog>

import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { KATALOG_KLUCZY, PREFIKS_KLUCZA, TYP_KLUCZA, niecofnieteUsterki, repoProjektu } from '../smoke/otwarte.mjs'
import { MIN_KRYTYCZNYCH_DO_WYNIKU, TYP_POMIARU } from '../telemetria/raport-sekcje.mjs'
import { PLIK_DANYCH, dopisz, zZamkiem } from '../telemetria/zapis.mjs'
import { kandydaci, podmien, sladyUsterki, wybierz, zostala } from './usterki-katalog.mjs'

export const ILE_USTEREK = 10
export const ILE_KRYTYCZNYCH = 5
const KOD_ODMOWY = 1
const KOD_ZLYCH_ARGUMENTOW = 2
const KOD_WYJATKU = 3
const BEZ_WYKRYTYCH = 'brak'

/**
 * @typedef {import('./usterki-katalog.mjs').Mutacja} Mutacja
 * @typedef {import('./usterki-katalog.mjs').Waga} Waga
 * @typedef {{ plik: string, przed: string, po: string }} PlikKlucza ścieżka względem `korzen`; w zamkniętym kluczu bez treści (puste teksty)
 * @typedef {PlikKlucza & { teraz: string | null }} StanPliku `teraz` null = pliku nie ma
 * @typedef {{ typ: typeof TYP_KLUCZA, id: string, ts: string, zadanie: string, repo: string, korzen: string, ziarno: string, cofnij: string,
 *   mutacje: MutacjaKlucza[], pliki: PlikKlucza[], ukryteWczesniej: string[], cofniete: string | null }} Klucz `repo` = repo główne (worktree do niego
 *   należy), `korzen` = drzewo z plikami, `ukryteWczesniej` = pliki, w których git już przed pomiarem miał nie pokazywać zmian
 * @typedef {Mutacja & { slady: string[] }} MutacjaKlucza `slady` = teksty usterki, których przed podłożeniem nie było nigdzie w repo
 * @typedef {{ gdzie: string, pliki: string[] }} Miejsce gałąź albo wpis schowka i pliki z usterkami
 * @typedef {{ podlozone: number, potwierdzone: number, wykryte: number }} Licznik
 */

class BladArgumentow extends Error {}

/** Odmowa polecenia; `dane` trafiają do wyniku obok pola `blad`. */
export class Odmowa extends Error {
  /** @param {string} komunikat @param {Record<string, unknown>} [dane] */
  constructor(komunikat, dane = {}) {
    super(komunikat)
    this.dane = dane
  }
}

/** Ścieżki dosłownie: `[attemptId]` w trasach Next.js to dla gita wzorzec. @param {string} katalog @param {string[]} argumenty */
const git = (katalog, argumenty) => spawnSync('git', ['--literal-pathspecs', '-C', katalog, ...argumenty], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

/** @param {string} katalog @param {string[]} argumenty @returns {string} */
function gitWynik(katalog, argumenty) {
  const w = git(katalog, argumenty)
  if (w.status !== 0) throw new Error(`git ${argumenty[0]}: ${w.stderr?.trim() || w.error?.message || `kod ${w.status}`}`)
  return w.stdout
}

/** @param {string} tekst wynik polecenia z `-z` */
const wpisyZ = (tekst) => tekst.split('\0').filter(Boolean)

/** @param {string} korzen @param {string[]} pliki @returns {string[]} ścieżki z listy, które mają zmiany względem HEAD albo nie są śledzone */
function zmienioneWGicie(korzen, pliki) {
  const wpisy = wpisyZ(gitWynik(korzen, ['status', '--porcelain', '-z', '--no-renames', '--', ...pliki])).map((w) => w.slice(3))
  return pliki.filter((p) => wpisy.includes(p))
}

/** @param {string} korzen @param {string[]} pliki @returns {Map<string, string>} ścieżka w indeksie → znacznik gita (`H` = zwykły plik) */
const wIndeksie = (korzen, pliki) => new Map(wpisyZ(gitWynik(korzen, ['ls-files', '-v', '-z', '--', ...pliki])).map((w) => [w.slice(2), w[0] ?? '']))

const UKRYTY = 'S'
/** @param {string} korzen @returns {string[]} wszystkie pliki repo z flagą `skip-worktree` */
const ukrytePliki = (korzen) => [...wIndeksie(korzen, ['.'])].filter(([, znacznik]) => znacznik === UKRYTY).map(([plik]) => plik)

/**
 * Git przestaje widzieć zmiany w plikach. Repo ze sparse-checkout zdejmuje tę flagę samo, więc skrypt ją sprawdza.
 * @param {string} korzen @param {string[]} pliki
 */
function ukryjZmiany(korzen, pliki) {
  gitWynik(korzen, ['update-index', '--skip-worktree', '--', ...pliki])
  const widoczne = [...wIndeksie(korzen, pliki)].filter(([, znacznik]) => znacznik !== UKRYTY).map(([plik]) => plik)
  if (widoczne.length) throw new Odmowa('git tego repo (sparse-checkout) nie daje ukryć zmian, więc usterki mógłby zabrać zwykły commit', { pliki: widoczne })
}

// Katalog usterek sam zawiera ich teksty, a projekty mają `.claude/` w gicie: bez tego wyjątku każdy ślad wyglądałby na znany w repo.
const MASZYNERIA = /(?:^|[:/])\.claude\//

/** @param {string} korzen @param {string[]} slady @param {string[]} zakres opcje i wersje dla `git grep` @returns {string[]} pliki ze śladami, w postaci z wyjścia gita */
function szukajSladow(korzen, slady, zakres) {
  if (!slady.length) return []
  const w = git(korzen, ['grep', '-l', '-z', '-F', '--full-name', ...slady.flatMap((s) => ['-e', s]), ...zakres])
  // Kod 1 = nie znaleziono.
  if (w.status !== 0 && w.status !== 1) throw new Error(`git grep: ${w.stderr?.trim() || `kod ${w.status}`}`)
  return wpisyZ(w.stdout).filter((p) => !MASZYNERIA.test(p))
}

/** @param {string} wartosc */
const wApostrofach = (wartosc) => `'${wartosc.replaceAll("'", "'\\''")}'`

/** Zapis atomowy: przerwany zostawia poprzednią treść, nie ucięty plik. @param {string} plik @param {string} tresc @param {number} prawa */
function zapiszPlik(plik, tresc, prawa) {
  const tymczasowy = join(dirname(plik), `.${basename(plik)}.${process.pid}.tmp`)
  writeFileSync(tymczasowy, tresc, { mode: prawa })
  chmodSync(tymczasowy, prawa)
  renameSync(tymczasowy, plik)
}

/** Prawa tylko dla użytkownika: klucz niesie treść plików projektu. @param {string} plik @param {Klucz} klucz */
const zapiszKlucz = (plik, klucz) => zapiszPlik(plik, `${JSON.stringify(klucz, null, 2)}\n`, 0o600)
/** @param {string} plik @param {string} tresc */
const zapiszZrodlo = (plik, tresc) => zapiszPlik(plik, tresc, statSync(plik).mode & 0o777)

/** @param {string} plik @returns {Klucz} */
function czytajKlucz(plik) {
  if (!existsSync(plik)) throw new BladArgumentow(`--klucz ${plik}: brak pliku`)
  const k = JSON.parse(readFileSync(plik, 'utf8'))
  if (k?.typ !== TYP_KLUCZA || !Array.isArray(k.pliki) || !Array.isArray(k.mutacje)) throw new BladArgumentow(`--klucz ${plik}: to nie jest klucz usterek`)
  return k
}

/**
 * @param {string} projekt @param {string} korzen @param {string[]} pliki
 * @returns {Array<{ plik: string, tresc: string }>} ścieżki względem korzenia, z ukośnikiem `/`
 */
function plikiDoZmiany(projekt, korzen, pliki) {
  const sciezki = [...new Set(pliki.map((p) => {
    const pelna = isAbsolute(p) ? p : join(projekt, p)
    if (!existsSync(pelna)) throw new BladArgumentow(`--pliki: brak pliku ${p}`)
    const wzgledna = relative(korzen, realpathSync(pelna))
    if (wzgledna.startsWith('..') || isAbsolute(wzgledna)) throw new BladArgumentow(`--pliki: ${p} leży poza repo`)
    return wzgledna.replaceAll('\\', '/')
  }))]
  const znaczniki = wIndeksie(korzen, sciezki)
  const nieSledzone = sciezki.filter((p) => !znaczniki.has(p))
  if (nieSledzone.length) throw new Odmowa('pliki spoza gita — usterki podkładam tylko w plikach śledzonych', { pliki: nieSledzone })
  // `assume-unchanged` i `skip-worktree` ustawione przez kogoś innego: git nie powie, czy plik ma zmiany.
  const ukryte = sciezki.filter((p) => znaczniki.get(p) !== 'H')
  if (ukryte.length) throw new Odmowa('git ma polecenie nie pokazywać zmian w tych plikach, więc nie wiem, czy są czyste', { pliki: ukryte })
  const zmienione = zmienioneWGicie(korzen, sciezki)
  if (zmienione.length) throw new Odmowa('pliki mają zmiany w gicie — usterki podkładam tylko w plikach bez zmian', { pliki: zmienione })
  return sciezki.map((plik) => {
    const bajty = readFileSync(join(korzen, plik))
    const tresc = bajty.toString('utf8')
    if (!Buffer.from(tresc, 'utf8').equals(bajty)) throw new Odmowa('plik nie jest tekstem UTF-8 — nie dałoby się go przywrócić bajt w bajt', { pliki: [plik] })
    return { plik, tresc }
  })
}

/**
 * Skrypt do polecenia cofnięcia: z głównego katalogu repo, bo worktree z pomiaru ktoś może usunąć.
 * @param {string} repo
 */
function skryptCofniecia(repo) {
  const wRepo = join(repo, '.claude', 'scripts', 'makieta', 'usterki.mjs')
  return existsSync(wRepo) ? wRepo : fileURLToPath(import.meta.url)
}

/**
 * @param {string} projekt
 * @param {{ zadanie: string, pliki: string[], ziarno?: string, telemetria?: string, teraz?: Date }} o
 * @returns {{ krytyczne: number, drobne: number, klucz: string }} bez opisu usterek
 */
export function podloz(projekt, { zadanie, pliki, ziarno = randomUUID(), telemetria = KATALOG_KLUCZY, teraz = new Date() }) {
  const repo = repoProjektu(projekt)
  if (!repo) throw new BladArgumentow(`${projekt} nie leży w repozytorium gita`)
  // Zamek: dwa równoległe pomiary podłożyłyby usterki w plikach z usterkami i żaden klucz nie miałby treści do przywrócenia.
  const wynik = zZamkiem(join(telemetria, 'usterki'), () => {
    const { klucze } = niecofnieteUsterki(projekt, telemetria)
    if (klucze[0]) throw new Odmowa('to repo ma już niecofnięte usterki — najpierw wykonaj polecenie z pola `cofnij`', klucze[0])
    const korzen = realpathSync(gitWynik(projekt, ['rev-parse', '--show-toplevel']).trim())
    const zrodla = plikiDoZmiany(projekt, korzen, pliki)
    const wybrane = wybierz(zrodla.flatMap((z) => kandydaci(z.plik, z.tresc)), { ile: ILE_USTEREK, ileKrytycznych: ILE_KRYTYCZNYCH, ziarno })
    if (!wybrane.length) throw new Odmowa('w tych plikach nie ma miejsca na żadną usterkę z katalogu — wybierz inne komponenty')
    const zmienione = zrodla.map((z) => ({ plik: z.plik, przed: z.tresc, ...podmien(z.tresc, wybrane.filter((w) => w.plik === z.plik)) })).filter((z) => z.mutacje.length)
    const id = `${teraz.toISOString().slice(0, 19).replace(/[-:]/g, '')}-${randomUUID().slice(0, 6)}`
    const plikKlucza = join(realpathSync(telemetria), `${PREFIKS_KLUCZA}${basename(repo)}-${id}.json`)
    const mutacje = zmienione.flatMap((z) => z.mutacje).map((m, i) => ({
      numer: i + 1, ...m, slady: sladyUsterki(m).filter((s) => !szukajSladow(korzen, [s], ['HEAD']).length),
    }))
    zapiszKlucz(plikKlucza, {
      typ: TYP_KLUCZA, id, ts: teraz.toISOString(), zadanie, repo, korzen, ziarno,
      cofnij: `node ${wApostrofach(skryptCofniecia(repo))} cofnij --klucz ${wApostrofach(plikKlucza)}`,
      mutacje, pliki: zmienione.map((z) => ({ plik: z.plik, przed: z.przed, po: z.tresc })), ukryteWczesniej: ukrytePliki(korzen), cofniete: null,
    })
    try {
      ukryjZmiany(korzen, zmienione.map((z) => z.plik))
    } catch (blad) {
      rmSync(plikKlucza)
      throw blad
    }
    for (const z of zmienione) zapiszZrodlo(join(korzen, z.plik), z.tresc)
    const ile = (/** @type {Waga} */ waga) => mutacje.filter((m) => m.waga === waga).length
    return { krytyczne: ile('krytyczna'), drobne: ile('drobna'), klucz: plikKlucza }
  })
  if (!wynik) throw new Odmowa('inna sesja właśnie podkłada usterki — spróbuj za chwilę')
  return wynik
}

/** @param {string} drzewo @param {string} wersja @param {string} plik */
const trescWGicie = (drzewo, wersja, plik) => git(drzewo, ['show', `${wersja}:${plik}`]).stdout ?? ''

/**
 * Pliki z usterkami w wersjach z gita: ślady w całym repo (plik mógł zmienić nazwę), a w plikach klucza także linie, które nie są
 * charakterystyczne dla repo, ale nie było ich w tym pliku.
 * @param {Klucz} k @param {string} drzewo @param {string[]} wersje `HEAD`, gałęzie, wpisy schowka albo pusty tekst (indeks)
 * @returns {Miejsce[]} tylko wersje z usterkami
 */
function zUsterkami(k, drzewo, wersje) {
  const slady = [...new Set(k.mutacje.flatMap((m) => m.slady))]
  return wersje.map((wersja) => {
    const zeSladem = szukajSladow(drzewo, slady, wersja ? [wersja] : ['--cached']).map((p) => (wersja ? p.slice(wersja.length + 1) : p))
    const zLinia = k.pliki.filter((p) => {
      const linie = new Set(trescWGicie(drzewo, wersja, p.plik).split('\n').map((l) => l.trim()))
      const bylo = new Set(p.przed.split('\n').map((l) => l.trim()))
      return k.mutacje.some((m) => m.plik === p.plik && linie.has(m.po.trim()) && !bylo.has(m.po.trim()))
    }).map((p) => p.plik)
    return { gdzie: wersja, pliki: [...new Set([...zeSladem, ...zLinia])] }
  }).filter((m) => m.pliki.length)
}

/**
 * Inne gałęzie i wpisy schowka zmienione po podłożeniu: wcześniejsze nie mogą mieć usterek.
 * @param {Klucz} k @param {string} drzewo @param {string} biezaca @returns {string[]}
 */
function wersjePoPodlozeniu(k, drzewo, biezaca) {
  const odKiedy = Math.floor(Date.parse(k.ts) / 1000)
  const galezie = gitWynik(drzewo, ['for-each-ref', '--format=%(committerdate:unix) %(refname:short)', 'refs/heads'])
  const schowek = git(drzewo, ['log', '-g', '--format=%ct %gd', 'refs/stash']).stdout ?? ''
  return `${galezie}\n${schowek}`.split('\n').map((l) => /^(\d+) (.+)$/.exec(l)).filter((m) => m !== null)
    .filter((m) => Number(m[1]) >= odKiedy && m[2] !== biezaca).map((m) => String(m[2]))
}

/** @param {StanPliku} p */
const nasza = (p) => p.teraz === p.po || p.teraz === p.przed

/**
 * Usterki, których skrypt sam nie cofnie: w plikach zmienionych po podłożeniu.
 * @param {Klucz} k @param {StanPliku[]} stan @param {boolean} recznie @returns {MutacjaKlucza[]}
 */
function doRecznego(k, stan, recznie) {
  const wHead = new Set(zUsterkami(k, k.korzen, ['HEAD']).flatMap((m) => m.pliki))
  return stan.filter((p) => !nasza(p)).flatMap((p) => {
    const mutacje = k.mutacje.filter((m) => m.plik === p.plik)
    // Plik taki jak w HEAD i bez usterek to wersja z innej gałęzi, nie czyjaś praca w toku.
    if ((p.teraz ?? '') === trescWGicie(k.korzen, 'HEAD', p.plik) && !wHead.has(p.plik)) return []
    if (!recznie) return mutacje
    const tresc = p.teraz
    if (tresc !== null) return mutacje.filter((m) => zostala(m, tresc, p.przed))
    // Plik zniknął: przeniesiony zabrał usterki ze sobą (`git mv` przenosi też flagę, a takich plików `git grep` nie czyta).
    const przeniesione = ukrytePliki(k.korzen).filter((x) => !k.ukryteWczesniej.includes(x) && existsSync(join(k.korzen, x))).map((x) => readFileSync(join(k.korzen, x), 'utf8'))
    return mutacje.filter((m) => m.slady.some((s) => przeniesione.some((t) => t.includes(s))) || szukajSladow(k.korzen, m.slady, ['--untracked']).length)
  })
}

/** @param {MutacjaKlucza[]} mutacje */
const opis = (mutacje) => mutacje.map(({ numer, plik, linia, przed, po, wstawka }) => ({ numer, plik, linia, przed, po, wstawka }))
/** @param {Miejsce[]} miejsca */
const opisMiejsc = (miejsca) => miejsca.map((m) => `${m.gdzie} (${m.pliki.join(', ')})`).join('; ')
const PO_DECYZJI = 'Gdy operator obejrzy te miejsca i potwierdzi, że to jego kod, a nie usterki: to samo polecenie z `--zamknij`'

/**
 * Przywraca treść plików. Plik inny niż `przed` i `po` ktoś zmienił: wtedy niczego nie nadpisuje i oddaje listę do ręcznego
 * cofnięcia, a `recznie` (sesja cofnęła je sama) idzie dalej, o ile usterek już w nich nie ma. `zamknij` kończy sprawę decyzją operatora.
 * @param {string} plikKlucza @param {{ recznie?: boolean, zamknij?: boolean, teraz?: Date }} [o]
 * @returns {{ przywrocone: string[], czyste: boolean, doZacommitowania: string[], gdzieIndziej: Miejsce[], mutacje: ReturnType<typeof opis>, komunikat: string | null }}
 *   klucz zostaje otwarty, dopóki usterki są w commicie, na innej gałęzi albo w schowku (chyba że `zamknij`); `mutacje` mówi wtedy,
 *   jakich linii szukać
 */
export function cofnij(plikKlucza, { recznie = false, zamknij = false, teraz = new Date() } = {}) {
  const k = czytajKlucz(plikKlucza)
  if (k.cofniete) return { przywrocone: [], czyste: true, doZacommitowania: [], gdzieIndziej: [], mutacje: [], komunikat: null }
  // Usunięty worktree zabrał zmienione pliki ze sobą. Jego gałąź została w repo głównym i tam skrypt pracuje dalej.
  const jestDrzewo = existsSync(k.korzen)
  const drzewo = jestDrzewo ? k.korzen : k.repo
  /** @type {StanPliku[]} */
  const stan = k.pliki.map((p) => ({ ...p, teraz: existsSync(join(drzewo, p.plik)) ? readFileSync(join(drzewo, p.plik), 'utf8') : null }))
  const wGicie = () => ({
    wCommicie: zUsterkami(k, drzewo, ['HEAD']).flatMap((m) => m.pliki),
    gdzieIndziej: zUsterkami(k, drzewo, wersjePoPodlozeniu(k, drzewo, gitWynik(drzewo, ['branch', '--show-current']).trim())),
  })
  const reczne = jestDrzewo && !zamknij ? doRecznego(k, stan, recznie) : []
  if (reczne.length) {
    const { wCommicie, gdzieIndziej } = wGicie()
    const miejsca = opisMiejsc([...(wCommicie.length ? [{ gdzie: 'bieżący commit', pliki: wCommicie }] : []), ...gdzieIndziej])
    throw new Odmowa(`${recznie ? 'te usterki nadal są w plikach albo w pliku przeniesionym pod inną nazwę. Cofnij te linie (`po` → `przed`) i powtórz polecenie'
      : 'pliki zmieniły się po podłożeniu usterek, więc niczego nie nadpisuję. Cofnij te linie ręcznie (`po` → `przed`) i uruchom to samo polecenie z `--recznie`'}.${miejsca ? ` Usterki są też w: ${miejsca}.` : ''} ${PO_DECYZJI}`,
    { pliki: [...new Set(reczne.map((m) => m.plik))], mutacje: opis(reczne), doZacommitowania: wCommicie, gdzieIndziej })
  }
  const doPrzywrocenia = stan.filter((p) => p.teraz === p.po)
  for (const p of doPrzywrocenia) zapiszZrodlo(join(drzewo, p.plik), p.przed)
  if (jestDrzewo) {
    const nasze = ukrytePliki(drzewo).filter((p) => !k.ukryteWczesniej.includes(p))
    if (nasze.length) gitWynik(drzewo, ['update-index', '--no-skip-worktree', '--', ...nasze])
  }
  // Usterki w indeksie zabrałby następny commit, choć plik na dysku jest już dobry.
  const wIndeksieGita = zUsterkami(k, drzewo, ['']).flatMap((m) => m.pliki)
  if (wIndeksieGita.length) gitWynik(drzewo, ['reset', '-q', '--', ...wIndeksieGita])
  const { wCommicie, gdzieIndziej } = wGicie()
  const nietkniete = stan.filter(nasza).map((p) => p.plik)
  const inne = jestDrzewo && nietkniete.length ? zmienioneWGicie(drzewo, nietkniete).filter((p) => !wCommicie.includes(p)) : []
  const znalezione = wCommicie.length > 0 || gdzieIndziej.length > 0
  const otwarty = znalezione && !zamknij
  const komunikat = [
    znalezione && zamknij ? 'Zamknięte decyzją operatora, choć skrypt nadal widzi linie jak z usterek.' : '',
    wCommicie.length ? `Usterki były już w commicie. Przywróciłem pliki; cofnięcie czeka w drzewie jako zmiana do zacommitowania: ${wCommicie.join(', ')}.` : '',
    inne.length ? `Te pliki różnią się od ostatniego commita, choć mają treść sprzed podłożenia — sprawdź je w \`git diff\`: ${inne.join(', ')}.` : '',
    gdzieIndziej.length ? `Usterki są jeszcze w: ${opisMiejsc(gdzieIndziej)}. Na tej gałęzi, w drzewie, w którym jest otwarta, zamień linie z pola \`mutacje\` (\`po\` → \`przed\`) i zacommituj; wpis schowka najpierw zdejmij przez \`git stash pop\`.` : '',
    otwarty ? `Potem powtórz polecenie. ${PO_DECYZJI}.` : '',
  ].filter(Boolean).join(' ') || null
  if (!otwarty) zapiszKlucz(plikKlucza, { ...k, pliki: k.pliki.map(({ plik }) => ({ plik, przed: '', po: '' })), cofniete: teraz.toISOString() })
  return { przywrocone: doPrzywrocenia.map((p) => p.plik), czyste: !wCommicie.length && !inne.length, doZacommitowania: wCommicie, gdzieIndziej, mutacje: znalezione ? opis(k.mutacje) : [], komunikat }
}

/** @param {string | undefined} tekst @param {string} nazwa @param {Mutacja[]} mutacje @returns {Set<number>} */
function numery(tekst, nazwa, mutacje) {
  const wynik = new Set((tekst ?? '').split(',').map((x) => x.trim()).filter((x) => x && x !== BEZ_WYKRYTYCH).map(Number))
  const obcy = [...wynik].find((n) => !mutacje.some((m) => m.numer === n))
  if (obcy !== undefined) throw new BladArgumentow(`--${nazwa}: klucz nie ma usterki o numerze ${obcy}`)
  return wynik
}

/**
 * Dopisuje pomiar do magazynu telemetrii. Powtórzenie dla tego samego klucza zastępuje wcześniejszy wynik (rekord ma ten sam klucz).
 * @param {string} plikKlucza @param {{ wykryte: string, niepotwierdzone?: string, telemetria?: string, teraz?: Date }} o
 */
export function zapiszWynik(plikKlucza, { wykryte, niepotwierdzone, telemetria = KATALOG_KLUCZY, teraz = new Date() }) {
  const k = czytajKlucz(plikKlucza)
  if (k.cofniete) throw new Odmowa('usterki cofnięto przed zapisem wyniku (np. druga sesja tego repo), więc ocena mogła widzieć ekrany bez nich — powtórz pomiar')
  const [znalezione, niepewne] = [numery(wykryte, 'wykryte', k.mutacje), numery(niepotwierdzone, 'niepotwierdzone', k.mutacje)]
  const wObu = [...znalezione].find((n) => niepewne.has(n))
  if (wObu !== undefined) throw new BladArgumentow(`usterka ${wObu} jest w --wykryte i w --niepotwierdzone`)
  /** @param {Waga} waga @returns {Licznik} */
  const licznik = (waga) => {
    const podlozone = k.mutacje.filter((m) => m.waga === waga)
    return { podlozone: podlozone.length, potwierdzone: podlozone.filter((m) => !niepewne.has(m.numer)).length, wykryte: podlozone.filter((m) => znalezione.has(m.numer)).length }
  }
  const pomiar = {
    klucz: `${TYP_POMIARU}|${k.id}`, typ: TYP_POMIARU, ts: teraz.toISOString(), start: k.ts, projekt: basename(k.repo), repo: k.repo, zadanie: k.zadanie,
    krytyczne: licznik('krytyczna'), drobne: licznik('drobna'),
    pominiete: k.mutacje.filter((m) => !znalezione.has(m.numer) && !niepewne.has(m.numer)).map(({ numer, rodzaj, waga }) => ({ numer, rodzaj, waga })),
  }
  dopisz(join(telemetria, basename(PLIK_DANYCH)), [pomiar])
  return pomiar
}

/** @param {string} projekt @param {{ telemetria?: string }} [o] @returns {{ pomiary: number, rozstrzygajace: number }} */
export function stanPomiarow(projekt, { telemetria = KATALOG_KLUCZY } = {}) {
  const plik = join(telemetria, basename(PLIK_DANYCH))
  const repo = repoProjektu(projekt)
  // Magazyn ma dziesiątki MB rekordów agentów; parsujemy tylko linie pomiarów.
  const pomiary = existsSync(plik) ? readFileSync(plik, 'utf8').split('\n').filter((l) => l.includes(`"${TYP_POMIARU}"`)).map((l) => JSON.parse(l)) : []
  const ostatnie = new Map(pomiary.filter((p) => p.typ === TYP_POMIARU && p.repo === repo).map((p) => [p.klucz, p]))
  return { pomiary: ostatnie.size, rozstrzygajace: [...ostatnie.values()].filter((p) => p.krytyczne?.potwierdzone >= MIN_KRYTYCZNYCH_DO_WYNIKU).length }
}

/** @param {string | undefined} v @param {string} nazwa @returns {string} */
function wymagane(v, nazwa) {
  if (!v) throw new BladArgumentow(`brak --${nazwa}`)
  return v
}

/** @param {string[]} argumenty @returns {Record<string, unknown>} */
function polecenie(argumenty) {
  const [nazwa, ...reszta] = argumenty
  const { values: o } = parseArgs({ args: reszta, options: {
    projekt: { type: 'string' }, zadanie: { type: 'string' }, pliki: { type: 'string' }, ziarno: { type: 'string' }, klucz: { type: 'string' },
    recznie: { type: 'boolean' }, zamknij: { type: 'boolean' }, wykryte: { type: 'string' }, niepotwierdzone: { type: 'string' }, telemetria: { type: 'string' },
  } })
  const projekt = resolve(o.projekt ?? process.cwd())
  if (nazwa === 'podloz') {
    const zadanie = wymagane(o.zadanie, 'zadanie')
    if (!/^[\w.-]+$/.test(zadanie)) throw new BladArgumentow('zła nazwa --zadanie')
    return podloz(projekt, { zadanie, pliki: wymagane(o.pliki, 'pliki').split(',').map((p) => p.trim()).filter(Boolean), ziarno: o.ziarno, telemetria: o.telemetria })
  }
  if (nazwa === 'cofnij') return cofnij(wymagane(o.klucz, 'klucz'), { recznie: o.recznie, zamknij: o.zamknij })
  if (nazwa === 'wynik') return zapiszWynik(wymagane(o.klucz, 'klucz'), { wykryte: wymagane(o.wykryte, `wykryte (nic nie wykryto: --wykryte ${BEZ_WYKRYTYCH})`), niepotwierdzone: o.niepotwierdzone, telemetria: o.telemetria })
  if (nazwa === 'stan') return stanPomiarow(projekt, { telemetria: o.telemetria })
  throw new BladArgumentow(`nieznane polecenie „${nazwa ?? ''}”`)
}

// realpath i fileURLToPath: ścieżka ze spacją albo polskimi znakami jest w URL-u zakodowana (%20), /var → /private/var.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.stdout.write(`${JSON.stringify({ ok: true, ...polecenie(process.argv.slice(2)) })}\n`)
  } catch (blad) {
    const komunikat = blad instanceof Error ? blad.message : String(blad)
    if (blad instanceof Odmowa) {
      process.stdout.write(`${JSON.stringify({ ok: false, blad: komunikat, ...blad.dane })}\n`)
      process.exitCode = KOD_ODMOWY
    } else if (blad instanceof BladArgumentow || (blad instanceof TypeError && 'code' in blad && String(blad.code).startsWith('ERR_PARSE_ARGS'))) {
      process.stderr.write(`usterki: ${komunikat}\nUżycie: usterki.mjs podloz | cofnij | wynik | stan (opis w nagłówku skryptu)\n`)
      process.exitCode = KOD_ZLYCH_ARGUMENTOW
    } else {
      process.stdout.write(`${JSON.stringify({ ok: false, wyjatek: komunikat })}\n`)
      process.exitCode = KOD_WYJATKU
    }
  }
}
