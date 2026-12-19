// Asercje stacku web dla plików ról, które nakładka stacku podmienia w całości: buildery i tester E2E (plan szablonu
// mobile z rdzenia, IU-1.6, D22). Kontrakt wspólny dla każdego stacku sprawdzają testy rdzenia
// `.claude/workflows/__tests__/szkielet-buildera.test.mjs` i `tester-e2e.test.mjs` — przechodzą też na wariancie Expo.
// Tu zostaje to, co należy do stacku web: runner testów w samosprawdzeniu buildera, skille web bez krzyku wersalikami
// oraz procedura narzędzia jazdy agent-browser w pliku testera (preflight, zrzuty z limitem, ścieżka `$Z`, czekanie
// na tekst). Asercje przeniesione z testów rdzenia bez zmian. Wariant Expo dostaje własny test w `stacks/expo/__tests__/`.
//
// Uruchomienie: node --test stacks/web/__tests__/role.test.mjs

import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { AGENCI, blokPolecen, wersaliki } from '../../../.claude/workflows/__tests__/agenci-pipeline.mjs'
import { PRZYCZYNY_SKIP } from '../../../.claude/scripts/e2e/ksiegowanie.mjs'
import { PREFIKS_FINDINGU } from '../../../.claude/scripts/e2e/szerokosci-ocena.mjs'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const BUILDERY = ['feature-builder-data', 'feature-builder-ui', 'feature-builder-fullstack', 'feature-builder-ui-figma',
  'feature-builder-fullstack-figma']
// Skille web przepisane wg PA-17 (jedna zasada = jedno zdanie z powodem); wspólne sprawdza szkielet-buildera.
const SKILLE_WEB_BEZ_WERSALIKOW = ['tailwind-react-guidelines', 'ux-ui-guidelines']
const tester = readFileSync(join(REPO, AGENCI, 'feature-tester-e2e.md'), 'utf8')

for (const builder of BUILDERY) {
  test(`samosprawdzenie buildera testami powiązanymi Vitest: ${builder}.md`, () => {
    assert.ok(blokPolecen(readFileSync(join(REPO, AGENCI, `${builder}.md`), 'utf8')).includes('vitest related --run'))
  })
}

for (const skill of SKILLE_WEB_BEZ_WERSALIKOW) {
  test(`skill bez krzyku wersalikami: ${skill}`, () => {
    assert.deepEqual(wersaliki(readFileSync(join(REPO, '.claude/skills', skill, 'SKILL.md'), 'utf8')), [])
  })
}

test('plik roli: preflight narzędzia jazdy i sprawdzenie HTTP serwera aplikacji', () => {
  assert.match(tester, /curl -sS/)
  assert.match(tester, /agent-browser doctor --offline --quick/)
})

test('plik roli: doctor agent-browser tylko w trybie przegladarka (bez przegladarki zostaja sprawdzenia HTTP)', () => {
  assert.match(tester, /W trybie `interaktywny` zacznij od preflightu: `agent-browser doctor --offline --quick`/)
  assert.match(tester, /W trybie `bez-interakcji`[^\n]*`curl -sS`/)
})

