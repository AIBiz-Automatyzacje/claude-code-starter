import type { Baza } from './baza.ts'
import { ok, type Odpowiedz } from './odpowiedz.ts'

/** Procent obecności, który uczeń widzi na swojej stronie głównej. */
export async function procentObecnosci(baza: Baza, uczenId: string): Promise<Odpowiedz> {
  const wpisy = await baza.zapytaj<{ stan: string }>('select stan from obecnosci where uczen_id = $1', [uczenId])
  if (!wpisy.length) return ok({ procent: null })
  const obecny = wpisy.filter((w) => w.stan === 'obecny').length
  return ok({ procent: Math.round((obecny / wpisy.length) * 100) })
}
