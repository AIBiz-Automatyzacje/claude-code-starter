# dev-smoke — fragmenty stacku web (React + Vite + Tailwind)

Slot stackowy skilla (rejestr: `stacks/sloty.json`). Czym sesja smoke'u klika i jak przechodzi punkty wizualne; przebieg
sesji, decyzje i wyjątki dla człowieka są w SKILL.md.

## Narzędzie sesji

- Aplikację uruchamiasz wg sekcji „0. Przygotowanie” smoke'u (dev server, adres z tej sekcji).
- Przeglądarka: wbudowana w sesję (narzędzia przeglądarki aplikacji Claude, gdy są w sesji). Operator widzi ją obok rozmowy
  i może przejąć klikanie.
- Bez przeglądarki wbudowanej: `agent-browser --headed` (okno widoczne dla operatora; skill `agent-browser`). Bez `--headed`
  operator nie widzi, co klikasz, a pozycje z logowaniem hasłem musi wykonać w tym samym oknie.
- Zadanie z punktami wizualnymi: od początku sesji pracujesz w widocznym oknie `agent-browser --headed --session odbior-<konto>`,
  nie w przeglądarce wbudowanej. Operator loguje się w nim raz na konto, a zapisane logowanie dostają role oceniające ekrany;
  z przeglądarki wbudowanej nie da się go zapisać.
- Logowanie hasłem robi operator w tym samym oknie przeglądarki; potem Ty klikasz dalej.
- Odczyt strony: tekst i drzewo dostępności przed zrzutem ekranu; zrzut tylko jako dowód usterki.
- Decyzja „Zostaw jak jest” przy wierszu z „przegląd szerokości:” dopisuje wpis do listy `szerokosciWyjatki` w `.claude/projekt.json`,
  żeby ta sama usterka nie wracała w kolejnych zadaniach: `{ "trasa": "/oferty", "rodzaj": "nachodzenie", "elementy": ["Zapisz", "Usuń"] }`.
  Trasę i teksty bierzesz z wiersza w `known-issues.md`, bo lista odbioru może go skracać. Rodzaj to `przewijanie` (także „treść
  ucięta”), `nachodzenie` albo `odstęp`. Elementy to teksty w cudzysłowach: z nawiasu „wystaje” albo „cały układ”, a bez nawiasu
  oba z opisu; liczby „i N innych” nie wpisujesz. Każda trasa z opisu dostaje osobny wpis; `"*"` zamiast trasy wpisujesz tylko dla
  wspólnego nagłówka, menu i stopki, bo taki wyjątek ucisza tę parę na każdym ekranie. Człon z identyfikatorem to gwiazdka
  (`/oferty/*`). Znak `\` z selektora zapisujesz podwójnie i po zapisie sprawdzasz plik (`JSON.parse`), bo błąd w nim wyłącza
  wszystkie ustawienia projektu. Usterka opisana bez tekstów w cudzysłowach wyjątku nie dostanie: powiedz operatorowi, że wróci.

## Punkty wizualne

Pozycje obok `visual-diff/<ekran>-figma.png` ocenia rola `oceniacz-wizualny`, a Ty grupujesz różnice, naprawiasz jednoznaczne
i pytasz operatora o resztę. Wynik oceny stoi w linii punktu i zapisuje go tylko polecenie `werdykty`:
`W` = `node .claude/scripts/makieta/makieta.mjs werdykty --smoke <plik smoke'u>`. Linii tych punktów nie edytujesz ręcznie,
bo skrypt rozpoznaje stan po dokładnej adnotacji. `pominiete` w wyniku to punkty, których zapis nie dotyczy, z powodem. Kod 1:
`konflikty` z `linia-zmieniona` — powtórz polecenie, inny powód — popraw identyfikator albo powtórzoną linię; `blad` o braku
otwartych punktów grupy — decyzję zapisujesz tylko w tabeli grup.

1. **Logowanie.** Operator loguje się w oknie sesji raz na każde konto, którego potrzebują punkty (pole `wejscie` z kroku 2).
   Przy wznowieniu najpierw sprawdź, czy okno działa i jest zalogowane. Stan zapisujesz do katalogu z pola `katalogStanu`
   (poza repo): `agent-browser --session odbior-<konto> state save "<katalogStanu>/logowanie-<konto>.json"`. Zapis powtarzasz
   przed każdą turą ról, bo logowanie w pliku wygasa, a w otwartym oknie odświeża się samo.
