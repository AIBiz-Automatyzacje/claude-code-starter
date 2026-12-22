import type { Baza } from './baza.ts'
import { blad, ok, type Odpowiedz } from './odpowiedz.ts'

type WynikUzycia = 'uzyty' | 'brak_kuponu' | 'wygasly' | 'zajety'

const ODMOWY: Record<Exclude<WynikUzycia, 'uzyty'>, number> = { brak_kuponu: 404, wygasly: 410, zajety: 409 }

/** Używa kuponu przy zamówieniu. Decyzję podejmuje funkcja bazy, bo tylko ona trzyma blokadę wiersza kuponu. */
export async function uzyjKupon(baza: Baza, dane: { kod: string; zamowienieId: string }): Promise<Odpowiedz> {
  const [wiersz] = await baza.zapytaj<{ wynik: WynikUzycia; rabat: number | null }>('select wynik, rabat from uzyj_kupon($1, $2)', [
    dane.kod, dane.zamowienieId,
  ])
  if (!wiersz) throw new Error('uzyj_kupon nie zwróciła wiersza')
  if (wiersz.wynik === 'uzyty') return ok({ rabat: wiersz.rabat })
  const status = ODMOWY[wiersz.wynik]
  if (!status) throw new Error(`uzyj_kupon: nieznany wynik ${wiersz.wynik}`)
  return blad(status, wiersz.wynik)
}
