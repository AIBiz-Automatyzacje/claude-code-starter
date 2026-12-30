// Srodowisko E2E (P14): parametry .env.e2e, sprawdzenie przed startem (Doctor), decyzja startowa zadania, start i stop serwera.
//
// Uruchomienie: node --test .claude/scripts/e2e/__tests__/srodowisko.test.mjs

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { DOMYSLNY_PORT, komendaStartu, naprawaZrzutu, NARZEDZIE_JAZDY, opisProbyZrzutu, SCIEZKA_ZDROWIA, SYGNATURY_BLOKERA } from '../adapter.mjs'
import { markerBazy, zmiennePolaczenia } from '../marker.mjs'
import { odpowiada, stanSerwera, zatrzymajSerwer } from '../serwer.mjs'
import { bledySrodowiska, konfiguracja, parsujEnv } from '../srodowisko.mjs'
import { restartFazy, startE2e } from '../start.mjs'
import { doWzorca, PROFIL } from '../../stack/profil.mjs'

const ZADANIE = 'docs/active/z'
// Klucze klienta Supabase i pliki env bazy dev z profilu stacku (IU-1.7): test przechodzi na kazdym wariancie profilu.
const { adresSupabase: ADRES, kluczSupabase: [KLUCZ = '', LEGACY = ''], plikiDev, plikE2eLokalny } = PROFIL.env
const DEV = plikiDev[0] ?? '.env'
const BAZA = `${ADRES}=https://e2e.supabase.co\n${LEGACY}=a\nSUPABASE_E2E_DB_URL=postgres://x\nSUPABASE_E2E_SERVICE_ROLE_KEY=s\nE2E_TEST_EMAIL=t@x.pl\nE2E_TEST_PASSWORD=p\n`
/** @type {import('../srodowisko.mjs').Narzedzia} */
const SPRAWNE = { czyIgnorowany: () => true, narzedzieJazdy: () => ({ ok: true, detal: '' }), zrzut: () => ({ ok: true, detal: '' }) }

// Sprzatanie po kazdym tescie, takze padnietym: serwer pipeline'u z pliku PID (zatrzymajSerwer zabija tylko nasz proces),
// log i plik PID w /tmp, katalog projektu.
// Bieg ubity w trakcie (Ctrl+C, limit czasu, recenzent z kill) nie wykonuje afterEach, a serwer startu jest `detached` — zostaje
// sierota z PPID 1 trzymajaca port (macOS 2026-10-27: `node -e createServer…` z katalogu e2e-srodowisko-* zywy od 9 dni). Przed
// biegiem: tylko sieroty z katalogiem roboczym w projekcie testowym — serwery rownoleglego biegu maja zywego rodzica.
test.before(() => {
  const prefiks = join(realpathSync(tmpdir()), 'e2e-srodowisko-')
  let pid = 0
  for (const linia of spawnSync('lsof', ['-d', 'cwd', '-Fpn'], { encoding: 'utf8' }).stdout?.split('\n') ?? []) {
    if (linia.startsWith('p')) pid = Number(linia.slice(1))
    if (!linia.startsWith(`n${prefiks}`) || spawnSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim() !== '1') continue
    try {
      process.kill(pid, 'SIGKILL')
    } catch (blad) {
      if (!(blad instanceof Error && 'code' in blad && blad.code === 'ESRCH')) throw blad
    }
  }
})

/** @type {string[]} */
const PROJEKTY = []
test.afterEach(async () => {
  for (const p of PROJEKTY.splice(0)) {
    const env = existsSync(join(p, '.env.e2e')) ? parsujEnv(readFileSync(join(p, '.env.e2e'), 'utf8')) : {}
    const konf = konfiguracja(p, env)
    await zatrzymajSerwer(konf)
    rmSync(konf.log, { force: true })
    rmSync(konf.pid, { force: true })
    rmSync(p, { recursive: true, force: true })
  }
})

/** @param {{ zadania?: string, env?: string | null, pliki?: Record<string, string> }} o */
function projekt({ zadania = '## Faza 1 — A\n\n- [ ] Test: [E2E] `a` — /a → ok\n', env = null, pliki = {} } = {}) {
  const katalog = mkdtempSync(join(tmpdir(), 'e2e-srodowisko-'))
  PROJEKTY.push(katalog)
  mkdirSync(join(katalog, ZADANIE), { recursive: true })
  writeFileSync(join(katalog, ZADANIE, 'z-zadania.md'), zadania)
  if (env !== null) writeFileSync(join(katalog, '.env.e2e'), env)
  for (const [p, t] of Object.entries(pliki)) {
    mkdirSync(join(katalog, p, '..'), { recursive: true })
    writeFileSync(join(katalog, p), t)
  }
  return katalog
}

/** @param {string} p @returns {import('../srodowisko.mjs').Konfiguracja} konfiguracja z .env.e2e projektu (ta sama co w skrypcie) */
const konfProjektu = (p) => konfiguracja(p, parsujEnv(readFileSync(join(p, '.env.e2e'), 'utf8')))

/** @returns {Promise<number>} wolny port */
function wolnyPort() {
  return new Promise((resolve, reject) => {
    const s = createServer()
    s.on('error', reject)
    s.listen(0, () => {
      const adres = s.address()
      s.close(() => resolve(typeof adres === 'object' && adres ? adres.port : 0))
    })
  })
}

test('parsujEnv: komentarze, export, cudzyslowy, komentarz za wartoscia', () => {
  assert.deepEqual(parsujEnv('# x\nexport A=1\nB="dwa # nie komentarz"\nC=3 # komentarz\n  D = cztery\nE=\'x\' # komentarz\n'), { A: '1', B: 'dwa # nie komentarz', C: '3', D: 'cztery', E: 'x' })
})

test('konfiguracja: domyslnie adres i komenda startu z adaptera z menedzerem z lockfile; parametry z .env.e2e wygrywaja', () => {
  const p = projekt({ pliki: { 'pnpm-lock.yaml': '' } })
  const dom = konfiguracja(p, {})
  assert.equal(dom.url, `http://localhost:${DOMYSLNY_PORT}`)
  assert.equal(dom.start, komendaStartu('pnpm', DOMYSLNY_PORT))
  assert.deepEqual([dom.port, dom.lokalny], [DOMYSLNY_PORT, true])
  assert.equal(konfiguracja(p, { E2E_URL: 'https://app.example.com' }).lokalny, false)
  assert.equal(dom.limitSek, 90)
  assert.equal(dom.bazaE2e, false)
  const wlasne = konfiguracja(p, { E2E_URL: 'http://127.0.0.1:4100', E2E_HEALTH: 'http://127.0.0.1:4100/zdrowie', E2E_START_TIMEOUT: '15' })
  assert.equal(wlasne.start, komendaStartu('pnpm', 4100))
  assert.equal(wlasne.zdrowie, 'http://127.0.0.1:4100/zdrowie')
  assert.equal(wlasne.limitSek, 15)
  assert.equal(konfiguracja(p, { E2E_START: 'node serwer.js' }).start, 'node serwer.js')
  // Wartosc ze spacjami w cudzyslowie: `. .env.e2e` w shellu (db-sync) bez cudzyslowu wykonalby `--filter` jako komende.
  assert.equal(konfiguracja(p, parsujEnv('E2E_START="pnpm --filter @x/web exec vite --mode e2e"\n')).start, 'pnpm --filter @x/web exec vite --mode e2e')
  assert.equal(konfiguracja(p, { SUPABASE_E2E_DB_URL: 'x' }).bazaE2e, true)
  rmSync(p, { recursive: true })
})

