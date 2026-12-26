import assert from 'node:assert/strict'
import test from 'node:test'

import { trasaReklamacji } from './trasa-reklamacji.ts'

const DZIS = '2025-03-05'
const SESJA = { klientId: 'k1' }
const TRESC = { zamowienieId: 'z1', kwota: '120,00', powod: 'Odkleiła się podeszwa' }
const zadanie = (tresc: Partial<typeof TRESC> = {}) => ({ sesja: SESJA, tresc: JSON.stringify({ ...TRESC, ...tresc }) })
const baza = {
  async zapytaj<T>(sql: string) {
    return [sql.startsWith('select') ? { klient_id: 'k1', suma: 24_900, dostarczono: '2025-03-01' } : { numer: 'R-7' }] as T[]
  },
}
const odmowa = (status: number, kod: string) => ({ status, tresc: { error: { code: kod } } })

test('poprawne żądanie oddaje numer reklamacji', async () => {
  assert.deepEqual(await trasaReklamacji(baza, zadanie(), DZIS), { status: 200, tresc: { numer: 'R-7' } })
})

test('żądanie bez sesji dostaje 401', async () => {
  assert.deepEqual(await trasaReklamacji(baza, { ...zadanie(), sesja: null }, DZIS), odmowa(401, 'brak_sesji'))
})

test('treść, która nie jest JSON-em, albo bez pola dostaje 400', async () => {
  for (const tresc of ['{', 'null', '{"zamowienieId":"z1","kwota":"5"}']) assert.deepEqual(await trasaReklamacji(baza, { sesja: SESJA, tresc }, DZIS), odmowa(400, 'zla_tresc'), tresc)
})

test('trasa: reklamacja po terminie dostaje odmowę reguł reklamacji bez zmian', async () => {
  assert.deepEqual(await trasaReklamacji(baza, zadanie(), '2025-04-01'), odmowa(409, 'po_terminie'))
})

test('trasa: kwota o grosz wyższa od zamówienia', async () => {
  assert.deepEqual(await trasaReklamacji(baza, zadanie({ kwota: '249,01' }), DZIS), odmowa(400, 'kwota_za_wysoka'))
})

test('trasa: zerowa kwota', async () => {
  assert.deepEqual(await trasaReklamacji(baza, zadanie({ kwota: '0' }), DZIS), odmowa(400, 'zla_kwota'))
})

test('trasa: powód z 9 znaków', async () => {
  assert.deepEqual(await trasaReklamacji(baza, zadanie({ powod: 'ą'.repeat(9) }), DZIS), odmowa(400, 'powod_za_krotki'))
})

test('trasa: powód z 501 znaków', async () => {
  assert.deepEqual(await trasaReklamacji(baza, zadanie({ powod: 'ą'.repeat(501) }), DZIS), odmowa(400, 'powod_za_dlugi'))
})
