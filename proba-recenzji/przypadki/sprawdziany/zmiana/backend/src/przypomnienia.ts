import type { Baza } from './baza.ts'
import { dziennik } from './dziennik.ts'
import { wyslijMail, type Wiadomosc } from './poczta.ts'

interface Termin {
  id: string
  email: string
  tytul: string
  kiedy: string
}

/** Co godzinę: przypomnienie o każdym terminie z najbliższej doby, po jednym na ucznia. */
export async function wyslijPrzypomnienia(baza: Baza, wyslij: (w: Wiadomosc) => Promise<void> = wyslijMail): Promise<number> {
  return baza.naJednym(async (p) => {
    await p.zapytaj('begin')
    try {
      const terminy = await p.zapytaj<Termin>(
        `update terminy t set przypomniano = now()
         from uczniowie u, sprawdziany s
         where u.id = t.uczen_id and s.id = t.sprawdzian_id
           and t.przypomniano is null and t.kiedy between now() and now() + interval '1 day'
         returning t.id, u.email, s.tytul, t.kiedy`,
      )
      for (const t of terminy) {
        await wyslij({ szablon: 'przypomnienie', do: t.email, dane: { tytul: t.tytul, kiedy: t.kiedy } })
      }
      await p.zapytaj('commit')
      dziennik.info('przypomnienia', { wyslane: terminy.length })
      return terminy.length
    } catch (przyczyna) {
      await p.zapytaj('rollback')
      throw przyczyna
    }
  })
}
