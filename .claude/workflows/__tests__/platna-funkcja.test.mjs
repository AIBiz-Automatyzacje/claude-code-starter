// Zgoda operatora na płatną funkcję dostawcy i próg powrotu spraw odłożonych.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/platna-funkcja.test.mjs
//
// DLACZEGO: w vibersi (etap 2) recenzent wydajności zalecił transformacje obrazów Supabase, naprawa je włączyła, a operatora nikt
// nie zapytał o koszt. Workflow nie importuje plików, więc definicja stoi w każdym poleceniu osobno — test pilnuje, że jest ta sama.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { parsujOdlozone } from '../../scripts/smoke/otwarte.mjs'

const CLAUDE = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const czytaj = (/** @type {string} */ plik) => readFileSync(resolve(CLAUDE, plik), 'utf8')
const plaski = (/** @type {string} */ tekst) => tekst.replace(/\s+/g, ' ')

/** Definicje w pliku: od „Platna funkcja dostawcy =” do zdania o niepewności, z białymi znakami sprowadzonymi do spacji. */
const definicje = (/** @type {string} */ plik) => plaski(czytaj(plik)).match(/Platna funkcja dostawcy = .*?traktujesz ja jak platna\./g) ?? []

/** @param {string} plik @param {string} poczatek @returns {string} fragment od kotwicy do końca funkcji albo bloku */
function fragment(plik, poczatek) {
  const zrodlo = czytaj(plik)
  const od = zrodlo.indexOf(poczatek)
  assert.notEqual(od, -1, `${plik}: brak „${poczatek}”`)
  return plaski(zrodlo.slice(od, zrodlo.indexOf('\n}\n', od)))
}

test('definicja płatnej funkcji jest jedna, w każdym poleceniu, które zmienia kod albo klasyfikuje uwagi', () => {
  const liczby = { 'dev-autopilot-wf.js': 2, 'dev-docs-review-wf.js': 1, 'dev-docs-execute-wf.js': 1, 'dev-pr-wf.js': 2 }
  const wszystkie = Object.entries(liczby).flatMap(([plik, ile]) => {
    const w = definicje(`workflows/${plik}`)
    assert.equal(w.length, ile, plik)
    return w
  })
  assert.equal(new Set(wszystkie).size, 1)
  assert.match(wszystkie[0] ?? '', /ani w planie zadania, ani w kodzie sprzed zadania/)
})

test('naprawa i tura poprawek oddają płatną funkcję operatorowi', () => {
  assert.match(fragment('workflows/dev-autopilot-wf.js', 'function fixPrompt('), /GRANICE PLANU: [^:]*wlacza platna funkcje dostawcy[^:]*NIE jest do automatycznej naprawy/)
  assert.match(plaski(czytaj('workflows/dev-autopilot-wf.js')), /Pozycja, ktorej zamkniecie [^:]*wlacza platna funkcje dostawcy[^:]*zostaje niezrobiona: wpis w nienaprawione\[\]/)
})

test('recenzja: płatna naprawa ma typ DECYZJA, darmowa zostaje KOD', () => {
  const p = fragment('workflows/dev-docs-review-wf.js', 'function reviewerPrompt(')
  assert.match(p, /wlacza platna funkcje dostawcy, ma typ DECYZJA/)
  assert.match(p, /Defekt, ktory da sie naprawic bez oplaty, zostaje typem KOD/)
  assert.match(czytaj('agents/spec-compliance-reviewer.md'), /Płatna funkcja zewnętrznej usługi włączona w diffie, a niewymieniona w planie, to finding P2 typu DECYZJA/)
})

test('/dev-smoke: wzór „Odłóż” z etykietą progu i miejscem liczby przechodzi parser, a /dev-prep zna tę etykietę', () => {
  const smoke = plaski(czytaj('skills/dev-smoke/SKILL.md'))
  const wzor = /`(- \[ \] \[etap: <etykieta>\] [^\n]+?)`\. Etykieta/.exec(smoke)?.[1] ?? ''
  const etykieta = /np\. `\[etap: (próg \d+ [^\]]+)\]`/.exec(smoke)?.[1] ?? ''
  const dopisek = /podajesz, gdzie tę liczbę sprawdzić: `(; liczba: [^`]+)`/.exec(smoke)?.[1] ?? ''
  assert.ok(wzor && etykieta && dopisek, 'skill ma wzór, przykład etykiety i dopisek z miejscem liczby')
  const linia = wzor.replace(/\\`/g, '`').replace('<etykieta>', etykieta).replace(' (smoke', `${dopisek} (smoke`)
  const [pozycja] = parsujOdlozone(linia)
  assert.equal(pozycja?.etap, etykieta)
  assert.match(pozycja?.tresc ?? '', /; liczba: .* \(smoke/)
  assert.match(czytaj('skills/dev-prep/SKILL.md'), /Etykieta `próg <liczba> <czego>` \(np\. `próg 1500 planów`\)/)
})

test('Sentry: wzór web i Expo nagrywa tylko sesje z błędem', () => {
  const wzory = [
    'skills/sentry-integration/resources/react-sentry-patterns.md',
    'skills/sentry-integration/resources/react-native-sentry-patterns.md',
    '../stacks/expo/nakladka/.claude/skills/sentry-integration/resources/react-native-sentry-patterns.md',
  ].flatMap((plik) => {
    try {
      return [czytaj(plik)]
    } catch {
      return [] // projekt ma tylko plik swojego stacku: web pierwszy, Expo drugi, a trzeci jest źródłem wariantu w tym repo
    }
  })
  assert.ok(wzory.length > 0)
  for (const w of wzory) {
    assert.match(w, /replaysSessionSampleRate: 0,/)
    assert.match(w, /replaysOnErrorSampleRate: 1\.0/)
  }
})