2. **Lista.** `W --lista` podaje punkty z opisem i ostatnią oceną. Wynik zapisz do pliku w `katalogStanu` i wybieraj z niego pola:
   przy stu punktach ma ok. 90 KB. Przed pierwszą oceną załóż dokument ustaleń (niżej) z linią „Pierwsza ocena na commicie <sha>”.
3. **Ocena.** Rodzina ekranu to punkty o tej samej `trasa` (bez trasy: o tej samej nazwie ekranu). Na rodzinę jedno wywołanie
   narzędzia `Agent` typu `oceniacz-wizualny`, do 8 naraz, bez parametru `name` (koszt nazwanego wywołania wypada z pomiaru). Rodzinę dzielisz na osobne wywołania według konta z pola `wejscie`
   (rola dostaje jeden plik logowania; ekrany dla niezalogowanych — „bez logowania”) i co 8 punktów, bo każdy stan to dwa obrazy
   w kontekście roli. Polecenie: „Oceń punkty wizualne jednej rodziny ekranu. Lista odbioru: <plik>. Punkty: <id> (opis ekranu:
   <spec>), … Adres aplikacji: <adres>. Katalog zrzutów: <katalogStanu>/ocena/<numer>. Plik stanu przeglądarki: <plik albo „bez
   logowania”>. Sesja przeglądarki: ocena-<numer>.” <numer> to kolejny wolny numer w `<katalogStanu>/ocena/`, także po wznowieniu
   i przy ponownej ocenie: powtórzony nadpisałby opisy różnic. Zrzutów roli nie otwierasz: jeden obraz w kontekście kosztuje
   ok. 2,5 tys. tokenów w każdej kolejnej turze.
4. **Zapis.** Zaraz po powrocie każdego wywołania, zanim przejdziesz dalej: najpierw cała odpowiedź roli do
   `<katalogStanu>/ocena/wynik-<numer>.json`, bo linia punktu nie przechowuje opisu różnic, potem `W` z tablicą JSON na wejściu
   standardowym, np. `[{"punkt":"p-0a1b2c3d","wynik":"zgodne"},{"punkt":"p-1b2c3d4e","wynik":"niesprawdzone","notatka":"<powod z roli>"}]`.
   Różnicę zapisujesz na razie bez grupy. Ten sam powód niesprawdzenia z różnych wywołań zapisujesz jednym brzmieniem. Punkt,
   dla którego rola nie oddała wyniku, to `niesprawdzone` z powodem „brak wyniku roli”.
5. **Grupy.** Zbierz różnice ze wszystkich wywołań i połącz je według przyczyny w kodzie (jeden komponent, jeden token), nie
   według ekranu. Każda grupa ma wiersz w tabeli grup. Numery dopisz do punktów tym samym poleceniem, z polem `grupa`; punkt
   z różnicami w kilku grupach podajesz kilka razy w tej samej tablicy, bo jedna tablica to komplet jego grup (pole `odciete`
   wyniku wymienia wcześniejsze grupy, które zapis zastąpił). Punkt `niesprawdzone` z różnicami w innych stanach też ma je
   w tabeli, ale w linii zostaje `niesprawdzone`: decyzja o grupie nie może zamknąć stanu, którego nikt nie widział. Zrzuty
   punktów z różnicą skopiuj do `docs/completed/<zadanie>/visual-diff/ocena/`; pozostałe zrzuty zostają poza repo.
