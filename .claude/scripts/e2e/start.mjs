// Decyzja startowa E2E dla zadania (P14): czy zadanie potrzebuje srodowiska, czy srodowisko jest sprawne, start serwera.
// Zastepuje dwa agenty bootstrapu autopilota (precheck haiku + env-up opus) jednym poleceniem skryptu; autopilot liczy
// z wyniku STOP albo przejscie dalej (`decyzjaSrodowiskaE2e`).
//
// Statusy: pominieto     — zadanie nie ma scenariuszy [E2E] ani makiet figma_screens (niczego nie testujemy w przegladarce);
//          brak-srodowiska — zadanie ma scenariusze, a repo nie ma .env.e2e -> STOP przed faza 1;
//          niepowodzenie — .env.e2e jest, ale sprawdzenie, login kontem e2e (D16) albo start padly albo na porcie E2E dziala
//                          obcy serwer (P19: PID i komenda w naprawie; przy polityce `zastap` adaptera, D11, obcy proces
//                          z PID-em zostaje zatrzymany) -> STOP przed faza 1;
//          gotowe        — nasz serwer odpowiada albo sprawdzenie bez startu przeszlo;
//          odroczone     — projekt od zera (P17): repo nie ma jeszcze aplikacji (brak package.json albo package.json bez
//                          zaleznosci), a komenda startu nie ma czego uruchomic; .env.e2e sprawne, serwer wystartuje restart
//                          przed testerem pierwszej fazy, ktora go potrzebuje. Swiezy klon bez node_modules albo literowka
//                          w E2E_START w projekcie z aplikacja to nadal STOP z naprawa (bez cichej degradacji do recznego).
// Bez zadania (sekcje Doctor i Launch skilla weryfikacji) srodowisko jest potrzebne zawsze: brak .env.e2e = brak-srodowiska.
// Restart fazy (`restartFazy`, P17): przed testerem kazdej fazy ze scenariuszami albo makietami nasz serwer startuje od nowa;
// obcy serwer, ktory zajal port w trakcie runu, daje niepowodzenie z polem `obcy` (faza bez przegladarki z nazwana przyczyna).

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { czyFigmaScreens, sekcjaDesignerska } from '../dossier/dokumenty.mjs'
import { plikZadania } from '../dossier/zadanie.mjs'
import { naprawaZrzutu, opisProbyZrzutu, poStarcie, POLITYKA_OBCEGO, przedStartem, SYGNATURY_BLOKERA } from './adapter.mjs'
import { loginCanary } from './konto.mjs'
import { doOdegrania, liczE2e } from './scenariusze.mjs'
import { naprawaObcego, opisObcego, stanPortu, stanSerwera, uruchomSerwer } from './serwer.mjs'
import { bledySrodowiska, envE2e, konfiguracja, NARZEDZIA, PLIK_ENV } from './srodowisko.mjs'

/**
 * @typedef {'pominieto' | 'brak-srodowiska' | 'niepowodzenie' | 'gotowe' | 'odroczone'} StatusE2e
 * @typedef {{ status: StatusE2e, scenariusze: number | null, figmaScreens: boolean, envE2e: boolean, bazaE2e: boolean,
 *   serwer: 'uruchomione' | 'obcy' | 'brak', url: string | null, log: string | null, bledy: string[], detal: string, naprawa: string }} WynikStartu
 */

// Komenda startu bez aplikacji: pnpm/npm bez binarki, skryptu albo package.json, powloka bez programu (kod 127).
// Windows: cmd.exe (spawn z shell: true) konczy nieznana komende kodem 1, nie 127 — rozpoznanie po komunikacie cmd
// w wersji angielskiej i polskiej systemu.
const BRAK_APLIKACJI = /Command "[^"]+" not found|command not found|is not recognized as an internal or external command|nie jest rozpoznawan[ya] jako polecenie wewn|ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND|ERR_PNPM_NO_SCRIPT|Missing script|ENOENT[^\n]*package\.json/i
const KOD_BRAKU_PROGRAMU = 127
// Kroki stacku wokol serwera z adaptera; testy rdzenia podstawiaja wlasne.
const KROKI_STACKU = { przedStartem, poStarcie }

