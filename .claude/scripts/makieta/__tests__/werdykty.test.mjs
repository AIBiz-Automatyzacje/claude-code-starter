// Ocena wizualna w liniach checklisty (`makieta.mjs werdykty`): polecenie jako prawdziwy proces na projekcie w katalogu
// tymczasowym — lista, zapis werdyktow z wejscia standardowego, decyzje o grupach, proba kontrolna i podsumowanie. Przyciski
// operatora („Zgodne”, „Odstępstwo OK”, „Zgłoś błąd”) i `poprawione` ida przez `zapiszDecyzje`, jak w narzedziu.

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import test from 'node:test'

import { punktyWizualne } from '../punkty.mjs'
import { dataLokalna, skrotSha1, zapiszDecyzje } from '../zapis-linii.mjs'

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'makieta.mjs')
const SMOKE = 'docs/operator/2026-12-18-sklep-smoke.md'
const PLAN = 'docs/plans/2026-12-01-001-feat-sklep-plan.md'
// Stały zegar dla testu i dla procesu CLI: data brana z systemu rozjeżdżała się z adnotacją, gdy przebieg trafił na północ.
const TERAZ = new Date(2026, 11, 18, 12)
const DZIS = dataLokalna(TERAZ)
const ZEGAR = `data:text/javascript,${encodeURIComponent(`const D = Date; globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(${TERAZ.getTime()}) } }`)}`

/** @typedef {{ status: number | null, stderr: string, json: any }} Wynik */
/**
 * @typedef {{ plik: string, id: string[], cli: (a: string[], wejscie?: unknown) => Wynik, punkt: (i: number) => import('../punkty.mjs').Punkt,
 *   tekst: () => string, operator: (i: number, decyzja: import('../zapis-linii.mjs').Decyzja, dane?: import('../zapis-linii.mjs').DaneDecyzji) => Promise<void> }} Kontekst
 */

/** @param {number} i @returns {string} tresc punktu w formacie trzech pol */
const tresc = (i) => `Telefon, lista ${i}: \`/zamowienia/${i}\` obok \`visual-diff/ekran-${i}-figma.png\` (viewport 390×844) → Wejście: zaloguj się i otwórz \`/zamowienia/${i}\`. Porównaj: nagłówek i karty. Stany: pusta lista, błąd.`

/** @param {number} ile liczba punktow @param {(k: Kontekst) => Promise<void> | void} cialo */
async function zProjektem(ile, cialo) {
  const projekt = mkdtempSync(join(tmpdir(), 'makieta-werdykty-'))
  const numery = Array.from({ length: ile }, (_, i) => i + 1)
  const pliki = {
    [SMOKE]: `# Smoke\n\n- [ ] zwykła pozycja bez makiety\n${numery.map((i) => `- [ ] ${tresc(i)}\n`).join('')}\nKoniec`,
    'docs/completed/sklep/sklep-plan.md': `Plan techniczny: \`${PLAN}\`\n`,
    [PLAN]: '---\nfigma_spec: ./docs/plans/f/SPEC.md\nfigma_screens:\n  ekran-1: ./docs/plans/f/ekran-1.png\n---\n',
    'docs/plans/f/SPEC.md': '# SPEC\n',
    'docs/plans/f/ekrany/ekran-1.md': '# ekran-1 — 390×844px\n',
    ...Object.fromEntries(numery.map((i) => [`docs/completed/sklep/visual-diff/ekran-${i}-figma.png`, 'png'])),
  }
  for (const [p, t] of Object.entries(pliki)) {
    mkdirSync(join(projekt, p, '..'), { recursive: true })
    writeFileSync(join(projekt, p), t)
  }
  const plik = join(projekt, SMOKE)
  const tekst = () => readFileSync(plik, 'utf8')
  const punkt = (/** @type {number} */ i) => punktyWizualne(tekst(), skrotSha1)[i]
  /** @type {Kontekst['cli']} */
  const cli = (a, wejscie) => {
    const w = spawnSync(process.execPath, ['--import', ZEGAR, CLI, a[0], '--smoke', SMOKE, ...a.slice(1), '--projekt', projekt], {
      encoding: 'utf8', env: { ...process.env, TMPDIR: projekt }, input: typeof wejscie === 'string' ? wejscie : JSON.stringify(wejscie ?? []),
    })
    return { status: w.status, stderr: w.stderr, json: w.stdout ? JSON.parse(w.stdout) : null }
  }
  /** @type {Kontekst['operator']} */
  const operator = async (i, decyzja, dane = {}) => {
    const p = punkt(i)
    assert.equal((await zapiszDecyzje({ plik, katalogStanu: join(projekt, 'stan'), punkt: p.id, linia: p.tekst, decyzja, teraz: TERAZ, ...dane })).wynik, 'zapisano')
  }
  try {
    await cialo({ plik, cli, punkt, tekst, operator, id: punktyWizualne(tekst(), skrotSha1).map((p) => p.id) })
  } finally {
    rmSync(projekt, { recursive: true, force: true })
  }
}

