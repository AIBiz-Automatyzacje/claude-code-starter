// Formatowanie po archiwizacji i na starcie /dev-pr: agent uruchamia skrypt i oddaje jego wynik, a o uwadze dla operatora decyduje JS.
// Exam Platform, 27.12.2026: po zielonym autopilocie CI stanelo na niesformatowanym known-issues.md.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { uruchomWorkflow } from './atrapy-workflowow.mjs'

const KATALOG = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OK = JSON.stringify({ status: 'poprawione', commit: 'a'.repeat(40), sformatowane: ['docs/completed/x/known-issues.md'], zostalo: [], zastane: 0 })
const ZASTANE = JSON.stringify({ status: 'zostalo', commit: null, sformatowane: [], zostalo: [{ plik: 'tests/akceptacja/a.test.ts', powod: 'plik zatwierdzony' }], zastane: 3 })
const CZESCI = JSON.stringify({ ok: true, prog: 150, pliki: 200, czesci: [] })

/** @param {string} nazwa @returns {string} zrodlo funkcji uwagaFormatowania z workflowu */
function zrodloUwagi(nazwa) {
  const zrodlo = readFileSync(resolve(KATALOG, `${nazwa}.js`), 'utf8')
  const start = zrodlo.indexOf('function uwagaFormatowania(')
  assert.notEqual(start, -1, nazwa)
  return zrodlo.slice(start, zrodlo.indexOf('\n}\n', start) + 3)
}

test('uwagaFormatowania: ta sama funkcja w obu workflowach; czysty wynik milczy, a reszta mowi, na czym stanie CI', () => {
  const kod = zrodloUwagi('dev-docs-complete-wf')
  assert.equal(zrodloUwagi('dev-pr-wf'), kod)
  // eslint-disable-next-line no-new-func -- ekstrakcja funkcji z pliku workflowu tego repo, nie z inputu
  const uwaga = new Function(`${kod}\nreturn uwagaFormatowania`)()
  assert.equal(uwaga(OK), null)
  assert.equal(uwaga(`npm warn cos\n${JSON.stringify({ status: 'pominieta', zostalo: [], zastane: 0 })}`), null)
  assert.match(uwaga(ZASTANE), /tests\/akceptacja\/a\.test\.ts \(plik zatwierdzony\); niesformatowane pliki spoza zadania: 3/)
  assert.match(uwaga(JSON.stringify({ status: 'blad', zostalo: [], zastane: 0, powod: 'format:check: kod 127' })), /nie sprawdzono \(format:check: kod 127\)/)
  assert.match(uwaga(''), /bez wyniku/)
})

/** @param {string} formatowanie @returns {ReturnType<typeof uruchomWorkflow>} */
const archiwizacja = (formatowanie) => uruchomWorkflow('dev-docs-complete-wf', { nazwaZadania: 'x' }, (etykieta) => {
  if (etykieta.startsWith('smoke-operatora')) return { plik: '', pozycje: 0, e2eNieuruchomione: 0, zmienne: '{"zmienne":[]}' }
  if (etykieta === 'complete:x') return { archiwum: 'docs/completed/x/', pliki: [], rezultaty: [], commit: 'abc1234', decyzje: { plik: 'docs/decisions/2026-12-27-x.md', claudeMd: 'do-uzgodnienia' }, rozmiarPr: CZESCI, otwarte: '{}', formatowanie }
  return undefined
})

test('archiwizacja: skrypt formatowania biegnie po commicie archiwum, a uwaga trafia do wyniku i logu', async () => {
  const { wynik, wywolania, logi } = await archiwizacja(ZASTANE)
  const prompt = wywolania.find((w) => w.etykieta === 'complete:x')?.prompt ?? ''
  assert.ok(prompt.indexOf('formatowanie.mjs --zadanie x') > prompt.indexOf('8. Zacommituj archiwizacje'))
  assert.ok(wynik.uwagi.some((/** @type {string} */ u) => u.includes('spoza zadania: 3')))
  assert.ok(logi.some((l) => l.includes('spoza zadania: 3')))
  assert.ok(!(await archiwizacja(OK)).wynik.uwagi.some((/** @type {string} */ u) => u.includes('ormatowani')))
})

test('start /dev-pr: formatowanie przed pushem przy jednym PR i ostatniej czesci; czesc nieostatnia bez dodatkowego commita', async () => {
  const [a, b, c] = ['a', 'b', 'c'].map((z) => z.repeat(12))
  const tabela = `| Część | Fazy | Od | Do | Plików do recenzji |\n|---|---|---|---|---|\n| 1 | 1–3 | ${a} | ${b} | 93 |\n| 2 | 4–6 | ${b} | czubek gałęzi | 121 |`
  const start = async (/** @type {number | undefined} */ czesc) => {
    const { wynik, wywolania } = await uruchomWorkflow('dev-pr-wf', { etap: 'start', zadanie: 'x', czesc }, (etykieta) => {
      if (etykieta.startsWith('pr:czesci:')) return { tabela: czesc ? tabela : '', galazZadania: true }
      if (etykieta.startsWith('pr:rozmiar-czesci:')) return { wynik: JSON.stringify({ baza: a, czubek: c, doRecenzji: 93 }), kontraktBota: JSON.stringify({ plik: true, odstepstwa: [], ostrzezenia: [] }) }
      if (etykieta.startsWith('pr:czesc-')) return { status: 'OK', galaz: czesc === 1 ? 'feature/x-cz1' : 'feature/x', konflikty: [], rebase: czesc === 1 ? 'nie-dotyczy' : 'wykonany', walidacja: czesc === 1 ? 'nie-dotyczy' : 'PASS', push: true, pushDetal: 'OK' }
      return { bramka: 'OK', branch: 'feature/x', prUtworzony: true, prNumer: 4, prUrl: 'u', headRefOid: c, formatowanie: czesc === 1 ? '' : ZASTANE }
    })
    return { wynik, prompt: wywolania.at(-1)?.prompt ?? '' }
  }
  for (const czesc of [undefined, 2]) {
    const { wynik, prompt } = await start(czesc)
    assert.equal(wynik.status, 'OK')
    assert.ok(prompt.indexOf('formatowanie.mjs --zadanie x') !== -1 && prompt.indexOf('formatowanie.mjs --zadanie x') < prompt.indexOf('GALAZ NA GITHUBIE (po'))
    assert.match(wynik.uwagaFormatu, /spoza zadania: 3/)
  }
  const pierwsza = await start(1)
  assert.deepEqual([pierwsza.wynik.status, pierwsza.wynik.uwagaFormatu], ['OK', null])
  assert.doesNotMatch(pierwsza.prompt, /formatowanie\.mjs/)
})
