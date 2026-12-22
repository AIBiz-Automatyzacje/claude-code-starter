import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from './api.ts'
import { dzien, kwota } from './formaty.ts'

interface Pozycja {
  id: string
  email: string
  kwota: number
  status: 'paid' | 'open' | 'refunded'
  utworzono: string
  sprawdzona: boolean
}

type Filtr = Pozycja['status'] | 'wszystkie'

const FILTRY: { wartosc: Filtr; nazwa: string }[] = [
  { wartosc: 'wszystkie', nazwa: 'Wszystkie' },
  { wartosc: 'paid', nazwa: 'Opłacone' },
  { wartosc: 'open', nazwa: 'Otwarte' },
  { wartosc: 'refunded', nazwa: 'Zwrócone' },
]

export function ListaPlatnosci({ onZwrot }: { onZwrot: (p: Pozycja) => void }) {
  const [filtr, setFiltr] = useState<Filtr>('wszystkie')
  const [zaznaczone, setZaznaczone] = useState<ReadonlySet<string>>(new Set())
  const klient = useQueryClient()
  const klucz = ['platnosci', filtr]
  const lista = useQuery({ queryKey: klucz, queryFn: () => api<Pozycja[]>(`/platnosci?status=${filtr}`) })

  const sprawdz = useMutation({
    mutationFn: (ids: string[]) => api('/platnosci/sprawdzone', { metoda: 'POST', tresc: { ids } }),
    onMutate: async (ids) => {
      await klient.cancelQueries({ queryKey: klucz })
      const poprzednie = klient.getQueryData<Pozycja[]>(klucz)
      klient.setQueryData<Pozycja[]>(klucz, (p) => p?.map((x) => (ids.includes(x.id) ? { ...x, sprawdzona: true } : x)))
      return { poprzednie }
    },
    onError: (_blad, _ids, kontekst) => klient.setQueryData(klucz, kontekst?.poprzednie),
    onSuccess: () => {
      setZaznaczone(new Set())
      return klient.invalidateQueries({ queryKey: ['platnosci'] })
    },
  })

  const przelacz = (id: string) => {
    setZaznaczone((z) => {
      const nowe = new Set(z)
      if (!nowe.delete(id)) nowe.add(id)
      return nowe
    })
  }

  if (lista.isPending) return <p role="status">Ładuję płatności…</p>
  if (!lista.data) return <p role="alert">Nie udało się pobrać płatności. <button type="button" onClick={() => lista.refetch()}>Ponów</button></p>

  return (
    <section aria-label="Płatności">
      <div role="group" aria-label="Filtr statusu">
        {FILTRY.map((f) => (
          <button key={f.wartosc} type="button" aria-pressed={filtr === f.wartosc} onClick={() => setFiltr(f.wartosc)}>{f.nazwa}</button>
        ))}
      </div>
      <button type="button" disabled={!zaznaczone.size || sprawdz.isPending} onClick={() => sprawdz.mutate([...zaznaczone])}>
        Oznacz jako sprawdzone
      </button>
      {sprawdz.isError && <p role="alert">Nie udało się oznaczyć płatności. Zmiany cofnięto.</p>}
      <table>
        <thead>
          <tr><th scope="col">Zaznacz</th><th scope="col">Klient</th><th scope="col">Kwota</th><th scope="col">Data</th><th scope="col">Akcja</th></tr>
        </thead>
        <tbody>
          {lista.data.map((p) => (
            <tr key={p.id}>
              <td><input type="checkbox" aria-label={`Zaznacz płatność ${p.email}`} checked={zaznaczone.has(p.id)} onChange={() => przelacz(p.id)} /></td>
              <th scope="row">{p.email}</th>
              <td>{kwota(p.kwota)}</td>
              <td>{dzien(p.utworzono)}</td>
              <td>{p.status === 'paid' && <button type="button" aria-label={`Zwróć płatność ${p.email}`} onClick={() => onZwrot(p)}>Zwróć</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
