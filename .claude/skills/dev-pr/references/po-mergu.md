# `/dev-pr` — kroki sesji po compoundzie

Czytasz ten plik po etapie `compound` (w trybie bez bota: od razu po merge'u), przed krokiem „Uzgodnienie CLAUDE.md”. Krok 1 robisz
tylko po `ZMERGOWANY`, kroki 2 i 3 zawsze.

## 1. Strona po wdrożeniu

Zielone CI i działający start serwera nie mówią, czy aplikacja czyta bazę: vibersi przez dobę pokazywało pustą stronę testową, a raport
po merge'u podał, że działa. Dlatego otwierasz stronę i patrzysz na dane.

1. Adres: pole `stronaPoWdrozeniu` z `node .claude/scripts/pr/tryb-recenzji.mjs --zadanie <zadanie>`. `"brak"` → wynik „nie sprawdzono: projekt
   nie ma takiej strony”. `null` → zapytaj raz, jak w kroku 1 skilla, ale bez zapisu do pliku.
2. Otwórz stronę narzędziem z `.claude/skills/dev-smoke/references/stack.md`, sekcja „Narzędzie sesji”. Tylko czytasz: niczego nie klikasz,
   co zapisuje dane, i nie wpisujesz haseł.
3. Dane są, gdy na stronie widać co najmniej jeden prawdziwy rekord z opisu `widac` (nazwa, cena, data). Szkielet ładowania, pusta lista,
   komunikat błędu, sam nagłówek i menu oraz adres typu `/healthz` nie są danymi.
4. Danych nie ma → wdrożenie może jeszcze trwać: sprawdzasz najwyżej 3 razy, co 2 minuty (`Monitor` z poleceniem `sleep 120; echo koniec`).

Wynik trafia do linii „Strona po wdrożeniu:” raportu, jedną z trzech postaci:

- „pokazuje dane: <jaki rekord widać> (<adres>, <godzina>)”. Odczyt nie mówi, czy to już nowa wersja: gdy `ciGlownej` nie potwierdza
  wdrożenia, dopisz „wdrożenie niepotwierdzone, to może być poprzednia wersja”.
- „NIE pokazuje danych: <co widać> (<adres>, <godzina>)”. To pierwsza UWAGA raportu, nad tabelami tur. Zajrzyj do konsoli przeglądarki
  i nieudanych zapytań, podaj najbardziej prawdopodobną przyczynę i jeden krok dla operatora. Na produkcji niczego nie zmieniasz.
- „nie sprawdzono: <powód>”. Nie piszesz wtedy, że aplikacja działa.

## 2. Zalecenia

`zaleceniaDoZapisu: true` z compoundu, tryb bez bota (compoundu nie ma) albo compound bez wyniku → brakujące zalecenia dopisujesz do pliku
`docs/operator/<data>-<zadanie>-smoke.md` sam, po linii `- [ ] (po deployu) [zalecenie z /dev-pr] <treść> (PR #<numer>)`, bezpośrednio przed
nieodhaczoną pozycją, której dotyczą, a bez takiej pozycji na początku pozycji po deployu:

- część nieostatnia: na gałęzi `feature/<zadanie>` (`git switch`, commit jawną ścieżką, bez pushu, powrót na poprzednią gałąź); jedzie z ostatnią częścią;
- jeden PR albo część ostatnia po merge'u: na gałęzi głównej, commit przed etapem `claude-md`, który go wypchnie;
- PR bez merge'a: na gałęzi PR, commit bez pushu; w raporcie napisz, że pojedzie z następną zmianą.

Zadanie bez pliku smoke'u → zalecenia wypisujesz w raporcie pod „⚠️ Do Twojej decyzji” i mówisz, że nigdzie nie są zapisane.

## 3. Naprawione wpisy known-issues

Niepuste `wpisyDoZamkniecia` z wyniku etapu `tury` albo `napraw` (część nieostatnia: tura pliku nie zmienia, żeby następna część nie miała konfliktu) → na gałęzi `feature/<zadanie>`,
w tym samym commicie co zalecenia, przenosisz te linie w `docs/completed/<zadanie>/known-issues.md` do sekcji `## Zamkniete` z dopiskiem
` — naprawione w /dev-pr, PR #<numer>`. Linii, której nie ma w pliku, nie dopisujesz.