/** @param {Kontekst} k wszystkie punkty zgodne wedlug agenta */
function wszystkieZgodne(k) {
  const w = k.cli(['werdykty'], k.id.map((punkt) => ({ punkt, wynik: 'zgodne' })))
  assert.deepEqual([w.status, w.json.zapisane.length], [0, k.id.length], w.stderr)
}

/** @param {Wynik} w @returns {string[]} identyfikatory pominietych */
const pominiete = (w) => w.json.pominiete.map((/** @type {{ punkt: string }} */ p) => p.punkt)

const BLAD = { notatka: 'ucięty tytuł', urzadzenie: 'iphone-15', szerokosc: 393 }

test('--lista: identyfikator z parsera, trasa, okno, opis ekranu, trzy pola; po różnicy numer grupy, po niesprawdzeniu powód i liczba prób', () => zProjektem(2, (k) => {
  const { status, json } = k.cli(['werdykty', '--lista'])
  assert.deepEqual([status, statSync(json.katalogStanu).mode & 0o777], [0, 0o700], 'katalog na zrzuty i logowanie tylko dla użytkownika')
  assert.deepEqual(json.punkty[0], {
    punkt: k.id[0], linia: 4, status: 'otwarty', ocena: null, trasa: '/zamowienia/1', naglowek: 'Telefon, lista 1: /zamowienia/1',
    wejscie: 'zaloguj się i otwórz /zamowienia/1', porownaj: 'nagłówek i karty', stany: 'pusta lista, błąd',
    ekrany: [{ ekran: 'ekran-1', okno: { szerokosc: 390, wysokosc: 844 }, makieta: 'docs/completed/sklep/visual-diff/ekran-1-figma.png', spec: 'docs/plans/f/ekrany/ekran-1.md' }],
  })
  assert.equal(json.punkty[1].ekrany[0].spec, 'docs/plans/f/SPEC.md', 'ekran bez własnego opisu')
  for (let i = 0; i < 2; i += 1) k.cli(['werdykty'], [{ punkt: k.id[0], wynik: 'roznica', grupa: 'G7' }, { punkt: k.id[1], wynik: 'niesprawdzone', notatka: 'wymaga zalogowania' }])
  assert.deepEqual(k.cli(['werdykty', '--lista']).json.punkty.map((/** @type {{ ocena: unknown }} */ p) => p.ocena), [
    { wynik: 'roznica', grupy: ['G7'], powod: null, biezaca: true, ileRazyNiesprawdzone: 0, proba: null },
    { wynik: 'niesprawdzone', grupy: [], powod: 'wymaga zalogowania', biezaca: true, ileRazyNiesprawdzone: 2, proba: null },
  ])
  const jeden = k.cli(['werdykty', '--lista', '--punkty', k.id[1]])
  assert.deepEqual(jeden.json.punkty.map((/** @type {{ punkt: string }} */ p) => p.punkt), [k.id[1]])
  assert.equal(k.cli(['werdykty', '--lista', '--punkty', 'p-00000000']).status, 1)
}))

test('--lista: punkt próby i ocena sprzed decyzji operatora są rozpoznawalne; punkt spoza formatu niesie całą treść', () => zProjektem(2, async (k) => {
  k.cli(['werdykty'], [{ punkt: k.id[0], wynik: 'zgodne' }, { punkt: k.id[1], wynik: 'niesprawdzone', notatka: 'stan błędu' }])
  k.cli(['werdykty', '--proba'])
  await k.operator(1, 'zgodne')
  const { punkty } = k.cli(['werdykty', '--lista']).json
  assert.deepEqual(punkty.map((/** @type {any} */ p) => [p.status, p.ocena.wynik, p.ocena.biezaca, p.ocena.proba]), [['otwarty', 'zgodne', false, 'proba'], ['zgodny', 'niesprawdzone', false, null]])
  const bez = `Ekran: \`/zamowienia/1\` obok \`visual-diff/ekran-1-figma.png\` — ręcznie`
  writeFileSync(k.plik, `- [ ] ${bez}\n`)
  const [p] = k.cli(['werdykty', '--lista']).json.punkty
  assert.deepEqual([p.naglowek, p.wejscie, p.porownaj, p.stany], [bez, null, null, null])
}))

test('werdykt „zgodne” zamyka punkt bez zmiany identyfikatora; „niesprawdzone” i „roznica” zostawiają go otwartym, a sprawdz --pola nie ma uwag', () => zProjektem(3, (k) => {
  const w = k.cli(['werdykty'], [{ punkt: k.id[0], wynik: 'zgodne' }, { punkt: k.id[1], wynik: 'niesprawdzone', notatka: 'stan błędu nie daje się wywołać' }, { punkt: k.id[2], wynik: 'roznica' }])
  assert.deepEqual([w.status, w.json], [0, { zapisane: k.id, pominiete: [], konflikty: [], odciete: [] }])
  assert.deepEqual([0, 1, 2].map((i) => [k.punkt(i).status, k.punkt(i).id]), [['zgodny', k.id[0]], ['otwarty', k.id[1]], ['otwarty', k.id[2]]])
  assert.ok(k.tekst().includes(`- [x] *(${DZIS}: zgodne — ocena agenta)* ${tresc(1)}\n- [ ] *(${DZIS}: niesprawdzone — stan błędu nie daje się wywołać)* ${tresc(2)}\n`))
  assert.deepEqual([k.cli(['sprawdz', '--pola']).status, k.cli(['sprawdz', '--pola']).json], [0, { punkty: 3, problemy: [] }])
}))

