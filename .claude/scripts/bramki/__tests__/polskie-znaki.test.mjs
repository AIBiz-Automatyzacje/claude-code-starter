// Bramka polskich znakow: tekst interfejsu zapisany bez nich w liniach dodanych w fazie. Przypadki „Powod:” i „(lacznie …)”
// pochodza z aa-exam: autopilot je przepuscil, a znalazl dopiero operator w odbiorze.

import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { PROFIL } from '../../stack/profil.mjs'
import { zmianyFazy } from '../diff.mjs'
import { bramkaPolskieZnaki, nazwyPolecen, slowaBezZnakow } from '../polskie-znaki.mjs'
import { bezZnakow, SLOWNIK } from '../polskie-znaki-slownik.mjs'
import { commit, git, noweRepo, usun, zapisz } from './repo-testowe.mjs'

const PLIK = 'src/ekran.tsx'

/**
 * @param {Record<string, string>} faza pliki dodane w fazie
 * @param {Record<string, string>} [przed] pliki sprzed fazy
 */
function bramka(faza, przed = {}) {
  const repo = noweRepo()
  try {
    zapisz(repo, przed)
    const baza = Object.keys(przed).length ? commit(repo, 'baza') : git(repo, ['rev-parse', 'HEAD'])
    zapisz(repo, faza)
    return bramkaPolskieZnaki(repo, zmianyFazy(repo, baza))
  } finally {
    usun(repo)
  }
}

/** @param {string} jsx */
const ekran = (jsx) => `export const Ekran = () => (\n  <div>\n    ${jsx}\n  </div>\n)\n`

test('wzorzec zrodel profilu obejmuje plik testow (src/ w obu wariantach stacku)', () => {
  assert.match(PLIK, new RegExp(PROFIL.zrodla.frontend))
})

test('dodana linia z tekstem „Powod:” daje trafienie z poprawna pisownia i dokladnym tekstem do wyjatku', () => {
  assert.deepEqual(bramka({ [PLIK]: ekran('<span>Powod: {blokada.powod}</span>') }), {
    status: 'porazka', sekundy: null,
    trafienia: [{ plik: PLIK, linia: 3, regula: 'polskie-znaki', opis: '„Powod” bez polskich znaków, poprawnie „Powód”; dokładny tekst: „Powod:”' }],
  })
})

test('tekst JSX „lacznie 5 pozycji” w linii fazy daje trafienie, ta sama linia sprzed fazy nie', () => {
  const stary = ekran('<p>lacznie 5 pozycji</p>')
  assert.deepEqual(bramka({ [PLIK]: stary }).trafienia.map((t) => [t.linia, t.opis.slice(0, 9)]), [[3, '„lacznie”']])
  const w = bramka({ [PLIK]: `${stary}export const nowe = 'Zapisz zmiany'\n` }, { [PLIK]: stary })
  assert.deepEqual([w.status, w.trafienia], ['ok', []])
})

test('tekst w literale, szablonie, atrybucie i obiekcie: slowo wielkimi literami, para slow, kilka slow w linii', () => {
  const kod = [
    "toast.error('Nie udalo sie wyslac wiadomosci')",
    'const opis = `Strona ${n}${razem ? ` (lacznie ${razem})` : ""}`',
    'const b = <Button title="Zaloguj sie">USUN KONTO</Button>',
    "const etykiety = { haslo: 'Haslo' }",
    "const liczba = `${n} lacznie`",
  ].join('\n')
  assert.deepEqual(bramka({ 'src/teksty.tsx': kod }).trafienia.map((t) => [t.linia, /„([^”]+)”[^„]+„([^”]+)”/.exec(t.opis)?.slice(1).join(' → ')]), [
    [1, 'udalo → udało'], [1, 'wyslac → wysłać'], [1, 'wiadomosci → wiadomości'], [2, 'lacznie → łącznie'],
    [3, 'Zaloguj sie → Zaloguj się'], [3, 'USUN → USUŃ'], [4, 'Haslo → Hasło'], [5, 'lacznie → łącznie'],
  ])
})

