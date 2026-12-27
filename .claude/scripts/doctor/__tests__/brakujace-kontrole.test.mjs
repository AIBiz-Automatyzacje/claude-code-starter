// Brakujace kontrole jakosci w doctorze. Uklady projektow jak w prawdziwych: dashboard (frontend/ i backend w Pythonie),
// Exam Platform (Next.js w korzeniu), Vibersi (komplet narzedzi, wolne CI bez podzialu testow).

import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { commit, FIXTURES, noweRepo, usun, zapisz } from '../../bramki/__tests__/repo-testowe.mjs'
import { LISTA_WARIANTU, packageJson, wariantMa } from '../../bramki/narzedzia.mjs'
import { doZaproponowania, kontrolaMartwegoKodu, kontrolaMigracji, kontrolaRozmiaru, kontrolaSilyTestow, kontrolaTestowCi, typowyCzas, wierszeKontroli } from '../brakujace-kontrole.mjs'

const SKRYPT = resolve(FIXTURES, '..', '..', '..', 'doctor', 'brakujace-kontrole.mjs')
const BEZ_BUDZETU = !wariantMa('sizeLimit') && 'wariant szablonu bez limitu rozmiaru strony'

/** @param {Record<string, string>} zaleznosci @param {Record<string, unknown>} [reszta] */
const pakiet = (zaleznosci, reszta = {}) => JSON.stringify({ dependencies: zaleznosci, ...reszta })

/** @template T @param {Record<string, string>} pliki @param {(repo: string) => T} cialo @returns {T} */
function wProjekcie(pliki, cialo) {
  const repo = noweRepo()
  try {
    zapisz(repo, pliki)
    commit(repo, 'projekt')
    return cialo(repo)
  } finally {
    usun(repo)
  }
}

test('martwy kod: brak w frontend/ daje komende z podkatalogu i jego menedzerem; paczka bez konfiguracji to nadal brak; komplet = jest', () => {
  const frontend = { 'frontend/package.json': pakiet({ 'react-dom': '19.0.0' }), 'frontend/pnpm-lock.yaml': '' }
  const brak = wProjekcie(frontend, kontrolaMartwegoKodu)
  assert.equal(brak?.stan, 'brak')
  assert.match(brak?.naprawa ?? '', /^cd frontend && pnpm add -D -E knip@\d+\.\d+\.\d+ && cp \.\.\/\.claude\/templates\/bramki\/knip\.json knip\.json$/)
  const paczka = { ...frontend, 'frontend/package.json': pakiet({ 'react-dom': '19.0.0', knip: '6.38.0' }) }
  assert.equal(wProjekcie(paczka, kontrolaMartwegoKodu)?.stan, 'brak')
  assert.equal(wProjekcie({ ...paczka, 'frontend/knip.json': '{}' }, kontrolaMartwegoKodu)?.stan, 'jest')
  assert.equal(wProjekcie({ 'api.py': '' }, kontrolaMartwegoKodu), null, 'projekt bez package.json')
})

test('workspaces: martwy kod w korzeniu, strona w apps/web; paczka i konfiguracja w roznych pakietach to brak; uszkodzony package.json = nie sprawdzono', () => {
  const repo = { 'package.json': pakiet({}, { workspaces: ['apps/*'] }), 'yarn.lock': '', 'apps/web/package.json': pakiet({ 'react-dom': '19.0.0', next: '16.5.3' }) }
  assert.match(wProjekcie(repo, kontrolaMartwegoKodu)?.naprawa ?? '', /^yarn add -D -E -W knip@\S+ && cp \.claude/)
  if (!BEZ_BUDZETU) assert.match(wProjekcie(repo, kontrolaRozmiaru)?.naprawa ?? '', /^cd apps\/web && yarn add .* && cp \.\.\/\.\.\/\.claude\/templates\/bramki\/size-limit\.next\.mjs/)
  const rozdzielone = { 'package.json': pakiet({ knip: '6.38.0' }), 'web/package.json': pakiet({ 'react-dom': '19.0.0' }), 'web/knip.json': '{}' }
  assert.equal(wProjekcie(rozdzielone, kontrolaMartwegoKodu)?.stan, 'brak')
  const uszkodzony = wProjekcie({ 'package.json': '{}', 'web/package.json': '{ zle' }, kontrolaMartwegoKodu)
  assert.deepEqual([uszkodzony?.stan, uszkodzony?.szczegol], ['niesprawdzone', 'uszkodzony web/package.json'])
})