test('złe wejście = kod 2 i plik bez zmian, także dla poprawnych pozycji z tej samej tablicy', () => zProjektem(2, (k) => {
  const przed = k.tekst()
  const dobry = { punkt: k.id[0], wynik: 'zgodne' }
  for (const wejscie of [[dobry, { punkt: k.id[1], wynik: 'niesprawdzone' }], [dobry, { punkt: k.id[1], wynik: 'niesprawdzone', notatka: '  ' }], [dobry, { punkt: k.id[1], wynik: 'ok' }],
    [dobry, dobry], [{ punkt: k.id[1], wynik: 'roznica', grupa: 'G1' }, { punkt: k.id[1], wynik: 'roznica', grupa: 'G1' }], [{ punkt: k.id[1], wynik: 'roznica', grupa: 'G1' }, { punkt: k.id[1], wynik: 'zgodne' }], [dobry, { punkt: k.id[1], wynik: 'zgodne', grupa: 'G1' }], [{ ...dobry, grupy: 'G1' }], [dobry, { punkt: k.id[1], wynik: 'roznica', notatka: 'x' }], [{ punkt: 'ekran-1', wynik: 'zgodne' }], [], '{', dobry]) {
    const w = k.cli(['werdykty'], wejscie)
    assert.equal(w.status, 2, JSON.stringify(wejscie))
    assert.equal(k.tekst(), przed, JSON.stringify(wejscie))
  }
  assert.match(k.cli(['werdykty'], [{ punkt: k.id[1], wynik: 'niesprawdzone' }]).stderr, /niesprawdzone wymaga pola notatka z powodem/)
  for (const zle of [['--lista', '--proba'], ['--podsumowanie', '--punkty', k.id[0]], ['--grupa', 'G1'], ['--decyzja', 'zostaw', '--kto', 'operator'], ['--decyzja', 'usun', '--grupa', 'G1'], ['--decyzja', 'zostaw', '--kto', 'operator', '--grupa', 'G0'],
    ['--decyzja', 'zostaw', '--kto', 'operator', '--grupa', 'G1', '--etykieta', 'x'], ['--decyzja', 'odloz', '--kto', 'operator', '--punkty', k.id[0], '--etykieta', ' '], ['--proba', '--punkty', ' , '], ['--proba', '--punkty', k.id[0], '--ziarno', '1']]) {
    assert.equal(k.cli(['werdykty', ...zle]).status, 2, zle.join(' '))
  }
  assert.equal(k.tekst(), przed)
}))

test('nieznany punkt = konflikt i kod 1, pozostałe werdykty są zapisane', () => zProjektem(1, (k) => {
  const w = k.cli(['werdykty'], [{ punkt: 'p-00000000', wynik: 'zgodne' }, { punkt: k.id[0], wynik: 'zgodne' }])
  assert.deepEqual([w.status, w.json], [1, { zapisane: [k.id[0]], pominiete: [], konflikty: [{ punkt: 'p-00000000', powod: 'brak-punktu' }], odciete: [] }])
  assert.equal(k.cli(['werdykty', '--punkty', 'p-00000000', '--decyzja', 'odloz', '--kto', 'operator']).status, 1)
}))

test('decyzja „zostaw” zamyka całą grupę jako odstępstwo; różnica bez grupy dostaje numer drugim zapisem, inne grupy bez zmian', () => zProjektem(4, (k) => {
  k.cli(['werdykty'], k.id.map((punkt) => ({ punkt, wynik: 'roznica' })))
  k.cli(['werdykty'], [{ punkt: k.id[0], wynik: 'roznica', grupa: 'G1' }, { punkt: k.id[1], wynik: 'roznica', grupa: 'G1' }, { punkt: k.id[2], wynik: 'roznica', grupa: 'G11' }])
  assert.ok(k.punkt(0).tekst.startsWith(`- [ ] *(${DZIS}: różnica → grupa G1)* Telefon`), 'nowy werdykt zastępuje poprzedni')
  const [trzeci, czwarty] = [k.punkt(2).tekst, k.punkt(3).tekst]
  assert.deepEqual(k.cli(['werdykty', '--grupa', 'G1', '--decyzja', 'zostaw', '--kto', 'operator']).json.zapisane, [k.id[0], k.id[1]])
  assert.deepEqual([0, 1].map((i) => k.punkt(i).status), ['odstepstwo', 'odstepstwo'])
  assert.ok(k.punkt(0).tekst.startsWith(`- [x] *(${DZIS}: odstępstwo G1, decyzja operatora — zatwierdzone)* `))
  assert.deepEqual([k.punkt(2).tekst, k.punkt(3).tekst], [trzeci, czwarty])
  const brak = k.cli(['werdykty', '--grupa', 'G1', '--decyzja', 'zostaw', '--kto', 'operator'])
  assert.deepEqual([brak.status, brak.json.blad], [1, 'brak otwartych punktów z różnicą w grupie G1'])
}))

