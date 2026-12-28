// Przeglad szerokosci w autopilocie (plan krotszego odbioru, IU-7): finding testera bez linii `checkbox:` dochodzi do fixa, a polecenie
// naprawy mowi, jak go sprawdzic i co zrobic z ukladem celowym. Role testera web sprawdza stacks/web/__tests__/role.test.mjs.
//
// Uruchomienie: node --test .claude/workflows/__tests__/przeglad-szerokosci.test.mjs

import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const KATALOG = dirname(fileURLToPath(import.meta.url))
const autopilot = readFileSync(resolve(KATALOG, '../dev-autopilot-wf.js'), 'utf8')
const review = readFileSync(resolve(KATALOG, '../dev-docs-review-wf.js'), 'utf8')
const SKRYPT_OCENY = resolve(KATALOG, '../../scripts/e2e/szerokosci-ocena.mjs')

/** @param {string} kotwica @param {string} koniec @param {string} [z] @returns {string} */
function wytnij(kotwica, koniec, z = autopilot) {
  const start = z.indexOf(kotwica)
  assert.notEqual(start, -1, `nie znaleziono "${kotwica}" — kotwica testu wymaga aktualizacji`)
  const stop = z.indexOf(koniec, start)
  assert.notEqual(stop, -1, `nie znaleziono konca fragmentu od "${kotwica}"`)
  return z.slice(start, stop + koniec.length)
}

// eslint-disable-next-line no-new-func -- ekstrakcja funkcji z pliku workflowu tego repo, nie z inputu
const wf = new Function('BLOK_DLUGIE_KOMENDY', 'blokZwinieciaDoPoprawy', 'BLOK_STEMPLA', `${wytnij('function fixPrompt(', '\n}\n')}
  ${wytnij('function otwartePoReview(', '\n}\n')}
  ${wytnij('function pozycjeOperatora(', '\n}\n')}
  ${wytnij('function wierszDecyzji(', '\n}\n')}
  return { fixPrompt, otwartePoReview, pozycjeOperatora, wierszDecyzji }`)('', () => '', '')

const FINDING = { severity: 'P2', typ: 'E2E', plik: 'src/pages/oferty.tsx:12', opis: 'przegląd szerokości: `/oferty` przy 320 px — nachodzenie: „Zapisz” na „Usuń”; to samo przy 375 px' }

test('finding przegladu przechodzi po review do listy naprawy, a finding operatora o braku pomiaru nie', () => {
  const operator = { severity: 'P3', typ: 'OPERATOR', plik: '-', opis: 'Operator: przegląd szerokości nie zmierzył tras: /konto — x' }
  assert.deepEqual(wf.otwartePoReview([{ ...FINDING, zrodlo: 'e2e' }, operator]), [FINDING])
})

// eslint-disable-next-line no-new-func -- jw.
const rv = new Function(`${wytnij('const RANGA = ', '\n', review)}${wytnij('const zE2eTestera = ', '\n', review)}
  ${wytnij('function zbedneDuplikaty(', '\n}\n', review)}${wytnij('function rzadkaUtrataDanych(', '\n}\n', review)}
  return { zE2eTestera, zbedneDuplikaty }`)()

// Dedup laczyl usterke zmierzona w przegladarce z uwaga reviewera kodu, zostawal wpis reviewera, a sceptyk go obalal: zero findingow.
test('review: zmierzony finding testera nie ginie w dedupie semantycznym, a duplikat z lektury kodu odpada', () => {
  const zmierzony = { ...FINDING, _zrodlo: 'e2e' }
  const zKodu = (/** @type {string} */ severity) => ({ severity, typ: 'KOD', plik: 'src/pages/oferty.tsx:12', opis: 'przyciski bez zawijania', _zrodlo: 'architecture' })
  assert.deepEqual([...rv.zbedneDuplikaty([zKodu('P2'), zmierzony], [[0, 1]])], [0], 'rowna waga: zostaje zmierzony')
  assert.deepEqual([...rv.zbedneDuplikaty([zKodu('P1'), zmierzony], [[0, 1]])], [], 'wyzsza waga z kodu: zostaja oba')
  assert.deepEqual([...rv.zbedneDuplikaty([zmierzony, { ...zmierzony, opis: 'inny' }], [[0, 1]])], [], 'dwa findingi testera')
  assert.deepEqual([...rv.zbedneDuplikaty([{ ...zKodu('P2'), typ: 'DECYZJA' }, zmierzony], [[0, 1]])], [], 'pytanie do operatora zostaje')
  assert.deepEqual([...rv.zbedneDuplikaty([zKodu('P3'), zKodu('P2'), zKodu('P2')], [[0, 1, 2, 2, 7, -1], [1]])], [0, 2], 'bez testera: najwyzsza waga, pierwszy przy rownej')
  assert.match(review, /const doUsuniecia = zbedneDuplikaty\(dedup, grupy\.duplikaty\)\n/)
})

