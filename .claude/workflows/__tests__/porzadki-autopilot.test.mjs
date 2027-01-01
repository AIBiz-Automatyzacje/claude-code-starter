// Krok porzadkow przed walidacja koncowa: caly autopilot na atrapach agentow.
//
// Uruchomienie:  node --test .claude/workflows/__tests__/porzadki-autopilot.test.mjs
//
// DLACZEGO: to jedyne miejsce, w ktorym autopilot sam usuwa kod na koncu zadania. Zmiana bez potwierdzenia kontroli, ktora zostaje w kodzie,
// albo awaria porzadkow, ktora zatrzymuje gotowe zadanie, jest gorsza niz kopia na liscie znanych problemow.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

import { uruchomWorkflow } from './atrapy-workflowow.mjs'

/** @typedef {Record<string, any>} Obiekt */

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const TEMAT = 'refactor(x): porzadki — pozycja'
const COMMIT_A = { sha: A, temat: `${TEMAT} 1: usunieto stara sume` }
const COMMIT_B = { sha: B, temat: `${TEMAT} 2: wspolna funkcja kopiowania` }
const ZIELONA = { wynik: 'PASS', typecheck: 'PASS', testy: 'PASS 10/10', build: 'PASS', stanZapisany: true }
const CZERWONA = { wynik: 'FAIL', typecheck: 'FAIL', testy: 'FAIL', build: 'PASS', bledy: ['brak eksportu'], stanZapisany: true }

const linia = (/** @type {unknown} */ dane) => ({ kod: 0, stdout: JSON.stringify(dane), stanZapisany: true })
const kandydaci = (/** @type {Obiekt} */ pola = {}) => linia({ status: 'nowe', ocenione: false, pozycje: 2, pozaLimitem: 0, knip: 'ok', commity: [], niecofniete: [], ...pola })
const domkniete = (/** @type {Obiekt} */ pola = {}) => linia({ status: 'ok', powod: null, commity: [], cofniete: [], niecofniete: [], linie: { dodane: 2, usuniete: 30 }, kopie: [], obce: [], ...pola })
const pozycja = (/** @type {number} */ nr, /** @type {Obiekt} */ pola = {}) => ({ nr, wynik: 'zrobione', co: `kod ${nr}`, commit: 'abc1234', powod: 'bez uzyc', ...pola })
const ZMIANY = { pozycje: [pozycja(1), pozycja(2)] }
const ocena = (/** @type {string} */ sha, werdykt = 'zostaje', dowod = 'bez uzyc') => ({ sha, werdykt, dowod })

/** @param {Obiekt} agenci  etykieta → odpowiedz albo kolejne odpowiedzi (tablica) @param {string} [walidacja] stan walidacji na starcie */
async function autopilot(agenci, walidacja = 'pending') {
  /** @type {Obiekt} */
  let complete = {}
  const kolejki = new Map(Object.entries(agenci).map(([e, o]) => [e, Array.isArray(o) ? [...o] : null]))
  const { wynik, wywolania, logi } = await uruchomWorkflow('dev-autopilot-wf', 'docs/active/x', (etykieta) => {
    const kolejka = kolejki.get(etykieta)
    if (kolejka) return kolejka.shift()
    if (etykieta in agenci) return agenci[etykieta]
    if (etykieta === 'bootstrap') {
      return {
        nazwaZadania: 'x', branch: { aktualny: 'a', wymagany: 'a', zgodny: true }, bazaZielona: { sha: 'abc1234', wynik: 'PASS' }, zrodloStanu: 'state-json', rozbieznosci: [],
        wejscie: { zmiany: [], doctorKod: 0, doctorWynik: '', kodJakPrzyTescie: true, decyzje: { glowna: null, katalog: false, linie: [] }, blokery: { checklista: null, blokery: [] } },
        fazy: [1, 2].map((numer) => ({ numer, nazwa: `Faza ${numer}`, execute: 'done', review: 'done', fix: 'none', otwarteFindingi: [], baza: A })),
        zakonczenie: { walidacja, complete: 'pending', compound: 'done' },
      }
    }
    if (etykieta === 'e2e:start') return { status: 'pominieto', scenariusze: 0, figmaScreens: false, envE2e: false, bazaE2e: false, serwer: 'brak', url: null, log: null, bledy: [], detal: '', naprawa: '', stdout: null, stanZapisany: true }
    if (etykieta === 'warmup:vitest') return { status: 'pominieto', detal: '' }
    if (etykieta === 'stan:zapis') return { zapisano: true, poprawnyJson: true }
    if (etykieta.startsWith('decyzje:zapis')) return { zapisano: true, commit: 'abc1234' }
    if (etykieta === 'walidacja-koncowa') return ZIELONA
    return null
  }, (nazwa, args) => {
    if (nazwa !== 'dev-docs-complete-wf') return null
    complete = args
    return { archiwum: 'docs/completed/x', commit: 'abc1234', smokeStatus: 'brak-pozycji' }
  })
  const etykiety = wywolania.map((w) => w.etykieta)
  return { wynik, logi, etykiety, kroki: etykiety.filter((e) => /^(porzadki|walidacja|decyzje)/.test(e)), sekcja: complete.sekcjaOgrodu ?? '',
    decyzje: wywolania.filter((w) => w.etykieta.startsWith('decyzje:')).map((w) => w.prompt).join('\n'),
    prompt: (/** @type {string} */ e) => wywolania.find((w) => w.etykieta === e)?.prompt ?? '' }
}