test('decyzja „odloz”: etykieta albo „następny etap”; punkt bez różnicy i niesprawdzenia oraz „zostaw” bez grupy trafiają do pominietych', () => zProjektem(4, (k) => {
  k.cli(['werdykty'], [{ punkt: k.id[0], wynik: 'niesprawdzone', notatka: 'stan ładowania' }, { punkt: k.id[1], wynik: 'roznica' }, { punkt: k.id[2], wynik: 'zgodne' }])
  const zostaw = k.cli(['werdykty', '--punkty', `${k.id[0]},${k.id[1]}`, '--decyzja', 'zostaw', '--kto', 'operator'])
  assert.deepEqual([zostaw.status, zostaw.json.zapisane, pominiete(zostaw)], [0, [], [k.id[0], k.id[1]]])
  assert.deepEqual(k.cli(['werdykty', '--punkty', k.id[0], '--decyzja', 'odloz', '--kto', 'operator', '--etykieta', 'etap-2']).json.zapisane, [k.id[0]])
  const w = k.cli(['werdykty', '--punkty', k.id.slice(1).join(','), '--decyzja', 'odloz', '--kto', 'operator'])
  assert.deepEqual([w.json.zapisane, pominiete(w)], [[k.id[1]], [k.id[2], k.id[3]]])
  assert.ok(k.punkt(0).tekst.startsWith(`- [x] *(${DZIS}: odłożone do etap-2, decyzja operatora)* `))
  assert.ok(k.punkt(1).tekst.startsWith(`- [x] *(${DZIS}: odłożone do następny etap, decyzja operatora)* `))
  assert.equal(k.punkt(3).tekst, `- [ ] ${tresc(4)}`)
}))

test('punkt z różnicami w dwóch grupach zamyka dopiero decyzja o ostatniej; --punkty rozstrzyga wszystkie naraz', () => zProjektem(3, (k) => {
  const obie = (/** @type {string} */ punkt) => [{ punkt, wynik: 'roznica', grupa: 'G1' }, { punkt, wynik: 'roznica', grupa: 'G2' }]
  k.cli(['werdykty'], [...obie(k.id[0]), ...obie(k.id[1]), { punkt: k.id[2], wynik: 'roznica', grupa: 'G2' }])
  assert.deepEqual(k.cli(['werdykty', '--podsumowanie']).json.roznice, { punkty: 3, bezGrupy: 0, grupy: { G1: 2, G2: 3 } })
  const pierwsza = k.cli(['werdykty', '--grupa', 'G2', '--decyzja', 'odloz', '--kto', 'operator'])
  assert.deepEqual([pierwsza.json.zapisane, pierwsza.json.czekaja], [k.id, [{ punkt: k.id[0], grupy: ['G1'] }, { punkt: k.id[1], grupy: ['G1'] }]])
  assert.deepEqual([0, 1, 2].map((i) => k.punkt(i).checkbox), [' ', ' ', 'x'])
  assert.ok(k.punkt(0).tekst.startsWith(`- [ ] *(${DZIS}: różnica → grupa G1)* *(${DZIS}: odłożone do następny etap, decyzja operatora)* *(${DZIS}: różnica → grupa G2)* `))
  assert.deepEqual(k.cli(['werdykty', '--podsumowanie']).json.roznice.grupy, { G1: 2 })
  assert.deepEqual(k.cli(['werdykty', '--grupa', 'G1', '--decyzja', 'zostaw', '--kto', 'operator']).json.czekaja, [])
  assert.deepEqual([k.punkt(0).status, k.punkt(1).status], ['odstepstwo', 'odstepstwo'])
}))

test('ponowna ocena podaje komplet grup punktu: naprawiona grupa znika, a decyzja o niej nie zamyka punktu', () => zProjektem(2, (k) => {
  k.cli(['werdykty'], k.id.flatMap((punkt) => [{ punkt, wynik: 'roznica', grupa: 'G1' }, { punkt, wynik: 'roznica', grupa: 'G2' }]))
  const w = k.cli(['werdykty'], [{ punkt: k.id[0], wynik: 'roznica', grupa: 'G2' }, { punkt: k.id[1], wynik: 'zgodne' }])
  assert.deepEqual(w.json.odciete, [{ punkt: k.id[0], grupy: ['G1'] }, { punkt: k.id[1], grupy: ['G2', 'G1'] }], 'zapis mówi, które grupy przestały być otwarte')
  assert.equal(k.cli(['werdykty', '--grupa', 'G1', '--decyzja', 'zostaw', '--kto', 'operator']).status, 1, 'nikt nie ma już otwartej G1')
  assert.deepEqual(k.cli(['werdykty', '--lista']).json.punkty.map((/** @type {any} */ p) => p.ocena.grupy), [['G2'], []])
  assert.deepEqual(k.cli(['werdykty', '--punkty', k.id[0], '--decyzja', 'zostaw', '--kto', 'operator']).json.zapisane, [k.id[0]])
  assert.equal(k.punkt(0).status, 'odstepstwo')
}))

