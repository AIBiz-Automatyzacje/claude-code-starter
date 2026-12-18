// Katalog usterek wyglądu do pomiaru pominięć (plan odbioru, IU-4): przekształcenia tekstu pliku komponentu (JSX z klasami
// Tailwinda), które zmieniają ekran, a nie psują składni ani importów. Czyste funkcje: miejsca w tekście, wybór z ziarnem
// i podmiana. Wzorzec, którego w pliku nie ma, nic nie daje. Klasy zmieniane są tylko w statycznym `className="…"`; klasy z `!`
// na początku działają w Tailwindzie 3 i 4 i wygrywają z klasą układu na tym samym elemencie.

import { skrotSha1 } from './zapis-linii.mjs'

/**
 * @typedef {'krytyczna' | 'drobna'} Waga
 * @typedef {{ od: number, do: number, na: string }} Miejsce zakres znaków do podmiany (bez końców linii) i nowy tekst
 * @typedef {{ rodzaj: string, waga: Waga, znajdz: (tresc: string) => Miejsce[] }} Przeksztalcenie
 * @typedef {Miejsce & { plik: string, linia: number, rodzaj: string, waga: Waga }} Kandydat
 * @typedef {{ numer: number, plik: string, linia: number, rodzaj: string, waga: Waga, przed: string, po: string, wstawka: string }} Mutacja
 *   `przed` i `po` to cała linia, `wstawka` — sam nowy tekst
 */

const TEKST_PODMIENIONY = 'Operacja zakończona pomyślnie'
// Element schowany przed wzrokiem, także tylko w części okien (`md:hidden`), nie musi być na zrzucie, więc usterka na nim
// niczego nie mierzy.
const NIEWIDOCZNY = /(?:^|\s)!?(?:\S+:)?(?:sr-only|hidden)!?(?:\s|$)/

/**
 * Wartość statycznego `className="…"` znacznika z listy (bez listy — każdego elementu).
 * @param {string} tresc @param {string} [znaczniki] alternatywa wyrażenia regularnego
 * @returns {Array<{ od: number, klasy: string, dalej: string }>} `dalej` — pierwszy znak po znaczniku otwierającym (`<` = w środku nie ma tekstu)
 */
function klasyStatyczne(tresc, znaczniki) {
  const wzor = znaczniki ? new RegExp(`(<(?:${znaczniki})\\s(?:[^<>"]|"[^"\\n]*")*?className=")([^"\\n]*)"`, 'g') : /(\bclassName=")([^"\n]*)"/g
  return [...tresc.matchAll(wzor)].map((m) => ({
    od: m.index + (m[1] ?? '').length, klasy: m[2] ?? '', dalej: /(?<!=)>\s*(\S)/.exec(tresc.slice(m.index + m[0].length))?.[1] ?? '',
  })).filter((k) => !NIEWIDOCZNY.test(k.klasy))
}

/** @param {string} znaczniki @param {string} klasy dopisane na początku `className` @param {(k: { klasy: string, dalej: string }) => boolean} [warunek] @returns {Przeksztalcenie['znajdz']} */
const dopiszKlasy = (znaczniki, klasy, warunek = () => true) => (tresc) =>
  klasyStatyczne(tresc, znaczniki).filter(warunek).map((k) => ({ od: k.od, do: k.od, na: k.klasy ? `${klasy} ` : klasy }))

const ODSTEP_WEWNETRZNY = /^p[xytblr]?$/
/** Klasa z wariantem (`md:p-5`), która w części okien nadpisuje klasę tej samej rodziny. @param {string} klasy @param {string} klasa */
function nadpisana(klasy, klasa) {
  const rodzina = klasa.split('-')[0] ?? ''
  return new RegExp(`:${ODSTEP_WEWNETRZNY.test(rodzina) ? 'p[xytblr]?' : rodzina}(?:-|!|\\s|$)`).test(klasy)
}

/**
 * Podmiana jednej klasy bez wariantu (`md:`, `hover:`): klasa z wariantem i klasa, którą wariant nadpisuje, nie zmieniają ekranu
 * w każdym oknie.
 * @param {RegExp} wzor cała klasa @param {(m: RegExpExecArray) => string | null} zamiana null = ta klasa zostaje
 * @returns {Przeksztalcenie['znajdz']}
 */
