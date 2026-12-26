const LIMIT_MS = 15_000

export class BladApi extends Error {
  readonly status: number
  constructor(status: number) {
    super(`API: ${status}`)
    this.status = status
  }
}

/** Żądanie do serwera. Rzuca BladApi przy odmowie i TimeoutError po 15 s. */
export async function api<T>(sciezka: string, opcje: { metoda?: 'GET' | 'PUT' | 'POST'; tresc?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const limit = AbortSignal.timeout(LIMIT_MS)
  const odp = await fetch(`/api${sciezka}`, {
    method: opcje.metoda ?? 'GET',
    headers: { 'content-type': 'application/json' },
    body: opcje.tresc === undefined ? undefined : JSON.stringify(opcje.tresc),
    signal: opcje.signal ? AbortSignal.any([limit, opcje.signal]) : limit,
  })
  if (!odp.ok) throw new BladApi(odp.status)
  return (await odp.json()) as T
}