test('ocena agenta nie nadpisuje decyzji operatora ani zgłoszenia; „Zgodne” operatora przyjmuje tylko różnicę', () => zProjektem(6, async (k) => {
  k.cli(['werdykty'], [...k.id.slice(0, 2).map((punkt) => ({ punkt, wynik: 'roznica', grupa: 'G1' })), ...k.id.slice(2).map((punkt) => ({ punkt, wynik: 'niesprawdzone', notatka: 'stan błędu' }))])
  k.cli(['werdykty', '--punkty', k.id[0], '--decyzja', 'zostaw', '--kto', 'operator'])
  k.cli(['werdykty', '--punkty', k.id[1], '--decyzja', 'odloz', '--kto', 'operator'])
  await k.operator(2, 'odstepstwo', { notatka: 'celowo' })
  await k.operator(3, 'zgodne')
  await k.operator(4, 'blad', BLAD)
  await k.operator(5, 'blad', BLAD)
  await k.operator(5, 'poprawione', { commit: 'abc1234' })
  const przed = k.tekst()
  for (const w of [{ wynik: 'zgodne' }, { wynik: 'niesprawdzone', notatka: 'stan błędu' }]) {
    assert.deepEqual(pominiete(k.cli(['werdykty'], k.id.map((punkt) => ({ punkt, ...w })))), k.id)
  }
  assert.equal(k.tekst(), przed)
  assert.deepEqual(k.cli(['werdykty'], k.id.map((punkt) => ({ punkt, wynik: 'roznica' }))).json.zapisane, [k.id[3]])
  assert.deepEqual(k.cli(['werdykty'], k.id.map((punkt) => ({ punkt, wynik: 'roznica', grupa: 'G4' }))).json.zapisane, [k.id[3]])
  assert.equal(k.cli(['poprawione', '--punkt', k.id[4], '--commit', 'abc1234']).status, 0, 'zgłoszenie nadal czeka na poprawkę')
}))

// Dashboard 28.12: 32 punkty miały „decyzja operatora — zatwierdzone”, choć rozstrzygnął je agent, a kolejne werdykty dokładały dopiski.
test('decyzja agenta ma własny podpis i licznik; operator może ją zmienić, a nowy werdykt ją zastępuje', () => zProjektem(4, async (k) => {
  const decyzja = (/** @type {string} */ kto, /** @type {string[]} */ ...a) => k.cli(['werdykty', '--kto', kto, ...a])
  k.cli(['werdykty'], [...[0, 1, 2].map((i) => ({ punkt: k.id[i], wynik: 'roznica', grupa: 'G1' })), { punkt: k.id[3], wynik: 'niesprawdzone', notatka: 'stan błędu' }])
  assert.equal(k.cli(['werdykty', '--grupa', 'G1', '--decyzja', 'zostaw']).status, 2, 'bez --kto')
  assert.equal(decyzja('sesja', '--grupa', 'G1', '--decyzja', 'zostaw').status, 2)
  assert.deepEqual(decyzja('agent', '--grupa', 'G1', '--decyzja', 'zostaw').json.zapisane, k.id.slice(0, 3))
  decyzja('agent', '--punkty', k.id[3], '--decyzja', 'odloz', '--etykieta', 'etap-2')
  assert.ok(k.punkt(0).tekst.startsWith(`- [x] *(${DZIS}: odstępstwo G1, decyzja agenta — zatwierdzone)* *(${DZIS}: różnica → grupa G1)* Telefon`))
  assert.ok(k.punkt(3).tekst.startsWith(`- [x] *(${DZIS}: odłożone do etap-2, decyzja agenta)* `))
  assert.equal(k.punkt(0).status, 'odstepstwo')
  const s = k.cli(['werdykty', '--podsumowanie']).json
  assert.deepEqual([s.zatwierdzone, s.odlozone, s.decyzjeAgenta], [3, 1, { punkty: 4, lista: k.id }])
  assert.deepEqual(pominiete(decyzja('agent', '--punkty', k.id[0], '--decyzja', 'odloz')), [k.id[0]], 'agent nie zmienia zamkniętej decyzji')

  assert.deepEqual(decyzja('operator', '--punkty', k.id[0], '--decyzja', 'zostaw').json.zapisane, [k.id[0]])
  assert.ok(k.punkt(0).tekst.startsWith(`- [x] *(${DZIS}: odstępstwo G1, decyzja operatora — zatwierdzone)* *(${DZIS}: różnica → grupa G1)* Telefon`))
  assert.deepEqual(pominiete(decyzja('operator', '--punkty', k.id[3], '--decyzja', 'zostaw')), [k.id[3]], 'odłożenie nie ma numeru grupy')
  assert.deepEqual(decyzja('operator', '--punkty', k.id[3], '--grupa', 'G2', '--decyzja', 'zostaw').json.zapisane, [k.id[3]])
  assert.ok(k.punkt(3).tekst.startsWith(`- [x] *(${DZIS}: odstępstwo G2, decyzja operatora — zatwierdzone)* *(${DZIS}: niesprawdzone — stan błędu)* Telefon`))

  k.cli(['werdykty'], [{ punkt: k.id[1], wynik: 'zgodne' }, { punkt: k.id[2], wynik: 'roznica', grupa: 'G2' }])
  assert.equal(k.punkt(1).tekst, `- [x] *(${DZIS}: zgodne — ocena agenta)* ${tresc(2)}`)
  assert.equal(k.punkt(2).tekst, `- [ ] *(${DZIS}: różnica → grupa G2)* ${tresc(3)}`)
  assert.deepEqual(k.cli(['werdykty', '--podsumowanie']).json.decyzjeAgenta, { punkty: 0, lista: [] })
  await k.operator(2, 'blad', BLAD)
  assert.deepEqual(pominiete(decyzja('agent', '--punkty', k.id[2], '--grupa', 'G2', '--decyzja', 'zostaw')), [k.id[2]], 'zgłoszenia operatora agent nie zamyka')
}))

