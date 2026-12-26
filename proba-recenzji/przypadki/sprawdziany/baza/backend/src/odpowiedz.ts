export interface Odpowiedz {
  status: number
  tresc: unknown
}

export const ok = (tresc: unknown): Odpowiedz => ({ status: 200, tresc })
export const blad = (status: number, kod: string): Odpowiedz => ({ status, tresc: { error: { code: kod } } })
