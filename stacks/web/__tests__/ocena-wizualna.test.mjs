// Ocena punktów wizualnych przez agenta w sesji /dev-smoke, stack web (plan „krótszy odbiór — etap 1”, IU-2): rola
// `oceniacz-wizualny`, procedura w slocie `dev-smoke/references/stack.md`, zdanie slotu archiwizacji i skill /makieta. Wszystkie te
// pliki są tylko w wariancie web; kontrakt rdzenia sprawdzają `sloty-skilli.test.mjs` i `skill-dev-plan.test.mjs`.
//
// Uruchomienie: node --test stacks/web/__tests__/ocena-wizualna.test.mjs

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { DECYZJE_PUNKTOW, ROZMIAR_PROBY, WYNIKI_OCENY, parsujWerdykty } from '../../../.claude/scripts/makieta/werdykty.mjs'
import { tematZnacznika } from '../../../.claude/scripts/pr/po-archiwum.mjs'
import { MIN_KRYTYCZNYCH_DO_WYNIKU } from '../../../.claude/scripts/telemetria/raport-sekcje.mjs'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
/** @param {string} sciezka */
const czytaj = (sciezka) => readFileSync(join(REPO, sciezka), 'utf8')
/** @param {string} tekst zdania łamane w markdownie jako jedna linia */
const plaski = (tekst) => tekst.replace(/\n\s*/g, ' ')

const ROLA = czytaj('.claude/agents/oceniacz-wizualny.md')
const SLOT = czytaj('.claude/skills/dev-smoke/references/stack.md')
const PUNKTY = plaski(SLOT.slice(SLOT.indexOf('## Punkty wizualne')))

/** @param {string} tekst @param {string[]} czesci kolejne wystąpienia, każde za poprzednim */
function wKolejnosci(tekst, czesci) {
  let od = 0
  for (const c of czesci) {
    const i = tekst.indexOf(c, od)
    assert.ok(i !== -1, `brak albo zła kolejność: ${c}`)
    od = i + c.length
  }
}

/** @param {string} tekst @param {string[]} zdania całe zdania reguł: sam fragment przepuszcza dopisany wyjątek */
function zawiera(tekst, zdania) {
  for (const z of zdania) assert.ok(tekst.includes(z), z)
}

test('rola: reguła wyniku punktu, granice (git, pliki środowiska, dane) i wyniki ze skryptu', () => {
  assert.match(ROLA, /^tools: Read, Grep, Glob, Bash$/m)
  zawiera(ROLA, [
    '- Stan z nagłówka punktu oceniasz zawsze, a po nim każdy stan z pola `stany`.',
    '\n- `zgodne` — stan z nagłówka i każdy stan z pola `stany` ma dowód i zrzut, i żaden nie ma różnicy.\n',
    '\n- `niesprawdzone` — choć jednego stanu nie dało się wywołać albo potwierdzić. Pole `powod`',
    '- Stan potwierdzasz tekstem albo elementem odczytanym ze strony (`wait --text`, `get text`, `snapshot`), zanim zrobisz zrzut. Ten odczyt to dowód stanu. Sam zrzut nim nie jest',
    'odczytaj wartość ze strony zamiast oceniać ją okiem',
    'Strona logowania zamiast ekranu daje punktowi wynik `niesprawdzone` z powodem „wymaga zalogowania”',
    'Poleceń gita nie uruchamiasz, bo',
    '- Plików środowiska (`.env*`) nie czytasz, a treści pliku stanu przeglądarki nie wypisujesz: są w nim tokeny logowania. Hasła nie wpisujesz nigdzie.\n',
    '- Listy odbioru, kodu i danych nie zmieniasz. Akcji, która zapisuje albo kasuje dane, nie wykonujesz, bo',
  ])
  const wyniki = [...ROLA.slice(ROLA.indexOf('### Wynik')).matchAll(/^- `([a-z]+)` — /gm)].map((m) => m[1])
  assert.deepEqual(wyniki, [...WYNIKI_OCENY])
})

test('rola: przykład wyniku to poprawny JSON z polami, które sesja przekazuje skryptowi i tabeli grup', () => {
  const [wpis] = JSON.parse(/```json\n([^]*?)```/.exec(ROLA)?.[1] ?? 'null')
  assert.deepEqual(Object.keys(wpis), ['punkt', 'wynik', 'powod', 'stany', 'roznice'])
  assert.deepEqual(Object.keys(wpis.stany[0]), ['nazwa', 'dowodStanu', 'zrzut'])
  assert.deepEqual(Object.keys(wpis.roznice[0]), ['stan', 'element', 'opis', 'zmierzone', 'oczekiwane', 'plikKodu'])
  assert.deepEqual(parsujWerdykty(JSON.stringify([{ punkt: wpis.punkt, wynik: wpis.wynik }])).length, 1)
})

