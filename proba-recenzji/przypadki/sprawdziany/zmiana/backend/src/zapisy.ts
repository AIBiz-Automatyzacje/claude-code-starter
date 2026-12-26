import type { Baza } from './baza.ts'
import { blad, ok, type Odpowiedz } from './odpowiedz.ts'

/** Dopisuje do grupy uczniów z wczytanego pliku zapisów, dopasowanych po adresie e-mail. */
export async function dopiszUczniow(baza: Baza, plikId: string, grupaId: string): Promise<Odpowiedz> {
  const dopisani = await baza.zapytaj<{ uczen_id: string }>(
    `insert into grupy_uczniowie (grupa_id, uczen_id)
     select $2, u.id from zapisy z join uczniowie u on lower(u.email) = lower(z.email)
     where z.plik_id = $1
     on conflict do nothing returning uczen_id`,
    [plikId, grupaId],
  )
  return ok({ dopisani: dopisani.length })
}

/** Grupa po kodzie z tablicy; wielkość liter nie ma znaczenia. */
export async function grupaPoKodzie(baza: Baza, kod: string): Promise<Odpowiedz> {
  const [grupa] = await baza.zapytaj<{ id: string; nazwa: string }>('select id, nazwa from grupy where lower(kod) = lower($1)', [kod.trim()])
  return grupa ? ok(grupa) : blad(404, 'zly_kod')
}

/** Zestawienie dla dyrekcji: wszyscy uczniowie z liczbą oddanych sprawdzianów. */
export async function zestawienie(baza: Baza): Promise<Odpowiedz> {
  const wiersze = await baza.zapytaj<{ id: string; imie: string; oddane: number }>(
    `select u.id, u.imie,
       (select count(distinct o.sprawdzian_id)::int from odpowiedzi o where o.uczen_id = u.id) as oddane
     from uczniowie u order by u.imie`,
  )
  return ok({ uczniowie: wiersze })
}