test('rozmiar strony: tylko pakiet ze strona; Next.js dostaje wlasny wzor', { skip: BEZ_BUDZETU }, () => {
  assert.equal(wProjekcie({ 'package.json': pakiet({ fastify: '5.0.0' }) }, kontrolaRozmiaru), null)
  const naprawa = (/** @type {Record<string, string>} */ zaleznosci) => wProjekcie({ 'package.json': pakiet(zaleznosci) }, kontrolaRozmiaru)?.naprawa ?? ''
  assert.match(naprawa({ 'react-dom': '19.0.0', next: '16.5.3' }), /^npm install -D -E @size-limit\/file@\S+ size-limit@\S+ && cp \.claude\/templates\/bramki\/size-limit\.next\.mjs \.size-limit\.mjs, potem ustaw limit/)
  assert.match(naprawa({ 'react-dom': '19.0.0' }), / && cp \.claude\/templates\/bramki\/\.size-limit\.json \.size-limit\.json, /)
})

// Vibersi 2026-12-27: 5 jednostek z migracjami nie sprawdzilo ich na zadnej bazie, a doctor nie mowil, ze brakuje paczki.
test('proba migracji: brak paczki przy migracjach Supabase daje komende z wersja; bez migracji nie dotyczy; odmowa wycisza pytanie', () => {
  const migracja = { 'supabase/migrations/1.sql': 'select 1;', 'package.json': pakiet({}), 'pnpm-lock.yaml': '' }
  const brak = wProjekcie(migracja, kontrolaMigracji)
  assert.deepEqual([brak?.stan, brak?.naprawa.replace(/\d+\.\d+\.\d+$/, 'X')], ['brak', 'pnpm add -D -E @electric-sql/pglite@X'])
  assert.equal(wProjekcie({ 'package.json': pakiet({}), 'supabase/config.toml': '' }, kontrolaMigracji), null)
  assert.equal(wProjekcie({ ...migracja, 'package.json': pakiet({ '@electric-sql/pglite': '0.6.4' }) }, kontrolaMigracji)?.stan, 'niesprawdzone', 'wpisana, niezainstalowana')
  assert.equal(wProjekcie({ 'supabase/migrations/1.sql': '', 'frontend/package.json': pakiet({}) }, kontrolaMigracji)?.stan, 'niesprawdzone', 'instalacja zalozylaby nowy package.json w korzeniu')
  assert.match(wProjekcie({ ...migracja, 'knip.json': '{}' }, kontrolaMigracji)?.naprawa ?? '', /, potem dopisz "@electric-sql\/pglite" do ignoreDependencies w knip\.json$/)
  const paczka = 'node_modules/@electric-sql/pglite'
  assert.equal(wProjekcie({ ...migracja, [`${paczka}/package.json`]: '{"main":"i.js"}', [`${paczka}/i.js`]: '' }, kontrolaMigracji)?.stan, 'jest')
  wProjekcie({ ...migracja, '.claude/projekt.json': '{"kontrolaMigracji":"nie"}' }, (repo) => assert.equal(doZaproponowania(repo, kontrolaMigracji(repo)), false))
})

// Exam Platform 2026-12-27: agenci pisali wlasne skrypty mutacji, bo projekt nie mial Strykera, a doctor o tym nie mowil.
test('sila testow: brak Strykera przy runnerze z wzoru daje gotowa komende; inny runner albo brak testow nie dotyczy; za nowy TypeScript = nie sprawdzono', () => {
  const paczki = Object.keys(/** @type {Record<string, string>} */ (packageJson(dirname(LISTA_WARIANTU)).devDependencies))
  const runner = paczki.flatMap((n) => /-mutator\/(\w+)-runner$/.exec(n)?.[1] ?? [])[0]
  const projekt = { 'package.json': pakiet({ [runner]: '4.0.0' }), 'pnpm-lock.yaml': '' }
  const brak = wProjekcie(projekt, kontrolaSilyTestow)
  assert.equal(brak?.stan, 'brak')
  assert.equal(brak?.naprawa.replaceAll(/@\d+\.\d+\.\d+/g, ''), `pnpm add -D -E @stryker-mutator/core @stryker-mutator/${runner}-runner && printf '\\n.stryker-tmp/\\n' >> .gitignore && cp .claude/templates/bramki/stryker.config.json stryker.config.json`)
  const zPaczka = { ...projekt, '.gitignore': '.stryker-tmp/\n', 'package.json': pakiet({ [runner]: '4.0.0', '@stryker-mutator/core': '10.0.0' }) }
  assert.doesNotMatch(wProjekcie(zPaczka, kontrolaSilyTestow)?.naprawa ?? '', /gitignore/)
  assert.equal(wProjekcie({ ...zPaczka, 'stryker.config.mjs': '' }, kontrolaSilyTestow)?.stan, 'jest')
  assert.equal(wProjekcie({ 'package.json': pakiet({ mocha: '1.0.0' }) }, kontrolaSilyTestow), null)
  const nowyTs = (/** @type {string} */ ts) => wProjekcie({ 'package.json': pakiet({ [runner]: '4.0.0', typescript: ts }) }, kontrolaSilyTestow)
  assert.deepEqual([nowyTs('^7.0.2')?.stan, nowyTs('~6.1.0')?.stan, nowyTs('^5.9.3')?.stan, nowyTs('workspace:*')?.stan], ['niesprawdzone', 'niesprawdzone', 'brak', 'brak'])
  wProjekcie({ ...projekt, '.claude/projekt.json': '{"kontrolaSilyTestow":"nie"}' }, (repo) => assert.equal(doZaproponowania(repo, kontrolaSilyTestow(repo)), false))
})

