export const DNI_NA_REKLAMACJE = 14
const DZIEN_MS = 86_400_000

/** Czy `dzis` jest najpóźniej czternastego dnia po dostawie (daty `RRRR-MM-DD`). */
export function czyWTerminie(dostarczono: string, dzis: string): boolean {
  return (Date.parse(dzis) - Date.parse(dostarczono)) / DZIEN_MS <= DNI_NA_REKLAMACJE
}
