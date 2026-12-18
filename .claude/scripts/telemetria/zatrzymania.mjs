// Zatrzymania operatora w epizodzie skilla (pole `zatrzymania` rekordu skill): wywołania `AskUserQuestion` i ich odpowiedzi
// z transkryptu sesji głównej. Przyczyna pochodzi z nagłówka pytania (`header`), czas z różnicy znaczników pytania i odpowiedzi,
// więc skill niczego nie zapisuje do plików projektu. Jedno wywołanie to jedno zatrzymanie, także z kilkoma pytaniami naraz.

// Lista nagłówków stoi też w regule dla sesji w `dev-smoke/SKILL.md` i `dev-pr/SKILL.md`; zgodność pilnuje test.
export const KATEGORIE_ZATRZYMAN = /** @type {const} */ (['Decyzja', 'Wygląd', 'Urządzenie', 'Poczta', 'Hasło', 'Konsola', 'Produkcja',
  'Płatność', 'PR', 'Inne'])
const INNE = 'Inne'
// Jedno pytanie potrafi czekać kilka godzin nieobecności operatora — do sumy wchodzi najwyżej 15 minut.
export const LIMIT_CZEKANIA_S = 900

// Wywołanie odrzucone przez walidację narzędzia: operator go nie zobaczył. Sesja zakończona przed odpowiedzią: zobaczył, ale
// znacznik wyniku to chwila wznowienia, nie odpowiedzi.
const NIEPOKAZANE = /^\s*<tool_use_error>/
const SESJA_PRZERWANA = /^\s*\[Tool call interrupted/

/**
 * @typedef {{ kategoria: string, start: string, koniec: string | null }} Pytanie
 * @typedef {{ kategoria: string, czekanie_s: number | null }} Zatrzymanie czekanie_s: null = pytanie bez odpowiedzi w epizodzie
 * @typedef {{ n: number, bez_odpowiedzi: number, kategorie: Record<string, number>, czekanie_s: number, czekanie_obciete_s: number }} PodsumowanieZatrzyman
 */

/** @param {unknown} naglowek @returns {string | null} kategoria z listy; null = nagłówek spoza listy */
const kategoriaNaglowka = (naglowek) => KATEGORIE_ZATRZYMAN.find((k) => typeof naglowek === 'string' && naglowek.trim() === k) ?? null

/** @param {Record<string, unknown>} blok tool_use @param {string} czas znacznik wpisu z wywołaniem @returns {Pytanie | null} */
export function pytanieOperatora(blok, czas) {
  if (blok.name !== 'AskUserQuestion') return null
  const wejscie = blok.input
  const pytania = wejscie && typeof wejscie === 'object' && 'questions' in wejscie && Array.isArray(wejscie.questions) ? wejscie.questions : []
  const kategorie = pytania.map((p) => kategoriaNaglowka(p && typeof p === 'object' ? p.header : null))
  return { kategoria: kategorie.find((k) => k !== null && k !== INNE) ?? INNE, start: czas, koniec: null }
}

/** @param {unknown} tresc content bloku tool_result @returns {string} */
function tekstWyniku(tresc) {
  if (typeof tresc === 'string') return tresc
  return Array.isArray(tresc) ? tresc.map((b) => (b && typeof b === 'object' && typeof b.text === 'string' ? b.text : '')).join('\n') : ''
}

/**
 * Dopisuje odpowiedź do pytania epizodu; wywołanie, którego operator nie zobaczył, usuwa.
 * @param {Map<string, Pytanie>} pytania @param {{ tool_use_id?: unknown, content?: unknown }} wynik blok tool_result @param {string} czas
 */
export function przyjmijOdpowiedz(pytania, wynik, czas) {
  const id = String(wynik.tool_use_id)
  const pytanie = pytania.get(id)
  if (!pytanie) return
  const tresc = tekstWyniku(wynik.content)
  if (NIEPOKAZANE.test(tresc)) pytania.delete(id)
  else if (!SESJA_PRZERWANA.test(tresc)) pytanie.koniec ??= czas
}

/**
 * Scala pytania z kopii wznowionej sesji: kopia z odpowiedzią wygrywa z kopią bez odpowiedzi.
 * @param {Map<string, Pytanie>} cel @param {Map<string, Pytanie>} kopia
 */
export function scalPytania(cel, kopia) {
  for (const [id, p] of kopia) if (!cel.get(id)?.koniec) cel.set(id, p)
}

/** @param {Iterable<Pytanie>} pytania @returns {Zatrzymanie[]} */
export function zatrzymaniaOperatora(pytania) {
  return [...pytania].map(({ kategoria, start, koniec }) => {
    const ms = koniec === null ? NaN : Date.parse(koniec) - Date.parse(start)
    return { kategoria, czekanie_s: ms >= 0 ? Math.round(ms / 1000) : null }
  })
}

/** @param {Zatrzymanie[]} zatrzymania @returns {PodsumowanieZatrzyman} */
export function podsumowanieZatrzyman(zatrzymania) {
  /** @type {PodsumowanieZatrzyman} */
  const s = { n: zatrzymania.length, bez_odpowiedzi: 0, kategorie: {}, czekanie_s: 0, czekanie_obciete_s: 0 }
  for (const { kategoria, czekanie_s: czekanie } of zatrzymania) {
    s.kategorie[kategoria] = (s.kategorie[kategoria] ?? 0) + 1
    if (czekanie === null) { s.bez_odpowiedzi++; continue }
    s.czekanie_s += czekanie
    s.czekanie_obciete_s += Math.min(czekanie, LIMIT_CZEKANIA_S)
  }
  return s
}
