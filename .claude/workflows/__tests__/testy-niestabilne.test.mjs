// Testy niestabilne w dev-autopilot-wf.js (punkt 8): zbieranie adnotacji flake-infra z wynikow agentow, odczyt wyniku skryptu
// .claude/scripts/telemetria/niestabilne.mjs, sekcja podsumowania, wpiecie w run (wynik, STOP, archiwizacja, nastepne kroki).
//
// Uruchomienie:  node --test .claude/workflows/__tests__/testy-niestabilne.test.mjs

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { PROG_RUNOW } from '../../scripts/telemetria/niestabilne.mjs'
import { klasaRoli, rola } from '../../scripts/telemetria/role.mjs'

const KATALOG = dirname(fileURLToPath(import.meta.url))
const zrodlo = readFileSync(resolve(KATALOG, '../dev-autopilot-wf.js'), 'utf8')

/** @param {string} start @param {string} koniec */
function blok(start, koniec) {
  const a = zrodlo.indexOf(start)
  const b = zrodlo.indexOf(koniec)
  assert.ok(a !== -1 && b > a, `kotwice ${start}`)
  return zrodlo.slice(a, b)
}

const SCHEMAT = { type: 'object' }

/** @param {(prompt: string, opcje: Record<string, unknown>) => unknown} agent */
function zaladuj(agent = () => null) {
  /** @type {string[]} */
  const logi = []
  // eslint-disable-next-line no-new-func -- ekstrakcja bloku z pliku workflowu tego repo, nie z inputu
  const f = new Function('agent', 'log', 'OGROD_POMIAR', `${blok('// ── Testy niestabilne (punkt 8)', '// ── Koniec testow niestabilnych')}
return { plikiFlakeInfra, odnotujFlaki, niestabilnePrompt, niestabilneZWyniku, sekcjaNiestabilnych, testyNiestabilne, odnotujLosowe }`)
  return { ...f(agent, (/** @type {string} */ t) => logi.push(t), SCHEMAT), logi }
}

/** @param {unknown} dane @param {number} [kod] */
const wynikAgenta = (dane, kod = 0) => ({ kod, stdout: JSON.stringify(dane), stderr: '' })

test('plikiFlakeInfra: pliki z adnotacji w dowolnym polu wyniku, bez powtorzen; placeholder, „brak” i znaki powloki odrzucone', () => {
  const { plikiFlakeInfra } = zaladuj()
  const wynik = {
    testy: 'PASS 140/142; flake-infra: src/a.test.ts (PASS w izolacji); flake-infra: `src/b.spec.tsx` (PASS w izolacji)',
    odchylenia: ['flake-infra: src/a.test.ts (PASS w izolacji)'],
    inne: 'flake-infra: <plik> (PASS w izolacji); flake-infra: brak; flake-infra: x.ts;rm -rf .; flake-infra: $(id).ts',
  }
  assert.deepEqual(plikiFlakeInfra(wynik), ['src/a.test.ts', 'src/b.spec.tsx', 'x.ts'])
  assert.deepEqual(plikiFlakeInfra(null), [])
  assert.deepEqual(plikiFlakeInfra({ testy: 'PASS 12/12' }), [])
})

test('odnotujFlaki: zbior runu bez powtorzen, log tylko przy nowym pliku', () => {
  const { odnotujFlaki, logi } = zaladuj()
  const zbior = new Set()
  odnotujFlaki(zbior, { testy: 'flake-infra: src/a.test.ts (PASS w izolacji)' }, 'execute fazy 1')
  odnotujFlaki(zbior, { testy: 'flake-infra: src/a.test.ts (PASS w izolacji)' }, 'walidacja koncowa')
  assert.deepEqual([...zbior], ['src/a.test.ts'])
  assert.equal(logi.length, 1)
  assert.match(logi[0], /src\/a\.test\.ts \(execute fazy 1\)/)
})

