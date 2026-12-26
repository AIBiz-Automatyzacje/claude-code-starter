// Zakres kontroli w CI projektu: podzial testow na czesci, skrot dla samej dokumentacji i brak powtorki po scaleniu.
//
// Uruchomienie: node --test .claude/scripts/bramki/__tests__/ci.test.mjs

import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

import { NA_WINDOWS } from '../../system/platforma.mjs'
import { dokument, podzielTesty, prostyRunner, ustalZakres, wskazujeDokument } from '../ci.mjs'
import { commit, git, noweRepo, zapisz } from './repo-testowe.mjs'

const SKRYPT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'ci.mjs')
const PAKIET = JSON.stringify({ scripts: { test: 'vitest run' } })

/**
 * Repo z kodem na main i jedna zmiana po nim.
 * @param {import('node:test').TestContext} t
 * @param {Record<string, string>} przed @param {Record<string, string>} zmiana
 */
function projekt(t, przed, zmiana) {
  const repo = noweRepo()
  t.after(() => rmSync(repo, { recursive: true, force: true }))
  zapisz(repo, { 'package.json': PAKIET, 'pnpm-lock.yaml': '', 'src/a.ts': 'export const a = 1\n', 'src/a.test.ts': 'test("a")\n', ...przed })
  const przedSha = commit(repo, 'kod')
  zapisz(repo, zmiana)
  commit(repo, 'zmiana')
  const drzewo = (/** @type {string} */ r) => git(repo, ['rev-parse', `${r}^{tree}`])
  return { repo, przed: przedSha, drzewoPrzed: drzewo(przedSha), drzewoPo: drzewo('HEAD') }
}

/** @param {...string} drzewa */
const zielone = (...drzewa) => async (/** @type {string} */ d) => drzewa.includes(d)

test('dokument: docs/ bez kodu i pliki .md w korzeniu; regulamin w src i strona dokumentacji to kod', () => {
  for (const p of ['docs/plans/x.md', 'docs/active/z/zrzut.png', 'docs/active/z/stan.json', 'README.md', 'CLAUDE.md']) assert.equal(dokument(p), true, p)
  for (const p of ['src/tresci/regulamin.md', '.claude/skills/x/SKILL.md', 'docs/app/page.tsx', 'docs/wstep.mdx', 'docs/package.json', 'package.json', 'requirements.txt']) assert.equal(dokument(p), false, p)
})

test('wskazujeDokument: ten plik, katalog nad nim, samo docs; inny dokument i komentarz bez cudzyslowu nie', () => {
  const zmienione = ['docs/prawne/regulamin.md', 'README.md']
  for (const s of ["read('docs/prawne/regulamin.md')", "import x from '../docs/prawne/regulamin.md?raw'", "glob('docs/prawne/*.md')", 'read(`${KORZEN}/docs/prawne/${nazwa}.md`)', "join(KORZEN, 'docs', 'prawne')", "read('./README.md')"]) assert.equal(wskazujeDokument(s, zmienione), true, s)
  for (const s of ["read('docs/plans/plan.md')", '// opis: docs/prawne/regulamin.md', "x('mydocs/prawne')"]) assert.equal(wskazujeDokument(s, zmienione), false, s)
})

test('prostyRunner: jeden vitest albo jest; polecenie zlozone i inny runner bez podzialu', () => {
  assert.equal(prostyRunner('vitest run'), 'vitest')
  assert.equal(prostyRunner('NODE_OPTIONS=--max-old-space-size=4096 npx jest --ci'), 'jest')
  for (const s of ['tsc && vitest run', 'vitest run && node --test', 'turbo run test', 'node --test', 'vitest-cos run']) assert.equal(prostyRunner(s), null, s)
})

