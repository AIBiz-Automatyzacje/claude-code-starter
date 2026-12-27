#!/usr/bin/env node
// Build do sprawdzenia, nie do wdrozenia: skrypt `build` projektu bez wysylki do Sentry. Z tokenem w `.env` kazdy taki build
// zakladal w Sentry wydanie i wysylal source mapy, choc nic nie szlo na produkcje (AA Exam, 27.12.2026).
// Uzycie (w katalogu z package.json): node <korzen repo>/.claude/scripts/bramki/build-lokalny.mjs
//
// - Pusty SENTRY_AUTH_TOKEN wygrywa z `.env`: Next.js i Vite nie nadpisuja zmiennej, ktora proces juz ma.
// - `.env.sentry-build-plugin` nadpisuje zmienne procesu, dlatego wycisza go bez-sentry.mjs.
// - Nie obejmuje skryptu `build`, ktory sam wola `sentry-cli`, ani tokenu wpisanego wprost w konfiguracji.

import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { polecenie } from '../system/platforma.mjs'

// npm jest zawsze obok node; `npm run` wola skrypt projektu niezaleznie od menedzera pakietow.
export const BUILD = /** @type {const} */ (['npm', ['run', 'build']])

/** @param {NodeJS.ProcessEnv} [env] @returns {NodeJS.ProcessEnv} */
export function srodowiskoBuildu(env = process.env) {
  const wyciszenie = `--import=${new URL('./bez-sentry.mjs', import.meta.url).href}`
  return { ...env, SENTRY_AUTH_TOKEN: '', NODE_OPTIONS: env.NODE_OPTIONS ? `${env.NODE_OPTIONS} ${wyciszenie}` : wyciszenie }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const p = spawnSync(...polecenie(BUILD[0], [...BUILD[1]]), { env: srodowiskoBuildu(), stdio: 'inherit' })
  if (p.error) throw p.error
  process.exitCode = p.status ?? 1
}
