import type { Baza } from './baza.ts'
import { dziennik } from './dziennik.ts'
import { blad, ok, type Odpowiedz } from './odpowiedz.ts'
import { wyslijZwrot, type WynikZwrotu } from './operator.ts'

export const MAKS_POWOD = 500

/** Zwrot całej płatności: najpierw operator, potem wpis w tabeli zwrotów. */
export async function zwrocPlatnosc(
  baza: Baza,
  dane: { platnoscId: string; powod: string },
  wyslij: (id: string, powod: string) => Promise<WynikZwrotu> = wyslijZwrot,
): Promise<Odpowiedz> {
  const powod = dane.powod.trim()
  if (!powod) return blad(400, 'brak_powodu')
  if (Buffer.byteLength(powod) > MAKS_POWOD) return blad(400, 'powod_za_dlugi')

  const [platnosc] = await baza.zapytaj<{ id: string; status: string }>('select id, status from platnosci where id = $1', [dane.platnoscId])
  if (!platnosc) return blad(404, 'brak_platnosci')
  if (platnosc.status !== 'paid') return blad(409, 'nie_do_zwrotu')

  let wynik: WynikZwrotu
  try {
    wynik = await wyslij(platnosc.id, powod)
  } catch (przyczyna) {
    dziennik.blad('zwrot_nieudany', przyczyna)
    return blad(502, 'operator_niedostepny')
  }
  await baza.zapytaj('insert into zwroty (id, platnosc_id, powod, tryb, status) values ($1, $2, $3, $4, $5)', [
    wynik.id, platnosc.id, powod, wynik.tryb, wynik.status,
  ])
  return ok({ zwrot: wynik })
}
