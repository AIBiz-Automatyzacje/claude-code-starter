# `/dev-pr` — tury w trybie interaktywnym (kroki 2–5 etapami)

Czytasz ten plik w trybie interaktywnym (`/dev-pr` bez liczby tur): operator wybiera wątki po każdej klasyfikacji, więc tury
prowadzisz etapami `zbierz` i `napraw`, a na bota czekasz w sesji. W trybie autonomicznym te same kroki wykonuje jedno wywołanie
etapu `tury` (`SKILL.md`, kroki 2–5) i tego pliku nie potrzebujesz. Krok 1 i krok 6 są w `SKILL.md`.

### 2. Czekanie na recenzję bota

Czekanie prowadzi skrypt; pętli nie piszesz sam. Uruchom go przez `Monitor`:

```
Monitor({command: "node .claude/scripts/pr/czekaj-na-bota.mjs --pr <numer> --sha $(git rev-parse HEAD) --limit-min 20 --popros",
         description: "recenzja CodeRabbit PR #<numer>", timeout_ms: <(limit-min + 5) × 60000>})
```

`--popros` tylko za zgodą operatora na prośby do bota (krok 1 w `SKILL.md`, „Stałe odpowiedzi operatora”); bez zgody pomijasz tę opcję.
`<numer>` = numer PR z kroku 1, `--sha` = lokalny `HEAD` po starcie albo po pushu tury napraw. **Limit czasu: 20 minut**
(domyślnie; operator może podać inny). Jedno wywołanie ma `--limit-min` najwyżej 25, bo `Monitor` żyje najwyżej 30 minut;
przy dłuższym limicie po `limit` wołasz skrypt kolejny raz z pozostałymi minutami.

Po turze napraw z `push: false` nie uruchamiaj skryptu: commit nie dotarł na GitHub, więc bot go nie zrecenzuje. Raport
„tura <N> niewypchnięta” z commitem tury, **koniec bez zmian w kodzie**. Wyjątek: tura bez commita (sama odpowiedź w wątkach
`odrzuć`, np. `KOLEJNA TURA (tylko odpowiedzi)`) nie ma czego recenzować — przechodzisz od razu do kroku 3.

Skrypt czyta status commita albo check-run `CodeRabbit` na tym czubku (od 29.10.2026 bot raportuje tylko check-run).
Tekst komentarzy bota nie mówi, czy recenzja trwa: fraza
„Reviewing files that changed…” zostaje w podsumowaniu także po zakończonej recenzji. Bot ustawia status success przed
publikacją recenzji, więc po success skrypt czeka jeszcze na recenzję bota z `commit_id` = czubek, najwyżej 2 min od statusu.
Skrypt wypisuje jedną linię JSON `{stan, powod, sha, minuty, pr, recenzja}` (`recenzja` tylko przy `gotowa`):

- `gotowa` → krok 3. `recenzja: brak` znaczy, że 2 min po statusie recenzji czubka nie było (bot bez uwag do czubka jej
  nie publikuje) — `powod` niesie adnotację, a `recenzjaAktualna: false` z kroku 3 nie odsyła wtedy do kroku 2.
- `limit-recenzji` → bot wyczerpał limit planu i **nie zrecenzował czubka**, choć check-run bywa zielony. Raport z `powod` i `czekajMin`,
  **koniec bez zmian w kodzie** (poza naprawą CI, niżej): operator wraca po resecie limitu (`/dev-pr 3 --bez-merge`, z `--czesc N` przy części, albo komentarz `@coderabbitai review`).
- `czeka-na-limit` (tylko z `--popros`) → limit bota trwa, a skrypt poprosi o recenzję, gdy minie: uruchamiasz tę samą komendę jeszcze raz,
  najwyżej 24 takie wyniki na jeden commit (ok. 3 godziny). Liczbę minut (`czekajMin`) podajesz operatorowi raz, przy pierwszym takim wyniku.
- `limit` po wcześniejszym `czeka-na-limit` na tym samym commicie → bot przyjął prośbę i dopiero zaczął recenzję: uruchamiasz tę samą komendę jeszcze raz,
  najwyżej 2 razy. Dopiero potem obowiązuje następny punkt.
- `limit` → raport „bot nie odpowiedział w ciągu N minut” z `powod` i stanem PR, **koniec bez zmian w kodzie**.
  Nie zgaduj, co bot by powiedział.
- `pauza`, `pominieta`, `blad`, `pr-zamkniety`, `blad-gh`, `blad-argumentow` → raport „bot nie zrecenzował czubka: <stan> — <powod>”,
  **koniec bez zmian w kodzie**. Przy `pauza` dopisz, że operator może wznowić bota komentarzem `@coderabbitai review`.
  Nie pisz tego komentarza sam: prośbę po limicie wysyła tylko skrypt z `--popros`.

**CI.** Gdy skrypt skończy bez recenzji, przed raportem uruchom `node .claude/scripts/pr/ci-pr.mjs`. `stan: "czerwone"` → pokaż operatorowi
padłe checki z `linie` i zapytaj „Naprawić CI teraz?”; „tak” → etap `napraw-ci` z kroku 5.

### 3. Zebranie i klasyfikacja

```
Workflow({scriptPath: ".claude/workflows/dev-pr-wf.js", args: {etap: "zbierz", zadanie, tura}})
```

