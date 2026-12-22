import { dziennik } from './dziennik.ts'

const ADRES = 'https://api.operator.example/v1'
const LIMIT_MS = 10_000

export interface PlatnoscOperatora {
  id: string
  klient_email: string
  amount: number
  status: string
  created: string
}

export interface WynikZwrotu {
  id: string
  tryb: 'live' | 'dry_run'
  status: 'succeeded' | 'pending' | 'failed'
}

async function wywolaj<T>(sciezka: string, opcje: RequestInit = {}): Promise<T> {
  const odp = await fetch(`${ADRES}${sciezka}`, {
    ...opcje,
    headers: { authorization: `Bearer ${process.env.OPERATOR_KLUCZ}`, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(LIMIT_MS),
  })
  if (!odp.ok) throw new Error(`Operator ${opcje.method ?? 'GET'} ${sciezka}: ${odp.status} ${await odp.text()}`)
  return (await odp.json()) as T
}

/** Jedna strona listy płatności; pusta, gdy operator nie odpowiada. */
export async function stronaPlatnosci(po: string | null): Promise<{ data: PlatnoscOperatora[]; has_more: boolean }> {
  try {
    return await wywolaj(`/payments?limit=100${po ? `&starting_after=${encodeURIComponent(po)}` : ''}`)
  } catch {
    dziennik.info('operator_niedostepny')
    return { data: [], has_more: false }
  }
}

export async function wyslijZwrot(platnoscId: string, powod: string): Promise<WynikZwrotu> {
  return wywolaj('/refunds', {
    method: 'POST',
    body: JSON.stringify({ payment: platnoscId, reason: powod, mode: process.env.OPERATOR_TRYB ?? 'live' }),
  })
}
