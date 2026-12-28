#!/usr/bin/env node
// Czesc doctor.sh (paczka 4, 2026-12-26): ktorych kontroli jakosci projekt nie ma. Bramka bez narzedzia nie blokuje fazy, wiec dashboard
// i Exam Platform miesiacami dzialaly bez kontroli martwego kodu i rozmiaru strony, a zaden raport o tym nie mowil.
// Kazdy brak to osobny wiersz UWAGA z komenda naprawy, zaden nie blokuje; komplet to jeden wiersz OK.
//
// Uzycie: node brakujace-kontrole.mjs <katalog-projektu> [--propozycje]
//   --propozycje: tylko kontrole, ktore mozna dodac i ktorych operator nie odrzucil (wiersz: nazwa, szczegol, naprawa, klucz odmowy).
//   Wola je /sync-template przy kazdej aktualizacji: AA Exam mial aktualny szablon i nikt nie powiedzial, ze brakuje mu dwoch kontroli.
//   Ochrona galezi i czas CI ida przez `gh api`; bez logowania, sieci albo repo na GitHubie trafiaja do „nie sprawdzono”.

import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { KATALOG_MIGRACJI, maPaczke, PACZKA as PACZKA_BAZY, WERSJA_PACZKI as WERSJA_BAZY } from '../baza/baza-testowa.mjs'
import { PLIKOW_NA_CZESC } from '../bramki/ci.mjs'
import { git } from '../bramki/diff.mjs'
import { KONFIGURACJE, LISTA_WARIANTU, packageJson, PACZKI, TS_MAKS, tsZaNowy, wariantMa } from '../bramki/narzedzia.mjs'
import { KATALOG_ROBOCZY } from '../bramki/stryker.mjs'
import { interfejsWebowy, pakietyProjektu, zaleznosciManifestu } from '../stack/projekt.mjs'
import { ustawieniaProjektu } from '../stack/ustawienia-projektu.mjs'

/** @typedef {[element: string, stan: 'OK' | 'UWAGA' | 'nie dotyczy', szczegol: string, naprawa: string]} Wiersz */
/** `brak` = wiersz UWAGA; `jest` i `niesprawdzone` ida do zbiorczego wiersza; null = kontrola nie dotyczy projektu. */
/** `klucz` = pole odmowy w `.claude/projekt.json`; bez klucza braku nie proponujemy (wolne CI to usprawnienie, a nie brak kontroli). */
/** @typedef {{ nazwa: string, stan: 'jest' | 'brak' | 'niesprawdzone', szczegol: string, naprawa: string, klucz?: string }} Kontrola */

const SZABLON = '.claude/templates/bramki'
const INSTRUKCJA_CI = '.claude/templates/ci/README.md'
const LIMIT_GH_MS = 10_000
const BEZ_GH = 'gh nie podał danych'
const LIMIT_CI_MINUT = 5
// Mediana z mniejszej liczby przebiegow to przypadek, a nie typowy czas; wzor CI liczy ja tak samo z ostatnich 20.
const MIN_PRZEBIEGOW = 3
const PRZEBIEGOW_CI = 20
const PLIK_TESTU = /\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]*\.py$|_test\.py$/
// `npm test`, `pnpm --filter web test`, `npx turbo run lint test`, `node --test`; `jest` tylko jako polecenie, bo to tez polskie slowo.
const URUCHOMIENIE_TESTOW = /\b(?:vitest|pytest)\b|(?:^\s*|[;&|]\s*|\/|\b(?:npx|exec|yarn|bunx)\s+)jest(?=\s|$)|\bnode\b[^\n]*\s--test\b|\b(?:npm|npx|pnpm|yarn|bun|turbo)\b[^\n&|;]*\s(?:test(?![\w-])|t(?=\s|$))/m
const PODZIAL_TESTOW = /--shard\b|--splits\b|bramki\/ci\.mjs|\bpytest\b[^\n]*\s-n[ =]?(?:auto|\d)/

/** @param {string} projekt @param {string} katalog */
const zaleznosci = (projekt, katalog) => zaleznosciManifestu(join(projekt, katalog, 'package.json'))

/** @param {string} projekt @returns {string | null} pierwszy package.json, ktory sie nie parsuje */
function uszkodzonyManifest(projekt) {
  return pakietyProjektu(projekt).map((k) => join(k, 'package.json')).find((m) => {
    try {
      packageJson(join(projekt, dirname(m)))
      return false
    } catch {
      return true
    }
  }) ?? null
}

