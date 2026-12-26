#!/usr/bin/env node
// Próba recenzentów na fazie z podłożonymi błędami i na fazie czystej. Opis przebiegu: proba-recenzji/README.md.
//
//   node proba-recenzji/proba.mjs przygotuj --przypadek <nazwa> --kat <katalog poza repo> [--szablon <katalog szablonu>]
//       Zakłada małe repo z przypadku i z `.claude/` podanego szablonu, liczy dossier fazy i zapisuje polecenia recenzentów
//       (te same, które wysłałby dev-docs-review-wf) w <kat>/polecenia/<oś>.md. Odpowiedź recenzenta: <kat>/odpowiedzi/<oś>.json.
//       Na początku polecenia stoi plik roli z tego samego szablonu, bo sesja wczytuje role raz, na starcie, i subagent
//       wołany po nazwie roli dostałby w obu wariantach tę samą.
//   node proba-recenzji/proba.mjs naprawa --kat <katalog po przygotuj>
//       Polecenie naprawiacza dla zgłoszeń z klucza (pole `naprawa`), to samo co w dev-autopilot-wf. Po odpowiedzi naprawiacza
//       (<kat>/odpowiedzi/fix.json) ta sama komenda zapisuje polecenie kontroli naprawy.
//   node proba-recenzji/proba.mjs arkusz --przypadek <nazwa> --kat <katalog>[,<katalog>…] --wyjscie <plik>
//       Zgłoszenia ze wszystkich katalogów w losowej kolejności, bez wariantu i bez identyfikatora reguły, razem z kluczem.
//       Oceniający wpisuje każdemu `ocena`: id błędu z klucza (kilka po przecinku), id pułapki, gdy zgłoszenie uznaje za błąd
//       poprawny kod z listy `pulapki`, "inny" (prawdziwy, spoza klucza) albo "falszywy".
//   node proba-recenzji/proba.mjs wynik --przypadek <nazwa> --arkusz <plik> --kat <katalog>[,<katalog>…]
//       Trafienia i fałszywe alarmy na katalog i na błąd.

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const TU = dirname(fileURLToPath(import.meta.url))
const SLAD_REGULY = /\s*\(regula [a-z-]+\)/g
const BLOKUJACE = new Set(['P1', 'P2'])
const NIE_BLEDY = new Set(['inny', 'falszywy'])

const json = (plik) => JSON.parse(readFileSync(plik, 'utf8'))
const zapiszJson = (plik, dane) => writeFileSync(plik, `${JSON.stringify(dane, null, 2)}\n`)

