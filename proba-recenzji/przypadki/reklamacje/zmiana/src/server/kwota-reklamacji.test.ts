import assert from 'node:assert/strict'
import test from 'node:test'

import { naGrosze } from './kwota.ts'

test('kwota reklamacji z przecinkiem', () => {
  assert.equal(naGrosze('99,90'), 9990)
})

test('kwota reklamacji z kropką', () => {
  assert.equal(naGrosze('99.90'), 9990)
})

test('kwota reklamacji bez groszy', () => {
  assert.equal(naGrosze('99'), 9900)
})

test('ujemna kwota reklamacji i litery są odrzucone', () => {
  assert.equal(naGrosze('-10'), null)
  assert.equal(naGrosze('sto'), null)
})