/**
 * Repo bez aplikacji (projekt od zera, vibersi: package.json ze skryptami scrapera, bez zaleznosci): rozpoznanie po strukturze,
 * nie po stanie faz — wznowienie po STOP-ie w fazie 1, ktora aplikacji nie zbudowala, tez jest projektem od zera.
 * @param {string} projekt
 * @returns {boolean}
 */
export function projektBezAplikacji(projekt) {
  const plik = join(projekt, 'package.json')
  if (!existsSync(plik)) return true
  try {
    const pakiet = JSON.parse(readFileSync(plik, 'utf8'))
    const ile = (/** @type {unknown} */ x) => (x && typeof x === 'object' ? Object.keys(x).length : 0)
    return ile(pakiet.dependencies) + ile(pakiet.devDependencies) === 0
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return false
  }
}

/** @param {string} projekt @param {{ wyjscie?: number | string, ogon?: string }} serwer porazka startu @returns {boolean} */
const brakAplikacji = (projekt, serwer) => projektBezAplikacji(projekt) && (serwer.wyjscie === KOD_BRAKU_PROGRAMU || BRAK_APLIKACJI.test(serwer.ogon ?? ''))

/** @param {string | null} sciezka katalog zadania (null: sprawdzenie bez zadania) @returns {string} */
export const komendaSprawdzenia = (sciezka) => `node .claude/scripts/e2e/e2e.mjs sprawdz${sciezka ? ` --zadanie ${sciezka}` : ''}`

/**
 * @param {string} projekt
 * @param {string} sciezka katalog zadania wzgledem projektu
 * @returns {{ scenariusze: number, figmaScreens: boolean }}
 */
export function potrzebyZadania(projekt, sciezka) {
  const katalog = join(projekt, sciezka)
  const zadania = plikZadania(katalog, '-zadania.md')
  const kontekst = plikZadania(katalog, '-kontekst.md')
  return {
    scenariusze: zadania ? liczE2e(zadania.tresc) : 0,
    figmaScreens: kontekst ? czyFigmaScreens(sekcjaDesignerska(kontekst.tresc)) : false,
  }
}

/**
 * @param {string} projekt
 * @param {string | null} sciezka katalog zadania; null = bez zadania (skill weryfikacji)
 * @param {{ uruchom: boolean, narzedzia?: import('./srodowisko.mjs').Narzedzia, politykaObcego?: 'stop' | 'zastap',
 *   canary?: typeof loginCanary, kroki?: typeof KROKI_STACKU }} opcje uruchom=false: sprawdzenie bez startu (sekcja Doctor); politykaObcego,
 *   canary i kroki: domyslnie z adaptera stacku (D11) i login kontem e2e (D16) — testy podstawiaja wlasne
 * @returns {Promise<WynikStartu>}
 */
