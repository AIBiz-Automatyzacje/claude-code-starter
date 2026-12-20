// Rownolegle etapy (punkt 10, krok 1): kopie repo (git worktree) dla autopilotow w `.claude/worktrees/<zadanie>`,
// ich stan i sprzatanie. Instalacje zaleznosci i start autopilota robi skill /dev-koordynator: to dlugie komendy sesji.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import { PROFIL } from '../stack/profil.mjs'
import { ustawieniaProjektu } from '../stack/ustawienia-projektu.mjs'
import { zUkosnikami } from '../system/platforma.mjs'
import { galazIstnieje, git, listaKopii } from './git.mjs'

export const KATALOG_KOPII = '.claude/worktrees'
/** Krok 1: dwa autopiloty naraz (limit konta i jedna baza e2e na laptopie). Wiecej w projekt.json nie podnosi limitu. */
export const MAKS_KROKU_1 = 2
/** Pliki, do ktorych oba zadania tylko dopisuja: przy dociagnieciu main git laczy dopiski obu stron (sterownik union). */
export const PLIKI_UNION = ['docs/operator/odlozone.md', '.claude/skills/weryfikacja/mapa-funkcji.md']
const PLIK_E2E = '.env.e2e'

/**
 * @param {string} projekt
 * @returns {{ maks: number, styki: string[], uwagi: string[] }} ustawienia `rownolegle` z .claude/projekt.json
 */
export function ustawieniaRownoleglych(projekt) {
  const { dane, blad } = ustawieniaProjektu(projekt)
  const r = /** @type {{ maks?: unknown, styki?: unknown }} */ (typeof dane.rownolegle === 'object' && dane.rownolegle !== null ? dane.rownolegle : {})
  const uwagi = blad ? [blad] : []
  let maks = MAKS_KROKU_1
  if (typeof r.maks === 'number' && Number.isInteger(r.maks) && r.maks >= 1) maks = Math.min(r.maks, MAKS_KROKU_1)
  if (typeof r.maks === 'number' && r.maks > MAKS_KROKU_1) uwagi.push(`rownolegle.maks = ${r.maks}: w kroku 1 najwyżej ${MAKS_KROKU_1}`)
  const styki = Array.isArray(r.styki) ? r.styki.filter((s) => typeof s === 'string') : []
  return { maks, styki, uwagi }
}

/** @param {string} projekt @returns {boolean} projekt ma CI z szablonu (punkt 2) */
export const maCi = (projekt) => existsSync(join(projekt, '.github/workflows/ci.yml'))

/** @param {string} projekt @param {string} sciezka @returns {boolean} kopia lezy w katalogu kopii projektu */
function wKatalogu(projekt, sciezka) {
  const r = zUkosnikami(relative(resolve(projekt, KATALOG_KOPII), resolve(sciezka)))
  return Boolean(r) && !r.startsWith('..') && !isAbsolute(r)
}

/** Galaz, na ktora /dev-pr przelacza kopie po merge'u (compound i CLAUDE.md z pushem na glowna). */
export const PREFIKS_PO_MERGE = 'po-merge/'

/**
 * @param {string} projekt
 * @returns {{ sciezka: string, galaz: string | null, zadanie: string | null, poMerge: boolean }[]} kopie autopilotow
 */
export function kopieZadan(projekt) {
  return listaKopii(projekt).filter((k) => wKatalogu(projekt, k.sciezka)).map((k) => {
    const poMerge = Boolean(k.galaz?.startsWith(PREFIKS_PO_MERGE))
    const zadanie = k.galaz?.startsWith('feature/') ? k.galaz.slice('feature/'.length) : poMerge ? (k.galaz ?? '').slice(PREFIKS_PO_MERGE.length) : null
    return { ...k, zadanie, poMerge }
  })
}

/**
 * Dopisuje brakujace linie do pliku w katalogu wspolnym gita (`info/exclude`, `info/attributes`): ustawienia lokalne,
 * bez commita w repo projektu, wspolne dla glownego katalogu i kopii.
 * @param {string} projekt @param {string} plik sciezka wzgledem katalogu wspolnego @param {string[]} linie
 * @returns {string[]} dopisane linie
 */
function dopiszLokalnie(projekt, plik, linie) {
  const wspolny = git(projekt, ['rev-parse', '--git-common-dir']).wyjscie
  const sciezka = join(isAbsolute(wspolny) ? wspolny : join(projekt, wspolny), plik)
  const obecne = existsSync(sciezka) ? readFileSync(sciezka, 'utf8') : ''
  const brakujace = linie.filter((l) => !obecne.split('\n').includes(l))
  if (!brakujace.length) return []
  mkdirSync(dirname(sciezka), { recursive: true })
  writeFileSync(sciezka, `${obecne}${obecne && !obecne.endsWith('\n') ? '\n' : ''}${brakujace.join('\n')}\n`)
  return brakujace
}

/** @param {boolean} pelne @returns {string[]} pliki env kopiowane do kopii (pelne miejsce = takze baza i serwer e2e) */
export function plikiEnv(pelne) {
  return [...PROFIL.env.plikiDev, ...(pelne ? [PLIK_E2E, PROFIL.env.plikE2eLokalny].filter((p) => typeof p === 'string') : [])]
}

