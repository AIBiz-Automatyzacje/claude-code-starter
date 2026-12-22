import assert from 'node:assert/strict'
import test from 'node:test'

import { raportPrzychodow } from './raport.ts'

const baza = (wiersze: { dzien: string; suma: number }[]) => ({
  async zapytaj<T>() {
    return wiersze as T[]
  },
})

test('raport ma każdy dzień okresu, dni bez płatności z zerem', async () => {
  const w = await raportPrzychodow(baza([{ dzien: '2025-03-02', suma: 5000 }]), { od: '2025-03-01', do: '2025-03-03' })
  assert.deepEqual(w.tresc, {
    dni: [{ dzien: '2025-03-01', suma: 0 }, { dzien: '2025-03-02', suma: 5000 }, { dzien: '2025-03-03', suma: 0 }],
    razem: 5000,
  })
})

test('raport odrzuca datę w innym zapisie', async () => {
  const w = await raportPrzychodow(baza([]), { od: 'wczoraj', do: '2025-03-03' })
  assert.equal(w.status, 400)
})