test('podzielTesty: jedna czesc na 75 plikow, najwyzej 4; pokrycie i nieznany runner w calosci', () => {
  const ile = (/** @type {number} */ plikowTestow, o = {}) => podzielTesty({ runner: 'vitest', pokrycie: false, plikowTestow, ...o }).map((c) => c.argumenty)
  assert.deepEqual(ile(0), [[]])
  assert.deepEqual(ile(75), [[]])
  assert.deepEqual(ile(76), [['--shard=1/2'], ['--shard=2/2']])
  assert.equal(ile(1000).length, 4)
  assert.deepEqual(ile(1000, { pokrycie: true }), [[]])
  assert.deepEqual(ile(1000, { runner: null }), [[]])
})

test('push z drzewem, ktore przeszlo kontrole: zielone; inne drzewo: pelny', async (t) => {
  const p = projekt(t, {}, { 'src/a.ts': 'export const a = 2\n' })
  assert.equal((await ustalZakres(p.repo, { zdarzenie: 'push', przed: p.przed, zielone: zielone(p.drzewoPo) })).tryb, 'zielone')
  assert.equal((await ustalZakres(p.repo, { zdarzenie: 'push', przed: p.przed, zielone: zielone(p.drzewoPrzed) })).tryb, 'pelny')
})

test('PR z drzewem, ktore juz bylo zielone, i tak przechodzi pelna kontrole: bramki licza zmiany od galezi docelowej', async (t) => {
  const p = projekt(t, {}, { 'src/a.ts': 'export const a = 2\n' })
  assert.equal((await ustalZakres(p.repo, { zdarzenie: 'pull_request', przed: null, zielone: zielone(p.drzewoPo) })).tryb, 'pelny')
})

test('sama dokumentacja: skrot tylko na zielonym kodzie, inaczej dokument przykrylby czerwony main', async (t) => {
  const p = projekt(t, {}, { 'docs/solutions/x.md': 'wniosek\n', 'CLAUDE.md': 'zasady\n' })
  for (const o of [{ zdarzenie: 'push', przed: p.przed }, { zdarzenie: 'pull_request', przed: null }]) {
    const skrot = await ustalZakres(p.repo, { ...o, zielone: zielone(p.drzewoPrzed) })
    assert.deepEqual([skrot.tryb, skrot.czesci], ['dokumenty', []])
    assert.equal((await ustalZakres(p.repo, { ...o, zielone: zielone() })).tryb, 'pelny')
  }
})

test('dokument razem z kodem, dokument czytany przez aplikacje i zatwierdzony plan: pelny', async (t) => {
  const zKodem = projekt(t, {}, { 'docs/x.md': 'x', 'src/a.ts': 'export const a = 2\n' })
  const wAplikacji = projekt(t, { 'src/regulamin.ts': "import r from '../docs/prawne/regulamin.md'\n" }, { 'docs/prawne/regulamin.md': 'nowy' })
  const plan = projekt(t, { '.claude/akceptacja.json': '{"plan":{"plik":"docs/plans/p.md"},"pliki":[]}' }, { 'docs/plans/p.md': 'zmiana' })
  for (const p of [zKodem, wAplikacji, plan]) {
    assert.equal((await ustalZakres(p.repo, { zdarzenie: 'push', przed: p.przed, zielone: zielone(p.drzewoPrzed) })).tryb, 'pelny')
  }
})

test('skrypt pomocniczy w docs/ nie wymusza pelnej kontroli; strona dokumentacji z wlasnym package.json tak', async (t) => {
  const skrypt = { 'docs/przeglad/licz.py': "open('docs/przeglad/dane.md')\n" }
  const pomocniczy = projekt(t, skrypt, { 'docs/przeglad/dane.md': 'x' })
  const strona = projekt(t, { ...skrypt, 'docs/package.json': '{}' }, { 'docs/przeglad/dane.md': 'x' })
  const tryb = async (/** @type {typeof strona} */ p) => (await ustalZakres(p.repo, { zdarzenie: 'push', przed: p.przed, zielone: zielone(p.drzewoPrzed) })).tryb
  assert.deepEqual([await tryb(pomocniczy), await tryb(strona)], ['dokumenty', 'pelny'])
})