test('nowy werdykt zastępuje tylko zapisy agenta przy checkboxie: decyzja operatora i próba zostają, niesprawdzenia pod rząd się liczą', () => zProjektem(2, async (k) => {
  const obie = [{ punkt: k.id[0], wynik: 'roznica', grupa: 'G1' }, { punkt: k.id[0], wynik: 'roznica', grupa: 'G2' }]
  k.cli(['werdykty'], obie)
  k.cli(['werdykty', '--grupa', 'G1', '--decyzja', 'zostaw', '--kto', 'operator'])
  k.cli(['werdykty'], [{ punkt: k.id[0], wynik: 'roznica', grupa: 'G3' }])
  assert.ok(k.punkt(0).tekst.startsWith(`- [ ] *(${DZIS}: różnica → grupa G3)* *(${DZIS}: odstępstwo G1, decyzja operatora — zatwierdzone)* `))
  for (const wynik of ['roznica', 'niesprawdzone', 'niesprawdzone']) k.cli(['werdykty'], [{ punkt: k.id[1], wynik, ...(wynik === 'roznica' ? {} : { notatka: 'stan błędu' }) }])
  assert.equal(k.punkt(1).tekst, `- [ ] *(${DZIS}: niesprawdzone — stan błędu)* *(${DZIS}: niesprawdzone — stan błędu)* ${tresc(2)}`)
  k.cli(['werdykty'], [{ punkt: k.id[1], wynik: 'zgodne' }])
  k.cli(['werdykty', '--proba'])
  await k.operator(1, 'zgodne')
  k.cli(['werdykty'], [{ punkt: k.id[1], wynik: 'roznica' }])
  k.cli(['werdykty'], [{ punkt: k.id[1], wynik: 'roznica', grupa: 'G4' }])
  assert.ok(k.punkt(1).tekst.startsWith(`- [ ] *(${DZIS}: różnica → grupa G4)* *(${DZIS}: zgodne)* *(${DZIS}: próba kontrolna — agent ocenił jako zgodne)* *(${DZIS}: zgodne — ocena agenta)* Telefon`))
}))

test('zgłoszenie operatora dostaje decyzję pod numerem grupy z tabeli; wcześniejsza grupa punktu zostaje otwarta', () => zProjektem(3, async (k) => {
  k.cli(['werdykty'], [{ punkt: k.id[0], wynik: 'roznica', grupa: 'G1' }, { punkt: k.id[1], wynik: 'niesprawdzone', notatka: 'x — zatwierdzone' }, { punkt: k.id[2], wynik: 'roznica', grupa: 'G2' }])
  await k.operator(0, 'blad', BLAD)
  await k.operator(1, 'blad', { ...BLAD, notatka: 'opis — zatwierdzone' })
  assert.deepEqual(pominiete(k.cli(['werdykty', '--punkty', k.id[1], '--decyzja', 'zostaw', '--kto', 'operator'])), [k.id[1]], 'zgłoszenie bez numeru grupy')
  const w = k.cli(['werdykty', '--punkty', k.id.join(','), '--grupa', 'G5', '--decyzja', 'zostaw', '--kto', 'operator'])
  assert.deepEqual([w.json.zapisane, pominiete(w), w.json.czekaja], [[k.id[0], k.id[1]], [k.id[2]], [{ punkt: k.id[0], grupy: ['G1'] }]])
  assert.deepEqual([0, 1].map((i) => k.punkt(i).status), ['otwarty', 'odstepstwo'])
  assert.ok(k.punkt(1).tekst.startsWith(`- [x] *(${DZIS}: odstępstwo G5, decyzja operatora — zatwierdzone)* *(${DZIS}: błąd zgłoszony — `))
}))

