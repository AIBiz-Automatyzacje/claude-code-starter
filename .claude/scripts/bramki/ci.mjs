#!/usr/bin/env node
// Zakres kontroli w CI projektu (wzor .claude/templates/ci/ci.yml): co ma pobiec dla tej zmiany i w ilu czesciach.
// Skad to: w Vibersi typy, lint, testy i build szly jedno po drugim i PR czekal typowo 12 min 19 s, z tego 9 min na same testy.
// 10 z 26 przebiegow na main to byla sama dokumentacja, a po merge'u biegla druga pelna kontrola tego samego kodu.
//
// Uzycie (w GitHub Actions, z korzenia projektu):
//   node .claude/scripts/bramki/ci.mjs zakres   wynik do GITHUB_OUTPUT: pm, cache, drzewo, tryb, testy (true/false), czesci (JSON)
//   node .claude/scripts/bramki/ci.mjs testy    uruchamia skrypt `test` z argumentami czesci (PM, ARGUMENTY = tablica JSON)
//
// Tryby:
//   pelny      — typecheck, lint, build, testy i (na PR-ze) bramki.
//   dokumenty  — zmiana dotyka samej dokumentacji albo maszynerii szablonu (.claude/), a kod sprzed niej ma zielona kontrole: biegna tylko
//                testy, ktore czytaja te pliki. Osobnego trybu dla .claude/ nie ma celowo: ci.yml projektu moze odrzucac nieznany tryb.
//   zielone    — push na main z dokladnie tym samym drzewem plikow, ktore przeszlo kontrole w PR-ze: nic sie nie powtarza.
// Zielona kontrola = artefakt `zielone-<drzewo>` z joba `sprawdzenie`; drzewo to skrot gita calej tresci repo, wiec jeden inny
// bajt daje inna nazwe. Kazda watpliwosc (blad API, brak historii, nieznany runner) = tryb pelny.

import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'

import { git } from './diff.mjs'

// Jedna czesc testow na tyle plikow; Vibersi (ok. 300 plikow) dostaje 4 czesci, maly projekt jedna.
export const PLIKOW_NA_CZESC = 75
const MAKS_CZESCI = 4
const LIMIT_API_MS = 15_000
const MAKS_PLIK_KODU = 1024 * 1024
const PLIK_AKCEPTACJI = '.claude/akceptacja.json'

