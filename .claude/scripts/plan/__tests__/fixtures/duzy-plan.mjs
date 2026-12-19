// Plan z fixture'u `plan-techniczny.md` (2 fazy, 3 IU) powiekszony o kolejne fazy — do testow progu wielkosci zadania
// (znalezisko 69: 6 faz i 24 IU) w walidacji, odswiezaniu i bramce gotowosci.

const KONIEC_JEDNOSTEK = '## Ryzyka i zależności'
const FAZ_FIXTURE = 2
const IU_FIXTURE = 3

/** @param {number} nr @returns {string} kompletna jednostka warstwy danych bez uwag walidacji */
const jednostka = (nr) => `- [ ] **IU-${nr}: Dodatek ${nr}**

**Cel:** Serwis dodatku ${nr}.

**Wymagania:** R1

**Zależności:** IU-1

**Pliki:**

| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |
|---|---|---|---|---|
| Stwórz | \`src/services/dodatek-${nr}.ts\` | 0 → 20 | — | nowy |
| Test (unit) | \`src/services/dodatek-${nr}.test.ts\` | 0 → 30 | — | nowy |

**Delegate to:** feature-builder-data

**Podejście:**
- Serwis zwraca dodatek ${nr}.

**Scenariusze testowe:**
- [Unit] serwis dodatku ${nr} zwraca wartość

**Weryfikacja:**
- \`pnpm typecheck\` przechodzi bez błędów
`

/**
 * @param {string} fixture tresc `plan-techniczny.md`
 * @param {number[]} iuWFazach liczba IU kazdej dopisanej fazy (`[1, 1]` = fazy 3 i 4 po jednej jednostce)
 * @returns {string} plan z fazami dopisanymi po fazie 2
 */
export function dopiszFazy(fixture, iuWFazach) {
  let nr = IU_FIXTURE
  const fazy = iuWFazach.map((ile, i) => `### Faza ${FAZ_FIXTURE + i + 1} — Dodatki ${i + 1}\n\n**Zależy od:** Faza 1\n\n`
    + Array.from({ length: ile }, () => jednostka(++nr)).join('\n'))
  if (!fixture.includes(KONIEC_JEDNOSTEK)) throw new Error(`fixture bez sekcji „${KONIEC_JEDNOSTEK}”`)
  return fixture.replace(KONIEC_JEDNOSTEK, `${fazy.join('\n')}\n${KONIEC_JEDNOSTEK}`)
}

/** @param {string} plan @param {string} wartosc @returns {string} plan z polem `rozmiar_zadania` na koncu frontmattera */
export const zRozmiaremZadania = (plan, wartosc) => plan.replace('\ndotyka_ui: tak\n', `\ndotyka_ui: tak\nrozmiar_zadania: "${wartosc}"\n`)
