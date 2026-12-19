#!/usr/bin/env node
// Hook PostToolBatch i UserPromptSubmit: mierzy kontekst glownej sesji i przy 50%, 65% i 80% okna dopisuje do niego informacje
// (znalezisko 70). Sesja vibersi 138708cc (`/dev-plan`) doszla bez ostrzezenia do 969 tys. tokenow i stanela z „Prompt is too
// long” w srodku przegladu spojnosci; automatyczna kompakcja jest u operatora wylaczona. Pomiar nie zalezy od pamieci modelu.
//
// Pomiar = `usage` ostatniej odpowiedzi glownej sesji z ogona transkryptu + szacunek tego, czego to `usage` jeszcze nie
// obejmuje: wynikow zakonczonej partii narzedzi albo tresci wiadomosci (raport agenta z tla przychodzi jako UserPromptSubmit).
// Transkrypt jest pisany asynchronicznie, wiec kilka partii i raportow moze trafic na to samo `usage` — szacunki sumuja sie
// w pliku stanu az do nowej odpowiedzi.
//
// PostToolBatch, nie PostToolUse: raz na partie (22 rownoleglych agentow dalyby 22 wspolbiezne hooki i wyscig o plik stanu).
// Wejscie z `agent_id` (subagent, agent workflowu) = cisza bez zapisu. Kazdy prog raz na sesje. Blad odczytu = cisza, nigdy blokada.
// Rozmiar okna podaje Claude Code w `context_window.context_window_size` (hooki narzedzi, nie UserPromptSubmit — ten bierze go ze
// stanu po poprzedniej partii). Starsza wersja bez tego pola = okno domyslne.
// Tresc opisuje zasade projektu, nie rozkazuje: dokumentacja hookow ostrzega, ze tekst w formie polecenia model bierze za
// wstrzykniety (proba 2026-12-19: jedna z sesji uznala rozkaz z hooka za obcy tekst i go pominela).

import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const OKNO_DOMYSLNE = 1_000_000
const KATALOG_STANU = 'claude-kontekst-sesji'
const ZDARZENIA = new Set(['PostToolBatch', 'UserPromptSubmit'])
// Tekst polski ma ok. 2 znaki na token, kod i angielski ok. 3,7 — dzielnik 2 zawyza szacunek, wiec ostrzezenie nie przyjdzie za pozno.
const ZNAKI_NA_TOKEN = 2
// Obraz w wyniku narzedzia to base64 (setki tys. znakow), a w kontekscie kosztuje najwyzej kilka tys. tokenow.
const TOKENY_OBRAZU = 3_000
// Ogon transkryptu: jeden wpis z obrazem ma czasem kilka MB, wiec bez `usage` w pierwszym kawalku siegamy dalej.
const OGONY = [256 * 1024, 2 * 1024 * 1024, 16 * 1024 * 1024]

/**
 * @typedef {object} Prog
 * @property {number} ulamek
 * @property {string} zasada
 */

/** @type {Prog[]} od najnizszego */
export const PROGI = [
  { ulamek: 0.5, zasada: 'kończy bieżący krok, a jeśli prowadzony skill ma punkt przekazania pracy nowej sesji, przechodzi do niego.' },
  { ulamek: 0.65, zasada: 'kończy bieżący krok, zapisuje stan na dysku i przekazuje pracę nowej sesji; nowego etapu nie zaczyna.' },
  { ulamek: 0.8, zasada: 'zatrzymuje się od razu: zapisuje stan na dysku i podaje operatorowi gotowe polecenie dla nowej sesji.' },
]

/**
 * @typedef {object} Stan
 * @property {number} pokazany najwyzszy pokazany prog (ulamek okna)
 * @property {string | null} odpowiedz id odpowiedzi, do ktorej dolicza sie szacunek
 * @property {number} doliczone tokeny wynikow i wiadomosci po tej odpowiedzi
 * @property {number} okno rozmiar okna z ostatniej partii narzedzi (0 = jeszcze nieznany)
 */

/** @typedef {{ id: string, tokeny: number }} Uzycie */

/** @param {unknown} x @returns {Record<string, unknown>} */
const obiekt = (x) => (x !== null && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x)) : {})
/** @param {unknown} x @returns {number} */
const liczba = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)

/**
 * Szacunek tokenow tresci, ktora wejdzie do kontekstu: tekst po znakach, obraz stala liczba.
 * @param {unknown} tresc wynik narzedzia (tekst albo tablica blokow) lub tresc wiadomosci
 * @returns {number}
 */
export function szacunekTokenow(tresc) {
  if (typeof tresc === 'string') return Math.ceil(tresc.length / ZNAKI_NA_TOKEN)
  if (Array.isArray(tresc)) return tresc.reduce((suma, blok) => suma + szacunekTokenow(blok), 0)
  if (tresc === null || typeof tresc !== 'object') return 0
  const blok = obiekt(tresc)
  if (blok.type === 'image' || blok.type === 'document') return TOKENY_OBRAZU
  if (blok.type === 'text') return szacunekTokenow(blok.text)
  return Math.ceil(JSON.stringify(blok).length / ZNAKI_NA_TOKEN)
}

/**
 * Ostatnia odpowiedz glownej sesji w kawalku transkryptu: wejscie z cache plus wyjscie (wejdzie do nastepnego wywolania).
 * @param {string} kawalek
 * @returns {Uzycie | null}
 */
