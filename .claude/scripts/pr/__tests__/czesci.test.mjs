// Czesci PR zadania (P20 S2) mierzone na commitach konca faz ze stanu autopilota, bez worktree.
// vibersi etap 3: archiwizacja dala 172 pliki do recenzji i rade „per katalog”; operator ucial recznie po fazie 3
// (909f669 = kontrola diffu naprawczego fazy 3) — PR #3 93 pliki, PR #4 121.
//
// Uruchomienie:  node --test .claude/scripts/pr/__tests__/czesci.test.mjs

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import test from 'node:test'

import { koniecFazy } from '../czesci.mjs'

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'czesci.mjs')
const Z = 'zadanie-x'

/**
 * Repo jak po autopilocie i archiwizacji: faza = commit execute + (opcjonalnie) poprawki + kontrola, baza fazy w stanie.
 * @param {{ pliki: number, kroki: string[] }[]} fazy kroki: 'feat' | 'poprawki' | 'kontrola' | 'stop' | 'reczna' (naprawa operatora po STOP)
 * @param {string} [czesciPlanu] tresc sekcji „## Części PR” planu technicznego
 * @param {{ poArchiwum?: number, stan?: (stan: { numer: number, baza: string | null }[]) => void }} [opcje] poArchiwum = pliki
 *   poprawek ze smoke'a po archiwum; stan = zmiana stanu przed zapisem
 * @returns {{ repo: string, git: (...a: string[]) => string, konce: string[] }}
 */
