// Test plikow klas rol i allowlist `tools:` agentow pipeline'u (PLAN-POPRAWY P3).
//
// Uruchomienie:  node --test .claude/workflows/__tests__/klasy-rol.test.mjs
//
// DLACZEGO: agent bez `tools:` dziedziczy wszystkie narzedzia sesji razem z MCP — start ~62k tokenow zamiast ~12k
// (POMIARY-ROZSTRZYGNIECIE §1). Allowliste gubi sie po cichu: nowy plik agenta bez `tools:`, MCP dopisane nie temu
// agentowi, mechaniczny bez `omitClaudeMd`. Kazde sprawdzenie ma test na podlozonym zlym pliku w katalogu tymczasowym,
// zeby zielony wynik na repo znaczyl "allowlista jest", a nie "sprawdzenie niczego nie widzi".

import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { AGENCI, agenci, naPodlozonym, narzedzia, tresc } from './agenci-pipeline.mjs'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

// Klasy mechaniczne (haiku, bez CLAUDE.md). Wariant `-odczyt` dla rol, ktore tylko czytaja (dedup, inspekcja) — N1:
// haiku wykonuje przekazana wiadomosc operatora, wiec rola bez potrzeby zapisu nie dostaje Bash/Edit/Write.
// Wariant `-pomiar` (P15, ogrodnik) uruchamia skrypt pomiaru: Bash tak, narzedzia edycji nie.
const KLASY_MECHANICZNE = ['klasa-mechaniczny', 'klasa-mechaniczny-odczyt', 'klasa-mechaniczny-pomiar']
// Klasy, ktore z zalozenia nie zmieniaja plikow (ogrodnik: pomiar i ocena, „zero zmian w kodzie bez decyzji operatora”).
const KLASY_BEZ_EDYCJI = ['klasa-mechaniczny-odczyt', 'klasa-mechaniczny-pomiar', 'klasa-sceptyk']
// Badacze (wolani ze skilli planowania): jedna allowlista w szesciu plikach, bez narzedzi zapisu.
const ZAPIS_MAPY = 'repo-research-analyst'
const BADACZE = ['best-practices-researcher', 'framework-docs-researcher', 'learnings-researcher', 'repo-research-analyst',
  'spec-flow-analyzer', 'web-research-specialist']
const NARZEDZIA_ZAPISU = ['Edit', 'Write']
const WBUDOWANE = ['Read', 'Grep', 'Glob', 'Bash', 'Edit', 'Write', 'WebSearch', 'WebFetch', 'Skill']
// Narzedzia serwera MCP pluginu figma 2.2.120 — lista z serwera w sesji (`.mcp.json` pluginu, ideToolTitles, ma tylko czesc,
// np. bez download_assets). Plugin wymagany per projekt od P2.
const FIGMA_MCP = ['add_code_connect_map', 'create_generative_plugin', 'create_new_file', 'create_shader', 'download_assets', 'export_video',
  'generate_diagram', 'generate_figma_design', 'get_code_connect_map', 'get_code_connect_suggestions', 'get_context_for_code_connect',
  'get_design_context', 'get_figjam', 'get_generative_plugin', 'get_libraries', 'get_metadata', 'get_motion_context', 'get_screenshot',
  'get_shader', 'get_variable_defs', 'list_file_components_for_code_connect', 'list_file_shaders', 'list_generative_plugins', 'list_shaders',
  'search_design_system', 'send_code_connect_mappings', 'update_generative_plugin', 'update_shader', 'upload_assets', 'use_figma',
  'weave_cancel_tool_run', 'weave_find_model', 'weave_get_model_run_output', 'weave_get_tool_inputs', 'weave_get_tool_run_output',
  'weave_list_tools', 'weave_run_model', 'weave_run_tool', 'weave_upload_asset', 'whoami']
  .map((n) => `mcp__plugin_figma_figma__${n}`)
