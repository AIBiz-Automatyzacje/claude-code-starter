// Prosba o recenzje po limicie planu bota (CodeRabbit). Po odmowie bot sam nie wraca do pominietego commita: recenzja przychodzi
// dopiero po nowym commicie albo po komentarzu `@coderabbitai review` (28.12.2026: trzy PR-y staly, dopoki ktos go nie napisal).
// Odmowa na prosbe nie zostawia nowego check-runu, bot tylko edytuje swoje podsumowanie z limitem, czasem bez zadnej reakcji.
// Czas z komunikatu bota bywa za krotki, bo limit jest wspolny dla wszystkich PR-ow konta (vibersi PR #59: prosby po 46 i 85 min
// odbite, trzecia po 98 min przeszla), wiec kazda prosba ma zapas, a odmowa daje nowy termin.
// Same decyzje, bez sieci: terminy liczymy z komentarzy PR, wiec przezywaja koniec okna czekania i nowa sesje.

import { LOGIN_BOTA, LIMIT_PLANU, minutyZTekstu } from './bot.mjs'

/**
 * Zwykla prosba, w ramach planu. Recenzja za doplata wymaga w CodeRabbit osobnego dopisku albo pola wyboru
 * (docs.coderabbit.ai/management/usage-based-addon), ktorych ten skrypt nigdy nie uzywa. W trybie doplat „Automatic” bot limitu nie zglasza,
 * tylko recenzuje i liczy doplate sam, wiec prosb wtedy nie ma.
 */
export const PROSBA = '@coderabbitai review'
export const MAKS_PROSB = 4
/** Zapas ponad czas z komunikatu bota. */
export const ZAPAS_MIN = 4
/** Przerwa, gdy bot nie podal czasu albo nie zareagowal na prosbe. */
export const PRZERWA_BEZ_CZASU_MIN = 20
/** Tyle czekamy na reakcje po prosbie: check-run startuje po kilkunastu sekundach, a podsumowanie bywa edytowane kilka razy. */
export const REAKCJA_MIN = 2
export const BRAK_REAKCJI_MIN = 6
/** Komunikat starszy niz limit tego czubka mowi o poprzednim limicie; bot edytuje go w tej samej chwili, co konczy check-run. */
const SWIEZOSC_KOMUNIKATU_MIN = 5
/** Starsze prosby nie licza sie do MAKS_PROSB: nowa sesja nastepnego dnia zaczyna od nowa. */
const WAZNOSC_PROSB_MIN = 6 * 60

const MINUTA = 60_000

/** @typedef {{ login: string, created_at?: string, updated_at: string, body: string }} Komentarz */
/** @typedef {{ prosby: number, wyczerpane: boolean, czekaNaReakcje: boolean, termin: number }} PlanProsby termin = najwczesniejsza chwila kolejnej prosby (ms) */

/** @param {Komentarz} k @returns {number} chwila utworzenia (ms) */
const utworzony = (k) => Date.parse(k.created_at ?? k.updated_at)

/**
 * @param {{ komentarze: Komentarz[], limitOd: string, teraz: number }} fakty limitOd = koniec check-runu „Review rate limited” czubka
 * @returns {PlanProsby}
 */
export function planProsby({ komentarze, limitOd, teraz }) {
  const odKiedy = Math.max(Date.parse(limitOd), teraz - WAZNOSC_PROSB_MIN * MINUTA)
  const prosby = komentarze
    .filter((k) => !LOGIN_BOTA.test(k.login) && k.body.trim().toLowerCase() === PROSBA && utworzony(k) >= odKiedy)
    .map(utworzony)
    .sort((a, b) => a - b)
  const komunikat = komentarze
    .filter((k) => LOGIN_BOTA.test(k.login) && LIMIT_PLANU.test(k.body) && Date.parse(k.updated_at) >= Date.parse(limitOd) - SWIEZOSC_KOMUNIKATU_MIN * MINUTA)
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0]
  const zKomunikatu = komunikat ? { od: Date.parse(komunikat.updated_at), min: minutyZTekstu(komunikat.body) } : null
  const terminKomunikatu = zKomunikatu?.min ? zKomunikatu.od + (zKomunikatu.min + ZAPAS_MIN) * MINUTA : null
  const ostatnia = prosby.at(-1)
  if (ostatnia === undefined) {
    return { prosby: 0, wyczerpane: false, czekaNaReakcje: false, termin: terminKomunikatu ?? Date.parse(limitOd) + PRZERWA_BEZ_CZASU_MIN * MINUTA }
  }
  const odmowa = zKomunikatu !== null && zKomunikatu.od > ostatnia
  if (teraz < ostatnia + (odmowa ? REAKCJA_MIN : BRAK_REAKCJI_MIN) * MINUTA) {
    return { prosby: prosby.length, wyczerpane: false, czekaNaReakcje: true, termin: ostatnia + BRAK_REAKCJI_MIN * MINUTA }
  }
  const termin = (odmowa ? terminKomunikatu : null) ?? ostatnia + PRZERWA_BEZ_CZASU_MIN * MINUTA
  return { prosby: prosby.length, wyczerpane: prosby.length >= MAKS_PROSB, czekaNaReakcje: false, termin }
}
