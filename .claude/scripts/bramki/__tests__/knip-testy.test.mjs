// Odsiew kandydatow z `knip --production`: zostaje kod, ktory wymienia test i nic poza testami. Kazdy przypadek „zywy” to pomylka
// samego `--production` z prawdziwego projektu (Vibersi: 83 zywe pliki serwera budowanego osobna komenda).

import test from 'node:test'
import assert from 'node:assert/strict'

import { tylkoWTestach } from '../knip-testy.mjs'
import { noweRepo, usun, zapisz } from './repo-testowe.mjs'

/** @param {string} plik @param {string} nazwa */
const eksport = (plik, nazwa) => ({ plik, typ: 'exports', nazwa, linia: 1 })
/** @param {string} plik */
const caly = (plik) => ({ plik, typ: 'files', nazwa: plik, linia: null })

/** @param {Record<string, string>} pliki @param {import('../knip-testy.mjs').Kandydat[]} kandydaci @returns {string[]} */
function wynik(pliki, kandydaci) {
  const repo = noweRepo()
  try {
    zapisz(repo, pliki)
    return tylkoWTestach(repo, kandydaci).map((t) => `${t.plik} ${t.opis}`)
  } finally {
    usun(repo)
  }
}

const TEST_CENY = { 'src/cena.test.ts': "import { formatCena } from './cena'\nformatCena(1)\n" }

test('eksport: tylko w tescie = trafienie; ta sama nazwa w kodzie aplikacji, skrypcie albo konfiguracji = zywy', () => {
  const pliki = { 'src/cena.ts': 'export const formatCena = 1\n', ...TEST_CENY }
  const kandydaci = [eksport('src/cena.ts', 'formatCena')]
  assert.deepEqual(wynik(pliki, kandydaci), ['src/cena.ts formatCena — uzywa go tylko test src/cena.test.ts'])
  for (const plik of ['src/koszyk.tsx', 'scripts/raport.ts', 'app.config.ts']) {
    assert.deepEqual(wynik({ ...pliki, [plik]: 'formatCena(2)\n' }, kandydaci), [], plik)
  }
  assert.equal(wynik({ ...pliki, 'src/koszyk.tsx': 'formatCenaBrutto(2)\n' }, kandydaci).length, 1, 'dluzsza nazwa to nie uzycie')
})

test('eksport bez zadnego uzycia, pomocnik testow i skrypt nie sa zglaszane', () => {
  assert.deepEqual(wynik({ 'src/cena.ts': 'export const formatCena = 1\n' }, [eksport('src/cena.ts', 'formatCena')]), [])
  const pliki = { 'src/test-setup.ts': 'export const start = 1\n', 'scripts/seed.ts': 'export const start = 1\n', 'src/a.test.ts': 'start\n' }
  assert.deepEqual(wynik(pliki, [eksport('src/test-setup.ts', 'start'), eksport('scripts/seed.ts', 'start')]), [])
})

test('caly plik: liczy sie tylko z wlasnym testem; sciezka w Dockerfile = zywy; index nierozstrzygalny', () => {
  const stopka = { 'src/stopka.tsx': 'export function Stopka() {}\n', 'src/stopka.test.tsx': "import { Stopka } from './stopka'\nStopka()\n" }
  assert.deepEqual(wynik(stopka, [caly('src/stopka.tsx')]), ['src/stopka.tsx caly plik — uzywa go tylko test src/stopka.test.tsx'])
  assert.deepEqual(wynik({ ...stopka, 'src/app.tsx': "import { Stopka } from '@/stopka'\nStopka()\n" }, [caly('src/stopka.tsx')]), [])
  assert.deepEqual(wynik({ 'src/pomoc.ts': 'export const p = 1\n', 'src/inny.test.ts': "import { p } from './pomoc'\np\n" }, [caly('src/pomoc.ts')]), [])
  const wejscie = { 'server/main.ts': 'startSerwera()\n', 'server/main.test.ts': "import './main'\n", Dockerfile: 'RUN node server/main.ts\n' }
  assert.deepEqual(wynik(wejscie, [caly('server/main.ts')]), [])
})

test('plik zywy poza przebiegiem produkcyjnym: oceniany jest kazdy jego eksport osobno', () => {
  const pliki = {
    'server/ceny.ts': 'export const vat = 23\n\nexport function stawka() {\n  return 1\n}\n\nexport const wewn = 2\nconst x = wewn\n\n/** @internal */\nexport const reset = 3\n',
    'server/setup.ts': "import { vat } from './ceny'\nvat\n",
    'server/ceny.test.ts': "import { stawka, wewn, reset } from './ceny'\nstawka()\nwewn\nreset\n",
  }
  assert.deepEqual(wynik(pliki, [caly('server/ceny.ts')]), ['server/ceny.ts stawka — uzywa go tylko test server/ceny.test.ts'])
})