test('do zaproponowania: kazdy brak z wlasnym kluczem odmowy; odmowa jednego nie wycisza innych; testy bez podzialu to nie propozycja', () => {
  const pliki = { 'package.json': pakiet({ 'react-dom': '19.0.0' }), 'src/a.test.ts': '', '.claude/projekt.json': '{"kontrolaTestowCi":"nie"}' }
  wProjekcie(pliki, (repo) => {
    const kontrole = [kontrolaMartwegoKodu(repo), kontrolaTestowCi(repo), ...(BEZ_BUDZETU ? [] : [kontrolaRozmiaru(repo)])]
    assert.deepEqual(kontrole.map((k) => [k?.klucz, doZaproponowania(repo, k)]), [['kontrolaMartwegoKodu', true], ['kontrolaTestowCi', false],
      ...(BEZ_BUDZETU ? [] : [['kontrolaRozmiaru', true]])])
  })
  const duzo = Object.fromEntries(Array.from({ length: 76 }, (_, i) => [`src/a${i}.test.ts`, '']))
  wProjekcie({ ...duzo, '.github/workflows/ci.yml': 'jobs:\n  t:\n    steps:\n      - run: npm test\n' }, (repo) => {
    assert.deepEqual([kontrolaTestowCi(repo)?.stan, doZaproponowania(repo, kontrolaTestowCi(repo))], ['brak', false])
  })
})

test('testy w CI: brak uruchomienia, duzy zestaw jednym ciagiem, podzial i maly zestaw; komentarz w pliku CI sie nie liczy', () => {
  const testy = (/** @type {number} */ ile) => Object.fromEntries(Array.from({ length: ile }, (_, i) => [`src/a${i}.test.ts`, '']))
  const ci = (/** @type {string} */ krok) => ({ '.github/workflows/ci.yml': `jobs:\n  t:\n    steps:\n      # npm test --shard=1/2\n      - run: ${krok}\n` })
  const stan = (/** @type {Record<string, string>} */ pliki) => {
    const k = wProjekcie(pliki, kontrolaTestowCi)
    return k && [k.nazwa, k.stan]
  }
  assert.equal(stan({ 'README.md': '' }), null, 'projekt bez testow')
  assert.deepEqual(stan(testy(2)), ['testy w CI', 'brak'])
  for (const krok of ['npm run lint', 'npm run check', 'echo "Kod jest czysty"']) assert.deepEqual(stan({ ...testy(2), ...ci(krok) }), ['testy w CI', 'niesprawdzone'], krok)
  for (const krok of ['pnpm --filter web test', 'npx turbo run lint test', 'npm t', 'node --test', 'npx jest', '|\n          npm ci\n          npm test']) assert.deepEqual(stan({ ...testy(2), ...ci(krok) }), ['testy w CI', 'jest'], krok)
  assert.deepEqual(stan({ ...testy(76), ...ci('npm run test:coverage') }), ['podział testów', 'brak'])
  assert.deepEqual(stan({ ...testy(76), ...ci('npm test -- --shard=1/4') }), ['testy w CI', 'jest'])
  assert.deepEqual(stan({ ...testy(76), ...ci('node .claude/scripts/bramki/ci.mjs testy') }), ['testy w CI', 'jest'])
  assert.deepEqual(stan({ ...testy(3), ...ci('pytest --cov') }), ['testy w CI', 'jest'])
})

/** @param {string} path @param {number[]} minuty */
const przebiegi = (path, minuty) => minuty.map((m) => ({ path, run_started_at: '2026-12-26T10:00:00Z', updated_at: new Date(Date.parse('2026-12-26T10:00:00Z') + m * 60_000).toISOString() }))

