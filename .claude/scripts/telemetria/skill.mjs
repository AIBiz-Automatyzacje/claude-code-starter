// Epizody skilli w sesji glownej — rekord `skill` (d5-telemetria-rekord.txt §7 + §9; port koszt_skilli.py z granica z przegladu D6,
// d6r_rewizja_audytu.py wariant E2 + subagenci). Epizod: od `<command-name>` skilla albo narzedzia Skill do NASTEPNEGO skilla
// albo konca pliku sesji; powiadomienia, przerwania i komendy lokalne (/model, /compact...) go nie koncza — poza /clear.
// Skill pomocniczy wywolany narzedziem poza epizodem operatora konczy sie z tura; polecenia operatora po zakonczonym skillu
// to epizod SESJA_BEZ_SKILLA do nastepnego skilla (E5-19).
// Skill pomocniczy wywolany narzedziem Skill w epizodzie otwartym komenda operatora to krok tego skilla (P17, vibersi: /dev-plan
// wolal figma:figma-design-to-code w kroku 1.6 i epizod planu urywal sie po 6 turach, a 1,25 M szlo na „epizod Figmy”).
// Skill pipeline'u (dev-*) wywolany narzedziem zaczyna wlasny epizod — to zwykle nowa prosba operatora.
// /dev-plan konczy sie na wywolaniu Workflow (P20 A8): plan oddaje zadanie autopilotowi, a praca sesji po runie (odczyt, poprawki)
// nie jest planowaniem — vibersi etap-2-poprawki: telemetria 2,91 M, do Workflow 0,78 M.
// W otwartym epizodzie /dev-smoke narzędzie makiet jest krokiem bez względu na to, kto je uruchomił (operator komendą albo sesja
// narzędziem) i jak otwarto odbiór: pytanie o próbę kontrolną i czas czekania na operatora należą do odbioru. Krokiem odbioru
// otwartego narzędziem jest też skill z listy SKILLE_KROKI (slot odbioru sięga po skill przeglądarki).

import { kosztOdpowiedzi } from './cennik.mjs'
import { nowyOdczytKodu, przyjmijWynikOdczytu, przyjmijWywolanieOdczytu, scalOdczytKodu, znakiKodu } from './odczyt-kodu.mjs'
import { artefaktyPlanu, poleceniePlanu, wynikJson } from './planowanie.mjs'
import { podsumowanieZatrzyman, przyjmijOdpowiedz, pytanieOperatora, scalPytania, zatrzymaniaOperatora } from './zatrzymania.mjs'

/** @typedef {import('./transkrypt.mjs').WpisTranskryptu & { uuid?: string, isMeta?: boolean }} WpisSesji */
/** @typedef {import('./transkrypt.mjs').Uzycie} Uzycie */

/**
 * @typedef {object} Epizod
 * @property {string} klucz uuid wiadomosci otwierajacej albo id wywolania Skill (ten sam w kopiach wznowionej sesji)
 * @property {string} skill
 * @property {'slash' | 'Skill-tool' | 'bez-skilla'} zrodlo bez-skilla = praca sesji po zakonczonym skillu (SESJA_BEZ_SKILLA)
 * @property {string} sesja
 * @property {Set<string>} sesje pliki sesji, w których są wpisy epizodu (wznowiona sesja to nowy plik z własnymi podagentami)
 * @property {string} start
 * @property {string} koniec
 * @property {boolean} zamkniety true = zamknal go nastepny skill albo (dev-plan) wywolanie Workflow; false = trwal do konca pliku
 * @property {number | null} ctxStart kontekst pierwszej odpowiedzi API epizodu (in + cache_w + cache_r); ~65–70k = swieza sesja
 * @property {Map<string, import('./cennik.mjs').Odpowiedz>} odpowiedzi odpowiedzi API w epizodzie (ostatni wpis per id)
 * @property {Map<string, import('./cennik.mjs').Odpowiedz>} pierwszaOdpowiedz odpowiedzi do pierwszej wiadomosci typu user
 * @property {Set<string>} operator uuid wiadomosci operatora (tekst czlowieka)
 * @property {Set<string>} subagenci id wywolan narzedzia Agent
 * @property {Map<string, string>} typySubagentow id wywołania narzędzia Agent → typ podagenta
 * @property {Map<string, import('./zatrzymania.mjs').Pytanie>} pytania wywołania AskUserQuestion (id tool_use → nagłówek i znaczniki)
 * @property {{ narzedzia: Set<string>, workflow: number }} wywolania
 * @property {Map<string, import('./planowanie.mjs').WywolaniePlanu>} plan wywolania plan.mjs (id tool_use → polecenie i wynik)
 * @property {import('./odczyt-kodu.mjs').OdczytKodu} kod pliki kodu przeczytane w sesji głównej
 * @property {Set<string>} zagniezdzone skille pomocnicze wywolane narzedziem Skill jako krok tego epizodu
 * @property {boolean} poClear w pliku sesji przed startem epizodu byl /clear — epizod nie jest kontynuacja poprzedniej sesji
 * @property {boolean} czystyStart sesja nie miala przed epizodem zadnej odpowiedzi modelu (od poczatku pliku albo od /clear)
 */