function wykonaj(program, argumenty, katalog) {
  const w = spawnSync(program, argumenty, { cwd: katalog, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (w.status !== 0) throw new Error(`${program} ${argumenty.join(' ')}: ${w.error?.message ?? w.stderr}`)
  return w.stdout.trim()
}

function commit(repo, temat) {
  wykonaj('git', ['add', '-A'], repo)
  wykonaj('git', ['commit', '-q', '-m', temat], repo)
  return wykonaj('git', ['rev-parse', 'HEAD'], repo)
}

function zapiszPolecenie(kat, nazwa, prompt, schemat) {
  const repo = join(kat, 'repo')
  const plik = join(kat, 'odpowiedzi', `${nazwa}.json`)
  writeFileSync(join(kat, 'polecenia', `${nazwa}.md`), `Korzeń repo: ${repo}. Każdą komendę zaczynasz od \`cd ${repo} && …\`, bo Bash wraca do innego katalogu. Pracujesz tylko na tym repo.

${prompt}

WYNIK: zapisz komendą Bash plik ${plik} z jednym obiektem JSON zgodnym ze schematem i sprawdź go (\`node -e "JSON.parse(require('fs').readFileSync('${plik}','utf8'))"\`).
${JSON.stringify(schemat)}
`)
}

async function przygotuj({ przypadek, kat, szablon }) {
  const zrodlo = join(TU, 'przypadki', przypadek)
  const klucz = json(join(zrodlo, 'klucz.json'))
  const repo = join(kat, 'repo')
  if (existsSync(repo)) throw new Error(`${repo} już istnieje — podaj nowy katalog`)
  for (const k of ['repo', 'dossier', 'polecenia', 'odpowiedzi']) mkdirSync(join(kat, k), { recursive: true })

  const zFazy = new Set((klucz.wczesniejszaFaza ?? []).map((p) => join(zrodlo, 'baza', p)))
  cpSync(join(zrodlo, 'baza'), repo, { recursive: true, filter: (p) => !zFazy.has(p) })
  cpSync(join(szablon, '.claude'), join(repo, '.claude'), { recursive: true, filter: (p) => !['.backups', 'node_modules'].includes(basename(p)) })
  wykonaj('git', ['init', '-q', '-b', 'main'], repo)
  wykonaj('git', ['config', 'user.name', 'Autor'], repo)
  wykonaj('git', ['config', 'user.email', 'autor@example.com'], repo)
  wykonaj('git', ['config', 'commit.gpgsign', 'false'], repo)
  const poczatek = commit(repo, 'feat: szkielet projektu')
  wykonaj('git', ['switch', '-q', '-c', `feature/${basename(klucz.sciezka)}`], repo)
  cpSync(join(zrodlo, 'baza'), repo, { recursive: true })
  const baza = zFazy.size ? commit(repo, `feat(${basename(klucz.sciezka)}): faza ${klucz.faza - 1}`) : poczatek
  cpSync(join(zrodlo, 'zmiana'), repo, { recursive: true })
  commit(repo, `feat(${basename(klucz.sciezka)}): faza ${klucz.faza}`)

  const dossier = JSON.parse(wykonaj('node', ['.claude/scripts/dossier/dossier.mjs', '--sciezka', klucz.sciezka, '--faza', String(klucz.faza), '--baza', baza, '--wyjscie', join(kat, 'dossier')], repo))
  const { uruchomWorkflow } = await import(pathToFileURL(join(szablon, '.claude/workflows/__tests__/atrapy-workflowow.mjs')).href)
  const { wywolania } = await uruchomWorkflow('dev-docs-review-wf', { sciezka: klucz.sciezka, faza: klucz.faza, baza, dossier, uwagi: klucz.uwagi ?? [], srodowiskoE2E: 'pominieto' }, () => undefined)

  const osie = []
  for (const { etykieta, prompt, opcje } of wywolania) {
    const os = etykieta.replace(/^review:/, '')
    if (!etykieta.startsWith('review:') || osie.some((o) => o.os === os)) continue // workflow ponawia brakujących raz
    osie.push({ os, agentType: opcje.agentType, effort: opcje.effort })
    const rola = readFileSync(join(szablon, '.claude/agents', `${opcje.agentType}.md`), 'utf8').replace(/^---\n[\s\S]*?\n---\n+/, '')
    zapiszPolecenie(kat, os, `${rola}\n---\n\n${prompt}`, opcje.schema)
  }
  zapiszJson(join(kat, 'opis.json'), { przypadek, szablon, baza, osie })
  return osie
}

/** Polecenia naprawiacza i kontroli składa dev-autopilot-wf; bierzemy je z pliku szablonu, bo skryptu workflowu nie da się zaimportować. */
function poleceniaNaprawy(szablon) {
  const zrodlo = readFileSync(join(szablon, '.claude/workflows/dev-autopilot-wf.js'), 'utf8')
  const wytnij = (poczatek, koniec) => {
    const od = zrodlo.indexOf(poczatek)
    if (od === -1) throw new Error(`dev-autopilot-wf.js nie ma „${poczatek}”`)
    return zrodlo.slice(od, zrodlo.indexOf(koniec, od) + koniec.length)
  }
  // eslint-disable-next-line no-new-func -- fragmenty pliku workflowu z tego repo, nie z wejścia
  return new Function('BLOK_DLUGIE_KOMENDY', 'POLE_STANU', 'BLOK_STEMPLA', `
    ${['blokZwinieciaDoPoprawy', 'fixPrompt', 'wymagaTestuPrzedPoprawka', 'zakresFixa', 'kontrolaFixaPrompt'].map((f) => wytnij(`function ${f}(`, '\n}')).join('\n')}
    ${wytnij('const OSI_TESTU_PRZED_POPRAWKA =', '\n')}
    ${['WYNIK_LISTY_KONTROLI', 'WYNIK_K6', 'KONTROLA_FIXA', 'FIX_RESULT'].map((s) => wytnij(`const ${s} = {`, '\n}')).join('\n')}
    return { fixPrompt, kontrolaFixaPrompt, FIX_RESULT, KONTROLA_FIXA }`)('', {}, '')
}

function naprawa({ kat }) {
  const { przypadek, szablon } = json(join(kat, 'opis.json'))
  const { sciezka, faza, naprawa: dane } = json(join(TU, 'przypadki', przypadek, 'klucz.json'))
  const { fixPrompt, kontrolaFixaPrompt, FIX_RESULT, KONTROLA_FIXA } = poleceniaNaprawy(szablon)
  const wynikFixa = join(kat, 'odpowiedzi', 'fix.json')
  if (existsSync(wynikFixa)) {
    const fix = json(wynikFixa)
    zapiszPolecenie(kat, 'kontrola', kontrolaFixaPrompt(sciezka, faza, fix.commity, dane.zgloszenia, [], fix.blizniaki ?? []), KONTROLA_FIXA)
    return 'kontrola'
  }
  const repo = join(kat, 'repo')
  const pozycje = dane.zgloszenia.map((z) => `[${z.severity}/${z.os}] ${z.plik} — ${z.opis}`)
  writeFileSync(join(repo, sciezka, `review-faza-${faza}.md`), `# Review fazy ${faza}\n\n${pozycje.map((p) => `- ${p}`).join('\n')}\n`)
  const zadania = join(repo, sciezka, `${basename(sciezka)}-zadania.md`)
  writeFileSync(zadania, `${readFileSync(zadania, 'utf8')}\n### Do poprawy po review fazy ${faza}\n\n${pozycje.map((p) => `- [ ] ${p}`).join('\n')}\n`)
  commit(repo, `docs(${basename(sciezka)}): review fazy ${faza}`)
  zapiszPolecenie(kat, 'fix', fixPrompt(sciezka, faza, dane.zgloszenia, 'pominieto'), FIX_RESULT)
  return 'fix'
}

const zgloszenia = (kat) => readdirSync(join(kat, 'odpowiedzi')).filter((p) => p.endsWith('.json')).sort().flatMap((p) =>
  json(join(kat, 'odpowiedzi', p)).findings.map((f, i) => ({
    nr: createHash('sha256').update(`${kat}|${p}|${i}`).digest('hex').slice(0, 8), os: basename(p, '.json'), ...f,
  })))

function arkusz({ przypadek, katalogi, wyjscie }) {
  const { bledy, pulapki = [] } = json(join(TU, 'przypadki', przypadek, 'klucz.json'))
  const lista = katalogi.flatMap(zgloszenia).sort((a, b) => a.nr.localeCompare(b.nr)) // kolejność po skrócie = losowa względem katalogu
  zapiszJson(wyjscie, {
    klucz: bledy.map(({ id, plik, takze, opis }) => ({ id, plik, takze, opis })),
    pulapki: pulapki.map(({ id, plik, opis }) => ({ id, plik, opis })),
    zgloszenia: lista.map((z) => ({ nr: z.nr, os: z.os, severity: z.severity, typ: z.typ, plik: z.plik, opis: z.opis.replace(SLAD_REGULY, ''), ocena: null })),
  })
  return lista.length
}

/** Najcięższe zgłoszenie błędu: waga, a przy błędzie z oczekiwanym typem (np. DECYZJA) także typ, jeśli jest inny. */
function poziom(lista, { id, typ }) {
  const [najciezsze] = lista.filter((z) => z.ocena.split(',').includes(id)).sort((a, b) => a.severity.localeCompare(b.severity))
  if (!najciezsze) return '—'
  if (!typ) return najciezsze.severity
  return lista.some((z) => z.ocena.split(',').includes(id) && z.typ === typ) ? typ : `${najciezsze.severity} jako ${najciezsze.typ}`
}

function wynik({ przypadek, katalogi, plikArkusza }) {
  const { bledy, pulapki = [] } = json(join(TU, 'przypadki', przypadek, 'klucz.json'))
  const idBledow = new Set(bledy.map((b) => b.id))
  const idPulapek = new Set(pulapki.map((p) => p.id))
  const znane = new Set([...idBledow, ...idPulapek, ...NIE_BLEDY])
  const oceny = new Map(json(plikArkusza).zgloszenia.map((z) => [z.nr, z.ocena]))
  const przebiegi = katalogi.map((kat) => {
    const lista = zgloszenia(kat).map((z) => ({ ...z, ocena: oceny.get(z.nr) }))
    const zle = lista.filter((z) => !z.ocena?.split(',').every((o) => znane.has(o)))
    if (zle.length) throw new Error(`${kat}: zgłoszenia bez poprawnej oceny: ${zle.map((z) => `${z.nr} (${z.ocena})`).join(', ')}`)
    const wazne = lista.filter((z) => BLOKUJACE.has(z.severity))
    const trafione = (l) => l.flatMap((z) => z.ocena.split(',')).filter((o) => idBledow.has(o))
    const falszywe = (l) => l.filter((z) => z.ocena === 'falszywy' || idPulapek.has(z.ocena)).length
    return {
      kat, lista, zgloszen: lista.length, wazneP1P2: wazne.length,
      znalezione: new Set(trafione(lista)), znalezioneP1P2: new Set(trafione(wazne)),
      inne: lista.filter((z) => z.ocena === 'inny').length,
      falszywe: falszywe(lista), falszyweP1P2: falszywe(wazne),
      zRegula: lista.filter((z) => z.opis.match(SLAD_REGULY)).length,
    }
  })
  console.table(przebiegi.map((p) => ({
    przebieg: basename(p.kat), zgłoszeń: p.zgloszen, 'P1/P2': p.wazneP1P2, 'błędy z klucza': `${p.znalezione.size}/${bledy.length}`,
    'z klucza jako P1/P2': p.znalezioneP1P2.size, inne: p.inne, fałszywe: p.falszywe, 'fałszywe P1/P2': p.falszyweP1P2, 'z regułą': p.zRegula,
  })))
  for (const pozycje of [bledy, pulapki].filter((l) => l.length)) {
    console.table(Object.fromEntries(pozycje.map((b) => [b.id, Object.fromEntries(przebiegi.map((p) => [basename(p.kat), poziom(p.lista, b)]))])))
  }
}

const { positionals: [polecenie], values: v } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(['przypadek', 'kat', 'szablon', 'wyjscie', 'arkusz'].map((k) => [k, { type: 'string' }])),
})
if (!v.kat || (!v.przypadek && polecenie !== 'naprawa')) throw new Error('Podaj --kat i --przypadek (opis na początku pliku)')
const katalogi = v.kat.split(',').map((k) => resolve(k))

if (polecenie === 'przygotuj') {
  const osie = await przygotuj({ przypadek: v.przypadek, kat: katalogi[0], szablon: resolve(v.szablon ?? join(TU, '..')) })
  console.log(osie.map((o) => `${o.agentType}  effort ${o.effort}  ${join(katalogi[0], 'polecenia', `${o.os}.md`)}`).join('\n'))
} else if (polecenie === 'naprawa') {
  console.log(join(katalogi[0], 'polecenia', `${naprawa({ kat: katalogi[0] })}.md`))
} else if (polecenie === 'arkusz' && v.wyjscie) {
  console.log(`Zgłoszeń do oceny: ${arkusz({ przypadek: v.przypadek, katalogi, wyjscie: resolve(v.wyjscie) })}`)
} else if (polecenie === 'wynik' && v.arkusz) {
  wynik({ przypadek: v.przypadek, katalogi, plikArkusza: resolve(v.arkusz) })
} else {
  throw new Error('Polecenia: przygotuj, naprawa, arkusz (z --wyjscie), wynik (z --arkusz)')
}
