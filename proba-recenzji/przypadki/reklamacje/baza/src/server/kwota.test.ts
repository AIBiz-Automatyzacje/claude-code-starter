import assert from 'node:assert/strict'
import test from 'node:test'

import { naGrosze } from './kwota.ts'

test('kwota z przecinkiem, kropką i bez groszy zamienia się na grosze', () => {
  for (const [tekst, grosze] of [['12,50', 1250], ['12.50', 1250], ['12,5', 1250], ['12', 1200], [' 0,05 ', 5]] as const) {
    assert.equal(naGrosze(tekst), grosze, tekst)
  }
})

test('tekst, który nie jest kwotą, daje null', () => {
  for (const tekst of ['', 'abc', '-5', '1,234', '1 000', '12,']) assert.equal(naGrosze(tekst), null, tekst)
})