test('porzadki biegna przed walidacja: zostaja tylko commity potwierdzone, a podsumowanie mowi, co zniklo i co wrocilo', async () => {
  const r = await autopilot({
    'porzadki:kandydaci': kandydaci({ pozaLimitem: 3 }),
    'porzadki:zmiany': { pozycje: [pozycja(1), pozycja(2), pozycja(3, { wynik: 'zostawione', commit: null, co: 'mapa trybow', powod: 'nazwa czytana z konfiguracji' })] },
    'porzadki:kontrola': { commity: [ocena(A), ocena(B, 'cofnij', 'src/b.ts:4 ma inny limit')] },
    'porzadki:domkniecie': domkniete({ commity: [COMMIT_A], cofniete: [COMMIT_B] }),
  })
  assert.deepEqual(r.kroki, ['porzadki:kandydaci', 'porzadki:zmiany', 'porzadki:kontrola', 'porzadki:domkniecie', 'walidacja-koncowa'])
  assert.match(r.prompt('porzadki:domkniecie'), new RegExp(`domknij --zadanie docs/active/x --zostaw ${A}\\n`))
  assert.deepEqual(r.wynik.porzadki, { status: 'ok', pozycje: 2, zrobione: 1, zostawione: 1, doDecyzji: 0, cofniete: 1, pozaLimitem: 3, linie: { dodane: 2, usuniete: 30 }, powod: null })
  assert.match(r.sekcja, /## Porządki\n[\s\S]*Zrobione \(usuniętych linii 30, dodanych 2\):\n- `aaaaaaaaa` pozycja 1: usunieto stara sume/)
  assert.match(r.sekcja, /Cofnięte, kod został bez zmian:\n- `bbbbbbbbb` pozycja 2: .*: src\/b\.ts:4 ma inny limit/)
  assert.match(r.sekcja, /Zostawione:\n- mapa trybow: nazwa czytana z konfiguracji[\s\S]*Poza limitem jednego zadania: 3\./)
})

test('brak pozycji kosztuje jednego taniego agenta i nie zostawia sekcji w podsumowaniu; po zamknietej walidacji krok nie rusza', async () => {
  const pusty = await autopilot({ 'porzadki:kandydaci': kandydaci({ pozycje: 0 }) })
  assert.deepEqual(pusty.kroki, ['porzadki:kandydaci', 'walidacja-koncowa'])
  assert.deepEqual([pusty.wynik.status, pusty.wynik.porzadki.status, pusty.sekcja.includes('Porządki')], ['OK', 'bez-pozycji', false])
  const poWalidacji = await autopilot({}, 'done')
  assert.deepEqual([poWalidacji.kroki, poWalidacji.wynik.porzadki], [[], null])
})

test('kontrola bez wyniku dwa razy albo hash spoza formatu: do skryptu nie idzie zadne zatwierdzenie, wiec cofa wszystko', async () => {
  const bezKontroli = await autopilot({ 'porzadki:kandydaci': kandydaci(), 'porzadki:zmiany': ZMIANY, 'porzadki:domkniecie': domkniete({ cofniete: [COMMIT_A, COMMIT_B] }) })
  assert.deepEqual(bezKontroli.kroki, ['porzadki:kandydaci', 'porzadki:zmiany', 'porzadki:kontrola', 'porzadki:kontrola:retry', 'porzadki:domkniecie', 'walidacja-koncowa'])
  const zlyHash = await autopilot({ 'porzadki:kandydaci': kandydaci(), 'porzadki:zmiany': ZMIANY, 'porzadki:kontrola': { commity: [ocena('HEAD; rm -rf x')] }, 'porzadki:domkniecie': domkniete() })
  for (const r of [bezKontroli, zlyHash]) assert.doesNotMatch(r.prompt('porzadki:domkniecie'), /--zostaw/)
})

test('awaria kroku nie zatrzymuje zadania: nieczytelny skrypt, padniety agent zmian, domkniecie bez wyniku', async () => {
  const skrypt = await autopilot({ 'porzadki:kandydaci': { kod: 1, stdout: '{"status":"blad","powod":"manifest nieczytelny"}', stanZapisany: true } })
  assert.deepEqual([skrypt.wynik.status, skrypt.kroki, skrypt.wynik.porzadki.powod], ['OK', ['porzadki:kandydaci', 'walidacja-koncowa'], 'manifest nieczytelny'])
  assert.match(skrypt.sekcja, /Porządki się nie odbyły \(manifest nieczytelny\)/)

  const zmiany = await autopilot({ 'porzadki:kandydaci': kandydaci(), 'porzadki:domkniecie': domkniete({ cofniete: [COMMIT_A] }) })
  assert.deepEqual([zmiany.wynik.status, zmiany.wynik.porzadki.status, zmiany.wynik.porzadki.cofniete], ['OK', 'przerwane', 1])
  assert.match(zmiany.prompt('porzadki:domkniecie'), /--od-nowa/)

  const domkniecie = await autopilot({ 'porzadki:kandydaci': kandydaci(), 'porzadki:zmiany': ZMIANY, 'porzadki:kontrola': { commity: [ocena(A)] } })
  assert.deepEqual([domkniecie.wynik.status, domkniecie.wynik.porzadki.status], ['OK', 'blad'])
})

test('kod wymagany planem bez uzycia i commit, ktorego nie dalo sie cofnac, trafiaja do decyzji operatora', async () => {
  const r = await autopilot({
    'porzadki:kandydaci': kandydaci(),
    'porzadki:zmiany': { pozycje: [pozycja(1), pozycja(2, { wynik: 'do-decyzji', commit: null, powod: 'src/eksport.ts:3 — plan wymaga eksportu CSV, a zaden ekran go nie wola' })] },
    'porzadki:kontrola': { commity: [ocena(A, 'cofnij', 'uzywane')] },
    'porzadki:domkniecie': linia({ status: 'konflikt', powod: 'git revert: konflikt', commity: [COMMIT_A], cofniete: [], niecofniete: [COMMIT_A], linie: null, kopie: ['/repo/.git/porzadki-x-kopia-1'], obce: [{ sha: B, temat: 'chore: sprzatanie' }] }),
  })
  assert.deepEqual(r.kroki.slice(0, 7), ['porzadki:kandydaci', 'porzadki:zmiany', 'decyzje:zapis:faza-2', 'porzadki:kontrola', 'porzadki:domkniecie', 'decyzje:zapis:faza-2', 'decyzje:zapis:faza-2'],
    'pytanie z planu zapisane przed kontrola: run ubity dalej go nie zgubi')
  assert.match(r.decyzje, /\[DECYZJA · faza 2 · porządki\] src\/eksport\.ts:3[\s\S]*\] commit aaaaaaaaa[^\n]*kontrola go nie potwierdzila[\s\S]*\] commit bbbbbbbbb \(„chore: sprzatanie”\) powstal w trakcie porzadkow/)
  assert.match(r.sekcja, /Bez potwierdzenia, a[^\n]*:\n- `aaaaaaaaa`/)
  assert.match(r.sekcja, /odłożone na tym komputerze[^\n]*:\n- `\/repo\/\.git\/porzadki-x-kopia-1`/)
  assert.match(r.sekcja, /Do Twojej decyzji[^\n]*:\n- src\/eksport\.ts:3/)
  assert.doesNotMatch(r.sekcja, /Zrobione/)
})

