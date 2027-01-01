// Walidacja planu technicznego przed generowaniem docs/active/ (PLAN-POPRAWY P13): kazda regula ma test na podlozonym
// zlym planie, a fixture z kompletnym planem przechodzi bez bledow.
//
// Uruchomienie:  node --test .claude/scripts/plan/__tests__/walidacja-planu.test.mjs

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { chronionePlikiPlanu } from '../chronione.mjs'
import { parsujPlan } from '../plan-techniczny.mjs'
import { liczLinieKodu } from '../budzet-pliku.mjs'
import { KOMENDY_CLI, PROG_ESLINT, bladBrakuFastCheck, rozmiarIu, rozmiarZadania, sprawdzPlan, uwagaBrakuE2e, uwagiBrakuWlasnosci, uwagiRozmiaruFaz } from '../walidacja-planu.mjs'
import { zadanieZPlanu } from '../zadanie.mjs'
import { dopiszFazy, zRozmiaremZadania } from './fixtures/duzy-plan.mjs'
import { PROFIL } from '../../stack/profil.mjs'

// Katalogi seedow i runnerow E2E z profilu stacku (IU-1.7); fixture niesie sciezki web (e2e/seeds/) — test przechodzi na kazdym
// wariancie profilu.
const { katalogSeedow: SEEDY, katalogRunnerow: RUNNERY } = PROFIL.e2e
const FIXTURE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/plan-techniczny.md'), 'utf8').replaceAll('e2e/seeds/', `${SEEDY}/`)

/** @param {number} n @returns {string} n linii kodu */
const linie = (n) => 'const x = 1\n'.repeat(n)

/** @param {Record<string, string>} [dodatkowe] @returns {string} projekt z plikami, na ktore wskazuje fixture */
function projekt(dodatkowe = {}) {
  const korzen = mkdtempSync(join(tmpdir(), 'walidacja-planu-'))
  const pliki = {
    'docs/DESIGN.md': '#\n',
    'docs/plans/publikacja-ofert-figma/SPEC.md': '#\n',
    'docs/plans/publikacja-ofert-figma/lista-ofert.png': 'png',
    'src/services/oferty-service.ts': linie(12),
    'src/features/oferty/components/lista-ofert.tsx': linie(8),
    '.env.e2e': 'X=1\n',
    'docs/brainstorms/2026-10-01-publikacja-ofert-requirements.md': '# Wymagania\n',
    'docs/operator/publikacja-ofert-przygotowanie.md': '# Przygotowanie\n',
    // Stack z plikiem flow (D17): flow scenariuszy fixture'u są już w repo; wymaganie sprawdza stacks/expo/__tests__/sloty-tekstowe.test.mjs.
    ...Object.fromEntries((PROFIL.e2e.plikFlow ? ['publikacja-oferty', 'oferta-publiczna'] : []).map((f) => [PROFIL.e2e.plikFlow?.replace('<flow>', f) ?? '', 'appId: x\n'])),
    ...dodatkowe,
  }
  for (const [sciezka, tresc] of Object.entries(pliki)) {
    mkdirSync(dirname(join(korzen, sciezka)), { recursive: true })
    writeFileSync(join(korzen, sciezka), tresc)
  }
  return korzen
}

/**
 * @param {string} md
 * @param {Record<string, string>} [dodatkowe]
 * @returns {{ bledy: string[], uwagi: string[] }}
 */
function sprawdz(md, dodatkowe) {
  const korzen = projekt(dodatkowe)
  try {
    return sprawdzPlan(parsujPlan(md), korzen)
  } finally {
    rmSync(korzen, { recursive: true, force: true })
  }
}

/** @param {string} z @param {string} na @returns {string} fixture z jedna podmiana (podmiana musi trafic) */
function zmien(z, na, md = FIXTURE) {
  assert.ok(md.includes(z), `fixture nie zawiera: ${z}`)
  return md.replace(z, na)
}

const WIERSZ_SERWISU = '| Modyfikuj | `src/services/oferty-service.ts` | 12 → 60 | — | zostaje |'

test('kompletny plan z fixture przechodzi bez bledow i uwag', () => {
  assert.deepEqual(sprawdz(FIXTURE), { bledy: [], uwagi: [] })
})

test('IU z lista plikow zamiast tabeli (dlugosc, przyrost, werdykt) jest odrzucony', () => {
  const md = zmien(`| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |
|---|---|---|---|---|
| Modyfikuj | \`src/features/oferty/components/lista-ofert.tsx\` | 8 → 40 | — | zostaje |
| Test (unit) | \`src/features/oferty/components/lista-ofert.test.tsx\` | 0 → 50 | — | nowy |`,
  '- Modyfikuj: `src/features/oferty/components/lista-ofert.tsx`\n- Test (unit): `src/features/oferty/components/lista-ofert.test.tsx`')
  assert.deepEqual(sprawdz(md).bledy, ['IU-2: pole Pliki bez tabeli (Akcja | Plik | Linie dziś → po | Wymiary | Werdykt)'])
})

test('IU bez plikow jest odrzucony: bootstrap uznalby faze za wykonana bez kodu', () => {
  const md = zmien('**Pliki:**\n\n| Akcja | Plik | Linie dziś → po | Wymiary | Werdykt |\n|---|---|---|---|---|\n| Stwórz | `src/pages/oferta-publiczna.tsx` | 0 → 90 | — | nowy |\n'
    + '| Stwórz | `src/hooks/use-oferta-publiczna.ts` | 0 → 40 | — | nowy |\n| Test (unit) | `src/hooks/use-oferta-publiczna.test.ts` | 0 → 60 | — | nowy |\n', '')
  assert.ok(sprawdz(md).bledy.includes('IU-3: brak plików w polu Pliki'))
})

test('scenariusz [Unit] bez pliku testu w tabeli jest odrzucony (blok regul i D10 liczony z pola Pliki)', () => {
  const md = zmien('| Test (unit) | `src/services/oferty-service.test.ts` | 0 → 80 | — | nowy |\n', '')
  assert.deepEqual(sprawdz(md).bledy, ['IU-1: scenariusze [Unit] bez pliku testu w polu Pliki'])
})

test('Modyfikuj na plik, ktorego nie ma w repo, jest odrzucony', () => {
  const md = zmien(WIERSZ_SERWISU, '| Modyfikuj | `src/services/brak-service.ts` | 12 → 60 | — | zostaje |')
  assert.deepEqual(sprawdz(md).bledy, ['IU-1: Modyfikuj `src/services/brak-service.ts` — pliku nie ma w repo ani we wcześniejszej jednostce planu'])
})

// Exam Platform 2026-12-30: plan kazal zmienic knip.json, hook zatrzymal buildera i autopilot stanal w srodku zadania.
test('chroniony plik w tabeli: blad przed startem autopilota, w zadaniu w toku uwaga; pierwsze utworzenie konfiguracji przechodzi', () => {
  const zWierszem = zmien(WIERSZ_SERWISU, `${WIERSZ_SERWISU}\n| Modyfikuj | \`knip.json\` | 1 → 2 | — | zostaje |`)
  const { bledy } = sprawdz(zWierszem, { 'knip.json': '{}\n' })
  assert.equal(bledy.length, 1)
  assert.match(bledy[0], /^IU-1: `knip\.json` zmienia tylko operator .*checklisty operatora/)
  const korzen = projekt({ 'knip.json': '{}\n' })
  try {
    const wToku = sprawdzPlan(parsujPlan(zWierszem), korzen, { zadanieWToku: true })
    assert.deepEqual([wToku.bledy, wToku.uwagi.filter((u) => u.includes('knip.json')).length], [[], 1])
  } finally {
    rmSync(korzen, { recursive: true, force: true })
  }
  assert.deepEqual(sprawdz(zmien(WIERSZ_SERWISU, `${WIERSZ_SERWISU}\n| Stwórz | \`knip.json\` | 0 → 2 | — | nowy |`)).bledy, [])
})

test('konfiguracja bramki utworzona w jednej jednostce i zmieniana w nastepnej: blad z nazwa pierwszej', () => {
  const plan = parsujPlan(FIXTURE)
  const jednostki = plan.fazy.flatMap((f) => f.iu)
  const wiersz = { akcja: 'Stwórz', sciezka: 'knip.json', dzis: 0, po: 2, wymiary: '—', werdykt: 'nowy' }
  const { wiersze } = chronionePlikiPlanu(jednostki.slice(0, 2).map((iu) => ({ ...iu, pliki: [wiersz] })), '/nie-ma-takiego-projektu')
  assert.equal(wiersze.length, 1)
  assert.match(wiersze[0], new RegExp(`^${jednostki[1].id}: .knip\\.json. tworzy już ${jednostki[0].id}`))
})

test('chroniony plik: maszyneria .claude/ i zatwierdzony test akceptacyjny tez sa bledem; wylaczenie hooka w sesji nic nie zmienia', () => {
  const akceptacja = { '.claude/akceptacja.json': '{ "pliki": [{ "plik": "tests/akceptacja/a.test.ts" }] }\n', 'tests/akceptacja/a.test.ts': linie(3), '.claude/settings.json': '{}\n' }
  const wiersze = '\n| Modyfikuj | `.claude/settings.json` | 1 → 2 | — | zostaje |\n| Modyfikuj | `tests/akceptacja/a.test.ts` | 3 → 4 | — | zostaje |'
  process.env.CLAUDE_BLOKADY_BRAMEK = 'wylaczone'
  try {
    const { bledy } = sprawdz(zmien(WIERSZ_SERWISU, WIERSZ_SERWISU + wiersze), akceptacja)
    assert.equal(bledy.length, 2)
    assert.match(bledy[1], /zatwierdzony test akceptacyjny/)
  } finally {
    delete process.env.CLAUDE_BLOKADY_BRAMEK
  }
})

test('chroniony plik tylko w opisie jednostki: uwaga, a zdanie o braku zmiany jej nie daje', () => {
  const zOpisem = (/** @type {string} */ zdanie) => zmien('**Podejście:**', `**Podejście:** ${zdanie}\n`)
  const uwagi = (/** @type {string} */ zdanie) => sprawdz(zOpisem(zdanie), { 'knip.json': '{}\n' }).uwagi.filter((u) => u.includes('knip.json'))
  assert.equal(uwagi('Skrypt dostaje wpis wejścia w `knip.json`.').length, 1)
  assert.deepEqual(uwagi('Plik `knip.json` zostaje bez zmian.'), [])
})

test('dlugosc "dzis" rozjechana z plikiem o wiecej niz 20% i 10 linii jest odrzucona z faktyczna liczba', () => {
  const wynik = sprawdz(FIXTURE, { 'src/services/oferty-service.ts': linie(40) })
  assert.deepEqual(wynik.bledy, ['IU-1: `src/services/oferty-service.ts` ma 40 linii kodu (bez pustych i komentarzy, jak ESLint), tabela podaje 12'])
})

