// Przeglad szerokosci: ocena pomiarow (czyste funkcje) i przebieg polecenia z atrapa narzedzia przegladarki w PATH. Sam pomiar na stronie
// (szerokosci-pomiar.mjs) sprawdza prawdziwa przegladarka: szerokosci-przegladarka.test.mjs, na zadanie.

import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Script } from 'node:vm'
import test, { after, before, describe } from 'node:test'
import assert from 'node:assert/strict'

import { NARZEDZIE_JAZDY } from '../adapter.mjs'
import { ocenPomiar, ocenTrase, PROG_ODSTEPU_PX, zlozTrafienia } from '../szerokosci-ocena.mjs'
import { KOD_POMIARU, KOD_ZAKONCZONYCH } from '../szerokosci-pomiar.mjs'
import { SZEROKOSCI_PRZEGLADU } from '../szerokosci.mjs'

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'szerokosci.mjs')
const URL_APLIKACJI = 'http://localhost:5174'

/**
 * @param {string} tekst @param {[number, number, number, number]} prostokat x, y, szerokosc, wysokosc
 * @param {Partial<import('../szerokosci-pomiar.mjs').ElementInteraktywny>} [pola]
 */
const element = (tekst, [x, y, szer, wys], pola = {}) => ({ rola: 'button', tekst, selektor: `button.${tekst}`, klucz: `button ${tekst} #1`, sciezka: `0.1.${tekst}`, x, y, szer, wys, warstwa: -1, zakryty: null, ...pola })

/** @param {Partial<import('../szerokosci-pomiar.mjs').Pomiar>} [p] @returns {import('../szerokosci-pomiar.mjs').Pomiar} */
const pomiar = (p = {}) => ({ adres: `${URL_APLIKACJI}/`, status: 200, okno: 390, wysokoscOkna: 900, dokument: 390, wysokoscDokumentu: 2000, zablokowane: false, wlasnePrzewijanie: false, interaktywne: [], wystajace: [], zawijane: [], paski: [], ...p })

/** @param {Parameters<typeof element>[]} elementy */
const rodzaje = (...elementy) => ocenPomiar(pomiar({ interaktywne: elementy.map((e) => element(...e)) })).map((u) => u.rodzaj)

test('stale: siedem szerokosci i prog odstepu z planu', () => {
  assert.deepEqual(SZEROKOSCI_PRZEGLADU, [320, 375, 390, 768, 1024, 1280, 1440])
  assert.equal(PROG_ODSTEPU_PX, 4)
})

test('przewijanie w bok: dokument 392 px w oknie 390 px daje trafienie z elementem wystajacym, 391 px nie', () => {
  const tabela = { rola: 'table', tekst: 'Wyniki', selektor: 'table.w', klucz: 'table.w Wyniki' }
  assert.deepEqual(ocenPomiar(pomiar({ dokument: 392, wystajace: [tabela] })), [{ rodzaj: 'przewijanie', px: 2, uciete: false, elementy: [tabela] }])
  assert.deepEqual(ocenPomiar(pomiar({ dokument: 391, wystajace: [] })), [])
})

test('nachodzenie: czesc wspolna dwoch przyciskow; element w calosci wewnatrz drugiego i styk 1 px nie', () => {
  assert.deepEqual(rodzaje(['Zapisz', [0, 0, 100, 40]], ['Usuń', [80, 10, 100, 40]]), ['nachodzenie'])
  assert.deepEqual(rodzaje(['Karta', [0, 0, 300, 200]], ['Edytuj', [250, 10, 40, 40]]), [], 'przycisk wewnatrz linku')
  assert.deepEqual(rodzaje(['Dwa', [0, 0, 100, 40]], ['Razy', [0, 0, 100, 40]]), ['nachodzenie'], 'ten sam prostokat to nakladka, nie zawieranie')
  assert.deepEqual(rodzaje(['Karta', [0, 0, 300, 200]], ['Edytuj', [250, 10, 40, 40], { zakryty: 'button Karta #1' }]), ['nachodzenie'], 'element zakryty w calosci')
  assert.deepEqual(rodzaje(['Pasek', [0, 0, 100, 40], { warstwa: 0 }], ['Lista', [50, 10, 100, 40]]), [], 'przyklejony pasek lezy na tresci z zalozenia')
})