const LOCKFILE = /** @type {const} */ ([['pnpm-lock.yaml', 'pnpm'], ['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['yarn.lock', 'yarn'], ['package-lock.json', 'npm']])
const PLIK_TESTU = /\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)__tests__\/.*\.[cm]?[jt]sx?$/
const PLIK_KODU = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|sh)$/
// W docs/ bywa tez kod (strona dokumentacji w monorepo): taki plik to zwykla zmiana kodu.
const KOD_W_DOCS = /\.(?:[cm]?[jt]sx?|mdx|vue|svelte|astro|css|scss|py|sh|sql|ya?ml|toml|lock)$|(?:^|\/)package(?:-lock)?\.json$/
const LITERAL = /(['"`])([^'"`\n]*)\1/g
// Skrypt `test` z jednym runnerem: tylko takiemu da sie dopisac argumenty na koncu.
const PROSTY_RUNNER = /^(?:\w+=\S+\s+)*(?:npx\s+|pnpm\s+exec\s+)?(vitest|jest)(?=\s|$)[^&|;]*$/
// Prog pokrycia liczony na jednej czesci testow zawsze by nie wystarczyl, wiec takiego zestawu nie dzielimy.
const POKRYCIE_W_CONFIGU = /collectCoverage["']?\s*:\s*true|coverage["']?\s*:\s*\{[^}]*\benabled["']?\s*:\s*true/
const CONFIG_RUNNERA = /^(?:vitest|vite|jest)\.config\.(?:[cm]?[jt]s|json)$/

// Sciezka do pliku albo katalogu w .claude/. Samo `.claude/**` z listy wykluczen lintera albo runnera niczego nie wskazuje, wiec nie pasuje;
// `.claude/${x}` wskazuje cokolwiek.
const SCIEZKA_MASZYNERII = /(?<![\w.-])\.claude\/(?:[\w.-][\w./-]*|(?=\$\{))/g
// Katalog podany osobnym napisem, np. join(KORZEN, '.claude', 'scripts'). W pliku konfiguracji to zwykle wykluczenie.
const KATALOG_MASZYNERII = /(['"`])\.claude\1/
const PLIK_KONFIGURACJI = /(?:\.config\.[cm]?[jt]s|\.json)$/
const KOMENTARZ = /^\s*(?:\/\/|\/?\*|#|\{\/\*)/
const IMPORT_WZGLEDNY = /\b(?:from|import|require|new\s+URL)\s*\(?\s*(['"])(\.{1,2}\/[^'"\n]+)\1/g
// Config bota recenzji: przychodzi zwykle z synchronizacja szablonu, a nie czyta go ani aplikacja, ani zadna kontrola.
const CONFIG_BOTA = '.coderabbit.yaml'

/** @typedef {{ nazwa: string, argumenty: string[] }} Czesc */
/** @typedef {{ tryb: 'pelny' | 'dokumenty' | 'zielone', powod: string, czesci: Czesc[] }} Zakres */

/** @param {string} plik @returns {boolean} dokumentacja: plik .md w korzeniu albo plik w docs/, ktory nie jest kodem */
export function dokument(plik) {
  if (plik.startsWith('docs/')) return !KOD_W_DOCS.test(plik)
  return /^[^/]+\.md$/i.test(plik)
}

/**
 * Czy kod wskazuje ktorys ze zmienionych dokumentow sciezka w napisie: dokladnie ten plik, katalog nad nim albo samo `docs`.
 * Dokument czytany przez aplikacje (np. regulamin) jest jej czescia, wiec jego zmiana wymaga pelnej kontroli.
 * @param {string} tresc @param {string[]} dokumenty @returns {boolean}
 */
export function wskazujeDokument(tresc, dokumenty) {
  for (const [, , caly] of tresc.matchAll(LITERAL)) {
    // Import z parametrem (`regulamin.md?raw`) wskazuje ten sam plik.
    const napis = caly.replace(/[?#].*$/, '')
    if (napis === 'docs') return true
    const start = /(?:^|\/)docs\//.exec(napis)
    // Reszta sciezki od pierwszego znaku wzorca albo wstawki jest nieznana: liczy sie katalog przed nia.
    const sciezka = start ? napis.slice(start.index).replace(/^\//, '').replace(/[^/]*(?:[*{]|\$\{).*$/, '').replace(/\/+$/, '') : null
    if (dokumenty.some((d) => (sciezka !== null ? d === sciezka || d.startsWith(`${sciezka}/`) : !d.includes('/') && basename(napis) === d))) return true
  }
  return false
}

/**
 * Maszyneria szablonu: sync zmienia dziesiatki plikow w .claude/, a aplikacja ich nie buduje ani nie testuje (vibersi PR #69 i #70: 4 czesci
 * testow dla samego .claude/ i dla samego .coderabbit.yaml). Lista zatwierdzonych testow akceptacyjnych to juz ustawienie kontroli projektu.
 * @param {string} plik @returns {boolean}
 */
export function maszyneria(plik) {
  return plik === CONFIG_BOTA || (plik.startsWith('.claude/') && plik !== PLIK_AKCEPTACJI)
}

/**
 * Pliki .claude/, na ktorych polega projekt: wskazane sciezka poza komentarzem i wszystko, co same importuja.
 * @param {string[]} pliki kod projektu, package.json i tsconfig.json
 * @param {(plik: string) => string} czytaj
 * @returns {Set<string>} pliki i katalogi; `.claude` = cokolwiek w tym katalogu
 */
export function uzywanaMaszyneria(pliki, czytaj) {
  /** @type {Set<string>} */
  const uzywane = new Set()
  const kolejka = pliki.flatMap((p) => czytaj(p).split('\n').filter((l) => l.includes('.claude') && !KOMENTARZ.test(l)).flatMap((l) => [
    ...(l.match(SCIEZKA_MASZYNERII) ?? []),
    ...(KATALOG_MASZYNERII.test(l) && !PLIK_KONFIGURACJI.test(p) ? ['.claude'] : []),
  ]))
  for (let s = kolejka.pop(); s !== undefined; s = kolejka.pop()) {
    const sciezka = posix.normalize(s).replace(/\/+$/, '')
    if (uzywane.has(sciezka)) continue
    uzywane.add(sciezka)
    for (const [, , wzgledna] of czytaj(sciezka).matchAll(IMPORT_WZGLEDNY)) kolejka.push(posix.join(posix.dirname(sciezka), wzgledna))
  }
  return uzywane
}

/**
 * Powod pelnej kontroli mimo zmiany samych plikow szablonu albo null.
 * @param {string} projekt @param {string[]} kod @param {string[]} szablon zmienione pliki szablonu
 * @returns {string | null}
 */
function szablonWUzyciu(projekt, kod, szablon) {
  const pliki = git(projekt, ['ls-files', '-z']).split('\0')
  const ustawienia = pliki.filter((p) => !p.startsWith('.claude/') && /(?:^|\/)(?:package|tsconfig[\w.-]*)\.json$/.test(p))
  const skrypty = ustawienia.map((p) => tresc(projekt, p)).join('\n')
  // Skrypt powloki albo Pythona liczy sie tylko wtedy, gdy wola go package.json: pozostale to narzedzia uruchamiane recznie (vibersi:
  // e2e/poczta-e2e.sh wlaczal pelna kontrole przy kazdej zmianie bramek).
  const uruchamiane = kod.filter((p) => !/\.(?:py|sh)$/.test(p) || skrypty.includes(p))
  const uzywane = [...uzywanaMaszyneria([...ustawienia, ...uruchamiane], (s) => tresc(projekt, s))]
  // `${u}.`: import bez rozszerzenia.
  const uzyty = szablon.find((z) => uzywane.some((u) => z === u || z.startsWith(`${u}/`) || z.startsWith(`${u}.`)))
  if (uzyty) return `projekt używa zmienionego pliku szablonu ${uzyty}`
  // `eslint .` czyta tez katalogi z kropka, wiec bez wykluczenia nowy plik szablonu moze dac czerwony lint.
  const eslint = pliki.find((p) => /^eslint\.config\.[cm]?[jt]s$/.test(p))
  if (eslint && !`${tresc(projekt, eslint)}${skrypty}`.includes('.claude')) return `${eslint} nie wyklucza .claude/** z lintu`
  return null
}

/**
 * Runner, ktoremu mozna dopisac argumenty (vitest i jest maja te same --shard i --passWithNoTests).
 * @param {string} skrypt skrypt `test` z package.json
 * @returns {'vitest' | 'jest' | null}
 */
export function prostyRunner(skrypt) {
  const m = PROSTY_RUNNER.exec(skrypt.trim())
  return m ? /** @type {'vitest' | 'jest'} */ (m[1]) : null
}

/**
 * @param {{ runner: 'vitest' | 'jest' | null, pokrycie: boolean, plikowTestow: number }} o
 * @returns {Czesc[]}
 */
export function podzielTesty({ runner, pokrycie, plikowTestow }) {
  const ile = runner && !pokrycie ? Math.min(MAKS_CZESCI, Math.max(1, Math.ceil(plikowTestow / PLIKOW_NA_CZESC))) : 1
  if (ile === 1) return [{ nazwa: 'wszystkie', argumenty: [] }]
  return Array.from({ length: ile }, (_, i) => ({ nazwa: `${i + 1} z ${ile}`, argumenty: [`--shard=${i + 1}/${ile}`] }))
}

/** @param {string} projekt @param {string} plik @returns {string} tresc; pusta dla pliku usunietego, katalogu i pliku nad limitem */
function tresc(projekt, plik) {
  const pelny = join(projekt, plik)
  if (!existsSync(pelny)) return ''
  const s = statSync(pelny)
  return s.isFile() && s.size <= MAKS_PLIK_KODU ? readFileSync(pelny, 'utf8') : ''
}

/** @param {string} projekt @returns {{ skrypt: string | null, runner: 'vitest' | 'jest' | null, pokrycie: boolean, testy: string[], kod: string[] }} */
function opisProjektu(projekt) {
  const skrypt = JSON.parse(readFileSync(join(projekt, 'package.json'), 'utf8')).scripts?.test
  const pliki = git(projekt, ['ls-files', '-z']).split('\0').filter((p) => p && !p.startsWith('.claude/'))
  const testy = pliki.filter((p) => PLIK_TESTU.test(p))
  // Skrypt pomocniczy w docs/ (np. z przegladu) nie jest czescia aplikacji; strona dokumentacji z wlasnym package.json juz tak.
  const stronaDocs = pliki.some((p) => /^docs\/(?:.*\/)?package\.json$/.test(p))
  const configi = ['package.json', ...pliki.filter((p) => CONFIG_RUNNERA.test(p))]
  return {
    skrypt: typeof skrypt === 'string' ? skrypt : null,
    runner: typeof skrypt === 'string' ? prostyRunner(skrypt) : null,
    pokrycie: /coverage/.test(skrypt ?? '') || configi.some((p) => POKRYCIE_W_CONFIGU.test(tresc(projekt, p))),
    testy,
    kod: pliki.filter((p) => PLIK_KODU.test(p) && !PLIK_TESTU.test(p) && (stronaDocs || !p.startsWith('docs/'))),
  }
}

/** @param {string} projekt @param {string} rewizja @returns {string | null} */
function drzewo(projekt, rewizja) {
  try {
    return git(projekt, ['rev-parse', '--verify', '--quiet', `${rewizja}^{tree}`]).trim() || null
  } catch {
    // Brak commitu w historii (nowa galaz, force-push): wolajacy przechodzi w tryb pelny.
    return null
  }
}

/**
 * @param {string} projekt
 * @param {{ zdarzenie: string, przed: string | null, zielone: (drzewo: string) => Promise<boolean> }} o
 *   przed = commit sprzed pusha; na PR-ze podstawa to pierwszy rodzic commitu scalenia, ktory GitHub daje do sprawdzenia
 * @returns {Promise<Zakres>}
 */
export async function ustalZakres(projekt, { zdarzenie, przed, zielone }) {
  const p = opisProjektu(projekt)
  const wszystkie = p.skrypt === null ? [] : podzielTesty({ runner: p.runner, pokrycie: p.pokrycie, plikowTestow: p.testy.length })
  /** @param {string} powod @returns {Zakres} */
  const pelny = (powod) => ({ tryb: 'pelny', powod, czesci: wszystkie })

  const teraz = drzewo(projekt, 'HEAD')
  // Tylko push: na PR-ze bramki licza zmiany wobec galezi docelowej, wiec sama tresc plikow nie wystarcza.
  if (zdarzenie === 'push' && teraz && await zielone(teraz)) {
    return { tryb: 'zielone', powod: 'dokładnie ten sam kod przeszedł już pełną kontrolę (zwykle w PR-ze)', czesci: [] }
  }

  const podstawa = zdarzenie === 'pull_request' ? 'HEAD^1' : przed
  const drzewoPodstawy = podstawa ? drzewo(projekt, podstawa) : null
  if (!drzewoPodstawy) return pelny('nie wiadomo, od czego liczyć zmianę')
  const zmienione = git(projekt, ['diff', '--name-only', '--no-renames', '-z', drzewoPodstawy, 'HEAD']).split('\0').filter(Boolean)
  const szablon = zmienione.filter(maszyneria)
  const dokumenty = zmienione.filter(dokument)
  const kod = zmienione.filter((z) => !dokument(z) && !maszyneria(z))
  if (!zmienione.length) return pelny('pusta zmiana')
  if (kod.length) return pelny(`zmieniony kod: ${kod.slice(0, 3).join(', ')}${kod.length > 3 ? ` i ${kod.length - 3} więcej` : ''}`)
  const akceptacja = tresc(projekt, PLIK_AKCEPTACJI)
  if (zmienione.some((z) => akceptacja.includes(`"${z}"`))) return pelny('zmieniony plan zatwierdzony z testami akceptacyjnymi')
  const czytajacy = dokumenty.length ? p.kod.find((k) => wskazujeDokument(tresc(projekt, k), dokumenty)) : undefined
  if (czytajacy) return pelny(`zmieniony dokument czyta ${czytajacy}`)
  const uzycie = szablon.length ? szablonWUzyciu(projekt, p.kod, szablon) : null
  if (uzycie) return pelny(uzycie)
  const opis = szablon.length ? (dokumenty.length ? 'same pliki szablonu i dokumentacja' : 'same pliki szablonu') : 'sama dokumentacja'
  // Bez tego sama dokumentacja dalaby zielony wynik na galezi, ktorej kod jest czerwony.
  if (!await zielone(drzewoPodstawy)) return pelny(`${opis}, ale kod sprzed tej zmiany nie ma zapisanej zielonej kontroli`)

  const nazwy = zmienione.filter((z) => !z.includes('/'))
  const testy = p.testy.filter((t) => {
    const s = tresc(projekt, t)
    return (dokumenty.length > 0 && /\bdocs\b/.test(s)) || (szablon.length > 0 && /\.claude\b/.test(s)) || nazwy.some((n) => s.includes(n))
  })
  if (!testy.length || p.skrypt === null) return { tryb: 'dokumenty', powod: `${opis}, żaden test tego nie czyta`, czesci: [] }
  if (!p.runner || p.pokrycie) return { tryb: 'dokumenty', powod: `${opis}, czytają to testy`, czesci: wszystkie }
  const argumenty = [...(p.runner === 'jest' ? ['--runTestsByPath'] : []), '--passWithNoTests', ...testy]
  return { tryb: 'dokumenty', powod: `${opis}, testów, które to czytają: ${testy.length}`, czesci: [{ nazwa: 'dokumenty', argumenty }] }
}

/**
 * Czy drzewo ma artefakt zielonej kontroli z tego repo (artefakt z forka sie nie liczy: jego workflow zmienia autor forka).
 * @param {NodeJS.ProcessEnv} env
 * @returns {(drzewo: string) => Promise<boolean>}
 */
export function zieloneWGitHubie(env) {
  return async (skrot) => {
    try {
      const o = await fetch(`${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/actions/artifacts?name=zielone-${skrot}`, {
        headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(LIMIT_API_MS),
      })
      if (!o.ok) throw new Error(`HTTP ${o.status}`)
      /** @type {{ artifacts: Array<{ expired: boolean, workflow_run?: { repository_id: number, head_repository_id: number } }> }} */
      const { artifacts } = JSON.parse(await o.text())
      return artifacts.some((a) => !a.expired && a.workflow_run !== undefined && a.workflow_run.repository_id === a.workflow_run.head_repository_id)
    } catch (e) {
      process.stdout.write(`::warning::Nie udało się sprawdzić wcześniejszych wyników (${e instanceof Error ? e.message : String(e)}): pełna kontrola\n`)
      return false
    }
  }
}

/** @param {string} projekt @returns {string | null} menedzer pakietow z pliku blokady */
export function menedzer(projekt) {
  return LOCKFILE.find(([plik]) => existsSync(join(projekt, plik)))?.[1] ?? null
}

/** @param {string} projekt @param {NodeJS.ProcessEnv} env @returns {Promise<number>} */
async function trybZakres(projekt, env) {
  const pm = menedzer(projekt)
  if (!pm) {
    process.stdout.write(`::error::Brak pliku blokady wersji (${LOCKFILE.map(([p]) => p).join(', ')})\n`)
    return 1
  }
  const z = await ustalZakres(projekt, { zdarzenie: env.GITHUB_EVENT_NAME ?? '', przed: env.PRZED || null, zielone: zieloneWGitHubie(env) })
  const wyjscia = {
    pm,
    // setup-node nie zna buna; pusta wartosc wylacza pamiec podreczna.
    cache: pm === 'bun' ? '' : pm,
    drzewo: drzewo(projekt, 'HEAD') ?? '',
    tryb: z.tryb,
    testy: String(z.czesci.length > 0),
    // Pusta macierz jest dla GitHuba bledem, wiec bez testow idzie jeden pusty wpis, a job pomija warunek `testy`.
    czesci: JSON.stringify(z.czesci.length ? z.czesci : [{ nazwa: 'brak', argumenty: [] }]),
  }
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, Object.entries(wyjscia).map(([k, v]) => `${k}=${v}\n`).join(''))
  const opis = `Zakres kontroli: ${z.tryb} (${z.powod}). Części testów: ${z.czesci.length}.`
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${opis}\n`)
  process.stdout.write(`${opis}\n${JSON.stringify(wyjscia, null, 1)}\n`)
  return 0
}

/** @param {string} projekt @param {NodeJS.ProcessEnv} env @returns {number} kod wyjscia testow */
function trybTesty(projekt, env) {
  const pm = env.PM ?? 'npm'
  /** @type {string[]} */
  const argumenty = JSON.parse(env.ARGUMENTY || '[]')
  // npm oddaje argumenty skryptowi dopiero po `--`; pnpm przekazalby samo `--` dalej, do runnera.
  const w = spawnSync(pm, ['run', 'test', ...(pm === 'npm' && argumenty.length ? ['--'] : []), ...argumenty], { cwd: projekt, stdio: 'inherit' })
  if (w.error) throw w.error
  return w.status ?? 1
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const tryb = process.argv[2]
  if (tryb === 'zakres') process.exitCode = await trybZakres(process.cwd(), process.env)
  else if (tryb === 'testy') process.exitCode = trybTesty(process.cwd(), process.env)
  else {
    process.stderr.write('Uzycie: ci.mjs zakres | testy\n')
    process.exitCode = 2
  }
}