// P19 (vibersi etap 2, faza 6): zrzut wisial, tester obszedl go Playwrightem (971 s, 0,64 M). Regula: limit 30 s, bez obchodzenia.
// P20 A1 (vibersi etap 3, faza 4): jedno zawieszone `screenshot` dawalo SKIP harness calej fazie (6/6 [Manual]), a powtorka
// w sesji przeszla 14/14 — zawieszenie przejsciowe. Teraz: close + probny zrzut about:blank; wynik z asercji, nie ze zrzutu;
// jedno ponowienie scenariusza; drugie zawieszenie = SKIP tylko tego scenariusza; SKIP reszty fazy tylko przy padzie probnego.
test('tester: zrzut z limitem 30 s; przerwany = close + probny zrzut about:blank, jedno ponowienie, SKIP tylko scenariusza', () => {
  const regula = tester.slice(tester.indexOf('- Każdy zrzut robisz z limitem 30 s'), tester.indexOf('- Scenariusz, który milczy'))
  assert.match(regula, /Każdy zrzut robisz z limitem 30 s: `perl -e 'alarm 30; exec @ARGV' agent-browser screenshot <plik>`/)
  assert.match(regula, /PASS i FAIL dowodzą asercje ze snapshotu, `get text` i skryptów/)
  assert.match(regula, /`agent-browser close`[^\n]*próbny zrzut[^\n]*`agent-browser open about:blank`/)
  assert.match(regula, /Próbny zrzut przerwany: do końca scenariuszy fazy nie robisz zrzutów, a ten i kolejne scenariusze odgrywasz dalej na snapshotach i `get text`/)
  assert.match(regula, /SKIP z przyczyną `harness` i tym dowodem dostaje tylko scenariusz, którego asercji nie da się rozstrzygnąć/)
  assert.doesNotMatch(regula, /ten scenariusz i pozostałe scenariusze fazy dostają wpis SKIP/, 'pad probnego zrzutu nie konczy E2E fazy')
  assert.match(regula, /z ponownym seedem, gdy scenariusz go ma/)
  assert.match(regula, /Błąd limitu wysyłki maili albo SMS przy ponowieniu daje wpis SKIP z przyczyną `limit-zewnetrzny`/)
  assert.match(regula, /asercje scenariusza rozstrzygnięte przed zawieszeniem: wpis PASS albo FAIL z tych asercji/)
  assert.match(regula, /odegraj ten scenariusz jeszcze raz od początku w nowej sesji, jeden raz/)
  assert.match(regula, /„zrzut agent-browser > 30 s \(2×\)” tylko dla tego scenariusza; potem zamknij sesję \(`agent-browser close`\) i kolejne scenariusze fazy odgrywaj normalnie/)
  assert.match(regula, /Porównanie z makietą bez zrzutu ekranu idzie do człowieka/)
  assert.doesNotMatch(regula, /pozostałe scenariusze fazy dostają ten sam wpis bez kolejnych prób/, 'pierwsze zawieszenie nie moze konczyc E2E calej fazy')
  assert.match(regula, /Zrzutu nie obchodzisz innym narzędziem \(Playwright, własny skrypt\)/)
  assert.match(tester, /wpis PASS z przyczyną `nie-dotyczy` i dowodem \(asercja, ścieżka zrzutu albo „zrzut niedostępny”\)/)
  assert.match(tester, /`harness` \([^)]*zawieszony zrzut bez rozstrzygniętych asercji\)/)
  assert.equal(PRZYCZYNY_SKIP.harness, 'manual')
})

// HANDOFF 6a pkt 108: faza 3 — probny zrzut padl o 21:02 i 9 porownan z makieta poszlo do smoke'u, a w fazie 6 zrzuty
// dzialaly. Przed porownaniem z makieta tester ponawia probny zrzut raz; zapisany = zrzuty makiet normalnie.
test('tester: przed porownaniem z makieta po padzie probnego zrzutu — jedno ponowienie probnego; zapisany = zrzuty makiet', () => {
  const makiety = tester.slice(tester.indexOf('### Makiety'))
  const ponowienie = makiety.split('\n').find((l) => l.includes('ponów próbny zrzut')) ?? ''
  assert.match(ponowienie, /próbny zrzut przerwany wcześniej w tej fazie/)
  assert.match(ponowienie, /`agent-browser close`[^\n]*`agent-browser open about:blank`[^\n]*`perl -e 'alarm 30; exec @ARGV' agent-browser screenshot "\$Z\/visual-diff\/probny\.png"`/)
  assert.match(ponowienie, /jeden raz/)
  assert.match(ponowienie, /Zapisany: zrzuty ekranów makiet robisz według punktów niżej/)
  assert.match(ponowienie, /Przerwany: każdy ekran idzie do człowieka jak w trybie `bez-interakcji`/)
  assert.ok(makiety.indexOf('ponów próbny zrzut') < makiety.indexOf('zapisz zrzut jako'), 'ponowienie przed zrzutem makiety')
})

