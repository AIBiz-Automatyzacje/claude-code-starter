// Ile znakow kodu weszlo do kontekstu sesji albo agenta: wyniki narzedzi, ktore czytaja pliki kodu (zrodla, migracje, testy).
// Miara reguly „kod czytaja agenci, nie ta sesja” w /dev-plan 1.1 (znalezisko 68): w sesji vibersi 138708cc agent badawczy
// przeczytal 182 pliki, a sesja po nim 71, z czego 66 tych samych.
//
// Wynik Basha ponad limit trafia do pliku (`Full output saved to: <plik>`), a sesja czyta go potem narzedziem Read — taki odczyt
// tez jest kodem, jesli komenda czytala kod. Wyniki trzymane per id wywolania, bo wznowiona sesja powtarza wpisy w nowym pliku.

/**
 * @typedef {object} OdczytKodu
 * @property {Set<string>} wywolania id wywolan narzedzi, ktore czytaja kod
 * @property {Set<string>} zrzuty pliki z pelnym wynikiem takich wywolan
 * @property {Map<string, number>} wyniki id wywolania → znaki wyniku
 */

const PLIK_KODU = /\.(?:[cm]?[jt]sx?|css|scss|sql|sh|py|rb|go|rs|java|kt|swift|php|vue|svelte)$/i
// Dokumenty i maszyneria szablonu to nie kod aplikacji.
const POZA_KODEM = /(?:^|\/)(?:docs|\.claude|node_modules)(?:\/|$)|\.(?:md|json|jsonl|txt|ya?ml)$/i
const CZYTAJACE = new Set(['cat', 'bat', 'less', 'head', 'tail', 'sed', 'awk', 'nl'])
const SZUKAJACE = new Set(['grep', 'egrep', 'rg', 'ag', 'ast-grep'])
const ZRZUT = /Full output saved to: (.+)/

/** @returns {OdczytKodu} */
export const nowyOdczytKodu = () => ({ wywolania: new Set(), zrzuty: new Set(), wyniki: new Map() })

/** @param {unknown} x @returns {Record<string, unknown>} */
const obiekt = (x) => (x !== null && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x)) : {})
/** @param {unknown} x @returns {string} */
const tekst = (x) => (typeof x === 'string' ? x : '')
/** @param {string} sciezka takze z Windows (`C:\...\docs\x.md`) */
const pozaKodem = (sciezka) => POZA_KODEM.test(sciezka.replaceAll('\\', '/'))
/** @param {string} sciezka */
const czyKod = (sciezka) => PLIK_KODU.test(sciezka) && !pozaKodem(sciezka)

/**
 * Komenda czyta kod, gdy w ktoryms jej czlonie komenda czytajaca ma plik kodu, a szukajaca plik kodu albo katalog spoza docs.
 * Wynik testow przepuszczony przez `| tail` nie ma pliku po komendzie czytajacej, wiec sie nie liczy.
 * @param {string} komenda
 */
function bashCzytaKod(komenda) {
  return komenda.split(/&&|\|\||[;|\n]/).some((czlon) => {
    const slowa = czlon.trim().replace(/["']/g, '').split(/\s+/)
    const nazwa = slowa.find((s) => CZYTAJACE.has(s) || SZUKAJACE.has(s))
    if (!nazwa || slowa.indexOf(nazwa) > 2) return false
    const argumenty = slowa.slice(slowa.indexOf(nazwa) + 1).filter((s) => !s.startsWith('-'))
    if (argumenty.some(czyKod)) return true
    return SZUKAJACE.has(nazwa) && argumenty.slice(1).some((s) => s.includes('/') && !/^\/dev\//.test(s) && !POZA_KODEM.test(s))
  })
}

/** @param {OdczytKodu} odczyt @param {Record<string, unknown>} blok tool_use */
export function przyjmijWywolanieOdczytu(odczyt, blok) {
  if (typeof blok.id !== 'string') return
  const we = obiekt(blok.input)
  const plik = tekst(we.file_path)
  const czyta = blok.name === 'Read' ? czyKod(plik) || odczyt.zrzuty.has(plik)
    : blok.name === 'Grep' ? ![tekst(we.path), tekst(we.glob)].some(pozaKodem)
      : blok.name === 'Bash' && bashCzytaKod(tekst(we.command))
  if (czyta) odczyt.wywolania.add(blok.id)
}

/** @param {OdczytKodu} odczyt @param {unknown} blokWyniku tool_result */
export function przyjmijWynikOdczytu(odczyt, blokWyniku) {
  const blok = obiekt(blokWyniku)
  const id = tekst(blok.tool_use_id)
  if (!odczyt.wywolania.has(id)) return
  const tresc = Array.isArray(blok.content) ? blok.content.map((b) => tekst(obiekt(b).text)).join('\n') : tekst(blok.content)
  odczyt.wyniki.set(id, tresc.length)
  const zrzut = ZRZUT.exec(tresc)?.[1]
  if (zrzut) odczyt.zrzuty.add(zrzut.trim())
}

/** @param {OdczytKodu} cel @param {OdczytKodu} zrodlo */
export function scalOdczytKodu(cel, zrodlo) {
  for (const id of zrodlo.wywolania) cel.wywolania.add(id)
  for (const z of zrodlo.zrzuty) cel.zrzuty.add(z)
  for (const [id, zn] of zrodlo.wyniki) cel.wyniki.set(id, zn)
}

/** @param {OdczytKodu} odczyt @returns {number} */
export const znakiKodu = (odczyt) => [...odczyt.wyniki.values()].reduce((a, b) => a + b, 0)

/**
 * Znaki kodu w calym transkrypcie agenta.
 * @param {import('./transkrypt.mjs').WpisTranskryptu[]} wpisy @returns {number}
 */
export function znakiKoduTranskryptu(wpisy) {
  const odczyt = nowyOdczytKodu()
  for (const w of wpisy) {
    const tresc = Array.isArray(w.message?.content) ? w.message.content : []
    for (const b of tresc) {
      if (obiekt(b).type === 'tool_use') przyjmijWywolanieOdczytu(odczyt, obiekt(b))
      else if (obiekt(b).type === 'tool_result') przyjmijWynikOdczytu(odczyt, b)
    }
  }
  return znakiKodu(odczyt)
}
