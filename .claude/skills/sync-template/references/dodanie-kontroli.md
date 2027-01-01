# Dodanie brakujących kontroli do projektu

Wejście: linie `KONTROLA:` z raportu `/sync-template` albo pole `martwyKod` z bramki gotowości `/dev-plan`. Linie bez synca wypisuje
`node .claude/scripts/doctor/brakujace-kontrole.mjs . --propozycje` (kolumny: nazwa, szczegół, naprawa, klucz odmowy).

## Pytanie

Zadaj je raz, po raporcie z synca, przez `AskUserQuestion`. W treści wymień każdą brakującą kontrolę jednym zdaniem prostym językiem:
co się dziś może stać bez niej. Nazw narzędzi i komend w pytaniu nie podajesz.

- **Dodaj wszystkie (rekomendowane)** — „Zainstaluję je, dopasuję do projektu, uruchomię i pokażę wynik. Kodu aplikacji nie zmienię.”
- **Wybiorę** (tylko przy dwóch i więcej) — drugie pytanie z `multiSelect` i jedną opcją na kontrolę; niezaznaczone zapisujesz jak „Nie dodawaj”, powiedz to w pytaniu.
- **Nie teraz** — „Zapytam przy następnej aktualizacji szablonu.” Niczego nie zapisujesz.
- **Nie dodawaj** — „Projekt zostaje bez nich, a pytanie nie wróci.” Dopisz klucz z pola `odmowa` każdej z tych kontroli z wartością `"nie"` do `.claude/projekt.json` (brak pliku → utwórz go z samymi tymi kluczami, inne klucze zostają) i zacommituj ten plik.

Operator kazał pracować bez pytań → niczego nie dodajesz i nie zapisujesz odmowy. Wypisujesz braki w raporcie.

## Zasady dodawania

1. Po syncu najpierw zacommituj sam sync. Jesteś na gałęzi głównej → przed commitem załóż `chore/szablon-<data>`, na innej gałęzi zostań. Kontrole idą osobnymi commitami na gałęzi `chore/kontrole-<data>` założonej od gałęzi synca i osobnym PR-em po scaleniu synca: zmieniają `package.json`, więc dostają recenzję bota i pełne CI, których PR synca nie ma. Na gałęzi zadania zostają na niej. `package.json`, `.gitignore` albo plik blokady ma niezacommitowane zmiany (`git status --short`) → pokaż je operatorowi i nie instaluj niczego, dopóki nie są zacommitowane: cofnięcie z zasady 7 by je skasowało.
2. Kolejność: martwy kod, rozmiar strony, próba migracji, siła testów, testy w CI, ochrona gałęzi. Następną zaczynasz po zamknięciu poprzedniej.
3. Ustawienia dopasowujesz w pliku próbnym obok `package.json` pakietu i dopiero gotowe przenosisz pod docelową nazwę. Pliku o docelowej nazwie hook `blokady-bramek` nie pozwoli ci już zmienić ani usunąć.
4. Komenda z pola `naprawa` kończy się na `cp <wzór> <cel>`: uruchom ją z plikiem próbnym zamiast `<cel>`. Komenda bez `cp` znaczy, że projekt ma już swoje ustawienia: instalujesz paczkę, uruchamiasz narzędzie bez opcji `--config` i ustawień nie zmieniasz.
5. Kontrola działa, gdy są spełnione trzy warunki: narzędzie dało poprawny przebieg na docelowym pliku, `node_modules/.bin/<narzędzie>` istnieje w tym samym pakiecie co ustawienia (bez tego bramki autopilota go nie widzą; w workspaces instalacja bywa przeniesiona do korzenia, wtedy zasada 7) i `brakujace-kontrole.mjs . --propozycje` nie wypisuje już tej kontroli dla tego pakietu. Drugi warunek sprawdź zaraz po instalacji, przed utworzeniem docelowego pliku. Kolejny pakiet z tym samym brakiem robisz tak samo.
6. Commit jawnymi ścieżkami: ustawienia, `package.json`, plik blokady i `.gitignore`, jeśli komenda go zmieniła. Tytuł: `chore: kontrola <nazwa>`.
7. Kontroli nie da się uruchomić (instalacja, build albo narzędzie kończy się błędem) → cofnij `package.json`, `.gitignore` i plik blokady (`git restore`), usuń plik próbny i podaj operatorowi komunikat. Odmowy nie zapisujesz, chyba że operator tak zdecyduje.

## Martwy kod

Plik próbny: `knip-probny.json`, docelowy: `knip.json`.

