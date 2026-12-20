// Werdykt pary zadan (punkt 10, krok 1): reguly liczone z planow technicznych.
//
// Uruchomienie:  node --test .claude/scripts/rownolegle/__tests__/para.test.mjs

import test from 'node:test'
import assert from 'node:assert/strict'

import { parsujPlan } from '../../plan/plan-techniczny.mjs'
import { cechyPlanu, werdyktPary, wzorzecStyku } from '../para.mjs'

const TABELA = '| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |\n|---|---|---|---|---|\n'

/**
 * @param {{ pliki: string[], scenariusze?: string[], weryfikacja?: string[] }} iu
 * @returns {import('../../plan/plan-techniczny.mjs').Plan}
 */
function plan({ pliki, scenariusze = ['[Unit] liczy sumę'], weryfikacja = ['`pnpm test`'] }) {
  const wiersze = pliki.map((p) => `| Stwórz | \`${p}\` | 0 → 10 | — | nowy |`).join('\n')
  return parsujPlan(`---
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

${TABELA}${wiersze}

**Scenariusze testowe:**
${scenariusze.map((s) => `- ${s}`).join('\n')}

**Weryfikacja:**
${weryfikacja.map((s) => `- ${s}`).join('\n')}

**Delegate to:** feature-builder-data
`)
}

const OK = { ci: true }

test('rozłączne pliki, bez migracji i E2E, z CI: razem', () => {
  const w = werdyktPary({ zadanie: 'panel', plan: plan({ pliki: ['src/panel/a.ts'] }) },
    { zadanie: 'kalendarz', plan: plan({ pliki: ['src/kalendarz/b.ts'] }) }, OK)
  assert.equal(w.razem, true)
  assert.deepEqual(w.powody, [])
  assert.equal(w.pelneMiejsce, null)
})

test('wspólny plik: po kolei z nazwą pliku w powodzie', () => {
  const w = werdyktPary({ zadanie: 'panel', plan: plan({ pliki: ['src/routes.tsx', 'src/panel/a.ts'] }) },
    { zadanie: 'kalendarz', plan: plan({ pliki: ['./src/routes.tsx'] }) }, OK)
  assert.equal(w.razem, false)
  assert.deepEqual(w.wspolnePliki, ['src/routes.tsx'])
  assert.match(w.powody[0] ?? '', /`src\/routes\.tsx`/)
})

test('wspólny plik z listy punktów styku nie blokuje i trafia do styków', () => {
  const w = werdyktPary({ zadanie: 'panel', plan: plan({ pliki: ['src/routes.tsx'] }) },
    { zadanie: 'kalendarz', plan: plan({ pliki: ['src/routes.tsx'] }) }, { ci: true, styki: ['src/*.tsx'] })
  assert.equal(w.razem, true)
  assert.deepEqual(w.styki, ['src/routes.tsx'])
})

test('migracje w jednym zadaniu: razem, to zadanie dostaje pełne miejsce', () => {
  const w = werdyktPary({ zadanie: 'panel', plan: plan({ pliki: ['src/a.ts'] }) },
    { zadanie: 'platnosci', plan: plan({ pliki: ['supabase/migrations/20261220_platnosci.sql'] }) }, OK)
  assert.equal(w.razem, true)
  assert.equal(w.pelneMiejsce, 'platnosci')
})

test('migracje w jednym i [E2E] w drugim: po kolei', () => {
  const w = werdyktPary({ zadanie: 'panel', plan: plan({ pliki: ['src/a.ts'], scenariusze: ['[E2E] `logowanie` admin wchodzi do panelu'] }) },
    { zadanie: 'platnosci', plan: plan({ pliki: ['supabase/migrations/1_p.sql'] }) }, OK)
  assert.equal(w.razem, false)
  assert.match(w.powody.join(' '), /panel ma scenariusze \[E2E\] \(1\).*platnosci ma migracje \(1\)/)
})

test('[E2E] w polu Weryfikacja też liczy się jako potrzeba serwera e2e', () => {
  assert.equal(cechyPlanu('x', plan({ pliki: ['src/a.ts'], weryfikacja: ['[E2E] lista ładuje się'] })).e2e, 1)
})

test('oba zmieniają zależności (różne pliki manifestu): po kolei, a wspólny lockfile nie jest liczony podwójnie', () => {
  const w = werdyktPary({ zadanie: 'a', plan: plan({ pliki: ['package.json', 'pnpm-lock.yaml'] }) },
    { zadanie: 'b', plan: plan({ pliki: ['pnpm-lock.yaml'] }) }, OK)
  assert.equal(w.razem, false)
  assert.deepEqual(w.wspolnePliki, [])
  assert.match(w.powody.join(' '), /zależności/)
})

test('bez CI: po kolei', () => {
  const w = werdyktPary({ zadanie: 'a', plan: plan({ pliki: ['src/a.ts'] }) }, { zadanie: 'b', plan: plan({ pliki: ['src/b.ts'] }) }, { ci: false })
  assert.equal(w.razem, false)
  assert.match(w.powody[0] ?? '', /CI/)
})

test('wspólne commity gałęzi spoza głównej: po kolei', () => {
  const w = werdyktPary({ zadanie: 'a', plan: plan({ pliki: ['src/a.ts'] }) }, { zadanie: 'b', plan: plan({ pliki: ['src/b.ts'] }) },
    { ci: true, wspolneCommity: 2 })
  assert.equal(w.razem, false)
  assert.match(w.powody[0] ?? '', /2 wspólnych commitów/)
})

test('wzorzec styku: * nie przechodzi przez katalog, ** przechodzi', () => {
  assert.equal(wzorzecStyku('src/*.tsx').test('src/routes.tsx'), true)
  assert.equal(wzorzecStyku('src/*.tsx').test('src/a/routes.tsx'), false)
  assert.equal(wzorzecStyku('src/**/menu.ts').test('src/a/b/menu.ts'), true)
})
