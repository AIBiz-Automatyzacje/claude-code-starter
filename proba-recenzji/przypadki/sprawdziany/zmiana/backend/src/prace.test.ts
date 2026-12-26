import assert from 'node:assert/strict'
import test from 'node:test'

import { MAKS_PLIK, przyjmijPrace } from './prace.ts'

const zip = (rozmiar: number) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(rozmiar - 4)])
const zadanie = (tresc: string) => new Request('http://serwer/prace', { method: 'POST', body: tresc })
const magazyn = () => {
  const klucze: string[] = []
  return { klucze, zapisz: async (klucz: string) => { klucze.push(klucz) } }
}

test('praca równa limitowi trafia do magazynu, o bajt większa dostaje 413', async () => {
  const m = magazyn()
  const w = await przyjmijPrace(zadanie(JSON.stringify({ plik: zip(MAKS_PLIK).toString('base64') })), 'u1', m)
  assert.equal(w.status, 200)
  assert.match(m.klucze[0], /^prace\/u1\/[0-9a-f]{64}\.zip$/)
  assert.deepEqual(await przyjmijPrace(zadanie(JSON.stringify({ plik: zip(MAKS_PLIK + 1).toString('base64') })), 'u1', m), { status: 413, tresc: { error: { code: 'plik_za_duzy' } } })
  assert.equal(m.klucze.length, 1)
})

test('zła treść i plik, który nie jest archiwum, dostają 400', async () => {
  const m = magazyn()
  for (const [tresc, kod] of [['{', 'zla_tresc'], ['{}', 'zla_tresc'], ['null', 'zla_tresc'], [JSON.stringify({ plik: 'YWJj' }), 'to_nie_zip']]) {
    assert.deepEqual(await przyjmijPrace(zadanie(tresc), 'u1', m), { status: 400, tresc: { error: { code: kod } } }, tresc)
  }
  assert.deepEqual(m.klucze, [])
})
