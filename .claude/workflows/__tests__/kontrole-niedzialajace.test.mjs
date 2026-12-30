// Podsumowanie zadania i kroki koncowe wymieniaja kontrole, ktore nie dzialaly (paczka 4). Dashboard i Exam Platform przeszly wiele
// zadan bez kontroli martwego kodu, bo status `brak` konczyl sie na wyniku fazy.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const KATALOG = dirname(fileURLToPath(import.meta.url))
const zrodlo = readFileSync(resolve(KATALOG, '../dev-autopilot-wf.js'), 'utf8')
const execute = readFileSync(resolve(KATALOG, '../dev-docs-execute-wf.js'), 'utf8')

const poczatek = zrodlo.indexOf('const NAZWY_KONTROLI')
const koniec = zrodlo.indexOf('\nlet complete = null')
assert.ok(poczatek > 0 && koniec > poczatek, 'kotwice testu wymagaja aktualizacji')
// eslint-disable-next-line no-new-func -- ekstrakcja z pliku workflowu tego repo, nie z inputu
const { NAZWY_KONTROLI, kontroleDoStanu, kontroleNiedzialajace: zeStanu, sekcjaKontroli } = new Function(`${zrodlo.slice(zrodlo.indexOf('// ── Kontrole fazy w stanie'), zrodlo.indexOf('// ── Koniec kontroli fazy w stanie'))}
${zrodlo.slice(poczatek, koniec)}\nreturn { NAZWY_KONTROLI, kontroleDoStanu, kontroleNiedzialajace, sekcjaKontroli }`)()
// Droga z runu: wynik bramek domkniecia -> skrot w stanie fazy -> sekcja podsumowania.
const kontroleNiedzialajace = (/** @type {{ faza: number, bramki?: Record<string, object> | null }[]} */ fazy) => zeStanu(fazy.map((f) => ({ numer: f.faza, kontrole: kontroleDoStanu(f.bramki) })))

const b = (/** @type {string} */ status, /** @type {Record<string, string | null>} */ reszta = {}) => ({ status, sekundy: 0, trafienia: 0, ...reszta })

test('brak narzedzia w calym zadaniu i pad w jednej fazie = pozycje z powodem; kontrola, ktora gdzies pobiegla, nie jest brakiem', () => {
  const kontrole = kontroleNiedzialajace([
    { faza: 1, bramki: { eslint: b('brak', { powod: 'brak eslint' }), knip: b('brak', { powod: 'brak node_modules/.bin/knip' }), sizeLimit: b('ok'), stryker: b('pominieta'), akceptacja: b('brak') } },
    { faza: 2, bramki: { eslint: b('ok'), knip: b('brak'), sizeLimit: b('blad', { powod: 'size:\n  0 B' }), stryker: b('pominieta'), akceptacja: b('brak') } },
    { faza: 3, bramki: null },
  ])
  assert.deepEqual(kontrole, [
    { nazwa: 'martwy kod', opis: 'nie działała w żadnej fazie (brak node_modules/.bin/knip)' },
    { nazwa: 'rozmiar strony', opis: 'kontrola padła w fazie 2 (size: 0 B)' },
  ])
  const sekcja = sekcjaKontroli(kontrole)
  assert.match(sekcja, /^## Kontrole, które nie działały\n/)
  assert.match(sekcja, /^- martwy kod: nie działała w żadnej fazie \(brak node_modules\/\.bin\/knip\)$/m)
  assert.match(sekcja, /doctor\.sh`\. Pozostałe [^\n]*„Bramki domknięcia”\.\n$/)
})

test('pad naprawiony w drugim przebiegu, same pominiecia i run bez faz z bramkami = bez sekcji', () => {
  const kontrole = kontroleNiedzialajace([{ faza: 1, bramki: { typecheck: b('blad', { poNaprawie: 'ok' }), knip: b('pominieta'), eslint: b('porazka', { poNaprawie: 'ok' }) } }])
  assert.deepEqual(kontrole, [])
  assert.equal(sekcjaKontroli(kontrole), '')
  assert.deepEqual(kontroleNiedzialajace([{ faza: 1, bramki: null }, { faza: 2 }]), [])
})

test('kazda bramka domkniecia ma nazwe dla czlowieka, a domkniecie oddaje powod', () => {
  const nazwy = /const NAZWY_BRAMEK = \[([^\]]+)\]/.exec(execute)?.[1].match(/\w+/g)
  assert.deepEqual(Object.keys(NAZWY_KONTROLI), nazwy)
  assert.match(execute, /przy statusie brak albo blad\n\s+w ktorymkolwiek przebiegu takze powod 1:1/)
  assert.match(execute, /^ {4}powod: \{ type: 'string'/m)
  assert.match(zrodlo, /bramkiFazy = exec\.bramki \|\| null/)
})

test('skrot kontroli w stanie: awarie i brak narzedzia z powodem, zielone tylko tam, gdzie rozstrzygaja o braku', () => {
  assert.deepEqual(kontroleDoStanu({
    eslint: b('porazka', { poNaprawie: 'ok' }), knip: b('brak', { powod: `brak\n${'x'.repeat(400)}` }), akceptacja: b('brak'), kopie: b('ok'), migracje: b('blad', { powod: 'git: kod 1' }), stryker: b('pominieta'), stack: null,
  }), [
    { nazwa: 'eslint', status: 'ok' }, { nazwa: 'knip', status: 'brak', powod: `brak ${'x'.repeat(295)}` }, { nazwa: 'migracje', status: 'blad', powod: 'git: kod 1' },
  ])
  assert.deepEqual([kontroleDoStanu(null), zeStanu([{ numer: 1 }])], [[], []], 'stan sprzed tej zmiany nie ma pola')
})
