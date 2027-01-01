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

const KOLUMNY = "import { pgTable, varchar, timestamp } from 'drizzle-orm/pg-core'\n"
test('schemat Drizzle: krotszy limit tekstu obcina dane, dluzszy nie; kolumna przeniesiona do wspolnego obiektu nie jest usunieta', () => {
  const tabela = (/** @type {string} */ k) => ({ 'src/db/schema/a.ts': `${KOLUMNY}export const a = pgTable('a', { ${k} })\n` })
  const opis = (/** @type {Record<string, string>} */ przed, /** @type {Record<string, string>} */ po) => pr(przed, po).obszary[0].opis
  assert.match(opis(tabela("n: varchar('n', { length: 50 })"), tabela("n: varchar('n', { length: 10 })")), /typ kolumny a\.n \(length 50 → 10\)/)
  assert.match(opis(tabela("n: varchar('n', { length: 50 })"), tabela("n: varchar('n', { length: 90 })")), /Nie usuwa tabel ani kolumn/)
  const daty = "utworzono: timestamp('utworzono')"
  assert.match(opis(tabela(daty), { 'src/db/schema/daty.ts': `${KOLUMNY}export const daty = { ${daty} }\n`, ...tabela('...daty') }), /Nie usuwa tabel ani kolumn/)
  assert.match(opis(tabela(daty), tabela('...zPaczki')), /kolumna a\.utworzono \(albo przeniesiona do wspólnego obiektu: sprawdź\)/)
})

test('schemat Drizzle: zwykly skrypt w katalogu migrate nie zaslania usunietej kolumny', () => {
  const r = pr({ 'src/db/schema/klienci.ts': TABELE }, { 'src/db/schema/klienci.ts': TABELE.replace(/ {4}telefon.*\n/, ''), 'scripts/migrate/uzupelnij.ts': 'console.log(1)\n' })
  assert.deepEqual(r.obszary.map((o) => o.obszar), ['migracje bazy', 'schemat bazy'])
  assert.match(r.obszary[1].opis, /kolumna klienci\.telefon/)
  assert.match(r.cofniecie.join('\n'), /kopia bazy/)
})

/** @param {string} przed @param {string} po */
const kasowanie = (przed, po) => noweKasowania([{ plik: 'src/a.ts', przed, po }]).map((k) => [k.nowe, k.zmienione])[0] ?? [0, 0]

test('kasowanie danych w kodzie: Drizzle, lancuch w kilku liniach, Supabase, Prisma, Kysely, magazyn plikow i surowy SQL', () => {
  for (const [kod, ile] of /** @type {[string, number][]} */ ([
    ['await tx.delete(sesje).where(eq(sesje.id, id))\nawait this.db.delete(schema.klienci)', 2],
    ['await tx\n    .delete(wnioski)\n    .where(x)', 1],
    ['import { klienci } from "@/db/schema"\nawait db.transaction(async (t) => t.delete(klienci))\nawait getDb().delete(klienci)\nawait polaczenie.delete(klienci)', 3],
    ["await supabase\n  .from('klienci')\n  .delete()\n  .eq('id', id)", 1],
    ['await prisma.klient.deleteMany({ where })\nawait prisma.klient.delete({ where: { id } })', 2],
    ["await db.deleteFrom('klienci').execute()", 1],
    ["await supabase.storage.from('pliki').remove([sciezka])", 1],
    ['await db.execute(sql`DELETE FROM klienci`)\nawait db.execute(sql`truncate ${klienci}`)\nawait pool.query("delete from klienci where id = $1")', 3],
    ['next.delete(id)\nnowySet.delete(x)\nheaders.delete(nazwa)\nthis.wgPytania.delete(id)\nkategorieService.delete(id)\napi.delete(`/klienci/${id}`)\ncacheDb.delete(klucz)\nklient\n  .delete(adres)', 0],
    ['// db.delete(klienci)\nconst klasa = "truncate text-sm"\nlista.remove(el)\nconst p = <button>Delete from cart</button>', 0],
    ["await supabase.storage.from('a').upload(x)\ncache.remove(f.id)", 0],
  ])) assert.deepEqual(kasowanie('', kod), [ile, 0], kod)
})

test('kasowanie danych: usuniety albo inny warunek jest zmiana, sam uklad wierszy i przeniesienie do innego pliku nie', () => {
  const kod = 'await db.delete(sesje).where(eq(sesje.id, id))\n'
  assert.deepEqual(kasowanie(kod, 'await db.delete(sesje)\n'), [0, 1])
  assert.deepEqual(kasowanie(kod, kod.replace('eq(', 'ne(')), [0, 1])
  assert.deepEqual(kasowanie(kod, 'await db\n  .delete(sesje)\n  .where(\n    eq(sesje.id, id),\n  )\n'), [0, 0])
  assert.deepEqual(noweKasowania([{ plik: 'src/stary.ts', przed: kod, po: '' }, { plik: 'src/nowy.ts', przed: '', po: kod }]), [])
})

test('kasowanie danych w PR: obszar z liczba miejsc i zdanie o cofnieciu; test i maszyneria .claude/ nie licza sie', () => {
  const kasuje = 'await tx.delete(sesje).where(x)\n'
  const r = pr({ 'src/a.ts': kasuje }, { 'src/a.ts': 'await tx.delete(sesje)\n', 'src/retencja.ts': 'await tx.delete(proby)\nawait tx.delete(zgody)\n', 'src/retencja.test.ts': kasuje, '.claude/scripts/a.mjs': kasuje })
  assert.deepEqual(r.obszary.map((o) => [o.obszar, o.pliki]), [['kasowanie danych', ['src/a.ts', 'src/retencja.ts']]])
  assert.match(r.obszary[0].opis, /nowych miejsc: 2, ze zmienionym warunkiem: 1/)
  assert.match(r.cofniecie.join('\n'), /nie odtworzy tego, co kod już usunął/)
})
