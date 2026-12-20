// CLI rownoleglych etapow (punkt 10, krok 1) na prawdziwym repo tymczasowym: plan czytany z galezi zadania,
// kopia repo z plikami env, stan autopilota w kopii i sprzatanie bez utraty pracy.
//
// Uruchomienie:  node --test .claude/scripts/rownolegle/__tests__/rownolegle-cli.test.mjs

import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'rownolegle.mjs')
const TABELA = '| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |\n|---|---|---|---|---|\n'

/** @param {string} katalog @param {string[]} argumenty @returns {string} */
function git(katalog, argumenty) {
  const w = spawnSync('git', ['-C', katalog, ...argumenty], { encoding: 'utf8' })
  if (w.status !== 0) throw new Error(`git ${argumenty.join(' ')}: ${w.stderr}`)
  return w.stdout.trim()
}

/** @param {string} katalog @param {string[]} argumenty @returns {{ kod: number | null, json: Record<string, unknown> }} */
function cli(katalog, argumenty) {
  const w = spawnSync(process.execPath, [CLI, ...argumenty, '--projekt', katalog], { encoding: 'utf8' })
  return { kod: w.status, json: JSON.parse(w.stdout) }
}

/** @param {string} plik @returns {string} */
const planZPlikiem = (plik) => `---
design_md: null
figma_spec: null
figma_screens: {}
operator_prep: null
---

# P

### Faza 1 — A

**Zależy od:** Brak

- [ ] **IU-1: Jedna**

**Pliki:**

${TABELA}| Stwórz | \`${plik}\` | 0 → 10 | — | nowy |

**Scenariusze testowe:**
- [Unit] działa

**Weryfikacja:**
- \`pnpm test\`

**Delegate to:** feature-builder-data
`

/** @returns {string} repo z main, CI, .env i dwiema galeziami zadan od main */
function repo() {
  const k = mkdtempSync(join(tmpdir(), 'rownolegle-'))
  git(k, ['init', '-q', '-b', 'main'])
  git(k, ['config', 'user.email', 't@t'])
  git(k, ['config', 'user.name', 't'])
  mkdirSync(join(k, '.github/workflows'), { recursive: true })
  writeFileSync(join(k, '.github/workflows/ci.yml'), 'name: ci\n')
  writeFileSync(join(k, '.gitignore'), '.env\n.env.e2e\n')
  writeFileSync(join(k, '.env'), 'A=1\n')
  writeFileSync(join(k, '.env.e2e'), 'E2E=1\n')
  git(k, ['add', '-A'])
  git(k, ['commit', '-q', '-m', 'start'])
  for (const [zadanie, plik] of [['panel', 'src/panel.ts'], ['kalendarz', 'src/kalendarz.ts']]) {
    git(k, ['switch', '-q', '-c', `feature/${zadanie}`, 'main'])
    mkdirSync(join(k, 'docs/plans'), { recursive: true })
    writeFileSync(join(k, `docs/plans/2026-12-20-001-feat-${zadanie}-plan.md`), planZPlikiem(plik))
    git(k, ['add', '-A'])
    git(k, ['commit', '-q', '-m', `plan ${zadanie}`])
  }
  git(k, ['switch', '-q', 'main'])
  return k
}

test('sprawdz czyta plany z gałęzi zadań: rozłączne pliki = razem (kod 0)', (t) => {
  const k = repo()
  t.after(() => rmSync(k, { recursive: true, force: true }))
  const w = cli(k, ['sprawdz', 'panel', 'kalendarz'])
  assert.equal(w.kod, 0)
  assert.equal(w.json.razem, true)
  assert.deepEqual(w.json.zrodla, ['feature/panel:docs/plans/2026-12-20-001-feat-panel-plan.md', 'feature/kalendarz:docs/plans/2026-12-20-001-feat-kalendarz-plan.md'])
})

