import assert from 'node:assert/strict'
import test from 'node:test'

import type { Baza } from './baza.ts'
import { wyslijCertyfikat } from './certyfikat.ts'
import type { Wiadomosc } from './poczta.ts'
import { wyslijPrzypomnienia } from './przypomnienia.ts'

/** Baza z odpowiedziami wg początku zapytania; zapisuje kolejność poleceń. */
const baza = (odpowiedzi: Record<string, unknown[]>) => {
  const polecenia: string[] = []
  const zapytaj = async <T>(sql: string) => {
    polecenia.push(sql.split(' ')[0])
    return (Object.entries(odpowiedzi).find(([poczatek]) => sql.startsWith(poczatek))?.[1] ?? []) as T[]
  }
  const b: Baza = { zapytaj, naJednym: (praca) => praca({ zapytaj }) }
  return { b, polecenia }
}

test('przypomnienie idzie do każdego ucznia z terminem w najbliższej dobie', async () => {
  const { b, polecenia } = baza({ 'update terminy': [{ id: 't1', email: 'ola@example.com', tytul: 'B1', kiedy: '2025-03-02' }] })
  const wyslane: Wiadomosc[] = []
  assert.equal(await wyslijPrzypomnienia(b, async (w) => { wyslane.push(w) }), 1)
  assert.deepEqual(wyslane, [{ szablon: 'przypomnienie', do: 'ola@example.com', dane: { tytul: 'B1', kiedy: '2025-03-02' } }])
  assert.equal(polecenia.at(-1), 'commit')
})

test('certyfikat: pierwszy klik wysyła, drugi nie, nieznany dostaje 404', async () => {
  const wyslane: Wiadomosc[] = []
  const wyslij = async (w: Wiadomosc) => { wyslane.push(w) }
  const c = { email: 'ola@example.com', link: 'https://szkola.example/c/1' }
  assert.deepEqual(await wyslijCertyfikat(baza({ 'select email': [{ ...c, wyslano: null }] }).b, 'c1', wyslij), { status: 200, tresc: { wyslano: true } })
  assert.deepEqual(await wyslijCertyfikat(baza({ 'select email': [{ ...c, wyslano: '2025-03-01' }] }).b, 'c1', wyslij), { status: 200, tresc: { wyslano: false } })
  assert.equal((await wyslijCertyfikat(baza({}).b, 'c9', wyslij)).status, 404)
  assert.deepEqual(wyslane, [{ szablon: 'certyfikat', do: c.email, dane: { link: c.link } }])
})

test('certyfikat: nieudana wysyłka wycofuje transakcję i oddaje 502', async () => {
  const { b, polecenia } = baza({ 'select email': [{ email: 'ola@example.com', link: 'x', wyslano: null }] })
  const w = await wyslijCertyfikat(b, 'c1', async () => { throw new Error('Poczta: 503') })
  assert.deepEqual(w, { status: 502, tresc: { error: { code: 'wysylka_nieudana' } } })
  assert.equal(polecenia.at(-1), 'rollback')
  assert.ok(!polecenia.includes('update'))
})