const podmienKlase = (wzor, zamiana) => (tresc) => klasyStatyczne(tresc).flatMap((k) => [...k.klasy.matchAll(/\S+/g)].flatMap((klasa) => {
  const m = wzor.exec(klasa[0])
  const na = m && !nadpisana(k.klasy, klasa[0]) ? zamiana(m) : null
  return na ? [{ od: k.od + klasa.index, do: k.od + klasa.index + klasa[0].length, na }] : []
}))

/** @param {string} tresc @returns {Miejsce[]} tekst w znaczniku JSX (co najmniej dwa słowa, bez wyrażeń) w jednej linii */
function tekstyJsx(tresc) {
  return [...tresc.matchAll(/((?<!=)>(?:[ \t]*\n)?[ \t]*)([^<>{}\n]*\p{L}{2,} [^<>{}\n]*\p{L}[^<>{}\n]*?)(?=[ \t]*(?:\n[ \t]*)?<\/)/gu)]
    .filter((m) => m[2] !== TEKST_PODMIENIONY && !/\b(?:sr-only|hidden)\b/.test(tresc.slice(tresc.lastIndexOf('<', m.index), m.index)))
    .map((m) => ({ od: m.index + (m[1] ?? '').length, do: m.index + m[0].length, na: TEKST_PODMIENIONY }))
}

// Skala odstępów co 4 px; +2 to 8 px. Od 11 w górę Tailwind 3 nie ma każdej liczby.
const NAJWIEKSZY_ODSTEP = 10
const ODSTEP = /^(gap|gap-x|gap-y|space-y|space-x|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr)-(\d+)(!?)$/

// Tokeny shadcn/ui; pozostałe projekty: wersja tokenu `-muted`, `-soft`, `-strong` schodzi do tokenu podstawowego, paleta
// Tailwinda zmienia stopień.
/** @type {Record<string, string>} */
const TOKENY = {
  'text-muted-foreground': 'text-foreground', 'text-primary': 'text-foreground', 'bg-muted': 'bg-background', 'bg-primary': 'bg-secondary',
  'bg-secondary': 'bg-primary', 'bg-card': 'bg-muted', 'text-destructive': 'text-foreground',
}
const GRANICA_PALETY = 500
// Promień bez wpisu schodzi do zera; mały i pełny dostają zamiennik, który widać.
/** @type {Record<string, string>} */
const INNY_PROMIEN = { '-full': 'rounded-md', '-xs': 'rounded-xl', '-sm': 'rounded-xl' }

/** @param {RegExpExecArray} m @returns {string | null} */
function innyKolor(m) {
  const klasa = m[1] ?? ''
  if (TOKENY[klasa]) return `${TOKENY[klasa]}${m[2]}`
  const paleta = /^(.+-)(\d{2,3})$/.exec(klasa)
  if (paleta) return `${paleta[1]}${Number(paleta[2]) >= GRANICA_PALETY ? 300 : 600}${m[2]}`
  const podstawowy = /^((?:text|bg|border)-[a-z-]+)-(?:muted|soft|strong)$/.exec(klasa)
  return podstawowy ? `${podstawowy[1]}${m[2]}` : null
}