test('sciezka, klucz, identyfikator, atrybut techniczny, import i zapytanie nie daja trafien', () => {
  const kod = [
    "import { Blad } from './Blad/Haslo'",
    '// Powod: komentarz dla programisty',
    "const trasa = '/blad'",
    "const pole = { haslo: 1, powod: blad, 'Haslo': 2 }",
    "const kolumny = supabase.from('uzytkownicy').select('id, powod, profil(imie, dzien)').eq('haslo', haslo)",
    "const kod = blad < 3 && powod > 1 ? 'BLAD_SIECI' : 'BLAD'",
    'const url = `/blad/${id}?powod=${x}`',
    'const klucz = `${id}-blad`',
    'const el = <Pole data-testid="Haslo" className="blad duzy" id="Powod" name="haslo" href="/usun">Zobacz /blad albo haslo.txt</Pole>',
    "const t = { tlumaczenie: 'Powód: {powod}', drugie: 'Odrzucono, {{powod}}' }",
    "const mail = <a>twoj@email.pl</a>",
  ].join('\n')
  const w = bramka({ 'src/kod.tsx': kod })
  assert.deepEqual([w.status, w.trafienia], ['ok', []])
})

test('trasa, kolumna, nazwa pliku i zapis techniczny nie daja trafien: poprawiona pisownia zepsulaby aplikacje', () => {
  const kod = [
    '<Route path="zamowienia/*" /> ',
    '<Pole aria-describedby="powod blad" value="Zakonczone" />',
    '<a download="Potwierdzenie-platnosci.pdf" href={`${BAZA}zamowienia?status=${s}`}>x</a>',
    "const kolumny = 'id, imie, createdAt, powod'",
    "const sortowanie = 'imie desc'",
    "const json = 'dane->>imie'",
    'const plik = `Lista-uczestnikow-${data}.xlsx`',
    "const wzor = new RegExp('^(blad|powod)$')",
    "const kolor = 'color-mix(in oklch, var(--blad) 50%, white)'",
  ].map((l, i) => (l.startsWith('<') ? `const e${i} = ${l}` : l)).join('\n')
  assert.deepEqual(bramka({ 'src/kod.tsx': kod }).trafienia, [])
})

test('tekst widoczny daje trafienie takze malymi literami w JSX, w nazwie serii wykresu, z encja i w kazdym rozszerzeniu', () => {
  assert.deepEqual(bramka({ [PLIK]: ekran('<button>usun</button>') }).trafienia.length, 1)
  assert.deepEqual(bramka({ [PLIK]: ekran('<Bar name="Wartosc" />') }).trafienia.length, 1)
  assert.deepEqual(bramka({ [PLIK]: ekran('Zaloguj&nbsp;sie') }).trafienia.map((t) => t.opis.slice(0, 13)), ['„Zaloguj sie”'])
  for (const r of ['js', 'jsx', 'mjs', 'ts', 'cts']) assert.equal(bramka({ [`src/a.${r}`]: "export const a = 'Haslo'\n" }).trafienia.length, 1, r)
  assert.equal(bramka({ 'src/a.jsx': 'export const A = () => <b>Haslo</b>\n' }).trafienia.length, 1)
  assert.equal(bramka({ 'src/a.ts': 'export const a = <Haslo>(x: Haslo) => x\n// </Haslo>\n' }).trafienia.length, 0, '.ts nie ma znacznikow')
})

test('plik z CRLF i plik z polskimi znakami w nazwie', () => {
  assert.deepEqual(bramka({ 'src/żółw ekran.tsx': ekran('Haslo').replaceAll('\n', '\r\n') }).trafienia.map((t) => [t.plik, t.linia]), [['src/żółw ekran.tsx', 3]])
  const stary = { 'src/żółw ekran.tsx': ekran('Witaj') }
  assert.deepEqual(bramka({ 'src/żółw ekran.tsx': ekran('Haslo') }, stary).trafienia.map((t) => t.plik), ['src/żółw ekran.tsx'], 'plik sledzony')
})

test('plik testu i plik seeda pominiete; plik spoza wzorca zrodel profilu nie jest czytany', () => {
  const tekst = "export const t = 'Powod: brak'\n"
  const w = bramka({ 'src/a.test.ts': tekst, 'src/__tests__/b.ts': tekst, 'src/seeds/c.ts': tekst, 'src/demo-seed.ts': tekst, 'skrypty/d.ts': tekst, 'src/e.sql': tekst })
  assert.deepEqual(w, { status: 'pominieta', sekundy: null, trafienia: [], powod: 'faza bez zmienionych plików źródłowych' })
  assert.equal(bramka({ 'src/a.test.ts': tekst, 'src/zwykly.ts': tekst }).trafienia.length, 1, 'zwykly plik obok testu jest czytany')
})

