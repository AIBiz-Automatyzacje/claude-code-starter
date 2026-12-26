// Porzadki na koncu zadania: lista pozycji, punkt powrotu i cofanie na prawdziwym repo git.
//
// Uruchomienie:  node --test .claude/scripts/porzadki/__tests__/porzadki.test.mjs
//
// DLACZEGO: to jedyny krok autopilota, w ktorym agent sam usuwa kod na koncu zadania. Blad w tym skrypcie to skasowany kod
// potrzebny aplikacji albo cofniety commit operatora, wiec testy pilnuja przede wszystkim tego, czego skrypt nie rusza.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { commit, git, noweRepo, usun, zapisz } from '../../bramki/__tests__/repo-testowe.mjs'
import { LIMIT_POZYCJI, uwagiZListy } from '../kandydaci.mjs'

const SKRYPT = resolve(dirname(fileURLToPath(import.meta.url)), '../porzadki.mjs')
const ZADANIE = 'docs/active/faktury'
const TEMAT = 'refactor(faktury): porzadki'

/** Tresc funkcji ponad progiem bramki kopie. @param {string} nazwa */
const funkcja = (nazwa) => `export function ${nazwa}(wiersze) {\n  const suma = wiersze.reduce((s, w) => s + w.kwota * w.ilosc, 0)\n  return Math.round(suma * 100) / 100\n}\n`

/** @param {string} repo @param {string[]} argumenty */
function uruchom(repo, argumenty) {
  const p = spawnSync(process.execPath, [SKRYPT, ...argumenty], { cwd: repo, encoding: 'utf8' })
  return { kod: p.status, stdout: p.stdout, stderr: p.stderr }
}
/** @param {string} repo @param {string} polecenie @param {string[]} [reszta] @returns {any} */
function skrypt(repo, polecenie, reszta = []) {
  const p = uruchom(repo, [polecenie, '--zadanie', ZADANIE, ...reszta])
  assert.equal(p.stdout.trim().split('\n').length, 1, `jedna linia JSON: ${p.stdout}${p.stderr}`)
  return JSON.parse(p.stdout)
}
/** Wynik skryptu podaje 12 znakow. @param {string} sha */
const skrot = (sha) => sha.slice(0, 12)
/** @param {{ sha: string }[]} commity */
const hashe = (commity) => commity.map((c) => c.sha)
/** @param {string} repo @returns {string} */
const lista = (repo) => uruchom(repo, ['lista', '--zadanie', ZADANIE]).stdout