test('pasek fixed: zaslania przycisk na stale na poczatku strony (gorny) albo na jej koncu (dolny), w srodku nie', () => {
  const pasek = (/** @type {number} */ y) => ({ ...element('Pasek', [0, y, 390, 60]) })
  const zasloniete = (/** @type {number} */ yPaska, /** @type {number} */ yPrzycisku, p = {}) => ocenPomiar(pomiar({ paski: [pasek(yPaska)], interaktywne: [element('Zapłać', [10, yPrzycisku, 100, 40])], ...p }))
    .map((u) => [u.rodzaj, u.elementy.map((e) => e.tekst).join(' na ')])
  assert.deepEqual(zasloniete(0, 10), [['nachodzenie', 'Pasek na Zapłać']])
  assert.deepEqual(zasloniete(840, 1950), [['nachodzenie', 'Pasek na Zapłać']], 'strona 2000 px, okno 900 px, pasek 840–900')
  assert.deepEqual(zasloniete(0, 500), [])
  assert.deepEqual(zasloniete(840, 850), [], 'wyjedzie spod paska po przewinieciu')
  assert.deepEqual(zasloniete(0, 45), [], 'zaslonieta mniej niz polowa')
  assert.deepEqual(zasloniete(840, 1950, { paski: [element('Pomoc', [320, 840, 56, 56])], interaktywne: [element('Wiersz', [0, 1950, 390, 40])] }), [], 'plywajacy przycisk na szerokim wierszu')
  assert.deepEqual(zasloniete(840, 1950, { wlasnePrzewijanie: true }), [], 'panel z wlasnym przewijaniem')
})

test('odstep: 2 px miedzy sasiadami ponizej progu, 4 px nie; elementy po skosie nie sa sasiadami', () => {
  assert.deepEqual(rodzaje(['A', [0, 0, 100, 40]], ['B', [102, 0, 100, 40]]), ['odstęp'])
  assert.deepEqual(rodzaje(['A', [0, 0, 100, 40]], ['B', [104, 0, 100, 40]]), [])
  assert.deepEqual(rodzaje(['A', [0, 0, 100, 40]], ['B', [0, 42, 100, 40]]), ['odstęp'])
  assert.deepEqual(rodzaje(['A', [0, 0, 100, 40]], ['B', [102, 42, 100, 40]]), [])
})

/** @param {number} szerokosc @param {ReturnType<typeof element>[]} interaktywne */
const przy = (szerokosc, ...interaktywne) => ({ szerokosc, pomiar: pomiar({ interaktywne, zawijane: interaktywne.map((e) => e.sciezka) }) })
const para = (/** @type {number} */ odstep) => [element('Wstecz', [0, 0, 100, 40]), element('Dalej', [100 + odstep, 0, 100, 40])]

test('odstep jest usterka, gdy znika na czesci szerokosci; para stykajaca sie zawsze to zamierzony uklad', () => {
  assert.deepEqual(ocenTrase([przy(320, ...para(2)), przy(375, ...para(2)), przy(768, ...para(16))]).map((u) => [u.rodzaj, u.px, u.szerokosci]), [['odstęp', 2, [320, 375]]])
  assert.deepEqual(ocenTrase([przy(320, ...para(0)), przy(768, ...para(0))]), [], 'przyciski segmentowe')
  assert.deepEqual(ocenTrase([przy(320, ...para(2))]), [], 'bez innej szerokosci nie ma z czym porownac')
  assert.deepEqual(ocenTrase([przy(320, ...para(2)), przy(768, para(16)[1])]), [], 'jeden z pary schowany na szerokim ekranie')
  assert.equal(ocenTrase([przy(320, ...para(2)), przy(768, ...para(4))]).length, 1, 'odstep rowny progowi jest normalny')
})

test('wiersz zawiniety bez odstepu w pionie jest usterka; pionowa lista zlozona w stykajacy sie pasek nie', () => {
  const pion = (/** @type {number} */ odstep) => [element('Wstecz', [0, 0, 100, 40]), element('Dalej', [0, 40 + odstep, 100, 40])]
  assert.deepEqual(ocenTrase([przy(320, ...pion(0)), przy(768, ...para(16))]).map((u) => u.szerokosci), [[320]])
  assert.deepEqual(ocenTrase([przy(320, ...pion(8)), przy(768, ...para(0))]), [])
  const glebiej = przy(320, ...pion(0).map((e, i) => ({ ...e, sciezka: i ? '0.1.1' : '0.1.0.2' })))
  glebiej.pomiar.zawijane = ['0.1.0', '0.1.1']
  assert.equal(ocenTrase([glebiej, przy(768, ...para(16))]).length, 1, 'przycisk w srodku zawijanej pozycji')
  const bezZawijania = przy(320, ...pion(0))
  bezZawijania.pomiar.zawijane = ['0.1', '0.1.Wstecz']
  assert.deepEqual(ocenTrase([bezZawijania, przy(768, ...para(16))]), [], 'flex-col md:flex-row md:gap-4: lista w kolumnie styka sie celowo')
})

