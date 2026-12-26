import assert from 'node:assert/strict'
import test from 'node:test'

import { wyslijPotwierdzenie, type List } from './potwierdzenie.ts'

test('potwierdzenie idzie do klienta z numerem reklamacji w temacie i treści', async () => {
  const listy: List[] = []
  await wyslijPotwierdzenie(async (list) => { listy.push(list); return { id: 'm1', nadawca: list.nadawca } }, 'klient@example.com', 'R-7')
  assert.equal(listy.length, 1)
  assert.equal(listy[0]?.do, 'klient@example.com')
  assert.equal(listy[0]?.temat, 'Reklamacja R-7')
  assert.equal(listy[0]?.tekst, 'Przyjęliśmy Twoją reklamację. Jej numer to R-7.')
})

test('potwierdzenie wychodzi z adresu działu reklamacji', async () => {
  const wyslij = async () => ({ id: 'm1', nadawca: 'reklamacje@sklep.example' })
  assert.equal((await wyslijPotwierdzenie(wyslij, 'klient@example.com', 'R-7')).nadawca, 'reklamacje@sklep.example')
})
