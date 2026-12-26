import assert from 'node:assert/strict'
import test from 'node:test'

import { czyKatalogDziala, nazwaKursu } from './katalog.ts'

test('nazwa kursu z katalogu, drugie pytanie bez żądania', async () => {
  let pytan = 0
  const pobierz = async () => { pytan += 1; return { nazwa: 'Angielski B1' } }
  assert.equal(await nazwaKursu('k1', pobierz), 'Angielski B1')
  assert.equal(await nazwaKursu('k1', pobierz), 'Angielski B1')
  assert.equal(pytan, 1)
})

test('awaria katalogu daje nazwę zastępczą', async () => {
  assert.equal(await nazwaKursu('k2', async () => { throw new Error('Katalog: 503') }), 'Inny kurs')
})

test('stan katalogu, także „nie działa”, jest ważny 30 s', async () => {
  const wyniki = [false, true]
  let teraz = 0
  const czy = () => czyKatalogDziala(async () => wyniki.shift()!, () => teraz)
  assert.equal(await czy(), false)
  teraz = 29_999
  assert.equal(await czy(), false)
  teraz = 30_000
  assert.equal(await czy(), true)
})
