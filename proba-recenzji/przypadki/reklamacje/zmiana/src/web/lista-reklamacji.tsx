import { useEffect, useRef } from 'react'

export interface Reklamacja {
  numer: string
  stan: 'przyjeta' | 'uznana' | 'odrzucona'
  odpowiedzDo: string
}

const ETYKIETY = { przyjeta: 'Czeka na odpowiedź', uznana: 'Uznana', odrzucona: 'Odrzucona' } as const

function Etykieta({ reklamacja, dzis }: { reklamacja: Reklamacja; dzis: string }) {
  const poTerminie = reklamacja.stan === 'przyjeta' && reklamacja.odpowiedzDo < dzis
  return <span className={poTerminie ? 'text-red-600' : 'text-gray-600'}>{poTerminie ? 'Po terminie' : ETYKIETY[reklamacja.stan]}</span>
}

interface Props {
  reklamacje: Reklamacja[]
  dzis: string
  /** Numer z adresu strony (`#R-7`). */
  wybrana?: string
}

export function ListaReklamacji({ reklamacje, dzis, wybrana }: Props) {
  const wiersze = useRef(new Map<string, HTMLLIElement>())

  useEffect(() => {
    if (!wybrana) return
    // Klatka po układzie strony: przewinięcie od razu trafiałoby nad listę, zanim nagłówek dostanie wysokość.
    const klatka = requestAnimationFrame(() => wiersze.current.get(wybrana)?.scrollIntoView({ block: 'center' }))
    return () => cancelAnimationFrame(klatka)
  }, [wybrana])

  if (reklamacje.length === 0) return <p>Brak reklamacji</p>
  return (
    <ul aria-label="Reklamacje" className="flex flex-col gap-3.5 px-4 md:gap-3">
      {reklamacje.map((r) => (
        <li key={r.numer} ref={(el) => { if (el) wiersze.current.set(r.numer, el); else wiersze.current.delete(r.numer) }}>
          <strong>{r.numer}</strong> <Etykieta reklamacja={r} dzis={dzis} />
        </li>
      ))}
    </ul>
  )
}
