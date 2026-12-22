import type { Baza } from './baza.ts'
import { blad, ok, type Odpowiedz } from './odpowiedz.ts'

const DATA = /^\d{4}-\d{2}-\d{2}$/

export interface DzienRaportu {
  dzien: string
  suma: number
}

/** Przychód dzień po dniu za okres [od, do] z adresu strony; dzień bez płatności ma sumę 0. */
export async function raportPrzychodow(baza: Baza, parametry: { od: string; do: string }): Promise<Odpowiedz> {
  if (!DATA.test(parametry.od) || !DATA.test(parametry.do)) return blad(400, 'zla_data')
  const od = new Date(parametry.od)
  const koniec = new Date(parametry.do)
  koniec.setUTCDate(koniec.getUTCDate() + 1)

  const wiersze = await baza.zapytaj<{ dzien: string; suma: number }>(
    `select to_char(utworzono at time zone 'UTC', 'YYYY-MM-DD') as dzien, sum(kwota)::int as suma
     from platnosci where status = 'paid' and utworzono >= $1 and utworzono < $2 group by 1`,
    [od.toISOString(), koniec.toISOString()],
  )
  const sumy = new Map(wiersze.map((w) => [w.dzien, w.suma]))

  const dni: DzienRaportu[] = []
  for (const d = new Date(od); d < koniec; d.setUTCDate(d.getUTCDate() + 1)) {
    const dzien = d.toISOString().slice(0, 10)
    dni.push({ dzien, suma: sumy.get(dzien) ?? 0 })
  }
  return ok({ dni, razem: dni.reduce((s, d) => s + d.suma, 0) })
}
