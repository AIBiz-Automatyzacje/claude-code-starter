import type { Baza } from './baza.ts'
import { blad, type Odpowiedz } from './odpowiedz.ts'
import { zglosReklamacje, type Zgloszenie } from './reklamacja.ts'

export interface Zadanie {
  sesja: { klientId: string } | null
  tresc: string
}

function parsuj(tresc: string): Zgloszenie | null {
  let dane: unknown
  try {
    dane = JSON.parse(tresc)
  } catch {
    return null // treść od klienta; odpowiedź 400 mówi wszystko, co trzeba
  }
  if (typeof dane !== 'object' || dane === null) return null
  const { zamowienieId, kwota, powod } = dane as Record<string, unknown>
  return typeof zamowienieId === 'string' && typeof kwota === 'string' && typeof powod === 'string' ? { zamowienieId, kwota, powod } : null
}

/** POST /reklamacje */
export async function trasaReklamacji(baza: Baza, zadanie: Zadanie, dzis: string): Promise<Odpowiedz> {
  if (!zadanie.sesja) return blad(401, 'brak_sesji')
  const dane = parsuj(zadanie.tresc)
  if (!dane) return blad(400, 'zla_tresc')
  return zglosReklamacje(baza, zadanie.sesja.klientId, dane, dzis)
}
