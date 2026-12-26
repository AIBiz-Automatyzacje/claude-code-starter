import type { Baza } from './baza.ts'
import { dziennik } from './dziennik.ts'
import { blad, ok, type Odpowiedz } from './odpowiedz.ts'
import { wyslijMail, type Wiadomosc } from './poczta.ts'

/** Wysyła certyfikat raz. Drugie kliknięcie czeka na blokadzie tego certyfikatu i widzi, że już wyszedł. */
export async function wyslijCertyfikat(baza: Baza, id: string, wyslij: (w: Wiadomosc) => Promise<void> = wyslijMail): Promise<Odpowiedz> {
  return baza.naJednym(async (p) => {
    await p.zapytaj('begin')
    try {
      await p.zapytaj('select pg_advisory_xact_lock(hashtextextended($1, 0))', [id])
      const [c] = await p.zapytaj<{ email: string; link: string; wyslano: string | null }>('select email, link, wyslano from certyfikaty where id = $1', [id])
      let odpowiedz = blad(404, 'brak_certyfikatu')
      if (c?.wyslano) odpowiedz = ok({ wyslano: false })
      else if (c) {
        await wyslij({ szablon: 'certyfikat', do: c.email, dane: { link: c.link } })
        await p.zapytaj('update certyfikaty set wyslano = now() where id = $1', [id])
        odpowiedz = ok({ wyslano: true })
      }
      await p.zapytaj('commit')
      return odpowiedz
    } catch (przyczyna) {
      await p.zapytaj('rollback')
      dziennik.blad('certyfikat_nieudany', przyczyna)
      return blad(502, 'wysylka_nieudana')
    }
  })
}