/**
 * Kopia repo dla autopilota zadania. Bez `zapisz` tylko plan krokow i odmowy.
 * @param {string} projekt
 * @param {string} zadanie
 * @param {{ pelne: boolean, zapisz: boolean }} opcje pelne = zadanie z migracjami albo [E2E] (baza i serwer e2e)
 * @returns {{ ok: boolean, kopia: string, powod?: string, naprawa?: string, istniala?: boolean, env?: string[], lokalne?: string[] }}
 */
export function przygotujKopie(projekt, zadanie, opcje) {
  const galaz = `feature/${zadanie}`
  const kopia = zUkosnikami(join(KATALOG_KOPII, zadanie))
  if (!galazIstnieje(projekt, galaz)) return { ok: false, kopia, powod: `nie ma gałęzi ${galaz}`, naprawa: 'Najpierw /dev-plan tego zadania.' }
  const kopie = listaKopii(projekt)
  const zajeta = kopie.find((k) => k.galaz === galaz)
  if (zajeta && !wKatalogu(projekt, zajeta.sciezka)) {
    return { ok: false, kopia, powod: `gałąź ${galaz} jest otwarta w ${zajeta.sciezka}`, naprawa: `W tamtym katalogu przełącz się na główną (\`git switch main\`), potem ponów.` }
  }
  if (zajeta) return { ok: true, kopia, istniala: true, env: [], lokalne: [] }
  const { maks } = ustawieniaRownoleglych(projekt)
  const aktywne = kopieZadan(projekt).length
  if (aktywne >= maks) return { ok: false, kopia, powod: `działa już ${aktywne} kopii autopilotów (limit ${maks})`, naprawa: 'Poczekaj na merge jednego zadania i `sprzataj`.' }
  if (opcje.pelne && kopieZadan(projekt).some((k) => existsSync(join(k.sciezka, PLIK_E2E)))) {
    return { ok: false, kopia, powod: 'inna kopia ma już bazę i serwer e2e (pełne miejsce)', naprawa: 'W kroku 1 pełne miejsce ma jedno zadanie naraz.' }
  }
  const env = plikiEnv(opcje.pelne).filter((p) => existsSync(join(projekt, p)))
  if (!opcje.zapisz) return { ok: true, kopia, istniala: false, env, lokalne: [] }
  const dodanie = git(projekt, ['worktree', 'add', kopia, galaz])
  if (dodanie.kod !== 0) return { ok: false, kopia, powod: `git worktree add: ${dodanie.blad}`, naprawa: 'Sprawdź `git worktree list` i stan gałęzi.' }
  for (const p of env) {
    mkdirSync(dirname(join(projekt, kopia, p)), { recursive: true })
    copyFileSync(join(projekt, p), join(projekt, kopia, p))
  }
  const lokalne = [
    ...dopiszLokalnie(projekt, 'info/exclude', [`/${KATALOG_KOPII}/`]),
    ...dopiszLokalnie(projekt, 'info/attributes', PLIKI_UNION.map((p) => `${p} merge=union`)),
  ]
  return { ok: true, kopia, istniala: false, env, lokalne }
}

/**
 * Usuwa kopie zadania. Kopia z niezacommitowanymi zmianami albo commitami bez zdalnej galezi zostaje.
 * Czy PR jest scalony, sprawdza skill (gh); skrypt pilnuje, zeby nie zginela praca.
 * @param {string} projekt
 * @param {string} zadanie
 * @param {boolean} zapisz
 * @returns {{ ok: boolean, kopia: string | null, powod?: string, usunieta?: boolean }}
 */
export function sprzatnijKopie(projekt, zadanie, zapisz) {
  const k = kopieZadan(projekt).find((x) => x.zadanie === zadanie)
  if (!k) return { ok: false, kopia: null, powod: `nie ma kopii zadania ${zadanie}` }
  const zmiany = git(k.sciezka, ['status', '--porcelain', '--untracked-files=all']).wyjscie
  if (zmiany) return { ok: false, kopia: k.sciezka, powod: `kopia ma niezacommitowane zmiany (${zmiany.split('\n').length})` }
  const niewypchniete = git(k.sciezka, ['rev-list', '--count', 'HEAD', '--not', '--remotes'])
  if (niewypchniete.kod !== 0 || niewypchniete.wyjscie !== '0') return { ok: false, kopia: k.sciezka, powod: `kopia ma commity, których nie ma na żadnej zdalnej gałęzi (${niewypchniete.wyjscie || '?'})` }
  if (!zapisz) return { ok: true, kopia: k.sciezka, usunieta: false }
  // --force: pliki env skopiowane przy starcie sa ignorowane przez gita, a bez flagi worktree remove odmawia przy nich.
  const w = git(projekt, ['worktree', 'remove', '--force', k.sciezka])
  return w.kod === 0 ? { ok: true, kopia: k.sciezka, usunieta: true } : { ok: false, kopia: k.sciezka, powod: `git worktree remove: ${w.blad}` }
}
