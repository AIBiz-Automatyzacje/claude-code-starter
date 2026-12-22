import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'

import { api, BladApi } from './api.ts'
import { kwota } from './formaty.ts'

const MAKS_POWOD = 500

interface Platnosc {
  id: string
  kwota: number
}

interface OdpowiedzZwrotu {
  zwrot: { id: string; tryb: 'live' | 'dry_run'; status: 'succeeded' | 'pending' | 'failed' }
}

const KOMUNIKATY: Record<string, string> = {
  powod_za_dlugi: 'Powód jest za długi.',
  nie_do_zwrotu: 'Tej płatności nie można zwrócić.',
}

export function ZwrotFormularz({ platnosc, onZamknij }: { platnosc: Platnosc; onZamknij: () => void }) {
  const [powod, setPowod] = useState('')
  const klient = useQueryClient()
  const zwrot = useMutation({
    mutationFn: () => api<OdpowiedzZwrotu>('/zwroty', { metoda: 'POST', tresc: { platnoscId: platnosc.id, powod } }),
    onSuccess: () => klient.invalidateQueries({ queryKey: ['platnosci'] }),
  })

  const wyslij = (e: FormEvent) => {
    e.preventDefault()
    zwrot.mutate()
  }

  if (zwrot.isSuccess) {
    return (
      <div role="status">
        <p>Zwrot {kwota(platnosc.kwota)} wysłany. Klient dostanie pieniądze w ciągu 5 dni.</p>
        <button type="button" onClick={onZamknij}>Zamknij</button>
      </div>
    )
  }

  return (
    <form onSubmit={wyslij}>
      <label htmlFor="powod">Powód zwrotu (zobaczy go klient)</label>
      <textarea id="powod" value={powod} maxLength={MAKS_POWOD} required onChange={(e) => setPowod(e.target.value)} />
      {zwrot.isError && (
        <p role="alert">
          {(zwrot.error instanceof BladApi && KOMUNIKATY[zwrot.error.kod]) || 'Nie udało się wysłać zwrotu. Spróbuj ponownie.'}
        </p>
      )}
      <button type="submit" disabled={zwrot.isPending}>{zwrot.isPending ? 'Wysyłam…' : `Zwróć ${kwota(platnosc.kwota)}`}</button>
      <button type="button" onClick={onZamknij}>Anuluj</button>
    </form>
  )
}
