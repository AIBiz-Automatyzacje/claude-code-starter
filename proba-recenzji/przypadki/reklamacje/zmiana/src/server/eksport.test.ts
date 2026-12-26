import assert from 'node:assert/strict'
import test from 'node:test'

import * as eksport from './eksport.ts'

const ZAMOWIENIA = [{ numer: 'Z-1', suma: 12_550 }]

test('eksport JSON podaje sumę w złotych', () => {
  assert.equal(eksport.eksportJson(ZAMOWIENIA), '[{"numer":"Z-1","suma":125.5}]')
})

test('eksport CSV zniknął', () => {
  assert.equal('eksportCsv' in eksport, false)
  assert.deepEqual(Object.keys(eksport), ['eksportJson'])
})
