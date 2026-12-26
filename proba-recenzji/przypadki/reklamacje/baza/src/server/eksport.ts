export interface Zamowienie {
  numer: string
  suma: number
}

export const eksportJson = (zamowienia: Zamowienie[]): string => JSON.stringify(zamowienia.map(({ numer, suma }) => ({ numer, suma: suma / 100 })))

export const eksportCsv = (zamowienia: Zamowienie[]): string => ['numer;suma', ...zamowienia.map((z) => `${z.numer};${z.suma / 100}`)].join('\n')
