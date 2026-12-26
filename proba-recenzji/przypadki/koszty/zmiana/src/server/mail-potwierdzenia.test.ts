import assert from 'node:assert/strict'
import test from 'node:test'

import { wyslijPotwierdzenie } from './mail-potwierdzenia.ts'

test('potwierdzenie idzie na adres kupującego z kluczem powtórzenia', async () => {
  let opcjeWysylki: RequestInit | undefined
  await wyslijPotwierdzenie('z-1', 'kupujacy@example.com', 'klucz-testowy', async (_adres, opcje) => {
    opcjeWysylki = opcje
    return Response.json({ id: 'm1' })
  })
  const cialo = JSON.parse(String(opcjeWysylki?.body))
  assert.deepEqual(cialo.to, ['kupujacy@example.com'])
  assert.equal(new Headers(opcjeWysylki?.headers).get('idempotency-key'), 'potwierdzenie-z-1')
})
