import assert from 'node:assert/strict'
import test from 'node:test'

import { eksportPlatnosci } from './eksport.ts'

test('eksport obejmuje ostatni dzień okresu i podaje kwotę w złotych', async () => {
  const wywolania: unknown[][] = []
  const baza = {
    async zapytaj<T>(_sql: string, parametry: unknown[] = []) {
      wywolania.push(parametry)
      return [{ id: 'p1', kwota: 12050, utworzono: '2025-03-31T10:00:00Z' }] as T[]
    },
  }
  const w = await eksportPlatnosci(baza, { od: '2025-03-01', do: '2025-03-31' })
  assert.equal(w.status, 200)
  assert.deepEqual(wywolania, [['2025-03-01T00:00:00.000Z', '2025-04-01T00:00:00.000Z']])
  assert.deepEqual(w.tresc, { csv: 'id;kwota;data\np1;120.50;2025-03-31T10:00:00Z' })
})

test('eksport odrzuca datę w innym zapisie', async () => {
  const baza = { zapytaj: async () => { throw new Error('bez zapytania') } }
  const w = await eksportPlatnosci(baza, { od: '01.03.2025', do: '2025-03-31' })
  assert.deepEqual(w, { status: 400, tresc: { error: { code: 'zla_data' } } })
})