test('odstep: elementy rozpoznane po kluczu, nie po polozeniu w drzewie ani po tekscie widocznym', () => {
  const inna = para(2).map((e) => ({ ...e, sciezka: e.sciezka.replace('0.1', '0.2'), tekst: e.tekst.slice(0, 2) }))
  const waska = przy(320, ...inna)
  assert.deepEqual(ocenTrase([waska, przy(768, ...para(16))]).map((u) => u.elementy.map((e) => e.tekst)), [['Ws', 'Da']])
  assert.deepEqual(ocenTrase([waska, przy(768, ...para(16).map((e) => ({ ...e, klucz: `${e.klucz}2` })))]), [], 'inny przycisk o tym samym ukladzie')
})

test('usterki ze wspolnym elementem to jeden uklad, rozne uklady zostaja osobno', () => {
  const rzad = (/** @type {number} */ odstep, /** @type {number} */ y) => ['A', 'B', 'C'].map((t, i) => element(`${t}${y}`, [i * (50 + odstep), y, 50, 40]))
  const uklady = ocenTrase([przy(320, ...rzad(1, 0), ...rzad(1, 500)), przy(768, ...rzad(12, 0), ...rzad(12, 500))])
  assert.deepEqual(uklady.map((u) => u.elementy.map((e) => e.tekst)), [['A0', 'B0', 'C0'], ['A500', 'B500', 'C500']])
  const zlaczone = ocenTrase([
    przy(320, element('A', [0, 0, 100, 40]), element('B', [90, 0, 100, 40]), element('C', [400, 0, 100, 40]), element('D', [490, 0, 100, 40])),
    przy(375, element('B', [0, 0, 100, 40]), element('C', [90, 0, 100, 40])),
  ])
  assert.deepEqual(zlaczone.map((u) => [u.szerokosci, u.elementy.map((e) => e.tekst)]), [[[320, 375], ['A', 'B', 'C', 'D']]], 'usterka laczaca dwa uklady nie gubi zadnego')
})

const uklad = (/** @type {Partial<import('../szerokosci-ocena.mjs').Uklad>} */ u = {}) => ({ rodzaj: /** @type {const} */ ('nachodzenie'), px: 10, uciete: false, szerokosci: [320], elementy: [element('A', [0, 0, 1, 1]), element('B', [0, 0, 1, 1])], ...u })

test('zlozTrafienia: opis w brzmieniu findingu, ten sam uklad na kilku trasach i szerokosciach raz', () => {
  const { trafienia } = zlozTrafienia([
    { trasa: '/', uklady: [uklad({ szerokosci: [320, 375] }), uklad({ rodzaj: 'przewijanie', px: 12, elementy: [element('Tabela', [0, 0, 1, 1])] })] },
    { trasa: '/oferty', uklady: [uklad({ szerokosci: [390], elementy: [element('B', [0, 0, 1, 1]), element('A', [0, 0, 1, 1])] }), uklad({ rodzaj: 'odstęp', px: 2.04 })] },
  ], [])
  assert.deepEqual(trafienia.map((t) => [t.trasa, t.szerokosc, t.opis, t.takze]), [
    ['/', 320, 'nachodzenie: „A” na „B”', [{ trasa: '/', szerokosci: [375] }, { trasa: '/oferty', szerokosci: [390] }]],
    ['/', 320, 'przewijanie w bok o 12 px (wystaje: „Tabela”)', []],
    ['/oferty', 320, 'odstęp 2 px między „A” i „B”', []],
  ])
  assert.deepEqual(trafienia.slice(0, 2).map((t) => t.finding), [
    'przegląd szerokości: `/` przy 320 px — nachodzenie: „A” na „B”; to samo przy 375 px oraz na trasie `/oferty` przy 390 px',
    'przegląd szerokości: `/` przy 320 px — przewijanie w bok o 12 px (wystaje: „Tabela”)',
  ])
  assert.deepEqual(trafienia[0].elementy, [{ rola: 'button', tekst: 'A', selektor: 'button.A' }, { rola: 'button', tekst: 'B', selektor: 'button.B' }])
})