test('review: finding testera bez linii checkbox omija sceptykow i ma wlasny klucz dedupu', () => {
  assert.equal(rv.zE2eTestera({ ...FINDING, _zrodlo: 'e2e' }), true)
  assert.equal(rv.zE2eTestera({ ...FINDING, _zrodlo: 'architecture' }), false)
  assert.match(review, /const klucz = \(f\.typ === 'E2E' && f\._zrodlo === 'e2e'\) \? `\$\{f\.plik\}\|\$\{f\.opis\.toLowerCase\(\)\}`/, 'dwa trafienia w jednym pliku nie sklejaja sie po 60 znakach')
})

test('polecenie naprawy: blok dla prefiksu z wlasna sesja, brakiem powtorzenia, ukladem celowym i wczesniejsza decyzja', () => {
  for (const srodowisko of ['gotowe', 'martwe']) {
    const p = wf.fixPrompt('docs/active/x', 2, [FINDING], srodowisko).replace(/\s+/g, ' ')
    const blok = p.slice(p.indexOf('PRZEGLAD SZEROKOSCI (opis findingu zawiera "przegląd szerokości:")'), p.indexOf('ZAKAZ TEST-WEAKENINGU'))
    assert.ok(blok.length > 100 && blok.length < 3000)
    assert.match(blok, /Regul o linii zrodlowej \[E2E\], suffixach \(takze w KNOWN-ISSUES nizej\) i e2e\.mjs manual do niej nie stosujesz/)
    assert.match(blok, /pozycje w "Do poprawy" odznaczasz po poprawce, po zamknieciu wczesniejsza decyzja i po wpisaniu do nienaprawione\[\]/)
    assert.match(blok, /wlasna sesja przegladarki zalogowana kontem testowym srodowiska E2E/)
    assert.match(blok, /Zamykasz finding, gdy usterki nie ma w wyniku/)
    assert.match(blok, /\(trasa ta sama albo to wspolny naglowek lub stopka\)/)
    assert.match(blok, /z powodem w known-issues \("poprawione, niesprawdzone: <powod>"\)/)
    assert.match(blok, /Uklad wyglada na celowy [^:]*: kod zostaje/)
    assert.match(blok, /i nie liczysz go w nierozwiazaneP2\. Opisu nie skracasz/)
    assert.match(blok, /wg \.claude\/stack\/fix-e2e\.md, sekcja „Przegląd szerokości po poprawce”/)
    assert.match(blok, /Przegladu nie da sie powtorzyc .* finding liczysz w nierozwiazaneP2 z powodem/)
    assert.ok(blok.includes('"OPERATOR: <plik:linia> — <pelny opis findingu z prefiksem> — <dlaczego uklad wyglada na celowy>"'))
    assert.match(blok, /Ten sam rodzaj i te same teksty na roznych trasach albo szerokosciach to jedna pozycja ze wszystkimi trasami; inne teksty to osobna pozycja/)
    assert.match(blok, /sekcja "## Decyzje operatora" w docs\/active\/x\/known-issues\.md .* zamykasz finding bez zmiany kodu i bez nowego wiersza/)
    assert.ok(blok.indexOf('Decyzje operatora') < blok.indexOf('popraw uklad'), 'wczesniejsza decyzja przed zmiana ukladu')
  }
  const zPrzerwanego = { ...FINDING, opis: `[z przerwanego review tej fazy — potwierdz, czy nadal aktualny] ${FINDING.opis}` }
  assert.match(wf.fixPrompt('docs/active/x', 2, [zPrzerwanego], 'gotowe'), /PRZEGLAD SZEROKOSCI/)
  assert.doesNotMatch(wf.fixPrompt('docs/active/x', 2, [{ ...FINDING, opis: 'checkbox: x' }], 'gotowe'), /szeroko[sś]/i, 'bez takiego findingu (takze w wariancie bez przegladu) bloku nie ma')
})

test('prefiks rozpoznawany przez polecenie naprawy jest prefiksem, ktory daje skrypt przegladu', { skip: !existsSync(SKRYPT_OCENY) && 'wariant bez przegladu szerokosci' }, async () => {
  const { PREFIKS_FINDINGU } = await import(pathToFileURL(SKRYPT_OCENY).href)
  assert.ok(wytnij('const PREFIKS_PRZEGLADU = ', '\n').includes(`'${PREFIKS_FINDINGU}'`))
})

test('uklad celowy: pozycja naprawy staje sie wierszem decyzji z pelnym opisem, z ktorego sesja odbioru zapisze wyjatek', () => {
  const pozycja = `OPERATOR: ${FINDING.plik} — ${FINDING.opis} — przyciski segmentowe`
  assert.deepEqual(wf.pozycjeOperatora([pozycja, 'zwykla']), [pozycja])
  assert.equal(wf.wierszDecyzji(2, 'fix', pozycja), `- [DECYZJA · faza 2 · fix] ${FINDING.plik} — ${FINDING.opis} — przyciski segmentowe`)
})
