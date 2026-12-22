// Ryzyko i cofniecie PR: obszary z rozpoznanych plikow i linii, zdania o cofnieciu, gotowa sekcja opisu PR.

import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { commit, noweRepo, usun, zapisz } from '../../bramki/__tests__/repo-testowe.mjs'
import { ocenRyzyko, ryzykoPr, sekcjaRyzyka } from '../ryzyko.mjs'

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'ryzyko.mjs')
/** @param {string} plik @param {string[]} [zmienione] */
const zmiana = (plik, zmienione = []) => ({ plik, status: 'M', zmienione })
/** @param {ReturnType<typeof zmiana>[]} zmiany */
const obszary = (zmiany) => ocenRyzyko(zmiany, () => false).obszary.map((o) => o.obszar)

test('obszary: migracje, logowanie, platnosci, reguly sprawdzania; zwykly kod, dokument i test nie sa ryzykiem', () => {
  assert.deepEqual(obszary([zmiana('src/lista.ts'), zmiana('docs/auth.md'), zmiana('src/login.test.ts'), zmiana('src/authors.ts')]), [])
  assert.deepEqual(obszary([zmiana('supabase/migrations/1_x.sql', ['+create table a (id int);'])]), ['migracje bazy'])
  assert.deepEqual(obszary([zmiana('supabase/migrations/2_x.sql', ['+create policy p on a for select using (true);'])]), ['migracje bazy', 'logowanie i uprawnienia'])
  assert.deepEqual(obszary([zmiana('src/lib/session.ts')]), ['logowanie i uprawnienia'])
  assert.deepEqual(obszary([zmiana('src/koszyk.ts', ['+await stripe.refunds.create({})'])]), ['płatności'])
  assert.deepEqual(obszary([zmiana('src/server/zwrot.ts')]), ['płatności'])
  assert.deepEqual(obszary([zmiana('.github/workflows/ci.yml')]), ['reguły sprawdzania'])
  assert.deepEqual(obszary([zmiana('.coderabbit.yaml')]), ['reguły sprawdzania'])
  assert.deepEqual(obszary([zmiana('package.json', ['-    "test": "node --test",', '+    "test": "true",'])]), ['reguły sprawdzania'])
  assert.deepEqual(obszary([zmiana('package.json', ['+    "zod": "4.0.0",'])]), [])
})

test('cofniecie: revert nie cofa migracji; migracja usuwajaca dane wymaga kopii bazy', () => {
  assert.deepEqual(ocenRyzyko([zmiana('src/a.ts')], () => false).cofniecie.length, 1)
  const lagodna = ocenRyzyko([zmiana('supabase/migrations/1.sql', ['+alter table a add column b text;'])], () => false)
  assert.match(lagodna.cofniecie.join('\n'), /revert kodu nie cofa migracji/)
  assert.doesNotMatch(lagodna.cofniecie.join('\n'), /kopia bazy/)
  const niszczaca = ocenRyzyko([zmiana('supabase/migrations/1.sql', ['+alter table a drop column b;'])], () => false)
  assert.match(niszczaca.obszary[0].opis, /usuwa albo przepisuje dane: supabase\/migrations\/1\.sql/)
  assert.match(niszczaca.cofniecie.join('\n'), /kopia bazy/)
})

test('repo: diff od merge-base (cudze commity z glownej poza PR), plik bramki z listy hooka, sekcja opisu', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { 'eslint.config.js': 'export default []\n' })
    commit(repo, 'baza')
    const glowna = spawnSync('git', ['-C', repo, 'branch', '--show-current'], { encoding: 'utf8' }).stdout.trim()
    spawnSync('git', ['-C', repo, 'switch', '-qc', 'feature/x'])
    zapisz(repo, { 'eslint.config.js': 'export default [{}]\n', 'src/a.ts': 'export const a = 1\n' })
    commit(repo, 'zmiana')
    spawnSync('git', ['-C', repo, 'switch', '-q', glowna])
    zapisz(repo, { 'supabase/migrations/9_cudza.sql': 'drop table x;\n' })
    commit(repo, 'cudza')
    const r = ryzykoPr(repo, { baza: glowna, czubek: 'feature/x' })
    assert.deepEqual(r.obszary.map((o) => [o.obszar, o.pliki]), [['reguły sprawdzania', ['eslint.config.js']]])
    const cli = (/** @type {string[]} */ ...a) => spawnSync(process.execPath, [CLI, '--projekt', repo, ...a], { encoding: 'utf8' })
    assert.equal(JSON.parse(cli('--baza', glowna, '--czubek', 'feature/x').stdout).ok, true)
    assert.equal(cli('--baza', glowna, '--czubek', 'feature/x', '--opis').stdout, `\n${sekcjaRyzyka(r)}\n`)
    const zly = cli('--baza', 'nie-ma', '--opis')
    assert.equal(zly.status, 3)
    assert.match(zly.stdout, /^\n## Ryzyko i cofnięcie\n\nNie policzono: /, 'opis PR mowi, ze ryzyka nie policzono')
    assert.equal(cli().status, 2)
  } finally {
    usun(repo)
  }
})

test('sekcja: zmiana bez wrazliwych obszarow mowi to wprost; dluga lista plikow skrocona', () => {
  assert.match(sekcjaRyzyka(ocenRyzyko([zmiana('src/a.ts')], () => false)), /^## Ryzyko i cofnięcie\n\n- Zmiana nie dotyka migracji, logowania, płatności ani reguł sprawdzania\.\n\nJak cofnąć:\n- Kod: `git revert/)
  const duzo = Array.from({ length: 7 }, (_, i) => zmiana(`src/auth/${i}.ts`))
  assert.match(sekcjaRyzyka(ocenRyzyko(duzo, () => false)), /`src\/auth\/4\.ts` i 2 innych\./)
})