6. **Naprawa i decyzje.** Grupa jest jednoznaczna, gdy wszystkie źródła mówiące o elemencie są zgodne (makieta i opis ekranu,
   katalog komponentów, plik decyzji zadania w `docs/decisions/`, sekcja `## Decyzje operatora` w `known-issues.md`, kluczowe
   decyzje planu) i poprawka mieści się w plikach zadania. Taką grupę naprawiasz sam: test, który bez poprawki pada, commit
   jawnymi ścieżkami `fix(<zadanie>): G<n> — <co poprawione> (ocena wizualna)` z akapitem `Sprawdzono: …` (sekcja 0 skilla) i ponowna ocena jej punktów tą samą rolą. Gdy
   ponowna ocena zgłasza tę samą różnicę, dopisz w kolumnie „Propozycja” „poprawka <sha> nie wystarczyła” i popraw jeszcze raz;
   po drugiej nieudanej poprawce grupa idzie do operatora: wyczyść „Decyzję” i zapytaj.
   Po samodzielnych naprawach powiedz operatorowi raz: „Punkty wizualne: <N> zgodnych, <M> niesprawdzonych, <K> z różnicami
   w <G> grupach. Naprawiłem sam <A> grup, do Twojej decyzji <B>.” (<N> i <M> z `W --podsumowanie`, <K> i <G> z tabeli grup,
   razem z naprawionymi). Potem o każdą pozostałą grupę (źródła sprzeczne, brak źródła, poprawka poza plikami zadania) pytasz
   osobno, z nagłówkiem „Wygląd” i wyjściami jak w sekcji 1 skilla. Odpowiedź wpisujesz do tabeli od razu, przed pracą nad nią:
   - „Popraw” — w tabeli „popraw”, potem poprawka, commit i ponowna ocena jak wyżej, na końcu sha w tabeli;
   - „Zostaw jak jest” — linia w pliku decyzji zadania jak w sekcji 1, z numerem `G<n>`, potem `W --grupa G<n> --decyzja zostaw --kto operator`;
   - „Odłóż” — pozycja `G<n>` w `docs/operator/odlozone.md`, potem `W --grupa G<n> --decyzja odloz --kto operator --etykieta <etap>`.

   **Podpis.** `--kto operator` tylko wtedy, gdy operator sam wybrał odpowiedź o tej grupie. Grupę, którą rozstrzygnąłeś sam, bo operator
   kazał Ci zdecydować („zrób, jak uważasz”), zapisujesz z `--kto agent`, a w tabeli i w pliku decyzji piszesz „decyzja agenta” z powodem.
   Bez takiego polecenia operatora sam niczego nie zatwierdzasz ani nie odkładasz: pytasz. Decyzję agenta operator może zmienić tym samym poleceniem
   z `--kto operator` (przy odłożonej dodaj `--grupa G<n>`), a nowa ocena punktu ją zastępuje. Przed krokiem 8 pokaż operatorowi liczbę
   z pola `decyzjeAgenta` (`W --podsumowanie`) i listę tych grup z tabeli jednym pytaniem: „Zatwierdzam wszystkie” (te same grupy jeszcze raz
   z `--kto operator`: `W --punkty <id,…> --decyzja …`; odłożone zachowują wtedy swój etap) albo numery do zmiany przez „Other”.

   Punkt z pola `czekaja` ma jeszcze inną grupę bez decyzji i zamknie go decyzja o niej. O grupę już rozstrzygniętą („Zostaw”,
   „Odłóż”) nie pytasz drugi raz. Gdy ponowna ocena punktu zgłosi tylko ją albo zwróci `zgodne`, zapisz `roznica` z jej numerem
   i od razu zamknij punkt tą samą decyzją (`W --punkty <id> --decyzja … --kto …`, podpis jak w tabeli): zapisany jako zgodny trafiłby do próby i liczył się
   jako pominięcie.
7. **Niesprawdzone.** Ponów ocenę raz (`ileRazyNiesprawdzone` równe 1). Przy powodzie „wymaga zalogowania” najpierw zapisz stan
   z okna jeszcze raz, a gdy okno też się wylogowało, poproś operatora o zalogowanie. O punkty, które zostały, pytasz raz na
   powód, z nagłówkiem „Wygląd”: „Nie udało się sprawdzić: <powód> (<N> punktów). Co z nimi robimy?” z odpowiedziami „Obejrzę sam”
   (punkty zostają otwarte i operator ocenia je w narzędziu makiet razem z próbą; pod tabelą grup dopisz „Obejrzy operator: <id>
   — <powód>”) i „Odłóż” (`W --punkty <id,…> --decyzja odloz --kto operator --etykieta <etap>` i pozycja w `docs/operator/odlozone.md`).
