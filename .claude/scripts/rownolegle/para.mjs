// Rownolegle etapy (punkt 10, krok 1): czy dwa zadania moga isc naraz, kazde we wlasnej kopii repo (git worktree).
// Werdykt liczy kod z planow technicznych, nie ocena modelu: tabele „Pliki” jednostek, scenariusze [E2E], migracje
// i zmiany zaleznosci. Czysta logika bez gita i dysku — wejscie daje rownolegle.mjs.
//
// Reguly kroku 1:
//   1. zaden plik nie wystepuje w obu planach (poza punktami styku z .claude/projekt.json, rownolegle.styki);
//   2. migracje albo [E2E] ma najwyzej jedno zadanie — ono dostaje baze e2e i port serwera („pelne miejsce”);
//   3. package.json albo lockfile zmienia najwyzej jedno zadanie;
//   4. projekt ma CI (sprawdza, ze po merge'u pierwszego zadania drugie dziala razem z nim);
//   5. galezie zadan nie maja wspolnych commitow spoza main (kazdy plan powstal od main, nie od cudzej galezi).

/**
 * @typedef {import('../plan/plan-techniczny.mjs').Plan} Plan
 * @typedef {{ zadanie: string, pliki: string[], migracje: string[], e2e: number, zaleznosci: string[] }} Cechy
 * @typedef {{ zadanie: string, plan: Plan }} Wejscie
 * @typedef {{ styki?: string[], ci: boolean, wspolneCommity?: number | null }} Opcje
 * @typedef {{ razem: boolean, powody: string[], wspolnePliki: string[], styki: string[], pelneMiejsce: string | null,
 *   cechy: Cechy[] }} Werdykt
 */

/** Katalog migracji Supabase (ten sam w obu stackach). */
export const KATALOG_MIGRACJI = 'supabase/migrations/'
/** Manifest i lockfile menedzerow pakietow: dwie zmiany zaleznosci = konflikt lockfile nie do sensownego scalenia. */
export const PLIKI_ZALEZNOSCI = new Set(['package.json', 'pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lock', 'bun.lockb'])

/** @param {string} s @returns {string} sciezka bez `./`, backtickow i koncowych spacji */
export const normalizuj = (s) => s.replace(/`/g, '').trim().replace(/^\.\//, '')

/**
 * Wzorzec punktu styku: sciezka dokladna albo z `*` (bez `/`) i `**` (dowolna glebokosc).
 * @param {string} wzorzec @returns {RegExp}
 */
export function wzorzecStyku(wzorzec) {
  const ucieczka = (/** @type {string} */ t) => t.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')
  return new RegExp(`^${normalizuj(wzorzec).split('**').map(ucieczka).join('.*')}$`)
}

/**
 * @param {string} zadanie
 * @param {Plan} plan
 * @returns {Cechy}
 */
export function cechyPlanu(zadanie, plan) {
  const jednostki = [...plan.fazy.flatMap((f) => f.iu), ...plan.bezFazy]
  const pliki = [...new Set(jednostki.flatMap((iu) => iu.pliki.map((p) => normalizuj(p.sciezka))).filter(Boolean))].sort()
  const e2e = jednostki.reduce((n, iu) => n + iu.scenariusze.filter((s) => s.typ === 'E2E').length + iu.weryfikacja.filter((w) => w.e2e).length, 0)
  return {
    zadanie,
    pliki,
    migracje: pliki.filter((p) => p.startsWith(KATALOG_MIGRACJI)),
    e2e,
    zaleznosci: pliki.filter((p) => PLIKI_ZALEZNOSCI.has(p.slice(p.lastIndexOf('/') + 1))),
  }
}

/** @param {Cechy} c @returns {boolean} zadanie potrzebuje bazy e2e albo serwera e2e */
export const potrzebujePelnego = (c) => c.migracje.length > 0 || c.e2e > 0

/** @param {Cechy} c @returns {string} */
function opisPelnego(c) {
  return [c.migracje.length ? `migracje (${c.migracje.length})` : '', c.e2e ? `scenariusze [E2E] (${c.e2e})` : ''].filter(Boolean).join(' i ')
}

/**
 * @param {Wejscie} a
 * @param {Wejscie} b
 * @param {Opcje} opcje
 * @returns {Werdykt}
 */
export function werdyktPary(a, b, opcje) {
  const ca = cechyPlanu(a.zadanie, a.plan)
  const cb = cechyPlanu(b.zadanie, b.plan)
  const wzorce = (opcje.styki ?? []).map(wzorzecStyku)
  const jestStykiem = (/** @type {string} */ p) => wzorce.some((w) => w.test(p))
  const obaPliki = ca.pliki.filter((p) => cb.pliki.includes(p))
  const zaleznosci = obaPliki.filter((p) => PLIKI_ZALEZNOSCI.has(p.slice(p.lastIndexOf('/') + 1)))
  const wspolnePliki = obaPliki.filter((p) => !jestStykiem(p) && !zaleznosci.includes(p))
  const styki = obaPliki.filter((p) => jestStykiem(p) && !zaleznosci.includes(p))
  /** @type {string[]} */
  const powody = []
  if (a.zadanie === b.zadanie) powody.push(`to samo zadanie dwa razy (${a.zadanie})`)
  if (wspolnePliki.length) {
    const lista = wspolnePliki.slice(0, 5).map((p) => `\`${p}\``).join(', ')
    powody.push(`oba zadania zmieniają ${wspolnePliki.length === 1 ? 'plik' : `${wspolnePliki.length} wspólne pliki`}: ${lista}${wspolnePliki.length > 5 ? ' i inne' : ''}`)
  }
  const pa = potrzebujePelnego(ca)
  const pb = potrzebujePelnego(cb)
  if (pa && pb) powody.push(`oba zadania potrzebują bazy e2e albo serwera e2e: ${ca.zadanie} ma ${opisPelnego(ca)}, ${cb.zadanie} ma ${opisPelnego(cb)}; w kroku 1 może je mieć tylko jedno`)
  if (ca.zaleznosci.length && cb.zaleznosci.length) powody.push(`oba zadania zmieniają zależności (${[...new Set([...ca.zaleznosci, ...cb.zaleznosci])].map((p) => `\`${p}\``).join(', ')}); dwie zmiany lockfile nie dadzą się scalić`)
  if (!opcje.ci) powody.push('projekt nie ma CI (`.github/workflows/ci.yml`); bez niego nikt nie sprawdzi, że oba zadania działają razem po merge\'u')
  if (opcje.wspolneCommity) powody.push(`gałęzie feature/${ca.zadanie} i feature/${cb.zadanie} mają ${opcje.wspolneCommity} wspólnych commitów spoza głównej: jeden plan powstał na gałęzi drugiego zadania zamiast od głównej`)
  return {
    razem: powody.length === 0,
    powody,
    wspolnePliki,
    styki,
    pelneMiejsce: pa ? ca.zadanie : pb ? cb.zadanie : null,
    cechy: [ca, cb],
  }
}
