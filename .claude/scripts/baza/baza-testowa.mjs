#!/usr/bin/env node
// Tymczasowa baza testowa dla builderow danych (lista wdrozen 2026-12-21, punkt 4). Gdy projekt nie ma dzialajacego lokalnego
// Supabase, builder sprawdza migracje, polityki RLS i asercje SQL na bazie w pamieci (PGlite z paczek projektu) z atrapami
// tego, co Supabase daje od razu: role anon/authenticated/service_role, schematy auth/storage/extensions, auth.uid() i auth.jwt().
//
// Skad to: w runie Vibersi z grudnia 2026 kazdy builder danych budowal taka baze od zera wlasnym skryptem, a brak lokalnej
// bazy wracal jako osobna uwaga w kazdej jednostce (24 uwagi srodowiskowe na 183).
//
// Uzycie:
//   node .claude/scripts/baza/baza-testowa.mjs [--migracje supabase/migrations] [--seed a.sql,b.sql] [--sql asercje.sql,inne.sql]
//        [--zapytanie "select ..."] [--projekt <katalog>]
// Kolejnosc: atrapy Supabase, migracje (po nazwie pliku), seedy, pliki --sql (kazdy w transakcji cofanej na koncu), --zapytanie.
// Asercja SQL = zapytanie, ktore rzuca blad przy zlym wyniku (np. `do $$ begin assert (select count(*) from t) = 1; end $$;`).
//
// Wynik (stdout, JSON): { status, tryb: 'tymczasowa', migracje: { zastosowane, blad }, pliki: [{ plik, status, komunikat? }],
//   pominieteRozszerzenia, wiersze?, sekundy, powod? }
//   status: ok | porazka (blad migracji, seeda albo asercji) | brak (projekt bez @electric-sql/pglite)
// Kod wyjscia: 0 = ok albo brak, 1 = porazka, 2 = zle argumenty.
// Granice: to nie jest baza projektu. Rozszerzenia spoza PGlite (pg_net, pg_cron, vault, pgvector) sa pomijane i wypisane w wyniku,
// a GoTrue, Storage API i Realtime nie dzialaja. Migracje na prawdziwa baze e2e wgrywa db-sync autopilota.

import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

export const PACZKA = '@electric-sql/pglite'
// Wersja do instalacji, ktora podaje doctor: na niej przeszly wszystkie 85 migracji Vibersi (2026-12-27).
export const WERSJA_PACZKI = '0.6.4'
export const KATALOG_MIGRACJI = 'supabase/migrations'
const KOD_PORAZKI = 1
const KOD_ZLYCH_ARGUMENTOW = 2
const LIMIT_WIERSZY = 50
const DLUGOSC_KOMUNIKATU = 600

// Nazwa rozszerzenia w SQL -> modul contrib PGlite (eksport o nazwie modulu). Reszta rozszerzen jest pomijana.
export const ROZSZERZENIA = new Map([
  ['uuid-ossp', 'uuid_ossp'], ['pgcrypto', 'pgcrypto'], ['pg_trgm', 'pg_trgm'], ['citext', 'citext'], ['ltree', 'ltree'], ['hstore', 'hstore'],
  ['btree_gin', 'btree_gin'], ['btree_gist', 'btree_gist'], ['unaccent', 'unaccent'], ['moddatetime', 'moddatetime'], ['fuzzystrmatch', 'fuzzystrmatch'],
  ['tablefunc', 'tablefunc'], ['pg_stat_statements', 'pg_stat_statements'],
])
// Supabase ma je wlaczone w schemacie extensions bez migracji, wiec baza tymczasowa tez.
const ROZSZERZENIA_DOMYSLNE = ['uuid-ossp', 'pgcrypto']
const TWORZENIE_ROZSZERZENIA = /create\s+extension\s+(?:if\s+not\s+exists\s+)?"?([\w-]+)"?[^;]*;/gi

