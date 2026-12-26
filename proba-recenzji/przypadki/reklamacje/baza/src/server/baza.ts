/** Dostęp do Postgresa: jedno zapytanie z parametrami, wynik jako wiersze. */
export interface Baza {
  zapytaj<T = Record<string, unknown>>(sql: string, parametry?: unknown[]): Promise<T[]>
}