test('sprawdzenie: plik poza .gitignore, brak kluczy bazy, ta sama baza co dev, narzedzie jazdy — kazdy blad z naprawa', () => {
  const p = projekt({ pliki: { 'supabase/config.toml': '', [DEV]: `${ADRES}=https://e2e.supabase.co\n` } })
  const bledy = bledySrodowiska(p, parsujEnv(`${ADRES}=https://e2e.supabase.co\n`), {
    jazda: true, narzedzia: { czyIgnorowany: () => false, narzedzieJazdy: () => ({ ok: false, detal: 'brak narzedzia' }) },
  })
  assert.equal(bledy.length, 4)
  assert.match(bledy[0], /\.env\.e2e nie jest w \.gitignore — dopisz go/)
  assert.match(bledy[1], /dedykowanego projektu Supabase e2e/)
  assert.match(bledy[2], new RegExp(`brak kluczy bazy e2e w \\.env\\.e2e: ${KLUCZ} \\(albo legacy ${LEGACY}\\), SUPABASE_E2E_DB_URL, SUPABASE_E2E_SERVICE_ROLE_KEY, E2E_TEST_EMAIL, E2E_TEST_PASSWORD`))
  assert.equal(bledy[3], `${NARZEDZIE_JAZDY.nazwa} nie dziala: brak narzedzia — instalacja: ${NARZEDZIE_JAZDY.instalacja}; diagnoza: ${NARZEDZIE_JAZDY.diagnoza}`)
  rmSync(p, { recursive: true })
})

test('sprawdzenie: projekt bez Supabase nie wymaga kluczy bazy; komplet kluczy i inna baza = zero bledow', () => {
  const bez = projekt()
  assert.deepEqual(bledySrodowiska(bez, {}, { jazda: true, narzedzia: SPRAWNE }), [])
  const z = projekt({ pliki: { 'supabase/config.toml': '', [DEV]: `${ADRES}=https://dev.supabase.co\n` } })
  assert.deepEqual(bledySrodowiska(z, parsujEnv(BAZA), { jazda: true, narzedzia: SPRAWNE }), [])
  rmSync(bez, { recursive: true })
  rmSync(z, { recursive: true })
})

test('sprawdzenie: klucz klienta bazy e2e = publishable albo legacy anon (Supabase wycofuje anon do konca 2026)', () => {
  const p = projekt({ pliki: { 'supabase/config.toml': '' } })
  const publishable = BAZA.replace(LEGACY, KLUCZ)
  assert.deepEqual(bledySrodowiska(p, parsujEnv(publishable), { jazda: false, narzedzia: SPRAWNE }), [])
  assert.deepEqual(bledySrodowiska(p, parsujEnv(BAZA), { jazda: false, narzedzia: SPRAWNE }), [])
  const bez = bledySrodowiska(p, parsujEnv(BAZA.replace(`${LEGACY}=a\n`, '')), { jazda: false, narzedzia: SPRAWNE })
  assert.deepEqual(bez, [`brak kluczy bazy e2e w .env.e2e: ${KLUCZ} (albo legacy ${LEGACY}) — szablon: .claude/templates/e2e-env/README.md`])
  rmSync(p, { recursive: true })
})

test('sprawdzenie: zmieniona wypchnieta migracja (migrations.sum) blokuje baze e2e', () => {
  const p = projekt({ pliki: { 'supabase/migrations/001_a.sql': 'select 2;', 'supabase/migrations.sum': `${'0'.repeat(64)}  001_a.sql\n` } })
  const bledy = bledySrodowiska(p, parsujEnv(BAZA), { jazda: false, narzedzia: SPRAWNE })
  assert.equal(bledy.length, 1)
  assert.match(bledy[0], /^migrations\.sum: supabase\/migrations\/001_a\.sql — migracja zmieniona po zapisie sumy/)
  rmSync(p, { recursive: true })
})

// Pilot Nawykometr, run 1: seedy z guardem markera na bazie bez markera — start „gotowe”, a w runie 0 PASS i oba [E2E] na [Manual].
test('sprawdzenie: seedy z guardem markera wymagaja tabeli markera na bazie e2e (STOP na starcie, nie [Manual] w runie)', async () => {
  const SEED = `do $$ begin if to_regclass('public.e2e_env_marker') is null then raise exception 'nie baza e2e'; end if; end $$;\n`
  const p = projekt({ pliki: { 'supabase/config.toml': '', '.env.e2e': BAZA, [`${PROFIL.e2e.katalogSeedow}/a-seed.sql`]: SEED, [`${PROFIL.e2e.katalogSeedow}/b-seed.sql`]: 'select 1;\n' } })
  /** @type {string[]} */
  const adresy = []
  const brak = { ...SPRAWNE, markerBazy: (/** @type {string} */ a) => { adresy.push(a); return { ok: false, detal: 'brak tabeli public.e2e_env_marker' } } }
  const bledy = bledySrodowiska(p, parsujEnv(BAZA), { jazda: false, narzedzia: brak })
  assert.deepEqual(adresy, ['postgres://x'])
  assert.equal(bledy.length, 1)
  assert.match(bledy[0], new RegExp(`^baza e2e: brak tabeli public\\.e2e_env_marker — 1 seedow \\(np\\. ${doWzorca(PROFIL.e2e.katalogSeedow)}/a-seed\\.sql\\) ma guard`))
  assert.match(bledy[0], /WYLACZNIE na bazie e2e, nigdy na dev ani prod/)
  const jest = { ...SPRAWNE, markerBazy: () => ({ ok: true, detal: 'public.e2e_env_marker jest' }) }
  assert.deepEqual(bledySrodowiska(p, parsujEnv(BAZA), { jazda: false, narzedzia: jest }), [])
  const start = await startE2e(p, null, { uruchom: false, narzedzia: brak })
  assert.equal(start.status, 'niepowodzenie')
  assert.match(start.naprawa, /brak tabeli public\.e2e_env_marker/)
  rmSync(p, { recursive: true })
})

test('sprawdzenie: bez seedow z guardem markera baza nie jest odpytywana', () => {
  const p = projekt({ pliki: { 'supabase/config.toml': '', [`${PROFIL.e2e.katalogSeedow}/a-seed.sql`]: 'delete from goals;\n' } })
  let wywolania = 0
  const licz = { ...SPRAWNE, markerBazy: () => { wywolania++; return { ok: false, detal: 'x' } } }
  assert.deepEqual(bledySrodowiska(p, parsujEnv(BAZA), { jazda: false, narzedzia: licz }), [])
  assert.equal(wywolania, 0)
  rmSync(p, { recursive: true })
})

test('marker: adres bazy rozbity na zmienne libpq (haslo poza argumentami psql)', () => {
  assert.deepEqual(zmiennePolaczenia('postgresql://postgres.ref:p%40ss@aws-0.pooler.supabase.com:5432/postgres?sslmode=require'), {
    PGHOST: 'aws-0.pooler.supabase.com', PGPORT: '5432', PGUSER: 'postgres.ref', PGPASSWORD: 'p@ss', PGDATABASE: 'postgres', PGSSLMODE: 'require',
  })
  assert.deepEqual(zmiennePolaczenia('postgres://u:h@127.0.0.1/'), { PGHOST: '127.0.0.1', PGPORT: '5432', PGUSER: 'u', PGPASSWORD: 'h', PGDATABASE: 'postgres' })
  assert.equal(zmiennePolaczenia('https://e2e.supabase.co'), null)
  assert.equal(zmiennePolaczenia('nie-url'), null)
  assert.match(markerBazy('nie-url').detal, /nie jest adresem postgresql/)
})

test('decyzja startowa: zadanie bez scenariuszy = pominieto; scenariusze bez .env.e2e = brak-srodowiska z naprawa', async () => {
  const bezScen = projekt({ zadania: '## Faza 1 — A\n\n- [ ] Stwórz: `a.ts`\n- [x] Test: [E2E] `a` — /a → ok\n' })
  const w1 = await startE2e(bezScen, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.equal(w1.status, 'pominieto')
  assert.equal(w1.scenariusze, 0)
  const bezEnv = projekt()
  const w2 = await startE2e(bezEnv, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.equal(w2.status, 'brak-srodowiska')
  assert.equal(w2.scenariusze, 1)
  assert.match(w2.naprawa, /\.claude\/templates\/e2e-env\/README\.md/)
  assert.match(w2.naprawa, /\[E2E\] na \[Manual\]/)
  assert.match(w2.naprawa, /node \.claude\/scripts\/e2e\/e2e\.mjs sprawdz --zadanie docs\/active\/z/)
  rmSync(bezScen, { recursive: true })
  rmSync(bezEnv, { recursive: true })
})

test('decyzja startowa: .env.e2e z bledem = niepowodzenie z lista bledow (STOP przed faza 1)', async () => {
  const p = projekt({ env: '' })
  const w = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: { ...SPRAWNE, czyIgnorowany: () => false } })
  assert.equal(w.status, 'niepowodzenie')
  assert.deepEqual(w.bledy, ['.env.e2e nie jest w .gitignore — dopisz go (plik zawiera sekrety)'])
  assert.match(w.naprawa, /^Popraw: \.env\.e2e nie jest w \.gitignore/)
  rmSync(p, { recursive: true })
})