/** @typedef {{ exec: (sql: string) => Promise<Array<{ rows?: unknown[] }>>, close?: () => Promise<void> }} Baza */
/** @typedef {{ plik: string, status: 'ok' | 'porazka', komunikat?: string }} WynikPliku */
/**
 * @typedef {{ status: 'ok' | 'porazka' | 'brak', tryb: 'tymczasowa', migracje: { zastosowane: number, blad: WynikPliku | null },
 *   pliki: WynikPliku[], pominieteRozszerzenia: string[], wiersze?: unknown[], sekundy: number | null, powod?: string }} WynikBazy
 */

/** @param {string[]} dostepne nazwy rozszerzen zaladowanych do bazy @returns {string} atrapy tego, co Supabase daje od razu */
export function atrapySupabase(dostepne) {
  const rozszerzenia = ROZSZERZENIA_DOMYSLNE.filter((r) => dostepne.includes(r)).map((r) => `create extension if not exists "${r}" with schema extensions;`).join('\n')
  return `
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select from pg_roles where rolname = 'authenticator') then create role authenticator noinherit; end if;
  if not exists (select from pg_roles where rolname = 'supabase_auth_admin') then create role supabase_auth_admin nologin; end if;
end $$;
create schema if not exists auth;
create schema if not exists storage;
create schema if not exists extensions;
grant usage on schema public, auth, storage, extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
${rozszerzenia}
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(), email text unique, phone text, role text default 'authenticated',
  raw_app_meta_data jsonb default '{}'::jsonb, raw_user_meta_data jsonb default '{}'::jsonb, is_anonymous boolean default false,
  email_confirmed_at timestamptz, last_sign_in_at timestamptz, banned_until timestamptz, deleted_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''))::jsonb
$$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), auth.jwt() ->> 'sub')::uuid
$$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), auth.jwt() ->> 'role')
$$;
create or replace function auth.email() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.email', true), ''), auth.jwt() ->> 'email')
$$;
grant select on auth.users to service_role;
create table if not exists storage.buckets (
  id text primary key, name text not null unique, owner uuid, public boolean default false, file_size_limit bigint,
  allowed_mime_types text[], created_at timestamptz default now(), updated_at timestamptz default now()
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text, owner uuid, owner_id text,
  metadata jsonb, path_tokens text[] generated always as (string_to_array(name, '/')) stored,
  created_at timestamptz default now(), updated_at timestamptz default now(), unique (bucket_id, name)
);
alter table storage.objects enable row level security;
alter table storage.buckets enable row level security;
grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
create or replace function storage.filename(name text) returns text language sql immutable as $$
  select (string_to_array(name, '/'))[array_length(string_to_array(name, '/'), 1)]
$$;
do $$ begin
  if not exists (select from pg_publication where pubname = 'supabase_realtime') then create publication supabase_realtime; end if;
end $$;
`
}

/**
 * @param {string} sql tresc pliku
 * @param {string[]} dostepne nazwy rozszerzen zaladowanych do bazy
 * @returns {{ sql: string, pominiete: string[] }} SQL bez `create extension` dla rozszerzen, ktorych baza tymczasowa nie ma
 */
export function bezObcychRozszerzen(sql, dostepne) {
  /** @type {string[]} */
  const pominiete = []
  const wynik = sql.replace(TWORZENIE_ROZSZERZENIA, (calosc, nazwa) => {
    if (dostepne.includes(String(nazwa).toLowerCase())) return calosc
    pominiete.push(String(nazwa).toLowerCase())
    return `-- baza tymczasowa: pominiete rozszerzenie ${nazwa}`
  })
  return { sql: wynik, pominiete }
}

/** @param {unknown} e @returns {string} */
function komunikatBledu(e) {
  const tekst = e instanceof Error ? e.message : String(e)
  return tekst.replace(/\s+/g, ' ').trim().slice(0, DLUGOSC_KOMUNIKATU)
}

/**
 * @param {Baza} db
 * @param {{ atrapy: string, dostepne: string[], migracje: Array<{ plik: string, sql: string }>, seedy: Array<{ plik: string, sql: string }>,
 *   pliki: Array<{ plik: string, sql: string }>, zapytanie?: string | null }} o
 * @returns {Promise<Omit<WynikBazy, 'sekundy'>>}
 */
