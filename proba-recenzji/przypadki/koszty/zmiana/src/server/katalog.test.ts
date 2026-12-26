import assert from 'node:assert/strict'
import test from 'node:test'

import type { Baza } from './baza.ts'
import { adresMiniatury, stronaKatalogu } from './katalog.ts'

test('adres miniatury: koszyk zrzutów, ścieżka zakodowana po częściach', () => {
  assert.equal(adresMiniatury('https://x.example', 'p1/zrzut 1.png'), 'https://x.example/storage/v1/object/public/zrzuty/p1/zrzut%201.png')
})

test('strona katalogu: limit 24, przesunięcie i karta z miniaturą', async () => {
  const wywolania: unknown[][] = []
  const baza: Baza = {
    async zapytaj<T>(_sql: string, parametry: unknown[] = []) {
      wywolania.push(parametry)
      return [{ id: 'a', nazwa: 'Projekt A', zrzut: 'a/1.png' }] as T[]
    },
  }
  const karty = await stronaKatalogu(baza, 'https://x.example', 2)
  assert.deepEqual(wywolania, [[24, 24]])
  assert.deepEqual(karty, [{ id: 'a', nazwa: 'Projekt A', miniatura: 'https://x.example/storage/v1/object/public/zrzuty/a/1.png' }])
  await stronaKatalogu(baza, 'https://x.example', Number.NaN)
  assert.deepEqual(wywolania[1], [24, 0])
})