// Punkt 30 (dashboard E2): viewport i trasę tester ustawia tylko dla ekranów fazy wybranych regułą o polach Makiety.
test('tester (punkt 30): wymiary, viewport i trasa dla ekranów fazy, po regule wyboru z pól Makiety', () => {
  const makiety = tester.slice(tester.indexOf('### Makiety'))
  assert.match(makiety, /^- Dla każdego ekranu fazy odczytaj wymiary PNG \(`identify -format "%w %h" <png>`[^\n]*ustaw viewport na te wymiary i otwórz trasę ekranu wskazaną polem Pliki jednostki planu \(`src\/pages\/<trasa>\.tsx`\)/m)
  assert.ok(makiety.indexOf('Porównujesz tylko ekrany fazy') !== -1 && makiety.indexOf('Porównujesz tylko ekrany fazy') < makiety.indexOf('ustaw viewport na te wymiary'))
  assert.doesNotMatch(makiety, /Dla każdego ekranu odczytaj/, 'bez ograniczenia do fazy tester porownywal ekrany przyszlych faz')
})

// P22 A3: `cd <zadanie> && agent-browser screenshot x.png` zapisal x.png w korzeniu repo — demon agent-browser liczy sciezke
// wzgledna od swojego katalogu. Plik roli kaze zapisywac zrzut pod sciezka bezwzgledna w katalogu zadania.
test('plik roli: zrzut pod sciezka bezwzgledna w katalogu zadania ($Z od git rev-parse --show-toplevel), z powodem; dowod wzgledny', () => {
  assert.match(tester, /^- Zrzut zapisujesz w katalogu zadania pod ścieżką bezwzględną `\$Z` = `"\$\(git rev-parse --show-toplevel\)\/<folder>"`: scenariusz — `"\$Z\/<flow>\.png"`/m)
  assert.match(tester, /Demon agent-browser rozwiązuje ścieżkę względną od swojego katalogu startowego/)
  assert.match(tester, /W `dowod` wpisujesz ścieżkę względną od korzenia repo/)
  // Kazdy przyklad zrzutu w pliku roli idzie przez $Z — model kopiuje dosłowny przyklad.
  assert.doesNotMatch(tester, /screenshot <folder>\//)
  assert.doesNotMatch(tester, /zrzut jako `<folder>\//)
  assert.match(tester, /screenshot "\$Z\/visual-diff\/probny\.png"/)
  assert.match(tester, /zapisz zrzut jako `"\$Z\/visual-diff\/<ekran>-actual\.png"` \(`mkdir -p "\$Z\/visual-diff"`\)/)
})

// P27 (4b)+(4c) (vibersi etap 5): tester czytal toast po ~5 s (zniknal) i sprawdzal licznik po odswiezeniu przed koncem zapisu
// — dwa falszywe FAIL i stracone tury fixa. Czekanie na tekst od razu po akcji, FAIL dopiero po czekaniu.
test('plik roli: komunikat znikajacy = wait --text od razu po akcji; liczba/stan po zapisie = wait --text albo networkidle; FAIL po czekaniu', () => {
  const linia = tester.split('\n').find((l) => l.includes('Oczekiwany stan sprawdź')) ?? ''
  assert.match(linia, /[Kk]omunikat znikający \(toast, alert\) czytasz `agent-browser wait --text "<tekst>"` od razu po akcji/)
  assert.match(linia, /[Ll]iczbę albo stan po zapisie \(licznik, lista po odświeżeniu\) — `agent-browser wait --text "<wartość>"` albo `agent-browser wait --load networkidle`/)
  assert.match(linia, /FAIL dopiero po czekaniu/)
})

// Plan krotszego odbioru, IU-7: usterki szerokosci spoza makiet (320–1440 px) tester zglasza do naprawy w tej samej fazie.
const przeglad = tester.slice(tester.indexOf('### Przegląd szerokości'))

test('tester: przeglad szerokosci po scenariuszach, w trybie interaktywnym, wlasna sesja testera i osobno trasy dla niezalogowanych', () => {
  assert.ok(tester.includes('### Przegląd szerokości') && tester.indexOf('### Przegląd szerokości') > tester.indexOf('### Makiety'))
  assert.match(przeglad, /^- \(tryb `interaktywny`, doctor bez `fail`\) Po ostatnim scenariuszu i ostatnim ekranie makiety uruchom raz przegląd/m)
  assert.ok(przeglad.includes('`node .claude/scripts/e2e/szerokosci.mjs --trasy "<ścieżki po przecinku>" --url <E2E_URL> --sesja "$(agent-browser session)"`'))
  assert.match(przeglad, /także tych, których nie otworzyłeś albo które odegrał runner/)
  assert.match(przeglad, /gdy scenariusz Cię wylogował albo odegrał go runner, najpierw się zaloguj/)
  assert.match(przeglad, /Trasy dla niezalogowanych \(logowanie, rejestracja\) podajesz w osobnym wywołaniu bez `--sesja`/)
})

test('tester: trafienie przegladu to finding P2 E2E z prefiksem skryptu, plikiem komponentu i bez linii checkbox', () => {
  assert.ok(przeglad.includes(`finding P2 typ E2E z opisem przepisanym 1:1, w całości, z pola \`finding\` (zaczyna się od „${PREFIKS_FINDINGU}”)`))
  assert.match(przeglad, /Finding nie ma linii `checkbox:` i nie zmienia wyniku żadnego scenariusza/)
  assert.match(przeglad, /Pole `plik` takiego findingu to plik komponentu, który renderuje element/)
  assert.match(przeglad, /podajesz plik strony tej trasy/)
})

test('tester: brak pomiaru i przeglad, ktory sie nie odbyl, to finding operatora; faza bez tras nie dostaje zadnego', () => {
  assert.ok(przeglad.includes('„Operator: przegląd szerokości nie zmierzył tras: <trasa — powód; …>. Otwórz je w kilku szerokościach okna i sprawdź, czy nic się nie nakłada i strona nie przewija się w bok.”'))
  assert.ok(przeglad.includes('„Operator: przegląd szerokości nie odbył się w fazie <N> (<powód>). Otwórz <trasy ze scenariuszy fazy | trasy fazy> w kilku szerokościach okna i sprawdź, czy nic się nie nakłada i strona nie przewija się w bok.”'))
  assert.match(przeglad, /Dotyczy to także kodu 3/)
  assert.equal(przeglad.match(/jeden finding OPERATOR P3/g)?.length, 2)
  assert.match(przeglad, /Niepuste pole `uwaga` [^.]* dopisujesz na jego końcu, a bez niego zgłaszasz jako osobny finding OPERATOR P3/)
  assert.match(przeglad, /bo tryb jest `bez-interakcji` albo doctor zwrócił `fail`:/)
  assert.match(przeglad, /W porcjach zgłasza go porcja 1\. Faza, której scenariusze nie otwierają żadnej strony aplikacji i która nie ma ekranów makiet, nie dostaje żadnego findingu o przeglądzie\./)
})

test('slot naprawy web: przeglad po poprawce na trasach z findingu, we wlasnej zalogowanej sesji, i kiedy usterka jest zamknieta', () => {
  const slot = readFileSync(join(REPO, '.claude/stack/fix-e2e.md'), 'utf8')
  const sekcja = slot.slice(slot.indexOf('## Przegląd szerokości po poprawce')).replace(/\s+/g, ' ')
  assert.ok(sekcja.includes('`node .claude/scripts/e2e/szerokosci.mjs --trasy "<trasy z findingu po przecinku>" --url <E2E_URL> --sesja szerokosci-fix`'))
  assert.match(sekcja, /Trasa dla niezalogowanych: pomijasz ten krok i parametr `--sesja`/)
  assert.match(sekcja, /gdy w `trafienia` nie ma już usterki tego rodzaju z tymi elementami/)
  assert.match(sekcja, /Wpis w `nieZmierzono` to brak sprawdzenia, nie potwierdzenie/)
})

test('slot odbioru web: decyzja „Zostaw jak jest” przy przegladzie szerokosci zapisuje wyjatek w ksztalcie, ktory czyta skrypt', async () => {
  const slot = readFileSync(join(REPO, '.claude/skills/dev-smoke/references/stack.md'), 'utf8').replace(/\n {2}/g, ' ')
  const regula = slot.split('\n').find((l) => l.includes('szerokosciWyjatki')) ?? ''
  assert.ok(regula.includes(`„${PREFIKS_FINDINGU}”`))
  for (const zasada of [/z wiersza w `known-issues\.md`/, /`przewijanie` \(także „treść ucięta”\)/, /„i N innych” nie wpisujesz/, /teksty w cudzysłowach: z nawiasu „wystaje” albo „cały układ”, a bez nawiasu oba z opisu/, /Każda trasa z opisu dostaje osobny wpis/, /`"\*"` zamiast trasy wpisujesz tylko dla wspólnego nagłówka, menu i stopki/,
    /Człon z identyfikatorem to gwiazdka \(`\/oferty\/\*`\)/, /Znak `\\` z selektora zapisujesz podwójnie/]) assert.match(regula, zasada)
  const skill = readFileSync(join(REPO, '.claude/skills/dev-smoke/SKILL.md'), 'utf8')
  assert.ok(skill.slice(skill.indexOf('## 5. Koniec')).includes('`.claude/projekt.json` (wyjątki projektu)'), 'plik wyjatkow w commicie konczacym sesje')
  const wpis = JSON.parse(/`(\{ "trasa"[^`]+\})`/.exec(regula)?.[1] ?? 'null')
  const { zlozTrafienia } = await import('../../../.claude/scripts/e2e/szerokosci-ocena.mjs')
  const uklad = { rodzaj: wpis.rodzaj, px: 5, uciete: false, szerokosci: [320], elementy: wpis.elementy.map((/** @type {string} */ tekst) => ({ rola: 'button', tekst, selektor: 'button' })) }
  assert.deepEqual(zlozTrafienia([{ trasa: wpis.trasa, uklady: [uklad] }], [wpis]), { trafienia: [], pominieteWyjatki: 1 })
})
