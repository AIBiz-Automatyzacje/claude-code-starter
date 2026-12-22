import assert from 'node:assert/strict'
import test, { mock } from 'node:test'

import { importujPlatnosci, zrodlo } from './import-platnosci.ts'

const platnosc = (id: string) => ({ id, klient_email: 'jan@example.com', amount: 9900, status: 'paid', created: '2025-03-01T10:00:00Z' })

test('import łączy strony i usuwa płatności, których operator nie zwraca', async (t) => {
  t.after(() => mock.restoreAll())
  const strony = [{ data: [platnosc('p1')], has_more: true }, { data: [platnosc('p2')], has_more: false }]
  const strona = mock.method(zrodlo, 'strona', async () => strony.shift()!)
  const zapytania: { sql: string; parametry: unknown[] }[] = []
  const baza = {
    async zapytaj<T>(sql: string, parametry: unknown[] = []) {
      zapytania.push({ sql, parametry })
      return (sql.startsWith('delete') ? [{ id: 'p0' }] : []) as T[]
    },
  }

  const w = await importujPlatnosci(baza)

  assert.deepEqual(w, { zapisane: 2, usuniete: 1 })
  assert.equal(strona.mock.callCount(), 2)
  assert.deepEqual(zapytania.at(-1)?.parametry, [['p1', 'p2']])
})
