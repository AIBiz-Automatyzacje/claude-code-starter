export interface SubskrypcjaOperatora {
  status: string
  koniec_okresu: string
}

export interface FakturaOperatora {
  amount_due: number
  amount_paid: number
  amount_remaining: number
}

export type StanKlienta = 'placi' | 'zalega' | 'zrezygnowal'

/** Stan klienta do etykiety na liście i w szczegółach. */
export function stanKlienta(subskrypcja: SubskrypcjaOperatora): StanKlienta {
  switch (subskrypcja.status) {
    case 'past_due':
    case 'unpaid':
      return 'zalega'
    case 'canceled':
      return 'zrezygnowal'
    default:
      return 'placi'
  }
}

/** Kwota w groszach, którą klient ma jeszcze zapłacić. */
export function doZaplaty(faktura: FakturaOperatora | null): number {
  return faktura ? faktura.amount_due : 0
}