test('zlozTrafienia: powtarzalny uklad jednej trasy raz, dluga lista skrocona, brak elementow nie laczy tras, tresc ucieta', () => {
  assert.deepEqual(zlozTrafienia([{ trasa: '/', uklady: [uklad(), uklad(), uklad({ szerokosci: [375] })] }], []).trafienia.map((t) => t.takze), [[{ trasa: '/', szerokosci: [375] }]])
  const wiele = Array.from({ length: 9 }, (_, i) => element(`E${i}`, [0, 0, 1, 1]))
  const { trafienia } = zlozTrafienia([{ trasa: '/', uklady: [uklad({ elementy: wiele })] }], [])
  assert.equal(trafienia[0].opis, 'nachodzenie: „E0” na „E1” (cały układ: „E0”, „E1”, „E2”, „E3”, „E4”, „E5” i 3 innych)')
  assert.equal(zlozTrafienia([{ trasa: '/', uklady: [uklad({ elementy: wiele })] }], [{ trasa: '/', rodzaj: 'nachodzenie', elementy: ['E0', 'E1', 'E2', 'E3', 'E4', 'E5'] }]).trafienia.length, 0, 'wyjatek z tekstow opisu')
  const puste = uklad({ rodzaj: 'przewijanie', elementy: [] })
  assert.deepEqual(zlozTrafienia([{ trasa: '/a', uklady: [puste] }, { trasa: '/b', uklady: [puste] }], []).trafienia.map((t) => [t.trasa, t.opis]), [['/a', 'przewijanie w bok o 10 px'], ['/b', 'przewijanie w bok o 10 px']])
  assert.equal(zlozTrafienia([{ trasa: '/', uklady: [uklad({ rodzaj: 'przewijanie', uciete: true })] }], []).trafienia[0].opis, 'treść ucięta o 10 px, bo strona blokuje przewijanie w bok (wystaje: „A”, „B”)')
})

test('wyjatek projektu pasuje po trasie, rodzaju i zbiorze tekstow; trasa „*” dziala na kazdej', () => {
  const trasy = [{ trasa: '/', uklady: [uklad()] }]
  const ile = (/** @type {object} */ w) => zlozTrafienia(trasy, [{ trasa: '/', rodzaj: 'nachodzenie', elementy: ['B', ' A '], ...w }]).trafienia.length
  assert.equal(ile({}), 0)
  assert.equal(ile({ trasa: '*' }), 0)
  const naTrasie = (/** @type {string} */ trasa, /** @type {string} */ wzor) => zlozTrafienia([{ trasa, uklady: [uklad()] }], [{ trasa: wzor, rodzaj: 'nachodzenie', elementy: ['A', 'B'] }]).trafienia.length === 0
  assert.ok(naTrasie('/oferty/7f3a?tab=1', '/oferty/*') && naTrasie('/oferty/', '/oferty') && naTrasie('/#/konto', '/#/konto'))
  assert.ok(!naTrasie('/oferty/7f3a/edycja', '/oferty/*') && !naTrasie('/oferty/7f3a', '/oferty') && !naTrasie('/#/konto', '/'))
  for (const inne of [{ trasa: '/oferty' }, { rodzaj: 'odstęp' }, { elementy: ['A'] }, { elementy: ['A', 'B', 'C'] }]) assert.equal(ile(inne), 1, JSON.stringify(inne))
})