test('start: uruchamia serwer z E2E_START, czeka na sonde, stop zabija tylko swoj proces; nasz serwer bez pliku PID = obcy', async () => {
  const port = await wolnyPort()
  const start = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"`
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\nE2E_START_TIMEOUT=20\n` })
  const w = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.equal(w.status, 'gotowe', w.detal)
  assert.equal(w.serwer, 'uruchomione')
  const konf = konfProjektu(p)
  assert.ok(existsSync(konf.pid))
  // Serwer odpowiada, ale nie ma naszego pliku PID = obcy (P19): STOP startu, proces zostaje.
  const pid = readFileSync(konf.pid, 'utf8')
  rmSync(konf.pid)
  const drugi = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE, politykaObcego: 'stop' })
  assert.deepEqual([drugi.status, drugi.serwer], ['niepowodzenie', 'obcy'])
  assert.equal(await odpowiada(`http://127.0.0.1:${port}`), true)
  writeFileSync(konf.pid, pid)
  assert.equal((await zatrzymajSerwer(konf)).posprzatano, true)
  let dziala = true
  for (let i = 0; i < 20 && dziala; i += 1) {
    dziala = await odpowiada(`http://127.0.0.1:${port}`)
    if (dziala) await new Promise((r) => setTimeout(r, 100))
  }
  assert.equal(dziala, false)
  assert.equal(existsSync(konf.pid), false)
  rmSync(p, { recursive: true })
})

test('start: komenda, ktora konczy sie przed odpowiedzia = niepowodzenie z ogonem logu', async () => {
  const port = await wolnyPort()
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=echo port zajety && exit 3\n` })
  const w = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.equal(w.status, 'niepowodzenie')
  assert.match(w.detal, /zakonczyla sie \(3\)/)
  assert.match(w.detal, /port zajety/)
  rmSync(p, { recursive: true })
})

test('start: brak odpowiedzi w E2E_START_TIMEOUT = niepowodzenie, proces zatrzymany', async () => {
  const port = await wolnyPort()
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=sleep 30\nE2E_START_TIMEOUT=1\n` })
  const w = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.equal(w.status, 'niepowodzenie')
  assert.match(w.detal, /nie odpowiada po 1 s/)
  assert.equal(existsSync(konfiguracja(p, {}).pid), false)
  rmSync(p, { recursive: true })
})

test('sprawdz bez startu (Doctor): gotowe przy poprawnym .env.e2e, serwer brak', async () => {
  const port = await wolnyPort()
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\n` })
  const w = await startE2e(p, ZADANIE, { uruchom: false, narzedzia: SPRAWNE })
  assert.equal(w.status, 'gotowe')
  assert.equal(w.serwer, 'brak')
  assert.match(w.detal, /autopilot uruchomi/)
  rmSync(p, { recursive: true })
})

test('bez zadania (Doctor i Launch skilla weryfikacji): sprawdzenie zawsze; brak .env.e2e = brak-srodowiska z komenda bez --zadanie', async () => {
  const p = projekt({ zadania: '## Faza 1 — A\n\n- [ ] Stwórz: `a.ts`\n' })
  const bez = await startE2e(p, null, { uruchom: false, narzedzia: SPRAWNE })
  assert.equal(bez.status, 'brak-srodowiska')
  assert.equal(bez.scenariusze, null)
  assert.match(bez.detal, /repo nie ma \.env\.e2e/)
  assert.match(bez.naprawa, /\.claude\/templates\/e2e-env\/README\.md/)
  assert.match(bez.naprawa, /node \.claude\/scripts\/e2e\/e2e\.mjs sprawdz$/)
  assert.doesNotMatch(bez.naprawa, /--zadanie|\[Manual\]/)
  const port = await wolnyPort()
  writeFileSync(join(p, '.env.e2e'), `E2E_URL=http://127.0.0.1:${port}\n`)
  const ok = await startE2e(p, null, { uruchom: false, narzedzia: SPRAWNE })
  assert.deepEqual([ok.status, ok.serwer], ['gotowe', 'brak'])
  const blad = await startE2e(p, null, { uruchom: false, narzedzia: { ...SPRAWNE, narzedzieJazdy: () => ({ ok: false, detal: 'chrome: fail' }) } })
  assert.equal(blad.status, 'niepowodzenie')
  assert.match(blad.naprawa, /e2e\.mjs sprawdz$/)
})

