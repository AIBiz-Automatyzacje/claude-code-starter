import assert from 'node:assert/strict'
import test from 'node:test'

import { uzyjKupon } from './uzycie.ts'

const DANE = { kod: 'WIOSNA25', zamowienieId: '7d5c1f0e-0000-4000-8000-000000000001' }

const baza = (wiersze: { wynik: string; rabat: number | null }[]) => {
  const wywolania: { sql: string; parametry: unknown[] }[] = []
  return {
    wywolania,
    async zapytaj<T>(sql: string, parametry: unknown[] = []) {
      wywolania.push({ sql, parametry })
      return wiersze as T[]
    },
  }
}

test('użyty kupon oddaje rabat z bazy, a serwer przekazuje kod i zamówienie', async () => {
  const b = baza([{ wynik: 'uzyty', rabat: 1000 }])
  assert.deepEqual(await uzyjKupon(b, DANE), { status: 200, tresc: { rabat: 1000 } })
  assert.deepEqual(b.wywolania, [{ sql: 'select wynik, rabat from uzyj_kupon($1, $2)', parametry: [DANE.kod, DANE.zamowienieId] }])
})

test('każda odmowa bazy ma swój status i kod', async () => {
  for (const [wynik, status] of [['brak_kuponu', 404], ['wygasly', 410], ['zajety', 409]] as const) {
    assert.deepEqual(await uzyjKupon(baza([{ wynik, rabat: null }]), DANE), { status, tresc: { error: { code: wynik } } }, wynik)
  }
})

test('wynik spoza umowy z bazą i brak wiersza to wyjątek, nie sukces', async () => {
  await assert.rejects(uzyjKupon(baza([{ wynik: 'nowy_stan', rabat: null }]), DANE), /nieznany wynik nowy_stan/)
  await assert.rejects(uzyjKupon(baza([]), DANE), /nie zwróciła wiersza/)
})
