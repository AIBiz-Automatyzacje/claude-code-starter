import { useEffect, useState } from 'react'

import { api, BladApi } from './api.ts'
import { KolejkaZapisu, type StanZapisu } from './kolejka-zapisu.ts'

interface Pytanie {
  id: string
  tresc: string
  odpowiedz: string
}

const PROBY_ODCZYTU = 3
const KOMUNIKATY: Record<StanZapisu, string> = {
  zapisane: 'Wszystkie odpowiedzi zapisane.',
  zapisuje: 'Zapisuję…',
  ponawiam: 'Brak połączenia. Ponawiamy zapis.',
}

/** Odczyt pytań z ponowieniem; po ostatniej próbie ekran pokazuje błąd i przycisk. */
async function pobierzPytania(id: string, signal: AbortSignal): Promise<Pytanie[]> {
  for (let proba = 1; ; proba += 1) {
    try {
      return await api<Pytanie[]>(`/sprawdziany/${id}/pytania`, { signal })
    } catch (przyczyna) {
      const odmowa = przyczyna instanceof BladApi && przyczyna.status < 500
      if (signal.aborted || odmowa || proba === PROBY_ODCZYTU) throw przyczyna
      await new Promise((r) => setTimeout(r, proba * 1_000))
    }
  }
}

export function Sprawdzian({ id }: { id: string }) {
  const [pytania, setPytania] = useState<Pytanie[] | null>(null)
  const [blad, setBlad] = useState(false)
  const [podejscie, setPodejscie] = useState(0)
  const [stan, setStan] = useState<StanZapisu>('zapisane')
  const [kolejka] = useState(() => new KolejkaZapisu(id, setStan))

  useEffect(() => {
    const przerwij = new AbortController()
    pobierzPytania(id, przerwij.signal).then(
      (p) => { if (!przerwij.signal.aborted) setPytania(p) },
      () => { if (!przerwij.signal.aborted) setBlad(true) },
    )
    return () => przerwij.abort()
  }, [id, podejscie])

  const ponow = () => {
    setBlad(false)
    setPodejscie((n) => n + 1)
  }

  const zmien = (pytanieId: string, odpowiedz: string) => {
    setPytania((p) => p?.map((x) => (x.id === pytanieId ? { ...x, odpowiedz } : x)) ?? null)
    kolejka.dodaj(pytanieId, odpowiedz)
  }

  if (blad) return <p role="alert">Nie udało się wczytać pytań. <button type="button" onClick={ponow}>Spróbuj ponownie</button></p>
  if (!pytania) return <p role="status">Wczytuję pytania…</p>

  return (
    <main>
      <p role="status">{KOMUNIKATY[stan]}</p>
      <ol>
        {pytania.map((p) => (
          <li key={p.id}>
            <label htmlFor={p.id}>{p.tresc}</label>
            <textarea id={p.id} value={p.odpowiedz} maxLength={4_000} onChange={(e) => zmien(p.id, e.target.value)} />
          </li>
        ))}
      </ol>
    </main>
  )
}