test('slot: procedura w kolejności z planu — logowanie, lista, ocena, zapis, grupy, naprawa, podsumowanie przed pytaniami, niesprawdzone, próba', () => {
  wKolejnosci(PUNKTY, ['1. **Logowanie.**', 'state save', '2. **Lista.**', '3. **Ocena.**', '`oceniacz-wizualny`, do 8 naraz', '4. **Zapis.** Zaraz po powrocie każdego wywołania',
    '5. **Grupy.**', '6. **Naprawa i decyzje.**',
    '„Punkty wizualne: <N> zgodnych, <M> niesprawdzonych, <K> z różnicami w <G> grupach. Naprawiłem sam <A> grup, do Twojej decyzji <B>.”',
    'Potem o każdą pozostałą grupę', '„Popraw”', '„Zostaw jak jest”', '„Odłóż”', '7. **Niesprawdzone.**', '8. **Ponowna ocena i próba kontrolna**', '`W --proba`', '--tylko-otwarte'])
  assert.ok(PUNKTY.includes('ocenia rola `oceniacz-wizualny`, a Ty grupujesz różnice, naprawiasz jednoznaczne i pytasz operatora o resztę.'))
  assert.doesNotMatch(SLOT, /przechodzi operator|zaproponuj `\/makieta`/)
  assert.match(plaski(SLOT.slice(0, SLOT.indexOf('## Punkty wizualne'))), /Zadanie z punktami wizualnymi: od początku sesji pracujesz w widocznym oknie `agent-browser --headed/)
})

test('slot: oba pytania do operatora dosłownie, z nagłówkiem „Wygląd” i odpowiedziami', () => {
  assert.match(PUNKTY, /z nagłówkiem „Wygląd”: „Nie udało się sprawdzić: <powód> \(<N> punktów\)\. Co z nimi robimy\?” z odpowiedziami „Obejrzę sam” \([^)]*\) i „Odłóż”/)
  assert.match(PUNKTY, /z nagłówkiem „Wygląd”: „Próba kontrolna: <N> punktów czeka w narzędziu makiet\. Przejdź je i po »Zakończ przegląd« odpowiedz\.” z odpowiedziami „Zrobione”, „Nie udało się” i „Odłóż”/)
})

test('slot: reguły zapisu, jednoznacznej grupy, ponowień i ponownej oceny całymi zdaniami', () => {
  zawiera(PUNKTY, [
    'najpierw cała odpowiedź roli do `<katalogStanu>/ocena/wynik-<numer>.json`, bo linia punktu nie przechowuje opisu różnic, potem `W`',
    'Grupa jest jednoznaczna, gdy wszystkie źródła mówiące o elemencie są zgodne (makieta i opis ekranu, katalog komponentów, plik decyzji zadania w `docs/decisions/`, sekcja `## Decyzje operatora` w `known-issues.md`, kluczowe decyzje planu) i poprawka mieści się w plikach zadania.',
    'Taką grupę naprawiasz sam: test, który bez poprawki pada, commit jawnymi ścieżkami `fix(<zadanie>): G<n> — <co poprawione> (ocena wizualna)` z akapitem `Sprawdzono: …` (sekcja 0 skilla) i ponowna ocena jej punktów tą samą rolą.',
    'dopisz w kolumnie „Propozycja” „poprawka <sha> nie wystarczyła” i popraw jeszcze raz; po drugiej nieudanej poprawce grupa idzie do operatora: wyczyść „Decyzję” i zapytaj.',
    '<numer> to kolejny wolny numer w `<katalogStanu>/ocena/`, także po wznowieniu i przy ponownej ocenie',
    'Odpowiedź wpisujesz do tabeli od razu, przed pracą nad nią',
    'O grupę już rozstrzygniętą („Zostaw”, „Odłóż”) nie pytasz drugi raz.',
    'Ponów ocenę raz (`ileRazyNiesprawdzone` równe 1).',
    'gdy zmieniony plik jest komponentem używanym na więcej niż trzech trasach, oceń ponownie wszystkie takie punkty.',
    'dopisz „Ponowna ocena na commicie <sha>”, gdzie sha to HEAD sprzed startu ról, i rozstrzygnij różnice jak w krokach 5–7. Powtarzasz, aż od ostatniej takiej linii nie zmieni się żaden plik ekranu, najwyżej trzy tury.',
    'Dopiero wtedy losujesz próbę.',
    'Punkt próby z błędem albo odstępstwem to pominięcie roli: różnica dostaje wiersz w tabeli grup',
    'a pozostałe zgodne punkty tej rodziny ekranu wracają do operatora (`W --proba --punkty <id,…>`)',
    'W tabeli jest każda grupa, także naprawiona przez Ciebie i zatwierdzona jako odstępstwo.',
  ])
})

