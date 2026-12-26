const CENA_NETTO_CENTY = 4900
const LIMIT_CZASU_MS = 10_000

export interface UstawieniaPlatnosci {
  klucz: string
  adresAplikacji: string
}

/** Sesja Stripe Checkout za wyróżnienie projektu. Zwraca adres, na który przekierowujemy kupującego. */
export async function sesjaPlatnosci(projektId: string, ustawienia: UstawieniaPlatnosci, pobierz: typeof fetch = fetch): Promise<string> {
  const dane = new URLSearchParams({
    mode: 'payment',
    client_reference_id: projektId,
    success_url: `${ustawienia.adresAplikacji}/wyroznienie/dziekujemy`,
    cancel_url: `${ustawienia.adresAplikacji}/wyroznienie`,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'eur',
    'line_items[0][price_data][unit_amount]': String(CENA_NETTO_CENTY),
    'line_items[0][price_data][product_data][name]': 'Wyróżnienie projektu na 30 dni',
  })
  const odpowiedz = await pobierz('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { authorization: `Bearer ${ustawienia.klucz}` },
    body: dane,
    signal: AbortSignal.timeout(LIMIT_CZASU_MS),
  })
  if (!odpowiedz.ok) throw new Error(`Stripe odpowiedział ${odpowiedz.status}`)
  const sesja: unknown = await odpowiedz.json()
  if (typeof sesja !== 'object' || sesja === null || !('url' in sesja) || typeof sesja.url !== 'string') {
    throw new Error('Stripe nie zwrócił adresu sesji')
  }
  return sesja.url
}