test('próba losowa: 18 z 30 punktów, to samo ziarno = te same punkty, drugie wywołanie nie losuje; przy 5 punktach zgodnych wszystkie 5', async () => {
  /** @type {string[][]} */
  const proby = []
  for (const ziarno of ['7', '7', '8']) {
    await zProjektem(30, (k) => {
      wszystkieZgodne(k)
      const w = k.cli(['werdykty', '--proba', '--ziarno', ziarno])
      assert.equal(new Set(w.json.proba).size, 18)
      assert.equal(k.tekst().split(`- [ ] *(${DZIS}: próba kontrolna — agent ocenił jako zgodne)* *(${DZIS}: zgodne — ocena agenta)* `).length - 1, 18)
      const po = k.tekst()
      const druga = k.cli(['werdykty', '--proba', '--ziarno', 'inne'])
      assert.deepEqual([new Set(druga.json.proba), druga.json.ziarno, k.tekst()], [new Set(w.json.proba), null, po])
      proby.push(w.json.proba.toSorted())
    })
  }
  assert.deepEqual(proby[0], proby[1])
  assert.notDeepEqual(proby[0], proby[2])
  await zProjektem(7, (k) => {
    k.cli(['werdykty'], [...k.id.slice(0, 5).map((punkt) => ({ punkt, wynik: 'zgodne' })), { punkt: k.id[5], wynik: 'roznica', grupa: 'G1' }, { punkt: k.id[6], wynik: 'roznica', grupa: 'G2' }])
    k.cli(['werdykty', '--grupa', 'G1', '--decyzja', 'odloz', '--kto', 'operator'])
    k.cli(['werdykty', '--grupa', 'G2', '--decyzja', 'zostaw', '--kto', 'operator'])
    assert.deepEqual(k.cli(['werdykty', '--proba']).json.proba.toSorted(), k.id.slice(0, 5).toSorted())
  })
})

test('otwarty punkt próby i dogrywki nie przyjmuje werdyktu agenta; drugie --proba po decyzjach operatora zwraca tę samą próbę', () => zProjektem(19, async (k) => {
  wszystkieZgodne(k)
  const { proba } = k.cli(['werdykty', '--proba']).json
  const poza = k.id.filter((id) => !proba.includes(id))
  k.cli(['werdykty', '--proba', '--punkty', poza[0]])
  const przed = k.tekst()
  const w = k.cli(['werdykty'], k.id.map((punkt) => ({ punkt, wynik: 'roznica', grupa: 'G1' })))
  assert.deepEqual([w.status, w.json.pominiete[0].powod, pominiete(w), k.tekst()], [0, 'punkt próby kontrolnej czeka na operatora', k.id, przed])
  const i = k.id.indexOf(proba[0])
  await k.operator(i, 'zgodne')
  assert.deepEqual(new Set(k.cli(['werdykty', '--proba']).json.proba), new Set(proba))
  assert.equal(k.cli(['werdykty', '--podsumowanie']).json.proba.potwierdzone, 1)
}))

test('zgłoszony błąd na punkcie próby dostaje grupę i decyzję, a w próbie zostaje pominięciem', () => zProjektem(1, async (k) => {
  wszystkieZgodne(k)
  k.cli(['werdykty', '--proba'])
  await k.operator(0, 'blad', BLAD)
  assert.deepEqual(k.cli(['werdykty', '--punkty', k.id[0], '--decyzja', 'odloz', '--kto', 'operator']).json.zapisane, [k.id[0]])
  const { proba } = k.cli(['werdykty', '--podsumowanie']).json
  assert.deepEqual([k.punkt(0).checkbox, proba.blad, proba.pominiecia, proba.czeka], ['x', 1, 1, 0])
}))

test('dogrywka otwiera wskazane punkty i liczy się osobno; punkt z próby, dogrywki albo bez oceny „zgodne” jest pomijany', () => zProjektem(20, (k) => {
  k.cli(['werdykty'], k.id.slice(0, 19).map((punkt) => ({ punkt, wynik: 'zgodne' })))
  const { proba } = k.cli(['werdykty', '--proba', '--ziarno', '1']).json
  const poza = k.id.slice(0, 19).find((id) => !proba.includes(id)) ?? ''
  const w = k.cli(['werdykty', '--proba', '--punkty', [poza, proba[0], k.id[19]].join(',')])
  assert.deepEqual([w.json.zapisane, pominiete(w)], [[poza], [proba[0], k.id[19]]])
  assert.ok(k.tekst().includes(`- [ ] *(${DZIS}: dogrywka próby — agent ocenił jako zgodne)* *(${DZIS}: zgodne — ocena agenta)* `))
  assert.deepEqual(k.cli(['werdykty', '--proba', '--punkty', poza]).json.zapisane, [])
  const s = k.cli(['werdykty', '--podsumowanie']).json
  assert.deepEqual([s.proba.punkty, s.proba.czeka, s.dogrywka.punkty, s.dogrywka.czeka], [18, 18, 1, 1])
}))