test('E2E_URL bez schematu albo nie-URL = blad sprawdzenia z naprawa, nie wyjatek skryptu', () => {
  const p = projekt()
  for (const url of ['localhost:5173', 'nie-url', '127.0.0.1:3000']) {
    const konf = konfiguracja(p, { E2E_URL: url })
    assert.match(konf.blad ?? '', /E2E_URL .* — podaj pelny adres http\(s\):\/\//, url)
    const bledy = bledySrodowiska(p, { E2E_URL: url }, { jazda: false, narzedzia: SPRAWNE })
    assert.equal(bledy.length, 1, url)
  }
  rmSync(p, { recursive: true })
})

test('guard tozsamosci dziala takze bez katalogu supabase/ (adres Supabase klienta w .env.e2e = jak w pliku env bazy dev)', () => {
  const p = projekt({ pliki: { [DEV]: `${ADRES}=https://dev.supabase.co\n` } })
  const bledy = bledySrodowiska(p, { [ADRES]: 'https://dev.supabase.co' }, { jazda: false, narzedzia: SPRAWNE })
  assert.equal(bledy.length, 1)
  assert.match(bledy[0], /dedykowanego projektu Supabase e2e/)
  rmSync(p, { recursive: true })
})

test('limit startu przyciety do 500 s (limit Basha agenta 600 s minus probny zrzut przed startem)', () => {
  assert.equal(konfiguracja('/tmp/x', { E2E_START_TIMEOUT: '9999' }).limitSek, 500)
})

test('wlasny serwer z poprzedniego runu (zywy PID) = uruchomione, nie zastany; stan serwera z ogonem logu', async () => {
  const port = await wolnyPort()
  const start = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"`
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\n` })
  assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })).serwer, 'uruchomione')
  const ponowny = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.equal(ponowny.serwer, 'uruchomione')
  assert.doesNotMatch(ponowny.detal, /zastany/)
  const konf = konfProjektu(p)
  const stan = stanSerwera(konf)
  assert.equal(stan.zyje, true)
  assert.equal(typeof stan.ogonLogu, 'string')
  await zatrzymajSerwer(konf)
  assert.equal(stanSerwera(konf).zyje, false)
  rmSync(p, { recursive: true })
})

test('guard tozsamosci: plik env bazy dev ma adres Supabase klienta, a .env.e2e nie (aplikacja w trybie e2e doczyta baze dev); porownanie po origin', () => {
  const p = projekt({ pliki: { [DEV]: `${ADRES}=https://dev.supabase.co\n` } })
  const brak = bledySrodowiska(p, { E2E_URL: 'http://localhost:5173' }, { jazda: false, narzedzia: SPRAWNE })
  assert.equal(brak.length, 1)
  assert.match(brak[0], new RegExp(`brak ${ADRES} w \\.env\\.e2e`))
  const ukosnik = bledySrodowiska(p, { [ADRES]: 'https://dev.supabase.co/' }, { jazda: false, narzedzia: SPRAWNE })
  assert.match(ukosnik[0] ?? '', /dedykowanego projektu Supabase e2e/)
  rmSync(p, { recursive: true })
})

test('E2E_HEALTH bez schematu = blad sprawdzenia (inaczej czekanie przez caly limit startu)', () => {
  const p = projekt()
  const bledy = bledySrodowiska(p, { E2E_HEALTH: 'localhost:5173/zdrowie' }, { jazda: false, narzedzia: SPRAWNE })
  assert.equal(bledy.length, 1)
  assert.match(bledy[0], /E2E_HEALTH/)
  rmSync(p, { recursive: true })
})

test('plik PID z cudzym procesem albo PID 1: serwer nie jest nasz, stop nikogo nie zabija', async () => {
  const port = await wolnyPort()
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\n` })
  const konf = konfProjektu(p)
  for (const tresc of ['1', String(process.pid), JSON.stringify({ pid: process.pid, start: 'inna komenda', odcisk: 'x' })]) {
    writeFileSync(konf.pid, tresc)
    const stan = stanSerwera(konf)
    assert.equal(stan.nasz, false, tresc)
    assert.equal((await zatrzymajSerwer(konf)).posprzatano, true, tresc)
    assert.equal(existsSync(konf.pid), false, 'plik PID usuniety, proces zostaje')
  }
  rmSync(p, { recursive: true })
})

// P25 A2 (vibersi etap 5): stary E2E_START uruchamial sam Vite, ktory na /healthz zwraca index.html (200) — sonda „< 500”
// uznala srodowisko za gotowe, a zapisy przez /api dostawaly 404 w trzech fazach. E2E_HEALTH_TRESC wymaga tresci odpowiedzi.
test('start: E2E_HEALTH_TRESC — odpowiedz bez oczekiwanej tresci (fallback SPA) = niepowodzenie z trescia w detalu; z trescia = gotowe', async () => {
  const port = await wolnyPort()
  const spa = `node -e "require('http').createServer((q,s)=>s.end('<!doctype html><div id=root>')).listen(${port})"`
  const env = (/** @type {string} */ start) => `E2E_URL=http://127.0.0.1:${port}\nE2E_HEALTH=http://127.0.0.1:${port}/healthz\nE2E_HEALTH_TRESC='"status":"ok"'\nE2E_START=${start}\nE2E_START_TIMEOUT=1\n`
  const p = projekt({ env: env(spa) })
  try {
    const w = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
    assert.equal(w.status, 'niepowodzenie')
    assert.match(w.detal, /nie odpowiada po 1 s/)
    assert.match(w.detal, /oczekiwana treść „"status":"ok"”/)
    const api = `node -e "require('http').createServer((q,s)=>s.end(JSON.stringify({data:{status:'ok'}}))).listen(${port})"`
    writeFileSync(join(p, '.env.e2e'), env(api))
    const ok = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
    assert.equal(ok.status, 'gotowe', ok.detal)
  } finally {
    await zatrzymajSerwer(konfProjektu(p))
    rmSync(p, { recursive: true })
  }
})

test('odpowiada: bez oczekiwanej tresci wystarcza status < 500; z trescia — tylko odpowiedz, ktora ja zawiera', async () => {
  const port = await wolnyPort()
  const serwer = (await import('node:http')).createServer((_q, s) => s.end('<html>')).listen(port)
  try {
    await new Promise((r) => serwer.once('listening', r))
    assert.equal(await odpowiada(`http://127.0.0.1:${port}`), true)
    assert.equal(await odpowiada(`http://127.0.0.1:${port}`, '"status":"ok"'), false)
    assert.equal(await odpowiada(`http://127.0.0.1:${port}`, '<html>'), true)
  } finally {
    serwer.closeAllConnections()
    await new Promise((r) => serwer.close(r))
  }
})

// P3 pkt 96 M9: granica sondy — 500 to awaria serwera, 499 jeszcze odpowiedz (mutacja `>= 500` → `> 500` przezywala).
test('odpowiada: status 500 = nie odpowiada, 499 = odpowiada (granica sondy)', async () => {
  const port = await wolnyPort()
  const serwer = (await import('node:http')).createServer((q, s) => {
    s.statusCode = Number((q.url ?? '/').slice(1)) || 200
    s.end('x')
  }).listen(port)
  try {
    await new Promise((r) => serwer.once('listening', r))
    assert.equal(await odpowiada(`http://127.0.0.1:${port}/500`), false)
    assert.equal(await odpowiada(`http://127.0.0.1:${port}/499`), true)
  } finally {
    serwer.closeAllConnections()
    await new Promise((r) => serwer.close(r))
  }
})

// P3 pkt 96 M10: nasz zywy serwer z aktualna konfiguracja, ktory przestal oddawac E2E_HEALTH_TRESC, nie jest „uruchomione” —
// start sprawdza tresc takze na sciezce serwera aktualnego (mutacja bez `konf.zdrowieTresc` przezywala).
test('start: nasz aktualny serwer bez oczekiwanej tresci sondy = restart, nie uruchomione bez sprawdzenia', async () => {
  const port = await wolnyPort()
  const start = `node -e "require('http').createServer((q,s)=>s.end(require('fs').existsSync('spa')?'<html>':'{\\"status\\":\\"ok\\"}')).listen(${port})"`
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_HEALTH_TRESC='"status":"ok"'\nE2E_START=${start}\nE2E_START_TIMEOUT=1\n` })
  const pierwszy = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.equal(pierwszy.serwer, 'uruchomione', pierwszy.detal)
  writeFileSync(join(p, 'spa'), '')
  const drugi = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.equal(drugi.status, 'niepowodzenie', 'serwer bez tresci sondy zrestartowany i nadal bez niej')
  assert.match(drugi.detal, /oczekiwana treść/)
})

const NA_WINDOWS = process.platform === 'win32'
/** @param {number} pid proces serwera z calym drzewem (Windows nie ma grup procesow: taskkill /T) */
function zabijZZewnatrz(pid) {
  if (NA_WINDOWS) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
  else process.kill(-pid, 'SIGTERM')
}

test('stan: nasz serwer zabity z zewnatrz = nasz, nie zyje; serwer zastany (bez PID) = nie nasz', async () => {
  const port = await wolnyPort()
  const start = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"`
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\n` })
  await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  const konf = konfProjektu(p)
  assert.deepEqual({ nasz: stanSerwera(konf).nasz, zyje: stanSerwera(konf).zyje }, { nasz: true, zyje: true })
  const { pid } = JSON.parse(readFileSync(konf.pid, 'utf8'))
  zabijZZewnatrz(pid)
  await new Promise((r) => setTimeout(r, 300))
  assert.deepEqual({ nasz: stanSerwera(konf).nasz, zyje: stanSerwera(konf).zyje }, { nasz: true, zyje: false })
  await zatrzymajSerwer(konf)
  assert.equal(stanSerwera(konf).nasz, false)
  rmSync(p, { recursive: true })
})

/** @param {string} url @returns {Promise<string>} */
const odpowiedz = async (url) => (await fetch(url)).text()

test('zmiana .env.e2e: nasz serwer ze stara konfiguracja zatrzymany i uruchomiony od nowa (poprawka operatora dziala)', async () => {
  const port = await wolnyPort()
  const start = `node -e "require('http').createServer((q,s)=>s.end(process.env.MARK)).listen(${port})"`
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\nMARK=a\n` })
  assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })).serwer, 'uruchomione')
  assert.equal(await odpowiedz(`http://127.0.0.1:${port}`), 'a')
  writeFileSync(join(p, '.env.e2e'), `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\nMARK=b\n`)
  const ponowny = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.equal(ponowny.serwer, 'uruchomione', ponowny.detal)
  assert.equal(await odpowiedz(`http://127.0.0.1:${port}`), 'b')
})

