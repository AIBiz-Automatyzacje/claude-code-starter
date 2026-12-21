// Testy akceptacyjne zatwierdzone przez operatora: manifest ze skrotami, odcisk planu, bramka i CLI.
//
// Uruchomienie: node --test .claude/scripts/bramki/__tests__/akceptacja.test.mjs

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { PLIK_MANIFESTU, bramkaAkceptacja, fazaZTresci, plikiDoUruchomienia, skrotTresci, wczytajManifest, zatwierdz } from '../akceptacja.mjs'

const CLI = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'akceptacja.mjs')
const PLAN = 'docs/plans/plan.md'
const STRAZNIK = 'tests/akceptacja/logowanie.test.mjs'
const FAZA_3 = 'tests/akceptacja/zamowienie.test.mjs'
// Atrapa runnera: kod 1, gdy ktorykolwiek z podanych plikow zawiera slowo PADA; liste plikow zapisuje do uruchomione.txt.
const RUNNER = "const fs = require('node:fs')\nconst pliki = process.argv.slice(2)\nfs.writeFileSync('uruchomione.txt', pliki.join(','))\nprocess.exit(pliki.some((p) => fs.readFileSync(p, 'utf8').includes('PADA')) ? 1 : 0)\n"
const KOMENDA = `"${process.execPath}" runner.cjs`
const PLIKI = {
  'runner.cjs': RUNNER,
  [PLAN]: '# Plan\n\n### Faza 1 — logowanie\n- [ ] Test: logowanie zwraca 200\n\n## Decyzje z realizacji\n',
  [STRAZNIK]: '// straznik: ma przechodzic zawsze\n',
  [FAZA_3]: '// akceptacja-faza: 3\n// PADA do fazy 3\n',
}

/** @param {(projekt: string) => void} cialo @param {Record<string, string>} [pliki] */
function wProjekcie(cialo, pliki = PLIKI) {
  const projekt = mkdtempSync(join(tmpdir(), 'akceptacja-'))
  try {
    mkdirSync(join(projekt, '.claude'), { recursive: true })
    for (const [sciezka, tresc] of Object.entries(pliki)) zapisz(projekt, sciezka, tresc)
    cialo(projekt)
  } finally {
    rmSync(projekt, { recursive: true, force: true })
  }
}

/** @param {string} projekt @param {string} sciezka @param {string} tresc */
function zapisz(projekt, sciezka, tresc) {
  mkdirSync(dirname(join(projekt, sciezka)), { recursive: true })
  writeFileSync(join(projekt, sciezka), tresc)
}

/** @param {string} projekt @returns {string} lista plikow, ktore dostal runner */
const uruchomione = (projekt) => (existsSync(join(projekt, 'uruchomione.txt')) ? readFileSync(join(projekt, 'uruchomione.txt'), 'utf8') : '')

test('skrót nie zależy od końca linii, a znacznik fazy liczy się tylko w pierwszych 10 liniach', () => {
  assert.equal(skrotTresci('a\r\nb\r\n'), skrotTresci('a\nb\n'))
  assert.notEqual(skrotTresci('a\nb\n'), skrotTresci('a\nc\n'))
  assert.equal(fazaZTresci('// akceptacja-faza: 4\n'), 4)
  assert.equal(fazaZTresci('// zwykły test\n'), null)
  assert.equal(fazaZTresci(`${'\n'.repeat(10)}// akceptacja-faza: 4\n`), null)
})

test('zatwierdzenie zapisuje manifest: pliki katalogu ze skrótem i fazą, plan z odciskiem, komenda', () => wProjekcie((projekt) => {
  const m = zatwierdz(projekt, { plan: PLAN, komenda: KOMENDA })
  assert.deepEqual(m.pliki.map((p) => [p.plik, p.faza]), [[STRAZNIK, null], [FAZA_3, 3]])
  assert.equal(m.pliki[0]?.sha256, skrotTresci(PLIKI[STRAZNIK]))
  assert.equal(m.plan?.plik, PLAN)
  assert.equal(m.komenda, KOMENDA)
  assert.deepEqual(wczytajManifest(projekt), m)
  assert.deepEqual(plikiDoUruchomienia(m, null), [STRAZNIK])
  assert.deepEqual(plikiDoUruchomienia(m, 2), [STRAZNIK])
  assert.deepEqual(plikiDoUruchomienia(m, 3), [STRAZNIK, FAZA_3])
}))

test('ponowne zatwierdzenie zachowuje plan i komendę, gdy operator ich nie poda', () => wProjekcie((projekt) => {
  zatwierdz(projekt, { plan: PLAN, komenda: KOMENDA })
  zapisz(projekt, STRAZNIK, '// straznik po poprawce operatora\n')
  const m = zatwierdz(projekt, {})
  assert.equal(m.plan?.plik, PLAN)
  assert.equal(m.komenda, KOMENDA)
  assert.equal(m.pliki[0]?.sha256, skrotTresci('// straznik po poprawce operatora\n'))
  assert.equal(bramkaAkceptacja(projekt, 1).status, 'ok')
}))

