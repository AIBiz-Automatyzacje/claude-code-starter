const LIMIT_MS = 15_000

export class BladApi extends Error {
  readonly status: number
  readonly kod: string
  constructor(status: number, kod: string) {
    super(`API: ${status} ${kod}`)
    this.status = status
    this.kod = kod
  }
}

/** Żądanie do serwera panelu. Rzuca BladApi przy odmowie i TimeoutError po 15 s. */
export async function api<T>(sciezka: string, opcje: { metoda?: 'GET' | 'POST'; tresc?: unknown } = {}): Promise<T> {
  const odp = await fetch(`/api${sciezka}`, {
    method: opcje.metoda ?? 'GET',
    headers: { 'content-type': 'application/json' },
    body: opcje.tresc === undefined ? undefined : JSON.stringify(opcje.tresc),
    signal: AbortSignal.timeout(LIMIT_MS),
  })
  const dane = await odp.json()
  if (!odp.ok) throw new BladApi(odp.status, dane?.error?.code ?? 'nieznany')
  return dane as T
}