// Agenci z wariantem `<nazwa>-figma.md` (Figma MCP + skille Figmy); orkiestrator wybiera wariant przy zadaniu z makietami.
// Tester E2E go nie ma: porownuje zrzut z PNG makiety z dysku, Figma MCP nie wola.
const Z_WARIANTEM_FIGMA = ['feature-builder-ui', 'feature-builder-fullstack']
const SUFIKS_FIGMA = '-figma'

/**
 * Kazdy agent pipeline'u ma `tools:`, a kazda pozycja to znane narzedzie (literowka = agent bez narzedzia, bez bledu).
 * @param {string} korzen
 * @returns {string[]}
 */
function naruszeniaTools(korzen) {
  const znane = new Set([...WBUDOWANE, ...FIGMA_MCP])
  /** @type {string[]} */
  const wyniki = []
  for (const [nazwa, fm] of agenci(korzen)) {
    const lista = narzedzia(fm)
    if (!lista.length) wyniki.push(`${nazwa}: brak tools:`)
    for (const n of lista.filter((x) => !znane.has(x))) wyniki.push(`${nazwa}: nieznane narzedzie ${n}`)
  }
  return wyniki
}

/**
 * MCP w `tools:` tylko w wariantach `-figma`; wariant istnieje dla Z_WARIANTEM_FIGMA, ma tresc identyczna z plikiem bazowym
 * i w `tools:` kazde narzedzie MCP, ktore wymienia jego tresc.
 * @param {string} korzen
 * @returns {string[]}
 */
function naruszeniaMcp(korzen) {
  const katalog = join(korzen, AGENCI)
  const czytaj = (/** @type {string} */ nazwa) => readFileSync(join(katalog, `${nazwa}.md`), 'utf8')
  const wszyscy = agenci(korzen)
  /** @type {string[]} */
  const wyniki = []
  for (const [nazwa, fm] of wszyscy) {
    const mcp = narzedzia(fm).filter((n) => n.startsWith('mcp__'))
    if (!nazwa.endsWith(SUFIKS_FIGMA)) {
      if (mcp.length) wyniki.push(`${nazwa}: MCP poza wariantem ${SUFIKS_FIGMA}`)
      continue
    }
    const bazowy = nazwa.slice(0, -SUFIKS_FIGMA.length)
    if (fm.get('name') !== nazwa) wyniki.push(`${nazwa}: name: inne niz nazwa pliku`)
    if (!wszyscy.has(bazowy)) wyniki.push(`${nazwa}: brak pliku bazowego ${bazowy}`)
    else if (tresc(czytaj(nazwa)) !== tresc(czytaj(bazowy))) wyniki.push(`${nazwa}: tresc rozna od ${bazowy}`)
    const wTresci = new Set(tresc(czytaj(nazwa)).match(/mcp__\w+/g) ?? [])
    for (const n of [...wTresci].filter((x) => !mcp.includes(x))) wyniki.push(`${nazwa}: tresc wola ${n} spoza tools:`)
  }
  for (const nazwa of Z_WARIANTEM_FIGMA) {
    if (!wszyscy.has(`${nazwa}${SUFIKS_FIGMA}`)) wyniki.push(`${nazwa}: brak wariantu ${SUFIKS_FIGMA}`)
  }
  return wyniki
}

/**
 * Badacze maja identyczna allowliste bez Edit/Write. Wyjatek: agent z ZAPIS_MAPY ma ponadto Write, bo mape kodu zapisuje do pliku
 * (dev-plan 1.1); zakres zapisu ogranicza tresc jego pliku.
 * @param {string} korzen
 * @returns {string[]}
 */
function naruszeniaBadaczy(korzen) {
  const wszyscy = agenci(korzen)
  const wzorzec = narzedzia(wszyscy.get(BADACZE[0])).join(', ')
  /** @type {string[]} */
  const wyniki = []
  for (const nazwa of BADACZE) {
    const pelna = narzedzia(wszyscy.get(nazwa))
    const lista = nazwa === ZAPIS_MAPY ? pelna.filter((x) => x !== 'Write') : pelna
    if (!lista.length) wyniki.push(`${nazwa}: brak tools:`)
    else if (lista.join(', ') !== wzorzec) wyniki.push(`${nazwa}: tools: inne niz u ${BADACZE[0]}`)
    for (const n of lista.filter((x) => NARZEDZIA_ZAPISU.includes(x))) wyniki.push(`${nazwa}: narzedzie zapisu ${n}`)
  }
  return wyniki
}