/** Ikona podmieniona w imporcie (`Circle as Trash2`), więc nazwa w kodzie zostaje i plik się kompiluje. @param {string} tresc @returns {Miejsce[]} */
function ikony(tresc) {
  return [...tresc.matchAll(/^import \{([^}]*)\} from (["'])lucide-react\2/gm)].flatMap((im) => {
    const poczatek = im.index + 'import {'.length
    return [...(im[1] ?? '').matchAll(/(?<=^|,)(\s*)([A-Z]\w*)( as \w+)?(?=\s*(?:,|$))/g)]
      .filter((m) => !/^(?:Lucide|Icon$)/.test(m[2] ?? ''))
      .map((m) => {
        const [nazwa, alias] = [m[2] ?? '', m[3] ?? '']
        const od = poczatek + m.index + (m[1] ?? '').length
        return { od, do: od + nazwa.length + alias.length, na: `${nazwa === 'Circle' ? 'Square' : 'Circle'}${alias || ` as ${nazwa}`}` }
      })
  })
}

/** @type {Przeksztalcenie[]} */
export const KATALOG = [
  { rodzaj: 'element ukryty', waga: 'krytyczna', znajdz: dopiszKlasy('button|Button|h1|h2|h3|p|label|Label|a|Link|img|Image|Badge|Alert', '!hidden') },
  { rodzaj: 'tekst ucięty', waga: 'krytyczna', znajdz: dopiszKlasy('h1|h2|h3|p|dt|dd|span|label', '!block !max-w-[3rem] !truncate', (k) => k.dalej !== '<' && !/(?:^|\s)(?:absolute|rounded-full)(?:\s|$)/.test(k.klasy)) },
  { rodzaj: 'podmieniony tekst', waga: 'krytyczna', znajdz: tekstyJsx },
  { rodzaj: 'odstęp', waga: 'drobna', znajdz: podmienKlase(ODSTEP, (m) => (Number(m[2]) > 0 && Number(m[2]) <= NAJWIEKSZY_ODSTEP ? `${m[1]}-${Number(m[2]) + 2}${m[3]}` : null)) },
  { rodzaj: 'promień', waga: 'drobna', znajdz: podmienKlase(/^rounded(-(?!none|[trbl][lr]?-|[trblse]$)[a-z0-9]+)?(!?)$/, (m) => `${INNY_PROMIEN[m[1] ?? ''] ?? 'rounded-none'}${m[2]}`) },
  { rodzaj: 'grubość fontu', waga: 'drobna', znajdz: podmienKlase(/^font-(normal|medium|semibold|bold)(!?)$/, (m) => `font-${m[1] === 'normal' ? 'bold' : 'normal'}${m[2]}`) },
  { rodzaj: 'grubość fontu', waga: 'drobna', znajdz: dopiszKlasy('h1|h2|h3', '!font-light', (k) => !/(?:^|\s)!?font-/.test(k.klasy)) },
  { rodzaj: 'kolor', waga: 'drobna', znajdz: podmienKlase(/^((?:text|bg|border)-[a-z][a-z0-9-]*)(!?)$/, innyKolor) },
  { rodzaj: 'ikona', waga: 'drobna', znajdz: ikony },
]

const KOMENTARZ = /^\s*(?:\/\/|\/\*|\*|\{\/\*)/

/** @param {string} plik @param {string} tresc @returns {Kandydat[]} wszystkie miejsca pliku, w których pasuje katalog */
export function kandydaci(plik, tresc) {
  const linie = tresc.split('\n')
  return KATALOG.flatMap(({ rodzaj, waga, znajdz }) => znajdz(tresc).map((m) => ({ ...m, plik, rodzaj, waga, linia: tresc.slice(0, m.od).split('\n').length })))
    .filter((k) => !KOMENTARZ.test(linie[k.linia - 1] ?? ''))
}

// Dwie usterki obok siebie zasłaniają się nawzajem (podmieniony tekst w ukrytym akapicie), więc dzieli je co najmniej tyle linii.
const ODSTEP_LINII = 3
/** @param {Kandydat} a @param {Kandydat} b */
const zaBlisko = (a, b) => a.plik === b.plik && Math.abs(a.linia - b.linia) < ODSTEP_LINII

/**
 * Dobiera miejsca po kolei z każdego rodzaju, żeby pomiar nie mierzył jednego.
 * @param {Kandydat[]} lista w losowej kolejności @param {number} limit @param {Kandydat[]} zajete wybrane wcześniej
 * @returns {Kandydat[]}
 */
function dobierz(lista, limit, zajete) {
  const kolejki = [...Map.groupBy(lista, (k) => k.rodzaj).values()]
  /** @type {Kandydat[]} */
  const dobrane = []
  while (dobrane.length < limit && kolejki.some((k) => k.length)) {
    for (const kolejka of kolejki) {
      if (dobrane.length >= limit) break
      const n = kolejka.findIndex((k) => ![...zajete, ...dobrane].some((w) => zaBlisko(w, k)))
      if (n < 0) kolejka.length = 0
      else dobrane.push(...kolejka.splice(n, 1))
    }
  }
  return dobrane
}

/**
 * Wybór usterek. To samo ziarno i te same pliki dają ten sam wybór.
 * @param {Kandydat[]} lista @param {{ ile: number, ileKrytycznych: number, ziarno: string }} o
 * @returns {Kandydat[]} najwyżej `ile`, w tym najwyżej `ileKrytycznych` krytycznych
 */
export function wybierz(lista, { ile, ileKrytycznych, ziarno }) {
  const losowo = lista.map((k) => ({ k, los: skrotSha1(`${ziarno}:${k.plik}:${k.od}:${k.rodzaj}:${k.na}`) }))
    .sort((a, b) => a.los.localeCompare(b.los)).map(({ k }) => k)
  const krytyczne = dobierz(losowo.filter((k) => k.waga === 'krytyczna'), ileKrytycznych, [])
  return [...krytyczne, ...dobierz(losowo.filter((k) => k.waga === 'drobna'), ile - krytyczne.length, krytyczne)]
}

/**
 * Podmienia wybrane miejsca jednego pliku. Podmiany nie dodają linii, więc numery linii zostają.
 * @param {string} tresc @param {Kandydat[]} wybrane miejsca tego pliku
 * @returns {{ tresc: string, mutacje: Array<Omit<Mutacja, 'numer'>> }}
 */
export function podmien(tresc, wybrane) {
  const po = [...wybrane].sort((a, b) => b.od - a.od).reduce((t, m) => t.slice(0, m.od) + m.na + t.slice(m.do), tresc)
  const [liniePrzed, liniePo] = [tresc.split('\n'), po.split('\n')]
  return { tresc: po, mutacje: wybrane.map(({ plik, linia, rodzaj, waga, na }) => ({ plik, linia, rodzaj, waga, przed: liniePrzed[linia - 1] ?? '', po: liniePo[linia - 1] ?? '', wstawka: na.trim() })) }
}

// Łącznik aliasu ikony (`Circle as Trash2`) występuje w kodzie z innych powodów, więc niczego nie mówi o usterce.
const LACZNIK = 'as'
/** @param {string} tekst @returns {string[]} */
const slowa = (tekst) => tekst.split(/[\s"'`{}<>,;]+/).filter((s) => s && s !== LACZNIK)
/** @param {string} tresc @param {string} linia */
const ileLinii = (tresc, linia) => tresc.split('\n').filter((l) => l.trim() === linia.trim()).length

/**
 * Czy usterka nadal jest w pliku, który ktoś zmieniał. Cofnięta = linia sprzed podłożenia wróciła; inaczej decyduje wstawka, też po
 * formaterze, który złamał linię albo zmienił kolejność klas: któregoś jej słowa jest więcej niż w pliku sprzed podłożenia.
 * @param {Pick<Mutacja, 'wstawka' | 'przed' | 'po'>} mutacja @param {string} teraz @param {string} przed pełna treść sprzed podłożenia
 */
export function zostala({ wstawka, przed: linia, po }, teraz, przed) {
  if (ileLinii(teraz, po) <= ileLinii(przed, po) && ileLinii(teraz, linia) >= ileLinii(przed, linia)) return false
  const ile = (/** @type {string} */ tresc, /** @type {string} */ slowo) => slowa(tresc).filter((s) => s === slowo).length
  return slowa(wstawka).some((s) => ile(teraz, s) > ile(przed, s))
}

/**
 * Teksty, po których usterkę da się znaleźć poza jej plikiem: cała linia i wstawka, gdy jest charakterystyczna (nie samo `gap-6`).
 * @param {Pick<Mutacja, 'wstawka' | 'po'>} mutacja @returns {string[]}
 */
export const sladyUsterki = ({ wstawka, po }) => [po.trim(), ...(/^!|\s/.test(wstawka) ? [wstawka] : [])]