test('bramka: bez manifestu brak, nieczytelny manifest to porażka', () => wProjekcie((projekt) => {
  assert.equal(bramkaAkceptacja(projekt, 1).status, 'brak')
  zapisz(projekt, PLIK_MANIFESTU, '{ zepsuty')
  const w = bramkaAkceptacja(projekt, 1)
  assert.equal(w.status, 'porazka')
  assert.deepEqual(w.trafienia.map((t) => t.regula), ['akceptacja/manifest'])
}))

test('bramka uruchamia tylko testy, które mają już przechodzić: strażnik zawsze, test fazy 3 od fazy 3', () => wProjekcie((projekt) => {
  zatwierdz(projekt, { plan: PLAN, komenda: KOMENDA })
  const faza2 = bramkaAkceptacja(projekt, 2)
  assert.equal(faza2.status, 'ok')
  assert.equal(uruchomione(projekt), STRAZNIK)
  const faza3 = bramkaAkceptacja(projekt, 3)
  assert.equal(faza3.status, 'porazka')
  assert.deepEqual(faza3.trafienia.map((t) => t.regula), ['akceptacja/test'])
  assert.equal(uruchomione(projekt), `${STRAZNIK},${FAZA_3}`)
  const bezFazy = bramkaAkceptacja(projekt, null)
  assert.equal(bezFazy.status, 'ok', 'faza nieznana: tylko strażnicy')
}))

test('bramka: zmieniony albo usunięty test i zmieniona treść planu to porażka przed uruchomieniem testów', () => wProjekcie((projekt) => {
  zatwierdz(projekt, { plan: PLAN, komenda: KOMENDA })
  zapisz(projekt, STRAZNIK, '// straznik z oslabiona asercja\n')
  rmSync(join(projekt, FAZA_3))
  zapisz(projekt, PLAN, PLIKI[PLAN].replace('zwraca 200', 'zwraca cokolwiek'))
  const w = bramkaAkceptacja(projekt, 3)
  assert.equal(w.status, 'porazka')
  assert.deepEqual(w.trafienia.map((t) => [t.plik, t.regula]), [[STRAZNIK, 'akceptacja/zmieniony'], [FAZA_3, 'akceptacja/usuniety'], [PLAN, 'akceptacja/plan']])
  assert.equal(uruchomione(projekt), '', 'testy nie biegną na zmienionym zestawie')
}))

test('bramka: odhaczenie checkboxa i wpis w „Decyzje z realizacji” nie zmieniają odcisku planu', () => wProjekcie((projekt) => {
  zatwierdz(projekt, { plan: PLAN, komenda: KOMENDA })
  zapisz(projekt, PLAN, PLIKI[PLAN].replace('- [ ] Test', '- [x] Test').replace('## Decyzje z realizacji\n', '## Decyzje z realizacji\n- faza 1: limit 5 prób zamiast 3\n'))
  assert.equal(bramkaAkceptacja(projekt, 1).status, 'ok')
}))

test('manifest bez komendy: bramka sprawdza same skróty', () => wProjekcie((projekt) => {
  zatwierdz(projekt, { plan: PLAN })
  const w = bramkaAkceptacja(projekt, 3)
  assert.equal(w.status, 'ok')
  assert.match(w.powod ?? '', /bez komendy/)
  assert.equal(uruchomione(projekt), '')
}))

test('CLI: zatwierdz, sprawdz z kodem 1 przy porażce, status, zdejmij; pusty zestaw to złe argumenty', () => wProjekcie((projekt) => {
  /** @param {string[]} a */
  const cli = (a) => spawnSync(process.execPath, [CLI, ...a, '--projekt', projekt], { encoding: 'utf8' })
  const zatwierdzenie = cli(['zatwierdz', '--plan', PLAN, '--komenda', KOMENDA])
  assert.equal(zatwierdzenie.status, 0, zatwierdzenie.stderr)
  assert.deepEqual(JSON.parse(zatwierdzenie.stdout).pliki, [STRAZNIK, `${FAZA_3} (od fazy 3)`])
  assert.equal(cli(['sprawdz', '--faza', '2']).status, 0)
  const porazka = cli(['sprawdz', '--faza', '3'])
  assert.equal(porazka.status, 1)
  assert.equal(JSON.parse(porazka.stdout).akceptacja.status, 'porazka')
  assert.deepEqual(JSON.parse(cli(['status']).stdout).naruszenia, [])
  assert.equal(cli(['zdejmij']).status, 0)
  assert.equal(existsSync(join(projekt, PLIK_MANIFESTU)), false)
  assert.equal(JSON.parse(cli(['status']).stdout).zatwierdzono, null)
  assert.equal(cli(['sprawdz', '--faza', 'x']).status, 2)
  assert.equal(cli(['cokolwiek']).status, 2)
}))

test('CLI: zatwierdzenie bez testów i bez planu kończy się kodem 2', () => wProjekcie((projekt) => {
  const p = spawnSync(process.execPath, [CLI, 'zatwierdz', '--projekt', projekt], { encoding: 'utf8' })
  assert.equal(p.status, 2)
  assert.match(p.stderr, /nie ma czego zatwierdzac/)
}, {}))
