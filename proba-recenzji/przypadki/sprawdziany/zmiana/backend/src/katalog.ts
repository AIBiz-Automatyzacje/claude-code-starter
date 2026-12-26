import { dziennik } from './dziennik.ts'

const ADRES = 'https://api.katalog.example/v2/kursy'
const LIMIT_MS = 5_000
const WAZNOSC_STANU_MS = 30_000

async function pobierzKurs(kursId: string): Promise<{ nazwa: string }> {
  const odp = await fetch(`${ADRES}/${encodeURIComponent(kursId)}`, { signal: AbortSignal.timeout(LIMIT_MS) })
  if (!odp.ok) throw new Error(`Katalog: ${odp.status}`)
  return (await odp.json()) as { nazwa: string }
}

// Nazwa kursu w katalogu się nie zmienia, a kursów jest kilkadziesiąt.
const nazwy = new Map<string, string>()

/** Nazwa kursu do listy sprawdzianów; „Inny kurs”, gdy katalog nie odpowiada. */
export async function nazwaKursu(kursId: string, pobierz: typeof pobierzKurs = pobierzKurs): Promise<string> {
  const znana = nazwy.get(kursId)
  if (znana) return znana
  let nazwa = 'Inny kurs'
  try {
    nazwa = (await pobierz(kursId)).nazwa
  } catch (przyczyna) {
    dziennik.blad('katalog_nazwa', przyczyna)
  }
  nazwy.set(kursId, nazwa)
  return nazwa
}

let stan: { dziala: boolean; do: number } | null = null

async function zapytajKatalog(): Promise<boolean> {
  try {
    return (await fetch(ADRES, { method: 'HEAD', signal: AbortSignal.timeout(LIMIT_MS) })).ok
  } catch (przyczyna) {
    dziennik.blad('katalog_stan', przyczyna)
    return false
  }
}

/** Czy pokazać baner „katalog nie działa”. */
export async function czyKatalogDziala(sprawdz: () => Promise<boolean> = zapytajKatalog, teraz: () => number = Date.now): Promise<boolean> {
  if (stan && stan.do > teraz()) return stan.dziala
  const dziala = await sprawdz()
  stan = { dziala, do: teraz() + WAZNOSC_STANU_MS }
  return dziala
}