/**
 * Klasy mechaniczne istnieja, maja `omitClaudeMd: true` i `model: haiku`; nikt poza nimi nie wycina CLAUDE.md.
 * @param {string} korzen
 * @returns {string[]}
 */
function naruszeniaMechanicznych(korzen) {
  const wszyscy = agenci(korzen)
  /** @type {string[]} */
  const wyniki = []
  for (const nazwa of KLASY_MECHANICZNE) {
    const fm = wszyscy.get(nazwa)
    if (!fm) {
      wyniki.push(`${nazwa}: brak pliku klasy`)
      continue
    }
    if (fm.get('omitClaudeMd') !== 'true') wyniki.push(`${nazwa}: brak omitClaudeMd: true`)
    if (fm.get('model') !== 'haiku') wyniki.push(`${nazwa}: model inny niz haiku`)
  }
  for (const [nazwa, fm] of wszyscy) {
    if (!KLASY_MECHANICZNE.includes(nazwa) && fm.has('omitClaudeMd')) wyniki.push(`${nazwa}: omitClaudeMd poza klasa mechaniczna`)
  }
  return wyniki
}

test('mechaniczni: podlozony brak omitClaudeMd, model opus i omitClaudeMd u reviewera sa zglaszane', () => {
  const wynik = naPodlozonym({
    [`${AGENCI}/klasa-mechaniczny.md`]: '---\nname: klasa-mechaniczny\nmodel: opus\n---\n',
    [`${AGENCI}/klasa-mechaniczny-odczyt.md`]: '---\nname: klasa-mechaniczny-odczyt\nmodel: haiku\nomitClaudeMd: true\n---\n',
    [`${AGENCI}/klasa-mechaniczny-pomiar.md`]: '---\nname: klasa-mechaniczny-pomiar\nmodel: haiku\nomitClaudeMd: true\n---\n',
    [`${AGENCI}/reviewer.md`]: '---\nname: reviewer\nomitClaudeMd: true\n---\n',
  }, naruszeniaMechanicznych)
  assert.deepEqual(wynik, [
    'klasa-mechaniczny: brak omitClaudeMd: true',
    'klasa-mechaniczny: model inny niz haiku',
    'reviewer: omitClaudeMd poza klasa mechaniczna',
  ])
})

test('mechaniczni: repo szablonu ma obie klasy mechaniczne na haiku bez CLAUDE.md', () => {
  assert.deepEqual(naruszeniaMechanicznych(REPO), [])
})

/**
 * Klasy bez edycji istnieja i nie maja Edit/Write w `tools:`.
 * @param {string} korzen
 * @returns {string[]}
 */
function naruszeniaBezEdycji(korzen) {
  const wszyscy = agenci(korzen)
  return KLASY_BEZ_EDYCJI.flatMap((nazwa) => {
    const fm = wszyscy.get(nazwa)
    if (!fm) return [`${nazwa}: brak pliku klasy`]
    return narzedzia(fm).filter((n) => NARZEDZIA_ZAPISU.includes(n)).map((n) => `${nazwa}: narzedzie zapisu ${n}`)
  })
}

test('klasy bez edycji: podlozony Edit u klasy pomiaru i brak pliku sceptyka sa zglaszane', () => {
  const wynik = naPodlozonym({
    [`${AGENCI}/klasa-mechaniczny-odczyt.md`]: '---\nname: klasa-mechaniczny-odczyt\ntools: Read, Grep\n---\n',
    [`${AGENCI}/klasa-mechaniczny-pomiar.md`]: '---\nname: klasa-mechaniczny-pomiar\ntools: Read, Bash, Edit\n---\n',
  }, naruszeniaBezEdycji)
  assert.deepEqual(wynik, ['klasa-mechaniczny-pomiar: narzedzie zapisu Edit', 'klasa-sceptyk: brak pliku klasy'])
})

