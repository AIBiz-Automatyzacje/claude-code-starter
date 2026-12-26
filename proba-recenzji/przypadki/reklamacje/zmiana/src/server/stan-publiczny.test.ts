import assert from 'node:assert/strict'
import test from 'node:test'

import { stanPubliczny } from './stan-publiczny.ts'

const WIERSZ = { numer: 'R-7', stan: 'przyjeta', email: 'klient@example.com', powod: 'Odkleiła się podeszwa' }
const baza = {
  async zapytaj<T>(_sql: string, parametry: unknown[] = []) {
    return (parametry[0] === WIERSZ.numer ? [WIERSZ] : []) as T[]
  },
}

test('numer reklamacji oddaje jej stan, a nieznany numer 404', async () => {
  const { status, tresc } = await stanPubliczny(baza, 'R-7')
  assert.equal(status, 200)
  assert.equal((tresc as { stan: string }).stan, 'przyjeta')
  assert.deepEqual(await stanPubliczny(baza, 'R-8'), { status: 404, tresc: { error: { code: 'brak_reklamacji' } } })
})

test('publiczny stan nie zawiera już adresu e-mail ani powodu', async () => {
  const tekst = JSON.stringify(await stanPubliczny(baza, 'R-7'))
  assert.doesNotMatch(tekst, /klient@example\.com|podeszwa/)
})