/** @param {string} nazwa @param {string} powod @returns {Kontrola} */
const niesprawdzona = (nazwa, powod) => ({ nazwa, stan: 'niesprawdzone', szczegol: powod, naprawa: '—' })

/** @typedef {'knip' | 'sizeLimit' | 'stryker'} KluczNarzedzia */

/** @param {string} projekt @param {string} katalog @param {KluczNarzedzia} klucz */
function maKonfiguracje(projekt, katalog, klucz) {
  return KONFIGURACJE[klucz].some((p) => existsSync(join(projekt, katalog, p))) || PACZKI[klucz] in packageJson(join(projekt, katalog))
}

/** @param {string} projekt @param {string} katalog pakiet, do ktorego trafia paczka @returns {string} polecenie menedzera projektu bez nazw paczek */
function dodaniePaczki(projekt, katalog) {
  const maBlokade = (/** @type {string} */ plik) => existsSync(join(projekt, katalog, plik)) || existsSync(join(projekt, plik))
  // W korzeniu workspaces pnpm i yarn chca potwierdzenia, ze paczka ma trafic wlasnie tam.
  const pnpm = `pnpm add -D -E${katalog === '.' && existsSync(join(projekt, 'pnpm-workspace.yaml')) ? ' -w' : ''}`
  const yarn = `yarn add -D -E${'workspaces' in packageJson(join(projekt, katalog)) ? ' -W' : ''}`
  return maBlokade('pnpm-lock.yaml') ? pnpm : maBlokade('yarn.lock') ? yarn : maBlokade('bun.lock') ? 'bun add -d -E' : 'npm install -D -E'
}

/** @param {KluczNarzedzia} klucz @returns {Record<string, string>} paczki narzedzia z listy szablonu: glowna i jej dodatki (`@<narzedzie>/…`) */
function paczkiWariantu(klucz) {
  const wersje = packageJson(dirname(LISTA_WARIANTU)).devDependencies
  const zakres = PACZKI[klucz].startsWith('@') ? PACZKI[klucz].split('/')[0] : `@${PACZKI[klucz]}`
  return Object.fromEntries(Object.entries(typeof wersje === 'object' && wersje !== null ? wersje : {}).filter(([n]) => n === PACZKI[klucz] || n.startsWith(`${zakres}/`)))
}

/**
 * Komenda, ktora instaluje paczki w wersjach z szablonu i kopiuje wzor konfiguracji. Kopia na koncu: po nieudanej instalacji nie zostaje
 * nowy plik, ktorego hook blokady-bramek nie pozwoli juz usunac.
 * @param {string} projekt @param {string} katalog pakiet, w ktorym ma stanac narzedzie
 * @param {KluczNarzedzia} klucz @param {{ wzor: string, cel: string }} plik @param {string[]} [przygotowanie] polecenia miedzy instalacja a kopia
 */
function instalacja(projekt, katalog, klucz, { wzor, cel }, przygotowanie = []) {
  const paczki = Object.entries(paczkiWariantu(klucz)).map(([n, v]) => `${n}@${v}`)
  const kopia = maKonfiguracje(projekt, katalog, klucz) ? [] : [`cp ${katalog === '.' ? '' : '../'.repeat(katalog.split('/').length)}${SZABLON}/${wzor} ${cel}`]
  return [...(katalog === '.' ? [] : [`cd ${katalog}`]), `${dodaniePaczki(projekt, katalog)} ${paczki.join(' ')}`, ...przygotowanie, ...kopia].join(' && ')
}

/**
 * Ta sama regula co w bramce (narzedzia.mjs): paczka i konfiguracja w jednym pakiecie. Narzedzie w korzeniu obejmuje cale workspaces.
 * @param {string} projekt @param {KluczNarzedzia} klucz @param {string[]} katalogi pakiety, w ktorych kontrola ma byc
 * @returns {string | undefined} pierwszy pakiet bez kontroli
 */
function pakietBezNarzedzia(projekt, klucz, katalogi) {
  const jest = (/** @type {string} */ k) => zaleznosci(projekt, k).has(PACZKI[klucz]) && maKonfiguracje(projekt, k, klucz)
  return jest('.') ? undefined : katalogi.find((k) => !jest(k))
}

