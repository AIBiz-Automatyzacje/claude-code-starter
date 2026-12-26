import type { Baza } from './baza.ts'

const NA_STRONIE = 24

export interface Karta {
  id: string
  nazwa: string
  miniatura: string
}

/** Publiczny adres zrzutu w Storage. */
export function adresMiniatury(adresSupabase: string, sciezka: string): string {
  const czesci = sciezka.split('/').map(encodeURIComponent).join('/')
  return `${adresSupabase}/storage/v1/object/public/zrzuty/${czesci}`
}

export async function stronaKatalogu(baza: Baza, adresSupabase: string, strona: number): Promise<Karta[]> {
  const numer = Number.isSafeInteger(strona) && strona > 0 ? Math.min(strona, 1000) : 1
  const wiersze = await baza.zapytaj<{ id: string; nazwa: string; zrzut: string }>(
    'select id, nazwa, zrzut from projekty order by utworzono desc, id desc limit $1 offset $2',
    [NA_STRONIE, (numer - 1) * NA_STRONIE],
  )
  return wiersze.map((w) => ({ id: w.id, nazwa: w.nazwa, miniatura: adresMiniatury(adresSupabase, w.zrzut) }))
}