export function ostatnieUzycie(kawalek) {
  const linie = kawalek.split('\n')
  for (let i = linie.length - 1; i >= 0; i--) {
    const linia = linie[i] ?? ''
    if (!linia.includes('"usage"')) continue
    /** @type {Record<string, unknown>} */
    let wpis
    try {
      wpis = obiekt(JSON.parse(linia))
    } catch {
      continue // ucieta pierwsza linia kawalka albo linia w trakcie zapisu
    }
    if (wpis.type !== 'assistant' || wpis.isSidechain === true) continue
    const wiadomosc = obiekt(wpis.message)
    const u = obiekt(wiadomosc.usage)
    const tokeny = liczba(u.input_tokens) + liczba(u.cache_creation_input_tokens) + liczba(u.cache_read_input_tokens) + liczba(u.output_tokens)
    // Komunikat bledu API zapisany jako odpowiedz modelu ma zerowe `usage`.
    if (tokeny > 0) return { id: String(wiadomosc.id ?? wpis.uuid ?? ''), tokeny }
  }
  return null
}

/** @param {string} plik @returns {Uzycie | null} */
function uzycieZOgona(plik) {
  const uchwyt = openSync(plik, 'r')
  try {
    const rozmiar = fstatSync(uchwyt).size
    for (const ogon of OGONY) {
      const dlugosc = Math.min(ogon, rozmiar)
      const bufor = Buffer.alloc(dlugosc)
      readSync(uchwyt, bufor, 0, dlugosc, rozmiar - dlugosc)
      const uzycie = ostatnieUzycie(bufor.toString('utf8'))
      if (uzycie || dlugosc === rozmiar) return uzycie
    }
    return null
  } finally {
    closeSync(uchwyt)
  }
}

/** @param {string} plik @returns {Stan} */
function wczytajStan(plik) {
  try {
    const s = obiekt(JSON.parse(readFileSync(plik, 'utf8')))
    return { pokazany: liczba(s.pokazany), odpowiedz: typeof s.odpowiedz === 'string' ? s.odpowiedz : null, doliczone: liczba(s.doliczone), okno: liczba(s.okno) }
  } catch {
    return { pokazany: 0, odpowiedz: null, doliczone: 0, okno: 0 }
  }
}

/**
 * @param {number} tokeny @param {number} okno @param {number} pokazany najwyzszy prog pokazany w tej sesji
 * @returns {{ prog: Prog, tekst: string } | null} informacja dla najwyzszego nowego progu
 */
export function informacja(tokeny, okno, pokazany) {
  const prog = PROGI.findLast((p) => tokeny >= p.ulamek * okno)
  if (!prog || prog.ulamek <= pokazany) return null
  const tys = Math.round(tokeny / 1000)
  const procent = Math.round((tokeny / okno) * 100)
  return { prog, tekst: `Pomiar kontekstu tej sesji (hook kontekst-sesji z ustawień projektu): ok. ${tys} tys. tokenów, ${procent}% okna. `
    + `W tym projekcie sesja powyżej ${prog.ulamek * 100}% okna ${prog.zasada}` }
}

/**
 * @param {Record<string, unknown>} wejscie wejscie hooka
 * @param {string} katalogStanu
 * @returns {string | null} tekst dla modelu albo cisza
 */
export function zmierz(wejscie, katalogStanu) {
  const sesja = wejscie.session_id
  if (wejscie.agent_id || !ZDARZENIA.has(String(wejscie.hook_event_name))) return null
  if (typeof sesja !== 'string' || !/^[\w-]+$/.test(sesja) || typeof wejscie.transcript_path !== 'string') return null
  const uzycie = uzycieZOgona(wejscie.transcript_path)
  if (!uzycie) return null

  const nowe = wejscie.hook_event_name === 'PostToolBatch'
    ? szacunekTokenow((Array.isArray(wejscie.tool_calls) ? wejscie.tool_calls : []).map((w) => obiekt(w).tool_response))
    : szacunekTokenow(wejscie.prompt)
  const plikStanu = join(katalogStanu, `${sesja}.json`)
  const stan = wczytajStan(plikStanu)
  const doliczone = (stan.odpowiedz === uzycie.id ? stan.doliczone : 0) + nowe
  const okno = liczba(obiekt(wejscie.context_window).context_window_size) || stan.okno
  const wynik = informacja(uzycie.tokeny + doliczone, okno || OKNO_DOMYSLNE, stan.pokazany)

  mkdirSync(katalogStanu, { recursive: true })
  const roboczy = `${plikStanu}.${process.pid}`
  writeFileSync(roboczy, JSON.stringify({ pokazany: wynik?.prog.ulamek ?? stan.pokazany, odpowiedz: uzycie.id, doliczone, okno }))
  renameSync(roboczy, plikStanu)
  return wynik?.tekst ?? null
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const wejscie = obiekt(JSON.parse(readFileSync(0, 'utf8')))
    const tekst = zmierz(wejscie, join(tmpdir(), KATALOG_STANU))
    if (tekst) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: wejscie.hook_event_name, additionalContext: tekst } }))
  } catch {
    // Pomiar jest pomocniczy: nieczytelne wejscie, transkrypt albo stan nie moze zatrzymac sesji ani zasmiecic jej komunikatem.
  }
}