Wołasz go w **każdej** turze, także drugiej i trzeciej. `tura` z wyniku zastępuje Twoją: gdy PR ma już commity tej tury, workflow liczy
następną. Wątki `rozstrzygniete` i `czekajaNaBota` są poza turą i nie wracają do wyboru, chyba że bot zgłosił w nich nowy zarzut; pokaż ich liczbę jednym zdaniem.
Workflow zwraca `rekomendacja`, `token`, `watki[]` (każdy z `klasa`,
`uzasadnienie`, `wplywNaProjekt`, `klaster`, `token`), `licznik`, `recenzjaAktualna` i `potwierdzone` (wątki naprawione we
wcześniejszej turze, które bot potwierdził, a nie rozwiązał — workflow rozwiązuje je sam; nie trafiają do `watki[]`, więc nie
dajesz ich do kolejnej tury; `bledy` pokaż operatorowi). **Pierwszy wiersz** Twojej wiadomości
o turze to `rekomendacja` 1:1 (MERGUJ / NIE MERGUJ — warunek / CZEKAJ NA BOTA / KOLEJNA TURA / DECYZJA OPERATORA — liczy ją JS).

`recenzjaAktualna: false` przy `recenzja: jest` → recenzja nie dotyczy czubka gałęzi. Wróć do kroku 2 i poczekaj na recenzję
przyrostową, zamiast naprawiać na podstawie nieaktualnych uwag. Na ten sam czubek wracasz najwyżej raz: gdy skrypt
znów odda `gotowa` dla tego samego `sha`, a `zbierz` znów `recenzjaAktualna: false`, kończysz raportem „status bota
i recenzja się nie zgadzają” (sha, `powod` skryptu), **bez zmian w kodzie**.

Pole `ci` (`stan`, `padle` z liniami błędów) pokazujesz w każdej turze, gdy `stan` jest `czerwone`: nazwa checku i padły test.
`KOLEJNA TURA (czerwone CI)` → wątków do naprawy nie ma, a CI jest czerwone: przechodzisz do etapu `napraw-ci` z kroku 5.

Zero wątków albo `rekomendacja` inna niż KOLEJNA TURA → przejdź do kroku 6 (domknięcie).

`KOLEJNA TURA (tylko odpowiedzi)` → wątki `odrzuć` czekają na naszą odpowiedź, a bramka merge'a liczy je jako `napraw`.
Bez pytania operatora przechodzisz do kroku 5 z `wybor: []`: tura wysyła odpowiedzi z dokumentem decyzji i kodu nie zmienia.

### 4. Decyzja — co naprawiamy w tej turze

**Interaktywnie:** `AskUserQuestion` z `multiSelect: true`, pozycje pogrupowane po klasie, w kolejności
`napraw` → `napraw-szerzej` → `do-operatora` → `odrzuć`. W opisie każdej pozycji daj **`wplywNaProjekt`**,
nie treść komentarza bota — operator wybiera po wpływie, nie po tym, co bot napisał. Wątki z tym samym
`klaster` pokaż jako **jedną pozycję** („3 komentarze, jedna naprawa").

Przy więcej niż ~10 wątkach nie wysypuj wszystkiego naraz: pokaż klasy `napraw` i `napraw-szerzej`,
a resztę streść jednym zdaniem z liczbami.

Decyzję operatora o wątku („zostaje”, „odkładamy”, „nie naprawiamy”) zapisujesz etapem `decyzja` wg akapitu „Decyzja operatora
o wątku” w `SKILL.md`.

### 5. Naprawa

```
Workflow({scriptPath: ".claude/workflows/dev-pr-wf.js",
          args: {etap: "napraw", zadanie, tura, token, watki, wybor, ci}})
```

`ci` = pole `ci` z `zbierz` tej samej tury, bez zmian: przy czerwonym CI naprawa dostaje listę padłych checków razem z wątkami.
Czerwone CI bez wątków do naprawy: `Workflow({scriptPath: ".claude/workflows/dev-pr-wf.js", args: {etap: "napraw-ci", zadanie, ci}})`,
potem krok 2. Ten etap nie zużywa sufitu tur; wołasz go najwyżej 2 razy na sesję. `ciNieruszone` to przyczyny poza kodem: podajesz je operatorowi.

`token` i `watki` = wynik `zbierz` **tej samej tury**, bez zmian. Wątki bez tokenu tej tury workflow pomija, a bez tokenu
zatrzymuje turę — to pilnuje, że tura 2 i 3 przechodzą przez klasyfikację i guard. `wybor` = tablica `id` wybranych wątków
(tryb interaktywny) albo pomiń pole (tryb autonomiczny — workflow weźmie `napraw` + `napraw-szerzej`).

`status: "STOP"` (walidacja FAIL albo plik binarny) → wypisz `powod` i `naprawa`, **zakończ**. Nic nie
zostało wypchnięte; kolejna tura na zepsutym drzewie tylko pogłębi problem.

`status: "OK"` → pokaż `tabela` (wątki tej tury: plik:linia | zarzut | decyzja | uzasadnienie). **Zawsze wróć do kroku 2**, także po
ostatniej turze: po pushu bot robi recenzję przyrostową, a bramka merge'a wymaga recenzji czubka. Po limicie tur z recenzji nie robisz
kolejnej naprawy: `zbierz` i krok 6 (uwagi trafiają do raportu i `odlozone`).