test('--podsumowanie: próba z historii — odstępstwo i błąd to pominięcia (błąd także po poprawce i „Zgodne”), czekające poza odsetkiem', () => zProjektem(5, async (k) => {
  wszystkieZgodne(k)
  k.cli(['werdykty', '--proba'])
  await k.operator(0, 'zgodne')
  await k.operator(1, 'odstepstwo', { notatka: 'poprawione będzie w etapie 2' })
  await k.operator(2, 'blad', BLAD)
  await k.operator(3, 'blad', BLAD)
  await k.operator(3, 'poprawione', { commit: 'abc1234' })
  await k.operator(3, 'zgodne')
  const s = k.cli(['werdykty', '--podsumowanie']).json
  assert.deepEqual(s.proba, { punkty: 5, czeka: 1, potwierdzone: 1, odstepstwo: 1, blad: 2, pominiecia: 3, odsetekPominiec: 0.75 })
  assert.deepEqual([s.zgodne, s.potwierdzone, s.zatwierdzone, s.zgloszone, s.wProbie, s.nieocenione], [0, 2, 1, 1, 1, 0])
}))

test('--podsumowanie: każdy punkt raz według bieżącej adnotacji, powody z identyfikatorami, różnice per grupa', () => zProjektem(9, async (k) => {
  const [a, b, c, d, e, f, g, h] = k.id
  k.cli(['werdykty'], [{ punkt: a, wynik: 'zgodne' }, { punkt: b, wynik: 'niesprawdzone', notatka: 'stan ładowania' }, { punkt: c, wynik: 'niesprawdzone', notatka: 'stan ładowania' },
    { punkt: d, wynik: 'roznica' }, { punkt: e, wynik: 'roznica', grupa: 'G1' }, { punkt: f, wynik: 'roznica', grupa: 'G1' }, { punkt: g, wynik: 'roznica', grupa: 'G2' }, { punkt: h, wynik: 'roznica', grupa: 'G3' }])
  k.cli(['werdykty', '--grupa', 'G2', '--decyzja', 'zostaw', '--kto', 'operator'])
  k.cli(['werdykty', '--grupa', 'G3', '--decyzja', 'odloz', '--kto', 'operator'])
  const s = k.cli(['werdykty', '--podsumowanie']).json
  assert.deepEqual({ ...s, proba: null, dogrywka: null }, {
    punkty: 9, zgodne: 1, niesprawdzone: { punkty: 2, powody: [{ powod: 'stan ładowania', ile: 2, punkty: [b, c] }] },
    roznice: { punkty: 3, bezGrupy: 1, grupy: { G1: 2 } }, zatwierdzone: 1, odlozone: 1, decyzjeAgenta: { punkty: 0, lista: [] }, potwierdzone: 0, zgloszone: 0, wProbie: 0, nieocenione: 1, proba: null, dogrywka: null,
  })
  assert.deepEqual(s.proba, { punkty: 0, czeka: 0, potwierdzone: 0, odstepstwo: 0, blad: 0, pominiecia: 0, odsetekPominiec: null })
}))

test('decyzja agenta pod decyzją operatora o innej grupie nadal czeka na potwierdzenie, a potwierdzone odłożenie zachowuje etap', () => zProjektem(2, (k) => {
  const w = (/** @type {string[]} */ ...a) => k.cli(['werdykty', ...a])
  k.cli(['werdykty'], [{ punkt: k.id[0], wynik: 'roznica', grupa: 'G1' }, { punkt: k.id[0], wynik: 'roznica', grupa: 'G2' }, { punkt: k.id[1], wynik: 'roznica', grupa: 'G3' }])
  w('--grupa', 'G1', '--decyzja', 'zostaw', '--kto', 'agent')
  w('--grupa', 'G2', '--decyzja', 'zostaw', '--kto', 'operator')
  w('--grupa', 'G3', '--decyzja', 'odloz', '--etykieta', 'etap 6', '--kto', 'agent')
  assert.equal(w('--podsumowanie').json.decyzjeAgenta.punkty, 2)
  assert.deepEqual(w('--punkty', k.id[0], '--decyzja', 'zostaw', '--kto', 'operator').json.zapisane, [k.id[0]])
  assert.deepEqual(w('--punkty', k.id[1], '--decyzja', 'odloz', '--kto', 'operator').json.zapisane, [k.id[1]])
  assert.ok(k.punkt(1).tekst.startsWith(`- [x] *(${DZIS}: odłożone do etap 6, decyzja operatora)* `), k.punkt(1).tekst)
  assert.equal(w('--podsumowanie').json.decyzjeAgenta.punkty, 0)
}))