test('test, ktory czyta dokumenty, biegnie takze przy samej dokumentacji', async (t) => {
  const czytajacy = { 'src/instrukcja.test.ts': "readFileSync('docs/instrukcja.md')\n" }
  const zmiana = { 'docs/instrukcja.md': 'nowa' }
  const vitest = projekt(t, czytajacy, zmiana)
  const jest = projekt(t, { ...czytajacy, 'package.json': JSON.stringify({ scripts: { test: 'jest --ci' } }) }, zmiana)
  const inny = projekt(t, { ...czytajacy, 'package.json': JSON.stringify({ scripts: { test: 'turbo run test' } }) }, zmiana)
  const argumenty = async (/** @type {typeof vitest} */ p) => (await ustalZakres(p.repo, { zdarzenie: 'push', przed: p.przed, zielone: zielone(p.drzewoPrzed) })).czesci.map((c) => c.argumenty)
  assert.deepEqual(await argumenty(vitest), [['--passWithNoTests', 'src/instrukcja.test.ts']])
  assert.deepEqual(await argumenty(jest), [['--runTestsByPath', '--passWithNoTests', 'src/instrukcja.test.ts']])
  assert.deepEqual(await argumenty(inny), [[]])
})

test('nieznany commit sprzed pusha (nowa galaz, force-push): pelny; projekt bez skryptu test: bez czesci', async (t) => {
  const p = projekt(t, { 'package.json': '{}' }, { 'docs/x.md': 'x' })
  for (const przed of [null, '0'.repeat(40)]) {
    const z = await ustalZakres(p.repo, { zdarzenie: 'push', przed, zielone: zielone(p.drzewoPrzed) })
    assert.deepEqual([z.tryb, z.czesci], ['pelny', []])
  }
})

test('pokrycie wlaczone w configu runnera: testy w calosci mimo wielu plikow', async (t) => {
  const testy = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`src/t${i}.test.ts`, 'x']))
  const bez = projekt(t, testy, { 'src/a.ts': 'export const a = 2\n' })
  const z = projekt(t, { ...testy, 'vitest.config.ts': 'export default { test: { coverage: { provider: "v8", enabled: true } } }' }, { 'src/a.ts': 'export const a = 2\n' })
  const ile = async (/** @type {typeof bez} */ p) => (await ustalZakres(p.repo, { zdarzenie: 'pull_request', przed: null, zielone: zielone() })).czesci.length
  assert.deepEqual([await ile(bez), await ile(z)], [2, 1])
})

/**
 * `ci.mjs zakres` jak w GitHub Actions, z atrapa API artefaktow.
 * @param {import('node:test').TestContext} t @param {string} repo @param {string} przed @param {{ status: number, tresc: unknown }} odpowiedz
 */
async function uruchomZakres(t, repo, przed, odpowiedz) {
  /** @type {string[]} */
  const zapytania = []
  const serwer = createServer((z, o) => {
    zapytania.push(z.url ?? '')
    o.writeHead(odpowiedz.status, { 'content-type': 'application/json' }).end(JSON.stringify(odpowiedz.tresc))
  })
  await new Promise((ok) => serwer.listen(0, '127.0.0.1', () => ok(null)))
  t.after(() => serwer.close())
  const adres = /** @type {import('node:net').AddressInfo} */ (serwer.address())
  const wyjscie = join(repo, 'wyjscie.txt')
  const env = { ...process.env, GITHUB_API_URL: `http://127.0.0.1:${adres.port}`, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't', GITHUB_EVENT_NAME: 'push', PRZED: przed, GITHUB_OUTPUT: wyjscie, GITHUB_STEP_SUMMARY: '' }
  const p = spawn(process.execPath, [SKRYPT, 'zakres'], { cwd: repo, env })
  let stdout = ''
  p.stdout.on('data', (d) => { stdout += d })
  const kod = await new Promise((ok) => p.on('close', ok))
  const wartosci = kod === 0 ? Object.fromEntries(readFileSync(wyjscie, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])) : {}
  return { kod, stdout, wartosci, zapytania }
}

