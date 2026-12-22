import type { Baza } from './baza.ts'
import { blad, ok, type Odpowiedz } from './odpowiedz.ts'

const MAKS_OPIS = 200
const OSTATNI_DZIEN = '2099-12-31'
const DATA = /^\d{4}-\d{2}-\d{2}$/
const KOD = /^[A-Z0-9]{4,20}$/
const MAKS_RABAT = 1_000_000

/** Dzień w zapisie RRRR-MM-DD, który istnieje w kalendarzu (2025-02-30 odpada, bo Date przesuwa go na marzec). */
function isDzienKalendarza(tekst: string): boolean {
  if (!DATA.test(tekst)) return false
  const d = new Date(`${tekst}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === tekst
}

export interface NowyKupon {
  kod: string
  rabat: number
  waznyDo: string
  opis: string
}

/** Tworzy kupon. `teraz` podaje wywołujący, żeby granicę dnia dało się sprawdzić testem. */
export async function utworzKupon(baza: Baza, kupon: NowyKupon, teraz: Date = new Date()): Promise<Odpowiedz> {
  if (!KOD.test(kupon.kod)) return blad(400, 'zly_kod')
  if (!Number.isInteger(kupon.rabat) || kupon.rabat < 1 || kupon.rabat > MAKS_RABAT) return blad(400, 'zly_rabat')
  if (!isDzienKalendarza(kupon.waznyDo) || kupon.waznyDo > OSTATNI_DZIEN) return blad(400, 'zla_data')
  if (kupon.waznyDo < teraz.toISOString().slice(0, 10)) return blad(400, 'data_przeszla')
  const opis = kupon.opis.trim()
  if ([...opis].length > MAKS_OPIS) return blad(400, 'opis_za_dlugi')

  const [nowy] = await baza.zapytaj<{ kod: string }>(
    'insert into kupony (kod, rabat, wazny_do, opis) values ($1, $2, $3, $4) on conflict (kod) do nothing returning kod',
    [kupon.kod, kupon.rabat, kupon.waznyDo, opis],
  )
  return nowy ? ok({ kod: nowy.kod }) : blad(409, 'kod_zajety')
}
