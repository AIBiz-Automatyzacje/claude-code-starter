// Profil stacku projektu do dossier: reviewer wie od razu, z jakimi bibliotekami i warstwami ma do czynienia,
// zamiast ustalac to wlasnym Read package.json i katalogow.

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { manifesty } from '../stack/projekt.mjs'

// Paczki, ktore zmieniaja to, czego reviewer szuka (framework, dane, walidacja, testy, typy). Kolejnosc = kolejnosc w profilu.
// Pozycje list reviewerow per technologia maja warunek na tej liscie (np. React Compiler zmienia, czy brak memoizacji to finding).
const ZNANE_PACZKI = [
  'react', 'next', 'vite', 'expo', 'react-native', 'vue', 'svelte', '@sveltejs/kit', 'astro', 'babel-plugin-react-compiler',
  'express', 'fastify', 'hono', 'prisma', 'drizzle-orm', 'zod', '@tanstack/react-query',
  'tailwindcss', 'vitest', 'jest', '@playwright/test', 'typescript', 'eslint',
]
// Kazda paczka Supabase, nie tylko supabase-js: projekt moze brac same postgrest-js i auth-js.
const PACZKA_SUPABASE = /^@supabase\//
const KATALOGI_MONOREPO = ['apps', 'packages']

/** @param {string} katalog @returns {string[]} */
function wpisy(katalog) {
  return existsSync(katalog) ? readdirSync(katalog) : []
}

/**
 * @param {string} plik package.json
 * @returns {string[] | string} znane paczki z wersja albo powod, ze pliku nie da sie odczytac
 */
function znanePaczki(plik) {
  /** @type {{ dependencies?: Record<string, string>, devDependencies?: Record<string, string> }} */
  let pkg
  try {
    pkg = JSON.parse(readFileSync(plik, 'utf8'))
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return `package.json nie parsuje sie (${e.message})`
  }
  const wersje = { ...pkg.devDependencies, ...pkg.dependencies }
  const nazwy = [...ZNANE_PACZKI.filter((p) => p in wersje), ...Object.keys(wersje).filter((p) => PACZKA_SUPABASE.test(p)).sort()]
  return nazwy.map((p) => `${p} ${wersje[p]}`)
}

/**
 * Pakiety poza korzeniem: apps/ i packages/ monorepo oraz katalogi pierwszego poziomu (projekt z klientem w frontend/
 * i serwerem w backend/ nie ma package.json w korzeniu).
 * @param {string} projekt
 * @returns {string[]} katalogi wzgledem projektu
 */
function pakiety(projekt) {
  const monorepo = KATALOGI_MONOREPO.flatMap((k) => wpisy(join(projekt, k)).map((n) => `${k}/${n}`)).filter((p) => existsSync(join(projekt, p, 'package.json')))
  return [...manifesty(projekt).map(dirname).filter((k) => k !== '.'), ...monorepo].sort()
}

/** @param {string} projekt @param {string[]} katalogi @returns {string} */
function paczki(projekt, katalogi) {
  const plik = join(projekt, 'package.json')
  if (!existsSync(plik)) return katalogi.length ? `Paczki: w pakietach (${katalogi.join(', ')}), nie w korzeniu` : 'Paczki: brak package.json'
  const znalezione = znanePaczki(plik)
  if (typeof znalezione === 'string') return `Paczki: ${znalezione}`
  return `Paczki: ${znalezione.join(', ') || 'zadna ze znanych (framework, dane, testy)'}`
}

/**
 * Framework bywa w package.json pakietu, nie w korzeniu. Pakiet bez znanych paczek nie dostaje linii.
 * @param {string} projekt @param {string[]} katalogi
 * @returns {string[]}
 */
function paczkiPakietow(projekt, katalogi) {
  return katalogi.flatMap((pakiet) => {
    const znalezione = znanePaczki(join(projekt, pakiet, 'package.json'))
    if (typeof znalezione === 'string') return [`Paczki ${pakiet}: ${znalezione}`]
    return znalezione.length ? [`Paczki ${pakiet}: ${znalezione.join(', ')}`] : []
  })
}

/** @param {string} projekt @returns {string} */
function supabase(projekt) {
  if (!existsSync(join(projekt, 'supabase'))) return 'Supabase: brak katalogu supabase/'
  const migracje = wpisy(join(projekt, 'supabase', 'migrations')).filter((p) => p.endsWith('.sql')).length
  const funkcje = wpisy(join(projekt, 'supabase', 'functions')).filter((p) => !p.startsWith('_') && !p.startsWith('.')).length
  return `Supabase: katalog supabase/ (migracje: ${migracje}, Edge Functions: ${funkcje})`
}

/** @param {string} projekt @param {string[]} katalogi @returns {string} */
function typescript(projekt, katalogi) {
  const konfiguracje = ['tsconfig.json', ...katalogi.map((k) => `${k}/tsconfig.json`)].filter((p) => existsSync(join(projekt, p)))
  return `TypeScript: ${konfiguracje.join(', ') || 'brak tsconfig.json'}`
}

/** @param {string} projekt @param {string[]} katalogi @returns {string} */
function uklad(projekt, katalogi) {
  const monorepo = KATALOGI_MONOREPO.filter((k) => existsSync(join(projekt, k))).map((k) => `${k}/`)
  if (existsSync(join(projekt, 'pnpm-workspace.yaml'))) return `Uklad: monorepo (pnpm-workspace.yaml; ${monorepo.join(', ') || 'bez apps/ i packages/'})`
  const osobne = katalogi.filter((k) => !k.includes('/')).map((k) => `${k}/`)
  if (osobne.length) return `Uklad: osobne pakiety w ${[...osobne, ...monorepo].join(', ')}`
  return monorepo.length ? `Uklad: jeden pakiet z katalogami ${monorepo.join(', ')}` : 'Uklad: jeden pakiet'
}

/**
 * @param {string} projekt katalog projektu
 * @returns {string} linie profilu (lista markdown)
 */
export function profilStacku(projekt) {
  const katalogi = pakiety(projekt)
  return [paczki(projekt, katalogi), ...paczkiPakietow(projekt, katalogi), supabase(projekt), typescript(projekt, katalogi), uklad(projekt, katalogi)].map((l) => `- ${l}`).join('\n')
}