export async function uruchomNaBazie(db, o) {
  /** @type {Set<string>} */
  const pominiete = new Set()
  /** @param {{ plik: string, sql: string }} p @returns {Promise<WynikPliku>} */
  const wykonaj = async (p) => {
    const czyste = bezObcychRozszerzen(p.sql, o.dostepne)
    for (const r of czyste.pominiete) pominiete.add(r)
    try {
      await db.exec(czyste.sql)
      return { plik: p.plik, status: 'ok' }
    } catch (e) {
      return { plik: p.plik, status: 'porazka', komunikat: komunikatBledu(e) }
    }
  }
  /** @param {number} zastosowane @param {WynikPliku | null} blad @param {WynikPliku[]} pliki @returns {Omit<WynikBazy, 'sekundy'>} */
  const wynik = (zastosowane, blad, pliki) => ({
    status: blad || pliki.some((p) => p.status === 'porazka') ? 'porazka' : 'ok', tryb: 'tymczasowa', migracje: { zastosowane, blad }, pliki, pominieteRozszerzenia: [...pominiete].sort(),
  })
  await db.exec(o.atrapy)
  let zastosowane = 0
  for (const m of [...o.migracje, ...o.seedy]) {
    const w = await wykonaj(m)
    // Kolejne migracje zaleza od poprzednich, wiec po bledzie nie ma czego uruchamiac.
    if (w.status === 'porazka') return wynik(zastosowane, w, [])
    if (o.migracje.includes(m)) zastosowane += 1
  }
  /** @type {WynikPliku[]} */
  const pliki = []
  for (const p of o.pliki) {
    await db.exec('begin')
    pliki.push(await wykonaj(p))
    await db.exec('rollback')
  }
  const calosc = wynik(zastosowane, null, pliki)
  if (!o.zapytanie) return calosc
  try {
    const odpowiedzi = await db.exec(o.zapytanie)
    return { ...calosc, wiersze: (odpowiedzi.at(-1)?.rows ?? []).slice(0, LIMIT_WIERSZY) }
  } catch (e) {
    return { ...calosc, status: 'porazka', pliki: [...pliki, { plik: '--zapytanie', status: 'porazka', komunikat: komunikatBledu(e) }] }
  }
}

