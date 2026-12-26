import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ListaReklamacji, type Reklamacja } from './lista-reklamacji'

const DZIS = '2025-03-20'
const CZEKA: Reklamacja = { numer: 'R-7', stan: 'przyjeta', odpowiedzDo: '2025-03-20' }
const SPOZNIONA: Reklamacja = { numer: 'R-6', stan: 'przyjeta', odpowiedzDo: '2025-03-19' }

describe('ListaReklamacji', () => {
  it('pokazuje numer i stan każdej reklamacji', () => {
    render(<ListaReklamacji dzis={DZIS} reklamacje={[CZEKA, { ...CZEKA, numer: 'R-5', stan: 'uznana' }, { ...CZEKA, numer: 'R-4', stan: 'odrzucona' }]} />)
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['R-7 Czeka na odpowiedź', 'R-5 Uznana', 'R-4 Odrzucona'])
  })

  it('bez reklamacji pokazuje informację', () => {
    render(<ListaReklamacji dzis={DZIS} reklamacje={[]} />)
    expect(screen.getByText('Brak reklamacji')).toBeInTheDocument()
  })

  it('po terminie odpowiedzi etykieta jest czerwona, w dniu terminu jeszcze nie', () => {
    render(<ListaReklamacji dzis={DZIS} reklamacje={[SPOZNIONA, CZEKA]} />)
    expect(screen.getByText('Po terminie')).toHaveClass('text-red-600')
    expect(screen.getByText('Czeka na odpowiedź')).toHaveClass('text-gray-600')
  })

  it('odpowiedziana reklamacja nie jest po terminie', () => {
    render(<ListaReklamacji dzis={DZIS} reklamacje={[{ ...SPOZNIONA, stan: 'uznana' }]} />)
    expect(screen.getByText('Uznana')).toBeInTheDocument()
  })

  it('lista ma odstępy z makiety', () => {
    render(<ListaReklamacji dzis={DZIS} reklamacje={[CZEKA]} />)
    expect(screen.getByRole('list', { name: 'Reklamacje' })).toHaveClass('gap-3.5', 'px-4', 'md:gap-3')
  })

  it('przewija do reklamacji z adresu strony', async () => {
    const przewin = vi.fn()
    HTMLElement.prototype.scrollIntoView = przewin
    render(<ListaReklamacji dzis={DZIS} reklamacje={[SPOZNIONA, CZEKA]} wybrana="R-7" />)
    await screen.findByText('R-7')
    expect(przewin).toHaveBeenCalledWith({ block: 'center' })
    expect(przewin.mock.contexts[0]).toBe(screen.getAllByRole('listitem')[1])
  })
})