test('klasy bez edycji: pomiar i ocena ogrodnika w repo szablonu nie maja Edit/Write', () => {
  assert.deepEqual(naruszeniaBezEdycji(REPO), [])
})

test('badacze: podlozony brak tools:, inna lista i Write sa zglaszane', () => {
  const plik = (/** @type {string} */ nazwa, /** @type {string} */ tools) => `---\nname: ${nazwa}\n${tools}---\n`
  const drzewo = Object.fromEntries(BADACZE.map((n) => [`${AGENCI}/${n}.md`, plik(n, 'tools: Read, Grep\n')]))
  drzewo[`${AGENCI}/learnings-researcher.md`] = plik('learnings-researcher', '')
  drzewo[`${AGENCI}/web-research-specialist.md`] = plik('web-research-specialist', 'tools: Read, Grep, Write\n')
  assert.deepEqual(naPodlozonym(drzewo, naruszeniaBadaczy), [
    'learnings-researcher: brak tools:',
    'web-research-specialist: tools: inne niz u best-practices-researcher',
    'web-research-specialist: narzedzie zapisu Write',
  ])
})

test('badacze: repo szablonu ma jedna allowliste bez Edit/Write w szesciu plikach, Write tylko u agenta mapy kodu', () => {
  assert.deepEqual(naruszeniaBadaczy(REPO), [])
  const tresc = readFileSync(join(REPO, AGENCI, `${ZAPIS_MAPY}.md`), 'utf8')
  assert.match(tresc, /^tools: .*\bWrite\b/m)
  assert.match(tresc, /When the task gives a path under `docs\/plans\/<feature-slug>-badania\/`[^\n]*This is the only place you write to\. Without such a path you change no files/)
})

// Zmiana kontraktu (P11): wyjatek dla plikow spoza pipeline'u znika razem z nimi (kieran, code-simplicity usuniete) —
// kazdy plik w .claude/agents/ ma allowliste.
test('tools: podlozony agent bez tools: i literowka w nazwie narzedzia sa zglaszane', () => {
  const wynik = naPodlozonym({
    [`${AGENCI}/bez-tools.md`]: '---\nname: bez-tools\n---\n',
    [`${AGENCI}/literowka.md`]: '---\nname: literowka\ntools: Read, Websearch, mcp__plugin_figma_figma__get_screenshot\n---\n',
  }, naruszeniaTools)
  assert.deepEqual(wynik.sort(), ['bez-tools: brak tools:', 'literowka: nieznane narzedzie Websearch'])
})

test('tools: kazdy agent pipeline\'u w repo szablonu ma allowliste ze znanych narzedzi', () => {
  assert.deepEqual(naruszeniaTools(REPO), [])
})

test('MCP: podlozone MCP w pliku bazowym, rozna tresc wariantu, narzedzie spoza tools: i brak wariantu sa zglaszane', () => {
  const g = 'mcp__plugin_figma_figma__get_design_context'
  const wynik = naPodlozonym({
    [`${AGENCI}/feature-builder-ui.md`]: `---\nname: feature-builder-ui\ntools: Read, ${g}\n---\nWolaj ${g}.\n`,
    [`${AGENCI}/feature-builder-ui-figma.md`]: '---\nname: feature-builder-ui-figma\ntools: Read\n---\nInna tresc, wolaj mcp__plugin_figma_figma__use_figma.\n',
  }, naruszeniaMcp)
  assert.deepEqual(wynik.sort(), [
    'feature-builder-fullstack: brak wariantu -figma',
    'feature-builder-ui-figma: tresc rozna od feature-builder-ui',
    'feature-builder-ui-figma: tresc wola mcp__plugin_figma_figma__use_figma spoza tools:',
    'feature-builder-ui: MCP poza wariantem -figma',
  ])
})

test('MCP: repo szablonu ma Figma MCP wylacznie w wariantach -figma o tresci plikow bazowych', () => {
  assert.deepEqual(naruszeniaMcp(REPO), [])
})
