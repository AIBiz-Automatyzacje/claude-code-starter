import type { Baza } from './baza.ts'
import { blad, ok, type Odpowiedz } from './odpowiedz.ts'

const DATA = /^\d{4}-\d{2}-\d{2}$/

/** Eksport płatności do CSV za okres [od, do], oba dni włącznie. */
export async function eksportPlatnosci(baza: Baza, parametry: { od: string; do: string }): Promise<Odpowiedz> {
  if (!DATA.test(parametry.od) || !DATA.test(parametry.do)) return blad(400, 'zla_data')
  const koniec = new Date(parametry.do)
  koniec.setUTCDate(koniec.getUTCDate() + 1)
  const wiersze = await baza.zapytaj<{ id: string; kwota: number; utworzono: string }>(
    'select id, kwota, utworzono from platnosci where utworzono >= $1 and utworzono < $2 order by utworzono',
    [new Date(parametry.od).toISOString(), koniec.toISOString()],
  )
  const csv = ['id;kwota;data', ...wiersze.map((w) => `${w.id};${(w.kwota / 100).toFixed(2)};${w.utworzono}`)].join('\n')
  return ok({ csv })
}
