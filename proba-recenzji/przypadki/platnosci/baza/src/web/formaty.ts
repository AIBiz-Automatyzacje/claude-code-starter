const ZLOTE = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' })

export const kwota = (grosze: number) => ZLOTE.format(grosze / 100)
export const dzien = (iso: string) => new Date(iso).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' })