test('faza, ktora plik zrodlowy tylko usunela, jest pominieta', () => {
  const repo = noweRepo()
  try {
    zapisz(repo, { [PLIK]: ekran('Powod') })
    const baza = commit(repo, 'baza')
    unlinkSync(join(repo, PLIK))
    assert.equal(bramkaPolskieZnaki(repo, zmianyFazy(repo, baza)).status, 'pominieta')
  } finally {
    usun(repo)
  }
})

test('tekst z listy polskieZnakiWyjatki nie daje trafienia; inny tekst z tym samym slowem daje', () => {
  const kod = { [PLIK]: ekran('<b>Haslo dnia</b><i>Haslo</i>') }
  const w = bramka({ ...kod, '.claude/projekt.json': '{ "recenzjaPr": "bez-bota", "polskieZnakiWyjatki": ["  Haslo   dnia "] }' })
  assert.deepEqual(w.trafienia.map((t) => t.opis), ['„Haslo” bez polskich znaków, poprawnie „Hasło”; dokładny tekst: „Haslo”'])
  assert.equal(bramka({ ...kod, '.claude/projekt.json': '{ "polskieZnakiWyjatki": ["Haslo dnia", "Haslo"] }' }).status, 'ok')
  assert.equal('powod' in bramka(kod), false, 'brak pliku ustawien nie jest bledem')
})

test('nieczytelna lista wyjatkow: trafienia zostaja, a powod mowi, co poprawic', () => {
  for (const [tresc, powod] of [['{ zly json', /projekt\.json: /], ['{ "polskieZnakiWyjatki": "Haslo" }', /polskieZnakiWyjatki — oczekiwana lista tekstów/]]) {
    const w = bramka({ [PLIK]: ekran('Haslo'), '.claude/projekt.json': String(tresc) })
    assert.equal(w.status, 'porazka')
    assert.match(w.powod ?? '', /** @type {RegExp} */ (powod))
  }
})

test('pakiet monorepo bez wlasnych narzedzi: wzorzec zrodel liczony od pakietu; wyjatki z korzenia projektu', () => {
  const repo = noweRepo()
  try {
    const baza = git(repo, ['rev-parse', 'HEAD'])
    zapisz(repo, { 'apps/panel/package.json': '{}', 'apps/panel/src/a.tsx': ekran('Haslo'), 'apps/panel/skrypty/b.ts': "export const t = 'Haslo'\n" })
    assert.deepEqual(bramkaPolskieZnaki(repo, zmianyFazy(repo, baza)).trafienia.map((t) => t.plik), ['apps/panel/src/a.tsx'])
    mkdirSync(join(repo, '.claude'))
    writeFileSync(join(repo, '.claude', 'projekt.json'), '{ "polskieZnakiWyjatki": ["Haslo"] }')
    const pakiet = join(repo, 'apps', 'panel')
    assert.equal(bramkaPolskieZnaki(pakiet, zmianyFazy(pakiet, baza), repo).status, 'ok')
    assert.equal(bramkaPolskieZnaki(pakiet, zmianyFazy(pakiet, baza)).status, 'porazka', 'sam pakiet nie ma pliku ustawien')
  } finally {
    usun(repo)
  }
})

test('slownik: klucz bez znakow rozni sie od slowa, slowa z planu obecne, dwuznaczne nieobecne', () => {
  for (const [klucz, slowo] of SLOWNIK) {
    assert.match(klucz, /^[a-z]+(?: [a-z]+)?$/)
    assert.notEqual(klucz, slowo)
  }
  assert.deepEqual(['powod', 'lacznie', 'blad', 'haslo', 'uzytkownik', 'sprobuj', 'wyslij', 'usun'].map((k) => SLOWNIK.get(k)),
    ['powód', 'łącznie', 'błąd', 'hasło', 'użytkownik', 'spróbuj', 'wyślij', 'usuń'])
  for (const k of ['sa', 'ze', 'tez', 'sie', 'odpowiedz', 'probe', 'prace', 'minute', 'oplata', 'usuniecie', 'zadania']) assert.equal(SLOWNIK.has(k), false, k)
  assert.equal(bezZnakow('Zażółć gęślą jaźń ŁÓDŹ'), 'Zazolc gesla jazn LODZ')
})