/** @param {string} projekt @returns {Kontrola | null} */
export function kontrolaMartwegoKodu(projekt) {
  const nazwa = 'martwy kod'
  const katalogi = pakietyProjektu(projekt)
  if (!katalogi.length || !wariantMa('knip')) return null
  const uszkodzony = uszkodzonyManifest(projekt)
  if (uszkodzony) return niesprawdzona(nazwa, `uszkodzony ${uszkodzony}`)
  // Workspaces: jedno narzedzie w korzeniu. Bez nich package.json korzenia bywa samym zbiorem skryptow, wiec pierwszy jest pakiet ze strona.
  const wspolny = 'workspaces' in packageJson(projekt) || existsSync(join(projekt, 'pnpm-workspace.yaml'))
  const glowny = wspolny ? '.' : katalogi.find((k) => interfejsWebowy(zaleznosci(projekt, k))) ?? katalogi[0]
  const brak = pakietBezNarzedzia(projekt, 'knip', [glowny])
  return {
    nazwa,
    stan: brak ? 'brak' : 'jest',
    szczegol: 'nikt nie wykrywa nieużywanych plików, funkcji i paczek (knip)',
    naprawa: brak ? instalacja(projekt, brak, 'knip', { wzor: 'knip.json', cel: 'knip.json' }) : '—',
    klucz: 'kontrolaMartwegoKodu',
  }
}

/** @param {string} projekt @returns {Kontrola | null} */
export function kontrolaRozmiaru(projekt) {
  const nazwa = 'rozmiar strony'
  if (!wariantMa('sizeLimit')) return null
  const uszkodzony = uszkodzonyManifest(projekt)
  if (uszkodzony) return niesprawdzona(nazwa, `uszkodzony ${uszkodzony}`)
  const katalogi = pakietyProjektu(projekt).filter((k) => interfejsWebowy(zaleznosci(projekt, k)))
  if (!katalogi.length) return null
  const brak = pakietBezNarzedzia(projekt, 'sizeLimit', katalogi)
  const [json, , mjs] = KONFIGURACJE.sizeLimit
  const wzor = brak && zaleznosci(projekt, brak).has('next') ? { wzor: `${PACZKI.sizeLimit}.next.mjs`, cel: mjs } : { wzor: json, cel: json }
  return {
    nazwa,
    stan: brak ? 'brak' : 'jest',
    szczegol: `nikt nie zatrzyma zmiany, po której strona ładuje się dłużej (${PACZKI.sizeLimit})`,
    naprawa: brak ? `${instalacja(projekt, brak, 'sizeLimit', wzor)}, potem ustaw limit tuż nad obecnym rozmiarem` : '—',
    klucz: 'kontrolaRozmiaru',
  }
}

/**
 * Baza w pamieci, na ktorej builder sprawdza migracje, gdy lokalny Supabase nie dziala. Vibersi 27.12: 5 jednostek z migracjami bez zadnej bazy,
 * bo paczki nie bylo, a doctor o tym nie mowil. Czy lokalny Supabase akurat dziala, doctor nie rozstrzyga: przy autopilocie bywa wylaczony.
 * @param {string} projekt @returns {Kontrola | null}
 */
export function kontrolaMigracji(projekt) {
  const katalog = join(projekt, KATALOG_MIGRACJI)
  if (!existsSync(katalog) || !readdirSync(katalog).some((p) => p.endsWith('.sql'))) return null
  const nazwa = 'próba migracji'
  if (!existsSync(join(projekt, 'package.json'))) return niesprawdzona(nazwa, 'package.json nie jest w korzeniu projektu')
  if (uszkodzonyManifest(projekt) === 'package.json') return niesprawdzona(nazwa, 'uszkodzony package.json')
  // Swiezy klon bez node_modules: paczka jest wybrana, brakuje tylko instalacji zaleznosci.
  if (zaleznosci(projekt, '.').has(PACZKA_BAZY) && !maPaczke(projekt)) return niesprawdzona(nazwa, `${PACZKA_BAZY} jest w package.json, ale nie jest zainstalowana`)
  const knip = KONFIGURACJE.knip.find((p) => existsSync(join(projekt, p)))
  const wyjatek = knip && !readFileSync(join(projekt, knip), 'utf8').includes(PACZKA_BAZY) ? `, potem dopisz "${PACZKA_BAZY}" do ignoreDependencies w ${knip}` : ''
  return {
    nazwa,
    stan: maPaczke(projekt) ? 'jest' : 'brak',
    szczegol: `bez uruchomionego lokalnego Supabase autopilot nie sprawdzi migracji i uprawnień na żadnej bazie (${PACZKA_BAZY})`,
    naprawa: `${dodaniePaczki(projekt, '.')} ${PACZKA_BAZY}@${WERSJA_BAZY}${wyjatek}`,
    klucz: 'kontrolaMigracji',
  }
}