test('nasz serwer zywy, ale zawieszony (nie odpowiada): start zatrzymuje go i uruchamia od nowa', {
  skip: NA_WINDOWS && 'Windows nie ma SIGSTOP (zawieszenia procesu sygnalem)',
}, async () => {
  const port = await wolnyPort()
  const start = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"`
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\nE2E_START_TIMEOUT=20\n` })
  await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  const { pid } = JSON.parse(readFileSync(konfProjektu(p).pid, 'utf8'))
  process.kill(-pid, 'SIGSTOP')
  const w = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.equal(w.serwer, 'uruchomione', w.detal)
  assert.notEqual(JSON.parse(readFileSync(konfProjektu(p).pid, 'utf8')).pid, pid)
})

test('PID ponownie uzyty przez inny proces uzytkownika (inny czas startu): nie nasz, stop go nie zabija', async () => {
  const p = projekt({ env: 'E2E_URL=http://127.0.0.1:1\n' })
  const konf = konfProjektu(p)
  const { spawn } = await import('node:child_process')
  const obcy = spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'])
  writeFileSync(konf.pid, JSON.stringify({ pid: obcy.pid, start: konf.start, odcisk: konf.odcisk, uruchomiony: 'Mon Jan  1 00:00:00 2024' }))
  assert.equal(stanSerwera(konf).zyje, false)
  await zatrzymajSerwer(konf)
  assert.equal(obcy.exitCode, null)
  assert.equal(obcy.kill(), true, 'obcy proces przezyl stop')
})

test('guard tozsamosci uwzglednia plik env e2e o najwyzszym priorytecie (web: .env.e2e.local)', { skip: plikE2eLokalny === null && 'stack bez takiego pliku' }, () => {
  const p = projekt({ pliki: { [DEV]: `${ADRES}=https://dev.supabase.co\n`, [plikE2eLokalny ?? '']: `${ADRES}=https://dev.supabase.co\n` } })
  const bledy = bledySrodowiska(p, { [ADRES]: 'https://e2e.supabase.co' }, { jazda: false, narzedzia: SPRAWNE })
  assert.equal(bledy.length, 1)
  assert.match(bledy[0], new RegExp(doWzorca(plikE2eLokalny ?? '')))
})

// Smoke P16 (wf_1a28a396-1e1): autopilot startowal serwer w sesji z LANG=pl_PL.UTF-8, stop szedl z powloki z innym locale.
// `ps -o lstart=` formatuje date wg locale („pt.  9 paź” vs „Fri Oct  9”), wiec czas startu z pliku PID nie zgadzal sie z odczytem
// i stop uznal wlasny serwer za obcy. Czas startu jest zawsze czytany w locale C.
test('stop z innym locale niz start zatrzymuje wlasny serwer (czas startu w locale C)', async () => {
  const port = await wolnyPort()
  const start = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"`
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\nE2E_START_TIMEOUT=20\n` })
  const lcAll = process.env.LC_ALL
  try {
    process.env.LC_ALL = 'pl_PL.UTF-8'
    const w = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
    assert.equal(w.serwer, 'uruchomione', w.detal)
    process.env.LC_ALL = 'C'
    const konf = konfProjektu(p)
    assert.equal(stanSerwera(konf).zyje, true, 'wlasny serwer uznany za obcy przy innym locale')
    assert.match((await zatrzymajSerwer(konf)).detal, /zatrzymany serwer PID/)
  } finally {
    if (lcAll === undefined) delete process.env.LC_ALL
    else process.env.LC_ALL = lcAll
  }
})

// P17 (vibersi etap 1): projekt od zera — repo bez aplikacji (brak package.json albo package.json bez zaleznosci), a komenda
// startu nie ma czego uruchomic. To nie awaria srodowiska: serwer wystartuje restart przed testerem pierwszej fazy, ktora go
// potrzebuje. Rozpoznanie po strukturze repo, nie po stanie faz — projekt z aplikacja (swiezy klon bez node_modules, literowka
// w E2E_START) dostaje dalej STOP z naprawa.
test('start: repo bez aplikacji + komenda bez programu = odroczone; projekt z aplikacja albo inny blad = niepowodzenie', async () => {
  const port = await wolnyPort()
  const pnpm = `E2E_URL=http://127.0.0.1:${port}\nE2E_START=echo ' ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL  Command "vite" not found' && exit 254\n`
  const p = projekt({ env: pnpm })
  const odroczone = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.equal(odroczone.status, 'odroczone', odroczone.detal)
  assert.match(odroczone.detal, /aplikacji jeszcze nie ma .*Command "vite" not found/)
  assert.equal(odroczone.serwer, 'brak')
  // vibersi przed etapem 1: package.json ze skryptami scrapera, bez zaleznosci — nadal projekt od zera.
  writeFileSync(join(p, 'package.json'), JSON.stringify({ name: 'v', scripts: { scrape: 'node s.mjs' } }))
  assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })).status, 'odroczone')
  writeFileSync(join(p, '.env.e2e'), `E2E_URL=http://127.0.0.1:${port}\nE2E_START=program-ktorego-nie-ma-e2e\n`)
  assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })).status, 'odroczone')
  // Aplikacja jest (vite w devDependencies), tylko bez node_modules albo z literowka w E2E_START — STOP z naprawa.
  writeFileSync(join(p, 'package.json'), JSON.stringify({ name: 'v', devDependencies: { vite: '8.3.4' } }))
  assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })).status, 'niepowodzenie')
  writeFileSync(join(p, '.env.e2e'), pnpm)
  assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })).status, 'niepowodzenie')
  rmSync(join(p, 'package.json'))
  writeFileSync(join(p, '.env.e2e'), `E2E_URL=http://127.0.0.1:${port}\nE2E_START=echo port zajety && exit 3\n`)
  assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })).status, 'niepowodzenie', 'blad bez sygnalu braku programu')
})

