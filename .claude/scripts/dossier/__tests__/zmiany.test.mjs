// Zmiany fazy do dossier na repo-fixture: lista plikow ze statusem i liczbami linii (takze usuniete i niesledzone),
// pelny diff z kontekstem do pliku z limitem rozmiaru, baza zastepcza (merge-base z galezia glowna) bez --baza.

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { commit, git, noweRepo, usun, zapisz } from '../../bramki/__tests__/repo-testowe.mjs'
import { ZNACZNIK_UCIECIA, bazaZastepcza, najblizszaGlowna, ponumerujDiff, zapiszDiff, zmianyDossier } from '../zmiany.mjs'

test('zmianyDossier: dodane, zmienione, usuniete i niesledzone pliki fazy ze statusem i liczbami linii; diff z trescia', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { 'src/a.ts': 'export const a = 1\n', 'src/b.ts': 'export const b = 2\n', 'docs/c.md': '# c\n' })
    const baza = commit(repo, 'baza')
    zapisz(repo, { 'src/a.ts': 'export const a = 10\nexport const a2 = 2\n', 'src/d.ts': 'export const d = 4\n' })
    git(repo, ['rm', '-q', 'src/b.ts'])
    commit(repo, 'faza')
    zapisz(repo, { 'src/e.ts': 'export const e = 5\nexport const e2 = 6\n' })

    const { pliki, diff } = zmianyDossier(repo, baza)
    assert.deepEqual(pliki, [
      { plik: 'src/a.ts', status: 'M', dodane: 2, usuniete: 1 },
      { plik: 'src/b.ts', status: 'D', dodane: 0, usuniete: 1 },
      { plik: 'src/d.ts', status: 'A', dodane: 1, usuniete: 0 },
      { plik: 'src/e.ts', status: 'A', dodane: 2, usuniete: 0 },
    ])
    assert.match(diff, /\+export const d = 4/)
    assert.match(diff, /\+export const e2 = 6/, 'plik niesledzony tez jest w diffie')
    assert.doesNotMatch(diff, /docs\/c\.md/)
  } finally {
    usun(repo)
  }
})

// 6a pkt 54 (f): stan autopilota trafial do listy plikow i diffu w obu przebiegach smoke'a P7 — reviewerzy dostawali
// artefakt pipeline'u, a routing liczyl go jako nie-kod.
test('zmianyDossier: pomija .autopilot-state.json zadania (sledzony i niesledzony) na liscie plikow i w diffie', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { 'src/a.ts': 'export const a = 1\n', 'docs/active/x/.autopilot-state.json': '{"v":1}\n' })
    const baza = commit(repo, 'baza')
    zapisz(repo, { 'src/a.ts': 'export const a = 2\n', 'docs/active/x/.autopilot-state.json': '{"v":2}\n' })
    commit(repo, 'faza')
    zapisz(repo, { 'docs/active/y/.autopilot-state.json': '{"v":1}\n' })

    const { pliki, diff } = zmianyDossier(repo, baza)
    assert.deepEqual(pliki.map((p) => p.plik), ['src/a.ts'])
    assert.doesNotMatch(diff, /autopilot-state/)
    assert.match(diff, /\+export const a = 2/)
  } finally {
    usun(repo)
  }
})

// vibersi etapy 3–4: raporty review-faza-*.md sa niesledzone do konca zadania, wiec trafialy w calosci do diffu kazdej
// kolejnej fazy (33% znakow 12 zrzutow, faza 6: 63%) — kazdy z 6 reviewerow czytal raporty poprzednich faz.
test('zmianyDossier: pomija artefakty zadania z docs/active/ (sledzone i niesledzone) na liscie plikow i w diffie', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { 'src/a.ts': 'export const a = 1\n', 'docs/active/x/x-zadania.md': '- [ ] T1\n', 'docs/plans/x-plan.md': 'plan\n' })
    const baza = commit(repo, 'baza')
    zapisz(repo, { 'src/a.ts': 'export const a = 2\n', 'docs/active/x/x-zadania.md': '- [x] T1\n', 'docs/plans/x-plan.md': 'plan 2\n' })
    commit(repo, 'faza')
    zapisz(repo, { 'docs/active/x/review-faza-1.md': '# Review fazy 1\n', 'docs/active/x/e2e/zrzut.txt': 'x\n', 'src/b.ts': 'export const b = 1\n' })

    const { pliki, diff } = zmianyDossier(repo, baza)
    assert.deepEqual(pliki.map((p) => p.plik), ['docs/plans/x-plan.md', 'src/a.ts', 'src/b.ts'])
    assert.doesNotMatch(diff, /docs\/active|Review fazy 1|\[x\] T1/)
    assert.match(diff, /\+export const b = 1/)
  } finally {
    usun(repo)
  }
})