test(`plik kodu powyzej ${PROG_ESLINT} linii po zmianie jest odrzucony (prog ESLint max-lines)`, () => {
  const md = zmien(WIERSZ_SERWISU, '| Modyfikuj | `src/services/oferty-service.ts` | 12 → 400 | powody zmiany: 3 | zostaje |')
  assert.match(sprawdz(md).bledy.join('\n'), /IU-1: `src\/services\/oferty-service\.ts` po zmianie 400 linii > 360/)
  // Pliku testow prog nie obejmuje (audyt testow 25.12.2026: limit konczyl sie drugim plikiem z kopia przygotowania).
  assert.deepEqual(sprawdz(zmien('`src/services/oferty-service.test.ts` | 0 → 80 |', '`src/services/oferty-service.test.ts` | 0 → 900 |')).bledy, [])
})

test('plik kodu 301–360 linii po zmianie wymaga ocenionych wymiarow; z wymiarami przechodzi', () => {
  const bez = zmien(WIERSZ_SERWISU, '| Modyfikuj | `src/services/oferty-service.ts` | 12 → 330 | — | zostaje |')
  assert.deepEqual(sprawdz(bez).bledy, ['IU-1: `src/services/oferty-service.ts` po zmianie 330 linii > 300 — oceń wymiary (powody zmiany, eksporty między warstwami, importy z wielu domen, test-lustro, reguła 5 s)'])
  const z = zmien(WIERSZ_SERWISU, '| Modyfikuj | `src/services/oferty-service.ts` | 12 → 330 | powody zmiany: 1; eksporty tylko do warstwy danych | zostaje |')
  assert.deepEqual(sprawdz(z).bledy, [])
})

test('plik SQL i markdown nie podlega progowi linii kodu', () => {
  const md = zmien('| 0 → 25 |', '| 0 → 900 |')
  assert.deepEqual(sprawdz(md).bledy, [])
})

test('werdykt "wydziel" bez wiersza Stwórz nowego modulu jest odrzucony', () => {
  const md = zmien(`| Stwórz | \`src/pages/oferta-publiczna.tsx\` | 0 → 90 | — | nowy |
| Stwórz | \`src/hooks/use-oferta-publiczna.ts\` | 0 → 40 | — | nowy |`,
  '| Modyfikuj | `src/features/oferty/components/lista-ofert.tsx` | 40 → 30 | powody zmiany: 2 | wydziel `oferta-publiczna` przed dodaniem strony |')
  assert.deepEqual(sprawdz(md).bledy, ['IU-3: werdykt „wydziel” bez wiersza Stwórz dla nowego modułu'])
})

test('fazy: litera zamiast numeru, luka w numeracji, faza bez IU i bez "Zależy od", IU poza faza', () => {
  assert.deepEqual(sprawdz(zmien('### Faza 2 — Przycisk na liście', '### Faza B — Przycisk na liście')).bledy,
    ['faza „B”: numeracja faz liczbami od 1 bez luk (1, 2, …)'])
  assert.deepEqual(sprawdz(zmien('### Faza 2 — Przycisk na liście', '### Faza 3 — Przycisk na liście')).bledy,
    ['faza 3: numeracja faz liczbami od 1 bez luk (1, 2, …)'])
  assert.deepEqual(sprawdz(zmien('**Zależy od:** Faza 1\n', '')).bledy, ['faza 2: brak linii „Zależy od:”'])
  const pusta = zmien('## Ryzyka i zależności', '### Faza 3 — Pusta\n\n**Zależy od:** Faza 2\n\n## Ryzyka i zależności')
  assert.deepEqual(sprawdz(pusta).bledy, ['faza 3: brak Implementation Units'])
  const bezFazy = zmien('### Faza 1 — Status i zapis\n\n**Zależy od:** Brak\n**Równolegle z:** — *(opcjonalne)*\n\n', '')
  assert.deepEqual(sprawdz(bezFazy).bledy,
    ['faza 2: numeracja faz liczbami od 1 bez luk (1, 2, …)', 'IU-1: jednostka poza nagłówkiem „### Faza N — nazwa”'])
})

test('Delegate to: brak albo agent spoza builderow jest odrzucony', () => {
  assert.deepEqual(sprawdz(zmien('**Delegate to:** feature-builder-ui', '**Delegate to:** general-purpose')).bledy,
    ['IU-2: Delegate to „general-purpose” — dozwolone feature-builder-ui | feature-builder-data | feature-builder-fullstack'])
  assert.deepEqual(sprawdz(zmien('**Delegate to:** feature-builder-fullstack\n', '')).bledy,
    ['IU-3: Delegate to „” — dozwolone feature-builder-ui | feature-builder-data | feature-builder-fullstack'])
})

test('scenariusze: bez typu, [E2E] bez identyfikatora flow, nieznany seed, ten sam flow dwa razy', () => {
  assert.deepEqual(sprawdz(zmien('- [Unit] hook dla szkicu zwraca brak oferty', '- hook dla szkicu zwraca brak oferty')).bledy,
    ['IU-3: scenariusz bez typu [Unit] / [Własność] / [E2E] / [Manual]: „hook dla szkicu zwraca brak oferty”'])
  assert.deepEqual(sprawdz(zmien('- [E2E] `oferta-publiczna` (seed', '- [E2E] oferta publiczna (seed')).bledy,
    ['IU-3: [E2E] bez identyfikatora flow w backtickach na początku linii'])
  assert.deepEqual(sprawdz(zmien(`\`oferta-publiczna\` (seed: ${SEEDY}/publikacja-oferty-seed.sql)`, `\`oferta-publiczna\` (seed: ${SEEDY}/brak-seed.sql)`)).bledy,
    [`IU-3: seed ${SEEDY}/brak-seed.sql — nie ma go w polu Pliki (Stwórz (e2e seed)) ani w repo`])
  assert.deepEqual(sprawdz(zmien('- [E2E] `oferta-publiczna`', '- [E2E] `publikacja-oferty`')).bledy,
    ['IU-3: flow `publikacja-oferty` ma już linię [E2E] w IU-2 — jeden scenariusz = jedna linia'])
})

test('weryfikacja: [Manual], bez komendy CLI, [E2E] bez runnera i runner bedacy scenariuszem sa odrzucone; runner w tekscie przechodzi', () => {
  const typecheck = '- `pnpm typecheck` przechodzi bez błędów\n\n### Faza 2'
  assert.deepEqual(sprawdz(zmien(typecheck, '- [Manual] operator klika przycisk\n\n### Faza 2')).bledy,
    ['IU-1: Weryfikacja [Manual] — kroki człowieka idą do Operator checklist albo Scenariusze testowe'])
  assert.deepEqual(sprawdz(zmien(typecheck, '- typecheck przechodzi bez błędów\n\n### Faza 2')).bledy,
    [`IU-1: Weryfikacja „typecheck przechodzi bez błędów” bez komendy w backtickach z listy, którą uruchamia scribe (${KOMENDY_CLI.join(', ')}, grep, rg, ls, test, ./skrypt, *.sh, *.mjs) — krok człowieka idzie do Operator checklist`])
  for (const komenda of ['`tsc`', '`supabase test db`', '`psql "$SUPABASE_E2E_DB_URL" -c "select 1"`', '`./skrypty/sprawdz.sh`', '`node skrypty/x.mjs`']) {
    assert.deepEqual(sprawdz(zmien(typecheck, `- ${komenda} przechodzi\n\n### Faza 2`)).bledy, [], komenda)
  }
  // Zmiana kontraktu (P13 S2): runner z katalogu runnerow E2E bez [E2E] scribe uruchomilby bez srodowiska e2e — blad, nie zwykla komenda.
  assert.equal(sprawdz(zmien(typecheck, `- \`./${RUNNERY}/sprawdz.sh\` przechodzi\n\n### Faza 2`)).bledy.length, 1)
  assert.equal(sprawdz(zmien(typecheck, '- `test-utils.ts` istnieje\n\n### Faza 2')).bledy.length, 1)
  const runner = '- [E2E] `e2e/run-all.sh` — wszystkie flow zielone'
  assert.deepEqual(sprawdz(zmien(runner, '- [E2E] `publikacja-oferty` — oferta opublikowana')).bledy,
    ['IU-2: Weryfikacja [E2E] „`publikacja-oferty` — oferta opublikowana” — tylko runner .sh w backtickach, niebędący scenariuszem'])
  assert.deepEqual(sprawdz(zmien(runner, '- [E2E] `e2e/publikacja-oferty.sh` — oferta opublikowana')).bledy,
    ['IU-2: Weryfikacja [E2E] `e2e/publikacja-oferty.sh` to scenariusz z linii [E2E] — drugi przebieg tego samego flow'])
  assert.deepEqual(sprawdz(zmien(runner, '- [E2E] runner `e2e/run-all.sh` — wszystkie flow zielone')).bledy, [])
})

test('seed w tabeli poza <katalog seedow>/*-seed.sql jest odrzucony', () => {
  const md = zmien(`| Stwórz (e2e seed) | \`${SEEDY}/publikacja-oferty-seed.sql\` |`, '| Stwórz (e2e seed) | `supabase/seed.sql` |')
  assert.ok(sprawdz(md).bledy.includes(`IU-1: seed \`supabase/seed.sql\` poza wzorcem ${SEEDY}/<flow>-seed.sql`))
})

test('frontmatter: brak pol kontekstu designerskiego i nieistniejacy SPEC sa odrzucone', () => {
  assert.deepEqual(sprawdz(zmien('operator_prep: ./docs/operator/publikacja-ofert-przygotowanie.md\n', '')).bledy,
    ['frontmatter: brak pola operator_prep (ścieżka albo null)'])
  assert.deepEqual(sprawdz(zmien('figma_spec: ./docs/plans/publikacja-ofert-figma/SPEC.md', 'figma_spec: ./docs/plans/brak/SPEC.md')).bledy,
    ['frontmatter: figma_spec ./docs/plans/brak/SPEC.md — plik nie istnieje'])
})

test('frontmatter: mapa_kodu jest opcjonalna, a podana sciezka musi istniec', () => {
  const pole = 'operator_prep: ./docs/operator/publikacja-ofert-przygotowanie.md'
  assert.deepEqual(sprawdz(zmien(pole, `${pole}\nmapa_kodu: ./docs/plans/publikacja-ofert-figma/SPEC.md`)).bledy, [])
  // Dwie mapy (dwoch agentow przy szkicu ponad 6 faz): pole wskazuje folder.
  assert.deepEqual(sprawdz(zmien(pole, `${pole}\nmapa_kodu: ./docs/plans/publikacja-ofert-figma/`)).bledy, [])
  assert.deepEqual(sprawdz(zmien(pole, `${pole}\nmapa_kodu: ./docs/plans/brak-badania/mapa-kodu.md`)).bledy,
    ['frontmatter: mapa_kodu ./docs/plans/brak-badania/mapa-kodu.md — plik mapy kodu nie istnieje'])
})

