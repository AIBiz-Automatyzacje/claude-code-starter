// Limit rozmiaru strony dla Next.js: skopiuj jako `.size-limit.mjs` obok package.json aplikacji i uruchom po `next build`.
// Liczy kazda strone osobno (caly JS pobierany przy pierwszym wejsciu), bo pliki w .next/ maja losowe nazwy, a suma wszystkich rosnie
// z kazda nowa strona. Liste plikow strony daje Next.js 16.2+ z Turbopackiem; bez niej zostaje suma calego JS aplikacji.

import { existsSync, readFileSync } from 'node:fs'

// Punkt odniesienia: Exam Platform (19 stron) ma po 226-277 kB na strone i 483 kB razem. Limit trzymaj tuz nad swoim rozmiarem.
const LIMIT_STRONY = '300 kB'
const LIMIT_CALOSCI = '500 kB'
const STRONY = '.next/diagnostics/route-bundle-stats.json'

/** @returns {{ route: string, firstLoadChunkPaths: string[] }[]} */
const strony = () => JSON.parse(readFileSync(STRONY, 'utf8'))

export default existsSync(STRONY)
  ? strony().map((s) => ({ name: `strona ${s.route}`, path: s.firstLoadChunkPaths, limit: LIMIT_STRONY }))
  : [{ name: 'cały JS aplikacji', path: '.next/static/chunks/**/*.js', limit: LIMIT_CALOSCI }]
