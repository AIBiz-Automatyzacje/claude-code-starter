// Pliki, ktorych autopilot nie moze zmienic (hook blokady-bramek.mjs: konfiguracje bramek, hooki, workflowy, zatwierdzone testy
// akceptacyjne), wykryte juz w planie. Exam Platform 2026-12-30: plan kazal dopisac wpis do knip.json, builder trafil na hook
// i autopilot stanal w srodku pracy. Decyzje podejmuje ten sam kod, co w hooku, wiec obie listy nie moga sie rozjechac.

import { konfiguracjaBramki, ocenWejscie, plikiAkceptacji } from '../../hooks/blokady-bramek.mjs'

/** @typedef {import('./plan-techniczny.mjs').Jednostka} Jednostka */

const SCIEZKA_W_OPISIE = /`([^`\s]+)`/g
const BEZ_ZMIANY = /\b(?:bez zmian|nie (?:zmienia|rusza|dotyka|edytuj|modyfikuj)|zostaje)/i

/**
 * @param {string} sciezka
 * @param {string} projekt
 * @returns {boolean} hook zatrzymalby edycje tego pliku; srodowisko puste, bo wylaczenie hooka w sesji planowania nie dziala w autopilocie
 */
const zatrzymaHook = (sciezka, projekt) => ocenWejscie({ tool_name: 'Edit', tool_input: { file_path: sciezka } }, projekt, {}) !== null

/**
 * @param {Jednostka[]} jednostki w kolejnosci wykonania
 * @param {string} projekt
 * @returns {{ wiersze: string[], wzmianki: string[] }} wiersze = chroniony plik w polu Pliki (builder na nim stanie);
 *   wzmianki = sciezka w opisie jednostki bez wiersza, czyli byc moze zmiana, ktorej tabela nie pokazuje
 */
export function chronionePlikiPlanu(jednostki, projekt) {
  const akceptacja = new Set(plikiAkceptacji(projekt))
  // Konfiguracja utworzona przez wczesniejsza jednostke juz istnieje, gdy przychodzi nastepna, wiec hook ja zatrzyma.
  /** @type {Map<string, string>} */
  const utworzone = new Map()
  const wczesniejsze = jednostki.flatMap((iu) => iu.pliki.flatMap((p) => {
    const tworca = utworzone.get(p.sciezka)
    if (konfiguracjaBramki(p.sciezka) && !tworca) utworzone.set(p.sciezka, iu.id)
    return tworca && tworca !== iu.id && !zatrzymaHook(p.sciezka, projekt)
      ? [`${iu.id}: \`${p.sciezka}\` tworzy już ${tworca}, a zmianę istniejącej konfiguracji bramki zatrzyma hook blokady-bramek — wpisz całą jej treść w ${tworca} i usuń ten wiersz`]
      : []
  }))
  const zmieniane = jednostki.flatMap((iu) => iu.pliki.filter((p) => zatrzymaHook(p.sciezka, projekt)).map((p) => (akceptacja.has(p.sciezka)
    ? `${iu.id}: \`${p.sciezka}\` to zatwierdzony test akceptacyjny — autopilot go nie zmieni; usuń wiersz, a zmianę testu uzgodnij z operatorem i zatwierdź zestaw ponownie`
    : `${iu.id}: \`${p.sciezka}\` zmienia tylko operator (hook blokady-bramek), więc autopilot stanie na tej jednostce. Zmiana zbędna: usuń wiersz.`
      + ' Zmiana potrzebna: usuń wiersz i dopisz do checklisty operatora pozycję [blokuje: faza N] z gotową komendą (dev-plan 3.6)')))
  const wzmianki = jednostki.flatMap((iu) => {
    const wTabeli = new Set(iu.pliki.map((p) => p.sciezka))
    const sciezki = iu.opis.split('\n').filter((l) => !BEZ_ZMIANY.test(l)).flatMap((l) => [...l.matchAll(SCIEZKA_W_OPISIE)].map((m) => m[1]))
    return [...new Set(sciezki)].filter((s) => !wTabeli.has(s) && !akceptacja.has(s) && zatrzymaHook(s, projekt))
      .map((s) => `${iu.id}: opis wspomina \`${s}\`, a ten plik zmienia tylko operator — gdy jednostka ma go zmienić, przenieś zmianę do checklisty operatora (dev-plan 3.6)`)
  })
  return { wiersze: [...zmieniane, ...wczesniejsze], wzmianki }
}