/** @param {import('node:test').TestContext} t @param {Record<string, string>} przed @param {Record<string, string>} wZadaniu */
function projekt(t, przed, wZadaniu) {
  const repo = noweRepo()
  t.after(() => usun(repo))
  zapisz(repo, { 'package.json': '{"name":"p"}\n', ...przed })
  const baza = commit(repo, 'przed zadaniem')
  zapisz(repo, { ...wZadaniu, [`${ZADANIE}/.autopilot-state.json`]: JSON.stringify({ fazy: [{ numer: 2, baza: 'fffffff' }, { numer: 1, baza }] }) })
  const head = commit(repo, 'feat(faktury): faza 1')
  return { repo, baza, head }
}
/** Knip z podanym raportem. @param {string} repo @param {unknown} raport */
function knip(repo, raport) {
  const bin = join(repo, 'node_modules', '.bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(repo, 'knip.json'), '{}')
  writeFileSync(join(repo, '.gitignore'), 'node_modules\n')
  writeFileSync(join(bin, 'raport.json'), JSON.stringify(raport))
  writeFileSync(join(bin, 'knip'), `#!/bin/sh\ncat "${join(bin, 'raport.json')}"\n`)
  chmodSync(join(bin, 'knip'), 0o755)
}

test('pozycja jest tylko kod dolozony przez zadanie: martwy eksport, plik i kopia; kod sprzed zadania i zaleznosci odpadaja', (t) => {
  const { repo } = projekt(t,
    { 'src/stare.ts': `export const dawny = 1\n${funkcja('sumaStara')}`, 'src/kopia1.ts': 'export const z = 1\n' },
    { 'src/stare.ts': `export const dawny = 1\n${funkcja('sumaStara')}export const nowy = 2\n`, 'src/nowe.ts': funkcja('sumaNowa'), 'src/porzucony.ts': 'export const x = 1\n',
      [`${ZADANIE}/known-issues.md`]: '## P3 faza 1\n- 🟡 [P3/code-quality] src/stare.ts:6 — martwy eksport `nowy`\n' })
  knip(repo, { issues: [
    { file: 'src/stare.ts', exports: [{ name: 'dawny', line: 1 }, { name: 'nowy', line: 6 }] },
    { file: 'src/porzucony.ts', files: [{ name: 'src/porzucony.ts' }] },
    { file: 'package.json', dependencies: [{ name: 'lodash', line: 1 }] },
  ] })
  const w = skrypt(repo, 'kandydaci')
  assert.deepEqual([w.status, w.pozycje, w.knip, w.commity], ['nowe', 3, 'ok', []])
  const tekst = lista(repo)
  assert.match(tekst, /\[martwy-kod\] src\/stare\.ts:6\n.*nowy; recenzent: src\/stare\.ts:6 — martwy eksport/, 'uwaga o tej samej linii nie jest druga pozycja')
  assert.match(tekst, /\[martwy-kod\] src\/porzucony\.ts\n/)
  assert.match(tekst, /\[kopia\] .*\n.*sumaNowa \(src\/nowe\.ts:1, z tego zadania\), sumaStara \(src\/stare\.ts:2, sprzed zadania\)/)
  assert.doesNotMatch(tekst, /dawny|lodash/)
})

test('migracje, pliki zatwierdzone przez operatora i pliki z niezacommitowana zmiana nie sa pozycjami', (t) => {
  // Kazda para to osobna kopia, wiec kazde wykluczenie musi zadzialac samo; para `wolna` jest kontrola, ze skrypt w ogole cos zglasza.
  const para = (/** @type {string} */ pole) => `export function f(w) {\n  const x = w.map((k) => k.${pole} * 2)\n  return x.filter((k) => k > 10).join(', ')\n}\n`
  const { repo } = projekt(t, { 'src/a.ts': 'export const a = 1\n' }, {
    'src/wolna1.ts': para('wolna'), 'src/wolna2.ts': para('wolna'),
    'src/w-toku.ts': para('toku'), 'src/w-toku2.ts': para('toku'),
    'tests/akceptacja/x.test.ts': para('zgoda'), 'tests/x2.test.ts': para('zgoda'),
    '.claude/akceptacja.json': JSON.stringify({ wersja: 1, pliki: [{ plik: 'tests/akceptacja/x.test.ts', sha256: 'x', faza: 1 }] }),
    [`${ZADANIE}/known-issues.md`]: '## P3 faza 1\n- 🟡 [P3/code-quality] supabase/migrations/1_a.sql:1 — duplikat indeksu\n',
    'supabase/migrations/1_a.sql': 'select 1;\n',
  })
  zapisz(repo, { 'src/w-toku.ts': `${para('toku')}// w toku\n` })
  assert.equal(skrypt(repo, 'kandydaci').pozycje, 1)
  assert.match(lista(repo), /1\. \[kopia\] src\/wolna1\.ts:1, src\/wolna2\.ts:1/)
})

test('uwagi review: tylko kopie i martwy kod z osi jakosci kodu, w plikach zadania, spoza decyzji i zamknietych', () => {
  const zmiany = { pliki: ['src/a.ts', 'api/b.py'], dodaneLinie: {}, diffU0: '' }
  const tresc = [
    '# Znane problemy', '', '## Decyzje operatora', '- [P3/code-quality] src/a.ts:1 — duplikat w decyzjach', '',
    '## P3 faza 1',
    '- 🟡 [P3/code-quality] src/a.ts:12 — kopiowanie do schowka zdublowane z b.ts',
    '- 🟡 [P3/code-quality] `api/b.py:7-9` — funkcja nieużywana',
    '- 🟡 [P3] src/a.ts — martwy parametr',
    '- 🟡 [P3/code-quality] src/a.ts:20 — kopiowanie do schowka bez komunikatu bledu',
    '- 🟡 [P3/test-coverage] src/a.ts:12 — powtórzony test',
    '- 🟡 [P3/code-quality] src/obcy.ts:12 — duplikat',
    '- 🟡 [P3/code-quality] src/a.ts:30 — ten sam błąd, kopia (kod sprzed zadania)',
    '- 🔴 [P1] src/a.ts:12 — duplikat', '',
    '## Zamknięte', '- 🟡 [P3/code-quality] src/a.ts:40 — duplikat zamkniety',
  ].join('\n')
  assert.deepEqual(uwagiZListy(tresc, zmiany).map((u) => u.miejsca[0]), ['src/a.ts:12', 'api/b.py:7', 'src/a.ts'])
})

test('limit: pewny martwy kod przed kopiami w testach, reszta policzona poza limitem', (t) => {
  /** @type {Record<string, string>} */
  const pliki = { 'src/m.ts': 'export const m = 1\n' }
  for (let i = 0; i < LIMIT_POZYCJI + 1; i++) {
    const tresc = `export function f${i}(a) {\n  const x = a.map((w) => w.p${i} + ${i})\n  return x.filter((w) => w > ${i}).join('-${i}')\n}\n`
    pliki[`src/${i}a.test.ts`] = tresc
    pliki[`src/${i}b.test.ts`] = tresc
  }
  const { repo } = projekt(t, {}, pliki)
  knip(repo, { issues: [{ file: 'src/m.ts', exports: [{ name: 'm', line: 1 }] }] })
  const w = skrypt(repo, 'kandydaci')
  assert.deepEqual([w.pozycje, w.pozaLimitem], [LIMIT_POZYCJI, 2])
  assert.match(lista(repo), /\n1\. \[martwy-kod\] src\/m\.ts:1/)
})

/** Repo po porzadkach: dwa commity porzadkow i commit operatora miedzy nimi. @param {import('node:test').TestContext} t */
function poPorzadkach(t) {
  const p = projekt(t, {}, { 'src/a.ts': 'a\n', 'src/b.ts': 'b\n', 'src/c.ts': 'c\n', 'src/w-toku.ts': 'stare\n' })
  zapisz(p.repo, { 'src/w-toku.ts': 'praca operatora\n' })
  skrypt(p.repo, 'kandydaci')
  git(p.repo, ['stash', '-q'])
  zapisz(p.repo, { 'src/a.ts': 'a posprzatane\n' })
  const pierwszy = commit(p.repo, `${TEMAT} — pozycja 1`)
  zapisz(p.repo, { 'src/c.ts': 'zmiana operatora\n' })
  const operatora = commit(p.repo, 'fix: poprawka reczna')
  rmSync(join(p.repo, 'src/b.ts'))
  const drugi = commit(p.repo, `${TEMAT} — pozycja 2`)
  git(p.repo, ['stash', 'pop', '-q'])
  return { ...p, pierwszy, operatora, drugi }
}
/** @param {string} repo @param {string} plik */
const tresc = (repo, plik) => readFileSync(join(repo, plik), 'utf8')

test('domknij zostawia tylko commity zatwierdzone; commit operatora i jego niezacommitowana zmiana sa nietkniete', (t) => {
  const { repo, pierwszy, operatora, drugi } = poPorzadkach(t)
  const w = skrypt(repo, 'domknij', ['--zostaw', pierwszy.slice(0, 9)])
  assert.deepEqual([w.status, hashe(w.commity), hashe(w.cofniete)], ['ok', [skrot(pierwszy)], [skrot(drugi)]])
  assert.deepEqual(hashe(w.obce), [skrot(operatora)], 'commit bez tematu porzadkow jest zgloszony, nie cofniety')
  assert.deepEqual(w.linie, { dodane: 1, usuniete: 1 })
  assert.deepEqual([tresc(repo, 'src/a.ts'), tresc(repo, 'src/b.ts'), tresc(repo, 'src/c.ts'), tresc(repo, 'src/w-toku.ts')], ['a posprzatane\n', 'b\n', 'zmiana operatora\n', 'praca operatora\n'])
  assert.match(git(repo, ['log', '-1', '--format=%B']), /^revert\(faktury\): cofniecie porzadkow[\s\S]*\nSprawdzono: nie \(/)
})

test('domknij bez --zostaw cofa wszystko, takze po wczesniejszej kontroli (walidacja koncowa padla)', (t) => {
  const { repo, pierwszy, drugi } = poPorzadkach(t)
  skrypt(repo, 'domknij', ['--zostaw', `${pierwszy},${drugi}`])
  assert.equal(existsSync(join(repo, 'src/b.ts')), false)
  // Naprawa w walidacji koncowej ma podobny temat, ale nie jest commitem porzadkow po kontroli.
  zapisz(repo, { 'src/c.ts': 'po walidacji\n' })
  git(repo, ['commit', '-qm', `${TEMAT} podobny temat`, 'src/c.ts'])
  const w = skrypt(repo, 'domknij', ['--powod', 'walidacja koncowa padla'])
  assert.deepEqual([w.commity, w.cofniete.length], [[], 2])
  assert.deepEqual([tresc(repo, 'src/a.ts'), tresc(repo, 'src/b.ts'), tresc(repo, 'src/c.ts')], ['a\n', 'b\n', 'po walidacji\n'])
})

test('cofany i zostajacy commit na tych samych liniach: cofa oba; konflikt z pozniejszym kodem zostawia repo bez zmian i mowi o tym', (t) => {
  const { repo } = projekt(t, {}, { 'src/a.ts': 'raz\n' })
  skrypt(repo, 'kandydaci')
  zapisz(repo, { 'src/a.ts': 'dwa\n' })
  commit(repo, `${TEMAT} — pozycja 1`)
  zapisz(repo, { 'src/a.ts': 'trzy\n' })
  const drugi = commit(repo, `${TEMAT} — pozycja 2`)
  const punkt = git(repo, ['rev-parse', '--git-path', 'porzadki-faktury.json'])
  const zapisany = tresc(repo, punkt)
  assert.deepEqual([skrypt(repo, 'domknij', ['--zostaw', drugi]).cofniete.length, tresc(repo, 'src/a.ts')], [2, 'raz\n'])

  git(repo, ['reset', '-q', '--hard', drugi])
  writeFileSync(join(repo, punkt), zapisany)
  zapisz(repo, { 'src/a.ts': 'cztery\n' })
  const pozniejszy = commit(repo, 'fix: ta sama linia')
  zapisz(repo, { [`${ZADANIE}/known-issues.md`]: 'notatka w toku\n' })
  const w = skrypt(repo, 'domknij')
  assert.deepEqual([w.status, w.commity.length, w.niecofniete.length, git(repo, ['rev-parse', 'HEAD'])], ['konflikt', 2, 2, pozniejszy])
  assert.equal(skrypt(repo, 'kandydaci').niecofniete.length, 2, 'wznowiony run nie pokaze ich jako zrobionych')
  assert.deepEqual([tresc(repo, 'src/a.ts'), tresc(repo, `${ZADANIE}/known-issues.md`)], ['cztery\n', 'notatka w toku\n'])
  assert.equal(git(repo, ['status', '--porcelain']), `?? ${ZADANIE}/known-issues.md`)
})

test('niezacommitowana reszta po agencie wraca do HEAD, a jej kopia zostaje w katalogu gita; docs/ bez zmian', (t) => {
  const { repo } = projekt(t, {}, { 'src/a.ts': 'a\n', 'src/usuniety.ts': 'u\n' })
  skrypt(repo, 'kandydaci')
  zapisz(repo, { 'src/a.ts': 'w polowie\n', 'src/wspolne/nowy.ts': 'nowy\n', [`${ZADANIE}/notatka.md`]: 'n\n' })
  rmSync(join(repo, 'src/usuniety.ts'))
  git(repo, ['add', 'src/wspolne/nowy.ts'])
  const { kopie } = skrypt(repo, 'domknij')
  assert.equal(kopie.length, 1)
  assert.deepEqual([tresc(kopie[0], 'src/a.ts'), tresc(kopie[0], 'src/wspolne/nowy.ts')], ['w polowie\n', 'nowy\n'])
  assert.deepEqual(skrypt(repo, 'domknij').kopie, kopie, 'powtorka po zgubionej odpowiedzi dalej podaje, gdzie jest kopia')
  assert.deepEqual([tresc(repo, 'src/a.ts'), tresc(repo, 'src/usuniety.ts'), existsSync(join(repo, 'src/wspolne/nowy.ts'))], ['a\n', 'u\n', false])
  assert.equal(git(repo, ['status', '--porcelain']), `?? ${ZADANIE}/notatka.md`)
})

test('wznowienie: przerwane porzadki czekaja na kontrole, ocenione sie nie powtarzaja, --od-nowa zaczyna jeszcze raz', (t) => {
  const { repo } = projekt(t, {}, { 'src/a.ts': 'a\n' })
  assert.equal(skrypt(repo, 'kandydaci').status, 'nowe')
  assert.equal(skrypt(repo, 'kandydaci').status, 'nowe', 'agent nie zdazyl nic zacommitowac: pozycje liczone od nowa')
  zapisz(repo, { 'src/a.ts': 'b\n' })
  const sha = commit(repo, `${TEMAT} — pozycja 1`)
  const przerwane = skrypt(repo, 'kandydaci')
  assert.deepEqual([przerwane.status, przerwane.ocenione, przerwane.commity[0].sha], ['wznowione', false, skrot(sha)])
  skrypt(repo, 'domknij')
  const ocenione = skrypt(repo, 'kandydaci')
  assert.deepEqual([ocenione.status, ocenione.ocenione, ocenione.commity], ['wznowione', true, []])
  skrypt(repo, 'domknij', ['--od-nowa'])
  assert.equal(skrypt(repo, 'kandydaci').status, 'nowe')
})

test('temat z polskimi znakami albo z przedrostkiem z hooka tez jest commitem porzadkow', (t) => {
  const { repo } = projekt(t, {}, { 'src/a.ts': 'a\n' })
  skrypt(repo, 'kandydaci')
  zapisz(repo, { 'src/a.ts': 'b\n' })
  commit(repo, 'refactor(faktury): porządki — pozycja 1')
  zapisz(repo, { 'src/a.ts': 'c\n' })
  commit(repo, `[ABC-1] ${TEMAT} — pozycja 2`)
  const w = skrypt(repo, 'domknij')
  assert.deepEqual([w.cofniete.length, w.obce, tresc(repo, 'src/a.ts')], [2, [], 'a\n'])
})

test('hook commita, ktory zmienia pliki i odrzuca cofniecie: repo wraca do stanu sprzed proby', (t) => {
  const { repo } = projekt(t, {}, { 'src/a.ts': 'a\n', 'src/b.ts': 'b\n' })
  skrypt(repo, 'kandydaci')
  zapisz(repo, { 'src/a.ts': 'a po\n' })
  rmSync(join(repo, 'src/b.ts'))
  const sha = commit(repo, `${TEMAT} — pozycja 1`)
  const hook = join(repo, '.git/hooks/pre-commit')
  mkdirSync(dirname(hook), { recursive: true })
  writeFileSync(hook, '#!/bin/sh\necho "// format" >> src/a.ts\necho "// format" >> src/b.ts\necho odrzucone >&2\nexit 1\n')
  chmodSync(hook, 0o755)
  const w = skrypt(repo, 'domknij')
  assert.deepEqual([w.status, hashe(w.niecofniete), git(repo, ['rev-parse', 'HEAD'])], ['konflikt', [skrot(sha)], sha])
  assert.match(w.powod, /odrzucone/)
  assert.deepEqual([tresc(repo, 'src/a.ts'), git(repo, ['status', '--porcelain'])], ['a po\n', ''])
})

test('punkt przepadl (swiezy klon): niesprawdzone commity porzadkow i tak czekaja na kontrole, a cofniete nie wracaja', (t) => {
  const { repo, pierwszy, drugi } = poPorzadkach(t)
  const plik = join(repo, git(repo, ['rev-parse', '--git-path', 'porzadki-faktury.json']))
  rmSync(plik)
  const w = skrypt(repo, 'kandydaci')
  assert.deepEqual([w.status, w.ocenione, hashe(w.commity)], ['wznowione', false, [skrot(drugi), skrot(pierwszy)]])
  skrypt(repo, 'domknij')
  rmSync(plik)
  assert.equal(skrypt(repo, 'kandydaci').status, 'nowe')
})

test('po wciagnieciu main w trakcie zadania cudzy kod nie jest pozycja', (t) => {
  const { repo, baza } = projekt(t, {}, { 'src/a.ts': funkcja('sumaA') })
  git(repo, ['branch', '-M', 'zadanie'])
  git(repo, ['switch', '-qc', 'main', baza])
  zapisz(repo, { 'src/obcy1.ts': funkcja('obca').replaceAll('kwota', 'cudza'), 'src/obcy2.ts': funkcja('obca').replaceAll('kwota', 'cudza') })
  commit(repo, 'feat: cudza praca')
  git(repo, ['switch', '-q', 'zadanie'])
  zapisz(repo, { 'src/b.ts': funkcja('sumaB') })
  commit(repo, 'feat(faktury): faza 2')
  git(repo, ['merge', '-q', '--no-edit', 'main'])
  assert.equal(skrypt(repo, 'kandydaci').pozycje, 1)
  assert.match(lista(repo), /sumaA[\s\S]*sumaB/)
  assert.doesNotMatch(lista(repo), /obc/)
})

test('zagniezdzone repo w drzewie nie jest reszta po agencie', (t) => {
  const { repo } = projekt(t, {}, { 'src/a.ts': 'a\n' })
  skrypt(repo, 'kandydaci')
  zapisz(repo, { 'inne/plik.ts': 'cudze\n' })
  git(join(repo, 'inne'), ['init', '-q'])
  assert.deepEqual([skrypt(repo, 'domknij').kopie, tresc(repo, 'inne/plik.ts')], [[], 'cudze\n'])
})

test('zle argumenty koncza sie kodem 2, a domknij bez punktu bledem; krotki skrot w --zostaw nie przechodzi', (t) => {
  const { repo } = projekt(t, {}, { 'src/a.ts': 'a\n' })
  for (const a of [[], ['kandydaci'], ['usun', '--zadanie', ZADANIE], ['domknij', '--zadanie', ZADANIE, '--zostaw', 'ab'], ['lista', '--zadanie', 'docs/active/$(x)']]) {
    assert.equal(uruchom(repo, a).kod, 2, a.join(' '))
  }
  const bezPunktu = uruchom(repo, ['domknij', '--zadanie', ZADANIE])
  assert.deepEqual([bezPunktu.kod, JSON.parse(bezPunktu.stdout).status], [1, 'blad'])
})
