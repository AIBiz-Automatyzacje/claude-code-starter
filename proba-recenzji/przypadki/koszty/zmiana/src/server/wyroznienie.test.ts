import assert from 'node:assert/strict'
import test from 'node:test'

import { sesjaPlatnosci } from './wyroznienie.ts'

const USTAWIENIA = { klucz: 'klucz-testowy', adresAplikacji: 'https://app.example' }

test('sesja płatności: cena netto, identyfikator projektu i adres z odpowiedzi', async () => {
  let cialo = new URLSearchParams()
  const adres = await sesjaPlatnosci('p-1', USTAWIENIA, async (_adres, opcje) => {
    cialo = opcje?.body as URLSearchParams
    return Response.json({ url: 'https://stripe.example/s1' })
  })
  assert.equal(adres, 'https://stripe.example/s1')
  assert.equal(cialo.get('client_reference_id'), 'p-1')
  assert.equal(cialo.get('line_items[0][price_data][unit_amount]'), '4900')
})

test('sesja płatności: odmowa Stripe i odpowiedź bez adresu to błąd', async () => {
  await assert.rejects(sesjaPlatnosci('p-1', USTAWIENIA, async () => new Response('', { status: 402 })), /402/)
  await assert.rejects(sesjaPlatnosci('p-1', USTAWIENIA, async () => Response.json({})), /adresu sesji/)
})
