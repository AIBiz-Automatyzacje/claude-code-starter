export interface Zamowienie {
  numer: string
  suma: number
}

export const eksportJson = (zamowienia: Zamowienie[]): string => JSON.stringify(zamowienia.map(({ numer, suma }) => ({ numer, suma: suma / 100 })))
