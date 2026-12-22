import assert from 'node:assert/strict'
import test from 'node:test'

import { zwrocPlatnosc } from './zwrot.ts'

const baza = (platnosci: { id: string; status: string }[]) => {
  const zapisy: unknown[][] = []
  return {
    zapisy,
    async zapytaj<T>(sql: string, parametry: unknown[] = []) {
      if (sql.startsWith('insert')) zapisy.push(parametry)
      return (sql.startsWith('select') ? platnosci.filter((p) => p.id === parametry[0]) : []) as T[]
    },
  }
}
const wyslij = async (id: string) => ({ id: `z-${id}`, tryb: 'live' as const, status: 'succeeded' as const })

test('zwrot zapisuje wynik operatora', async () => {
  const b = baza([{ id: 'p1', status: 'paid' }])
  const w = await zwrocPlatnosc(b, { platnoscId: 'p1', powod: 'Rezygnacja' }, wyslij)
  assert.equal(w.status, 200)
  assert.deepEqual(b.zapisy, [['z-p1', 'p1', 'Rezygnacja', 'live', 'succeeded']])
})

test('zwrot odrzuca powód dłuższy niż 500 znaków', async () => {
  const b = baza([{ id: 'p1', status: 'paid' }])
  const w = await zwrocPlatnosc(b, { platnoscId: 'p1', powod: 'a'.repeat(501) }, wyslij)
  assert.notEqual(w.status, 200)
  assert.equal(b.zapisy.length, 0)
})

test('zwrot nie zapisuje niczego, gdy operator nie odpowiada', async () => {
  const b = baza([{ id: 'p2', status: 'paid' }])
  await zwrocPlatnosc(b, { platnoscId: 'p1', powod: 'Rezygnacja' }, async () => { throw new Error('timeout') })
  assert.equal(b.zapisy.length, 0)
})