export async function startE2e(projekt, sciezka, { uruchom, narzedzia = NARZEDZIA, politykaObcego = POLITYKA_OBCEGO, canary = loginCanary, kroki = KROKI_STACKU }) {
  const { scenariusze, figmaScreens } = sciezka ? potrzebyZadania(projekt, sciezka) : { scenariusze: null, figmaScreens: false }
  const env = envE2e(projekt)
  const konf = env ? konfiguracja(projekt, env) : null
  /** @type {WynikStartu} */
  const wynik = {
    status: 'pominieto', scenariusze, figmaScreens, envE2e: !!env, bazaE2e: !!konf?.bazaE2e, serwer: 'brak',
    url: konf?.url ?? null, log: null, bledy: [], detal: '', naprawa: '',
  }
  if (scenariusze === 0 && !figmaScreens) {
    // Serwer zostawiony przez zatrzymany przebieg: `uruchomione` mowi autopilotowi, zeby zatrzymal go na koncu, choc sam go nie potrzebuje
    // (dashboard, czesc C: serwer dzialal dalej po udanym zakonczeniu zadania).
    const zostawiony = konf ? stanSerwera(konf) : null
    if (zostawiony?.zyje) wynik.serwer = 'uruchomione'
    const detal = `zadanie nie ma niezaznaczonych scenariuszy [E2E] ani makiet figma_screens — przegladarka niepotrzebna${zostawiony?.zyje ? `; dziala jeszcze serwer z poprzedniego przebiegu (PID ${zostawiony.pid})` : ''}`
    if (!env || !konf?.bazaE2e) return { ...wynik, bazaE2e: false, detal }
    // Baza e2e bez scenariuszy (P17): db-sync i advisors biegna takze w zadaniu bez przegladarki (zadanie backendowe z migracjami),
    // ale po guardzie tozsamosci, bo db-sync wgrywa migracje. Blad wylacza baze bez STOP-u — przegladarki zadanie nie potrzebuje.
    const bledy = bledySrodowiska(projekt, env, { jazda: false, narzedzia })
    return { ...wynik, bazaE2e: !bledy.length, bledy, detal: bledy.length ? `${detal}; baza e2e wylaczona (db-sync i advisors nie pobiegna): ${bledy.join('; ')}` : `${detal}; baza e2e sprawna — db-sync i advisors po migracjach faz` }
  }
  if ((!env || !konf) && scenariusze === null) {
    return { ...wynik, status: 'brak-srodowiska', detal: `repo nie ma ${PLIK_ENV}`, naprawa: `Setup srodowiska wg .claude/templates/e2e-env/README.md (${PLIK_ENV} w korzeniu repo, w .gitignore). Sprawdzenie: ${komendaSprawdzenia(null)}` }
  }
  if (!env || !konf) {
    if (!scenariusze) return { ...wynik, detal: `makiety figma_screens bez ${PLIK_ENV} — visual diff bez przegladarki (tester w trybie bez-interakcji)` }
    return {
      ...wynik,
      status: 'brak-srodowiska',
      detal: `zadanie ma ${scenariusze} scenariuszy [E2E], a repo nie ma ${PLIK_ENV}`,
      naprawa: `Setup srodowiska wg .claude/templates/e2e-env/README.md (${PLIK_ENV} w korzeniu repo, w .gitignore). Swiadomy opt-out: zmien marker [E2E] na [Manual] w pliku zadan — scenariusz wykonasz recznie w smoke'u operatora. Sprawdzenie bez startu: ${komendaSprawdzenia(sciezka)}`,
    }
  }
  const bledy = bledySrodowiska(projekt, env, { jazda: true, narzedzia })
  if (bledy.length) {
    return { ...wynik, status: 'niepowodzenie', bledy, detal: bledy.join('; '), naprawa: `Popraw: ${bledy.join('; ')}. Sprawdzenie: ${komendaSprawdzenia(sciezka)}` }
  }
  if (!uruchom) {
    const port = await stanPortu(konf)
    if (port.obcy && politykaObcego === 'zastap' && port.obcy.pid) {
      return { ...wynik, status: 'gotowe', serwer: 'brak', detal: `sprawdzenie ${PLIK_ENV} ok; start zastapi obcy serwer PID ${port.obcy.pid} (${port.obcy.komenda}) serwerem pipeline'u: ${konf.start}` }
    }
    if (port.obcy) return { ...wynik, status: 'niepowodzenie', serwer: 'obcy', detal: opisObcego(konf, port.obcy), naprawa: `${naprawaObcego(konf, port.obcy)} Sprawdzenie: ${komendaSprawdzenia(sciezka)}` }
    return { ...wynik, status: 'gotowe', serwer: port.serwer, detal: `sprawdzenie ${PLIK_ENV} ok; serwer ${port.serwer === 'uruchomione' ? `pipeline'u dziala na ${konf.zdrowie}` : `nie dziala — autopilot uruchomi: ${konf.start}`}` }
  }
  // Login canary kontem e2e (D16) przed serwerem: zle konto wychodzi tu z naprawa, a nie jako SKIP-y testera w kazdej fazie.
  const konto = konf.bazaE2e ? await canary(env) : null
  if (konto?.status === 'blad') {
    const blad = `konto e2e: ${konto.detal}`
    return { ...wynik, status: 'niepowodzenie', bledy: [blad], detal: blad, naprawa: `${konto.naprawa} Sprawdzenie startu: ${komendaSprawdzenia(sciezka).replace(' sprawdz', ' start')}` }
  }
  const dopisekKonta = konto?.status === 'utworzone' || konto?.status === 'pominieto' ? `; konto e2e: ${konto.detal}` : ''
  const sprawdzenieStartu = komendaSprawdzenia(sciezka).replace(' sprawdz', ' start')
  // Repo bez aplikacji nie ma jeszcze czego przygotowac: krok stacku przechodzi pierwszy restart z aplikacja.
  const przed = projektBezAplikacji(projekt) ? { ok: true, detal: '', naprawa: '' } : kroki.przedStartem(projekt, env)
  if (!przed.ok) return { ...wynik, status: 'niepowodzenie', bledy: [przed.detal], detal: przed.detal, naprawa: `${przed.naprawa} Sprawdzenie startu: ${sprawdzenieStartu}` }
  // Probny zrzut przed startem serwera (P19): zawieszony zrzut w trakcie runu kosztowal faze 971 s obejscia.
  const zrzut = (narzedzia.zrzut ?? NARZEDZIA.zrzut)?.()
  if (zrzut && !zrzut.ok) {
    const blad = `${opisProbyZrzutu}: ${zrzut.detal}`
    return { ...wynik, status: 'niepowodzenie', bledy: [blad], detal: blad, naprawa: `${naprawaZrzutu} Sprawdzenie startu: ${sprawdzenieStartu}` }
  }
  const serwer = await uruchomSerwer(projekt, konf, env, { politykaObcego })
  if (serwer.obcy) {
    return { ...wynik, status: 'niepowodzenie', serwer: 'obcy', detal: serwer.blad ?? '', naprawa: `${naprawaObcego(konf, serwer.obcy)} Sprawdzenie: ${komendaSprawdzenia(sciezka)}` }
  }
  if (serwer.blad && brakAplikacji(projekt, serwer)) {
    const przyczyna = (serwer.ogon ?? '').split('\n').find((l) => BRAK_APLIKACJI.test(l))?.trim() ?? `kod ${serwer.wyjscie}`
    return { ...wynik, status: 'odroczone', log: konf.log, detal: `aplikacji jeszcze nie ma („${konf.start}”: ${przyczyna}) — serwer wystartuje przed testerem pierwszej fazy, ktora go potrzebuje${dopisekKonta}` }
  }
  if (serwer.blad) {
    return { ...wynik, status: 'niepowodzenie', log: konf.log, bledy: [serwer.blad], detal: serwer.blad, naprawa: `Uruchom recznie „${konf.start}” i sprawdz ${konf.zdrowie}; parametry E2E_START, E2E_URL, E2E_HEALTH, E2E_START_TIMEOUT w ${PLIK_ENV}. Sprawdzenie: ${komendaSprawdzenia(sciezka)}` }
  }
  const po = await kroki.poStarcie(projekt, env, konf)
  if (!po.ok) return { ...wynik, status: 'niepowodzenie', serwer: 'uruchomione', log: konf.log, bledy: [po.detal], detal: po.detal, naprawa: `${po.naprawa} Sprawdzenie startu: ${sprawdzenieStartu}` }
  const zastapiony = serwer.zastapiony ? `; zastapiony obcy serwer PID ${serwer.zastapiony.pid} (${serwer.zastapiony.komenda})` : ''
  const stack = [przed.detal, po.detal].filter(Boolean).map((d) => `; ${d}`).join('')
  return { ...wynik, status: 'gotowe', serwer: 'uruchomione', log: konf.log, detal: `serwer uruchomiony („${konf.start}”), odpowiada na ${konf.zdrowie}${zastapiony}${dopisekKonta}${stack}` }
}

/**
 * @typedef {{ status: 'pominieto' | 'gotowe' | 'niepowodzenie', faza: number, scenariusze: number, figmaScreens: boolean,
 *   serwer: 'uruchomione' | 'obcy' | 'brak', url: string | null, log: string | null, detal: string,
 *   obcy: import('./serwer.mjs').ObcySerwer | null, naprawa?: string, sygnaturyBlokera: import('./adapter.mjs').SygnaturaBlokera[],
 *   krokStacku?: boolean, przebudowa?: boolean }} WynikRestartu
 * sygnaturyBlokera: z adaptera stacku (D12) — autopilot przekazuje je do detekcji blokera w review fazy;
 * krokStacku: porazka kroku stacku przed serwerem, przyczyna poza kodem fazy; przebudowa: restart tego nie usunie, autopilot robi STOP
 */

/**
 * Restart serwera przed testerem fazy (P17): faza ze scenariuszami [E2E] albo z makietami figma_screens dostaje serwer
 * uruchomiony od nowa po swoim execute — serwer z bootstrapu nie widzi plikow konfiguracji powstalych w fazach (vibersi).
 * Bez sprawdzenia srodowiska: to zrobil start, a suma migracji zmieniona w fazie jest defektem kodu (bramki), nie srodowiska.
 * @param {string} projekt
 * @param {string} sciezka katalog zadania wzgledem projektu
 * @param {number} faza
 * @param {{ kroki?: Pick<typeof KROKI_STACKU, 'przedStartem'>, politykaObcego?: 'stop' | 'zastap' }} [opcje] domyslnie z adaptera stacku, testy podstawiaja wlasne
 * @returns {Promise<WynikRestartu>}
 */
export async function restartFazy(projekt, sciezka, faza, { kroki = KROKI_STACKU, politykaObcego = POLITYKA_OBCEGO } = {}) {
  const zadania = plikZadania(join(projekt, sciezka), '-zadania.md')
  const scenariusze = zadania ? doOdegrania(zadania.tresc, faza).length : 0
  const { figmaScreens } = potrzebyZadania(projekt, sciezka)
  const env = envE2e(projekt)
  const konf = env ? konfiguracja(projekt, env) : null
  /** @type {WynikRestartu} */
  const wynik = { status: 'pominieto', faza, scenariusze, figmaScreens, serwer: 'brak', url: konf?.url ?? null, log: null, detal: '', obcy: null, sygnaturyBlokera: SYGNATURY_BLOKERA }
  if (!scenariusze && !figmaScreens) return { ...wynik, detal: `faza ${faza} bez scenariuszy [E2E] i makiet — serwer niepotrzebny` }
  if (!env || !konf || konf.blad) return { ...wynik, status: 'niepowodzenie', detal: konf?.blad ?? `brak ${PLIK_ENV}` }
  // Bez dowodu poStarcie: ten raz na run robi start, a restart stoi przed kazda faza.
  const przed = kroki.przedStartem(projekt, env)
  if (!przed.ok) return { ...wynik, status: 'niepowodzenie', detal: przed.detal, naprawa: przed.naprawa, krokStacku: true, przebudowa: przed.przebudowa === true }
  const serwer = await uruchomSerwer(projekt, konf, env, { odNowa: true, politykaObcego })
  // Obcy serwer zajal port w trakcie runu: przyczyna poza kodem fazy — bez logu dla correctness; naprawa osobno (operator, log),
  // bo `detal` idzie do testera jako przyczyna trybu bez przegladarki.
  if (serwer.obcy) return { ...wynik, status: 'niepowodzenie', serwer: 'obcy', obcy: serwer.obcy, detal: serwer.blad ?? '', naprawa: naprawaObcego(konf, serwer.obcy) }
  if (serwer.blad) return { ...wynik, status: 'niepowodzenie', log: konf.log, detal: serwer.blad }
  const zastapiony = serwer.zastapiony ? `; zastapiony obcy serwer PID ${serwer.zastapiony.pid} (${serwer.zastapiony.komenda})` : ''
  return { ...wynik, status: 'gotowe', serwer: 'uruchomione', log: konf.log, detal: `serwer uruchomiony od nowa („${konf.start}”), odpowiada na ${konf.zdrowie}${zastapiony}` }
}