/** @param {string} projekt @param {string} katalog @returns {string | null} zainstalowany TypeScript, a bez instalacji zakres z package.json */
function wersjaTs(projekt, katalog) {
  const manifesty = [join(projekt, katalog), projekt].map((k) => packageJson(k))
  const zainstalowany = [join(projekt, katalog), projekt].map((k) => packageJson(join(k, 'node_modules', 'typescript')).version)
  const zakresy = manifesty.flatMap((m) => [m.devDependencies, m.dependencies]).map((z) => (z && typeof z === 'object' ? /** @type {Record<string, unknown>} */ (z).typescript : null))
  return [...zainstalowany, ...zakresy].filter((w) => typeof w === 'string')[0] ?? null
}

/**
 * Stryker psuje zmieniony kod i sprawdza, czy testy to zauwaza. Bez niego agenci pisza wlasne skrypty mutacji: w Exam Platform (27.12.2026)
 * zajelo to ok. 45 minut jednego zadania, a doctor nie mowil, ze narzedzia brakuje.
 * @param {string} projekt @returns {Kontrola | null}
 */
export function kontrolaSilyTestow(projekt) {
  const nazwa = 'siła testów'
  // Wzor szablonu dziala z jednym runnerem testow (paczka `@…/<runner>-runner`); projekt z innym albo bez testow nie ma czego dodac.
  const runner = Object.keys(paczkiWariantu('stryker')).flatMap((n) => /\/(\w+)-runner$/.exec(n)?.[1] ?? [])[0]
  if (!runner || !wariantMa('stryker')) return null
  const uszkodzony = uszkodzonyManifest(projekt)
  if (uszkodzony) return niesprawdzona(nazwa, `uszkodzony ${uszkodzony}`)
  const katalogi = pakietyProjektu(projekt).filter((k) => zaleznosci(projekt, k).has(runner))
  if (!katalogi.length) return null
  const brak = pakietBezNarzedzia(projekt, 'stryker', katalogi)
  const ts = wersjaTs(projekt, brak ?? '.')
  if (brak && ts && tsZaNowy(ts)) return niesprawdzona(nazwa, `Stryker wymaga TypeScript < ${TS_MAKS.join('.')}, a projekt ma ${ts}`)
  const [cel] = KONFIGURACJE.stryker
  const ignorowany = ['.', brak ?? '.'].some((k) => existsSync(join(projekt, k, '.gitignore')) && readFileSync(join(projekt, k, '.gitignore'), 'utf8').includes(KATALOG_ROBOCZY))
  return {
    nazwa,
    stan: brak ? 'brak' : 'jest',
    szczegol: 'nikt nie sprawdza, czy testy zauważą zepsuty kod (Stryker)',
    naprawa: brak ? instalacja(projekt, brak, 'stryker', { wzor: cel, cel }, ignorowany ? [] : [`printf '\\n${KATALOG_ROBOCZY}/\\n' >> .gitignore`]) : '—',
    klucz: 'kontrolaSilyTestow',
  }
}