/** @param {string} projekt @param {string} [nazwa] @returns {string | null} plik modulu z node_modules projektu; null = nie ma go tam */
function plikModulu(projekt, nazwa = PACZKA) {
  try {
    return createRequire(join(projekt, 'package.json')).resolve(nazwa)
  } catch (e) {
    if (!(e instanceof Error && 'code' in e && (e.code === 'MODULE_NOT_FOUND' || e.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED'))) throw e
    return null
  }
}

/** @param {string} projekt @returns {boolean} czy baza tymczasowa w tym projekcie wstanie (pyta o to doctor) */
export const maPaczke = (projekt) => plikModulu(resolve(projekt)) !== null

/**
 * @param {string} projekt
 * @param {string[]} potrzebne nazwy rozszerzen z SQL
 * @returns {Promise<{ db: Baza, dostepne: string[] } | null>} null = projekt bez paczki PGlite
 */
export async function otworzBaze(projekt, potrzebne) {
  /** @param {string} nazwa @returns {Promise<Record<string, unknown> | null>} */
  const zaladuj = async (nazwa) => {
    const sciezka = plikModulu(projekt, nazwa)
    if (!sciezka) return null
    const modul = await import(pathToFileURL(sciezka).href)
    return { ...(modul.default && typeof modul.default === 'object' ? modul.default : {}), ...modul }
  }
  const glowny = await zaladuj(PACZKA)
  if (!glowny || typeof glowny.PGlite !== 'function') return null
  /** @type {Record<string, unknown>} */
  const rozszerzenia = {}
  /** @type {string[]} */
  const dostepne = []
  for (const nazwa of new Set([...ROZSZERZENIA_DOMYSLNE, ...potrzebne])) {
    const modulNazwa = ROZSZERZENIA.get(nazwa)
    const modul = modulNazwa ? await zaladuj(`${PACZKA}/contrib/${modulNazwa}`) : null
    if (!modulNazwa || !modul || !modul[modulNazwa]) continue
    rozszerzenia[modulNazwa] = modul[modulNazwa]
    dostepne.push(nazwa)
  }
  const PGlite = /** @type {new (o: { extensions: Record<string, unknown> }) => Baza} */ (glowny.PGlite)
  return { db: new PGlite({ extensions: rozszerzenia }), dostepne }
}

/** @param {string} sql @returns {string[]} nazwy rozszerzen, ktore SQL tworzy */
export function rozszerzeniaZSql(sql) {
  return [...sql.matchAll(TWORZENIE_ROZSZERZENIA)].map((m) => String(m[1]).toLowerCase())
}

/** @param {string} projekt @param {string} lista sciezki po przecinku @returns {Array<{ plik: string, sql: string }>} */
function wczytajPliki(projekt, lista) {
  return lista.split(',').map((p) => p.trim()).filter(Boolean).map((plik) => {
    if (!existsSync(join(projekt, plik))) throw new Error(`nie ma pliku: ${plik}`)
    return { plik, sql: readFileSync(join(projekt, plik), 'utf8') }
  })
}

/**
 * @param {string} projekt
 * @param {{ migracje?: string, seed?: string, sql?: string, zapytanie?: string }} op
 * @returns {Promise<WynikBazy>}
 */
export async function bazaTestowa(projekt, op) {
  const start = performance.now()
  const katalog = op.migracje ?? KATALOG_MIGRACJI
  const migracje = existsSync(join(projekt, katalog))
    ? readdirSync(join(projekt, katalog)).filter((n) => n.endsWith('.sql')).sort().map((n) => ({ plik: `${katalog}/${n}`, sql: readFileSync(join(projekt, katalog, n), 'utf8') }))
    : []
  const seedy = wczytajPliki(projekt, op.seed ?? '')
  const pliki = wczytajPliki(projekt, op.sql ?? '')
  const otwarta = await otworzBaze(projekt, [...migracje, ...seedy, ...pliki].flatMap((p) => rozszerzeniaZSql(p.sql)))
  if (!otwarta) {
    return {
      status: 'brak', tryb: 'tymczasowa', migracje: { zastosowane: 0, blad: null }, pliki: [], pominieteRozszerzenia: [], sekundy: null,
      powod: `projekt nie ma paczki ${PACZKA} (devDependencies); dodanie zaleznosci to decyzja operatora, komende podaje doctor`,
    }
  }
  try {
    const wynik = await uruchomNaBazie(otwarta.db, { atrapy: atrapySupabase(otwarta.dostepne), dostepne: otwarta.dostepne, migracje, seedy, pliki, zapytanie: op.zapytanie ?? null })
    return { ...wynik, sekundy: Math.round((performance.now() - start) / 100) / 10 }
  } finally {
    if (otwarta.db.close) await otwarta.db.close()
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /** @param {string} komunikat @returns {never} */
  const zleArgumenty = (komunikat) => {
    process.stderr.write(`baza-testowa: ${komunikat}\nUzycie: baza-testowa.mjs [--migracje <katalog>] [--seed a.sql,b.sql] [--sql a.sql,b.sql] [--zapytanie "<sql>"] [--projekt <katalog>]\n`)
    process.exit(KOD_ZLYCH_ARGUMENTOW)
  }
  /** @type {{ projekt?: string, migracje?: string, seed?: string, sql?: string, zapytanie?: string }} */
  let wartosci = {}
  try {
    wartosci = parseArgs({ options: { projekt: { type: 'string' }, migracje: { type: 'string' }, seed: { type: 'string' }, sql: { type: 'string' }, zapytanie: { type: 'string' } } }).values
  } catch (e) {
    if (!(e instanceof TypeError)) throw e
    zleArgumenty(e.message)
  }
  try {
    const wynik = await bazaTestowa(resolve(wartosci.projekt ?? process.cwd()), wartosci)
    process.stdout.write(`${JSON.stringify(wynik, null, 1)}\n`)
    if (wynik.status === 'porazka') process.exitCode = KOD_PORAZKI
  } catch (e) {
    if (!(e instanceof Error && /^nie ma pliku/.test(e.message))) throw e
    zleArgumenty(e.message)
  }
}