test('zapiszDiff: ponizej limitu caly; powyzej przyciety ze znacznikiem; pusty diff = niezapisany', () => {
  const katalog = mkdtempSync(join(tmpdir(), 'diff-'))
  try {
    const plik = join(katalog, 'faza.diff')
    assert.deepEqual(zapiszDiff('abc\n', plik, 10), { zapisany: true, uciety: false })
    assert.equal(readFileSync(plik, 'utf8'), 'abc\n')
    assert.deepEqual(zapiszDiff('0123456789abcdef', plik, 10), { zapisany: true, uciety: true })
    assert.equal(readFileSync(plik, 'utf8'), `0123456789\n${ZNACZNIK_UCIECIA}\n`)
    assert.deepEqual(zapiszDiff('', plik, 10), { zapisany: false, uciety: false })
  } finally {
    rmSync(katalog, { recursive: true, force: true })
  }
})

test('bazaZastepcza: merge-base z galezia glowna; bez galezi glownej = HEAD', () => {
  const repo = noweRepo()
  try {
    git(repo, ['branch', '-M', 'main'])
    zapisz(repo, { 'a.ts': 'a\n' })
    const naMain = commit(repo, 'main')
    git(repo, ['checkout', '-q', '-b', 'feature/x'])
    zapisz(repo, { 'b.ts': 'b\n' })
    commit(repo, 'faza')
    assert.equal(bazaZastepcza(repo), naMain)
    git(repo, ['branch', '-q', '-m', 'main', 'inna'])
    assert.equal(bazaZastepcza(repo), 'HEAD')
  } finally {
    usun(repo)
  }
})

// Pilot Nawykometr, run 2: lokalna glowna przed zdalna (zadania zmergowane bez pushu) — merge-base ze zdalna obejmowal poprzednie zadania.
test('bazaZastepcza: lokalna glowna przed zdalna = merge-base z lokalna (najblizszy), nie z pierwsza galezia z listy', () => {
  const repo = noweRepo()
  try {
    git(repo, ['branch', '-M', 'main'])
    zapisz(repo, { 'a.ts': 'a\n' })
    const zdalna = commit(repo, 'stan zdalnej glownej')
    git(repo, ['update-ref', 'refs/remotes/origin/main', zdalna])
    zapisz(repo, { 'poprzednie.ts': 'x\n' })
    const naMain = commit(repo, 'poprzednie zadanie, bez pushu')
    git(repo, ['checkout', '-q', '-b', 'feature/x'])
    zapisz(repo, { 'b.ts': 'b\n' })
    commit(repo, 'faza')
    assert.notEqual(zdalna, naMain)
    assert.equal(bazaZastepcza(repo), naMain)
  } finally {
    usun(repo)
  }
})

// Dashboard E6 i vibersi 27.12: PR scalony na GitHubie bez `git pull` — merge-base ze starym main obejmowal scalona czesc i cudze commity.
test('najblizszaGlowna: lokalna glowna za zdalna = merge-base ze zdalna, dla HEAD i dla wskazanego commita; bez glownej = null', () => {
  const repo = noweRepo()
  try {
    git(repo, ['branch', '-M', 'main'])
    zapisz(repo, { 'a.ts': 'a\n' })
    commit(repo, 'stary main')
    git(repo, ['checkout', '-q', '-b', 'feature/x'])
    zapisz(repo, { 'scalone.ts': 'x\n' })
    const zdalna = commit(repo, 'czesc 1 scalona na GitHubie')
    git(repo, ['update-ref', 'refs/remotes/origin/main', zdalna])
    zapisz(repo, { 'b.ts': 'b\n' })
    const faza3 = commit(repo, 'faza 3')
    zapisz(repo, { 'c.ts': 'c\n' })
    commit(repo, 'faza 4')
    assert.deepEqual([najblizszaGlowna(repo), najblizszaGlowna(repo, faza3), bazaZastepcza(repo)], [zdalna, zdalna, zdalna])
    git(repo, ['branch', '-q', '-m', 'main', 'inna'])
    git(repo, ['update-ref', '-d', 'refs/remotes/origin/main'])
    assert.equal(najblizszaGlowna(repo), null)
  } finally {
    usun(repo)
  }
})

test('ponumerujDiff: numer linii w pliku po zmianie przy kontekscie i dodanej, usunieta bez numeru (piszemy_wirale: templates.ts:846)', () => {
  const wynik = ponumerujDiff(['diff --git a/a.ts b/a.ts', '--- a/a.ts', '+++ b/a.ts', '@@ -10,2 +40,2 @@ fn', ' stara', '-usunieta', '+nowa', '@@ -90 +120 @@', '+druga'].join('\n')).split('\n')
  assert.deepEqual(wynik.slice(4), ['   40 |  stara', '      | -usunieta', '   41 | +nowa', '@@ -90 +120 @@', '  120 | +druga'])
  assert.deepEqual(wynik.slice(0, 3), ['diff --git a/a.ts b/a.ts', '--- a/a.ts', '+++ b/a.ts'])
})