const PO_PORZADKACH = {
  'porzadki:kandydaci': kandydaci(), 'porzadki:zmiany': ZMIANY, 'porzadki:kontrola': { commity: [ocena(A), ocena(B)] },
  'porzadki:domkniecie': domkniete({ commity: [COMMIT_B, COMMIT_A] }), 'porzadki:cofniecie': domkniete({ cofniete: [COMMIT_B, COMMIT_A], linie: { dodane: 0, usuniete: 0 } }),
}

test('czerwona walidacja po porzadkach cofa je i biegnie drugi raz; zielona druga konczy zadanie', async () => {
  const r = await autopilot({ ...PO_PORZADKACH, 'walidacja-koncowa': CZERWONA, 'walidacja-koncowa:retry': ZIELONA })
  assert.deepEqual(r.kroki.slice(-3), ['walidacja-koncowa', 'porzadki:cofniecie', 'walidacja-koncowa:retry'])
  assert.deepEqual([r.wynik.status, r.wynik.porzadki.status, r.wynik.porzadki.zrobione, r.wynik.porzadki.cofniete], ['OK', 'cofniete-po-walidacji', 0, 2])
  assert.match(r.sekcja, /Cofnięte, kod został bez zmian:\n(?:.*pełne testy po porządkach były czerwone \(typecheck\)\n){2}/)
  assert.match(r.prompt('walidacja-koncowa'), /niczego nie naprawiasz/, 'naprawa w pierwszym przebiegu zablokowalaby cofniecie konfliktem')
  assert.match(r.prompt('walidacja-koncowa:retry'), /DRUGI PRZEBIEG[\s\S]*sa juz cofniete/)
  assert.doesNotMatch(r.prompt('walidacja-koncowa:retry'), /niczego nie naprawiasz/)
})