// P17: start, ktory padl przed odpowiedzia, zostawia plik PID martwego procesu — `stan` pokazuje nasz martwy serwer z ogonem
// logu (kod fazy go polozyl), zamiast „nie nasz” (tester bralby to za awarie srodowiska).
test('start padniety przed odpowiedzia: stan = nasz, nie zyje, ogon logu z bledem; nastepny start nadpisuje plik PID', async () => {
  const port = await wolnyPort()
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=echo "Error: Cannot find module vite-plugin-x" && exit 1\n`, pliki: { 'package.json': JSON.stringify({ devDependencies: { vite: '8' } }) } })
  assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })).status, 'niepowodzenie')
  const stan = stanSerwera(konfProjektu(p))
  assert.deepEqual([stan.nasz, stan.zyje], [true, false])
  assert.match(stan.ogonLogu, /Cannot find module vite-plugin-x/)
})

// P17: baza e2e w zadaniu bez scenariuszy i makiet — db-sync i advisors biegna, ale po guardzie tozsamosci (db-sync wgrywa migracje).
test('start bez scenariuszy z baza e2e: guard tozsamosci przechodzi = pominieto z baza; baza jak dev = pominieto bez bazy z powodem', async () => {
  const bezScen = '## Faza 1 — A\n\n- [ ] Stwórz: `supabase/migrations/1_a.sql`\n'
  const p = projekt({ zadania: bezScen, env: BAZA })
  const ok = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.deepEqual([ok.status, ok.bazaE2e, ok.serwer], ['pominieto', true, 'brak'])
  assert.match(ok.detal, /baza e2e sprawna — db-sync i advisors/)
  writeFileSync(join(p, DEV), `${ADRES}=https://e2e.supabase.co\n`)
  const dev = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.deepEqual([dev.status, dev.bazaE2e], ['pominieto', false])
  assert.match(dev.detal, new RegExp(`baza e2e wylaczona.*taki sam jak w ${doWzorca(plikiDev.join(' / '))}`))
  const bezEnv = await startE2e(projekt({ zadania: bezScen }), ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.equal(bezEnv.bazaE2e, false)
})

// Dashboard, czesc C (30.12.2026): STOP zostawil serwer, nastepny przebieg nie mial juz scenariuszy i serwer dzialal po zakonczeniu zadania.
test('start bez scenariuszy: serwer z zatrzymanego przebiegu = uruchomione (autopilot zatrzyma go na koncu), po jego zatrzymaniu = brak', async () => {
  const port = await wolnyPort()
  const start = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"`
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\nE2E_START_TIMEOUT=20\n` })
  assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })).status, 'gotowe')
  const plik = join(p, ZADANIE, readdirSync(join(p, ZADANIE)).find((n) => n.endsWith('-zadania.md')) ?? '')
  writeFileSync(plik, readFileSync(plik, 'utf8').replaceAll('- [ ]', '- [x]'))
  const w = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.deepEqual([w.status, w.serwer], ['pominieto', 'uruchomione'])
  assert.match(w.detal, /dziala jeszcze serwer z poprzedniego przebiegu \(PID \d+\)/)
  await zatrzymajSerwer(konfProjektu(p))
  const po = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
  assert.deepEqual([po.status, po.serwer], ['pominieto', 'brak'])
})

// P17: serwer z bootstrapu nie wczytuje pliku konfiguracji, ktorego nie bylo przy jego starcie (vibersi: vite.config.ts z IU-1
// -> 500 w fazie 4). Restart przed testerem fazy: nasz serwer od nowa; faza bez scenariuszy i makiet — bez restartu.
test('restart fazy: serwer od nowa widzi plik powstaly po starcie; faza bez scenariuszy = pominieto; token advisors nie idzie do serwera', async () => {
  const port = await wolnyPort()
  const start = `node -e "const fs=require('fs');const t=fs.existsSync('konfig.txt')?fs.readFileSync('konfig.txt','utf8'):'brak';require('http').createServer((q,s)=>s.end(t+'|'+(process.env.SUPABASE_ACCESS_TOKEN||'-'))).listen(${port})"`
  const zadania = '## Faza 1 — A\n\n- [ ] Stwórz: `a.ts`\n\n## Faza 2 — B\n\n- [ ] Test: [E2E] `b` — /b → ok\n'
  const p = projekt({ zadania, env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\nE2E_START_TIMEOUT=20\nSUPABASE_ACCESS_TOKEN=tajny\n` })
  // Token z powloki operatora tez nie idzie do serwera (nie tylko kopia z .env.e2e).
  const zPowloki = process.env.SUPABASE_ACCESS_TOKEN
  process.env.SUPABASE_ACCESS_TOKEN = 'z-powloki'
  try {
    const url = `http://127.0.0.1:${port}`
    assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })).status, 'gotowe')
    assert.equal(await odpowiedz(url), 'brak|-')
    writeFileSync(join(p, 'konfig.txt'), 'nowa')
    const bezScenariuszy = await restartFazy(p, ZADANIE, 1)
    assert.equal(bezScenariuszy.status, 'pominieto')
    assert.equal(await odpowiedz(url), 'brak|-')
    const w = await restartFazy(p, ZADANIE, 2)
    assert.equal(w.status, 'gotowe', w.detal)
    assert.equal(w.serwer, 'uruchomione')
    assert.equal(w.scenariusze, 1)
    // Serwer czyta plik tylko przy starcie, wiec „nowa” dowodzi nowego procesu. PID-u nie porownujemy: Windows potrafi nadac ten sam.
    assert.equal(await odpowiedz(url), 'nowa|-')
  } finally {
    if (zPowloki === undefined) delete process.env.SUPABASE_ACCESS_TOKEN
    else process.env.SUPABASE_ACCESS_TOKEN = zPowloki
  }
})

test('restart fazy: komenda, ktora pada = niepowodzenie z logiem, bez pola obcy', async () => {
  const port = await wolnyPort()
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=exit 1\n` })
  const pada = await restartFazy(p, ZADANIE, 1)
  assert.equal(pada.status, 'niepowodzenie')
  assert.match(pada.detal, /zakonczyla sie \(1\)/)
  assert.equal(pada.obcy, null)
  assert.equal(pada.log, konfProjektu(p).log)
})

// P19 (vibersi etap 2): `/weryfikacja-setup` uruchomil zwykly `vite --port 5173` na bazie dev, start E2E przyjal go jako
// „zastany” i fazy 4–5 daly 9 scenariuszy SKIP. Obcy serwer = prawdziwy proces HTTP spoza pipeline'u na porcie E2E.
/** @param {number} port @returns {Promise<import('node:child_process').ChildProcess>} proces HTTP spoza pipeline'u, gotowy na porcie */
async function obcySerwerHttp(port) {
  const { spawn } = await import('node:child_process')
  const dziecko = spawn(process.execPath, ['-e', `require('http').createServer((q,s)=>s.end('obcy')).listen(${port})`], { stdio: 'ignore' })
  for (let i = 0; i < 50 && !(await odpowiada(`http://127.0.0.1:${port}`)); i += 1) await new Promise((r) => setTimeout(r, 100))
  return dziecko
}

test('obcy serwer HTTP na porcie E2E: start i sprawdzenie = STOP z PID-em, komenda i naprawa; serwer zostaje nietkniety', async () => {
  const port = await wolnyPort()
  const obcy = await obcySerwerHttp(port)
  try {
    const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=node -e "setInterval(()=>{},1000)"\n` })
    for (const uruchom of [true, false]) {
      const w = await startE2e(p, ZADANIE, { uruchom, narzedzia: SPRAWNE, politykaObcego: 'stop' })
      assert.deepEqual([w.status, w.serwer], ['niepowodzenie', 'obcy'], `uruchom=${uruchom}: ${w.detal}`)
      // Windows: linia polecen procesu ma sciezke node.exe i argumenty w cudzyslowach (Win32_Process.CommandLine).
      const komenda = NA_WINDOWS ? `.*node(\\.exe)?"? -e "?require\\('http'\\)` : `\\S*node -e require\\('http'\\)`
      assert.match(w.detal, new RegExp(`na porcie ${port} dziala serwer spoza pipeline'u — PID ${obcy.pid}: ${komenda}`))
      const [zabij, kto] = NA_WINDOWS
        ? [`taskkill /PID ${obcy.pid} /T /F`, `Get-NetTCPConnection -State Listen -LocalPort ${port}`]
        : [`kill ${obcy.pid}`, `lsof -nP -iTCP:${port} -sTCP:LISTEN`]
      assert.match(w.naprawa, new RegExp(`^Zatrzymaj go: \`${zabij}\`.*E2E_URL=http://localhost:<port>.*${kto}`))
      assert.match(w.naprawa, /Sprawdzenie: node \.claude\/scripts\/e2e\/e2e\.mjs sprawdz --zadanie docs\/active\/z$/)
    }
    assert.equal(existsSync(konfProjektu(p).pid), false, 'pipeline nie uruchomil wlasnego serwera')
    assert.equal(await odpowiedz(`http://127.0.0.1:${port}`), 'obcy')
  } finally {
    obcy.kill()
  }
})

test('obcy serwer HTTP zajal port w trakcie runu: restart fazy = niepowodzenie z polem obcy (PID), bez logu; serwer zostaje', async () => {
  const port = await wolnyPort()
  const start = `node -e "require('http').createServer((q,s)=>s.end('nasz')).listen(${port})"`
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\nE2E_START_TIMEOUT=20\n` })
  assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })).serwer, 'uruchomione')
  await zatrzymajSerwer(konfProjektu(p))
  const obcy = await obcySerwerHttp(port)
  try {
    const w = await restartFazy(p, ZADANIE, 1, { politykaObcego: 'stop' })
    assert.deepEqual([w.status, w.serwer, w.obcy?.pid, w.log], ['niepowodzenie', 'obcy', obcy.pid, null], w.detal)
    assert.match(w.detal, new RegExp(`PID ${obcy.pid}: `))
    assert.doesNotMatch(w.detal, /kill/, 'detal idzie do testera jako przyczyna — bez polecenia kill')
    assert.match(w.naprawa ?? '', new RegExp(`^Zatrzymaj go: \`${NA_WINDOWS ? `taskkill /PID ${obcy.pid} /T /F` : `kill ${obcy.pid}`}\``))
    assert.equal(await odpowiedz(`http://127.0.0.1:${port}`), 'obcy')
  } finally {
    obcy.kill()
  }
})

