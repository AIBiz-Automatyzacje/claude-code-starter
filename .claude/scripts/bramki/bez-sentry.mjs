// Ladowany przez NODE_OPTIONS w buildzie lokalnym (build-lokalny.mjs). Wtyczka Sentry wczytuje `.env.sentry-build-plugin`
// (tworzy go kreator Sentry) i nadpisuje nim zmienne procesu, wiec pusty SENTRY_AUTH_TOKEN nie wystarcza: ten plik ma byc
// w tym procesie pusty. Plik na dysku zostaje bez zmian.

import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { basename } from 'node:path'

const czytaj = fs.readFileSync

/** @param {Parameters<typeof czytaj>} argumenty */
const czytajBezTokenu = (...argumenty) => {
  const [plik] = argumenty
  return typeof plik === 'string' && basename(plik) === '.env.sentry-build-plugin' ? '' : czytaj(...argumenty)
}

fs.readFileSync = /** @type {typeof czytaj} */ (czytajBezTokenu)
syncBuiltinESMExports()