test('plan z [E2E] bez .env.e2e i bez checklisty przygotowania jest odrzucony', () => {
  const md = zmien('operator_prep: ./docs/operator/publikacja-ofert-przygotowanie.md', 'operator_prep: null')
  const korzen = projekt()
  try {
    rmSync(join(korzen, '.env.e2e'))
    assert.deepEqual(sprawdzPlan(parsujPlan(md), korzen).bledy,
      ['plan ma scenariusze [E2E], a projekt nie ma .env.e2e — pozycja setupu w checkliście przygotowania (operator_prep) albo [E2E] → [Manual]'])
  } finally {
    rmSync(korzen, { recursive: true, force: true })
  }
})

const UWAGA_MIGRACJI = 'IU-3: opis wspomina migrację, a pole Pliki nie ma pliku w supabase/migrations/'
const Z_MIGRACJA_W_OPISIE = zmien('- Strona czyta ofertę przez hook, szkic zwraca 404.', '- Strona czyta ofertę przez hook; nowa kolumna wymaga migracji.')

// Projekt fixture'u nie ma katalogu supabase/ na dysku: pierwsza migracje tworzy plan (IU-1) i to ona jest sygnalem Supabase.
test('IU opisujace migracje bez pliku migracji w tabeli dostaje uwage (nie blad), takze gdy pierwsza migracje projektu tworzy plan', () => {
  assert.deepEqual(sprawdz(Z_MIGRACJA_W_OPISIE), { bledy: [], uwagi: [UWAGA_MIGRACJI] })
})

// Znaleziska 2026-11-02 pkt 31 (dashboard: Vite w frontend/, migracje Pythona w backend/): uwaga „nie ma pliku w supabase/migrations/”
// byla falszywa. Sygnal Supabase: katalog supabase/, migracja Supabase w planie albo @supabase/supabase-js w package.json.
test('uwaga o migracji tylko w projekcie z Supabase: bez sygnalu jej nie ma; katalog supabase/ albo zaleznosc w package.json ja przywraca', () => {
  const md = zmien('`supabase/migrations/20261007120000_status_oferty.sql`', '`backend/migrations/0007_status_oferty.sql`', Z_MIGRACJA_W_OPISIE)
  const zaleznosc = JSON.stringify({ dependencies: { '@supabase/supabase-js': '2.50.0' } })
  assert.deepEqual(sprawdz(md), { bledy: [], uwagi: [] }, 'bez sygnalu')
  // Punkt 55 (26): kazda paczka @supabase/* i manifest do trzech poziomow to sygnal (wczesniej: tylko supabase-js, pierwszy poziom).
  assert.deepEqual(sprawdz(md, { 'frontend/package.json': JSON.stringify({ dependencies: { '@supabase/ssr': '0.6.1' } }) }).uwagi, [UWAGA_MIGRACJI], 'inna paczka @supabase/* tez')
  assert.deepEqual(sprawdz(md, { 'supabase/config.toml': 'project_id = "x"\n' }).uwagi, [UWAGA_MIGRACJI], 'katalog supabase/')
  assert.deepEqual(sprawdz(md, { 'package.json': zaleznosc }).uwagi, [UWAGA_MIGRACJI], 'package.json w korzeniu')
  assert.deepEqual(sprawdz(md, { 'frontend/package.json': zaleznosc }).uwagi, [UWAGA_MIGRACJI], 'pakiet pierwszego poziomu')
  assert.deepEqual(sprawdz(md, { 'apps/web/package.json': zaleznosc }).uwagi, [UWAGA_MIGRACJI], 'pakiet glebiej niz pierwszy poziom')
  assert.deepEqual(sprawdz(md, { 'a/b/c/d/package.json': zaleznosc }).uwagi, [], 'ponad trzy poziomy — bez sygnalu')
})

// vibersi etap 6a IU-3: „test pilnuje zgodności kodów z migracją” przy CHECK-ach w migracji IU-1 dawało uwagę — linia z numerem
// migracji z innej IU planu albo z dysku to odwołanie, nie nowa migracja.
test('IU odwolujaca sie do migracji z innej IU albo z repo po numerze — bez uwagi; nieznany numer — uwaga zostaje', () => {
  const odwolanie = (/** @type {string} */ numer) => zmien('- Strona czyta ofertę przez hook, szkic zwraca 404.', `- Strona czyta ofertę przez hook; test pilnuje zgodności statusów z migracją ${numer}.`)
  assert.deepEqual(sprawdz(odwolanie('20261007120000')).uwagi, [], 'migracja IU-1 tego planu')
  assert.deepEqual(sprawdz(odwolanie('20250101090000')).uwagi, [UWAGA_MIGRACJI], 'numer bez pliku w planie i w repo')
  assert.deepEqual(sprawdz(odwolanie('20250101090000'), { 'supabase/migrations/20250101090000_oferty.sql': 'select 1;\n' }).uwagi, [], 'migracja z repo')
})

test('origin wskazujacy nieistniejacy plik w repo dostaje uwage; wartosc spoza repo nie', () => {
  const brak = zmien('origin: docs/brainstorms/2026-10-01-publikacja-ofert-requirements.md', 'origin: docs/brainstorms/brak-requirements.md#etap-2')
  assert.deepEqual(sprawdz(brak).uwagi, ['frontmatter: origin docs/brainstorms/brak-requirements.md#etap-2 — plik nie istnieje (popraw origin)'])
  assert.deepEqual(sprawdz(zmien('origin: docs/brainstorms/2026-10-01-publikacja-ofert-requirements.md', 'origin: sesja /zroastuj-mnie 2026-10-01')).uwagi, [])
})

test('znacznik [E2E], [Manual], Operator: albo [P2] w tresci pozycji jest odrzucony — zmienilby liczniki grepow konsumentow', () => {
  const wer = sprawdz(zmien('- `pnpm typecheck` przechodzi bez błędów\n\n### Faza 2', '- `pnpm typecheck` przechodzi; scenariusze [E2E] uruchamia tester\n\n### Faza 2')).bledy
  assert.deepEqual(wer, ['IU-1: „`pnpm typecheck` przechodzi; scenariusze [E2E] uruchamia tester” zawiera znacznik [E2E] poza początkiem pozycji — grepy prechecku, testera i completion-gate liczą linie po znaczniku; napisz to słowami'])
  const e2e = sprawdz(zmien('zrób screenshot → oferta ma status', 'sprawdź komunikat „Operator: brak uprawnień” → oferta ma status')).bledy
  assert.match(e2e.join('\n'), /IU-2: .* zawiera znacznik Operator:/)
  const oper = sprawdz(zmien('- [ ] Projektant akceptuje wygląd przycisku na liście', '- [ ] Projektant sprawdza scenariusz [E2E] na produkcji')).bledy
  assert.match(oper.join('\n'), /IU-2: .* zawiera znacznik \[E2E\]/)
})

test('problemy parsera (lista wcieta bez rodzica) i powtorzony numer IU to bledy; luka w numeracji to uwaga', () => {
  assert.match(sprawdz(zmien('- [Unit] hook dla szkicu zwraca brak oferty', '  - [Unit] hook dla szkicu zwraca brak oferty')).bledy.join('\n'),
    /IU-3: linia \d+: pole „scenariusze testowe” — pozycja poza zapisem/)
  assert.deepEqual(sprawdz(zmien('- [ ] **IU-3: Adres publiczny oferty**', '- [ ] **IU-2: Adres publiczny oferty**')).bledy,
    ['IU-2: numer jednostki powtórzony — każda IU ma własny numer (odnośniki IU-K w zadaniach)'])
  assert.deepEqual(sprawdz(zmien('- [ ] **IU-3: Adres publiczny oferty**', '- [ ] **IU-4: Adres publiczny oferty**')),
    { bledy: [], uwagi: ['numeracja IU z luką albo poza kolejnością (IU-1, IU-2, IU-4) — dopuszczalne, odnośniki IU-K zostają'] })
})

test('Modyfikuj pliku tworzonego przez wczesniejsza jednostke planu przechodzi; "dzis" porownane z jej "po"', () => {
  const dodaj = '| Test (unit) | `src/hooks/use-oferta-publiczna.test.ts` | 0 → 60 | — | nowy |'
  const ok = zmien(dodaj, `${dodaj}\n| Modyfikuj | \`src/services/oferty-statusy.ts\` | 15 → 25 | — | zostaje |`)
  assert.deepEqual(sprawdz(ok).bledy, [])
  const zle = zmien(dodaj, `${dodaj}\n| Modyfikuj | \`src/services/oferty-statusy.ts\` | 80 → 90 | — | zostaje |`)
  assert.deepEqual(sprawdz(zle).bledy, ['IU-3: `src/services/oferty-statusy.ts` — tabela podaje dziś 80, a wcześniejsza jednostka planu kończy na 15'])
})

test('bez regul wzgledem repo (bramka po fazie 1): plik zmieniony przez faze nie daje bledu "dzis"', () => {
  const korzen = projekt({ 'src/services/oferty-service.ts': linie(60) })
  try {
    assert.equal(sprawdzPlan(parsujPlan(FIXTURE), korzen).bledy.length, 1)
    assert.deepEqual(sprawdzPlan(parsujPlan(FIXTURE), korzen, { wzgledemRepo: false }).bledy, [])
  } finally {
    rmSync(korzen, { recursive: true, force: true })
  }
})

// Znaleziska 2026-11-02 pkt 33 (dashboard E2, faza 6): IU usuwala plik importowany przez plik zmieniany dopiero w pozniejszej IU.
// Skan importerow czyta repo, wiec bramka gotowosci (wzgledemRepo=false, takze po wykonanych fazach) go nie robi.
test('wiersz Usuń pliku z importerem zmienianym w pozniejszej IU daje uwage (nie blad); bez regul wzgledem repo — bez uwagi', () => {
  const md = zmien(WIERSZ_SERWISU, `${WIERSZ_SERWISU}\n| Usuń | \`src/services/stary-serwis.ts\` | 3 → — | — | — |`)
  const korzen = projekt({
    'src/services/stary-serwis.ts': linie(3),
    'src/features/oferty/components/lista-ofert.tsx': `import { stary } from '../../../services/stary-serwis'\n${linie(7)}`,
  })
  try {
    execFileSync('git', ['-C', korzen, 'init', '-q'])
    execFileSync('git', ['-C', korzen, 'add', '.'])
    const w = sprawdzPlan(parsujPlan(md), korzen)
    assert.deepEqual(w.bledy, [])
    assert.equal(w.uwagi.length, 1)
    assert.match(w.uwagi[0], /^IU-1: Usuń `src\/services\/stary-serwis\.ts` — importerzy, których plan nie zmienia do tej IU: `src\/features\/oferty\/components\/lista-ofert\.tsx` \(plan zmienia go dopiero w IU-2\)/)
    assert.deepEqual(sprawdzPlan(parsujPlan(md), korzen, { wzgledemRepo: false }), { bledy: [], uwagi: [] })
  } finally {
    rmSync(korzen, { recursive: true, force: true })
  }
})

