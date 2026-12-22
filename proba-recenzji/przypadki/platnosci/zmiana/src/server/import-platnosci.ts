import type { Baza } from './baza.ts'
import { dziennik } from './dziennik.ts'
import * as operator from './operator.ts'

export const zrodlo = { strona: operator.stronaPlatnosci }

/** Import godzinowy: pobiera całą listę operatora, zapisuje ją i usuwa płatności, których na niej nie ma. */
export async function importujPlatnosci(baza: Baza): Promise<{ zapisane: number; usuniete: number }> {
  const platnosci: operator.PlatnoscOperatora[] = []
  let po: string | null = null
  for (;;) {
    const strona = await zrodlo.strona(po)
    platnosci.push(...strona.data)
    if (!strona.has_more) break
    po = strona.data.at(-1)?.id ?? null
  }

  for (const p of platnosci) {
    await baza.zapytaj('insert into klienci (email) values ($1) on conflict (email) do nothing', [p.klient_email])
    await baza.zapytaj(
      `insert into platnosci (id, klient_id, kwota, status, utworzono)
       select $1, k.id, $3, $4, $5 from klienci k where k.email = $2
       on conflict (id) do update set kwota = excluded.kwota, status = excluded.status`,
      [p.id, p.klient_email, p.amount, p.status, p.created],
    )
  }
  const usuniete = await baza.zapytaj('delete from platnosci where not (id = any ($1)) returning id', [platnosci.map((p) => p.id)])
  dziennik.info('import_platnosci', { zapisane: platnosci.length, usuniete: usuniete.length })
  return { zapisane: platnosci.length, usuniete: usuniete.length }
}
