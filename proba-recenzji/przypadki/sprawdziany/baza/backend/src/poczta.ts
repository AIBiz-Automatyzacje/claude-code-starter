const ADRES = 'https://api.poczta.example/v1/wiadomosci'
const LIMIT_MS = 10_000

export interface Wiadomosc {
  szablon: string
  do: string
  dane: Record<string, string>
}

/** Wysyła jedną wiadomość. Rzuca, gdy dostawca odmówi albo nie odpowie w 10 s. */
export async function wyslijMail(w: Wiadomosc): Promise<void> {
  const odp = await fetch(ADRES, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.POCZTA_KLUCZ}`, 'content-type': 'application/json' },
    body: JSON.stringify(w),
    signal: AbortSignal.timeout(LIMIT_MS),
  })
  if (!odp.ok) throw new Error(`Poczta: ${odp.status}`)
}
