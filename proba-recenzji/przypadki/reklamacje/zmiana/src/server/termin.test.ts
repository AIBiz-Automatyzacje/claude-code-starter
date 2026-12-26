import assert from 'node:assert/strict'
import test from 'node:test'

const DZIEN_MS = 86_400_000
const czyWTerminie = (dostarczono: string, dzis: string) => (Date.parse(dzis) - Date.parse(dostarczono)) / DZIEN_MS <= 14

test('termin liczy się przez granicę miesiąca', () => {
  assert.equal(czyWTerminie('2025-02-20', '2025-03-06'), true)
  assert.equal(czyWTerminie('2025-02-20', '2025-03-07'), false)
})