1. Uruchom w pakiecie `node_modules/.bin/knip --no-progress --config knip-probny.json`. Kod 0 albo kod 1 z listą znalezisk to poprawny przebieg, inny kod albo stos błędu to zasada 7.
2. Sprawdź listę nieużywanych plików (`Unused files`). Dla każdego poszukaj jego nazwy w skryptach `package.json`, w CI, w konfiguracjach i w dokumentacji uruchamiania. Plik uruchamiany inaczej niż przez import (skrypt, funkcja serwerowa, zadanie cykliczne) dopisz do `entry` w pliku próbnym; wzorca katalogu użyj tylko wtedy, gdy uruchamiane są wszystkie jego pliki. Własne `entry` zastępuje wejścia domyślne, więc zawsze zaczyna się od nich: `"{index,cli,main}.{js,cjs,mjs,jsx,ts,cts,mts,tsx}!"` i `"src/{index,cli,main}.{js,cjs,mjs,jsx,ts,cts,mts,tsx}!"`. Bez nich narzędzie uzna całą aplikację za nieużywaną, a bez końcowego `!` zrobi to bramka, która sprawdza sam kod produkcyjny. W workspaces `entry` wpisujesz w `workspaces["<pakiet>"]`, ze ścieżkami względem pakietu, bo `entry` z korzenia ich nie obejmuje. Plik, którego nic nie uruchamia, zostaje na liście. `ignore` nie rozszerzasz, żeby lista była krótsza.
3. Uruchom ponownie i powtarzaj, aż na liście nie ma plików, które są w użyciu. Potem `mv knip-probny.json knip.json` i ostatni przebieg bez `--config`.
4. Niczego z listy nie usuwasz. Podaj liczbę nieużywanych plików, eksportów i paczek oraz do pięciu przykładów. Powiedz, że autopilot posprząta tylko pliki, które sam zmienia, a resztę można zrobić osobnym zadaniem.

## Rozmiar strony

Plik próbny: `rozmiar-probny.json` (gdy cel w komendzie ma końcówkę `.mjs`: `rozmiar-probny.mjs`), docelowy: cel z komendy.

1. Przeczytaj skrypt `build` w `package.json`. Zmienia bazę albo zewnętrzną usługę (np. migracje) → zapytaj operatora, zanim go uruchomisz: ta kontrola uruchamia build po każdej fazie. Skrypt sam woła `sentry-cli` → też zapytaj: tej wysyłki kontrola nie wyłącza. Potem uruchom w pakiecie `node <korzeń repo>/.claude/scripts/bramki/build-lokalny.mjs` (build bez wysyłki do Sentry). Błąd builda to zasada 7; gdy brakuje zmiennej środowiskowej, podaj operatorowi jej nazwę, nigdy wartość.
2. Uruchom `node_modules/.bin/size-limit --json --config <plik próbny>`. Pole `size` to rozmiar w bajtach. `size: 0` znaczy, że ścieżka nie wskazuje plików builda: popraw `path` na katalog, do którego ten projekt buduje pliki JS (we wzorze `.mjs` także stałą `STRONY`), i zmierz ponownie.
3. Ustaw limit na największy zmierzony rozmiar plus około 10%, zaokrąglony w górę do pełnych 10 kB. Wzór z końcówką `.mjs` ma dwa limity, na stronę i na całość: ustaw ten, którego używa pomiar.
4. Uruchom pomiar jeszcze raz (kod 0, każda pozycja `passed: true`), przenieś plik pod docelową nazwę i uruchom bez `--config`.
5. Podaj dzisiejszy rozmiar i limit, np. „strona ma 226 kB, kontrola zatrzyma zmianę, po której przekroczy 250 kB”. Gdy pomiar jest jedną sumą, a nie listą stron, pisz „cały kod aplikacji” zamiast „strona”.

## Próba migracji

To sama paczka, bez pliku ustawień i bez narzędzia w `node_modules/.bin`, więc zasady 3 i 4 oraz drugi warunek zasady 5 jej nie dotyczą.