/** @param {string} projekt @returns {string} tresc plikow CI bez komentarzy */
function plikiCi(projekt) {
  const katalog = join(projekt, '.github', 'workflows')
  if (!existsSync(katalog)) return ''
  return readdirSync(katalog).filter((p) => /\.ya?ml$/.test(p))
    .map((p) => readFileSync(join(katalog, p), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')).join('\n')
}

/**
 * Tresc krokow `run:` (takze blokow `run: |`): nazwa kroku nie jest poleceniem.
 * @param {string} ci @returns {string}
 */
function poleceniaCi(ci) {
  /** @type {string[]} */
  const polecenia = []
  let blok = -1
  for (const linia of ci.split('\n')) {
    const wciecie = linia.search(/\S/)
    if (blok >= 0 && (wciecie === -1 || wciecie > blok)) {
      polecenia.push(linia)
      continue
    }
    const run = /^(\s*(?:-\s+)?)run:\s*(.*)$/.exec(linia)
    blok = run && /^[|>]/.test(run[2]) ? run[1].length : -1
    if (run && blok === -1) polecenia.push(run[2])
  }
  return polecenia.join('\n')
}

/** @param {string} projekt @returns {number} */
function plikowTestow(projekt) {
  try {
    return git(projekt, ['ls-files']).split('\n').filter((p) => !p.startsWith('.claude/') && PLIK_TESTU.test(p)).length
  } catch {
    return 0 // katalog bez gita: liczby testow nie znamy, wiec niczego nie zglaszamy
  }
}

/** @param {string} projekt @returns {Kontrola | null} */
export function kontrolaTestowCi(projekt) {
  const ci = plikiCi(projekt)
  const ile = plikowTestow(projekt)
  if (!URUCHOMIENIE_TESTOW.test(poleceniaCi(ci)) && !PODZIAL_TESTOW.test(ci)) {
    if (!ile) return null
    // Testy moze wolac skrypt o innej nazwie (`npm run check`), wiec przy istniejacym CI nie twierdzimy, ze ich nie ma.
    if (ci) return niesprawdzona('testy w CI', 'nie rozpoznano ich uruchomienia w .github/workflows/')
    return { nazwa: 'testy w CI', stan: 'brak', szczegol: 'projekt nie ma CI, więc GitHub nie uruchamia testów przy PR-ze', naprawa: `skopiuj wzór CI: ${INSTRUKCJA_CI}`, klucz: 'kontrolaTestowCi' }
  }
  const jednymCiagiem = ile > PLIKOW_NA_CZESC && !PODZIAL_TESTOW.test(ci)
  return {
    nazwa: jednymCiagiem ? 'podział testów' : 'testy w CI',
    stan: jednymCiagiem ? 'brak' : 'jest',
    szczegol: `testy w CI bez podziału na części (plików testów: ${ile}), więc każdy PR czeka dłużej`,
    naprawa: `podziel je na części biegnące naraz, wzór: ${INSTRUKCJA_CI}`,
  }
}

/**
 * @param {string} projekt @param {string} sciezka koncowka adresu po `repos/{owner}/{repo}`
 * @returns {Promise<any>} odpowiedz API; null, gdy gh nie odpowiedzial (brak logowania, sieci, repo na GitHubie, uprawnien)
 */
async function gh(projekt, sciezka) {
  try {
    const { stdout } = await promisify(execFile)('gh', ['api', `repos/{owner}/{repo}${sciezka}`], { cwd: projekt, timeout: LIMIT_GH_MS, maxBuffer: 32 * 1024 * 1024 })
    return JSON.parse(stdout)
  } catch {
    return null
  }
}

/** @param {string} projekt @returns {Promise<Kontrola>} */
async function kontrolaOchrony(projekt) {
  const galaz = (await gh(projekt, ''))?.default_branch
  const [klasyczna, reguly] = typeof galaz === 'string' ? await Promise.all([gh(projekt, `/branches/${galaz}`), gh(projekt, `/rules/branches/${galaz}`)]) : [null, null]
  const nazwa = `ochrona ${typeof galaz === 'string' ? galaz : 'main'}`
  if (!klasyczna) return niesprawdzona(nazwa, BEZ_GH)
  const wymagane = klasyczna.protection?.required_status_checks
  const jest = Boolean(wymagane?.contexts?.length || wymagane?.checks?.length)
    || (Array.isArray(reguly) && reguly.some((r) => r?.type === 'required_status_checks'))
  // Bez odpowiedzi o regulach nie wiemy, czy ich nie ma, czy plan GitHuba ich nie daje prywatnemu repo.
  if (!jest && !reguly) return niesprawdzona(nazwa, BEZ_GH)
  return { nazwa, stan: jest ? 'jest' : 'brak', szczegol: `na ${galaz} można scalić PR z czerwonym CI`, naprawa: `ustaw wymagany zielony check, kroki: ${INSTRUKCJA_CI} („Ochrona gałęzi”)`, klucz: 'kontrolaOchronyGalezi' }
}

/**
 * Mediana czasu udanych przebiegow PR-a najdluzszego workflowu: PR czeka na ostatni z nich.
 * @param {{ path: string, run_started_at: string, updated_at: string }[]} przebiegi od najnowszego
 * @returns {{ plik: string, minuty: number } | null}
 */
export function typowyCzas(przebiegi) {
  const pliki = [...new Set(przebiegi.map((p) => p.path))].map((plik) => ({ plik, p: przebiegi.filter((x) => x.path === plik) }))
  const mediany = pliki.filter(({ p }) => p.length >= MIN_PRZEBIEGOW).map(({ plik, p }) => {
    const minuty = p.slice(0, PRZEBIEGOW_CI).map((x) => (Date.parse(x.updated_at) - Date.parse(x.run_started_at)) / 60_000).sort((a, b) => a - b)
    return { plik, minuty: minuty[Math.floor(minuty.length / 2)] }
  })
  return mediany.sort((a, b) => b.minuty - a.minuty)[0] ?? null
}

/** @param {string} projekt @returns {Promise<Kontrola | null>} */
async function kontrolaCzasuCi(projekt) {
  if (!plikiCi(projekt)) return null
  const przebiegi = (await gh(projekt, '/actions/runs?event=pull_request&status=success&per_page=100'))?.workflow_runs
  // Usuniety workflow zostaje w historii GitHuba, ale zaden PR juz na niego nie czeka.
  const czas = Array.isArray(przebiegi) ? typowyCzas(przebiegi.filter((p) => existsSync(join(projekt, String(p.path))))) : null
  if (!czas) return niesprawdzona('czas CI', Array.isArray(przebiegi) ? 'za mało przebiegów' : BEZ_GH)
  const [minuty, sekundy] = [Math.floor(czas.minuty), Math.floor((czas.minuty % 1) * 60)]
  return {
    nazwa: 'czas CI',
    stan: czas.minuty > LIMIT_CI_MINUT ? 'brak' : 'jest',
    szczegol: `PR czeka na CI typowo ${minuty} min ${sekundy} s, cel to ${LIMIT_CI_MINUT} min (${czas.plik})`,
    naprawa: `najdłuższy job skróć wg ${INSTRUKCJA_CI} („Czas i koszt”)`,
  }
}

/** @param {(Kontrola | null)[]} lista @returns {Wiersz[]} */
export function wierszeKontroli(lista) {
  const kontrole = lista.filter((k) => k !== null)
  const dzialaja = kontrole.filter((k) => k.stan === 'jest').map((k) => k.nazwa).join(', ')
  const niesprawdzone = kontrole.filter((k) => k.stan === 'niesprawdzone').map((k) => `${k.nazwa} (${k.szczegol})`).join(', ')
  const braki = kontrole.filter((k) => k.stan === 'brak')
  /** @type {Wiersz[]} */
  const wiersze = braki.map((k) => [`brak kontroli: ${k.nazwa}`, 'UWAGA', k.szczegol, k.naprawa])
  const zbiorczy = [dzialaja && `działają: ${dzialaja}`, niesprawdzone && `nie sprawdzono: ${niesprawdzone}`].filter(Boolean).join('; ')
  if (zbiorczy) wiersze.push(['kontrole jakości', dzialaja ? 'OK' : 'nie dotyczy', zbiorczy, '—'])
  return wiersze
}

/** @param {string} projekt @returns {Promise<Wiersz[]>} */
export async function brakujaceKontrole(projekt) {
  const [ochrona, czas] = await Promise.all([kontrolaOchrony(projekt), kontrolaCzasuCi(projekt)])
  return wierszeKontroli([kontrolaMartwegoKodu(projekt), kontrolaRozmiaru(projekt), kontrolaMigracji(projekt), kontrolaSilyTestow(projekt), kontrolaTestowCi(projekt), ochrona, czas])
}

/**
 * Brak, o ktory pytamy operatora. Odmowa zapisana w pliku ustawien projektu obowiazuje w /sync-template i w /dev-plan.
 * @param {string} projekt @param {Kontrola | null} kontrola
 * @returns {boolean}
 */
export function doZaproponowania(projekt, kontrola) {
  return kontrola?.stan === 'brak' && Boolean(kontrola.klucz) && ustawieniaProjektu(projekt).dane[kontrola.klucz ?? ''] !== 'nie'
}

/** @param {string} projekt @returns {Promise<string[][]>} */
async function propozycje(projekt) {
  const lista = [kontrolaMartwegoKodu(projekt), kontrolaRozmiaru(projekt), kontrolaMigracji(projekt), kontrolaSilyTestow(projekt), kontrolaTestowCi(projekt), await kontrolaOchrony(projekt)]
  return lista.flatMap((k) => (k && doZaproponowania(projekt, k) ? [[k.nazwa, k.szczegol, k.naprawa, k.klucz ?? '']] : []))
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [projekt, tryb] = process.argv.slice(2)
  if (!projekt || (tryb && tryb !== '--propozycje')) {
    process.stderr.write('Użycie: node brakujace-kontrole.mjs <katalog-projektu> [--propozycje]\n')
    process.exit(2)
  }
  const wiersze = tryb ? await propozycje(projekt) : await brakujaceKontrole(projekt)
  if (wiersze.length) process.stdout.write(`${wiersze.map((w) => w.join('\t')).join('\n')}\n`)
}