const RE_KOMENDA = /<command-name>\/?([\w:-]+)<\/command-name>/
// Komendy wbudowane Claude Code — nie sa skillami, nie otwieraja ani nie zamykaja epizodu (lista z d6r_rewizja_audytu.py
// + komendy sesji spotkane w telemetrii: exit, quit, rewind, logout...).
// Raport filtruje nimi takze rekordy starszych wersji skanu, ktore je jeszcze liczyly jako skille (odczyt It. 1 §5c).
export const KOMENDY_LOKALNE = new Set(['model', 'clear', 'compact', 'context', 'cost', 'mcp', 'effort', 'fast', 'config', 'status', 'resume',
  'rename', 'login', 'permissions', 'hooks', 'memory', 'agents', 'ide', 'doctor', 'help', 'add-dir', 'export', 'release-notes', 'usage',
  'plugin', 'reload-plugins', 'skills', 'statusline', 'output-style', 'terminal-setup', 'vim', 'init', 'exit', 'quit', 'rewind', 'logout',
  'upgrade', 'feedback', 'bug', 'todos', 'bashes', 'tasks', 'privacy-settings', 'theme', 'sandbox', 'copy'])
const ODBIOR = 'dev-smoke'
const NARZEDZIE_ODBIORU = 'makieta'
/** @param {string} nazwa @param {Array<{ zrodlo: string, skill: string }>} otwarte @returns {boolean} krok skilla operatora, nie nowy epizod */
const czyKrokSkilla = (nazwa, otwarte) => !nazwa.startsWith('dev-')
  && otwarte.some((e) => e.zrodlo === 'slash' || (e.skill === ODBIOR && (nazwa === NARZEDZIE_ODBIORU || SKILLE_KROKI.has(nazwa))))
/** @param {string} nazwa @param {Array<{ skill: string }>} otwarte @returns {boolean} komenda operatora, która jest krokiem odbioru */
const czyKomendaOdbioru = (nazwa, otwarte) => nazwa === NARZEDZIE_ODBIORU && otwarte.some((e) => e.skill === ODBIOR)
// Skille, ktorych epizod konczy wywolanie Workflow (oddanie pracy autopilotowi). /dev-pr woła dev-pr-wf w kazdym etapie — nie tu.
// Przeglad planu w nowej sesji (dev-plan 6.2b, znalezisko 70) zaczyna zwykla wiadomosc, nie komenda: bez wlasnego epizodu koszt
// recenzentow i wyniki plan.mjs znikaly z raportu. Osobna nazwa, bo to druga czesc planowania, a nie kolejny /dev-plan.
export const PRZEGLAD_PLANU = 'dev-plan:przeglad'
const RE_PRZEGLAD_PLANU = /^\s*Przeczytaj `?\.claude\/skills\/dev-plan\/references\/przeglad-i-zadanie\.md`? i dokończ plan/
const KONIEC_NA_WORKFLOW = new Set(['dev-plan', PRZEGLAD_PLANU])
// Skill-krok wywolany narzedziem konczy sie z tura (E5-19: sync-template jako punkt 1 polecenia operatora, potem smoke).
// Lista jawna, nie „wszystko spoza dev-*”: zroastuj-mnie, makieta i skille projektow prowadza dialog (recenzja S4: Nawykometr
// zroastuj-mnie 18 odpowiedzi → 4). Skill z komendy operatora trwa zawsze do nastepnego skilla.
const SKILLE_KROKI = new Set(['sync-template', 'security', 'sentry-integration', 'agent-browser', 'coolify-manager', 'run',
  'supabase-dev-guidelines', 'tailwind-react-guidelines', 'ux-ui-guidelines', 'artifact-design', 'artifact-capabilities',
  'artifact-diagramming', 'dataviz', 'workflow-authoring', 'claude-api', 'update-config'])
