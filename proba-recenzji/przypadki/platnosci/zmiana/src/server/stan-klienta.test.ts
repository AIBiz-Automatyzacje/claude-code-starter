import assert from 'node:assert/strict'
import test from 'node:test'

import { doZaplaty, stanKlienta } from './stan-klienta.ts'

test('stan klienta ze statusu subskrypcji', () => {
  assert.equal(stanKlienta({ status: 'active', koniec_okresu: '2025-04-01' }), 'placi')
  assert.equal(stanKlienta({ status: 'past_due', koniec_okresu: '2025-04-01' }), 'zalega')
  assert.equal(stanKlienta({ status: 'canceled', koniec_okresu: '2025-04-01' }), 'zrezygnowal')
})

test('kwota do zapłaty z faktury', () => {
  assert.equal(doZaplaty({ amount_due: 9900, amount_paid: 0, amount_remaining: 9900 }), 9900)
  assert.equal(doZaplaty(null), 0)
})
