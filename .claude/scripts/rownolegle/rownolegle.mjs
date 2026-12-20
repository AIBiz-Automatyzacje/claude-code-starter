#!/usr/bin/env node
// Rownolegle etapy (punkt 10, krok 1): CLI dla /dev-plan i /dev-koordynator.
//
// Uzycie (z glownego katalogu projektu albo z --projekt <katalog>):
//   rownolegle.mjs sprawdz <A> <B>                 czy dwa zadania moga isc naraz; A i B = nazwa zadania (plan z galezi
//                                                  feature/<zadanie>) albo sciezka planu docs/plans/*-plan.md
//   rownolegle.mjs przygotuj <zadanie> [--pelne] [--zapisz]
//                                                  kopia repo .claude/worktrees/<zadanie> na galezi feature/<zadanie> i pliki
//                                                  env (--pelne = takze .env.e2e: zadanie z migracjami albo [E2E]); bez
//                                                  --zapisz tylko sprawdzenie i plan krokow
//   rownolegle.mjs w-toku [<zadanie>]              zadania w toku (galaz feature/* z katalogiem zadania, bez archiwum na glownej),
//                                                  z pominieciem podanego; /dev-plan sprawdza z nimi nowe zadanie
//   rownolegle.mjs stan                            etap autopilota w kazdej kopii (z .autopilot-state.json)
//   rownolegle.mjs sprzataj <zadanie> [--zapisz]   usuwa kopie scalonego zadania; kopia z niezapisana praca zostaje
// Wynik: JSON w jednej linii na stdout. Kod wyjscia: 0 = ok (sprawdz: moga isc razem), 1 = do poprawy (po kolei, odmowa),
// 2 = zle argumenty, 3 = wyjatek skryptu (JSON z polem wyjatek).

import { parseArgs } from 'node:util'

import { wczytajPlan, wspolneCommity, zadaniaWToku } from './git.mjs'
import { maCi, przygotujKopie, sprzatnijKopie, ustawieniaRownoleglych } from './kopie.mjs'
import { werdyktPary } from './para.mjs'
import { stanKopii } from './stan.mjs'

const KOD_DO_POPRAWY = 1
const KOD_ZLYCH_ARGUMENTOW = 2
const KOD_WYJATKU = 3
const USTAWIENIA = /** @type {const} */ ({
  projekt: { type: 'string' }, pelne: { type: 'boolean' }, zapisz: { type: 'boolean' },
})

/** @param {string} komunikat @returns {never} */
function zleArgumenty(komunikat) {
  process.stderr.write(`rownolegle: ${komunikat}\nUzycie: rownolegle.mjs sprawdz <A> <B> | w-toku [<zadanie>] | przygotuj <zadanie> [--pelne] [--zapisz] | stan | sprzataj <zadanie> [--zapisz] [--projekt <katalog>]\n`)
  process.exit(KOD_ZLYCH_ARGUMENTOW)
}

/** @param {unknown} wynik @param {boolean} ok @returns {never} */
function zakoncz(wynik, ok) {
  process.stdout.write(`${JSON.stringify(wynik)}\n`)
  process.exit(ok ? 0 : KOD_DO_POPRAWY)
}

/** @param {string} projekt @param {string} a @param {string} b @returns {never} */
function sprawdz(projekt, a, b) {
  const pa = wczytajPlan(projekt, a)
  const pb = wczytajPlan(projekt, b)
  const bledy = ['blad' in pa ? pa.blad : null, 'blad' in pb ? pb.blad : null].filter((x) => x !== null)
  if ('blad' in pa || 'blad' in pb) zakoncz({ ok: false, razem: false, powody: bledy }, false)
  const { styki, uwagi } = ustawieniaRownoleglych(projekt)
  const problemy = [...pa.plan.problemy, ...pb.plan.problemy]
  const w = werdyktPary(pa, pb, { styki, ci: maCi(projekt), wspolneCommity: wspolneCommity(projekt, pa.zadanie, pb.zadanie) })
  zakoncz({ ok: w.razem, ...w, zrodla: [pa.zrodlo, pb.zrodlo], uwagi: [...uwagi, ...problemy.map((p) => `plan: ${p}`)] }, w.razem)
}

/**
 * @param {string[]} positionals
 * @param {{ projekt?: string, pelne?: boolean, zapisz?: boolean }} values
 */
function wykonaj(positionals, values) {
  const [polecenie, ...argumenty] = positionals
  const projekt = values.projekt ?? process.cwd()
  if (polecenie === 'sprawdz') {
    const [a, b] = argumenty
    if (!a || !b) zleArgumenty('sprawdz wymaga dwóch zadań')
    sprawdz(projekt, a, b)
  }
  if (polecenie === 'przygotuj') {
    const [zadanie] = argumenty
    if (!zadanie) zleArgumenty('przygotuj wymaga nazwy zadania')
    const w = przygotujKopie(projekt, zadanie, { pelne: values.pelne === true, zapisz: values.zapisz === true })
    zakoncz({ ...w, zapisane: values.zapisz === true && w.ok }, w.ok)
  }
  if (polecenie === 'w-toku') zakoncz({ ok: true, zadania: zadaniaWToku(projekt).filter((z) => z !== argumenty[0]) }, true)
  if (polecenie === 'stan') zakoncz({ ok: true, kopie: stanKopii(projekt), ...ustawieniaRownoleglych(projekt) }, true)
  if (polecenie === 'sprzataj') {
    const [zadanie] = argumenty
    if (!zadanie) zleArgumenty('sprzataj wymaga nazwy zadania')
    const w = sprzatnijKopie(projekt, zadanie, values.zapisz === true)
    zakoncz(w, w.ok)
  }
  zleArgumenty(polecenie ? `nieznane polecenie ${polecenie}` : 'brak polecenia')
}

const { values, positionals } = (() => {
  try {
    return parseArgs({ options: USTAWIENIA, allowPositionals: true })
  } catch (e) {
    return zleArgumenty(e instanceof Error ? e.message : String(e))
  }
})()
try {
  wykonaj(positionals, values)
} catch (e) {
  process.stdout.write(`${JSON.stringify({ ok: false, wyjatek: e instanceof Error ? e.message : String(e) })}\n`)
  process.exit(KOD_WYJATKU)
}