test('liczLinieKodu: jak ESLint max-lines — bez pustych linii i linii samego komentarza', () => {
  const kod = '// naglowek\n\nimport x from "y"\n/**\n * opis\n */\nexport const a = 1 // koniec\n/* jedna */ const b = 2\n'
  assert.equal(liczLinieKodu(kod), 3)
})

test(`prog ${PROG_ESLINT} = max-lines z szablonu ESLint (jedna liczba w budzecie planu, bramce i bocie)`, () => {
  const eslint = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../templates/bramki/eslint.config.szablon.ts'), 'utf8')
  assert.equal(Number(/'max-lines': \['error', \{ max: (\d+)/.exec(eslint)?.[1]), PROG_ESLINT)
})

test('frontmatter: pole sciezki zapisane jako mapa jest odrzucone', () => {
  assert.deepEqual(sprawdz(zmien('design_md: ./docs/DESIGN.md', 'design_md:\n  a: ./docs/DESIGN.md')).bledy,
    ['frontmatter: design_md — oczekiwana ścieżka albo null, jest mapa'])
})

test('Operator checklist z wiodacym [Manual] albo Operator: przechodzi; generator nie dubluje prefiksu', () => {
  const md = zmien('- [ ] Projektant akceptuje wygląd przycisku na liście',
    '- [ ] [Manual] QA sprawdza przycisk na iOS\n- [ ] Operator: projektant akceptuje wygląd przycisku')
  const korzen = projekt()
  try {
    assert.deepEqual(sprawdzPlan(parsujPlan(md), korzen).bledy, [])
    mkdirSync(join(korzen, 'docs/plans'), { recursive: true })
    writeFileSync(join(korzen, 'docs/plans/2026-10-07-001-feat-x-plan.md'), md)
    const { zadania } = zadanieZPlanu(korzen, 'docs/plans/2026-10-07-001-feat-x-plan.md', { data: '2026-10-07' }).pliki
    assert.match(zadania, /^- \[ \] \[Manual\] QA sprawdza przycisk na iOS \(IU-2\)$/m)
    assert.match(zadania, /^- \[ \] Operator: projektant akceptuje wygląd przycisku \(IU-2\)$/m)
  } finally {
    rmSync(korzen, { recursive: true, force: true })
  }
})

test('pole drugi raz: zgloszony duplikat i problemy z obu wystapien w jednej walidacji', () => {
  const md = zmien('- [Unit] hook dla szkicu zwraca brak oferty', '* [Unit] hook dla szkicu zwraca brak oferty')
    .replace('**Weryfikacja:**\n- `pnpm typecheck` przechodzi bez błędów\n\n## Ryzyka', '**Scenariusze testowe:**\n1. [Unit] drugi\n\n**Weryfikacja:**\n- `pnpm typecheck` przechodzi bez błędów\n\n## Ryzyka')
  const bledy = sprawdz(md).bledy.join('\n')
  assert.match(bledy, /IU-3: linia \d+: pole „scenariusze testowe” drugi raz/)
  assert.equal((bledy.match(/pozycja poza zapisem/g) ?? []).length, 2)
})

// P20 A6 (vibersi etap 3): plan dal stale `src/config/konto.ts` do IU-1 (faza 1), konsumenci byli w fazach 2–5 — knip
// w domknieciu fazy 1 zglosil 8 eksportow bez konsumenta, builder je usunal, a IU-3–IU-8 dopisaly je ponownie.
const WIERSZ_STALEJ = '| `STATUSY_OFERTY` | `szkic`, `opublikowana` | `src/services/oferty-statusy.ts` | IU-1, IU-2 |'

test('rejestr stalych: zrodlo w IU fazy wczesniejszej niz wszyscy konsumenci = uwaga z IU, stala i faza; plan nie odrzucony', () => {
  for (const konsumenci of ['IU-2', 'IU-2, IU-3', 'IU-2 (licznik jak w IU-1)']) {
    const w = sprawdz(zmien(WIERSZ_STALEJ, WIERSZ_STALEJ.replace('IU-1, IU-2', konsumenci)))
    assert.deepEqual(w.bledy, [], konsumenci)
    assert.equal(w.uwagi.length, 1, konsumenci)
    assert.match(w.uwagi[0], /^IU-1 \(faza 1\) definiuje stałe z rejestru STATUSY_OFERTY, a ich konsumenci zaczynają się w fazie 2 — knip/)
    assert.match(w.uwagi[0], /stała powstaje w IU pierwszego konsumenta/)
  }
})

test('rejestr stalych: IU-zrodlo wsrod konsumentow, pole obiektu albo zrodlo spoza tabel plikow = bez uwagi', () => {
  const wiersze = [
    WIERSZ_STALEJ,
    '| `TRASY.publiczna` | `/o/:id` | `src/services/oferty-statusy.ts` | IU-3 |',
    '| `LIMIT_LISTY` | `20` | `src/config/listy.ts` | IU-3 |',
  ].join('\n')
  assert.deepEqual(sprawdz(zmien(WIERSZ_STALEJ, wiersze)).uwagi, [])
})

test('rejestr stalych: parser czyta tabele sekcji (naglowek i separator pominiete, numery IU poza nawiasami)', () => {
  assert.deepEqual(parsujPlan(zmien(WIERSZ_STALEJ, WIERSZ_STALEJ.replace('IU-1, IU-2', 'IU-1 (migracja IU-9), IU-2, szablony maili'))).rejestr, [
    { stala: 'STATUSY_OFERTY', zrodlo: 'src/services/oferty-statusy.ts', konsumenci: [1, 2], iuZrodlo: null, kolumnaIu: false, problem: null },
  ])
})

test('rejestr stalych: faza konsumentow liczona od najwczesniejszego; konsument innej IU w fazie zrodla = bez uwagi', () => {
  // IU-3 jest w fazie 2 razem z IU-2, IU-1 w fazie 1: konsumenci z faz 1 i 2 przy zrodle w fazie 1 spoza listy — bez uwagi.
  assert.deepEqual(sprawdz(zmien(WIERSZ_STALEJ, WIERSZ_STALEJ.replace('IU-1, IU-2', 'IU-3, IU-1'))).uwagi, [])
  const plik = '| Stwórz | `src/services/oferty-statusy.ts` | 0 → 15 | — | nowy |'
  const zrodloWFazie2 = zmien(plik, '| Stwórz | `src/services/oferty-limity.ts` | 0 → 15 | — | nowy |',
    zmien('| Test (unit) | `src/hooks/use-oferta-publiczna.test.ts` | 0 → 60 | — | nowy |',
      '| Test (unit) | `src/hooks/use-oferta-publiczna.test.ts` | 0 → 60 | — | nowy |\n| Stwórz | `src/services/oferty-statusy.ts` | 0 → 15 | — | nowy |'))
  assert.deepEqual(sprawdz(zmien(WIERSZ_STALEJ, WIERSZ_STALEJ.replace('IU-1, IU-2', 'IU-2'), zrodloWFazie2)).uwagi.filter((u) => /stałe z rejestru/.test(u)), [],
    'zrodlo w IU-3 (faza 2) i konsument IU-2 w tej samej fazie')
})

test('rejestr stalych: IU-zrodlo = IU z plikiem, ktorej opis wymienia stala; dwie stale jednej IU w jednej uwadze', () => {
  // Plik zrodla w IU-1 (faza 1) i IU-3 (faza 2); definicje w Podejsciu IU-3 — zrodlem jest IU-3, konsument IU-2 w fazie 2.
  const dopisz = (/** @type {string} */ md) => zmien('| Test (unit) | `src/hooks/use-oferta-publiczna.test.ts` | 0 → 60 | — | nowy |',
    '| Test (unit) | `src/hooks/use-oferta-publiczna.test.ts` | 0 → 60 | — | nowy |\n| Modyfikuj | `src/services/oferty-statusy.ts` | 15 → 20 | — | zostaje |', md)
  const wiersze = `${WIERSZ_STALEJ.replace('IU-1, IU-2', 'IU-2')}\n| \`LIMIT_OFERT\` | \`20\` | \`src/services/oferty-statusy.ts\` | IU-3 |`
  const zOpisem = zmien('**Cel:** Strona publiczna opublikowanej oferty.', '**Cel:** Strona publiczna opublikowanej oferty; STATUSY_OFERTY i LIMIT_OFERT.',
    dopisz(zmien(WIERSZ_STALEJ, wiersze)))
  const uwagi = sprawdz(zOpisem).uwagi.filter((u) => /stałe z rejestru/.test(u))
  assert.deepEqual(uwagi, [], 'zrodlo z opisu (IU-3) jest w fazie konsumentow')
  const bezOpisu = sprawdz(dopisz(zmien(WIERSZ_STALEJ, `${wiersze}\n| \`MAKS_ZDJEC\` | \`5\` | \`src/services/oferty-statusy.ts\` | IU-2 |`))).uwagi
  assert.deepEqual(bezOpisu.filter((u) => /stałe z rejestru/.test(u)).map((u) => u.slice(0, u.indexOf(', a ich'))),
    ['IU-1 (faza 1) definiuje stałe z rejestru STATUSY_OFERTY, LIMIT_OFERT, MAKS_ZDJEC'])
})

test('rejestr stalych: kreska w backtickach (unia typow, \\|) nie przesuwa kolumn', () => {
  const md = zmien(WIERSZ_STALEJ, "| `STATUSY_OFERTY` | `'szkic' \\| 'opublikowana'` | `src/services/oferty-statusy.ts` | IU-2 |")
  assert.deepEqual(parsujPlan(md).rejestr, [{ stala: 'STATUSY_OFERTY', zrodlo: 'src/services/oferty-statusy.ts', konsumenci: [2], iuZrodlo: null, kolumnaIu: false, problem: null }])
})

test('rejestr stalych: uwaga scalona na IU-zrodlo podaje najwczesniejsza faze konsumentow wszystkich jej stalych', () => {
  const trzyFazy = zmien('- [ ] **IU-3: Adres publiczny oferty**', '### Faza 3 — Adres publiczny\n\n**Zależy od:** Faza 2\n\n- [ ] **IU-3: Adres publiczny oferty**')
  const wiersze = `${WIERSZ_STALEJ.replace('IU-1, IU-2', 'IU-3')}\n| \`LIMIT_OFERT\` | \`20\` | \`src/services/oferty-statusy.ts\` | IU-2 |`
  const uwagi = sprawdz(zmien(WIERSZ_STALEJ, wiersze, trzyFazy)).uwagi.filter((u) => /stałe z rejestru/.test(u))
  assert.equal(uwagi.length, 1)
  assert.match(uwagi[0], /^IU-1 \(faza 1\) definiuje stałe z rejestru STATUSY_OFERTY, LIMIT_OFERT, a ich konsumenci zaczynają się w fazie 2 /)
})

// P22 C1: kolumna IU-źródło. vibersi etap 4 — IU-2 (faza 2) tworzy src/config/projekt-formularz.ts i zapowiada „DLUGI_BOK_ZRZUTU_PX,
// … NAZWA_BAZY_SZKICU dopisuje IU-5”; heurystyka (pierwsza IU z plikiem, ktorej opis wymienia stala) wskazala IU-2 i dala falszywa
// uwage. Tu ten sam uklad: IU-1 (faza 1) tworzy plik i zapowiada stala, IU-3 (faza 2) ja dopisuje, konsument IU-2 (faza 2).
const NAGLOWEK_STARY = '| Stała | Wartość | Źródło | Konsumenci |\n|---|---|---|---|'
const NAGLOWEK_NOWY = '| Stała | Wartość | Plik | IU-źródło | Konsumenci |\n|---|---|---|---|---|'
/** @param {string} tabela @returns {string} plan z ukladem etapu 4: zapowiedz w IU-1, dopisanie w IU-3 */
function ukladEtapu4(tabela) {
  const zDopisaniem = zmien('| Test (unit) | `src/hooks/use-oferta-publiczna.test.ts` | 0 → 60 | — | nowy |',
    '| Test (unit) | `src/hooks/use-oferta-publiczna.test.ts` | 0 → 60 | — | nowy |\n| Modyfikuj | `src/services/oferty-statusy.ts` | 15 → 20 | — | zostaje |')
  const zZapowiedzia = zmien('**Cel:** Kolumna statusu i funkcja publikacji w serwisie.',
    '**Cel:** Kolumna statusu i funkcja publikacji w serwisie; `LIMIT_OFERT` w `src/services/oferty-statusy.ts` dopisuje IU-3.', zDopisaniem)
  return zmien(`${NAGLOWEK_STARY}\n${WIERSZ_STALEJ}`, tabela, zZapowiedzia)
}

test('rejestr stalych (etap 4 vibersi): bez kolumny IU-źródło falszywa uwaga na IU-1; z kolumna (IU-3) — bez uwagi', () => {
  const stary = ukladEtapu4(`${NAGLOWEK_STARY}\n| \`LIMIT_OFERT\` | \`20\` | \`src/services/oferty-statusy.ts\` | IU-2 |`)
  assert.match(sprawdz(stary).uwagi.join('\n'), /IU-1 \(faza 1\) definiuje stałe z rejestru LIMIT_OFERT/, 'stara heurystyka zostaje dla planu bez kolumny')
  const nowy = ukladEtapu4(`${NAGLOWEK_NOWY}\n| \`LIMIT_OFERT\` | \`20\` | \`src/services/oferty-statusy.ts\` | IU-3 | IU-2 |`)
  assert.deepEqual(parsujPlan(nowy).rejestr, [{ stala: 'LIMIT_OFERT', zrodlo: 'src/services/oferty-statusy.ts', konsumenci: [2], iuZrodlo: 3, kolumnaIu: true, problem: null }])
  assert.deepEqual(sprawdz(nowy).uwagi.filter((u) => /rejestr/.test(u)), [])
})

test('rejestr stalych (etap 3 vibersi): jawne IU-źródło w fazie przed wszystkimi konsumentami — uwaga zostaje', () => {
  const md = zmien(`${NAGLOWEK_STARY}\n${WIERSZ_STALEJ}`, `${NAGLOWEK_NOWY}\n| \`MIN_DLUGOSC_HASLA\` | \`8\` | \`src/services/oferty-statusy.ts\` | IU-1 | IU-2, IU-3 |`)
  const uwagi = sprawdz(md).uwagi.filter((u) => /rejestr/.test(u))
  assert.equal(uwagi.length, 1)
  assert.match(uwagi[0] ?? '', /^IU-1 \(faza 1\) definiuje stałe z rejestru MIN_DLUGOSC_HASLA, a ich konsumenci zaczynają się w fazie 2 .*kolumna IU-źródło/)
})

test('rejestr stalych: jawne IU-źródło spoza planu albo bez pliku stalej w tabeli plikow = uwaga; kolumny po naglowku w dowolnej kolejnosci', () => {
  const md = zmien(`${NAGLOWEK_STARY}\n${WIERSZ_STALEJ}`, [NAGLOWEK_NOWY,
    '| `A` | `1` | `src/services/oferty-statusy.ts` | IU-9 | IU-1 |',
    '| `B` | `2` | `src/services/oferty-statusy.ts` | IU-2 | IU-2 |',
    '| `D` | `4` | `src/services/oferty-statusy.ts` | — | IU-2 |'].join('\n'))
  assert.deepEqual(sprawdz(md).uwagi.filter((u) => /rejestr/.test(u)), [
    'rejestr stałych: A — IU-źródło IU-9 nie ma w planie',
    'rejestr stałych: B — IU-2 (IU-źródło) nie ma src/services/oferty-statusy.ts w tabeli plików',
  ], 'D z „—” (stala juz w repo) — bez uwagi, bez zgadywania IU-1')
  const przestawione = zmien(`${NAGLOWEK_STARY}\n${WIERSZ_STALEJ}`, '| Stała | IU-zrodlo | Konsumenci | Wartość | Plik |\n|---|---|---|---|---|\n| `C` | IU-1 | IU-1, IU-2 | `3` | `src/services/oferty-statusy.ts` |')
  assert.deepEqual(parsujPlan(przestawione).rejestr, [{ stala: 'C', zrodlo: 'src/services/oferty-statusy.ts', konsumenci: [1, 2], iuZrodlo: 1, kolumnaIu: true, problem: null }])
})

// P22 C1 po recenzji: komorka IU-zrodla bez cichego wyniku (kilka IU, pusta, nieczytelna), naglowek w wariantach pisowni,
// tabela bez naglowka, IU-zrodlo po pierwszym konsumencie (vibersi etap 4: TRASY.kolejka importuje IU-13 w fazie 5,
// a „dopisuje” IU-14 w fazie 6), sciezka pliku z dopiskiem.
/** @param {string[]} wiersze @param {string} [naglowek] */
const zTabela = (wiersze, naglowek = NAGLOWEK_NOWY) => zmien(`${NAGLOWEK_STARY}\n${WIERSZ_STALEJ}`, [naglowek, ...wiersze].join('\n'))
const PLIK = '`src/services/oferty-statusy.ts`'

test('rejestr stalych: kilka IU w komorce, pusta albo nieczytelna komorka = uwaga; „—”, „-” i „–” = stala w repo bez uwagi', () => {
  const uwagi = sprawdz(zTabela([
    `| \`A\` / \`B\` | \`1\` | ${PLIK} | IU-1, IU-3 | IU-1 |`,
    `| \`C\` | \`2\` | ${PLIK} |  | IU-2 |`,
    `| \`D\` | \`3\` | ${PLIK} | brak | IU-2 |`,
    `| \`E\` | \`4\` | ${PLIK} | (IU-2) | IU-2 |`,
    `| \`F\` | \`5\` | ${PLIK} | - | IU-2 |`,
    `| \`G\` | \`6\` | ${PLIK} | – | IU-2 |`,
  ])).uwagi.filter((u) => /rejestr/.test(u))
  assert.deepEqual(uwagi, [
    'rejestr stałych: A / B — kilka IU w kolumnie IU-źródło (IU-1, IU-3) — jedna IU-źródło na wiersz, rozbij wiersz',
    'rejestr stałych: C — kolumna IU-źródło pusta albo nieczytelna („”) — wpisz IU-N albo „—” (stała już w repo)',
    'rejestr stałych: D — kolumna IU-źródło pusta albo nieczytelna („brak”) — wpisz IU-N albo „—” (stała już w repo)',
    'rejestr stałych: E — kolumna IU-źródło pusta albo nieczytelna („(IU-2)”) — wpisz IU-N albo „—” (stała już w repo)',
  ])
})

test('rejestr stalych: naglowek pogrubiony, z kreska en, „Źródło (IU)”, STAŁA, „Konsumenci (IU)” — kolumny rozpoznane', () => {
  for (const naglowek of [
    '| **Stała** | **Wartość** | **Plik** | **IU-źródło** | **Konsumenci** |',
    '| STAŁA | Wartość | Plik | IU–źródło | Konsumenci (IU) |',
    '| Stała | Wartość | Plik | Źródło (IU) | Konsumenci |',
    '| Stała | Wartość | Plik | IU źródło | Konsumenci |',
  ]) {
    const md = zTabela([`| \`LIMIT_OFERT\` | \`20\` | ${PLIK} | IU-3 | IU-2 |`], `${naglowek}\n|---|---|---|---|---|`)
    assert.deepEqual(parsujPlan(md).rejestr, [{ stala: 'LIMIT_OFERT', zrodlo: 'src/services/oferty-statusy.ts', konsumenci: [2], iuZrodlo: 3, kolumnaIu: true, problem: null }], naglowek)
  }
  const stary = zTabela([`| \`X\` | \`1\` | ${PLIK} | IU-2 |`], '| Stała | Źródło | Wartość | Konsumenci |\n|---|---|---|---|')
  assert.deepEqual(parsujPlan(stary).rejestr[0], { stala: 'X', zrodlo: '1', konsumenci: [2], iuZrodlo: null, kolumnaIu: false, problem: null }, 'Źródło w kolumnie 2 wg naglowka')
})

test('rejestr stalych: tabela bez naglowka — 4 kolumny po staremu, 5 kolumn = uwaga o naglowku', () => {
  const bez4 = zmien(`${NAGLOWEK_STARY}\n${WIERSZ_STALEJ}`, `|---|---|---|---|\n${WIERSZ_STALEJ}`)
  assert.deepEqual(parsujPlan(bez4).rejestr, [{ stala: 'STATUSY_OFERTY', zrodlo: 'src/services/oferty-statusy.ts', konsumenci: [1, 2], iuZrodlo: null, kolumnaIu: false, problem: null }])
  const bez5 = zmien(`${NAGLOWEK_STARY}\n${WIERSZ_STALEJ}`, `| \`X\` | \`1\` | ${PLIK} | IU-1 | IU-2 |`)
  assert.match(sprawdz(bez5).uwagi.join('\n'), /rejestr stałych: X — tabela rejestru bez wiersza nagłówka/)
})

test('rejestr stalych: jawne IU-źródło w fazie po pierwszym konsumencie = uwaga, takze dla pola obiektu; sciezka z dopiskiem i ./', () => {
  const uwagi = sprawdz(ukladEtapu4(`${NAGLOWEK_NOWY}\n| \`TRASY.kolejka\` | \`'/k'\` | ./src/services/oferty-statusy.ts (dopisanie) | IU-3 | IU-1, IU-3 |`)).uwagi.filter((u) => /rejestr/.test(u))
  assert.deepEqual(uwagi, ['rejestr stałych: TRASY.kolejka — IU-3 (IU-źródło, faza 2) jest po pierwszym konsumencie (faza 1) — źródło w IU pierwszego konsumenta'])
  const zDopiskiem = parsujPlan(zTabela([`| \`Y\` | \`1\` | ${PLIK} (dopisanie) | IU-1 | IU-1 |`])).rejestr[0]
  assert.equal(zDopiskiem?.zrodlo, 'src/services/oferty-statusy.ts')
})

test('rejestr stalych: tekst uwagi planu bez kolumny wskazuje kolumne IU-źródło do dodania', () => {
  assert.match(sprawdz(zmien(WIERSZ_STALEJ, WIERSZ_STALEJ.replace('IU-1, IU-2', 'IU-2'))).uwagi[0] ?? '', /IU-źródło wskaż kolumną IU-źródło w rejestrze\)$/)
})

// P25 C1 (vibersi etap 5): etykiety powodow zgloszen w src/components/zgloszenia/teksty-zgloszen.ts (IU-16, UI), a szablony
// maili serwera (IU-17) mialy je stamtad brac — serwer importowalby warstwe komponentow. Uwaga, gdy konsument ma pliki serwera.
test('rejestr stalych: zrodlo w warstwie UI, a konsument z plikami server/ = uwaga z modulem bez Reacta; zrodlo w src/config — bez uwagi', () => {
  const zSerwerem = zmien('| Test (unit) | `src/features/oferty/components/lista-ofert.test.tsx` | 0 → 50 | — | nowy |',
    '| Test (unit) | `src/features/oferty/components/lista-ofert.test.tsx` | 0 → 50 | — | nowy |\n| Stwórz | `server/poczta.ts` | 0 → 30 | — | nowy |')
  const tabela = (/** @type {string} */ plik) => `${NAGLOWEK_NOWY}\n| \`ETYKIETY_POWODOW\` | lista etykiet | \`${plik}\` | IU-3 | IU-3, IU-2 |`
  const zUi = zmien(`${NAGLOWEK_STARY}\n${WIERSZ_STALEJ}`, tabela('src/pages/oferta-publiczna.tsx'), zSerwerem)
  const uwagi = sprawdz(zUi).uwagi.filter((u) => /warstwie UI/.test(u))
  assert.equal(uwagi.length, 1)
  assert.match(uwagi[0] ?? '', /^rejestr stałych: ETYKIETY_POWODOW — plik src\/pages\/oferta-publiczna\.tsx jest w warstwie UI, a IU-2 ma pliki serwera \(server\/poczta\.ts\)/)
  assert.match(uwagi[0] ?? '', /src\/config\//)
  const bezSerwera = zmien(`${NAGLOWEK_STARY}\n${WIERSZ_STALEJ}`, tabela('src/pages/oferta-publiczna.tsx'))
  assert.deepEqual(sprawdz(bezSerwera).uwagi.filter((u) => /warstwie UI/.test(u)), [], 'konsument tylko w kliencie')
  const wConfig = zmien('| Stwórz | `src/pages/oferta-publiczna.tsx` | 0 → 90 | — | nowy |',
    '| Stwórz | `src/pages/oferta-publiczna.tsx` | 0 → 90 | — | nowy |\n| Stwórz | `src/config/powody.ts` | 0 → 10 | — | nowy |',
    zmien(`${NAGLOWEK_STARY}\n${WIERSZ_STALEJ}`, tabela('src/config/powody.ts'), zSerwerem))
  assert.deepEqual(sprawdz(wConfig).uwagi.filter((u) => /warstwie UI/.test(u)), [])
  // Hook feature'a jako zrodlo i konsument z Edge Function; IU z plikiem serwera spoza listy konsumentow — bez uwagi.
  const zFunkcja = zmien('| Stwórz | `server/poczta.ts` | 0 → 30 | — | nowy |', '| Stwórz | `supabase/functions/poczta/index.ts` | 0 → 30 | — | nowy |', zSerwerem)
  const hook = zmien('| Stwórz | `src/hooks/use-oferta-publiczna.ts` | 0 → 40 | — | nowy |', '| Stwórz | `src/features/oferty/hooks/use-powody.ts` | 0 → 40 | — | nowy |',
    zmien(`${NAGLOWEK_STARY}\n${WIERSZ_STALEJ}`, tabela('src/features/oferty/hooks/use-powody.ts'), zFunkcja))
  assert.match(sprawdz(hook).uwagi.filter((u) => /warstwie UI/.test(u)).join('\n'), /use-powody\.ts jest w warstwie UI, a IU-2 ma pliki serwera \(supabase\/functions\/poczta\/index\.ts\)/)
  const bezKonsumenta = zmien(`${NAGLOWEK_STARY}\n${WIERSZ_STALEJ}`, `${NAGLOWEK_NOWY}\n| \`ETYKIETY_POWODOW\` | lista etykiet | \`src/pages/oferta-publiczna.tsx\` | IU-3 | IU-3 |`, zSerwerem)
  assert.deepEqual(sprawdz(bezKonsumenta).uwagi.filter((u) => /warstwie UI/.test(u)), [], 'IU-2 z serwerem nie jest konsumentem')
})

// P25 C5 (vibersi etap 5): faza 1 z 6 IU (3 migracje, w tym 4. przepisanie admin_zdecyduj, serwer, E2E, Sentry) — po podziale
// dwa mniejsze review. Uwaga przy fazie powyzej 5 IU, nie blad.
test('rozmiar fazy: powyzej 5 IU = uwaga z numerem fazy i liczba IU; 5 IU — bez uwagi', () => {
  const faza = (/** @type {number} */ numer, /** @type {number} */ ile) => ({ numer, iu: Array.from({ length: ile }, (_, i) => ({ id: `IU-${i + 1}` })) })
  assert.deepEqual(uwagiRozmiaruFaz([faza(1, 5), faza(2, 3)]), [])
  const [uwaga, ...reszta] = uwagiRozmiaruFaz([faza(1, 6), faza(2, 5)])
  assert.equal(reszta.length, 0)
  assert.match(uwaga ?? '', /^faza 1: 6 IU \(próg 5\)/)
  assert.match(uwaga ?? '', /migracje przepisujące istniejące funkcje/)
})

// P3 pkt 96 M22: uwaga rozmiaru fazy byla testowana tylko funkcja — usuniecie jej wpiecia w sprawdzPlan przezywalo.
test('sprawdzPlan: faza z 6 IU daje uwage rozmiaru fazy (wpiecie uwagiRozmiaruFaz), faza fixture — bez niej', () => {
  const korzen = projekt()
  try {
    const plan = parsujPlan(FIXTURE)
    assert.deepEqual(sprawdzPlan(plan, korzen).uwagi.filter((u) => /IU \(próg 5\)/.test(u)), [])
    const [faza] = plan.fazy
    while (faza.iu.length < 6) faza.iu.push({ ...faza.iu[0] })
    const uwagi = sprawdzPlan(plan, korzen).uwagi.filter((u) => /IU \(próg 5\)/.test(u))
    assert.equal(uwagi.length, 1)
    assert.match(uwagi[0], new RegExp(`^faza ${faza.numer}: 6 IU \\(próg 5\\)`))
  } finally {
    rmSync(korzen, { recursive: true, force: true })
  }
})

// E5-14 (vibersi etapy 3–5, 51 IU, dane/e5-14-tury-iu.txt): scenariusze IU ↔ ctx_max buildera Spearman +0,83, pliki ↔ tury +0,71;
// IU z 10+ plikami: tury p50 72, ctx_max p50 227k (1–3 pliki: 27 i 89k); 7–9 scenariuszy: 80 i 263k. Zero porazek buildera,
// wiec uwaga (koszt i kontekst), nie blad — decyzja operatora 2026-10-27.
// Decyzja operatora 2026-10-27: prog 7/10 dawal uwage 29/51 IU etapow 3–5 (srodek zwyklego rozmiaru), 8/12 — 17/51 najciezszym.
// Analiza vibersi audyt-paczki-1-2 (decyzja operatora 2026-11-13): 6 IU ponad progiem bez decyzji o podziale — teraz blad, dopoki
// jednostka nie ma pola Rozmiar z jawna decyzja; z polem uwaga jak dawniej.
/** @param {string} id @param {number} scen @param {number} pliki @param {string} [rozmiar] tresc pola Rozmiar */
const iuRozmiar = (id, scen, pliki, rozmiar) => {
  const md = `- [ ] **${id}: x**\n\n${rozmiar === undefined ? '' : `**Rozmiar:** ${rozmiar}\n`}`
  const pole = parsujPlan(`### Faza 1 — x\n\n**Zależy od:** Brak\n\n${md}`).fazy[0]?.iu[0]?.rozmiar ?? null
  return { id, scenariusze: Array.from({ length: scen }, () => ({})), pliki: Array.from({ length: pliki }, () => ({})), rozmiar: pole }
}

test('rozmiar IU: >= 8 scenariuszy albo >= 12 plikow bez pola Rozmiar = blad z liczbami i wzorem pola; 7 i 11 — nic', () => {
  assert.deepEqual(rozmiarIu([iuRozmiar('IU-1', 7, 11)]), { bledy: [], uwagi: [] })
  const w = rozmiarIu([iuRozmiar('IU-1', 8, 2), iuRozmiar('IU-2', 1, 12), iuRozmiar('IU-3', 9, 14), iuRozmiar('IU-4', 7, 11)])
  assert.equal(w.bledy.length, 3)
  assert.deepEqual(w.uwagi, [])
  assert.match(w.bledy[0] ?? '', /^IU-1: 8 scenariuszy testowych, 2 plików \(próg: 8 scenariuszy albo 12 plików\) bez decyzji o rozmiarze/)
  assert.match(w.bledy[0] ?? '', /\*\*Rozmiar:\*\* zostaje w całości \(2 plików, 8 scenariuszy\) — <powód>/)
  assert.match(w.bledy[1] ?? '', /^IU-2: 1 scenariuszy testowych, 12 plików/)
  assert.match(w.bledy[2] ?? '', /^IU-3: /)
})

test('rozmiar IU: pole Rozmiar z decyzja = uwaga zamiast bledu; przyrost ponad liczby z decyzji = osobna uwaga', () => {
  const zostaje = rozmiarIu([iuRozmiar('IU-9', 8, 9, 'zostaje w całości (9 plików, 8 scenariuszy) — jeden przepływ formularza')])
  assert.deepEqual(zostaje.bledy, [])
  assert.equal(zostaje.uwagi.length, 1)
  assert.match(zostaje.uwagi[0] ?? '', /^IU-9: 8 scenariuszy testowych, 9 plików .*decyzja „zostaje w całości”/)
  // vibersi: IU-9 urosla z 9 do 15 plikow w poprawkach po przegladzie spojnosci.
  const urosla = rozmiarIu([iuRozmiar('IU-9', 8, 15, 'zostaje w całości (8 scenariuszy, 9 plików) — jeden przepływ')])
  assert.deepEqual(urosla.bledy, [])
  assert.equal(urosla.uwagi.length, 2)
  assert.match(urosla.uwagi[1] ?? '', /^IU-9: urosła od decyzji o rozmiarze \(9 plików, 8 scenariuszy → 15 plików, 8 scenariuszy\)/)
  // Pod progiem z polem i bez przyrostu — nic; ponizej progu, ale ponad liczby decyzji — uwaga o przyroscie.
  assert.deepEqual(rozmiarIu([iuRozmiar('IU-1', 3, 5, 'zostaje w całości (5 plików, 3 scenariuszy) — spójne')]), { bledy: [], uwagi: [] })
  assert.equal(rozmiarIu([iuRozmiar('IU-1', 4, 5, 'zostaje w całości (5 plików, 3 scenariuszy) — spójne')]).uwagi.length, 1)
})

test('rozmiar IU: pole bez liczb, bez powodu albo z inna decyzja = blad; zadanie w toku — uwagi zamiast bledow', () => {
  for (const tresc of ['zostaje w całości — spójna', 'zostaje w całości (9 plików, 8 scenariuszy)', 'podzielę później (9 plików, 8 scenariuszy) — x']) {
    const w = rozmiarIu([iuRozmiar('IU-2', 8, 9, tresc)])
    assert.equal(w.bledy.length, 1, tresc)
    assert.match(w.bledy[0] ?? '', /^IU-2: pole Rozmiar/)
  }
  // Zgodnosc wstecz: plan zadania z docs/active/ (bramka gotowosci, odswiez) nie staje na braku decyzji.
  const wToku = rozmiarIu([iuRozmiar('IU-1', 8, 2), iuRozmiar('IU-2', 8, 9, 'zostaje')], { zadanieWToku: true })
  assert.deepEqual(wToku.bledy, [])
  assert.equal(wToku.uwagi.length, 2)
})

test('sprawdzPlan: IU z 8 scenariuszami bez pola Rozmiar to blad (wpiecie), z polem — uwaga; zadanie w toku — uwaga; fixture — nic', () => {
  const korzen = projekt()
  try {
    assert.deepEqual(sprawdzPlan(parsujPlan(FIXTURE), korzen).bledy.filter((b) => /próg: 8 scenariuszy/.test(b)), [])
    const plan = parsujPlan(FIXTURE)
    const [jednostka] = plan.fazy[0].iu
    while (jednostka.scenariusze.length < 8) jednostka.scenariusze.push({ ...jednostka.scenariusze[0] })
    const bezPola = sprawdzPlan(plan, korzen)
    assert.equal(bezPola.bledy.filter((b) => new RegExp(`^${jednostka.id}: 8 scenariuszy`).test(b)).length, 1)
    assert.equal(sprawdzPlan(plan, korzen, { zadanieWToku: true }).uwagi.filter((u) => new RegExp(`^${jednostka.id}: 8 scenariuszy`).test(u)).length, 1)
    jednostka.rozmiar = { tresc: `zostaje w całości (${jednostka.pliki.length} plików, 8 scenariuszy) — jedna ścieżka`, pliki: jednostka.pliki.length, scenariusze: 8, powod: 'jedna ścieżka' }
    const zPolem = sprawdzPlan(plan, korzen)
    assert.equal(zPolem.bledy.filter((b) => /scenariuszy/.test(b)).length, 0)
    assert.equal(zPolem.uwagi.filter((u) => new RegExp(`^${jednostka.id}: 8 scenariuszy`).test(u)).length, 1)
  } finally {
    rmSync(korzen, { recursive: true, force: true })
  }
})

// Znalezisko 69 (vibersi „prawne i poprawki”): 11 faz i 40 IU w jednym zadaniu zapelnily kontekst sesji planowania, a `sprawdz`
// nie liczyl faz ani jednostek calego planu.
test('rozmiar zadania: powyzej 6 faz albo 24 IU bez decyzji = blad ze wzorem pola; 6 faz i 24 IU — nic', () => {
  assert.deepEqual(rozmiarZadania({ fazy: 6, iu: 24, decyzja: null }), { bledy: [], uwagi: [] })
  for (const [fazy, iu] of [[7, 8], [6, 25], [11, 40]]) {
    const w = rozmiarZadania({ fazy, iu, decyzja: null })
    assert.equal(w.bledy.length, 1, `${fazy}/${iu}`)
    assert.deepEqual(w.uwagi, [])
    assert.ok(w.bledy[0]?.startsWith(`zadanie: fazy ${fazy}, IU ${iu} (próg: 6 faz i 24 IU) bez decyzji o rozmiarze`), w.bledy[0])
    assert.ok(w.bledy[0]?.includes(`rozmiar_zadania: "jedno zadanie (${fazy} faz, ${iu} IU) — <powód>"`), w.bledy[0])
  }
})

test('rozmiar zadania: decyzja we frontmatterze = uwaga; przyrost ponad jej liczby = druga uwaga; zapis nieczytelny = blad', () => {
  const zDecyzja = rozmiarZadania({ fazy: 7, iu: 26, decyzja: 'jedno zadanie (7 faz, 26 IU) — wspólna migracja' })
  assert.deepEqual(zDecyzja.bledy, [])
  assert.equal(zDecyzja.uwagi.length, 1)
  assert.match(zDecyzja.uwagi[0] ?? '', /^zadanie: fazy 7, IU 26 .*decyzja „jedno zadanie”/)
  const uroslo = rozmiarZadania({ fazy: 7, iu: 28, decyzja: 'jedno zadanie (26 IU, 7 faz) — wspólna migracja' })
  assert.deepEqual(uroslo.bledy, [])
  assert.match(uroslo.uwagi[1] ?? '', /^zadanie urosło od decyzji o rozmiarze \(fazy 7 → 7, IU 26 → 28\)/)
  for (const decyzja of ['jedno zadanie', 'jedno zadanie — spójne', 'jedno zadanie (7 faz, 26 IU)', 'jedno zadanie (7 faz) — x', 'dwa zadania (7 faz, 26 IU) — x', 'jedno zadanie (7 faz, 26 IU) — <powód>']) {
    const w = rozmiarZadania({ fazy: 7, iu: 26, decyzja })
    assert.equal(w.bledy.length, 1, decyzja)
    assert.match(w.bledy[0] ?? '', /^frontmatter: rozmiar_zadania „/, decyzja)
  }
})

test('rozmiar zadania: pole pod progiem — nieczytelne to uwaga „usuń pole”, poprawne bez uwag', () => {
  const zbedne = rozmiarZadania({ fazy: 5, iu: 18, decyzja: 'podział na dwa zadania — druga część w szkicu' })
  assert.deepEqual(zbedne.bledy, [])
  assert.match(zbedne.uwagi.join('\n'), /^frontmatter: rozmiar_zadania .*mieści się w progu .*usuń pole/)
  assert.deepEqual(rozmiarZadania({ fazy: 5, iu: 18, decyzja: 'jedno zadanie (7 faz, 26 IU) — x' }), { bledy: [], uwagi: [] })
})

test('rozmiar zadania: zadanie w toku — brak decyzji i zapis nieczytelny to uwagi, nigdy bledy', () => {
  for (const decyzja of [null, 'jedno zadanie']) {
    const w = rozmiarZadania({ fazy: 11, iu: 40, decyzja }, { zadanieWToku: true })
    assert.deepEqual(w.bledy, [])
    assert.equal(w.uwagi.length, 1)
  }
})

test('sprawdzPlan: 7 faz albo 25 IU w 6 fazach to blad (wpiecie), z polem rozmiar_zadania uwaga; 6 faz z 24 IU — czysto', () => {
  const oZadaniu = (/** @type {string[]} */ lista) => lista.filter((l) => /^zadanie|rozmiar_zadania/.test(l))
  const siedemFaz = dopiszFazy(FIXTURE, [1, 1, 1, 1, 1])
  const bez = sprawdz(siedemFaz)
  assert.equal(bez.bledy.length, 1, bez.bledy.join('\n'))
  assert.match(bez.bledy[0] ?? '', /^zadanie: fazy 7, IU 8 /)
  const zPolem = sprawdz(zRozmiaremZadania(siedemFaz, 'jedno zadanie (7 faz, 8 IU) — jedna migracja'))
  assert.deepEqual(zPolem.bledy, [])
  assert.equal(oZadaniu(zPolem.uwagi).length, 1)
  const szescFaz = sprawdz(dopiszFazy(FIXTURE, [5, 5, 6, 5]))
  assert.deepEqual(szescFaz.bledy, [])
  assert.deepEqual(oZadaniu(szescFaz.uwagi), [])
  assert.match(sprawdz(dopiszFazy(FIXTURE, [5, 5, 6, 6])).bledy.join('\n'), /^zadanie: fazy 6, IU 25 /)
})

test('parser: pole Rozmiar w jednostce — tresc, liczby w dowolnej kolejnosci i powod; brak pola = null', () => {
  const md = zmien('**Delegate to:** feature-builder-data', '**Rozmiar:** zostaje w całości (8 scenariuszy, 13 plików) — migracja i serwis jednym commitem\n\n**Delegate to:** feature-builder-data')
  const iu = parsujPlan(md).fazy[0]?.iu[0]
  assert.deepEqual(iu?.rozmiar, { tresc: 'zostaje w całości (8 scenariuszy, 13 plików) — migracja i serwis jednym commitem', pliki: 13, scenariusze: 8, powod: 'migracja i serwis jednym commitem' })
  assert.equal(parsujPlan(FIXTURE).fazy[0]?.iu[0]?.rozmiar, null)
})

// Analiza vibersi audyt-paczki-1-2: sesja nie oglosila glebokosci, researchu ani klasyfikacji UI — pola frontmattera sa zrodlem prawdy.
test('decyzje startowe: brak, puste albo zle glebokosc, research_zewnetrzny i dotyka_ui = bledy; poprawne — bez bledow', () => {
  const fm = (/** @type {string} */ g, /** @type {string} */ r, /** @type {string} */ u) => zmien('glebokosc: Standardowa\nresearch_zewnetrzny: "nie — repo ma wzorzec serwisu i listy ofert, bez nowych zależności i usług zewnętrznych"\ndotyka_ui: tak', `${g}\n${r}\n${u}`)
  const bez = sprawdz(fm('', '', ''))
  assert.deepEqual(bez.bledy.filter((b) => /^frontmatter: (glebokosc|research_zewnetrzny|dotyka_ui)/.test(b)).length, 3)
  const puste = sprawdz(fm('glebokosc:', 'research_zewnetrzny: ""', 'dotyka_ui:'))
  assert.deepEqual(puste.bledy.filter((b) => /brak albo puste/.test(b)).length, 3)
  const zle = sprawdz(fm('glebokosc: Średnia', 'research_zewnetrzny: tak', 'dotyka_ui: może'))
  assert.match(zle.bledy.join('\n'), /frontmatter: glebokosc „Średnia” — Lekka \| Standardowa \| Głęboka/)
  assert.match(zle.bledy.join('\n'), /frontmatter: research_zewnetrzny „tak” — „tak — <powód>”/, 'research bez powodu')
  assert.match(zle.bledy.join('\n'), /frontmatter: dotyka_ui „może” — tak \| nie/)
  for (const [g, r] of [['glebokosc: Głęboka', 'research_zewnetrzny: "tak — płatności i zewnętrzne API dostawcy"'], ['glebokosc: gleboka', 'research_zewnetrzny: nie: obszar ma trzy reguły w indeksie']]) {
    assert.deepEqual(sprawdz(fm(g, r, 'dotyka_ui: tak')).bledy.filter((b) => /^frontmatter/.test(b)), [], g)
  }
})

test('decyzje startowe: dotyka_ui: nie przy IU do buildera UI = uwaga; zadanie w toku bez pol — uwagi, nie bledy (zgodnosc wstecz)', () => {
  const nie = sprawdz(zmien('dotyka_ui: tak', 'dotyka_ui: nie'))
  assert.deepEqual(nie.bledy, [])
  assert.match(nie.uwagi.join('\n'), /^frontmatter: dotyka_ui: nie, a IU-2, IU-3 idą do buildera UI albo fullstack/m)
  const stary = zmien('glebokosc: Standardowa\nresearch_zewnetrzny: "nie — repo ma wzorzec serwisu i listy ofert, bez nowych zależności i usług zewnętrznych"\ndotyka_ui: tak\n', '')
  const korzen = projekt()
  try {
    const w = sprawdzPlan(parsujPlan(stary), korzen, { zadanieWToku: true })
    assert.deepEqual(w.bledy, [])
    assert.equal(w.uwagi.filter((u) => /^frontmatter: (glebokosc|research_zewnetrzny|dotyka_ui)/.test(u)).length, 3)
    assert.equal(sprawdzPlan(parsujPlan(stary), korzen).bledy.length, 3, 'nowy plan bez pol odrzucony')
  } finally {
    rmSync(korzen, { recursive: true, force: true })
  }
})

test('punkt 9: plan zmieniajacy interfejs bez linii [E2E] = uwaga (nie blad); z [E2E] albo bez UI — bez uwagi', () => {
  const plan = parsujPlan(FIXTURE)
  const jednostki = [...plan.bezFazy, ...plan.fazy.flatMap((f) => f.iu)]
  const uwaga = uwagaBrakuE2e(plan, jednostki, false)
  assert.match(uwaga ?? '', /^plan zmienia interfejs \(dotyka_ui: tak, IU-2, IU-3 u buildera UI albo fullstack\), a nie ma żadnej linii \[E2E\]/)
  assert.equal(uwagaBrakuE2e(plan, jednostki, true), null, 'plan ze scenariuszem [E2E]')
  const nie = parsujPlan(zmien('dotyka_ui: tak', 'dotyka_ui: nie'))
  const tylkoDane = jednostki.filter((iu) => iu.delegate === 'feature-builder-data')
  assert.equal(uwagaBrakuE2e(nie, tylkoDane, false), null, 'dotyka_ui: nie i same IU danych')
  assert.match(uwagaBrakuE2e(nie, jednostki, false) ?? '', /\(IU-2, IU-3 u buildera UI albo fullstack\)/, 'sam builder UI wystarcza')
  assert.match(uwagaBrakuE2e(plan, tylkoDane, false) ?? '', /\(dotyka_ui: tak\)/, 'samo dotyka_ui: tak wystarcza')
  assert.ok(!sprawdz(FIXTURE).uwagi.some((u) => u.startsWith('plan zmienia interfejs')), 'fixture ma [E2E] — bez uwagi w sprawdzPlan')
})

/**
 * Jednostka do testow punktu 5 (tylko pola, ktore czytaja uwagiBrakuWlasnosci i bladBrakuFastCheck).
 * @param {string} id @param {string} opis @param {string[]} typy @param {string[]} [sciezki]
 * @returns {import('../pola-iu.mjs').Jednostka}
 */
const jednostka = (id, opis, typy, sciezki = ['src/a.ts', 'src/a.test.ts']) => /** @type {import('../pola-iu.mjs').Jednostka} */ (/** @type {unknown} */ ({
  id, nazwa: id, opis,
  pliki: sciezki.map((sciezka) => ({ akcja: 'Stwórz', sciezka, dzis: 0, po: 10, wymiary: '—', werdykt: 'nowy' })),
  scenariusze: typy.map((typ) => ({ typ, tresc: 'x', flow: null, seed: null })),
}))

test('punkt 5: IU z pieniedzmi, uprawnieniami, migracja danych albo parsowaniem bez [Własność] = uwaga; z [Własność] albo bez testow kodu — bez uwagi', () => {
  const uwagi = uwagiBrakuWlasnosci([
    jednostka('IU-1', 'Kwota raty liczona z zaokrągleniem do grosza', ['Unit']),
    jednostka('IU-2', 'Polityka RLS: członek zespołu widzi notatki', ['Unit']),
    jednostka('IU-3', 'Backfill kolumny status dla istniejących wierszy', ['Unit']),
    jednostka('IU-4', 'Parser daty z CSV w strefie czasowej klienta', ['Unit']),
    jednostka('IU-5', 'Kwota raty', ['Unit', 'Własność']),
    jednostka('IU-6', 'Przycisk „Zapłać” na karcie', ['E2E']),
    jednostka('IU-7', 'Nowa tabela notatek (migracja schematu) i lista od najnowszej', ['Unit']),
    jednostka('IU-8', 'Operacja na danych w generatorze raportu', ['Unit']),
  ])
  assert.deepEqual(uwagi.map((u) => u.slice(0, u.indexOf(', a nie ma'))), [
    'IU-1: dotyka obszaru pieniądze',
    'IU-2: dotyka obszaru uprawnienia',
    'IU-3: dotyka obszaru migracja danych',
    'IU-4: dotyka obszaru parsowanie i daty',
  ])
  assert.match(uwagi[0], /albo powiedz użytkownikowi w handoffie, dlaczego wystarczą przykłady \[Unit\]$/)
})

test('punkt 5: [Własność] bez fast-check w projekcie i bez package.json w polu Pliki = blad; zaleznosc w repo albo wiersz package.json — bez bledu', () => {
  const korzen = mkdtempSync(join(tmpdir(), 'wlasnosc-'))
  try {
    const iu = jednostka('IU-2', 'Kwota raty', ['Unit', 'Własność'])
    assert.equal(bladBrakuFastCheck([jednostka('IU-1', 'x', ['Unit'])], korzen), null, 'plan bez [Własność]')
    assert.match(bladBrakuFastCheck([iu], korzen) ?? '', /^plan ma scenariusze \[Własność\] \(IU-2\), a projekt nie ma fast-check w package\.json — dodaj wiersz package\.json \(Modyfikuj\) w polu Pliki IU-2/)
    assert.equal(bladBrakuFastCheck([jednostka('IU-2', 'x', ['Własność'], ['package.json', 'src/a.test.ts'])], korzen), null)
    writeFileSync(join(korzen, 'package.json'), '{ "devDependencies": { "fast-check": "4.3.0" } }\n')
    assert.equal(bladBrakuFastCheck([iu], korzen), null)
    // Pakiet w podkatalogu (dashboard: frontend/ obok backendu w Pythonie): liczy sie package.json od pliku do korzenia.
    rmSync(join(korzen, 'package.json'))
    mkdirSync(join(korzen, 'frontend'))
    writeFileSync(join(korzen, 'frontend/package.json'), '{ "devDependencies": {} }\n')
    const wFrontendzie = jednostka('IU-3', 'x', ['Własność'], ['frontend/src/kwoty.ts', 'frontend/src/kwoty.test.ts'])
    assert.match(bladBrakuFastCheck([wFrontendzie], korzen) ?? '', /\(IU-3\), a projekt nie ma fast-check w frontend\/package\.json — dodaj wiersz frontend\/package\.json \(Modyfikuj\) w polu Pliki IU-3/)
    writeFileSync(join(korzen, 'frontend/package.json'), '{ "devDependencies": { "fast-check": "4.3.0" } }\n')
    assert.equal(bladBrakuFastCheck([wFrontendzie], korzen), null)
    assert.match(bladBrakuFastCheck([iu, wFrontendzie], korzen) ?? '', /\(IU-2\)/, 'paczka z frontendu nie obsluguje kodu w korzeniu')
    assert.equal(bladBrakuFastCheck([jednostka('IU-4', 'x', ['Własność'], ['backend/kwoty.py', 'tests/test_kwoty.py'])], korzen), null, 'Python ma wlasna biblioteke')
  } finally {
    rmSync(korzen, { recursive: true, force: true })
  }
})

test('punkt 5: [Własność] wymaga pliku testu jak [Unit] i trafia do checkboxow Test zadania', () => {
  const plan = zmien('- [Unit] publikacja szkicu zwraca ofertę ze statusem `opublikowana`',
    '- [Własność] dla dowolnej oferty publikacja zmienia tylko status\n- [Unit] publikacja szkicu zwraca ofertę ze statusem `opublikowana`')
  const iu = parsujPlan(plan).fazy.flatMap((f) => f.iu).find((j) => j.id === 'IU-1')
  assert.deepEqual(iu?.scenariusze.map((s) => s.typ), ['Własność', 'Unit', 'Unit'])
  const bezTestu = sprawdz(zmien('| Test (unit) | `src/services/oferty-service.test.ts` | 0 → 80 | — | nowy |\n', '', plan))
  assert.ok(bezTestu.bledy.includes('IU-1: scenariusze [Własność] bez pliku testu w polu Pliki'), bezTestu.bledy.join('\n'))
})
