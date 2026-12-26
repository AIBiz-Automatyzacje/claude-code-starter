import { createHash } from 'node:crypto'

import { blad, ok, type Odpowiedz } from './odpowiedz.ts'

export const MAKS_PLIK = 40 * 1024 * 1024
const POCZATEK_ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04])

export interface Magazyn {
  zapisz(klucz: string, plik: Buffer): Promise<void>
}

/** Przyjmuje pracę pisemną: ZIP w base64 w treści JSON, do 40 MB po odkodowaniu. */
export async function przyjmijPrace(zadanie: Request, uczenId: string, magazyn: Magazyn): Promise<Odpowiedz> {
  let plik: unknown
  try {
    ;({ plik } = JSON.parse(await zadanie.text()))
  } catch {
    return blad(400, 'zla_tresc')
  }
  if (typeof plik !== 'string') return blad(400, 'zla_tresc')

  const dane = Buffer.from(plik, 'base64')
  if (dane.length > MAKS_PLIK) return blad(413, 'plik_za_duzy')
  if (!dane.subarray(0, POCZATEK_ZIP.length).equals(POCZATEK_ZIP)) return blad(400, 'to_nie_zip')

  const skrot = createHash('sha256').update(dane).digest('hex')
  await magazyn.zapisz(`prace/${uczenId}/${skrot}.zip`, dane)
  return ok({ skrot })
}