test('niestabilneZWyniku: null, zly JSON, blad skryptu, niekomplet = blad; komplet = pliki', () => {
  const { niestabilneZWyniku } = zaladuj()
  assert.equal(niestabilneZWyniku(null).blad, 'agent pomiaru zwrocil null')
  assert.match(niestabilneZWyniku({ kod: 0, stdout: '{"pliki":', stderr: '' }).blad, /nie jest JSON/)
  assert.equal(niestabilneZWyniku(wynikAgenta({ blad: 'zly plik' }, 1)).blad, 'zly plik')
  assert.equal(niestabilneZWyniku(wynikAgenta({ pliki: [{ plik: 'a.test.ts', runy: '2', doNaprawy: true }] })).blad, 'wynik skryptu bez kompletu pol')
  const ok = niestabilneZWyniku(wynikAgenta({ projekt: 'p', prog: 2, pliki: [{ plik: 'a.test.ts', runy: 2, ostatni: null, doNaprawy: true }] }))
  assert.deepEqual([ok.blad, ok.pliki?.[0].plik], ['', 'a.test.ts'])
})

test('odnotujLosowe: nazwy zebrane na pliku; sciezka z nawiasami trasy przechodzi, znaki powloki nie trafiaja do polecenia', () => {
  const { odnotujLosowe, logi } = zaladuj()
  const [losowe, zbior] = [new Map(), new Set()]
  const t = (/** @type {string} */ plik, /** @type {string} */ nazwa, powtorka = 'przeszedl') => ({ plik, test: nazwa, powtorka })
  odnotujLosowe(losowe, zbior, { wynik: 'PASS', testyPadniete: [t('app/(a)/[id].test.tsx', 'jeden'), t('app/(a)/[id].test.tsx', 'dwa\n  linie'), t("x';rm -rf .;'.ts", 'zly')] })
  odnotujLosowe(losowe, zbior, null)
  assert.deepEqual([[...zbior], [...losowe]], [['app/(a)/[id].test.tsx'], [['app/(a)/[id].test.tsx', ['jeden', 'dwa linie']]]])
  assert.equal(logi.length, 3, 'plik odrzucony z listy zostaje w logu')
})