function repoZadania(fazy, czesciPlanu, opcje = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'czesci-pr-'))
  const git = (/** @type {string[]} */ ...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8' }).stdout.trim()
  const zapisz = (/** @type {string} */ s, /** @type {string} */ t) => {
    mkdirSync(dirname(join(repo, s)), { recursive: true })
    writeFileSync(join(repo, s), t)
  }
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@x.pl')
  git('config', 'user.name', 't')
  zapisz('.coderabbit.yaml', 'reviews:\n  path_filters:\n    - "!docs/**"\n')
  git('add', '-A')
  git('commit', '-qm', 'start')
  git('switch', '-qc', `feature/${Z}`)
  zapisz('docs/plans/plan.md', `# Plan\n\n${czesciPlanu ? `## Części PR\n\n${czesciPlanu}\n\n` : ''}## Implementation Units\n`)
  zapisz(`docs/active/${Z}/${Z}-plan.md`, `# Plan: ${Z}\n\nPlan techniczny: \`docs/plans/plan.md\`\n`)
  git('add', '-A')
  git('commit', '-qm', `docs: inicjalizacja planu dla ${Z}`)
  /** @type {{ numer: number, baza: string | null }[]} */
  const stan = []
  /** @type {string[]} */
  const konce = []
  fazy.forEach((f, i) => {
    const n = i + 1
    stan.push({ numer: n, baza: git('rev-parse', 'HEAD') })
    for (const krok of f.kroki) {
      if (krok === 'feat') for (let p = 0; p < f.pliki; p += 1) zapisz(`src/f${n}/p${p}.sql`, `-- ${p}\n`)
      else if (krok === 'reczna') zapisz(`src/f${n}/reczna.sql`, '-- naprawa\n')
      else zapisz(`docs/active/${Z}/review-faza-${n}.md`, `${krok}\n`)
      git('add', '-A')
      const temat = { feat: `feat(${Z}): faza ${n}`, poprawki: `fix(${Z}): poprawki po review fazy ${n}`, reczna: 'fix: reczna naprawa po STOP kontroli',
        kontrola: `fix(${Z}): kontrola diffu naprawczego fazy ${n}`, stop: `docs(${Z}): stan pipeline'u po STOP (faza ${n})` }[krok]
      git('commit', '-qm', temat ?? krok)
      // Nieostatnia faza konczy sie na bazie nastepnej (wszystko przed jej execute), ostatnia — na commicie pipeline'u.
      if (i < fazy.length - 1 || ['feat', 'poprawki', 'kontrola'].includes(krok)) konce[i] = git('rev-parse', 'HEAD')
    }
  })
  opcje.stan?.(stan)
  zapisz(`docs/active/${Z}/.autopilot-state.json`, JSON.stringify({ zadanie: Z, fazy: stan }))
  mkdirSync(join(repo, 'docs/completed'), { recursive: true })
  renameSync(join(repo, `docs/active/${Z}`), join(repo, `docs/completed/${Z}`))
  git('add', '-A')
  git('commit', '-qm', `docs(${Z}): archiwum`)
  if (opcje.poArchiwum) {
    for (let p = 0; p < opcje.poArchiwum; p += 1) zapisz(`src/smoke/p${p}.sql`, `-- ${p}\n`)
    git('add', '-A')
    git('commit', '-qm', `fix(${Z}): poprawki ze smoke'a operatora`)
  }
  return { repo, git, konce }
}

/** @param {string} repo @returns {{ kod: number | null, w: Record<string, any> }} */
function czesci(repo) {
  const r = spawnSync(process.execPath, [CLI, '--projekt', repo, '--zadanie', `docs/completed/${Z}`], { encoding: 'utf8' })
  return { kod: r.status, w: JSON.parse(r.stdout) }
}

const PELNA = ['feat', 'poprawki', 'kontrola']

test('bez sekcji w planie, ponad 150: ciecie na koncu fazy z najmniejsza najwieksza czescia; koniec fazy = kontrola, poprawki albo feat w zakresie fazy, nie STOP', () => {
  const { repo, git, konce } = repoZadania([
    { pliki: 60, kroki: PELNA }, { pliki: 40, kroki: ['feat', 'stop'] }, { pliki: 50, kroki: ['feat', 'poprawki'] }, { pliki: 60, kroki: ['feat'] },
  ])
  try {
    const { kod, w } = czesci(repo)
    assert.equal(kod, 0)
    assert.deepEqual(w.fazy.map((/** @type {{ koniec: string }} */ f) => f.koniec), konce)
    // Faza 2 bez fixa, z commitem STOP: koniec = baza fazy 3 (dokumenty STOP sa poza recenzja); faza 3 bez kontroli — poprawki.
    assert.equal(git('log', '-1', '--format=%s', konce[1]), `docs(${Z}): stan pipeline'u po STOP (faza 2)`)
    assert.match(git('log', '-1', '--format=%s', konce[2]), /poprawki po review fazy 3$/)
    assert.deepEqual([w.ok, w.zrodlo, w.plan, w.uwaga], [true, 'pomiar', null, null])
    // .coderabbit.yaml z galezi glownej w bazie — nie w diffie; docs/ odfiltrowane.
    assert.deepEqual(w.czesci.map((/** @type {{ fazy: string, doRecenzji: number }} */ c) => [c.fazy, c.doRecenzji]), [['1–2', 100], ['3–4', 110]])
    assert.deepEqual(w.ciecia, [konce[1]])
    assert.deepEqual([w.czesci[0].od, w.czesci[1].od, w.czesci[1].do], [git('rev-parse', 'main'), konce[1], git('rev-parse', 'HEAD')])
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('ciecie z sekcji planu, gdy kazda czesc < 150; czesc z planu >= 150 = ciecie z pomiaru z uwaga', () => {
  const fazy = [{ pliki: 60, kroki: PELNA }, { pliki: 40, kroki: PELNA }, { pliki: 30, kroki: PELNA }, { pliki: 60, kroki: PELNA }]
  const z = repoZadania(fazy, '| Część | Fazy |\n|---|---|\n| 1 | 1–3 |\n| 2 | 4 |')
  try {
    const { kod, w } = czesci(z.repo)
    assert.equal(kod, 0)
    assert.deepEqual([w.zrodlo, w.plan, w.ciecia, w.uwaga], ['plan', [3], [z.konce[2]], null])
    assert.deepEqual(w.czesci.map((/** @type {{ doRecenzji: number }} */ c) => c.doRecenzji), [130, 60])
  } finally {
    rmSync(z.repo, { recursive: true, force: true })
  }
  const zly = repoZadania(fazy.map((f, i) => (i === 1 ? { ...f, pliki: 70 } : f)), '| Część | Fazy |\n|---|---|\n| 1 | 1–3 |\n| 2 | 4 |')
  try {
    const { kod, w } = czesci(zly.repo)
    assert.equal(kod, 0)
    assert.deepEqual([w.zrodlo, w.ciecia], ['pomiar', [zly.konce[1]]])
    assert.equal(w.uwaga, 'cięcie z planu daje część >= 150: część 1 (fazy 1–3) 160 — inny punkt cięcia')
    assert.deepEqual(w.czesci.map((/** @type {{ doRecenzji: number }} */ c) => c.doRecenzji), [130, 90])
  } finally {
    rmSync(zly.repo, { recursive: true, force: true })
  }
})

test('do 150 jedna czesc; faza sama >= 150 = ok false, kod 1, uwaga o podziale w planowaniu; brak stanu = wyjatek', () => {
  const maly = repoZadania([{ pliki: 100, kroki: PELNA }, { pliki: 50, kroki: PELNA }])
  try {
    const { kod, w } = czesci(maly.repo)
    assert.deepEqual([kod, w.ok, w.zrodlo, w.czesci.length, w.czesci[0].doRecenzji, w.ciecia], [0, true, 'jedna', 1, 150, []])
  } finally {
    rmSync(maly.repo, { recursive: true, force: true })
  }
  const duzy = repoZadania([{ pliki: 160, kroki: PELNA }, { pliki: 10, kroki: PELNA }])
  try {
    const { kod, w } = czesci(duzy.repo)
    assert.equal(kod, 1)
    assert.equal(w.ok, false)
    assert.deepEqual(w.czesci.map((/** @type {{ doRecenzji: number }} */ c) => c.doRecenzji), [160, 10])
    assert.match(w.uwaga, /część 1 \(fazy 1\) 160 — faza powyżej limitu bota, dziel zadanie w planowaniu$/)
    rmSync(join(duzy.repo, `docs/completed/${Z}/.autopilot-state.json`))
    const bez = czesci(duzy.repo)
    assert.equal(bez.kod, 3)
    assert.match(bez.w.wyjatek, /^brak docs\/completed\/zadanie-x\/\.autopilot-state\.json/)
  } finally {
    rmSync(duzy.repo, { recursive: true, force: true })
  }
})

test('koniec fazy: kontrola przed poprawkami przed execute; docs i commity innej fazy nie koncza fazy', () => {
  const c = (/** @type {string} */ sha, /** @type {string} */ temat) => ({ sha, temat })
  const zakres = [c('a', `feat(${Z}): x (faza 2)`), c('b', `fix(${Z}): kontrola diffu naprawczego fazy 2`), c('c', `fix(${Z}): poprawki po review fazy 2`), c('d', `docs(${Z}): stan pipeline'u po STOP (faza 2)`)]
  assert.equal(koniecFazy(zakres, Z, 2), 'b')
  assert.equal(koniecFazy(zakres.filter((x) => x.sha !== 'b'), Z, 2), 'c')
  assert.equal(koniecFazy([c('a', `feat(${Z}): x`), c('e', `refactor(${Z}): y`), c('d', `docs(${Z}): z`)], Z, 2), 'e')
  assert.equal(koniecFazy([c('b', `fix(${Z}): kontrola diffu naprawczego fazy 12`), c('a', `feat(${Z}): x`)], Z, 1), 'a')
  assert.equal(koniecFazy([c('a', 'feat(inne-zadanie): x'), c('d', `docs(${Z}): archiwum`)], Z, 1), null)
})

// Recenzja P20 S2: koniec fazy po temacie dawal ciecie przed reczna naprawa operatora (czesc 1 bez walidacji), a faza bez
// commita wywracala pomiar; czesci konczyly sie testami bez commitow po archiwum (vibersi: smoke 101 -> 121).
test('koniec fazy = baza nastepnej (z reczna naprawa po STOP); faza bez commitow i baza null = uwaga bez wyjatku; commity po archiwum w ostatniej czesci', () => {
  const z = repoZadania([{ pliki: 60, kroki: [...PELNA, 'reczna'] }, { pliki: 40, kroki: PELNA }, { pliki: 0, kroki: [] }, { pliki: 60, kroki: PELNA }],
    undefined, { poArchiwum: 15 })
  try {
    const { kod, w } = czesci(z.repo)
    assert.equal(kod, 0)
    assert.equal(z.git('log', '-1', '--format=%s', w.fazy[0].koniec), 'fix: reczna naprawa po STOP kontroli')
    assert.equal(w.fazy[2].koniec, w.fazy[1].koniec, 'faza 3 bez commitow konczy sie na koncu fazy 2')
    assert.deepEqual(w.czesci.map((/** @type {{ fazy: string, doRecenzji: number }} */ c) => [c.fazy, c.doRecenzji]), [['1–2', 101], ['3–4', 75]])
    assert.equal(w.uwaga, null)
  } finally {
    rmSync(z.repo, { recursive: true, force: true })
  }
  const bezBazy = repoZadania([{ pliki: 60, kroki: PELNA }, { pliki: 50, kroki: PELNA }, { pliki: 0, kroki: [] }, { pliki: 60, kroki: PELNA }],
    undefined, { stan: (s) => { s[1].baza = null; s[2].baza = null } })
  try {
    const { kod, w } = czesci(bezBazy.repo)
    assert.equal(kod, 0)
    assert.deepEqual(w.fazy.map((/** @type {{ koniec: string }} */ f) => f.koniec), [bezBazy.konce[0], bezBazy.konce[1], bezBazy.konce[1], bezBazy.konce[3]])
    // Faza 3 bez bazy, ale z baza fazy 4 = koniec fazy 2 (pusta faza bez uwagi).
    assert.equal(w.uwaga, 'faza 1: koniec z tematu commita (brak bazy fazy 2 w historii); faza 2: koniec z tematu commita (brak bazy fazy 3 w historii)')
  } finally {
    rmSync(bezBazy.repo, { recursive: true, force: true })
  }
})

test('ostatnia faza bez commita fazy = koniec poprzedniej z uwaga', () => {
  const z = repoZadania([{ pliki: 20, kroki: PELNA }, { pliki: 0, kroki: [] }])
  try {
    const { kod, w } = czesci(z.repo)
    assert.equal(kod, 0)
    assert.equal(w.fazy[1].koniec, z.konce[0])
    assert.equal(w.uwaga, `faza 2: bez commita fazy — koniec jak poprzedniej (${z.konce[0].slice(0, 12)})`)
  } finally {
    rmSync(z.repo, { recursive: true, force: true })
  }
})

test('sekcja planu przy calosci do 150 = jeden PR z uwaga; sekcja z bledem zapisu nie tnie (pomiar); granica: czesc z planu 150 odrzucona', () => {
  const maly = repoZadania([{ pliki: 30, kroki: PELNA }, { pliki: 30, kroki: PELNA }], '| Część | Fazy |\n|---|---|\n| 1 | 1 |\n| 2 | 2 |')
  try {
    const { w } = czesci(maly.repo)
    assert.deepEqual([w.zrodlo, w.czesci.length, w.uwaga], ['jedna', 1, 'plan przewidywał części, a całość ma 60 plików do recenzji — jeden PR'])
  } finally {
    rmSync(maly.repo, { recursive: true, force: true })
  }
  const fazy = [{ pliki: 60, kroki: PELNA }, { pliki: 40, kroki: PELNA }, { pliki: 50, kroki: PELNA }, { pliki: 60, kroki: PELNA }]
  const zly = repoZadania(fazy, '| Część | Fazy |\n|---|---|\n| 1 | 1 |\n| 2 | druga połowa |')
  try {
    const { w } = czesci(zly.repo)
    assert.deepEqual([w.zrodlo, w.plan, w.czesci.map((/** @type {{ doRecenzji: number }} */ c) => c.doRecenzji)], ['pomiar', null, [100, 110]])
  } finally {
    rmSync(zly.repo, { recursive: true, force: true })
  }
  const granica = repoZadania(fazy, '| Część | Fazy |\n|---|---|\n| 1 | 1–3 |\n| 2 | 4 |')
  try {
    const { w } = czesci(granica.repo)
    assert.deepEqual([w.zrodlo, w.uwaga], ['pomiar', 'cięcie z planu daje część >= 150: część 1 (fazy 1–3) 150 — inny punkt cięcia'])
  } finally {
    rmSync(granica.repo, { recursive: true, force: true })
  }
})

// Punkt 39 (CodeRabbit opcjonalny): prog 150 to limit recenzji bota. Projekt z wyborem „bez bota” w .claude/projekt.json nie tnie
// PR z powodu rozmiaru; czesci zostaja tylko wtedy, gdy wyznaczyl je plan.
test('projekt bez bota recenzji: ponad 150 = jeden PR bez uwagi; sekcja planu tnie takze przy czesci >= 150', () => {
  const duze = [{ pliki: 60, kroki: PELNA }, { pliki: 40, kroki: ['feat'] }, { pliki: 50, kroki: ['feat'] }, { pliki: 60, kroki: ['feat'] }]
  const bezBota = (/** @type {string} */ repo) => {
    mkdirSync(join(repo, '.claude'), { recursive: true })
    writeFileSync(join(repo, '.claude/projekt.json'), '{ "recenzjaPr": "bez-bota" }\n')
  }
  const jeden = repoZadania(duze)
  try {
    assert.equal(czesci(jeden.repo).w.zrodlo, 'pomiar', 'z botem: ciecie z pomiaru')
    bezBota(jeden.repo)
    const { kod, w } = czesci(jeden.repo)
    assert.deepEqual([kod, w.ok, w.zrodlo, w.bezBota, w.uwaga], [0, true, 'jedna', true, null])
    assert.deepEqual(w.czesci.map((/** @type {{ fazy: string, doRecenzji: number }} */ c) => [c.fazy, c.doRecenzji]), [['1–4', 210]])
  } finally {
    rmSync(jeden.repo, { recursive: true, force: true })
  }
  const zPlanu = repoZadania(duze, '| Część | Fazy |\n|---|---|\n| 1 | 1–3 |\n| 2 | 4 |')
  try {
    bezBota(zPlanu.repo)
    const { kod, w } = czesci(zPlanu.repo)
    assert.deepEqual([kod, w.ok, w.zrodlo, w.bezBota], [0, true, 'plan', true])
    assert.deepEqual(w.czesci.map((/** @type {{ fazy: string, doRecenzji: number }} */ c) => [c.fazy, c.doRecenzji]), [['1–3', 150], ['4', 60]])
  } finally {
    rmSync(zPlanu.repo, { recursive: true, force: true })
  }
})

/**
 * Fazy 1–2 scalone na GitHubie w trakcie zadania, lokalny main zostaje w tyle (dashboard E6, 27.12.2026).
 * @param {{ sposob: 'merge' | 'squash', czesciPlanu?: string, pliki?: number[] }} o
 */
function repoZeScalonaCzescia({ sposob, czesciPlanu, pliki = [30, 30, 70, 60, 70] }) {
  const z = repoZadania(pliki.map((n) => ({ pliki: n, kroki: PELNA })), czesciPlanu)
  const { repo, git } = z
  const zdalne = mkdtempSync(join(tmpdir(), 'czesci-origin-'))
  const staryMain = git('rev-parse', 'main')
  const galaz = git('rev-parse', 'HEAD')
  git('init', '-q', '--bare', zdalne)
  git('remote', 'add', 'origin', zdalne)
  // Praca kogos innego na glownej: 5 plikow, ktore nie moga trafic do zadnej czesci.
  git('switch', '-q', 'main')
  for (let p = 0; p < 5; p += 1) writeFileSync(join(repo, `inne-${p}.sql`), 'x\n')
  git('add', '-A')
  git('commit', '-qm', 'inna praca')
  if (sposob === 'merge') git('merge', '-q', '--no-ff', '-m', 'PR fazy 1–2', z.konce[1])
  else {
    git('merge', '-q', '--squash', z.konce[1])
    git('commit', '-qm', 'PR fazy 1–2 (squash)')
  }
  git('push', '-q', 'origin', 'main')
  const zdalnyMain = git('rev-parse', 'main')
  // Operator wciagnal nowa glowna na galaz zadania przed faza 3: fazy 3–5 leza na commicie, ktory ja zawiera.
  git('switch', '-q', '--detach', z.konce[1])
  git('merge', '-q', '--no-ff', '-m', 'main na galezi zadania', 'main')
  // Odhaczony bloker „PR scalony”: commit, ktory nakazuje STOP autopilota przed faza 3. Glowna go nie ma.
  mkdirSync(join(repo, 'docs/operator'), { recursive: true })
  writeFileSync(join(repo, 'docs/operator/przygotowanie.md'), '- [x] PR faz 1–2 scalony\n')
  git('add', '-A')
  git('commit', '-qm', 'docs: przygotowanie operatora przed faza 3')
  const przedFaza3 = git('rev-parse', 'HEAD')
  git('cherry-pick', `${z.konce[1]}..${galaz}`)
  const nowe = git('log', '--reverse', '--format=%H%x09%s', `${przedFaza3}..HEAD`).split('\n').map((l) => l.split('\t'))
  const koniec = (/** @type {number} */ n) => /** @type {string[]} */ (nowe.find(([, t]) => t === `fix(${Z}): kontrola diffu naprawczego fazy ${n}`))[0]
  const plikStanu = join(repo, `docs/completed/${Z}/.autopilot-state.json`)
  const stan = JSON.parse(readFileSync(plikStanu, 'utf8'))
  stan.fazy[2].baza = przedFaza3
  stan.fazy[3].baza = koniec(3)
  stan.fazy[4].baza = koniec(4)
  writeFileSync(plikStanu, JSON.stringify(stan))
  git('add', '-A')
  git('commit', '-qm', 'docs: stan')
  git('branch', '-qf', `feature/${Z}`)
  git('switch', '-q', `feature/${Z}`)
  // Lokalny main i pamiec origin/main sprzed scalenia: skrypt ma pobrac glowna sam.
  git('branch', '-qf', 'main', staryMain)
  git('update-ref', 'refs/remotes/origin/main', staryMain)
  return { ...z, zdalne, staryMain, zdalnyMain, przedFaza3, koniec3: koniec(3), koniec4: koniec(4), sprzatnij: () => { for (const k of [repo, zdalne]) rmSync(k, { recursive: true, force: true }) } }
}
/** @param {Record<string, any>} w */
const skrot = (w) => w.czesci.map((/** @type {{ czesc: number, fazy: string, doRecenzji: number, scalona: boolean }} */ c) => [c.czesc, c.fazy, c.doRecenzji, c.scalona])

for (const sposob of /** @type {const} */ (['merge', 'squash'])) {
  test(`dashboard E6: fazy 1–2 scalone na GitHubie (${sposob}), lokalny main stary — czesc 1 z 0 plikow, wysylka od czesci 2`, () => {
    const z = repoZeScalonaCzescia({ sposob, czesciPlanu: '| Część | Fazy |\n|---|---|\n| 1 | 1–2 |\n| 2 | 3–4 |\n| 3 | 5 |' })
    try {
      const { kod, w } = czesci(z.repo)
      assert.equal(kod, 0, JSON.stringify(w))
      assert.deepEqual(skrot(w), [[1, '1–2', 0, true], [2, '3–4', 130, false], [3, '5', 70, false]])
      assert.deepEqual([w.baza, w.pierwsza, w.zrodlo, w.uwaga], [z.zdalnyMain, 2, 'plan', null])
      assert.equal(z.git('rev-parse', 'main'), z.staryMain, 'lokalny main bez zmian')
      // Czesc 2 zaczyna sie na commicie, od ktorego /dev-pr robi rebase --onto: bez commitow faz 1–2, ktorych po squashu nie ma na glownej.
      assert.deepEqual([w.czesci[0].od, w.czesci[0].do], [w.czesci[1].od, w.czesci[1].od], 'po tym /dev-pr poznaje scalona poprzednia')
      const doWyslania = z.git('log', '--format=%s', `${w.czesci[1].od}..${w.czesci[1].do}`)
      assert.match(doWyslania, /faza 3/)
      assert.doesNotMatch(doWyslania, /faza [12]\b|fazy [12]\b/)
    } finally {
      z.sprzatnij()
    }
  })
}

test('scalona czesc bez sekcji w planie: podzial z pomiaru liczy tylko fazy, ktore zostaly; reszta do 150 = jeden PR', () => {
  const z = repoZeScalonaCzescia({ sposob: 'merge' })
  try {
    assert.deepEqual([skrot(czesci(z.repo).w), czesci(z.repo).w.pierwsza], [[[1, '1–2', 0, true], [2, '3', 70, false], [3, '4–5', 130, false]], 2])
  } finally {
    z.sprzatnij()
  }
  const mala = repoZeScalonaCzescia({ sposob: 'squash', pliki: [100, 40, 20, 20, 20] })
  try {
    assert.deepEqual([skrot(czesci(mala.repo).w), czesci(mala.repo).w.pierwsza], [[[1, '1–5', 60, false]], 1])
  } finally {
    mala.sprzatnij()
  }
})

test('origin nieosiagalny: pomiar idzie dalej na lokalnych danych z uwaga; --baza nie pobiera', () => {
  const z = repoZadania([{ pliki: 20, kroki: PELNA }, { pliki: 20, kroki: PELNA }])
  try {
    z.git('remote', 'add', 'origin', join(z.repo, 'nie-ma-takiego-repo'))
    const { kod, w } = czesci(z.repo)
    assert.deepEqual([kod, w.czesci[0].doRecenzji], [0, 40])
    assert.match(w.uwaga, /^nie udało się pobrać main z origin/)
    const r = spawnSync(process.execPath, [CLI, '--projekt', z.repo, '--zadanie', `docs/completed/${Z}`, '--baza', 'main'], { encoding: 'utf8' })
    assert.equal(JSON.parse(r.stdout).uwaga, null)
  } finally {
    rmSync(z.repo, { recursive: true, force: true })
  }
})

/**
 * Piec faz po dwa pliki, plan 1 | 2 | 3–4 | 5, projekt bez bota (ciecie zawsze z planu). `po[n]` biegnie po fazie n, na galezi zadania.
 * @param {(o: { scal: (koniec: string) => void, naGlownej: (p: string, t: string) => void, wciagnij: () => void, konce: string[] }) => Record<number, () => void>} po
 */
function repoZHistoria(po) {
  const korzen = mkdtempSync(join(tmpdir(), 'czesci-historia-'))
  const repo = join(korzen, 'praca')
  const zdalne = join(korzen, 'origin.git')
  const wykonaj = (/** @type {string} */ cwd, /** @type {string[]} */ a) => {
    const w = spawnSync('git', a, { cwd, encoding: 'utf8' })
    assert.equal(w.status, 0, `git ${a.join(' ')}: ${w.stderr}`)
    return w.stdout.trim()
  }
  mkdirSync(repo)
  const git = (/** @type {string[]} */ ...a) => wykonaj(repo, a)
  const plik = (/** @type {string} */ p, t = 'x\n') => {
    mkdirSync(dirname(join(repo, p)), { recursive: true })
    writeFileSync(join(repo, p), t)
  }
  const commit = (/** @type {string} */ temat) => { git('add', '-A'); git('commit', '-qm', temat) }
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@x.pl')
  git('config', 'user.name', 't')
  plik('.claude/projekt.json', '{ "recenzjaPr": "bez-bota" }\n')
  commit('start')
  git('init', '-q', '--bare', '-b', 'main', zdalne)
  git('remote', 'add', 'origin', zdalne)
  git('push', '-q', 'origin', 'main')
  git('switch', '-qc', `feature/${Z}`)
  plik('docs/plans/plan.md', '# Plan\n\n## Części PR\n\n| Część | Fazy |\n|---|---|\n| 1 | 1 |\n| 2 | 2 |\n| 3 | 3–4 |\n| 4 | 5 |\n\n## Implementation Units\n')
  plik(`docs/completed/${Z}/${Z}-plan.md`, 'Plan techniczny: `docs/plans/plan.md`\n')
  commit(`docs: inicjalizacja planu dla ${Z}`)
  /** @type {string[]} */
  const konce = []
  // PR na GitHubie: scalenie squash w osobnym klonie, z cudzym commitem; lokalny main zostaje w tyle.
  let nr = 0
  const naGlownej = (/** @type {(klon: string) => void} */ zrob) => {
    nr += 1
    const klon = join(korzen, `github-${nr}`)
    wykonaj(korzen, ['clone', '-q', zdalne, klon])
    wykonaj(klon, ['config', 'user.email', 'g@x.pl'])
    wykonaj(klon, ['config', 'user.name', 'g'])
    zrob(klon)
    wykonaj(klon, ['push', '-q', 'origin', 'main'])
  }
  const inna = (/** @type {string} */ klon, /** @type {string} */ p, /** @type {string} */ t) => {
    writeFileSync(join(klon, p), t)
    wykonaj(klon, ['add', '-A'])
    wykonaj(klon, ['commit', '-qm', 'inna praca'])
  }
  const zmienNaGlownej = (/** @type {string} */ p, /** @type {string} */ t) => naGlownej((klon) => inna(klon, p, t))
  const scal = (/** @type {string} */ koniec) => naGlownej((klon) => {
    inna(klon, `cudzy-${nr}.ts`, 'x\n')
    wykonaj(klon, ['fetch', '-q', repo, koniec])
    wykonaj(klon, ['merge', '-q', '--squash', 'FETCH_HEAD'])
    wykonaj(klon, ['commit', '-qm', `PR ${nr}`])
  })
  const cofnij = () => naGlownej((klon) => wykonaj(klon, ['revert', '--no-edit', 'HEAD']))
  const wciagnij = () => { git('fetch', '-q', 'origin'); git('merge', '-q', '--no-ff', '-m', 'main na galezi zadania', 'origin/main') }
  const kroki = po({ scal, naGlownej: zmienNaGlownej, wciagnij, konce })
  /** @type {{ numer: number, baza: string }[]} */
  const fazy = []
  for (let n = 1; n <= 5; n += 1) {
    fazy.push({ numer: n, baza: git('rev-parse', 'HEAD') })
    plik(`src/f${n}/a.ts`)
    plik(`src/f${n}/b.ts`)
    commit(`feat(${Z}): faza ${n}`)
    konce.push(git('rev-parse', 'HEAD'))
    kroki[n]?.()
  }
  plik(`docs/completed/${Z}/.autopilot-state.json`, JSON.stringify({ fazy }))
  commit(`docs(${Z}): archiwum`)
  return { repo, git, konce, cofnij, zdalne, korzen, sprzatnij: () => rmSync(korzen, { recursive: true, force: true }) }
}
/** @param {Record<string, any>} w @returns {[number, (string | number)[]]} */
const wynik = (w) => [w.pierwsza, w.czesci.map((/** @type {{ wszystkie: number, scalona: boolean }} */ c) => (c.scalona ? 'scalona' : c.wszystkie))]

/** @type {[string, Parameters<typeof repoZHistoria>[0], number, (string | number)[]][]} */
const HISTORIE = [
  // Ostatnia czesc ma dodatkowo plik stanu z archiwum (3 = 2 + 1); czesc 1 bez scalen takze plan i plik zadania (4 = 2 + 2).
  ['bez scalen', () => ({}), 1, [4, 2, 4, 3]],
  ['czesci 1 i 2 osobnymi PR-ami, main wciagany po kazdej', ({ scal, wciagnij, konce }) => ({ 1: () => { scal(konce[0]); wciagnij() }, 2: () => { scal(konce[1]); wciagnij() } }), 3, ['scalona', 'scalona', 4, 3]],
  ['fazy 1–2 jednym PR-em, main niewciagniety', ({ scal, konce }) => ({ 2: () => scal(konce[1]) }), 3, ['scalona', 'scalona', 4, 3]],
  ['czesc 1 zmieniona jeszcze na glownej po wciagnieciu', ({ scal, naGlownej, wciagnij, konce }) => ({ 1: () => { scal(konce[0]); wciagnij(); naGlownej('src/f1/a.ts', 'poprawka\n') } }), 2, ['scalona', 2, 4, 3]],
  // Cudzy plik z glownej nie jest „cofniety” w czesci 1; liczy sie raz, w czesci, w ktorej wciagnieto glowna.
  ['nic niescalone, main wciagniety po ostatniej fazie', ({ naGlownej, wciagnij }) => ({ 5: () => { naGlownej('cudzy.ts', 'x\n'); wciagnij() } }), 1, [4, 2, 4, 4]],
]
for (const [nazwa, po, pierwsza, czesciOczekiwane] of HISTORIE) {
  test(`squash na GitHubie: ${nazwa} — wysylka od czesci ${pierwsza}`, () => {
    const z = repoZHistoria(po)
    try {
      const { w } = czesci(z.repo)
      assert.deepEqual([...wynik(w), w.uwaga], [pierwsza, czesciOczekiwane, null])
    } finally {
      z.sprzatnij()
    }
  })
}

test('czesc cofnieta na glownej wraca do wyslania; klon --single-branch pobiera glowna do refs/remotes', () => {
  const z = repoZHistoria(({ scal, konce }) => ({ 2: () => scal(konce[1]) }))
  try {
    const jedna = join(z.korzen, 'jedna-galaz')
    z.git('push', '-q', 'origin', `feature/${Z}`)
    assert.equal(spawnSync('git', ['clone', '-q', '--single-branch', '-b', `feature/${Z}`, z.zdalne, jedna]).status, 0)
    const { w } = czesci(jedna)
    assert.deepEqual([w.pierwsza, w.uwaga], [3, null], JSON.stringify(w))
    z.cofnij()
    assert.equal(czesci(z.repo).w.pierwsza, 1)
  } finally {
    z.sprzatnij()
  }
})