// P19 (vibersi etap 2, faza 6): `agent-browser screenshot` wisial nawet na about:blank — probny zrzut na starcie (limit 30 s)
// zatrzymuje start z naprawa, zanim tester zaplaci za obejscie. Sprawdzenie bez startu (Doctor, gotowosc planu) zrzutu nie robi.
test('probny zrzut na starcie: porazka = niepowodzenie przed startem serwera z naprawa; sprawdz bez startu zrzutu nie robi', async () => {
  const port = await wolnyPort()
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"\n` })
  let proby = 0
  const wiszacy = { ...SPRAWNE, zrzut: () => { proby += 1; return { ok: false, detal: 'nie skonczyl sie w 30 s' } } }
  const w = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: wiszacy })
  assert.equal(w.status, 'niepowodzenie')
  assert.equal(w.detal, `${opisProbyZrzutu}: nie skonczyl sie w 30 s`)
  assert.equal(w.naprawa, `${naprawaZrzutu} Sprawdzenie startu: node .claude/scripts/e2e/e2e.mjs start --zadanie docs/active/z`)
  assert.equal(await odpowiada(`http://127.0.0.1:${port}`), false, 'serwer nie wystartowal')
  assert.equal((await startE2e(p, ZADANIE, { uruchom: false, narzedzia: wiszacy })).status, 'gotowe')
  assert.equal(proby, 1)
})

// Recenzja P19: stary `.env.e2e` z samym `E2E_START ... --port 5173` (szablon smoke-autopilot sprzed P19) po zmianie domyslnego
// E2E_URL na 5174 — serwer na 5173, sonda na 5174, STOP po limicie z bledna przyczyna. Teraz blad konfiguracji z naprawa.
test('E2E_START z --port innym niz port E2E_URL = blad konfiguracji z naprawa; ten sam port albo brak --port = bez bledu', () => {
  const stary = konfiguracja('/tmp/x', { E2E_START: 'pnpm --filter web exec serwer --port 3999 --strictPort' })
  assert.equal(stary.blad, `E2E_START uruchamia serwer na porcie 3999, a E2E_URL wskazuje port ${DOMYSLNY_PORT} — ustaw w .env.e2e E2E_URL=http://localhost:3999 albo zmien --port w E2E_START na ${DOMYSLNY_PORT}`)
  assert.equal(konfiguracja('/tmp/x', { E2E_URL: 'http://localhost:3999', E2E_START: 'serwer --port=3999' }).blad, null)
  assert.equal(konfiguracja('/tmp/x', { E2E_START: 'node serwer.js' }).blad, null)
})

// Recenzja P19: E2E_HEALTH na innej, stale dzialajacej usludze nie jest obcym serwerem na porcie E2E (lsof sprawdza port E2E_URL).
test('E2E_HEALTH wskazuje inna dzialajaca usluge, port E2E wolny = start, nie obcy', async () => {
  const port = await wolnyPort()
  const portInnej = await wolnyPort()
  const inna = await obcySerwerHttp(portInnej)
  try {
    const zdrowie = `http://127.0.0.1:${portInnej}`
    const start = `node -e "require('http').createServer((q,s)=>s.end('nasz')).listen(${port})"`
    const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_HEALTH=${zdrowie}\nE2E_START=${start}\nE2E_START_TIMEOUT=20\n` })
    const w = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })
    assert.deepEqual([w.status, w.serwer], ['gotowe', 'uruchomione'], w.detal)
  } finally {
    inna.kill()
  }
})

// Recenzja P19: potomek naszego serwera, ktory przezyl SIGTERM po smierci rodzica, trzymal port — restart widzial go jako obcy
// i kazal operatorowi zabic wlasny proces pipeline'u. Zatrzymanie dobija cala grupe procesu.
test('restart: potomek naszego serwera ignorujacy SIGTERM ginie z grupa — restart uruchamia serwer, nie zglasza obcego', {
  skip: NA_WINDOWS && 'POSIX: SIGTERM i `& wait`; na Windows taskkill /T /F zatrzymuje drzewo bez sygnalow',
}, async () => {
  const port = await wolnyPort()
  const start = `node -e "process.on('SIGTERM',()=>{});require('http').createServer((q,s)=>s.end('nasz')).listen(${port})" & wait`
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\nE2E_START_TIMEOUT=20\n` })
  assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE })).serwer, 'uruchomione')
  const w = await restartFazy(p, ZADANIE, 1)
  assert.deepEqual([w.status, w.serwer, w.obcy], ['gotowe', 'uruchomione', null], w.detal)
})

