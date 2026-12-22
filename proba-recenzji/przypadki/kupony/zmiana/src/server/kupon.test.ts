import assert from 'node:assert/strict'
import test from 'node:test'

import { utworzKupon } from './kupon.ts'

const TERAZ = new Date('2025-03-15T23:59:00Z')
const KUPON = { kod: 'WIOSNA25', rabat: 1000, waznyDo: '2025-03-15', opis: 'Wiosenny rabat' }

const ZAPIS = 'insert into kupony (kod, rabat, wazny_do, opis) values ($1, $2, $3, $4) on conflict (kod) do nothing returning kod'

const baza = (zajete: string[] = []) => {
  const zapisy: { sql: string; parametry: unknown[] }[] = []
  return {
    zapisy,
    async zapytaj<T>(sql: string, parametry: unknown[] = []) {
      if (zajete.includes(String(parametry[0]))) return [] as T[]
      zapisy.push({ sql, parametry })
      return [{ kod: parametry[0] }] as T[]
    },
  }
}

const odmowa = (kod: string, status = 400) => ({ status, tresc: { error: { code: kod } } })

test('kupon ważny do dzisiaj włącznie zapisuje się z przyciętym opisem', async () => {
  const b = baza()
  assert.deepEqual(await utworzKupon(b, { ...KUPON, opis: '  Wiosenny rabat ' }, TERAZ), { status: 200, tresc: { kod: 'WIOSNA25' } })
  assert.deepEqual(b.zapisy, [{ sql: ZAPIS, parametry: ['WIOSNA25', 1000, '2025-03-15', 'Wiosenny rabat'] }])
})

test('data: zły zapis, dzień spoza kalendarza, za daleka i wczorajsza są odrzucone bez zapisu', async () => {
  const b = baza()
  for (const waznyDo of ['15.03.2025', '2025-02-30', '2025-13-45', '2100-01-01', '9999-12-31']) {
    assert.deepEqual(await utworzKupon(b, { ...KUPON, waznyDo }, TERAZ), odmowa('zla_data'), waznyDo)
  }
  for (const waznyDo of ['2025-03-14', '0001-01-01']) {
    assert.deepEqual(await utworzKupon(b, { ...KUPON, waznyDo }, TERAZ), odmowa('data_przeszla'), waznyDo)
  }
  assert.deepEqual(b.zapisy, [])
  assert.equal((await utworzKupon(b, { ...KUPON, waznyDo: '2099-12-31' }, TERAZ)).status, 200)
})

test('opis liczony w znakach: polskie litery i emoji równe limitowi przechodzą (odstępy na brzegach się nie liczą), jeden znak więcej nie', async () => {
  for (const znak of ['ż', '🎁']) {
    assert.equal((await utworzKupon(baza(), { ...KUPON, opis: ` ${znak.repeat(200)} ` }, TERAZ)).status, 200, znak)
    assert.deepEqual(await utworzKupon(baza(), { ...KUPON, opis: znak.repeat(201) }, TERAZ), odmowa('opis_za_dlugi'), znak)
  }
})

test('kod i rabat poza zakresem oraz zajęty kod', async () => {
  for (const kod of ['ABC', 'wiosna25', 'A'.repeat(21), 'WIOSNA 25']) assert.deepEqual(await utworzKupon(baza(), { ...KUPON, kod }, TERAZ), odmowa('zly_kod'), kod)
  for (const kod of ['ABCD', 'A'.repeat(20)]) assert.equal((await utworzKupon(baza(), { ...KUPON, kod }, TERAZ)).status, 200, kod)
  for (const rabat of [0, -1, 1.5, 1_000_001, Number.NaN]) assert.deepEqual(await utworzKupon(baza(), { ...KUPON, rabat }, TERAZ), odmowa('zly_rabat'), String(rabat))
  for (const rabat of [1, 1_000_000]) assert.equal((await utworzKupon(baza(), { ...KUPON, rabat }, TERAZ)).status, 200, String(rabat))
  assert.deepEqual(await utworzKupon(baza(['WIOSNA25']), KUPON, TERAZ), odmowa('kod_zajety', 409))
})