test('sekcja: pusta bez flake\'ow; z liczbami i „do naprawy”; przy bledzie pliki bez liczb i polecenie reczne; procedura bez ponawiania', () => {
  const { sekcjaNiestabilnych } = zaladuj()
  assert.equal(sekcjaNiestabilnych([], null, ''), '')
  const s = sekcjaNiestabilnych(['src/a.test.ts', 'src/b.test.ts'], [
    { plik: 'src/a.test.ts', runy: 3, doNaprawy: true }, { plik: 'src/b.test.ts', runy: 1, doNaprawy: false },
  ], '')
  assert.match(s, /^## Niestabilne testy\n/)
  assert.match(s, /- `src\/a\.test\.ts`: 3 runy — do naprawy\n/)
  assert.match(s, /- `src\/b\.test\.ts`: 1 run\n/)
  assert.match(s, /Bez sleepów, ponawiania do skutku i cichego pomijania testu/)
  const b = sekcjaNiestabilnych(['src/a.test.ts'], null, 'agent pomiaru zwrocil null')
  assert.match(b, /`src\/a\.test\.ts`/)
  assert.match(b, /Liczby runów nie powstały: agent pomiaru zwrocil null\. Ręcznie: `node \.claude\/scripts\/telemetria\/niestabilne\.mjs`/)
})

test('testyNiestabilne: bez flake\'ow bez agenta; z flake\'ami jeden agent pomiaru z poleceniem skryptu i lista do naprawy', async () => {
  /** @type {Array<{ prompt: string, opcje: Record<string, unknown> }>} */
  const wywolania = []
  const { testyNiestabilne } = zaladuj((prompt, opcje) => {
    wywolania.push({ prompt, opcje })
    return wynikAgenta({ projekt: 'p', prog: 2, pliki: [{ plik: 'src/a.test.ts', runy: 2, ostatni: null, doNaprawy: true }, { plik: 'src/c.test.ts', runy: 1, ostatni: null, doNaprawy: false }] })
  })
  assert.deepEqual(await testyNiestabilne([]), { sekcja: '', doNaprawy: [] })
  assert.equal(wywolania.length, 0)
  const w = await testyNiestabilne(['src/a.test.ts', 'src/c.test.ts'])
  assert.deepEqual(w.doNaprawy, [{ plik: 'src/a.test.ts', runy: 2 }])
  assert.match(w.sekcja, /do naprawy/)
  assert.equal(wywolania.length, 1)
  assert.match(wywolania[0].prompt, /node \.claude\/scripts\/telemetria\/niestabilne\.mjs --biezace 'src\/a\.test\.ts,src\/c\.test\.ts'/)
  assert.deepEqual([wywolania[0].opcje.agentType, wywolania[0].opcje.label, wywolania[0].opcje.schema], ['klasa-mechaniczny-pomiar', 'niestabilne:pomiar', SCHEMAT])
  assert.equal('effort' in wywolania[0].opcje, false, 'haiku bez efortu (klasy-rol)')
  assert.deepEqual([rola('niestabilne:pomiar'), klasaRoli(rola('niestabilne:pomiar'))], ['niestabilne:pomiar', 'mechaniczny'])
})

test('wpiecie w run: zbieranie po kazdym agencie z testami, wynik i STOP niosa liste, sekcja do podsumowania, nastepne kroki', () => {
  assert.equal(PROG_RUNOW, 2, 'sekcja i procedura mowia o dwoch runach')
  for (const zrodloFlakow of ['exec', 'review', 'fix', 'poprawka', 'walidacja']) {
    assert.match(zrodlo, new RegExp(`odnotujFlaki\\(flakiRunu, ${zrodloFlakow}, `), zrodloFlakow)
  }
  assert.ok(zrodlo.indexOf('const flakiRunu = new Set()') < zrodlo.indexOf('async function stopRun('), 'zbior przed pierwszym STOP-em')
  assert.match(zrodlo, /poleNiezapisanych\(decyzjeNiezapisane\), niestabilneTesty: \[\.\.\.flakiRunu\] \}/)
  assert.match(zrodlo, /niestabilneTesty: \[\.\.\.flakiRunu\],\n {2}testyDoNaprawy: niestabilne\.doNaprawy,/)
  assert.match(zrodlo, /sekcjaOgrodu: \[sekcjaKontroli\(kontrole\), sekcjaPorzadkow\(wynikPorzadkow\), ogrod\.sekcja, niestabilne\.sekcja, sekcjaTestowPrzedPoprawka\(stan\.fazy\)\]\.filter\(Boolean\)\.join\('\\n'\)/)
  assert.match(zrodlo, /flakeInfra: \{ type: 'array'/)
  // eslint-disable-next-line no-new-func -- ekstrakcja funkcji z pliku workflowu tego repo, nie z inputu
  const nastepneKroki = new Function(`${blok('function fazyNieOdegrane(', '\n// Pozycje zostawione operatorowi')}\nreturn nastepneKroki`)()
  const baza = { smoke: '', raporty: [], propozycjeBramek: [], czesc: null, zadanie: 'z', decyzjeZPliku: [], otwarte: null, smokeStatus: null, niezapisane: [], nieOdegraneZeStanu: [] }
  const kroki = nastepneKroki({ ...baza, niestabilne: [{ plik: 'src/a.test.ts', runy: 3 }] }).join('\n')
  assert.match(kroki, /testy niestabilne do naprawy \(1\): src\/a\.test\.ts \(runow z flake'iem: 3\) — napraw przyczyne albo usun test z zapisanym powodem, bez sleepow i ponawiania/)
  assert.doesNotMatch(nastepneKroki(baza).join('\n'), /niestabilne/)
})
