#!/usr/bin/env node
// Reguly z przeoczen: dobor do zmiany (recenzja poza dossier fazy) i zbior nowych propozycji z projektow.
//
// Uzycie:
//   przeoczenia.mjs dobierz --baza <ref> [--czubek <ref>] [--os correctness,security] [--projekt <katalog>]
//     Reguly, ktorych wyzwalacz trafia w linie dodane miedzy baza a czubkiem (domyslnie HEAD). Wynik: blok tekstu dla recenzenta.
//   przeoczenia.mjs zbierz --projekt <katalog> [--projekt <katalog> …]
//     W repo szablonu: propozycje z projektow, ktorych jeszcze nie rozpatrzono. Wynik: JSON { projekty, grupy }.
//     Po zatwierdzeniu zmian listy przez operatora wpisz w reguly.json `przejrzane.<projekt>` = `propozycji` z wyniku.
// Kod wyjscia: 0 = ok, 2 = zle argumenty (takze ref, ktory nie jest commitem).

import { spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'

import { git } from '../bramki/diff.mjs'
import { dodaneLinie } from '../dossier/sygnaly.mjs'
import { blokRegul, dobierzReguly, wczytajReguly } from './reguly.mjs'
import { zbierz } from './zbierz.mjs'

const KOD_ZLYCH_ARGUMENTOW = 2
const UZYCIE = 'Uzycie: przeoczenia.mjs dobierz --baza <ref> [--czubek <ref>] [--os <lista>] [--projekt <katalog>] | zbierz --projekt <katalog> …'

/** @param {string} komunikat @returns {never} */
function zleArgumenty(komunikat) {
  process.stderr.write(`przeoczenia: ${komunikat}\n${UZYCIE}\n`)
  process.exit(KOD_ZLYCH_ARGUMENTOW)
}

/** @returns {{ tryb: string, v: { baza?: string, czubek?: string, os?: string, projekt?: string[] } }} */
function argumenty() {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { baza: { type: 'string' }, czubek: { type: 'string' }, os: { type: 'string' }, projekt: { type: 'string', multiple: true } },
    })
    return { tryb: positionals[0] ?? '', v: values }
  } catch (e) {
    if (!(e instanceof TypeError)) throw e
    return zleArgumenty(e.message)
  }
}

const { tryb, v } = argumenty()
const lista = wczytajReguly()

if (tryb === 'dobierz') {
  const projekt = v.projekt?.[0] ?? process.cwd()
  const czubek = v.czubek ?? 'HEAD'
  if (!v.baza) zleArgumenty('brak --baza')
  for (const ref of [v.baza, czubek]) {
    if (spawnSync('git', ['-C', projekt, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).status !== 0) zleArgumenty(`"${ref}" nie jest commitem w ${projekt}`)
  }
  const osie = v.os ? v.os.split(',') : null
  const diff = git(projekt, ['diff', '--no-color', '--no-renames', '--no-ext-diff', '--relative', `${v.baza}...${czubek}`])
  process.stdout.write(`${blokRegul(dobierzReguly(dodaneLinie(diff), lista.reguly.filter((r) => !osie || osie.includes(r.os))))}\n`)
} else if (tryb === 'zbierz') {
  if (!v.projekt?.length) zleArgumenty('brak --projekt')
  process.stdout.write(`${JSON.stringify(zbierz(v.projekt, lista), null, 2)}\n`)
} else {
  zleArgumenty('tryb: dobierz albo zbierz')
}
