// Ryzyko i cofniecie PR: obszary z rozpoznanych plikow i linii, zdania o cofnieciu, gotowa sekcja opisu PR.

import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { commit, noweRepo, usun, zapisz } from '../../bramki/__tests__/repo-testowe.mjs'
import { noweKasowania } from '../kasowanie.mjs'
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
  assert.match(sekcjaRyzyka(ocenRyzyko([zmiana('src/a.ts')], () => false)), /^## Ryzyko i cofnięcie\n\n- Nie znaleziono zmian w schemacie bazy, kasowania danych, zmian w logowaniu, płatnościach ani regułach sprawdzania\.\n\nJak cofnąć:\n- Kod: `git revert/)
  const duzo = Array.from({ length: 7 }, (_, i) => zmiana(`src/auth/${i}.ts`))
  assert.match(sekcjaRyzyka(ocenRyzyko(duzo, () => false)), /`src\/auth\/4\.ts` i 2 innych\./)
})

// Exam Platform 2026-12-31: PR z nowymi tabelami i PR z trzynastoma miejscami kasowania mialy w opisie „nie dotyka migracji…”.
const TABELE = `import {
  pgTable,
  text,
  integer,
} from "drizzle-orm/pg-core";

export const klienci = pgTable(
  "klienci",
  {
    id: text("id").primaryKey(), // klucz
    telefon: text("telefon").default("a, {b"),
    wiek: integer("wiek"),
  },
  (t) => [index("klienci_wiek").on(t.wiek)],
);
`

/** @param {Record<string, string>} przed @param {Record<string, string>} po */
function pr(przed, po) {
  const repo = noweRepo()
  try {
    zapisz(repo, { 'drizzle.config.ts': 'export default { schema: "./src/db/schema/index.ts", out: "./src/db/migrations", dialect: "postgresql" } satisfies Config;\n', 'src/db/schema/index.ts': 'export * from "./klienci";\n', ...przed })
    const baza = commit(repo, 'baza')
    zapisz(repo, po)
    commit(repo, 'zmiana')
    return ryzykoPr(repo, { baza })
  } finally {
    usun(repo)
  }
}

test('schemat Drizzle bez plikow migracji: nowa tabela i kolumna to zmiana bazy, bez alarmu o utracie danych', () => {
  const r = pr({ 'src/db/schema/klienci.ts': TABELE }, {
    'src/db/schema/klienci.ts': TABELE.replace('    wiek:', '    zgoda: text("zgoda"),\n    wiek:'),
    'src/db/schema/zgody.ts': TABELE.replaceAll('klienci', 'zgody'),
  })
  assert.deepEqual(r.obszary.map((o) => [o.obszar, o.pliki]), [['schemat bazy', ['src/db/schema/klienci.ts', 'src/db/schema/zgody.ts']]])
  assert.match(r.obszary[0].opis, /Nie usuwa tabel ani kolumn/)
  assert.match(r.cofniecie.join('\n'), /revert kodu nie cofa zmiany schematu/)
  assert.doesNotMatch(r.cofniecie.join('\n'), /kopia bazy/)
})

test('schemat Drizzle: usunieta kolumna, tabela i zmiana typu ida do opisu; przeniesienie tabeli i sam komentarz nie', () => {
  const zDruga = { 'src/db/schema/klienci.ts': TABELE, 'src/db/schema/zgody.ts': TABELE.replaceAll('klienci', 'zgody') }
  const r = pr(zDruga, {
    'src/db/schema/klienci.ts': TABELE.replace(/ {4}telefon.*\n/, '').replace('integer("wiek")', 'text("wiek")'),
    'src/db/schema/zgody.ts': 'import { pgTable } from "drizzle-orm/pg-core";\n',
  })
  assert.match(r.obszary[0].opis, /Usuwa albo przepisuje dane: kolumna klienci\.telefon, typ kolumny klienci\.wiek \(integer → text\), tabela zgody$/)
  assert.match(r.cofniecie.join('\n'), /kopia bazy/)
  const przeniesiona = pr({ 'src/db/schema/klienci.ts': TABELE }, { 'src/db/schema/klienci.ts': '// pusto\n', 'src/db/schema/osoby.ts': TABELE })
  assert.match(przeniesiona.obszary[0].opis, /Nie usuwa tabel ani kolumn/)
  assert.deepEqual(pr({ 'src/db/schema/klienci.ts': TABELE }, { 'src/db/schema/klienci.ts': TABELE.replace('export', '// opis tabeli\nexport') }).obszary, [])
})

test('schemat Drizzle z plikiem SQL w katalogu `out`: jeden obszar „migracje bazy”', () => {
  const r = pr({ 'drizzle.config.ts': "export default defineConfig({ schema: ['./src/db/**/*.ts'] })\n" }, { 'src/db/schema/klienci.ts': TABELE, 'drizzle/0001_x.sql': 'drop table stare;\n' })
  assert.deepEqual(r.obszary.map((o) => [o.obszar, o.pliki]), [['migracje bazy', ['drizzle/0001_x.sql']]])
  assert.match(r.obszary[0].opis, /usuwa albo przepisuje dane/)
})

test('kasowanie danych w kodzie: Drizzle, lancuch w kilku liniach, Supabase, Prisma, magazyn plikow i surowy SQL', () => {
  const miejsca = (/** @type {string} */ kod) => noweKasowania([zmiana('src/a.ts', kod.split('\n').map((l) => `+${l}`))])[0]?.ile ?? 0
  for (const [kod, ile] of /** @type {[string, number][]} */ ([
    ['await tx.delete(sesje).where(eq(sesje.id, id))\nawait db.delete(schema.klienci)', 2],
    ['await tx\n    .delete(wnioski)\n    .where(x)', 1],
    ['    .delete(wnioski)', 1],
    ["await supabase.from('klienci').delete().eq('id', id)", 1],
    ["await supabase\n  .from('klienci')\n  .delete()\n  .eq('id', id)", 1],
    ['await prisma.klient.deleteMany({ where })', 1],
    ["await supabase.storage.from('pliki').remove([sciezka])", 1],
    ['await db.execute(sql`DELETE FROM klienci`)', 1],
    ['next.delete(id)\nnowySet.delete(x)\nheaders.delete(nazwa)\nthis.wgPytania.delete(id)\nkategorieService.delete(id)\napi.delete(`/klienci/${id}`)', 0],
    ['// db.delete(klienci)\nconst klasa = "truncate text-sm"\nlista.remove(el)', 0],
  ])) assert.equal(miejsca(kod), ile, kod)
})

test('kasowanie danych: obszar z liczba miejsc i zdanie o cofnieciu; przeniesiony kod, test i maszyneria .claude/ nie licza sie', () => {
  const kasuje = 'await tx.delete(sesje).where(x)'
  const r = ocenRyzyko([zmiana('src/retencja.ts', [`+${kasuje}`, '+await tx.delete(proby)']), zmiana('src/retencja.test.ts', [`+${kasuje}`]), zmiana('.claude/scripts/a.mjs', [`+${kasuje}`])], () => false)
  assert.deepEqual(r.obszary.map((o) => [o.obszar, o.pliki]), [['kasowanie danych', ['src/retencja.ts']]])
  assert.match(r.obszary[0].opis, /nowych miejsc: 2/)
  assert.match(r.cofniecie.join('\n'), /nie odtworzy tego, co kod już usunął/)
  assert.deepEqual(obszary([zmiana('src/stary.ts', [`-  ${kasuje}`]), zmiana('src/nowy.ts', [`+${kasuje}`])]), [])
})