// D11 (IU-1.8): polityka obcego procesu na porcie E2E z adaptera. `stop` (web, P19) zostawia obcy serwer ze STOP-em startu
// (test wyzej); `zastap` (stack, w ktorym serwer czyta env przy starcie — Metro w Expo) zatrzymuje obcy proces z PID-em
// i stawia serwer pipeline'u. Bez PID-u (lsof niedostepny, host nielokalny) zastapic nie ma czego — zostaje STOP.
test('start z polityka zastap: obcy serwer z PID-em zatrzymany, nasz uruchomiony; sprawdzenie bez startu nie blokuje', {
  skip: !NA_WINDOWS && spawnSync('lsof', ['-v']).error ? 'brak lsof' : false,
}, async () => {
  const port = await wolnyPort()
  const kod = `require('http').createServer((q,s)=>s.end('ok')).listen(${port})`
  const obcy = spawn(process.execPath, ['-e', kod], { stdio: 'ignore' })
  try {
    for (let i = 0; i < 50 && !(await odpowiada(`http://127.0.0.1:${port}`)); i += 1) await new Promise((r) => setTimeout(r, 100))
    const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=node -e "${kod}"\nE2E_START_TIMEOUT=20\n` })
    const sprawdzenie = await startE2e(p, ZADANIE, { uruchom: false, narzedzia: SPRAWNE, politykaObcego: 'zastap' })
    assert.equal(sprawdzenie.status, 'gotowe', sprawdzenie.detal)
    assert.match(sprawdzenie.detal, new RegExp(`start zastapi obcy serwer PID ${obcy.pid}`))
    const w = await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE, politykaObcego: 'zastap' })
    assert.deepEqual([w.status, w.serwer], ['gotowe', 'uruchomione'], w.detal)
    assert.match(w.detal, new RegExp(`zastapiony obcy serwer PID ${obcy.pid}`))
    for (let i = 0; i < 50 && obcy.exitCode === null && obcy.signalCode === null; i += 1) await new Promise((r) => setTimeout(r, 100))
    assert.notEqual(obcy.signalCode ?? obcy.exitCode, null, 'obcy proces zyje')
    assert.equal(stanSerwera(konfProjektu(p)).zyje, true, 'na porcie dziala serwer pipeline\'u')
  } finally {
    obcy.kill('SIGKILL')
  }
})

// IU-2.3: kroki stacku wokol serwera z adaptera (Expo: urzadzenie i plik env przed startem, canary po odpowiedzi serwera).
test('kroki stacku: przedStartem przed zrzutem i serwerem, poStarcie po odpowiedzi; szczegoly w detalu', async () => {
  const port = await wolnyPort()
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"\nE2E_START_TIMEOUT=20\n`, pliki: { 'package.json': JSON.stringify({ dependencies: { a: '1.0.0' } }) } })
  /** @type {string[]} */
  const kolejnosc = []
  const w = await startE2e(p, ZADANIE, {
    uruchom: true,
    narzedzia: { ...SPRAWNE, zrzut: () => { kolejnosc.push('zrzut'); return { ok: true, detal: '' } } },
    kroki: {
      przedStartem: (_p, env) => { kolejnosc.push(`przed:${env.E2E_URL === `http://127.0.0.1:${port}`}`); return { ok: true, detal: 'urzadzenie X', naprawa: '' } },
      poStarcie: async (_p, _e, konf) => { kolejnosc.push(`po:${await odpowiada(`http://127.0.0.1:${konf.port}`)}`); return { ok: true, detal: 'dowod przeszedl', naprawa: '' } },
    },
  })
  assert.equal(w.status, 'gotowe', w.detal)
  assert.deepEqual(kolejnosc, ['przed:true', 'zrzut', 'po:true'])
  assert.match(w.detal, /; urzadzenie X; dowod przeszedl$/)
})

test('kroki stacku: porazka przedStartem = STOP bez zrzutu i serwera; porazka poStarcie = STOP z logiem i naprawa, serwer zostaje', async () => {
  const port = await wolnyPort()
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"\nE2E_START_TIMEOUT=20\n`, pliki: { 'package.json': JSON.stringify({ dependencies: { a: '1.0.0' } }) } })
  let zrzuty = 0
  const narzedzia = { ...SPRAWNE, zrzut: () => { zrzuty += 1; return { ok: true, detal: '' } } }
  const zaden = async () => { throw new Error('poStarcie nie moze ruszyc po porazce przedStartem') }
  const przed = await startE2e(p, ZADANIE, { uruchom: true, narzedzia, kroki: { przedStartem: () => ({ ok: false, detal: 'brak urzadzenia', naprawa: 'Wlacz urzadzenie.' }), poStarcie: zaden } })
  assert.deepEqual([przed.status, przed.serwer, przed.detal, zrzuty], ['niepowodzenie', 'brak', 'brak urzadzenia', 0])
  assert.equal(przed.naprawa, 'Wlacz urzadzenie. Sprawdzenie startu: node .claude/scripts/e2e/e2e.mjs start --zadanie docs/active/z')
  assert.equal(await odpowiada(`http://127.0.0.1:${port}`), false)
  const po = await startE2e(p, ZADANIE, { uruchom: true, narzedzia, kroki: { przedStartem: () => ({ ok: true, detal: '', naprawa: '' }), poStarcie: async () => ({ ok: false, detal: 'dowod padl', naprawa: 'Sprawdz recznie.' }) } })
  assert.deepEqual([po.status, po.serwer, po.detal, po.bledy], ['niepowodzenie', 'uruchomione', 'dowod padl', ['dowod padl']])
  assert.equal(po.log, konfProjektu(p).log)
  assert.match(po.naprawa, /^Sprawdz recznie\. Sprawdzenie startu: /)
})

test('kroki stacku: repo bez aplikacji nie wola przedStartem; restart wola przedStartem bez dowodu, a porazka = niepowodzenie z naprawa', async () => {
  const port = await wolnyPort()
  const start = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"`
  const p = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\nE2E_START_TIMEOUT=20\n` })
  let wywolania = 0
  const liczace = { przedStartem: () => { wywolania += 1; return { ok: true, detal: '', naprawa: '' } }, poStarcie: async () => ({ ok: true, detal: '', naprawa: '' }) }
  assert.equal((await startE2e(p, ZADANIE, { uruchom: true, narzedzia: SPRAWNE, kroki: liczace })).status, 'gotowe')
  assert.equal(wywolania, 0)
  const zly = await restartFazy(p, ZADANIE, 1, { kroki: { przedStartem: () => ({ ok: false, detal: 'dev-client stary', naprawa: 'Przebuduj.' }) } })
  assert.deepEqual([zly.status, zly.detal, zly.naprawa, zly.serwer, zly.krokStacku, zly.przebudowa], ['niepowodzenie', 'dev-client stary', 'Przebuduj.', 'brak', true, false])
  const przebudowa = await restartFazy(p, ZADANIE, 1, { kroki: { przedStartem: () => ({ ok: false, detal: 'stary', naprawa: 'Przebuduj.', przebudowa: true }) } })
  assert.equal(przebudowa.przebudowa, true)
  const dobry = await restartFazy(p, ZADANIE, 1, { kroki: liczace })
  assert.deepEqual([dobry.status, wywolania], ['gotowe', 1])
})

test('konfiguracja: sonda domyslnie z E2E_URL i sciezki adaptera, E2E_HEALTH wygrywa', () => {
  assert.equal(konfiguracja('/tmp/x', { E2E_URL: 'http://127.0.0.1:4100/' }).zdrowie, SCIEZKA_ZDROWIA ? `http://127.0.0.1:4100${SCIEZKA_ZDROWIA}` : 'http://127.0.0.1:4100/')
  assert.equal(konfiguracja('/tmp/x', { E2E_URL: 'http://127.0.0.1:4100', E2E_HEALTH: 'http://127.0.0.1:1/x' }).zdrowie, 'http://127.0.0.1:1/x')
})

// D12 (IU-1.8): restart niesie sygnatury blokera srodowiska stacku z adaptera — autopilot przekazuje je do review fazy.
test('restart fazy niesie sygnatury blokera stacku z adaptera (takze faza bez scenariuszy)', async () => {
  const p = projekt({ zadania: '## Faza 1 — A\n\n- [ ] Stwórz: `a.ts`\n', env: 'X=1\n' })
  const w = await restartFazy(p, ZADANIE, 1)
  assert.equal(w.status, 'pominieto')
  assert.deepEqual(w.sygnaturyBlokera, SYGNATURY_BLOKERA)
})

// D16 (IU-1.8): login canary kontem e2e na starcie z baza e2e — zly login = STOP z naprawa przed startem serwera; konto
// zalozone przez canary widac w detalu. Bez bazy e2e canary nie biegnie.
test('start z baza e2e: canary konta przed serwerem — blad = niepowodzenie z naprawa, utworzone = gotowe z adnotacja', async () => {
  const port = await wolnyPort()
  const start = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"`
  const env = `${BAZA}E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\nE2E_START_TIMEOUT=20\n`
  const p = projekt({ env, pliki: { 'supabase/config.toml': '' } })
  /** @type {string[]} */
  const wywolania = []
  const zly = await startE2e(p, ZADANIE, {
    uruchom: true, narzedzia: SPRAWNE,
    canary: async () => { wywolania.push('blad'); return { status: 'blad', detal: 'logowanie kontem e2e t@x.pl: HTTP 400 invalid_credentials', naprawa: 'Ustaw E2E_TEST_PASSWORD' } },
  })
  assert.deepEqual([zly.status, zly.serwer], ['niepowodzenie', 'brak'])
  assert.match(zly.detal, /konto e2e: logowanie kontem e2e t@x\.pl/)
  assert.match(zly.naprawa, /Ustaw E2E_TEST_PASSWORD/)
  assert.equal(await odpowiada(`http://127.0.0.1:${port}`), false, 'serwer nie startuje po zlym loginie')
  const ok = await startE2e(p, ZADANIE, {
    uruchom: true, narzedzia: SPRAWNE,
    canary: async () => { wywolania.push('utworzone'); return { status: 'utworzone', detal: 'konto t@x.pl utworzone', naprawa: '' } },
  })
  assert.equal(ok.status, 'gotowe', ok.detal)
  assert.match(ok.detal, /; konto e2e: konto t@x\.pl utworzone$/)
  const bezBazy = projekt({ env: `E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\n` })
  await startE2e(bezBazy, ZADANIE, { uruchom: false, narzedzia: SPRAWNE, canary: async () => { wywolania.push('bez-bazy'); return { status: 'ok', detal: '', naprawa: '' } } })
  assert.deepEqual(wywolania, ['blad', 'utworzone'], 'canary tylko przy starcie z baza e2e')
})

// Projekt z captcha Auth: canary niczego nie sprawdzil, ale start idzie dalej, a detal mowi, ze haslo konta sprawdzi dopiero tester.
test('start z baza e2e: canary pominiety przez captche = gotowe z adnotacja powodu', async () => {
  const port = await wolnyPort()
  const start = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"`
  const p = projekt({ env: `${BAZA}E2E_URL=http://127.0.0.1:${port}\nE2E_START=${start}\nE2E_START_TIMEOUT=20\n`, pliki: { 'supabase/config.toml': '' } })
  const w = await startE2e(p, ZADANIE, {
    uruchom: true, narzedzia: SPRAWNE,
    canary: async () => ({ status: 'pominieto', detal: 'projekt e2e wymaga captchy przy logowaniu', naprawa: '' }),
  })
  assert.equal(w.status, 'gotowe', w.detal)
  assert.match(w.detal, /; konto e2e: projekt e2e wymaga captchy przy logowaniu$/)
})