const ARTEFAKT = { expired: false, workflow_run: { repository_id: 1, head_repository_id: 1 } }

test('zakres w Actions: wyjscia dla jobow, artefakt szukany po skrocie drzewa', async (t) => {
  const p = projekt(t, {}, { 'src/a.ts': 'export const a = 2\n' })
  const z = await uruchomZakres(t, p.repo, p.przed, { status: 200, tresc: { artifacts: [ARTEFAKT] } })
  assert.equal(z.kod, 0)
  assert.deepEqual(z.zapytania, [`/repos/o/r/actions/artifacts?name=zielone-${p.drzewoPo}`])
  // Pusta macierz zatrzymalaby workflow, wiec zostaje jeden wpis, a testy wylacza osobne pole.
  assert.deepEqual(z.wartosci, { pm: 'pnpm', cache: 'pnpm', drzewo: p.drzewoPo, tryb: 'zielone', testy: 'false', czesci: '[{"nazwa":"brak","argumenty":[]}]' })
})

test('zakres w Actions: wygasly artefakt, artefakt z forka i blad API to pelna kontrola, nie czerwony job', async (t) => {
  const odpowiedzi = [
    { status: 200, tresc: { artifacts: [{ ...ARTEFAKT, expired: true }] } },
    { status: 200, tresc: { artifacts: [{ expired: false, workflow_run: { repository_id: 1, head_repository_id: 2 } }] } },
    { status: 403, tresc: { message: 'brak uprawnien' } },
  ]
  for (const o of odpowiedzi) {
    const p = projekt(t, {}, { 'src/a.ts': 'export const a = 2\n' })
    const z = await uruchomZakres(t, p.repo, p.przed, o)
    assert.deepEqual([z.kod, z.wartosci.tryb, z.wartosci.testy], [0, 'pelny', 'true'], JSON.stringify(o))
  }
})

test('zakres bez pliku blokady wersji: czerwony z powodem', async (t) => {
  const p = projekt(t, {}, { 'src/a.ts': 'export const a = 2\n' })
  rmSync(join(p.repo, 'pnpm-lock.yaml'))
  const z = await uruchomZakres(t, p.repo, p.przed, { status: 200, tresc: { artifacts: [] } })
  assert.equal(z.kod, 1)
  assert.match(z.stdout, /::error::Brak pliku blokady/)
})

test('testy: argumenty czesci trafiaja do skryptu (npm po --), kod wyjscia runnera zostaje', { skip: NA_WINDOWS && 'atrapa menedzera to skrypt sh' }, (t) => {
  const repo = noweRepo()
  t.after(() => rmSync(repo, { recursive: true, force: true }))
  const bin = join(repo, 'bin')
  mkdirSync(bin)
  for (const pm of ['npm', 'pnpm']) {
    writeFileSync(join(bin, pm), '#!/bin/sh\nfor a in "$@"; do echo "[$a]"; done\nexit 3\n')
    chmodSync(join(bin, pm), 0o755)
  }
  const uruchom = (/** @type {string} */ pm, /** @type {string[]} */ argumenty) => {
    const w = spawnSync(process.execPath, [SKRYPT, 'testy'], { cwd: repo, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, PM: pm, ARGUMENTY: JSON.stringify(argumenty) } })
    return [w.status, w.stdout.trim().split('\n').join('')]
  }
  assert.deepEqual(uruchom('pnpm', ['--shard=1/2', 'src/[id] a.test.ts']), [3, '[run][test][--shard=1/2][src/[id] a.test.ts]'])
  assert.deepEqual(uruchom('npm', ['--shard=1/2']), [3, '[run][test][--][--shard=1/2]'])
  assert.deepEqual(uruchom('npm', []), [3, '[run][test]'])
})
