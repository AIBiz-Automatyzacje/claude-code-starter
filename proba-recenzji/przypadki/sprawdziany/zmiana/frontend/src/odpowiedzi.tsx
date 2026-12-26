import { useEffect, useState } from 'react'

import { tabele } from './tabele.ts'

interface Odpowiedz {
  id: string
  sprawdzian_id: string
  uczen_id: string
  tresc: string
  ocena: number | null
  wyslano: string
}

interface Filtr {
  sprawdzianId: string
  tylkoNieocenione: boolean
}

async function pobierz(filtr: Filtr): Promise<Odpowiedz[]> {
  const { data, error } = await tabele.from('odpowiedzi').select('*')
  if (error) throw error
  return (data as Odpowiedz[])
    .filter((o) => o.sprawdzian_id === filtr.sprawdzianId && (!filtr.tylkoNieocenione || o.ocena === null))
    .sort((a, b) => b.wyslano.localeCompare(a.wyslano))
}

export function Odpowiedzi({ sprawdzianId }: { sprawdzianId: string }) {
  const [tylkoNieocenione, setTylkoNieocenione] = useState(false)
  const [lista, setLista] = useState<Odpowiedz[] | null>(null)
  const [blad, setBlad] = useState(false)
  const filtr: Filtr = { sprawdzianId, tylkoNieocenione }

  useEffect(() => {
    let aktualne = true
    pobierz(filtr).then(
      (l) => { if (aktualne) { setLista(l); setBlad(false) } },
      () => { if (aktualne) setBlad(true) },
    )
    return () => { aktualne = false }
  }, [filtr])

  return (
    <section aria-label="Odpowiedzi uczniów">
      <label>
        <input type="checkbox" checked={tylkoNieocenione} onChange={(e) => setTylkoNieocenione(e.target.checked)} /> Tylko nieocenione
      </label>
      <p role="status">{blad ? 'Nie udało się pobrać odpowiedzi. Odśwież stronę.' : lista ? `Odpowiedzi: ${lista.length}` : 'Wczytuję…'}</p>
      <ul>
        {lista?.map((o) => (
          <li key={o.id}>{o.tresc} — {o.ocena ?? 'bez oceny'}</li>
        ))}
      </ul>
    </section>
  )
}
