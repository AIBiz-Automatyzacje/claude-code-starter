# Testy akceptacyjne operatora (dev-plan 6.6b)

Mały zestaw testów, których autopilot nie może zmienić. Powstaje przed startem, zatwierdza go operator, a bramka `akceptacja` uruchamia go przy domknięciu fazy i po naprawie. Zwykłe testy jednostkowe pisze builder i blokada ich nie dotyczy.

Po co: test, który oceniany agent może poprawić, przestaje sprawdzać. W jednym z runów 20 z 57 commitów naprawy zmieniało linię asercji istniejącego testu.

## Kiedy

Krok jest opcjonalny. Proponujesz go, gdy zadanie ma zachowanie, które da się sprawdzić z zewnątrz bez przeglądarki: endpoint HTTP, funkcja bazy albo polityka RLS, polecenie CLI, czysta funkcja z regułą biznesową. Pomijasz przy zadaniu czysto wizualnym.

## Jak napisać zestaw

1. Wybierz 3–8 scenariuszy z planu: po jednym na najważniejsze zachowanie fazy i po jednym na zachowanie sprzed zadania, którego zadanie nie może zepsuć.
2. Każdy scenariusz to jeden plik w `tests/akceptacja/`. Test woła granicę z zewnątrz (żądanie HTTP, zapytanie SQL, uruchomienie polecenia) i sprawdza dosłowny wynik z planu. Nie importuje modułów, które dopiero powstaną w innym kształcie, niż opisuje plan.
3. Test nowego zachowania dostaje w pierwszych 10 liniach komentarz `akceptacja-faza: N` (numer fazy, po której ma przechodzić). Test bez tej linii ma przechodzić zawsze, także przed fazą 1.
4. Zestaw biegnie osobną komendą, bo testy przyszłych faz są czerwone do czasu ich zbudowania. W projekcie z Vitest: plik `vitest.akceptacja.config.ts` z `include: ['tests/akceptacja/**/*.test.ts']`, a w głównej konfiguracji testów `exclude` z `tests/akceptacja/**`. Komenda zestawu: `pnpm vitest run --config vitest.akceptacja.config.ts`.
5. Uruchom zestaw raz: testy bez znacznika fazy przechodzą, testy ze znacznikiem padają z powodu braku zachowania, a nie z powodu błędu w samym teście.
6. Zacommituj testy i konfigurację jawnymi ścieżkami.

## Zatwierdzenie

Zatwierdza operator w terminalu projektu. Hook `blokady-bramek` odrzuca tę komendę w narzędziu Bash, więc jej nie uruchamiasz. Podajesz ją operatorowi z uzupełnionymi nazwami:

```bash
node .claude/scripts/bramki/akceptacja.mjs zatwierdz --plan docs/plans/<plik>.md --komenda "pnpm vitest run --config vitest.akceptacja.config.ts"
git add .claude/akceptacja.json && git commit -m "docs(<zadanie>): testy akceptacyjne zatwierdzone"
```

Zatwierdzenie zapisuje w `.claude/akceptacja.json` skrót każdego pliku z `tests/akceptacja/` i odcisk planu. Od tej chwili:

- Claude nie zmieni tych plików ani manifestu (hook blokuje zapis);
- zmiana treści planu poza odhaczeniami i sekcją `## Decyzje z realizacji` daje porażkę bramki;
- domknięcie fazy N uruchamia testy bez znacznika i testy ze znacznikiem do N; czerwony test naprawia się w kodzie.

Operator, który chce zmienić test albo plan w trakcie zadania, poprawia plik sam i uruchamia `zatwierdz` jeszcze raz (plan i komenda zostają z poprzedniego zatwierdzenia). Stan pokazuje `node .claude/scripts/bramki/akceptacja.mjs status`, a blokadę zdejmuje `zdejmij`.

Samo zamrożenie planu, bez testów: `zatwierdz --plan docs/plans/<plik>.md` przy pustym `tests/akceptacja/`.
