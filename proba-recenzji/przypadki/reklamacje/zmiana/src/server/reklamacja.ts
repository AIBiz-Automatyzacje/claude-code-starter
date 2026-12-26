import type { Baza } from './baza.ts'
import { naGrosze } from './kwota.ts'
import { blad, ok, type Odpowiedz } from './odpowiedz.ts'
import { czyWTerminie } from './termin.ts'

export const MIN_POWOD = 10
export const MAKS_POWOD = 500

export interface Zgloszenie {
  zamowienieId: string
  kwota: string
  powod: string
}

interface Zamowienie {
  klient_id: string
  suma: number
  dostarczono: string | null
}

const ZAPIS = `insert into reklamacje (numer, zamowienie_id, kwota, powod, odpowiedz_do)
values ('R-' || nextval('numery_reklamacji'), $1, $2, $3, $4::date + 14)
on conflict (zamowienie_id) do nothing returning numer`

export async function zglosReklamacje(baza: Baza, klientId: string, dane: Zgloszenie, dzis: string): Promise<Odpowiedz> {
  const kwota = naGrosze(dane.kwota)
  if (kwota === null || kwota === 0) return blad(400, 'zla_kwota')
  const powod = dane.powod.trim()
  const znakow = [...powod].length
  if (znakow < MIN_POWOD) return blad(400, 'powod_za_krotki')
  if (znakow > MAKS_POWOD) return blad(400, 'powod_za_dlugi')

  const [zamowienie] = await baza.zapytaj<Zamowienie>('select klient_id, suma, dostarczono from zamowienia where id = $1', [dane.zamowienieId])
  if (!zamowienie || zamowienie.klient_id !== klientId) return blad(404, 'brak_zamowienia')
  if (zamowienie.dostarczono === null) return blad(409, 'niedostarczone')
  if (!czyWTerminie(zamowienie.dostarczono, dzis)) return blad(409, 'po_terminie')
  if (kwota > zamowienie.suma) return blad(400, 'kwota_za_wysoka')

  const [zapis] = await baza.zapytaj<{ numer: string }>(ZAPIS, [dane.zamowienieId, kwota, powod, dzis])
  return zapis ? ok({ numer: zapis.numer }) : blad(409, 'juz_zgloszona')
}
