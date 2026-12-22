// Stempel sprawdzenia przy commicie kodu (punkt 7 paczki usprawnien testow): kazdy commit z kodem w pipeline'ie dostaje
// linie `Sprawdzono: …` z wynikami komend albo `Sprawdzono: nie (<powod>)`. Stala BLOK_STEMPLA ma trzy kopie (workflowy sa
// self-contained) i musi trafiac do kazdego polecenia, ktore commituje kod.
//
// Uruchomienie: node --test .claude/workflows/__tests__/stempel-sprawdzenia.test.mjs

import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const czytaj = (/** @type {string} */ p) => readFileSync(join(REPO, p), 'utf8')
const PLIKI = ['.claude/workflows/dev-docs-execute-wf.js', '.claude/workflows/dev-autopilot-wf.js', '.claude/workflows/dev-pr-wf.js']

/** @param {string} zrodlo @returns {string} */
function stala(zrodlo) {
  const m = /const BLOK_STEMPLA = `[\s\S]*?(?<!\\)`/.exec(zrodlo)
  assert.ok(m, 'brak stalej BLOK_STEMPLA')
  return m[0]
}

/** @param {string} zrodlo @param {string} nazwa @returns {string} cialo funkcji do pierwszej linii `}` */
function funkcja(zrodlo, nazwa) {
  const start = zrodlo.indexOf(`function ${nazwa}(`)
  assert.notEqual(start, -1, `brak funkcji ${nazwa}`)
  return zrodlo.slice(start, zrodlo.indexOf('\n}\n', start))
}

test('BLOK_STEMPLA: trzy kopie identyczne, z linią Sprawdzono i wariantem „nie”', () => {
  const kopie = PLIKI.map((p) => stala(czytaj(p)))
  assert.equal(new Set(kopie).size, 1, 'kopie stalej rozjechaly sie')
  assert.match(kopie[0] ?? '', /Sprawdzono: </)
  assert.match(kopie[0] ?? '', /Sprawdzono: nie \(<powod>\)/)
  // Inna linia niz znacznik /dev-smoke czytany przez po-archiwum.mjs (`Sprawdzone: <sha>`).
  assert.doesNotMatch(kopie[0] ?? '', /Sprawdzone:/)
})

test('każde polecenie commitujące kod zawiera stempel', () => {
  const execute = czytaj(PLIKI[0] ?? '')
  const autopilot = czytaj(PLIKI[1] ?? '')
  const pr = czytaj(PLIKI[2] ?? '')
  for (const [zrodlo, nazwa] of /** @type {Array<[string, string]>} */ ([
    [execute, 'domknieciePrompt'],
    [execute, 'domkniecieCzesciowePrompt'],
    [autopilot, 'fixPrompt'],
    [autopilot, 'fixPoprawkaPrompt'],
    [autopilot, 'finalValidationPrompt'],
  ])) {
    assert.ok(funkcja(zrodlo, nazwa).includes('${BLOK_STEMPLA}'), `${nazwa} bez stempla`)
  }
  const napraw = pr.slice(pr.indexOf('fix(pr): tura ${tura}'), pr.indexOf('fix(pr): tura ${tura}') + 400)
  assert.ok(napraw.includes('${BLOK_STEMPLA}'), 'etap napraw /dev-pr bez stempla')
})

test('reguły kodu: stempel obowiązuje też commit w sesji', () => {
  assert.match(czytaj('.claude/rules/coding-rules.md'), /`Sprawdzono: /)
})

test('/dev-smoke: commity z kodem mają stempel, a pełne testy, typecheck i build idą raz na koniec sesji', () => {
  // Dashboard PR 201 (22.12): 11 poprawek ze smoke'u bez linii `Sprawdzono:`, bo skill podawał wzór commita bez niej.
  const skill = czytaj('.claude/skills/dev-smoke/SKILL.md')
  const start = skill.slice(skill.indexOf('## 0. Start'), skill.indexOf('## 1. Decyzje przed PR'))
  assert.match(start, /\*\*Commit z kodem\.\*\*[\s\S]*`Sprawdzono: </)
  assert.match(start, /`Sprawdzono: nie \(<powód>\)`/)
  const koniec = skill.slice(skill.indexOf('## 5. Koniec'))
  const pelne = koniec.slice(0, koniec.indexOf('\n1. '))
  assert.match(pelne, /po-archiwum\.mjs --zadanie <zadanie>/)
  assert.match(pelne, /typecheck, wszystkie testy\s+i build/)
  assert.match(czytaj('.claude/skills/dev-smoke/references/stack.md'), /\(ocena wizualna\)` z akapitem `Sprawdzono: …`/)
})

test('/dev-pr start: lista commitów bez sprawdzenia ze skryptu idzie do wyniku, opisu PR, logu i raportu skilla', () => {
  const pr = czytaj(PLIKI[2] ?? '')
  const start = pr.slice(pr.indexOf("if (etap === 'start') {"), pr.indexOf('// ── Etap: zbierz'))
  assert.ok(start.includes('node .claude/scripts/pr/niesprawdzone.mjs --baza origin/<glowna>'), 'polecenie skryptu w bramce wejscia')
  assert.ok(start.includes('## Commity bez sprawdzenia'), 'sekcja opisu PR')
  assert.ok(start.includes('To informacja dla operatora, nie warunek bramki.'))
  assert.match(start, /if \(wynik\.niesprawdzone && wynik\.niesprawdzone\.length\) log\(/)
  assert.match(pr, /niesprawdzone: \{ type: 'array', items: \{ type: 'string' \}/)
  const skill = czytaj('.claude/skills/dev-pr/SKILL.md')
  assert.match(skill, /Niepuste `niesprawdzone`/)
})
