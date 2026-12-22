// Cennik wzgledny kosztu wg modelu: jednostka = 1 token wejscia Opusa 5.6 (4 USD za MTok). Ceny z
// https://platform.claude.com/docs/en/about-claude/pricing, stan 2026-12-22.
// Do 2026-12-21 kazdy model mial jedna stawke, a odczyt cache kosztowal 0,1 wejscia: koszt agentow wychodzil za wysoki o ok. 20%,
// a Haiku liczyl sie jak Opus. Raport przelicza takie rekordy z ich tokenow (zAktualnymCennikiem).
// Uproszczenie: zapis cache na godzine (sesja glowna) liczymy jak pieciominutowy, wiec koszt sesji jest lekko zanizony.

const USD_JEDNOSTKI = 4
const MNOZNIK_ZAPISU_CACHE = 1.25
/** Pierwsza wersja rekordu z kosztem wg modelu (WERSJA_REKORDU w zbieranie.mjs). */
export const WERSJA_CENNIKA = 14

/** @typedef {{ wejscie: number, odczytCache: number, wyjscie: number }} Ceny USD za MTok */
/** @typedef {{ in: number, cache_w: number, cache_r: number, out: number }} Tokeny */

/** @type {Ceny} */
const OPUS = { wejscie: 4, odczytCache: 0.2, wyjscie: 20 }
/** @typedef {{ uzycie: import('./transkrypt.mjs').Uzycie, model: string | null }} Odpowiedz odpowiedz API z transkryptu */

/** @type {Ceny} */
const HAIKU = { wejscie: 0.1, odczytCache: 0.01, wyjscie: 0.5 }
/** @type {Ceny} */
const HAIKU_DUZY_PROMPT = { wejscie: 0.5, odczytCache: 0.05, wyjscie: 2.5 }
const PROG_DUZEGO_PROMPTU_HAIKU = 100_000

// Pierwsze trafienie wygrywa: starsze generacje z wlasna cena stoja przed wzorcem rodziny, wiec nowy model rodziny dostaje
// stawke najnowszego znanego, a nieznana rodzina stawke Opusa.
/** @type {Array<[RegExp, Ceny]>} */
const CENNIK = [
  [/opus-(?:5(?!-\d(?!\d))|4-[5-8])/, { wejscie: 5, odczytCache: 0.5, wyjscie: 25 }],
  [/opus/, OPUS],
  [/sonnet-4/, { wejscie: 3, odczytCache: 0.3, wyjscie: 15 }],
  [/sonnet-5(?!-\d(?!\d))/, { wejscie: 2, odczytCache: 0.2, wyjscie: 10 }],
  [/sonnet/, { wejscie: 2, odczytCache: 0.1, wyjscie: 10 }],
  [/haiku-4/, { wejscie: 1, odczytCache: 0.1, wyjscie: 5 }],
  [/fable-5-1(?!\d)/, { wejscie: 10, odczytCache: 0.25, wyjscie: 50 }],
  [/fable-5(?!-\d(?!\d))/, { wejscie: 10, odczytCache: 1, wyjscie: 50 }],
  [/fable/, { wejscie: 8, odczytCache: 0.2, wyjscie: 40 }],
]

/** @param {string | null | undefined} model @param {number} prompt tokeny wejscia odpowiedzi z cache @returns {Ceny} */
function ceny(model, prompt) {
  if (model?.includes('haiku') && !model.includes('haiku-4')) return prompt > PROG_DUZEGO_PROMPTU_HAIKU ? HAIKU_DUZY_PROMPT : HAIKU
  return CENNIK.find(([wzorzec]) => wzorzec.test(model ?? ''))?.[1] ?? OPUS
}

/**
 * Koszt bez zaokraglenia: cena Haiku zalezy od wielkosci promptu, wiec liczy sie go na odpowiedz, a zaokragla dopiero sume.
 * @param {Tokeny} t @param {string | null | undefined} model @param {number} [prompt] domyslnie prompt jednej odpowiedzi
 * @returns {number} jednostki wzgledne
 */
export function koszt(t, model, prompt = t.in + t.cache_w + t.cache_r) {
  const c = ceny(model, prompt)
  return ((t.in + t.cache_w * MNOZNIK_ZAPISU_CACHE) * c.wejscie + t.cache_r * c.odczytCache + t.out * c.wyjscie) / USD_JEDNOSTKI
}

/** @param {import('./transkrypt.mjs').Uzycie} u @returns {Tokeny} */
export const tokeny = (u) => ({
  in: u.input_tokens ?? 0, cache_w: u.cache_creation_input_tokens ?? 0, cache_r: u.cache_read_input_tokens ?? 0, out: u.output_tokens ?? 0,
})

/**
 * @param {Iterable<Odpowiedz>} odpowiedzi
 * @returns {number} koszt odpowiedzi API w jednostkach wzglednych, zaokraglony
 */
export function kosztOdpowiedzi(odpowiedzi) {
  let suma = 0
  for (const o of odpowiedzi) suma += koszt(tokeny(o.uzycie), o.model)
  return Math.round(suma)
}

/** @param {unknown} x @returns {number | null} */
const liczba = (x) => (typeof x === 'number' ? x : null)

/**
 * Rekord agenta albo skilla sprzed cennika wg modelu, ktorego transkryptu juz nie ma, wiec skan go nie przeliczy: koszt liczony od
 * nowa z jego tokenow, zeby okresy przed zmiana i po niej byly porownywalne. Rekord skilla nie zna modelu: sesja glowna liczy sie jak
 * Opus. `subagenci_jedn` zostaje, bo rekord nie ma tokenow podagentow.
 * @param {Record<string, unknown>} r @returns {Record<string, unknown>}
 */
export function zAktualnymCennikiem(r) {
  if ((r.typ !== 'agent' && r.typ !== 'skill') || (liczba(r.v) ?? 0) >= WERSJA_CENNIKA) return r
  const [we, zapis, odczyt, wy] = [r.in, r.cache_w, r.cache_r, r.out].map(liczba)
  if (we === null || zapis === null || odczyt === null || wy === null) return r
  const t = { in: we, cache_w: zapis, cache_r: odczyt, out: wy }
  return { ...r, koszt_jedn: Math.round(koszt(t, typeof r.model === 'string' ? r.model : null, liczba(r.ctx_sr) ?? 0)) }
}