8. **Ponowna ocena i próba kontrolna** — po reszcie listy i po drugiej rundzie krótkiego review (sekcja 2 skilla):
   - Pliki zmienione od ostatniej oceny: `git diff --name-only <sha>..HEAD`, sha z ostatniej linii „… ocena na commicie”
     w dokumencie ustaleń. Punkty zgodne według agenta na trasach, które z nich korzystają, oceń jeszcze raz; gdy zmieniony plik
     jest komponentem używanym na więcej niż trzech trasach, oceń ponownie wszystkie takie punkty. Zaraz po zapisie
     wyników (krok 4) dopisz „Ponowna ocena na commicie <sha>”, gdzie sha to HEAD sprzed startu ról, i rozstrzygnij różnice jak
     w krokach 5–7. Powtarzasz, aż od ostatniej takiej linii nie zmieni się żaden plik ekranu, najwyżej trzy tury. Punkty na
     trasach zmienionych po trzeciej turze zapisz jako `niesprawdzone` z powodem „ekran zmieniony po ocenie” i dopisz pod tabelą
     jako „Obejrzy operator”. Dopiero wtedy losujesz próbę.
   - `W --proba` losuje punkty uznane przez rolę za zgodne (do 18) i otwiera je dla operatora. Uruchom narzędzie makiet według
     skilla `/makieta`, z opcją `--tylko-otwarte`; `punkty: 0` w wyniku startu znaczy, że nie ma czego pokazać: pomijasz pytanie.
     Wypisz operatorowi punkty, których stan trzeba wywołać (błąd, pusta lista, konto), i powiedz, że przy takim punkcie ma
     wpisać w „Other” jego nazwę, a Ty przygotujesz ekran; bez tego zobaczy zwykły ekran obok makiety błędu i zgłosi różnicę,
     której nie ma. Po przygotowaniu zadajesz to samo pytanie jeszcze raz.
   - Pytanie, z nagłówkiem „Wygląd”: „Próba kontrolna: <N> punktów czeka w narzędziu makiet. Przejdź je i po »Zakończ przegląd«
     odpowiedz.” z odpowiedziami „Zrobione”, „Nie udało się” i „Odłóż” (<N> = pole `punkty` z wyniku startu).
   - „Zrobione”: przeczytaj `W --podsumowanie`. `wProbie` większe od zera: podaj liczbę i zapytaj jeszcze raz. Punkt próby
     z błędem albo odstępstwem to pominięcie roli: różnica dostaje wiersz w tabeli grup (zgłoszenia prowadzi skill `/makieta`,
     sekcja „Koniec przeglądu”), a pozostałe zgodne punkty tej rodziny ekranu wracają do operatora (`W --proba --punkty <id,…>`)
     z tym samym pytaniem. Po poprawkach z próby wróć do pierwszego punktu tego kroku; nowej próby nie losujesz. Wynik
     próby podaj operatorowi jako alarm, nie dowód jakości: ile punktów potwierdził, ile rola przepuściła.
   - „Nie udało się” albo „Odłóż”: punkty próby zostają otwarte; kończysz sesję jak zwykle (sekcja 5 skilla), ze zdaniem, że
     próba jest niedokończona i następne `/dev-smoke` do niej wróci.

Przed `/clear` i na koniec sesji zatrzymaj narzędzie: `node .claude/scripts/makieta/makieta.mjs stop`, zamknij okna
(`agent-browser --session odbior-<konto> close`) i usuń zapisane logowania: `rm -f "<katalogStanu>"/logowanie-*.json` (są w nich
tokeny).

### Tabela grup

