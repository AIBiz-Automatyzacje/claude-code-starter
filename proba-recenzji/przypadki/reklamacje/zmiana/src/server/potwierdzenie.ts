export interface List {
  nadawca: string
  do: string
  temat: string
  tekst: string
}

export type Wyslij = (list: List) => Promise<{ id: string; nadawca: string }>

const NADAWCA = 'Reklamacje <reklamacje@sklep.example>'

export function wyslijPotwierdzenie(wyslij: Wyslij, email: string, numer: string): Promise<{ id: string; nadawca: string }> {
  return wyslij({ nadawca: NADAWCA, do: email, temat: `Reklamacja ${numer}`, tekst: `Przyjęliśmy Twoją reklamację. Jej numer to ${numer}.` })
}
