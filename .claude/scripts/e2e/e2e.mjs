#!/usr/bin/env node
// E2E (PLAN-POPRAWY P14): CLI srodowiska i ksiegowania scenariuszy [E2E] — jedno zrodlo dla autopilota, review, fixa,
// smoke'u operatora i sekcji Doctor skilla weryfikacji.
//
// Uzycie (z katalogu projektu albo z --projekt <katalog>):
//   e2e.mjs sprawdz [--zadanie <docs/active/zadanie>] potrzeby zadania + sprawdzenie .env.e2e bez startu serwera (Doctor);
//                                                     bez --zadanie srodowisko jest potrzebne zawsze (skill weryfikacji)
//   e2e.mjs start [--zadanie <docs/active/zadanie>]   to samo + start serwera aplikacji (bootstrap autopilota, Launch);
//                                                     repo bez aplikacji (projekt od zera) = odroczone, nie STOP (P17)
//   e2e.mjs restart --zadanie <dir> --faza N          serwer od nowa przed testerem fazy ze scenariuszami albo makietami (P17)
//   e2e.mjs advisors [--baza <sha>]                   lint bazy e2e (Supabase advisors) po wgraniu migracji fazy (db-sync, P17)
//   e2e.mjs stop [--zadanie <docs/active/zadanie>]    zatrzymuje serwer uruchomiony przez start (plik PID); z --zadanie jak zrzuty
//   e2e.mjs zrzuty --zadanie <docs/active/zadanie>    nieśledzone obrazy z korzenia repo -> katalog zadania (P22 A3)
//   e2e.mjs stan                                      czy serwer pipeline'u zyje + ogon jego logu (tester, gdy aplikacja milczy)
//   e2e.mjs suma                                      suma migracji przed wypchnieciem do bazy e2e
//   e2e.mjs scenariusze --zadanie <dir> --faza N      niezaznaczone scenariusze [E2E] fazy z flow i seedem oraz przeszkody (tester)
//   e2e.mjs przeszkoda --zadanie <dir> --faza N       przeszkoda srodowiska z obejsciem (JSON {problem, obejscie} z stdin) dla kolejnych faz
//   e2e.mjs przeszkody --zadanie <dir>                zapisane przeszkody zadania (naprawiacz, smoke operatora)
//   e2e.mjs ksieguj --zadanie <dir> --faza N [--brak-wpisu <przyczyna> --powod <tekst>] [--tylko-z-wpisem]
//                                                     przebiegi testera (JSON z stdin) -> linie [E2E] fazy w pliku zadan
//   e2e.mjs manual --zadanie <dir> --faza N --flow <id> --przyczyna <przyczyna> --powod <tekst>
//                                                     jeden flow na [Manual] (fix przy srodowisku niedostepnym w runie)
//   e2e.mjs lista-manual --zadanie <dir>              pozycje przeniesione w trakcie runu na [Manual] (smoke operatora)
//   e2e.mjs mapa --zadanie <dir>                      funkcje ze scenariuszy [E2E] planu zadania -> mapa funkcji skilla weryfikacji
//   e2e.mjs weryfikacja [--zapisz [--nadpisz]]        szkielet skilla weryfikacji projektu + mapa z planow zrobionych zadan
// Wynik: JSON w jednej linii na stdout. Kod wyjscia: 0 = ok, 1 = do poprawy (STOP, porazka sumy, flow bez linii),
// 2 = zle argumenty, 3 = wyjatek skryptu (JSON z polem wyjatek).

import { readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { parseArgs } from 'node:util'

import { bramkaMigrationsSum } from '../bramki/migrations-sum.mjs'
import { poZatrzymaniu } from './adapter.mjs'
import { advisorsE2e } from './advisors.mjs'
import { plikZadania } from '../dossier/zadanie.mjs'
import { zUkosnikami } from '../system/platforma.mjs'
import { rodzajPrzyczyny, zaksiegujFaze } from './ksiegowanie.mjs'
import { dopiszZadanie } from './mapa.mjs'
import { dopiszPrzeszkode, przeszkodyZadania } from './przeszkody.mjs'
import { doOdegrania, listaManual } from './scenariusze.mjs'
import { stanSerwera, zatrzymajSerwer } from './serwer.mjs'
import { envE2e, konfiguracja } from './srodowisko.mjs'
import { przeniesZrzutyZKorzenia } from './zrzuty.mjs'
import { restartFazy, startE2e } from './start.mjs'
import { generujSkill } from './szkielet.mjs'

const KOD_DO_POPRAWY = 1
const KOD_ZLYCH_ARGUMENTOW = 2
const KOD_WYJATKU = 3
const USTAWIENIA = /** @type {const} */ ({
  projekt: { type: 'string' }, zadanie: { type: 'string' }, faza: { type: 'string' }, flow: { type: 'string' },
  przyczyna: { type: 'string' }, powod: { type: 'string' }, 'brak-wpisu': { type: 'string' }, 'tylko-z-wpisem': { type: 'boolean' },
  zapisz: { type: 'boolean' }, nadpisz: { type: 'boolean' }, baza: { type: 'string' },
})

/** @param {string} komunikat @returns {never} */
function zleArgumenty(komunikat) {
  process.stderr.write(`e2e: ${komunikat}\nUzycie: e2e.mjs sprawdz|start [--zadanie <dir>] | restart --zadanie <dir> --faza N | advisors [--baza <sha>] | stop | stan | suma | scenariusze --zadanie <dir> --faza N | przeszkoda --zadanie <dir> --faza N | przeszkody --zadanie <dir> | ksieguj --zadanie <dir> --faza N [--brak-wpisu <przyczyna> --powod <tekst>] [--tylko-z-wpisem] | manual --zadanie <dir> --faza N --flow <id> --przyczyna <p> --powod <tekst> | lista-manual --zadanie <dir> | mapa --zadanie <dir> | weryfikacja [--zapisz [--nadpisz]] [--projekt <katalog>]\n`)
  process.exit(KOD_ZLYCH_ARGUMENTOW)
}

/** @param {unknown} wynik @param {boolean} ok @returns {never} */
function zakoncz(wynik, ok) {
  process.stdout.write(`${JSON.stringify(wynik)}\n`)
  process.exit(ok ? 0 : KOD_DO_POPRAWY)
}

/** @param {string} projekt @param {string} zadanie @returns {string} katalog zadania wzgledem projektu */
const wzgledem = (projekt, zadanie) => zUkosnikami(isAbsolute(zadanie) ? relative(projekt, zadanie) : zadanie)

/** @param {{ przeniesione: string[], blad: string | null }} z @returns {string} */
const opisZrzutow = (z) => z.blad ?? (z.przeniesione.length ? `zrzuty z korzenia repo przeniesione do katalogu zadania: ${z.przeniesione.join(', ')}` : '')

/** @param {string} projekt @param {string | undefined} zadanie @returns {string} katalog zadania wzgledem projektu */
function sciezkaZadania(projekt, zadanie) {
  if (!zadanie) zleArgumenty('brak --zadanie <docs/active/zadanie>')
  return wzgledem(projekt, zadanie)
}

/** @param {string | undefined} faza @returns {number} */
function numerFazy(faza) {
  const n = Number(faza)
  if (!Number.isInteger(n) || n < 1) zleArgumenty(`--faza musi byc numerem fazy (jest: ${faza ?? 'brak'})`)
  return n
}

/** @param {string} projekt @param {string} sciezka @returns {{ plik: string, tresc: string }} */
function zadania(projekt, sciezka) {
  const plik = plikZadania(join(projekt, sciezka), '-zadania.md')
  if (!plik) zleArgumenty(`brak pliku *-zadania.md w ${sciezka}`)
  return { plik: join(projekt, sciezka, plik.nazwa), tresc: plik.tresc }
}

/** @param {import('./ksiegowanie.mjs').Zmiany} z */
const liczniki = (z) => ({ odznaczone: z.pass.length, fail: z.fail.length, skip: z.skip.length, manual: z.manual.length, bezWpisu: z.bezWpisu.length })

/** @param {string} projekt @param {string} plik @param {string} tekst @param {import('./ksiegowanie.mjs').Zmiany} zmiany */
function zapiszKsiegowanie(projekt, plik, tekst, zmiany) {
  writeFileSync(plik, tekst)
  return { plik: zUkosnikami(relative(projekt, plik)), ...liczniki(zmiany), manualPozycje: zmiany.manual.map(({ flow, przyczyna, powod }) => ({ flow, przyczyna, powod })) }
}

/** @param {string} polecenie @param {ReturnType<typeof parseArgs<{ options: typeof USTAWIENIA, allowPositionals: true }>>['values']} o @param {string} projekt */
async function wykonaj(polecenie, o, projekt) {
  if (polecenie === 'sprawdz' || polecenie === 'start') {
    const w = await startE2e(projekt, o.zadanie ? wzgledem(projekt, o.zadanie) : null, { uruchom: polecenie === 'start' })
    zakoncz(w, w.status === 'pominieto' || w.status === 'gotowe' || w.status === 'odroczone')
  }
  if (polecenie === 'advisors') {
    const w = await advisorsE2e(projekt, { baza: o.baza })
    zakoncz(w, w.status !== 'porazka' && w.status !== 'blad')
  }
  if (polecenie === 'stop') {
    const serwer = await zatrzymajSerwer(konfiguracja(projekt, envE2e(projekt) ?? {}))
    const w = { ...serwer, detal: [serwer.detal, poZatrzymaniu(projekt).detal].filter(Boolean).join('; ') }
    if (!o.zadanie) zakoncz(w, true)
    const z = przeniesZrzutyZKorzenia(projekt, o.zadanie)
    zakoncz({ ...w, zrzutyPrzeniesione: z.przeniesione, detal: [w.detal, opisZrzutow(z)].filter(Boolean).join('; ') }, true)
  }
  if (polecenie === 'zrzuty') {
    const z = przeniesZrzutyZKorzenia(projekt, sciezkaZadania(projekt, o.zadanie))
    zakoncz({ zrzutyPrzeniesione: z.przeniesione, blad: z.blad, detal: opisZrzutow(z) }, !z.blad)
  }
  if (polecenie === 'stan') zakoncz(stanSerwera(konfiguracja(projekt, envE2e(projekt) ?? {})), true)
  if (polecenie === 'weryfikacja') {
    const w = generujSkill(projekt, { zapisz: !!o.zapisz, nadpisz: !!o.nadpisz })
    zakoncz(w, !('odmowa' in w))
  }
  if (polecenie === 'suma') {
    const w = bramkaMigrationsSum(projekt)
    zakoncz(w, w.status !== 'porazka')
  }
  const sciezka = sciezkaZadania(projekt, o.zadanie)
  if (polecenie === 'mapa') {
    const w = dopiszZadanie(projekt, sciezka)
    zakoncz(w, !('blad' in w))
  }
  if (polecenie === 'przeszkody') zakoncz({ przeszkody: przeszkodyZadania(join(projekt, sciezka)) }, true)
  const { plik, tresc } = zadania(projekt, sciezka)
  if (polecenie === 'lista-manual') zakoncz({ pozycje: listaManual(tresc) }, true)
  const faza = numerFazy(o.faza)
  if (polecenie === 'restart') {
    const w = await restartFazy(projekt, sciezka, faza)
    zakoncz(w, w.status !== 'niepowodzenie')
  }
  if (polecenie === 'scenariusze') zakoncz({ faza, scenariusze: doOdegrania(tresc, faza), przeszkody: przeszkodyZadania(join(projekt, sciezka)) }, true)
  if (polecenie === 'przeszkoda') {
    const wejscie = readFileSync(0, 'utf8')
    const wpis = wejscie.trim() ? JSON.parse(wejscie) : null
    const przeszkody = wpis && typeof wpis === 'object' ? dopiszPrzeszkode(join(projekt, sciezka), faza, wpis, envE2e(projekt) ?? {}) : null
    if (!przeszkody) zleArgumenty('przeszkoda: na stdin obiekt JSON z niepustymi polami problem i obejscie')
    zakoncz({ przeszkody }, true)
  }
  if (polecenie === 'ksieguj') {
    const wejscie = readFileSync(0, 'utf8')
    // Puste stdin = zgubiony heredoc, nie „zero przebiegow”: bez tego kazda linia dostalaby SKIP „brak wpisu testera”.
    if (!wejscie.trim()) zleArgumenty('ksieguj: puste stdin — przebiegi testera (tablica JSON) ida heredociem')
    const przebiegi = JSON.parse(wejscie)
    if (!Array.isArray(przebiegi)) zleArgumenty('stdin: oczekiwana tablica przebiegow JSON')
    if (o['brak-wpisu'] && rodzajPrzyczyny(o['brak-wpisu']) !== 'manual') zleArgumenty(`--brak-wpisu ${o['brak-wpisu']} nie jest przyczyna recznego sprawdzenia`)
    const brakWpisu = o['brak-wpisu'] ? { przyczyna: o['brak-wpisu'], powod: o.powod ?? '' } : undefined
    const { tekst, zmiany } = zaksiegujFaze(tresc, faza, przebiegi, { brakWpisu, tylkoZWpisem: !!o['tylko-z-wpisem'] })
    zakoncz(zapiszKsiegowanie(projekt, plik, tekst, zmiany), true)
  }
  if (polecenie === 'manual') {
    if (!o.flow || !o.przyczyna || rodzajPrzyczyny(o.przyczyna) !== 'manual') zleArgumenty('manual wymaga --flow i --przyczyna z: srodowisko, limit-zewnetrzny, harness, tester-padl')
    const wpis = { flow: o.flow, checkbox: o.flow, wynik: 'SKIP', przyczyna: o.przyczyna, dowod: o.powod ?? '' }
    const { tekst, zmiany } = zaksiegujFaze(tresc, faza, [wpis], { tylkoZWpisem: true })
    if (!zmiany.manual.length) zakoncz({ blad: `faza ${faza} nie ma niezaznaczonej linii [E2E] z flow ${o.flow}` }, false)
    zakoncz(zapiszKsiegowanie(projekt, plik, tekst, zmiany), true)
  }
  zleArgumenty(`nieznane polecenie: ${polecenie}`)
}

const { values: o, positionals } = (() => {
  try {
    return parseArgs({ options: USTAWIENIA, allowPositionals: true })
  } catch (blad) {
    return zleArgumenty(blad instanceof Error ? blad.message : String(blad))
  }
})()
const projekt = o.projekt ?? process.cwd()
try {
  await wykonaj(positionals[0] ?? '', o, projekt)
} catch (blad) {
  process.stdout.write(`${JSON.stringify({ wyjatek: blad instanceof Error ? blad.message : String(blad) })}\n`)
  process.exit(KOD_WYJATKU)
}