test('typowyCzas: mediana najdluzszego workflowu; za malo przebiegow = brak danych', () => {
  assert.deepEqual(typowyCzas([...przebiegi('dane.yml', [1, 1, 1]), ...przebiegi('ci.yml', [4, 60, 6]), ...przebiegi('rzadki.yml', [90, 90])]), { plik: 'ci.yml', minuty: 6 })
  assert.equal(typowyCzas(przebiegi('ci.yml', [9, 9])), null)
})

test('wiersze: brak = osobna UWAGA z naprawa; dzialajace i niesprawdzone w jednym wierszu', () => {
  const kontrola = (/** @type {string} */ nazwa, /** @type {'jest' | 'brak' | 'niesprawdzone'} */ stan) => ({ nazwa, stan, szczegol: 's', naprawa: 'n' })
  assert.deepEqual(wierszeKontroli([kontrola('a', 'brak'), kontrola('b', 'jest'), null, kontrola('c', 'niesprawdzone')]), [
    ['brak kontroli: a', 'UWAGA', 's', 'n'],
    ['kontrole jakości', 'OK', 'działają: b; nie sprawdzono: c (s)', '—'],
  ])
  assert.equal(wierszeKontroli([kontrola('c', 'niesprawdzone')])[0][1], 'nie dotyczy')
  assert.deepEqual(wierszeKontroli([null]), [])
})

test('ochrona galezi i czas CI z gh: brak ochrony i wolne CI = UWAGA; wymagany check i szybkie CI = dzialaja; gh bez odpowiedzi = nie sprawdzono', { skip: process.platform === 'win32' && 'atrapa gh to skrypt sh' }, () => {
  wProjekcie({ '.github/workflows/ci.yml': 'jobs: {}\n' }, (repo) => {
    const bin = join(repo, 'node_modules', '.bin')
    mkdirSync(bin, { recursive: true })
    /** @param {{ checki: string[], minuty: number } | null} o @param {string[]} [opcje] */
    const wynik = (o, opcje = []) => {
      const odpowiedzi = o && {
        galaz: { default_branch: 'glowna' },
        ochrona: { protected: true, protection: { required_status_checks: { contexts: o.checki } } },
        przebiegi: { workflow_runs: [...przebiegi('.github/workflows/ci.yml', [o.minuty, o.minuty, o.minuty]), ...przebiegi('.github/workflows/usuniety.yml', [90, 90, 90])] },
      }
      const tresc = odpowiedzi
        ? `case "$2" in */actions/runs*) echo '${JSON.stringify(odpowiedzi.przebiegi)}';; */rules/branches/glowna) echo '[]';; */branches/glowna) echo '${JSON.stringify(odpowiedzi.ochrona)}';; *) echo '${JSON.stringify(odpowiedzi.galaz)}';; esac`
        : 'exit 1'
      writeFileSync(join(bin, 'gh'), `#!/bin/sh\n${tresc}\n`)
      chmodSync(join(bin, 'gh'), 0o755)
      const p = spawnSync(process.execPath, [SKRYPT, repo, ...opcje], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` } })
      assert.equal(p.status, 0, p.stderr)
      return p.stdout
    }
    const zle = wynik({ checki: [], minuty: 7.5 })
    assert.match(zle, /^brak kontroli: ochrona glowna\tUWAGA\tna glowna można scalić PR z czerwonym CI\t/m)
    assert.match(zle, /^brak kontroli: czas CI\tUWAGA\tPR czeka na CI typowo 7 min 30 s, cel to 5 min \(\.github\/workflows\/ci\.yml\)\t/m)
    assert.equal(wynik({ checki: ['sprawdzenie'], minuty: 3 }), 'kontrole jakości\tOK\tdziałają: ochrona glowna, czas CI\t—\n')
    assert.equal(wynik(null), 'kontrole jakości\tnie dotyczy\tnie sprawdzono: ochrona main (gh nie podał danych), czas CI (gh nie podał danych)\t—\n')
    // Propozycje dla /sync-template: brak ochrony tak, wolne CI nie (to usprawnienie), „nie sprawdzono” nie.
    const PROPOZYCJE = ['--propozycje']
    assert.match(wynik({ checki: [], minuty: 7.5 }, PROPOZYCJE), /^ochrona glowna\t[^\t\n]+\t[^\t\n]+\tkontrolaOchronyGalezi\n$/)
    assert.equal(wynik(null, PROPOZYCJE), '')
    zapisz(repo, { '.claude/projekt.json': '{"kontrolaOchronyGalezi":"nie"}' })
    assert.equal(wynik({ checki: [], minuty: 7.5 }, PROPOZYCJE), '')
  })
})