test('sprawdz: gałąź drugiego zadania od gałęzi pierwszego = po kolei (kod 1)', (t) => {
  const k = repo()
  t.after(() => rmSync(k, { recursive: true, force: true }))
  git(k, ['switch', '-q', '-c', 'feature/raporty', 'feature/panel'])
  writeFileSync(join(k, 'docs/plans/2026-12-20-002-feat-raporty-plan.md'), planZPlikiem('src/raporty.ts'))
  git(k, ['add', '-A'])
  git(k, ['commit', '-q', '-m', 'plan raporty'])
  git(k, ['switch', '-q', 'main'])
  const w = cli(k, ['sprawdz', 'panel', 'raporty'])
  assert.equal(w.kod, 1)
  assert.match(String(w.json.powody), /1 wspólnych commitów/)
})

test('sprawdz: brak gałęzi zadania = błąd z naprawą', (t) => {
  const k = repo()
  t.after(() => rmSync(k, { recursive: true, force: true }))
  const w = cli(k, ['sprawdz', 'panel', 'nieistnieje'])
  assert.equal(w.kod, 1)
  assert.match(String(w.json.powody), /nie ma gałęzi feature\/nieistnieje/)
})

test('w-toku: gałęzie z katalogiem zadania bez archiwum na głównej, bez podanego zadania', (t) => {
  const k = repo()
  t.after(() => rmSync(k, { recursive: true, force: true }))
  for (const z of ['panel', 'kalendarz']) {
    git(k, ['switch', '-q', `feature/${z}`])
    mkdirSync(join(k, `docs/active/${z}`), { recursive: true })
    writeFileSync(join(k, `docs/active/${z}/${z}-zadania.md`), '# Z\n')
    git(k, ['add', '-A'])
    git(k, ['commit', '-q', '-m', `zadanie ${z}`])
  }
  git(k, ['switch', '-q', 'main'])
  mkdirSync(join(k, 'docs/completed/kalendarz'), { recursive: true })
  writeFileSync(join(k, 'docs/completed/kalendarz/x.md'), 'x\n')
  git(k, ['add', '-A'])
  git(k, ['commit', '-q', '-m', 'scalony kalendarz'])
  git(k, ['branch', 'feature/bez-zadania', 'main'])
  assert.deepEqual(cli(k, ['w-toku']).json.zadania, ['panel'])
  assert.deepEqual(cli(k, ['w-toku', 'panel']).json.zadania, [])
})

test('przygotuj: kopia na gałęzi zadania, .env skopiowany, .env.e2e tylko z --pelne, lokalne wykluczenie i union', (t) => {
  const k = repo()
  t.after(() => rmSync(k, { recursive: true, force: true }))
  const sucho = cli(k, ['przygotuj', 'panel'])
  assert.equal(sucho.kod, 0)
  assert.equal(existsSync(join(k, '.claude/worktrees/panel')), false)
  const w = cli(k, ['przygotuj', 'panel', '--zapisz'])
  assert.equal(w.kod, 0)
  const kopia = join(k, '.claude/worktrees/panel')
  assert.equal(git(kopia, ['branch', '--show-current']), 'feature/panel')
  assert.equal(readFileSync(join(kopia, '.env'), 'utf8'), 'A=1\n')
  assert.equal(existsSync(join(kopia, '.env.e2e')), false)
  assert.match(readFileSync(join(k, '.git/info/attributes'), 'utf8'), /docs\/operator\/odlozone\.md merge=union/)
  assert.equal(git(k, ['status', '--porcelain']), '')
  const druga = cli(k, ['przygotuj', 'kalendarz', '--pelne', '--zapisz'])
  assert.equal(druga.kod, 0)
  assert.equal(readFileSync(join(k, '.claude/worktrees/kalendarz/.env.e2e'), 'utf8'), 'E2E=1\n')
})

test('przygotuj: trzecia kopia ponad limit i gałąź otwarta w głównym katalogu = odmowa', (t) => {
  const k = repo()
  t.after(() => rmSync(k, { recursive: true, force: true }))
  git(k, ['branch', 'feature/raporty', 'main'])
  cli(k, ['przygotuj', 'panel', '--zapisz'])
  cli(k, ['przygotuj', 'kalendarz', '--zapisz'])
  const trzecia = cli(k, ['przygotuj', 'raporty', '--zapisz'])
  assert.equal(trzecia.kod, 1)
  assert.match(String(trzecia.json.powod), /limit 2/)
  git(k, ['switch', '-q', 'feature/raporty'])
  const otwarta = cli(k, ['przygotuj', 'raporty'])
  assert.match(String(otwarta.json.powod), /jest otwarta w/)
})