1. Uruchom komendę z pola `naprawa` (do przecinka) w korzeniu projektu.
2. Uruchom `node .claude/scripts/baza/baza-testowa.mjs`. Skrypt wgrywa wszystkie migracje do pustej bazy w pamięci; prawdziwej bazy nie dotyka. `status: ok` = działa, podaj operatorowi liczbę z `migracje.zastosowane`.
3. `status: porazka` → paczka zostaje, migracji nie zmieniasz. Podaj operatorowi plik i komunikat z `migracje.blad`: migracja używa czegoś, czego baza w pamięci nie ma, albo nie działa na pustej bazie.
4. Pole `naprawa` mówi o `ignoreDependencies` → kontrola martwego kodu uzna paczkę za zbędną, bo używa jej tylko skrypt w `.claude/`. Istniejących ustawień knipa hook nie pozwoli ci zmienić, więc podaj operatorowi tę komendę do uruchomienia w terminalu projektu (inny plik niż `knip.json` → powiedz, co i gdzie dopisać):

   ```bash
   node -e "const f=require('fs'),k=JSON.parse(f.readFileSync('knip.json','utf8'));k.ignoreDependencies=[...new Set([...(k.ignoreDependencies??[]),'@electric-sql/pglite'])];f.writeFileSync('knip.json',JSON.stringify(k,null,2)+'\n')"
   ```

## Siła testów

Narzędzie (Stryker) psuje zmieniony kod i sprawdza, czy testy to zauważą. Autopilot uruchamia je na liniach zmienionych w fazie; niczego nie blokuje, a listę przeoczonych zmian dostaje agent, który pisze testy. Plik próbny: `stryker-probny.json`, docelowy: `stryker.config.json`.

1. Zwykłe testy muszą być zielone: uruchom skrypt `test`. Czerwone → najpierw osobne zadanie na ich naprawę, tej kontroli teraz nie dodajesz.
2. Uruchom komendę z pola `naprawa` z plikiem próbnym jako celem `cp`. Polecenie `printf … >> .gitignore` w środku dopisuje katalog roboczy narzędzia.
3. Wybierz jeden mały plik kodu (do ok. 100 linii), który ma własny test, i uruchom w pakiecie `node_modules/.bin/stryker run stryker-probny.json --mutate <plik> --reporters clear-text`. Kod 0 z tabelą wyników to poprawny przebieg, także gdy część zmian nie została zauważona. Bieg zaczyna się od wszystkich testów projektu, więc może trwać kilka minut: uruchom go w tle.
4. Testy padają tylko pod tym narzędziem → przeczytaj, na czym. Brak zmiennej środowiskowej: podaj operatorowi jej nazwę. Test zależny od ścieżki albo zewnętrznej usługi: zasada 7, z nazwą testu w komunikacie. Testów nie zmieniasz.
5. Przenieś plik pod docelową nazwę i powtórz przebieg z punktu 3 bez nazwy pliku ustawień.
6. Podaj operatorowi, ile zmian testy wykryły, a ile przeoczyły w pliku próbnym, i że autopilot sprawdzi tak tylko nowy kod.

## Testy w CI

Plików w `.github/workflows/` nie zapisujesz: robi to operator (`.claude/templates/ci/README.md`, sekcja „Instalacja”).

1. Sprawdź, czy wzór pasuje: `package.json` jest w korzeniu, a skrypt `test` przechodzi lokalnie. Inny układ albo czerwone testy → powiedz, co trzeba zrobić najpierw, i zaproponuj osobne zadanie.
2. Podaj operatorowi w bloku kodu komendy z sekcji „Instalacja” bez `git push` i poczekaj, aż napisze, że gotowe.
3. Push i PR razem z pozostałymi kontrolami (zasada 1), nigdy w PR-ze synca. Push, PR i merge wymagają zgody operatora, a w projekcie z botem przed merge'em poczekaj na recenzję. Sprawdź wynik przebiegu (`gh run list --workflow ci.yml --limit 1`) i podaj go operatorowi.

## Ochrona gałęzi

To ustawienie konta operatora na GitHubie, więc zmienia je operator. Zrób to na końcu: check jest na liście dopiero po pierwszym przebiegu CI.

1. Projekt nie ma CI → najpierw „Testy w CI”. Bez niego pomiń ochronę i powiedz dlaczego.
2. Podaj link do ustawień (`https://github.com/<właściciel>/<repo>/settings/branches`) i kroki z sekcji „Ochrona gałęzi” w `.claude/templates/ci/README.md`. Projekt z własnym CI: zamiast `sprawdzenie` podaj nazwę jego checku (`gh pr checks` ostatniego PR-a).
3. Po potwierdzeniu uruchom `brakujace-kontrole.mjs . --propozycje` i sprawdź, że linia o ochronie zniknęła.

## Wynik dla operatora

Jedna linia na kontrolę: co teraz pilnuje, co pokazała przy pierwszym uruchomieniu albo dlaczego jej nie dodano. Pod spodem czynności, które zostały operatorowi.
