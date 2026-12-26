export interface Polaczenie {
  zapytaj<T = Record<string, unknown>>(sql: string, parametry?: unknown[]): Promise<T[]>
}

/** Pula 10 połączeń do Postgresa. `zapytaj` bierze dowolne wolne, `naJednym` trzyma jedno do końca pracy. */
export interface Baza extends Polaczenie {
  naJednym<T>(praca: (p: Polaczenie) => Promise<T>): Promise<T>
}
