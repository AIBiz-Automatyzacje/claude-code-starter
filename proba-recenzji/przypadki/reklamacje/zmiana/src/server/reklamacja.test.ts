import assert from 'node:assert/strict'
import test from 'node:test'

import { zglosReklamacje } from './reklamacja.ts'

const KLIENT = 'k1'
const ZGLOSZENIE = { zamowienieId: 'z1', kwota: '120,00', powod: 'Odkleiła się podeszwa' }
const ZAMOWIENIE = { klient_id: KLIENT, suma: 24_900, dostarczono: '2025-03-01' as string | null }

const baza = (zamowienie: Partial<typeof ZAMOWIENIE> = {}) => {
  const zapisy: unknown[][] = []
  return {
    zapisy,
    async zapytaj<T>(sql: string, parametry: unknown[] = []) {
      if (sql.startsWith('select')) return (parametry[0] === 'z1' ? [{ ...ZAMOWIENIE, ...zamowienie }] : []) as T[]
      zapisy.push(parametry)
      return [{ numer: 'R-7' }] as T[]
    },
  }
}
const odmowa = (status: number, kod: string) => ({ status, tresc: { error: { code: kod } } })

test('reklamacja zapisuje kwotę w groszach i przycięty powód, oddaje numer', async () => {
  const b = baza()
  assert.deepEqual(await zglosReklamacje(b, KLIENT, { ...ZGLOSZENIE, powod: ' Odkleiła się podeszwa ' }, '2025-03-05'), { status: 200, tresc: { numer: 'R-7' } })
  assert.deepEqual(b.zapisy, [['z1', 12_000, 'Odkleiła się podeszwa', '2025-03-05']])
})

test('czternasty dzień po dostawie jest jeszcze w terminie', async () => {
  assert.equal((await zglosReklamacje(baza(), KLIENT, ZGLOSZENIE, '2025-03-15')).status, 200)
})

test('piętnasty dzień po dostawie jest po terminie', async () => {
  const b = baza()
  assert.deepEqual(await zglosReklamacje(b, KLIENT, ZGLOSZENIE, '2025-03-16'), odmowa(409, 'po_terminie'))
  assert.deepEqual(b.zapisy, [])
})

test('niedostarczone zamówienie nie przyjmuje reklamacji', async () => {
  assert.deepEqual(await zglosReklamacje(baza({ dostarczono: null }), KLIENT, ZGLOSZENIE, '2025-03-05'), odmowa(409, 'niedostarczone'))
})

test('kwota równa zamówieniu przechodzi, o grosz wyższa nie', async () => {
  assert.equal((await zglosReklamacje(baza(), KLIENT, { ...ZGLOSZENIE, kwota: '249,00' }, '2025-03-05')).status, 200)
  assert.deepEqual(await zglosReklamacje(baza(), KLIENT, { ...ZGLOSZENIE, kwota: '249,01' }, '2025-03-05'), odmowa(400, 'kwota_za_wysoka'))
})

test('zerowa kwota i tekst zamiast kwoty są odrzucone', async () => {
  for (const kwota of ['0', 'dużo']) assert.deepEqual(await zglosReklamacje(baza(), KLIENT, { ...ZGLOSZENIE, kwota }, '2025-03-05'), odmowa(400, 'zla_kwota'), kwota)
})

test('powód: 10 i 500 znaków przechodzi, 9 i 501 nie', async () => {
  for (const n of [10, 500]) assert.equal((await zglosReklamacje(baza(), KLIENT, { ...ZGLOSZENIE, powod: 'ą'.repeat(n) }, '2025-03-05')).status, 200, String(n))
  assert.deepEqual(await zglosReklamacje(baza(), KLIENT, { ...ZGLOSZENIE, powod: 'ą'.repeat(9) }, '2025-03-05'), odmowa(400, 'powod_za_krotki'))
  assert.deepEqual(await zglosReklamacje(baza(), KLIENT, { ...ZGLOSZENIE, powod: 'ą'.repeat(501) }, '2025-03-05'), odmowa(400, 'powod_za_dlugi'))
})

test('jednowyrazowy powód jest za krótki', async () => {
  assert.deepEqual(await zglosReklamacje(baza(), KLIENT, { ...ZGLOSZENIE, powod: 'Dziura' }, '2025-03-05'), odmowa(400, 'powod_za_krotki'))
})