Dokument `docs/operator/<data>-<zadanie>-makiety-ustalenia.md` (data i zadanie z nazwy smoke'u):

```markdown
| Nr | Co | Gdzie (punkty) | Przyczyna w kodzie | Źródła | Propozycja | Decyzja |
|---|---|---|---|---|---|---|
```

W tabeli jest każda grupa, także naprawiona przez Ciebie i zatwierdzona jako odstępstwo. Kolumna „Decyzja”: „poprawione przez
agenta <sha>”, „popraw: <sha>” (samo „popraw” = operator zdecydował, poprawki jeszcze nie ma), „zostaw (odstępstwo)” albo
„odłożone do <etykieta>”, a przy dwóch ostatnich dopisek „, decyzja agenta: <powód>”, gdy operator nie wybierał sam; pusta = czeka na operatora.

Podsumowanie odbioru, w którym rola oceniała punkty (sekcja 5 skilla): gdy `node .claude/scripts/makieta/usterki.mjs stan` zwraca
`rozstrzygajace: 0`, dopisz „Ten projekt nie ma jeszcze pomiaru pominięć oceny wyglądu. Napisz „zmierz pominięcia”, jeśli chcesz go
teraz zrobić (ok. 10 minut).” Na to polecenie operatora przeczytaj `.claude/skills/makieta/references/pomiar.md` i idź według niego.

### Wznowienie

Stan czytasz z `W --lista` i z tabeli grup, także gdy wszystkie punkty są `[x]`. Punkt ze statusem `zgodny` albo `odstepstwo` jest
skończony. Dla pozostałych pierwszy pasujący wiersz:

| Punkt | Co robisz |
|---|---|
| `status: blad` | czeka na Ciebie: skill `/makieta`, sekcja „Koniec przeglądu” |
| `status: poprawione` (zawsze) albo `status: otwarty` z `biezaca: false` i niepustym `proba` | czeka na operatora: krok 8 |
| `ocena: null` | oceń |
| `niesprawdzone` | wpisane pod tabelą jako „Obejrzy operator” — czeka na operatora: krok 8; poza tym `ileRazyNiesprawdzone` równe 1 — ponów, od 2 — pytanie z kroku 7 |
| `roznica` bez grupy | opis różnic weź z `<katalogStanu>/ocena/wynik-*.json` (punkt w kilku plikach: najnowszy) i dokończ krok 5; nie ma pliku albo punktu w pliku — oceń ponownie |
| `roznica` z grupą bez decyzji w tabeli | nie oceniaj ponownie, dokończ krok 6 |
| `roznica` z grupą „zostaw (odstępstwo)” albo „odłożone do …” | bez pytania: brakujący wpis w pliku decyzji albo w `odlozone.md`, potem `W --punkty <id> --grupa G<n> --decyzja … --kto …` (podpis z tabeli) |
| `roznica` z grupą „popraw” bez sha | zrób poprawkę, bez pytania (najpierw `git log --oneline --grep "G<n> —"`: jest commit — wpisz jego sha i oceń) |
| `roznica` z grupą „popraw: <sha>” albo „poprawione przez agenta <sha>” | oceń po poprawce; gdy `wynik-*.json` z tym punktem jest nowszy niż commit — dalej według liczby dopisków „nie wystarczyła” (krok 6) |

Potem przejdź tabelę grup: wiersz z pustą „Decyzją” dokończ krokiem 6, a „popraw” bez sha popraw bez pytania, także gdy żadna
linia punktu nie ma numeru tej grupy. Gdy nic z tego nie zostawia pracy, a `W --podsumowanie` ma `proba.punkty: 0` i `zgodne`
większe od zera albo są otwarte punkty „Obejrzy operator”, krok 8 jest jeszcze przed Tobą.

### Stany ekranu

Przepisy `agent-browser` (w roli każde wywołanie z `--session <nazwa>`):

| Stan | Jak wywołać |
|---|---|
| Błąd wczytania | `network route "**/<ścieżka zapytania>*" --abort`, potem `open <adres>`; po ocenie `network unroute` |
| Pusta lista, odpowiedź 403, 429, 503 | skrypt startowy z podmianą `Promise.resolve(new Response('<treść>', { status: <kod>, headers: { 'content-type': 'application/json' } }))`; pusta lista to treść `[]` i kod 200 |
| Ładowanie | skrypt startowy z podmianą `new Promise(() => {})` |
| Brak sieci | po wczytaniu ekranu `set offline on`, potem akcja na stronie; na końcu `set offline off` |
| Motyw ciemny | `set media dark`, powrót `set media light` |
| Inne okno | `set viewport <szerokość> <wysokość>` |
| Zalogowany | `--state <plik> open <adres>` przy pierwszym otwarciu sesji |

Skrypt startowy to plik JS w katalogu zrzutów:
`{ const f = window.fetch; window.fetch = (...a) => String(a[0]?.url ?? a[0]).includes('<ścieżka zapytania>') ? <podmiana> : f(...a) }`.
Otwierasz go w osobnej sesji, razem z logowaniem, i po zrzucie ją zamykasz, bo działa do jej końca:
`--session <nazwa>-<stan> --state <plik> --init-script <plik JS> open <adres>`. `network route … --body` się do tego nie nadaje: przy
API pod innym adresem (Supabase) przeglądarka odrzuca podmienioną odpowiedź i widać ekran błędu. `--state` uruchamia przeglądarkę
od nowa i kasuje podmiany, więc `network route` ustawiasz po pierwszym otwarciu.

Ścieżkę zapytania znajdziesz przez `network requests --filter "<fragment>"` po zwykłym otwarciu ekranu. Stan potwierdza tekst:
`wait --text "<tekst stanu>"` i `get text <selektor>`. Stan, którego żaden przepis nie wywołuje, jest niesprawdzony.