/** @param {Epizod} e */
const konczySieZTura = (e) => e.zrodlo === 'Skill-tool' && (SKILLE_KROKI.has(e.skill) || e.skill.startsWith('figma:'))
const RE_CLEAR = /^\s*<command-name>\/?clear<\/command-name>/
// Praca sesji po zakonczonym skillu do nastepnego skilla (E5-19) — osobna pozycja raportu, nie koszt skilla.
export const SESJA_BEZ_SKILLA = '(sesja glowna bez skilla)'
const RE_LOKALNA = new RegExp(`^\\s*<command-name>\\/?(${[...KOMENDY_LOKALNE].join('|')})<\\/command-name>`)

/** @param {unknown} c @returns {string} */
function tekst(c) {
  if (typeof c === 'string') return c
  if (!Array.isArray(c)) return ''
  return c.map((b) => (b && typeof b === 'object' && b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join(' ')
}
/** @param {unknown} c */
const czyToolResult = (c) => Array.isArray(c) && c.some((b) => b && typeof b === 'object' && b.type === 'tool_result')
/** @param {string} t */
const czyLokalna = (t) => t.startsWith('<local-command') || RE_LOKALNA.test(t)
/** @param {string} t */
const czyCzlowiek = (t) => !(t.trimStart().startsWith('<task-notification>') || t.startsWith('[Request interrupted') || czyLokalna(t))

// Narzędzie Agent bez parametru typu uruchamia tego podagenta.
const DOMYSLNY_TYP_SUBAGENTA = 'general-purpose'
/** @param {Record<string, unknown>} blok tool_use narzędzia Agent @returns {string} */
function typSubagenta(blok) {
  const wejscie = blok.input
  const typ = wejscie && typeof wejscie === 'object' && 'subagent_type' in wejscie ? wejscie.subagent_type : null
  return typeof typ === 'string' && typ ? typ : DOMYSLNY_TYP_SUBAGENTA
}

/** @param {unknown} c @returns {Array<Record<string, unknown>>} */
function blokiNarzedzi(c) {
  if (!Array.isArray(c)) return []
  return c.filter((b) => b && typeof b === 'object' && b.type === 'tool_use').map((b) => Object.fromEntries(Object.entries(b)))
}

/**
 * @param {string} klucz @param {string} skill @param {Epizod['zrodlo']} zrodlo @param {string} sesja @param {string} czas
 * @param {boolean} poClear @param {boolean} czystyStart
 * @returns {Epizod & { e0: boolean, e2: boolean }}
 */
function nowyEpizod(klucz, skill, zrodlo, sesja, czas, poClear, czystyStart) {
  return {
    klucz, skill, zrodlo, sesja, sesje: new Set([sesja]), start: czas, koniec: czas, zamkniety: false, ctxStart: null, e0: true, e2: true, poClear, czystyStart,
    odpowiedzi: new Map(), pierwszaOdpowiedz: new Map(), operator: new Set(), subagenci: new Set(), typySubagentow: new Map(), pytania: new Map(),
    wywolania: { narzedzia: new Set(), workflow: 0 }, plan: new Map(), zagniezdzone: new Set(), kod: nowyOdczytKodu(),
  }
}

/**
 * @param {WpisSesji[]} wpisy wpisy jednego pliku sesji glownej, w kolejnosci
 * @param {string} sesja nazwa pliku sesji (bez .jsonl)
 * @returns {Epizod[]}
 */
export function epizodySesji(wpisy, sesja) {
  /** @type {Array<Epizod & { e0: boolean, e2: boolean }>} */
  const wszystkie = []
  /** @type {Array<Epizod & { e0: boolean, e2: boolean }>} */
  let otwarte = []
  let poClear = false
  let czysta = true
  for (const w of wpisy) {
    const tresc = w.message?.content
    const czas = w.timestamp ?? ''
    if (w.type === 'user' && !w.isMeta && !czyToolResult(tresc)) {
      const t = tekst(tresc)
      const komenda = t.match(RE_KOMENDA)
      const nazwa = komenda && !czyLokalna(t) ? komenda[1] : RE_PRZEGLAD_PLANU.test(t) ? PRZEGLAD_PLANU : null
      const krokOdbioru = nazwa !== null && czyKomendaOdbioru(nazwa, otwarte)
      const skill = krokOdbioru ? null : nazwa
      const clear = RE_CLEAR.test(t)
      const czlowiek = czyCzlowiek(t)
      poClear ||= clear
      czysta ||= clear
      for (const e of otwarte) {
        e.e0 = false
        if (krokOdbioru && nazwa) e.zagniezdzone.add(nazwa)
        if (skill || clear || (czlowiek && konczySieZTura(e))) { e.e2 = false; e.zamkniety = true } else if (czlowiek && w.uuid) e.operator.add(w.uuid)
      }
      otwarte = otwarte.filter((e) => e.e2)
      if (skill && w.uuid) {
        const e = nowyEpizod(w.uuid, skill, 'slash', sesja, czas, poClear, czysta)
        wszystkie.push(e); otwarte.push(e)
      } else if (czlowiek && w.uuid && !otwarte.length && wszystkie.length) {
        // Polecenie operatora po zakonczonym skillu: praca do nastepnego skilla jest osobna pozycja (E5-19). e0 = false —
        // narzedzie Skill w pierwszej odpowiedzi otwiera wlasny epizod (e0 chroni tylko przed echem komendy skilla).
        const e = { ...nowyEpizod(w.uuid, SESJA_BEZ_SKILLA, 'bez-skilla', sesja, czas, poClear, czysta), e0: false }
        e.operator.add(w.uuid)
        wszystkie.push(e); otwarte.push(e)
      }
      continue
    }
    if (w.type === 'user' && Array.isArray(tresc)) {
      for (const b of tresc) {
        if (!b || typeof b !== 'object' || b.type !== 'tool_result') continue
        for (const e of otwarte) {
          const p = e.plan.get(String(b.tool_use_id))
          if (p) p.wynik = wynikJson(b.content)
          przyjmijOdpowiedz(e.pytania, b, czas)
          przyjmijWynikOdczytu(e.kod, b)
        }
      }
    }
    if (w.type !== 'assistant') continue
    const narzedzia = blokiNarzedzi(tresc)
    const wywolanieSkilla = otwarte.some((e) => e.e0) ? undefined : narzedzia.find((b) => b.name === 'Skill')
    if (wywolanieSkilla && typeof wywolanieSkilla.id === 'string') {
      const wejscie = wywolanieSkilla.input
      const nazwa = wejscie && typeof wejscie === 'object' && 'skill' in wejscie ? String(wejscie.skill) : '?'
      if (czyKrokSkilla(nazwa, otwarte)) {
        for (const e of otwarte) e.zagniezdzone.add(nazwa)
      } else {
        for (const e of otwarte) { e.e2 = false; e.zamkniety = true }
        const e = nowyEpizod(wywolanieSkilla.id, nazwa, 'Skill-tool', sesja, czas, poClear, false)
        wszystkie.push(e)
        otwarte = [e]
      }
    }
    const u = w.message?.usage
    const id = w.message?.id
    if (u && id && kontekstTury(u) > 0) czysta = false
    for (const e of otwarte) {
      if (u && id) {
        if (e.ctxStart === null) e.ctxStart = kontekstTury(u)
        const odpowiedz = { uzycie: u, model: w.message?.model ?? null }
        e.odpowiedzi.set(id, odpowiedz)
        if (e.e0) e.pierwszaOdpowiedz.set(id, odpowiedz)
      }
      if (czas > e.koniec) e.koniec = czas
      for (const b of narzedzia) {
        if (typeof b.id !== 'string') continue
        e.wywolania.narzedzia.add(b.id)
        przyjmijWywolanieOdczytu(e.kod, b)
        if (b.name === 'Agent') { e.subagenci.add(b.id); e.typySubagentow.set(b.id, typSubagenta(b)) }
        const pytanie = pytanieOperatora(b, czas)
        if (pytanie) e.pytania.set(b.id, pytanie)
        if (b.name === 'Workflow') e.wywolania.workflow++
        if (b.name === 'Workflow' && KONIEC_NA_WORKFLOW.has(e.skill)) { e.e2 = false; e.zamkniety = true }
        const polecenie = poleceniePlanu(b)
        if (polecenie) e.plan.set(b.id, { polecenie, wynik: null })
      }
    }
    otwarte = otwarte.filter((e) => e.e2)
  }
  return wszystkie.map(({ e0: _e0, e2: _e2, ...e }) => e)
}

/**
 * Scala kopie epizodu z wielu plikow (sesja wznowiona kopiuje wpisy do nowego pliku) — odpowiedzi po id, bez dublowania.
 * @param {Epizod[]} epizody
 * @returns {Epizod[]}
 */
export function scalEpizody(epizody) {
  /** @type {Map<string, Epizod>} */
  const scalone = new Map()
  for (const e of [...epizody].sort((a, b) => a.start.localeCompare(b.start))) {
    const s = scalone.get(e.klucz)
    if (!s) {
      const kod = nowyOdczytKodu()
      scalOdczytKodu(kod, e.kod)
      scalone.set(e.klucz, { ...e, kod, sesje: new Set(e.sesje), odpowiedzi: new Map(e.odpowiedzi), pierwszaOdpowiedz: new Map(e.pierwszaOdpowiedz),
        operator: new Set(e.operator), subagenci: new Set(e.subagenci), wywolania: { narzedzia: new Set(e.wywolania.narzedzia), workflow: e.wywolania.workflow },
        plan: new Map(e.plan), zagniezdzone: new Set(e.zagniezdzone), typySubagentow: new Map(e.typySubagentow), pytania: new Map(e.pytania) })
      continue
    }
    for (const [id, u] of e.odpowiedzi) s.odpowiedzi.set(id, u)
    for (const [id, u] of e.pierwszaOdpowiedz) s.pierwszaOdpowiedz.set(id, u)
    for (const x of e.operator) s.operator.add(x)
    for (const x of e.subagenci) s.subagenci.add(x)
    for (const x of e.wywolania.narzedzia) s.wywolania.narzedzia.add(x)
    s.wywolania.workflow = Math.max(s.wywolania.workflow, e.wywolania.workflow)
    s.ctxStart ??= e.ctxStart
    for (const [id, p] of e.plan) if (!s.plan.get(id)?.wynik) s.plan.set(id, p)
    for (const x of e.zagniezdzone) s.zagniezdzone.add(x)
    for (const x of e.sesje) s.sesje.add(x)
    for (const [id, typ] of e.typySubagentow) s.typySubagentow.set(id, typ)
    scalPytania(s.pytania, e.pytania)
    scalOdczytKodu(s.kod, e.kod)
    if (e.koniec > s.koniec) s.koniec = e.koniec
    s.zamkniety = s.zamkniety || e.zamkniety
  }
  return [...scalone.values()]
}

/** @param {Uzycie} u @returns {number} kontekst wejscia jednej odpowiedzi */
function kontekstTury(u) {
  return (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
}

/** @param {Iterable<import('./cennik.mjs').Odpowiedz>} odpowiedzi */
function suma(odpowiedzi) {
  const s = { in: 0, cache_w: 0, cache_r: 0, out: 0 }
  let ctxMax = 0
  for (const { uzycie: u } of odpowiedzi) {
    const tura = { in: u.input_tokens ?? 0, cache_w: u.cache_creation_input_tokens ?? 0, cache_r: u.cache_read_input_tokens ?? 0 }
    s.in += tura.in; s.cache_w += tura.cache_w; s.cache_r += tura.cache_r; s.out += u.output_tokens ?? 0
    ctxMax = Math.max(ctxMax, tura.in + tura.cache_w + tura.cache_r)
  }
  return { ...s, ctx_max: ctxMax }
}

/**
 * Liczba wywołań i koszt podagentów per typ. Koszt null = któryś z podagentów tego typu nie ma transkryptu (jak `subagenci_jedn`).
 * @param {Map<string, string>} typy @param {(toolUseId: string) => number | null} kosztSubagenta
 * @returns {Record<string, { n: number, jedn: number | null }>}
 */
function subagenciPerTyp(typy, kosztSubagenta) {
  /** @type {Record<string, { n: number, jedn: number | null }>} */
  const wynik = {}
  for (const [id, typ] of typy) {
    const t = (wynik[typ] ??= { n: 0, jedn: 0 })
    const koszt = kosztSubagenta(id)
    t.n++
    t.jedn = t.jedn === null || koszt === null ? null : t.jedn + koszt
  }
  return wynik
}

// Agent, który w /dev-plan czyta kod za sesję (1.1); jego odczyt jest punktem odniesienia dla odczytu sesji.
const BADACZ_KODU = 'repo-research-analyst'

/**
 * Znaki kodu przeczytane przez agentów badawczych epizodu; null = epizod bez takiego agenta albo bez jego transkryptu.
 * @param {Map<string, string>} typy @param {(toolUseId: string) => number | null} kodSubagenta
 */
function kodBadaczy(typy, kodSubagenta) {
  const odczyty = [...typy].filter(([, typ]) => typ === BADACZ_KODU).map(([id]) => kodSubagenta(id))
  return !odczyty.length || odczyty.includes(null) ? null : odczyty.reduce((a, b) => (a ?? 0) + (b ?? 0), 0)
}

const MS_NA_GODZINE = 3_600_000

/**
 * @param {Epizod} e
 * @param {(toolUseId: string) => number | null} kosztSubagenta koszt transkryptu subagenta; null = brak transkryptu
 * @param {(toolUseId: string) => number | null} [kodSubagenta] znaki kodu w transkrypcie subagenta; null = brak transkryptu
 */
export function rekordSkilla(e, kosztSubagenta, kodSubagenta = () => null) {
  const s = suma(e.odpowiedzi.values())
  const koszty = [...e.subagenci].map(kosztSubagenta)
  const okno = Date.parse(e.koniec) - Date.parse(e.start)
  return {
    typ: 'skill',
    klucz_epizodu: e.klucz,
    skill: e.skill,
    zrodlo: e.zrodlo,
    sesja: e.sesja,
    start: e.start,
    koniec: e.koniec,
    tury: e.odpowiedzi.size,
    ...s,
    koszt_jedn: kosztOdpowiedzi(e.odpowiedzi.values()),
    pierwsza_odpowiedz_jedn: kosztOdpowiedzi(e.pierwszaOdpowiedz.values()),
    // Kontekst odziedziczony po poprzedniej pracy sesji (P20 A8): /dev-plan po /dev-prep bez /clear startowal z 215–237k.
    ctx_start: e.ctxStart,
    czysty_start: e.czystyStart,
    subagenci_n: e.subagenci.size,
    subagenci_jedn: koszty.some((k) => k === null) ? null : koszty.reduce((a, b) => (a ?? 0) + (b ?? 0), 0),
    subagenci_per_typ: subagenciPerTyp(e.typySubagentow, kosztSubagenta),
    // Reguła „kod czytają agenci, nie ta sesja” (dev-plan 1.1, znalezisko 68): znaki kodu w sesji i u agenta badawczego.
    kod_zn: znakiKodu(e.kod),
    kod_badaczy_zn: kodBadaczy(e.typySubagentow, kodSubagenta),
    wiadomosci_operatora: e.operator.size,
    // Zatrzymania na operatorze (plan odbioru, IU-3): ile razy sesja zapytała, o co i jak długo czekała.
    zatrzymania: podsumowanieZatrzyman(zatrzymaniaOperatora(e.pytania.values())),
    okno_h: Number.isFinite(okno) ? Math.round((okno / MS_NA_GODZINE) * 100) / 100 : null,
    tool_calls: e.wywolania.narzedzia.size,
    agent_calls: e.subagenci.size,
    workflow_calls: e.wywolania.workflow,
    zagniezdzone: [...e.zagniezdzone],
    // Epizod po /clear w tym pliku — raport nie laczy go z otwartym epizodem poprzedniej sesji jako kontynuacji (E5-19).
    po_clear: e.poClear,
    // Wyniki plan.mjs z epizodu /dev-plan (P13): rozmiary planu i zadan, budzet pliku, walidacja, bramka gotowosci; inne skille null.
    artefakty: artefaktyPlanu([...e.plan.values()]),
  }
}

/** @typedef {ReturnType<typeof rekordSkilla>} RekordSkilla */