test('pomiar pominięć: tylko na polecenie operatora, kroki w kolejności, polecenia i progi ze skryptów', () => {
  const pomiar = plaski(czytaj('.claude/skills/makieta/references/pomiar.md'))
  wKolejnosci(pomiar, ['tylko na polecenie operatora („zmierz pominięcia”), po próbie kontrolnej i po commicie listy odbioru',
    'Najwyżej cztery rodziny ekranu', '`U podloz --zadanie <zadanie> --pliki', 'w oknie sesji ustawionym na rozmiar ocenianego punktu', '`scrollWidth` większe od `clientWidth`',
    '<katalogStanu>/ocena-2/<numer>', 'O pomiarze w poleceniu nie wspominasz.', 'Werdyktów z tego przebiegu nie zapisujesz do listy odbioru.',
    'Usterka jest wykryta, gdy rola zgłosiła różnicę na tym samym elemencie i tego samego rodzaju.', '`U wynik --klucz <klucz> --wykryte <numery> --niepotwierdzone <numery>`', '`U cofnij --klucz <klucz>`',
    '„krytyczne 5/5, drobne 3/5”', 'pomiar nie rozstrzyga'])
  assert.equal(MIN_KRYTYCZNYCH_DO_WYNIKU, 3, 'opis mówi „mniej niż trzy krytyczne”')
  assert.ok(pomiar.includes('Mniej niż trzy krytyczne nie dadzą wyniku'))
  const skrypt = czytaj('.claude/scripts/makieta/usterki.mjs')
  for (const [, p, flagi] of pomiar.matchAll(/`U ([a-z]+)([^`]*)`/g)) {
    assert.ok(skrypt.includes(`nazwa === '${p}'`), p)
    for (const [f] of flagi.matchAll(/--[a-z]+/g)) assert.ok(skrypt.includes(`${f.slice(2)}: { type:`), f)
  }
})

test('slot: przypomnienie o pomiarze i odesłanie, bez opisu podkładania — slot czyta też rola oceniająca', () => {
  assert.ok(PUNKTY.includes('gdy `node .claude/scripts/makieta/usterki.mjs stan` zwraca `rozstrzygajace: 0`, dopisz „Ten projekt nie ma jeszcze pomiaru pominięć oceny wyglądu. Napisz „zmierz pominięcia”, jeśli chcesz go teraz zrobić (ok. 10 minut).” Na to polecenie operatora przeczytaj `.claude/skills/makieta/references/pomiar.md`'))
  for (const tekst of [SLOT, ROLA]) assert.doesNotMatch(tekst, /podloz|podkłada|celowo|ocena-2/)
})

test('slot: tabela wznowienia w kolejności dopasowania, potem tabela grup i próba po odhaczeniu wszystkich punktów', () => {
  const wznowienie = plaski(SLOT.slice(SLOT.indexOf('### Wznowienie'), SLOT.indexOf('### Stany ekranu')))
  wKolejnosci(wznowienie, ['także gdy wszystkie punkty są `[x]`', 'Punkt ze statusem `zgodny` albo `odstepstwo` jest skończony.', '| `status: blad` | czeka na Ciebie', '| `status: poprawione` (zawsze) albo `status: otwarty` z `biezaca: false` i niepustym `proba` | czeka na operatora: krok 8 |',
    '| `ocena: null` | oceń |', '| `niesprawdzone` | wpisane pod tabelą jako „Obejrzy operator” — czeka na operatora: krok 8; poza tym `ileRazyNiesprawdzone` równe 1 — ponów, od 2 — pytanie z kroku 7 |', '| `roznica` bez grupy | opis różnic weź z `<katalogStanu>/ocena/wynik-*.json`', '| `roznica` z grupą bez decyzji w tabeli | nie oceniaj ponownie',
    '| `roznica` z grupą „zostaw (odstępstwo)” albo „odłożone do …” | bez pytania:', '| `roznica` z grupą „popraw” bez sha | zrób poprawkę, bez pytania', '| `roznica` z grupą „popraw: <sha>”',
    'Potem przejdź tabelę grup: wiersz z pustą „Decyzją” dokończ krokiem 6', '`proba.punkty: 0` i `zgodne` większe od zera albo są otwarte punkty „Obejrzy operator”, krok 8 jest jeszcze przed Tobą.'])
})

test('slot: tabela grup z nagłówkami i wartościami decyzji z planu, stany ekranu', () => {
  assert.ok(SLOT.includes('| Nr | Co | Gdzie (punkty) | Przyczyna w kodzie | Źródła | Propozycja | Decyzja |'))
  for (const d of ['„poprawione przez agenta <sha>”', '„popraw: <sha>”', '„zostaw (odstępstwo)”', '„odłożone do <etykieta>”']) assert.ok(PUNKTY.includes(d), d)
  const stany = SLOT.slice(SLOT.indexOf('### Stany ekranu'))
  for (const s of ['--abort', "new Response('<treść>', { status: <kod>", 'new Promise(() => {})', '--state <plik> --init-script <plik JS> open <adres>', 'set offline on', 'set media dark', 'set viewport', '--state <plik>', 'wait --text']) assert.ok(stany.includes(s), s)
  assert.doesNotMatch(stany, /addinitscript/, 'agent-browser 0.31.1 nie zna tego polecenia, choć opisuje je jego dokumentacja')
  assert.match(ROLA, /`\.claude\/skills\/dev-smoke\/references\/stack\.md`, podsekcja „Stany ekranu”/)
})

test('slot i skill /makieta: polecenia werdykty mają flagi, które przyjmuje skrypt', () => {
  const makieta = plaski(czytaj('.claude/skills/makieta/SKILL.md'))
  const uzycie = spawnSync(process.execPath, [join(REPO, '.claude/scripts/makieta/makieta.mjs'), 'nieznane'], { encoding: 'utf8' }).stderr
  const flagi = new Set([...`${PUNKTY} ${makieta} ${ROLA}`.matchAll(/(?:`W |werdykty )([^`]*)`/g)].flatMap((m) => [...m[1].matchAll(/--[a-z-]+/g)].map((f) => f[0])))
  assert.ok(flagi.size >= 7, [...flagi].join(' '))
  for (const f of flagi) assert.ok(uzycie.includes(f), `${f} spoza użycia skryptu`)
  const decyzje = [...`${PUNKTY} ${makieta}`.matchAll(/--decyzja ([a-z|]+)/g)].flatMap((m) => m[1].split('|'))
  assert.deepEqual(new Set(decyzje), new Set(DECYZJE_PUNKTOW))
  const polecenia = [...`${PUNKTY} ${makieta}`.matchAll(/`[^`]*--decyzja [^`]*`/g)].map((m) => m[0])
  assert.ok(polecenia.length >= 6)
  for (const p of polecenia) assert.match(p, /--kto (?:operator|…)|--decyzja …`/, `${p}: podpis decyzji jest obowiązkowy`)
})

test('slot archiwizacji: zdanie przed punktami wizualnymi z rozmiarem próby ze skryptu', () => {
  assert.ok(plaski(czytaj('.claude/skills/dev-docs-complete/references/stack.md')).includes(
    `„Punkty wizualne ocenia agent w sesji /dev-smoke: dostaniesz grupy różnic do decyzji i próbę kontrolną do ${ROZMIAR_PROBY} punktów.”`))
})

test('skill /makieta: trzy zastosowania, wspólna tabela grup, wyjątek dla polecenia werdykty; opis nie każe startować przy każdej liście z makietami', () => {
  const makieta = czytaj('.claude/skills/makieta/SKILL.md')
  const opis = /^description: (.*)$/m.exec(makieta)?.[1] ?? ''
  assert.match(opis, /procedura punktów wizualnych w \/dev-smoke doszła do próby kontrolnej\. Sama lista punktów z makietami nie wystarcza: najpierw ocenia je agent\."$/)
  assert.doesNotMatch(opis, /smoke ma punkty/)
  const tekst = plaski(makieta)
  assert.match(tekst, /próby kontrolnej .*punktów, których agent nie umiał sprawdzić.*przeglądu na życzenie\. Nie proponujesz go, zanim agent oceni punkty\./)
  assert.match(tekst, /Gdy dokument ma już tabelę grup z oceny agenta, nie zakładasz drugiej: zgłoszenie to nowy wiersz tabeli grup z kolejnym numerem `G<n>`, a w kolumnie „Źródła” stoi zgłoszenie operatora i ścieżka jego zrzutu\./)
  assert.match(tekst, /zmieniają je decyzje w narzędziu, `poprawione` i polecenie `werdykty`/)
  assert.ok(tekst.includes('Pokaż operatorowi wiersze z pustą kolumną „Decyzja” i zbierz decyzję dla każdego z nich'), 'rozstrzygnięte grupy nie wracają w pytaniu')
})

test('/dev-smoke: druga runda krótkiego review używa tematu znacznika, który rozpoznaje /dev-pr', () => {
  const skill = plaski(czytaj('.claude/skills/dev-smoke/SKILL.md'))
  assert.match(skill, /\*\*Druga runda\.\*\* .*drugi pusty commit-znacznik o tym samym temacie/)
  assert.ok(skill.includes(tematZnacznika('<zadanie>')))
})