test('kod pomiaru to samodzielne wyrazenie: parsuje sie i nie siega po zmienne modulu', () => {
  assert.match(KOD_POMIARU, /^\(async function/)
  for (const kod of [KOD_POMIARU, KOD_ZAKONCZONYCH]) assert.doesNotThrow(() => new Script(kod))
})

/** @typedef {{ kod: number | null, stderr: string, wynik: ReturnType<typeof JSON.parse>, wywolania: string[][] }} Przebieg */

// Atrapa narzedzia: zapisuje argumenty, pamieta rozmiar okna i adres, odpowiada jak prawdziwe narzedzie z --json. `siec` planu to kolejne
// odpowiedzi podgladu zadan po otwarciu strony (ostatnia sie powtarza).
const ATRAPA = `#!${process.execPath}
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs')
const katalog = __dirname
const [, sesja, , ...a] = process.argv.slice(2)
appendFileSync(katalog + '/wywolania', JSON.stringify([sesja, ...a.slice(0, 3)]) + '\\n')
const plan = JSON.parse(readFileSync(katalog + '/plan.json', 'utf8'))
const stan = JSON.parse(readFileSync(katalog + '/stan.json', 'utf8'))
const zapisz = (z) => writeFileSync(katalog + '/stan.json', JSON.stringify({ ...stan, ...z }))
const odpowiedz = (data) => console.log(JSON.stringify({ success: true, data, error: null }))
const odmowa = (error) => { console.log(JSON.stringify({ success: false, data: null, error })); process.exitCode = 1 }
const sciezka = new URL(stan.adres || 'http://localhost/').pathname
if (a[0] === 'set') { if (plan.bezOkna) odmowa('Chrome not found'); else { zapisz({ szerokosc: Number(a[2]) }); odpowiedz({}) } }
else if (a[0] === 'open') {
  const u = new URL(a[1])
  if (plan.wisi === u.pathname) setTimeout(() => {}, 60000)
  else { zapisz({ adres: plan.przekierowania?.[u.pathname] ?? a[1], odczyty: 0 }); odpowiedz({}) }
} else if (a[0] === 'network' && a[2] === '--clear') odpowiedz({})
else if (a[0] === 'network') {
  const siec = plan.siec ?? [[]]
  zapisz({ odczyty: (stan.odczyty ?? 0) + 1 })
  odpowiedz({ requests: siec[Math.min(stan.odczyty ?? 0, siec.length - 1)] })
} else if (a[0] === 'get') odpowiedz({ url: stan.adres })
else if (a[0] === 'eval' && a[1].includes('POJEMNOSC_LISTY')) odpowiedz({ result: { ile: plan.zakonczone ?? {}, pelna: !!plan.pelna, poczatek: plan.poczatek ?? 0 } })
else if (a[0] === 'eval') odpowiedz({ result: { ...plan.pomiar, adres: plan.pozniej?.[sciezka] ?? stan.adres, status: plan.status?.[sciezka] ?? 200, okno: stan.szerokosc, dokument: Math.max(stan.szerokosc, plan.dokument?.[sciezka] ?? 0) } })
else odpowiedz({})
`

/** @type {import('node:http').Server} */
let serwer
let url = ''
before(async () => {
  serwer = createServer((zadanie, odpowiedz) => {
    if (zadanie.url !== '/bez-odpowiedzi') odpowiedz.end('ok')
  })
  await new Promise((gotowe) => serwer.listen(0, '127.0.0.1', () => gotowe(null)))
  const adres = serwer.address()
  url = `http://127.0.0.1:${adres && typeof adres === 'object' ? adres.port : 0}`
})
after(() => {
  serwer.closeAllConnections()
  serwer.close()
})

/**
 * @param {string[]} argumenty
 * @param {{ plan?: Record<string, unknown>, ustawienia?: string, bezNarzedzia?: boolean }} [o]
 * @returns {Promise<Przebieg>}
 */
async function cli(argumenty, { plan = {}, ustawienia, bezNarzedzia } = {}) {
  const katalog = mkdtempSync(join(tmpdir(), 'szerokosci-'))
  try {
    writeFileSync(join(katalog, 'plan.json'), JSON.stringify({ pomiar: pomiar({ wystajace: [{ rola: 'div', tekst: 'Wykres', selektor: 'div.w', klucz: 'div.w' }] }), ...plan }))
    writeFileSync(join(katalog, 'stan.json'), '{}')
    if (!bezNarzedzia) {
      writeFileSync(join(katalog, NARZEDZIE_JAZDY.nazwa), ATRAPA)
      chmodSync(join(katalog, NARZEDZIE_JAZDY.nazwa), 0o755)
    }
    if (ustawienia) {
      mkdirSync(join(katalog, '.claude'))
      writeFileSync(join(katalog, '.claude', 'projekt.json'), ustawienia)
    }
    const p = spawn(process.execPath, [CLI, '--projekt', katalog, ...argumenty], { env: { ...process.env, PATH: bezNarzedzia ? katalog : [katalog, process.env.PATH].join(delimiter) } })
    let [stdout, stderr] = ['', '']
    p.stdout.on('data', (d) => { stdout += d })
    p.stderr.on('data', (d) => { stderr += d })
    const kod = await new Promise((gotowe) => p.on('close', gotowe))
    const log = join(katalog, 'wywolania')
    const wywolania = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []
    return { kod, stderr, wynik: stdout ? JSON.parse(stdout) : null, wywolania }
  } finally {
    rmSync(katalog, { recursive: true, force: true })
  }
}
/** @param {Przebieg} p */
const niezmierzone = ({ wynik }) => wynik.nieZmierzono.map((/** @type {import('../szerokosci.mjs').NieZmierzono} */ n) => [n.trasa, n.szerokosci.length, n.powod])
const WSZYSTKIE = SZEROKOSCI_PRZEGLADU.length
// Limit, ktory ma minac: krotszy mijal tez zwyklym poleceniom atrapy, gdy komputer byl obciazony kilkoma zestawami testow naraz.
const LIMIT_PROBY_S = '12'

// Przebieg czeka na spokoj sieci przy kazdej szerokosci (kilka sekund na trase), wiec polecenia biegna rownolegle.
describe('polecenie', { concurrency: 5 }, () => {
  test('polecenie: rozmiar okna dla kazdej z siedmiu szerokosci i kazdej trasy; wlasna sesja zamknieta; kod 0', async () => {
    const { kod, wynik, wywolania } = await cli(['--trasy', '/,/oferty', '--trasy', '/', '--url', url])
    assert.equal(kod, 0)
    assert.deepEqual(wywolania.filter((w) => w[1] === 'set').map((w) => Number(w[3])), [...SZEROKOSCI_PRZEGLADU, ...SZEROKOSCI_PRZEGLADU])
    assert.deepEqual([...new Set(wywolania.filter((w) => w[1] === 'open').map((w) => w[2]))], [`${url}/`, `${url}/oferty`])
    assert.deepEqual(wywolania.slice(0, 8).map((w) => w[1]), ['set', 'network', 'open', 'network', 'network', 'network', 'get', 'eval'], 'trzy spokojne odczyty sieci przed pomiarem')
    assert.match(wywolania[0][0], /^e2e-szerokosci-\d+$/, 'dwa przeglady naraz nie dziela sesji')
    assert.equal(wywolania[wywolania.length - 1][1], 'close')
    assert.deepEqual([wynik.trafienia, wynik.nieZmierzono, wynik.findingNiezmierzonych], [[], [], null])
    assert.deepEqual(wynik.podsumowanie, { trasy: 2, szerokosci: SZEROKOSCI_PRZEGLADU, trafienia: 0, nieZmierzono: 0, pominieteWyjatki: 0 })
  })

  test('polecenie: trafienie daje kod 1; --sesja uzywa podanej sesji i zostawia ja otwarta; wyjatek projektu zdejmuje trafienie', async () => {
    const plan = { dokument: { '/wykres': 700 } }
    const { kod, wynik, wywolania } = await cli(['--trasy', '/wykres', '--url', url, '--sesja', 'tester'], { plan })
    assert.equal(kod, 1)
    assert.deepEqual(wynik.trafienia.map((/** @type {import('../szerokosci-ocena.mjs').Trafienie} */ t) => t.finding), ['przegląd szerokości: `/wykres` przy 320 px — przewijanie w bok o 380 px (wystaje: „Wykres”); to samo przy 375, 390 px'])
    assert.ok(wywolania.every((w) => w[0] === 'tester' && w[1] !== 'close'))
    const ustawienia = JSON.stringify({ szerokosciWyjatki: [{ trasa: '/wykres', rodzaj: 'przewijanie', elementy: ['Wykres'] }, { trasa: '/wykres', rodzaj: 'inny', elementy: ['x'] }, { trasa: '/', rodzaj: 'przewijanie', elementy: [] }] })
    const zWyjatkiem = await cli(['--trasy', '/wykres', '--url', url], { plan, ustawienia })
    assert.equal(zWyjatkiem.kod, 0)
    assert.equal(zWyjatkiem.wynik.podsumowanie.pominieteWyjatki, 1)
    assert.match(zWyjatkiem.wynik.uwaga, /pominięte wpisy .*"rodzaj":"inny".*"elementy":\[\]/, 'zly wpis nie znika po cichu')
    assert.match((await cli(['--trasy', '/wykres', '--url', url], { plan, ustawienia: '{ zly' })).wynik.uwaga, /projekt\.json/)
  })

  test('polecenie: strona czeka na dane do pierwszej odpowiedzi; zadanie przerwane i odpytywanie w petli nie wstrzymuja pomiaru', async () => {
    const zadanie = (/** @type {number | undefined} */ status, adres = '/api/dane', typ = 'Fetch', method = 'GET') => ({ url: adres.startsWith('/') ? `${url}${adres}` : adres, method, resourceType: typ, timestamp: Date.now(), ...(status ? { status } : {}) })
    const odczyty = async (/** @type {Record<string, unknown>} */ plan) => {
      const { wynik, wywolania } = await cli(['--trasy', '/', '--url', url, '--limit-s', plan.wisi ? LIMIT_PROBY_S : '30'], { plan })
      const pierwszyPomiar = wywolania.findIndex((w) => w[1] === 'get')
      return { odczyty: wywolania.slice(0, pierwszyPomiar === -1 ? undefined : pierwszyPomiar).filter((w) => w[1] === 'network' && w[3] !== '--clear').length, nieZmierzono: niezmierzone({ kod: 0, stderr: '', wynik, wywolania }) }
    }
    const [powolne, przerwane, petla, zdarzenia, pelnaLista, wiszace, drugiPost, przekierowane, worker, poprzednie] = await Promise.all([
      { siec: [[zadanie(undefined)], [zadanie(undefined)], [zadanie(200)]] },
      { siec: [[zadanie(undefined)]], zakonczone: { [`${url}/api/dane`]: 1 } },
      { siec: [[zadanie(200), zadanie(undefined)]] },
      { siec: [[zadanie(undefined, '/zdarzenia', 'EventSource')]] },
      { siec: [[{ ...zadanie(undefined), timestamp: Date.now() - 60_000 }]], pelna: true },
      { siec: [[zadanie(undefined, '/api/wisi?token=tajny')]], wisi: true },
      { siec: [[zadanie(200, '/graphql', 'Fetch', 'POST'), zadanie(undefined, '/graphql', 'Fetch', 'POST')], [zadanie(200, '/graphql', 'Fetch', 'POST'), zadanie(200, '/graphql', 'Fetch', 'POST')]], zakonczone: { [`${url}/graphql`]: 1 } },
      { siec: [[zadanie(undefined, '/start', 'Document'), zadanie(200, '/', 'Document')]] },
      { siec: [[zadanie(undefined, 'blob:http://x/1', 'Script'), { ...zadanie(undefined, '/worker.js', 'Script'), timestamp: Date.now() - 60_000 }]] },
      { siec: [[{ ...zadanie(undefined), timestamp: 1000 }]], poczatek: 2000 },
    ].map(odczyty))
    assert.deepEqual(powolne, { odczyty: 5, nieZmierzono: [] }, 'dwa odczyty czekania i trzy spokojne')
    assert.equal(przerwane.odczyty, 3, 'przerwane przez aplikacje')
    assert.equal(petla.odczyty, 3, 'kolejne odpytanie tego samego adresu')
    assert.equal(zdarzenia.odczyty, 3)
    assert.equal(drugiPost.odczyty, 4, 'drugie zapytanie POST na ten sam adres to inne dane')
    assert.equal(przekierowane.odczyty, 3, 'dokument sprzed przekierowania serwera')
    assert.equal(worker.odczyty, 3)
    assert.equal(poprzednie.odczyty, 3, 'zadanie poprzedniego dokumentu')
    assert.equal(pelnaLista.odczyty, 3, 'pelna lista wpisow: stare zadanie uznane za skonczone')
    assert.deepEqual(wiszace.nieZmierzono, [['/', WSZYSTKIE, `strona po ${LIMIT_PROBY_S} s nadal czeka na odpowiedź ${url}/api/wisi`]])
  })

  test('polecenie: przekierowanie daje wpis „nie zmierzono” z adresem bez parametrow i bez pomiaru trasy', async () => {
    const plan = { dokument: { '/logowanie': 900 }, przekierowania: { '/konto': `${url}/logowanie?token=tajny#x`, '/panel': `${url}/panel#/logowanie?kod=tajny`, '/lista': `${url}/lista/?strona=1` } }
    const p = await cli(['--trasy', '/konto,/panel,/lista', '--url', url], { plan })
    assert.equal(p.kod, 0)
    assert.deepEqual(niezmierzone(p), [['/konto', WSZYSTKIE, `strona zatrzymała się na ${url}/logowanie`], ['/panel', WSZYSTKIE, `strona zatrzymała się na ${url}/panel#/logowanie`]])
    assert.equal(p.wynik.findingNiezmierzonych, `Operator: przegląd szerokości nie zmierzył tras: /konto — strona zatrzymała się na ${url}/logowanie; /panel — strona zatrzymała się na ${url}/panel#/logowanie. Otwórz je w kilku szerokościach okna i sprawdź, czy nic się nie nakłada i strona nie przewija się w bok.`)
    assert.equal(p.wywolania.filter((w) => w[1] === 'eval').length, WSZYSTKIE, 'pomiar tylko na trasie /lista')
  })

  test('polecenie: przekierowanie w trakcie pomiaru i strona bledu nie sa pomiarem; kotwica trasy musi sie zgadzac', async () => {
    const plan = { dokument: { '/konto': 900, '/blad': 900 }, pozniej: { '/konto': `${url}/logowanie` }, status: { '/blad': 404 }, przekierowania: { '/kotwica': `${url}/kotwica#inna` } }
    const p = await cli(['--trasy', '/konto,/blad,/kotwica#ta', '--url', url], { plan })
    assert.deepEqual(niezmierzone(p), [['/konto', WSZYSTKIE, `strona zatrzymała się na ${url}/logowanie`], ['/blad', WSZYSTKIE, 'strona odpowiada kodem 404'], ['/kotwica#ta', WSZYSTKIE, `strona zatrzymała się na ${url}/kotwica`]])
    assert.deepEqual(p.wynik.trafienia, [])
  })

  test('polecenie: przekroczony limit jednej trasy daje „nie zmierzono”, pozostale trasy zmierzone w nowej sesji', async () => {
    const plan = { wisi: '/wisi', dokument: { '/wykres': 700 } }
    const p = await cli(['--trasy', '/bez-odpowiedzi,/wisi,/wykres', '--url', url, '--limit-s', LIMIT_PROBY_S], { plan })
    assert.equal(p.kod, 1)
    assert.deepEqual(niezmierzone(p), [['/bez-odpowiedzi', WSZYSTKIE, `serwer nie odpowiedział w ${LIMIT_PROBY_S} s`], ['/wisi', WSZYSTKIE, `przeglądarka nie odpowiedziała w ${LIMIT_PROBY_S} s`]])
    assert.deepEqual(p.wynik.trafienia.map((/** @type {import('../szerokosci-ocena.mjs').Trafienie} */ t) => t.trasa), ['/wykres'])
    assert.ok(!p.wywolania.some((w) => w[2] === `${url}/bez-odpowiedzi`), 'trasa bez odpowiedzi serwera nie trafia do przegladarki')
    const sesje = [...new Set(p.wywolania.map((w) => w[0]))]
    assert.equal(sesje.length, 2)
    assert.deepEqual(p.wywolania.filter((w) => w[1] === 'close').map((w) => w[0]).sort(), [...sesje].sort(), 'obie sesje zamkniete')
  })

  test('polecenie: serwer nie dziala — trasy w „nie zmierzono” bez otwierania przegladarki', async () => {
    const zamkniety = createServer()
    await new Promise((gotowe) => zamkniety.listen(0, '127.0.0.1', () => gotowe(null)))
    const adres = zamkniety.address()
    await new Promise((gotowe) => zamkniety.close(gotowe))
    const p = await cli(['--trasy', '/', '--url', `http://127.0.0.1:${adres && typeof adres === 'object' ? adres.port : 0}`])
    assert.deepEqual([p.kod, niezmierzone(p)], [0, [['/', WSZYSTKIE, 'serwer nie odpowiada (ECONNREFUSED)']]])
    assert.deepEqual(p.wywolania.map((w) => w[1]), ['close'])
  })

  test('polecenie: brak narzedzia albo okna przegladarki to kod 3 z komunikatem, a trasy ida do „nie zmierzono”', async () => {
    for (const [o, komunikat] of /** @type {const} */ ([[{ bezNarzedzia: true }, /ENOENT|brak programu/], [{ plan: { bezOkna: true } }, /Chrome not found/]])) {
      const p = await cli(['--trasy', '/,/oferty', '--url', url], o)
      assert.equal(p.kod, 3)
      assert.match(p.stderr, komunikat)
      assert.match(p.wynik.blad, komunikat)
      assert.deepEqual(niezmierzone(p).map((/** @type {string[]} */ [trasa]) => trasa), ['/', '/oferty'])
    }
  })

  test('polecenie: zle argumenty daja kod 2 bez uruchamiania przegladarki', async () => {
    for (const argumenty of [[], ['--trasy', '/'], ['--trasy', '/', '--url', 'localhost:5174'], ['--trasy', 'oferty', '--url', url], ['--trasy', 'https://inna.pl/x', '--url', url], ['--trasy', ' , ', '--url', url], ['--trasy', '/', '--url', url, '--sesja', 'a b'], ['--trasy', '/', '--url', url, '--limit-s', '0'], ['--nieznana']]) {
      const { kod, stderr, wywolania } = await cli(argumenty)
      assert.equal(kod, 2, argumenty.join(' '))
      assert.match(stderr, /Uzycie: szerokosci\.mjs/)
      assert.deepEqual(wywolania, [])
    }
  })
})