const padniety = (/** @type {string} */ powtorka, plik = 'src/menu.test.tsx', nazwa = 'menu > otwiera sie') => ({ plik, test: nazwa, powtorka })

// Ocena zewnetrzna 1.01.2027 (A3): przy wynik=PASS czerwony build nie cofal porzadkow, ktore go popsuly.
test('wynik PASS obok czerwonego builda cofa porzadki tak samo jak FAIL', async () => {
  const r = await autopilot({ ...PO_PORZADKACH, 'walidacja-koncowa': { ...ZIELONA, build: 'FAIL' }, 'walidacja-koncowa:retry': ZIELONA })
  assert.deepEqual(r.kroki.slice(-3), ['walidacja-koncowa', 'porzadki:cofniecie', 'walidacja-koncowa:retry'])
  assert.equal(r.wynik.status, 'OK')
})

test('losowy test nie cofa porzadkow i trafia do „Niestabilne testy”; test, ktory pada takze w powtorce, cofa je i ma nazwe w podsumowaniu', async () => {
  const losowy = await autopilot({ ...PO_PORZADKACH, 'walidacja-koncowa': { ...ZIELONA, testyPadniete: [padniety('przeszedl')] } })
  assert.deepEqual([losowy.wynik.status, losowy.wynik.porzadki.status, losowy.wynik.niestabilneTesty], ['OK', 'ok', ['src/menu.test.tsx']])
  assert.ok(!losowy.kroki.includes('porzadki:cofniecie'))
  assert.match(losowy.sekcja, /Zrobione[\s\S]*## Niestabilne testy[\s\S]*`src\/menu\.test\.tsx` \(„menu > otwiera sie”\)/)

  const trwaly = await autopilot({ ...PO_PORZADKACH, 'walidacja-koncowa:retry': ZIELONA,
    'walidacja-koncowa': { ...ZIELONA, wynik: 'FAIL', testy: 'FAIL 8/10', testyPadniete: [padniety('przeszedl', 'src/los.test.ts', 'los'), padniety('padl')] } })
  assert.deepEqual([trwaly.wynik.porzadki.status, trwaly.wynik.niestabilneTesty], ['cofniete-po-walidacji', ['src/los.test.ts']])
  assert.match(trwaly.sekcja, /były czerwone \(test „menu > otwiera sie” w src\/menu\.test\.tsx\)\n/, 'losowy test nie jest podany jako przyczyna')
})

test('wynik PASS obok testu, ktory padl takze w powtorce, to FAIL; losowy test obok nieodegranego [E2E] nie cofa porzadkow', async () => {
  const sprzeczny = await autopilot({ 'porzadki:kandydaci': kandydaci({ pozycje: 0 }), 'walidacja-koncowa': { ...ZIELONA, testyPadniete: [padniety('padl')] } })
  assert.equal(sprzeczny.wynik.status, 'STOP')
  assert.match(sprzeczny.wynik.naprawa, /menu > otwiera sie/)
  for (const zle of [{ testyPadniete: [padniety('nie-sprawdzono')] }, { testy: 'FAIL 9/10' }]) {
    assert.equal((await autopilot({ 'porzadki:kandydaci': kandydaci({ pozycje: 0 }), 'walidacja-koncowa': { ...ZIELONA, ...zle } })).wynik.status, 'STOP')
  }
  const naprawiony = await autopilot({ 'porzadki:kandydaci': kandydaci({ pozycje: 0 }), 'walidacja-koncowa': { ...ZIELONA, testyPadniete: [padniety('naprawiony')] } })
  assert.deepEqual([naprawiony.wynik.status, naprawiony.wynik.niestabilneTesty], ['OK', []], 'udana naprawa z kroku 4 nie zatrzymuje zadania i nie jest losowa')
  const e2e = await autopilot({ ...PO_PORZADKACH, 'walidacja-koncowa': { ...ZIELONA, wynik: 'FAIL', testy: '9/10', testyPadniete: [padniety('przeszedl')], e2eNieuruchomione: ['- [ ] Test: [E2E] `a`'], e2eFazy: [1] } })
  assert.deepEqual([e2e.wynik.status, e2e.kroki.includes('porzadki:cofniecie')], ['STOP', false])
})

test('wynik FAIL, a padly tylko testy losowe: JS zostawia porzadki; inny blad obok losowego testu dalej je cofa', async () => {
  const czerwona = { ...ZIELONA, wynik: 'FAIL', testy: 'FAIL 9/10', testyPadniete: [padniety('przeszedl')] }
  const losowy = await autopilot({ ...PO_PORZADKACH, 'walidacja-koncowa': czerwona })
  assert.deepEqual([losowy.wynik.status, losowy.wynik.porzadki.status], ['OK', 'ok'])
  const E2E = { e2eNieuruchomione: ['- [ ] Test: [E2E] `a`'], e2eFazy: [1] }
  for (const pola of [{}, E2E]) {
    const inny = await autopilot({ ...PO_PORZADKACH, 'walidacja-koncowa': { ...czerwona, ...pola, bledy: ['1 scenariuszy [E2E] nieuruchomionych', 'src/b.test.ts: brak eksportu suma'] }, 'walidacja-koncowa:retry': ZIELONA })
    assert.equal(inny.wynik.porzadki.status, 'cofniete-po-walidacji')
  }
})

test('czerwona walidacja, a cofniecie sie nie udaje: druga walidacja naprawia, a commity ida do decyzji z prawdziwym powodem', async () => {
  const r = await autopilot({ ...PO_PORZADKACH, 'walidacja-koncowa': CZERWONA, 'walidacja-koncowa:retry': ZIELONA,
    'porzadki:cofniecie': domkniete({ status: 'konflikt', powod: 'git revert: konflikt', commity: [COMMIT_B, COMMIT_A], niecofniete: [COMMIT_B, COMMIT_A] }) })
  assert.equal(r.wynik.status, 'OK')
  assert.match(r.prompt('walidacja-koncowa:retry'), /nie udalo sie cofnac/)
  assert.match(r.decyzje, /commit bbbbbbbbb[^\n]*pelne testy byly czerwone \(typecheck\)/)
  assert.doesNotMatch(r.sekcja, /Zrobione/)
})

test('domkniecie bez wyniku: commity sa niepewne, wiec czerwona walidacja je cofa, a przy zielonej pyta operatora', async () => {
  const bezDomkniecia = { ...PO_PORZADKACH, 'porzadki:domkniecie': [null, null] }
  const zielona = await autopilot(bezDomkniecia)
  assert.deepEqual([zielona.wynik.status, zielona.wynik.porzadki.status], ['OK', 'blad'])
  assert.match(zielona.decyzje, /nie wiadomo, czy te bez potwierdzenia/)
  assert.match(zielona.sekcja, /nie wiadomo, czy cofnął/)
  assert.doesNotMatch(zielona.sekcja, /się nie odbyły/)
  const czerwona = await autopilot({ ...bezDomkniecia, 'walidacja-koncowa': CZERWONA, 'walidacja-koncowa:retry': ZIELONA })
  assert.deepEqual([czerwona.kroki.slice(-3), czerwona.decyzje, czerwona.wynik.porzadki.status], [['walidacja-koncowa', 'porzadki:cofniecie', 'walidacja-koncowa:retry'], '', 'cofniete-po-walidacji'])
})

test('czerwona takze po cofnieciu: zwykly STOP z bledami drugiej walidacji', async () => {
  const r = await autopilot({ ...PO_PORZADKACH, 'walidacja-koncowa': CZERWONA, 'walidacja-koncowa:retry': { ...CZERWONA, bledy: ['stary blad'] } })
  assert.equal(r.wynik.status, 'STOP')
  assert.match(r.wynik.naprawa, /stary blad/)
  assert.equal(r.wynik.porzadki.status, 'cofniete-po-walidacji')
})

test('sam niezaznaczony scenariusz [E2E] nie cofa porzadkow; czerwona bez porzadkow nie uruchamia drugiej walidacji', async () => {
  const e2e = await autopilot({ ...PO_PORZADKACH, 'walidacja-koncowa': { ...ZIELONA, wynik: 'FAIL', e2eNieuruchomione: ['- [ ] Test: [E2E] `a`'], e2eFazy: [1] } })
  const bezPorzadkow = await autopilot({ 'porzadki:kandydaci': kandydaci({ pozycje: 0 }), 'walidacja-koncowa': CZERWONA })
  for (const r of [e2e, bezPorzadkow]) {
    assert.equal(r.wynik.status, 'STOP')
    assert.ok(!r.kroki.includes('porzadki:cofniecie') && !r.kroki.includes('walidacja-koncowa:retry'))
  }
})

test('wznowienie: przerwana kontrola biegnie bez ponownych zmian, a ocenione porzadki ida prosto do walidacji i dalej da sie je cofnac', async () => {
  const przerwane = await autopilot({ ...PO_PORZADKACH, 'porzadki:kandydaci': kandydaci({ status: 'wznowione', commity: [COMMIT_B, COMMIT_A] }) })
  assert.deepEqual(przerwane.kroki, ['porzadki:kandydaci', 'porzadki:kontrola', 'porzadki:domkniecie', 'walidacja-koncowa'])
  const ocenione = await autopilot({ ...PO_PORZADKACH, 'porzadki:kandydaci': kandydaci({ status: 'wznowione', ocenione: true, commity: [COMMIT_B, COMMIT_A] }), 'walidacja-koncowa': CZERWONA, 'walidacja-koncowa:retry': ZIELONA })
  assert.deepEqual(ocenione.kroki, ['porzadki:kandydaci', 'walidacja-koncowa', 'porzadki:cofniecie', 'walidacja-koncowa:retry'])
  const bezPozycji = await autopilot({ ...PO_PORZADKACH, 'porzadki:kandydaci': kandydaci({ status: 'wznowione', pozycje: 0, commity: [COMMIT_A] }) })
  assert.ok(bezPozycji.kroki.includes('porzadki:kontrola'), 'punkt odtworzony z historii nie zna pozycji, a commity i tak czekaja na kontrole')
  const niecofniete = await autopilot({ 'porzadki:kandydaci': kandydaci({ status: 'wznowione', ocenione: true, commity: [COMMIT_B, COMMIT_A], niecofniete: [COMMIT_B] }) })
  assert.match(niecofniete.sekcja, /Zrobione:\n- `aaaaaaaaa`[^\n]*\n\nBez potwierdzenia[^\n]*\n- `bbbbbbbbb`/)
})

test('temat commita z polecenia zgadza sie z tematem, po ktorym skrypt rozpoznaje commity do cofniecia', async () => {
  const { poczatekTematu } = await import('../../scripts/porzadki/punkt.mjs')
  const r = await autopilot({ 'porzadki:kandydaci': kandydaci() })
  assert.ok(r.prompt('porzadki:zmiany').includes(`commit \`${poczatekTematu('x')} — pozycja`))
  const skrypt = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../scripts/porzadki/porzadki.mjs'), 'utf8')
  for (const opcja of ['--zostaw', '--od-nowa', '--powod', 'kandydaci', 'lista', 'domknij']) assert.ok(skrypt.includes(opcja), opcja)
})
