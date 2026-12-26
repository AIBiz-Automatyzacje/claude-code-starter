import assert from 'node:assert/strict'
import test from 'node:test'

import { eksportCsv, eksportJson } from './eksport.ts'

const ZAMOWIENIA = [{ numer: 'Z-1', suma: 12_550 }]

test('eksport JSON podaje sumę w złotych', () => {
  assert.equal(eksportJson(ZAMOWIENIA), '[{"numer":"Z-1","suma":125.5}]')
})

test('eksport CSV ma nagłówek i sumę w złotych', () => {
  assert.equal(eksportCsv(ZAMOWIENIA), 'numer;suma\nZ-1;125.5')
})
