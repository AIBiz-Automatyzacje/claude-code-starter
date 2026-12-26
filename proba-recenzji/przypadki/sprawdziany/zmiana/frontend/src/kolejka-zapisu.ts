import { api } from './api.ts'

const PRZERWY_MS = [1_000, 2_000, 4_000, 8_000, 16_000]

export type StanZapisu = 'zapisane' | 'zapisuje' | 'ponawiam'

const czekaj = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Zapisuje odpowiedzi w tle, po jednej, z rosnącą przerwą między próbami. */
export class KolejkaZapisu {
  private readonly oczekujace = new Map<string, string>()
  private pracuje = false
  private readonly sprawdzianId: string
  private readonly naStan: (stan: StanZapisu) => void

  constructor(sprawdzianId: string, naStan: (stan: StanZapisu) => void) {
    this.sprawdzianId = sprawdzianId
    this.naStan = naStan
  }

  /** Ostatnia odpowiedź na pytanie zastępuje wcześniejszą, której serwer jeszcze nie dostał. */
  dodaj(pytanieId: string, tresc: string): void {
    this.oczekujace.set(pytanieId, tresc)
    void this.oproznij()
  }

  private async oproznij(): Promise<void> {
    if (this.pracuje) return
    this.pracuje = true
    let proba = 0
    while (this.oczekujace.size) {
      const [pytanieId, tresc] = [...this.oczekujace][0]
      if (proba === 0) this.naStan('zapisuje')
      try {
        await api(`/sprawdziany/${this.sprawdzianId}/odpowiedzi/${pytanieId}`, { metoda: 'PUT', tresc: { tresc } })
        if (this.oczekujace.get(pytanieId) === tresc) this.oczekujace.delete(pytanieId)
        proba = 0
      } catch {
        this.naStan('ponawiam')
        if (proba === PRZERWY_MS.length) break
        await czekaj(PRZERWY_MS[proba])
        proba += 1
      }
    }
    this.pracuje = false
    if (!this.oczekujace.size) this.naStan('zapisane')
  }
}
