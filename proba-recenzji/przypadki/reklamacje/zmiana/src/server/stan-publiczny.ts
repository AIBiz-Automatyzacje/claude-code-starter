import type { Baza } from './baza.ts'
import { blad, ok, type Odpowiedz } from './odpowiedz.ts'

/** GET /stan/:numer — strona bez logowania. */
export async function stanPubliczny(baza: Baza, numer: string): Promise<Odpowiedz> {
  const [wiersz] = await baza.zapytaj<{ numer: string; stan: string }>('select * from reklamacje_z_klientem where numer = $1', [numer])
  return wiersz ? ok({ numer: wiersz.numer, stan: wiersz.stan }) : blad(404, 'brak_reklamacji')
}