test('przygotuj --pelne: drugie pełne miejsce = odmowa', (t) => {
  const k = repo()
  t.after(() => rmSync(k, { recursive: true, force: true }))
  cli(k, ['przygotuj', 'panel', '--pelne', '--zapisz'])
  const w = cli(k, ['przygotuj', 'kalendarz', '--pelne'])
  assert.equal(w.kod, 1)
  assert.match(String(w.json.powod), /pełne miejsce/)
})

test('stan: etap z .autopilot-state.json kopii, a po archiwizacji „gotowe do smoke\'u”', (t) => {
  const k = repo()
  t.after(() => rmSync(k, { recursive: true, force: true }))
  cli(k, ['przygotuj', 'panel', '--zapisz'])
  cli(k, ['przygotuj', 'kalendarz', '--zapisz'])
  const kp = join(k, '.claude/worktrees/panel/docs/active/panel')
  mkdirSync(kp, { recursive: true })
  writeFileSync(join(kp, '.autopilot-state.json'), JSON.stringify({
    fazy: [{ numer: 1, nazwa: 'Baza', execute: 'done', review: 'done', fix: 'none' }, { numer: 2, nazwa: 'Ekran', execute: 'done', review: 'pending', fix: 'pending' }],
    zakonczenie: { walidacja: 'pending', compound: 'pending', complete: 'pending' },
  }))
  mkdirSync(join(k, '.claude/worktrees/kalendarz/docs/completed/kalendarz'), { recursive: true })
  const w = cli(k, ['stan'])
  const kopie = /** @type {{ zadanie: string, etap: string, faza: string | null, gotoweDoSmoke: boolean }[]} */ (w.json.kopie)
  const panel = kopie.find((x) => x.zadanie === 'panel')
  const kalendarz = kopie.find((x) => x.zadanie === 'kalendarz')
  assert.deepEqual([panel?.etap, panel?.faza, panel?.gotoweDoSmoke], ['review', '2/2 Ekran', false])
  assert.deepEqual([kalendarz?.etap, kalendarz?.gotoweDoSmoke], ['gotowe do smoke\'u', true])
})

test('sprzataj: kopia z commitem bez zdalnej gałęzi zostaje; po merge\'u (gałąź po-merge/<zadanie>) i wypchnięciu znika', (t) => {
  const k = repo()
  const zdalne = mkdtempSync(join(tmpdir(), 'rownolegle-zdalne-'))
  t.after(() => {
    rmSync(k, { recursive: true, force: true })
    rmSync(zdalne, { recursive: true, force: true })
  })
  git(zdalne, ['init', '-q', '--bare'])
  git(k, ['remote', 'add', 'origin', zdalne])
  cli(k, ['przygotuj', 'panel', '--zapisz'])
  const kopia = join(k, '.claude/worktrees/panel')
  writeFileSync(join(kopia, 'plik.txt'), 'x\n')
  git(kopia, ['add', 'plik.txt'])
  git(kopia, ['commit', '-q', '-m', 'praca'])
  const odmowa = cli(k, ['sprzataj', 'panel', '--zapisz'])
  assert.equal(odmowa.kod, 1)
  assert.match(String(odmowa.json.powod), /nie ma na żadnej zdalnej gałęzi/)
  git(kopia, ['push', '-q', 'origin', 'feature/panel'])
  git(kopia, ['switch', '-q', '-c', 'po-merge/panel'])
  const stan = /** @type {{ zadanie: string, etap: string }[]} */ (cli(k, ['stan']).json.kopie)
  assert.deepEqual(stan.map((x) => [x.zadanie, x.etap]), [['panel', 'scalone, do sprzątnięcia']])
  const w = cli(k, ['sprzataj', 'panel', '--zapisz'])
  assert.equal(w.kod, 0)
  assert.equal(existsSync(kopia), false)
})