test('slowaBezZnakow: slowo zlozone, odmiana spoza slownika i poprawna pisownia bez trafien; powtorzenie raz', () => {
  assert.deepEqual(slowaBezZnakow('bladSieci haslowy Błąd hasła Powo\u0301d'.normalize('NFC')), [])
  assert.deepEqual(slowaBezZnakow('Blad za bledem, Blad'), [{ zapis: 'Blad', poprawnie: 'Błąd' }, { zapis: 'bledem', poprawnie: 'błędem' }])
})

// Exam Platform 2026-12-30: skrypt z poleceniami `usun` i `ponow` wymagal trzech pytan do operatora o wyjatki od pisowni.
const SKRYPT = `import { parseArgs } from 'node:util'

const INSTRUKCJA = \`
Użycie: node src/scripts/osoby.ts <polecenie>
  usun <adres> [--zapisz]        usunięcie osoby razem z certyfikatami
  ponow [--zapisz] < lista.json  ponowienie żądań z listy
\`
const { positionals: [polecenie] } = parseArgs({ allowPositionals: true })
switch (polecenie) {
  case 'usun': break
  case 'ponow': throw new Error('Polecenie ponow czyta listę z wejścia')
  default: throw new Error('Podaj polecenie "usun" albo "ponow", np. osoby.ts usun adres')
}
`

test('nazwy polecen skryptu w jego instrukcji i komunikatach nie daja trafien', () => {
  assert.deepEqual(bramka({ 'src/scripts/osoby.ts': SKRYPT }).trafienia, [])
})

test('skrypt z poleceniami: prawdziwy blad pisowni dalej jest trafieniem, takze slowem rownym nazwie polecenia', () => {
  const zle = ["Error('Nie mozna usun tej osoby')", "Error('Haslo jest puste')", "Error('Usun osobe recznie')"].map((e) => `throw new ${e}`).join('\n')
  const opisy = bramka({ 'src/scripts/osoby.ts': `${SKRYPT}${zle}\n` }).trafienia.map((t) => /„([^”]+)”/.exec(t.opis)?.[1])
  for (const slowo of ['usun', 'Haslo', 'Usun']) assert.ok(opisy.includes(slowo), `${slowo}: ${opisy.join(', ')}`)
})

test('nazwy polecen: klucze mapy, zbior, lista w stalej, commander i przypisanie z positionals', () => {
  for (const kod of [
    'const P = { usun: a, async ponow() {} }\nconst polecenie = process.argv[2]\nP[polecenie]()',
    "const [, , p] = process.argv\nif (!new Set(['usun', 'ponow']).has(p)) throw x",
    "const { positionals } = parseArgs({\n  allowPositionals: true,\n})\nconst [p] = positionals\nconst P = ['usun', 'ponow'] as const\nP.includes(p)",
    "const p = process.argv[2] ?? 'pomoc'\nif (p === 'usun' || 'ponow' === p) x()",
    "program.command('usun <id>').action(a)\nprogram.command('ponow')",
    "const x = process.argv\nfunction start(command: string) { switch (command) { case 'usun': { a(1, 2); break }\n case 'ponow': b() } }",
  ]) assert.deepEqual([...nazwyPolecen(kod)].sort(), ['ponow', 'usun'], kod)
})

test('skrypt terminala: wartosc porownana z czyms innym niz argument jest zwyklym slowem, tak samo poczatek zdania', () => {
  const skrypt = (/** @type {string} */ reszta) => `const polecenie = process.argv[2]\nconst stan = zapisz(polecenie)\nif (stan === 'blad') x()\n${reszta}\n`
  for (const [kod, ile] of /** @type {[string, number][]} */ ([
    ["throw new Error('blad odczytu pliku')", 1],
    ['throw new Error(`Zapis ${a} blad serwera`)', 1],
    ["if (polecenie === 'usun') throw new Error('usun osobe')", 2],
  ])) assert.equal(bramka({ 'src/scripts/a.ts': skrypt(kod) }).trafienia.length, ile, kod)
})

test('porownanie ze slowem w zwyklym pliku aplikacji nie czyni go nazwa polecenia', () => {
  const kod = "export const opis = (s: string) => (s === 'blad' ? 'blad zapisu danych' : 'ok')\n"
  assert.deepEqual(bramka({ 'src/opis.ts': kod }).trafienia.length, 1)
})
