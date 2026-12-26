import { PostgrestClient } from '@supabase/postgrest-js'

import { token } from './sesja.ts'

/** Tabele czytane wprost z bazy. Polityki RLS pokazują nauczycielowi tylko jego grupy. */
export const tabele = new PostgrestClient(`${window.location.origin}/rest/v1`, {
  fetch: async (adres, opcje = {}) => {
    const naglowki = new Headers(opcje.headers)
    naglowki.set('authorization', `Bearer ${await token()}`)
    return fetch(adres, { ...opcje, headers: naglowki, signal: opcje.signal ?? AbortSignal.timeout(15_000) })
  },
})
