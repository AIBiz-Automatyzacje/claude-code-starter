// Start narzedzia makiet z `--tylko-otwarte` (proba kontrolna): strona dostaje tylko punkty otwarte i ich ekrany, wiec licznik
// ekranow liczy tylko je. Punkt zamkniety w trakcie przegladu zostaje na liscie, a otwarty pozniej (dogrywka) na nia wchodzi.

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import test from 'node:test'

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'makieta.mjs')
const SMOKE = 'docs/operator/2026-12-18-sklep-smoke.md'

/** @param {string} nazwa @returns {string} */
const tresc = (nazwa) => `Telefon: \`/${nazwa}\` obok \`visual-diff/${nazwa}-figma.png\` (viewport 390×844) → zgodne`
// Punkt „d”: zgloszenie operatora po poprawce — czeka na jego ocene, wiec jest otwarty.
const CHECKLISTA = `- [x] *(2026-12-18: zgodne — ocena agenta)* ${tresc('a')}\n- [ ] *(2026-12-18: próba kontrolna — agent ocenił jako zgodne)* ${tresc('b')}\n- [x] ${tresc('c')}\n- [ ] *(2026-12-18: poprawione w abc1234, do sprawdzenia)* ${tresc('d')}\n`

/** @returns {Promise<number>} wolny port */
const wolnyPort = () => new Promise((ok) => {
  const s = createServer()
  s.listen(0, '127.0.0.1', () => {
    const { port } = /** @type {import('node:net').AddressInfo} */ (s.address())
    s.close(() => ok(port))
  })
})

/** @param {string[]} flagi @param {(k: { start: any, plik: string, dane: () => Promise<any>, decyzja: (body: unknown) => Promise<number>, zakoncz: () => Promise<any> }) => Promise<void>} cialo */
async function zNarzedziem(flagi, cialo) {
  const projekt = mkdtempSync(join(tmpdir(), 'makieta-otwarte-'))
  const plik = join(projekt, SMOKE)
  for (const [p, t] of Object.entries({ [SMOKE]: CHECKLISTA, 'docs/completed/sklep/visual-diff/b-figma.png': 'png' })) {
    mkdirSync(join(projekt, p, '..'), { recursive: true })
    writeFileSync(join(projekt, p), t)
  }
  const port = await wolnyPort()
  const cli = (/** @type {string[]} */ a) => spawnSync(process.execPath, [CLI, ...a, '--projekt', projekt], { encoding: 'utf8', env: { ...process.env, TMPDIR: projekt } })
  try {
    const w = cli(['start', '--smoke', SMOKE, '--aplikacja', `http://127.0.0.1:${await wolnyPort()}`, '--port', String(port), ...flagi])
    assert.equal(w.status, 0, w.stdout + w.stderr)
    const start = JSON.parse(w.stdout)
    const headers = { 'x-makieta-token': new URL(start.link).searchParams.get('t') ?? '', 'content-type': 'application/json' }
    const api = `http://127.0.0.1:${port}/__makieta/api/`
    await cialo({
      start, plik, dane: async () => (await (await fetch(`${api}punkty`, { headers })).json()).data,
      decyzja: async (body) => (await fetch(`${api}decyzja`, { method: 'POST', headers, body: JSON.stringify(body) })).status,
      zakoncz: async () => {
        assert.equal((await fetch(`${api}zakoncz`, { method: 'POST', headers })).status, 200)
        return JSON.parse(cli(['czekaj', '--limit-min', '0.01']).stdout.split('\n')[0])
      },
    })
  } finally {
    cli(['stop'])
    rmSync(projekt, { recursive: true, force: true })
  }
}

/** @param {any} d dane strony @returns {[string[], string[]]} trasy punktow i nazwy ekranow */
const widoczne = (d) => [d.punkty.map((/** @type {{ trasa: string }} */ p) => p.trasa), d.ekrany.map((/** @type {{ ekran: string }} */ e) => e.ekran)]

test('z --tylko-otwarte strona dostaje tylko punkty otwarte i ich ekrany, a wynik startu liczy tylko je; bez opcji wszystkie', async () => {
  await zNarzedziem(['--tylko-otwarte'], async ({ start, dane }) => {
    assert.deepEqual([start.punkty, start.ekrany, start.bezMakiety], [2, 2, ['d']])
    assert.deepEqual(widoczne(await dane()), [['/b', '/d'], ['b', 'd']])
  })
  await zNarzedziem([], async ({ start, dane }) => {
    assert.deepEqual([start.punkty, start.ekrany, start.bezMakiety], [4, 4, ['a', 'c', 'd']])
    assert.deepEqual(widoczne(await dane()), [['/a', '/b', '/c', '/d'], ['a', 'b', 'c', 'd']])
  })
})

test('punkt zamknięty w trakcie przeglądu zostaje na stronie ze statusem; punkt otwarty później (dogrywka) dochodzi', () => zNarzedziem(['--tylko-otwarte'], async ({ plik, dane, decyzja, zakoncz }) => {
  const b = (await dane()).punkty[0]
  assert.equal(await decyzja({ punkt: b.id, linia: b.tekst, decyzja: 'zgodne' }), 200)
  writeFileSync(plik, readFileSync(plik, 'utf8').replace(`- [x] ${tresc('c')}`, `- [ ] ${tresc('c')}`))
  const d = await dane()
  assert.deepEqual(widoczne(d), [['/b', '/c', '/d'], ['b', 'c', 'd']])
  assert.deepEqual(d.punkty.map((/** @type {{ status: string }} */ p) => p.status), ['zgodny', 'otwarty', 'poprawione'])
  const czekaj = (await zakoncz())?.podsumowanie
  assert.deepEqual([czekaj.punkty, czekaj.zgodny, czekaj.otwarty, czekaj.poprawione], [3, 1, 1, 1], 'koniec przeglądu liczy punkty ze strony')
}))
