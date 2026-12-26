const KWOTA = /^(\d{1,6})(?:[.,](\d{1,2}))?$/

/** Kwota wpisana przez człowieka („12,5”, „12.50”) w groszach; `null`, gdy to nie jest kwota. */
export function naGrosze(tekst: string): number | null {
  const m = KWOTA.exec(tekst.trim())
  if (!m) return null
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
}
