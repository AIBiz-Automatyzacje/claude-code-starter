# Sprawdzanie poprawek szablonu po prawdziwym zadaniu

Do każdej poprawki są tu dwa pytania: **czy krok się wykonał** i **czy daje to, czego oczekiwaliśmy**. Opis samych zmian jest
w `2026-12-20-testy-i-orkiestracja-LISTA.md`. Stan na 28.12.2026: trzy pierwsze zadania po paczkach przeszły autopilota
(Vibersi, „poprawki po audytach”; Exam Platform, „naprawy po audycie”; dashboard, E6), a Vibersi także smoke. Reszta części D
i część E czekają na `/dev-pr`. W kolumnie „Stan” „Exam” to Exam Platform z 27.12,
„E6” to dashboard z 27–28.12, a „część C” to dashboard z 30.12 (pierwsze zadanie na szablonie z PR #43),
a „Exam, cookies” to Exam Platform z 30–31.12 (szablon z PR #43, jeszcze bez PR #45).

## Jak sprawdzić

1. **Przed zadaniem** uruchom `/sync-template` i zapisz datę. „Po” liczysz od następnego dnia, bo raport bierze przebiegi po dacie
   startu. Potem przejdź część A.
2. **Po zadaniu** uruchom w terminalu projektu raport telemetrii, na tym komputerze, na którym szedł autopilot. W dashboardzie folder `data/` jest poza gitem; w innym
   projekcie podaj w `--wyj` folder, który też jest w `.gitignore`.

   ```bash
   node .claude/scripts/telemetria/raport.mjs --od <dzień po synchronizacji> --do <dzisiaj> --projekt <nazwa folderu projektu> --wyj data/telemetria
   ```

3. **Daj Claude'owi to polecenie** (w sesji, która widzi folder projektu i folder szablonu):

   ```text
   Sprawdź poprawki szablonu po zadaniu <nazwa zadania> w projekcie <nazwa projektu>. Idź po kolei według
   docs/plans/2026-12-26-SPRAWDZANIE-POPRAWEK.md z repo szablonu. Raport telemetrii jest w <ścieżka>. Projekt tylko czytaj.
   Przy każdej poprawce podaj: czy się wykonała (z dowodem), jaka jest liczba teraz i jaka była, i czy to efekt, na który
   liczyliśmy. Gdy nie da się sprawdzić, napisz dlaczego. Na koniec zaktualizuj kolumnę „Stan” i dopisz wiersz w „Wynikach”.
   ```

Czy projekt ma już wszystkie poprawki do PR #32, pokaże komenda w folderze szablonu (po `git pull --ff-only`):

```bash
git merge-base --is-ancestor 108cc59 "$(cat <ścieżka projektu>/.claude/.template-version)" && echo "ma wszystkie" || echo "starsza wersja"
```

Komunikat „fatal: Not a valid commit name” znaczy, że folder szablonu nie zna tej wersji (projekt mobilny ma inne repo szablonu),
a nie że wersja jest starsza.

**Zanim wyciągniesz wniosek:**

- Jedno zadanie pokazuje, czy krok działa. Czy daje efekt, widać dopiero po 2–3 zadaniach, bo zadania różnią się wielkością.
- Wszystkie paczki wchodzą naraz, więc lepszy wynik ogólny nie powie, która pomogła. Dlatego każda ma własną miarę.
- Podział „przed / po” w sekcji 10 raportu dotyczy zmian z 21.12 (fale budowania). Dla późniejszych poprawek zrób dwa raporty:
  z datami sprzed synchronizacji i po niej.
- Brak sekcji w podsumowaniu nie zawsze jest błędem. „Porządki” i „Kontrole, które nie działały” pojawiają się tylko wtedy,
  gdy jest co pokazać.
- Gdy autopilot się zatrzymał i ruszył nowym przebiegiem, sekcje „Test przed poprawką”, „Kontrole, które nie działały”
  i „Niestabilne testy” obejmują tylko fazy z ostatniego przebiegu. Pełne liczby są wtedy w raporcie telemetrii.
- **Czasy agentów w telemetrii są poprawne od wersji 15 rekordu** (PR #37). Starsze rekordy miały błędną godzinę startu agentów: dotyczy
  to zadań Vibersi z 19–20.12 i 27.12, Exam Platform z 27.12, E5 z 25.12 i częściowo faktur z 23.12. Po `/sync-template` przelicza je `raport.mjs`; zrób to przed
  18.01.2027. Przed przeliczeniem nie używaj z raportu: 10a („równolegle”, „budowanie p50”), 10c („doręczone”), 10i („czas”) i sekund agentów.
- Liczby z sekcji „przepuszczone do bota” mają sens dopiero po `/dev-pr` z botem.

## Punkt odniesienia: trzy zadania sprzed paczek i trzy pierwsze po nich

Policzone z gita i raportów recenzji. Trzy pierwsze to dashboard Akademii: E3 budował szablon z PR #17, faktury i E5 szablon
z PR #20. Vibersi i Exam Platform szły na szablonie z PR #34. To głównie małe
poprawki i naprawy błędów, więc czasu i liczby testów na 1000 linii nie porównuj wprost. Dashboard E6 szedł na szablonie z PR #32.

| Miara | E3 (22.12) | Faktury (23.12) | E5 (25.12) | Vibersi, poprawki po audytach (27.12) | Exam Platform, naprawy po audycie (27.12) | Dashboard, E6 (27–28.12) | Dashboard, część C (30.12) | Exam Platform, cookies i dane (30.12) |
|---|---|---|---|---|---|---|---|---|
| Fazy | 5 | 6 | 6 | 6 | 5 | 7 | 4 | 6 |
| Dodane linie: kod / testy | 4,3 tys. / 7,8 tys. | 7,7 tys. / 13,6 tys. | 13,2 tys. / 20,9 tys. | 3,0 tys. / 4,6 tys. | 3,7 tys. / 9,5 tys. | 9,7 tys. / 15,1 tys. | 0,1 tys. / 1,3 tys. bez skryptów w `docs/` | 9,8 tys. / 15,1 tys. |
| Linie testów na 1000 linii kodu | 1802 | 1770 | 1585 | ok. 1520 | ok. 2574 | 1560 | nie porównuj: głównie usuwanie kodu | 1535 |
| Uwagi P1 / P2 | 3 / 30 | 1 / 42 | 1 / 54 | 1 / 22 | 2 / 40 | 3 / 67 | 0 / 11 | 2 / 63 |
| Uwagi P1 i P2 na 1000 linii kodu i testów | 2,7 | 2,0 | 1,6 | 3,0 | 3,2 | 2,8 | nie porównuj | 2,6 |
| W tym od recenzenta testów | 17 z 33 (52%) | 24 z 43 (56%) | 22 z 55 (40%) | 7 z 23 (30%) | 19 z 42 (45%) | 29 z 70 (41%) | 7 z 11 (64%) | 27 z 65 (42%) |
| Uwagi P3 na liście znanych problemów | 34 | 55 | 73 | 43 otwarte, z tego ok. 14 o kodzie sprzed zadania | 42 | 70 | 14 | 53 |
| Czas na 1000 linii kodu i testów | ok. 20 min | ok. 21 min | ok. 16 min (z historii gita, bez odliczania przerw) | ok. 44 min | ok. 21 min | ok. 24 min | nie porównuj; razem ok. 2 h 20 min | ok. 17 min; razem ok. 7 h 5 min pracy |

Linie testów na 1000 linii kodu policzysz tak (`<od>` to commit „inicjalizacja planu”, `<do>` to commit „archiwum”):

```bash
git diff --numstat --no-renames <od> <do> -- '*.ts' '*.tsx' '*.py' '*.css' '*.sql' ':!docs' ':!.claude' \
  | awk '{if($3~/\.test\.|\.spec\.|(^|\/)(tests?|__tests__)\/|test_/)t+=$1;else k+=$1} END{printf "kod %d, testy %d, testy na 1000 linii kodu %d\n",k,t,1000*t/k}'
```

Komenda rozpoznaje testy po nazwie pliku, więc pojedyncze pliki może policzyć źle. Do porównania z tabelą to wystarczy, bo tabela
powstała tak samo.

Starsze liczby, z 45 przebiegów autopilota (9.10–20.12.2026), stoją w tabelach niżej i w samym raporcie jako „odniesienie”.
Koszty w tych „odniesieniach” i w raportach zapisanych przed PR #20 są zawyżone o 20–35%. Dwa raporty zrobione dziś możesz porównać,
bo raport przelicza stare przebiegi na nowy cennik.

## A. Przed zadaniem (kilka minut)

| PR | Poprawka | Czy działa: co zrobić i co zobaczysz | Czy daje efekt: było → oczekiwane | Stan |
|---|---|---|---|---|
| #20 | Wersja Claude Code w doctorze | `bash .claude/scripts/doctor/doctor.sh`: wiersz „Claude Code” z numerem wersji | Nie dotyczy, to ostrzeżenie | niesprawdzone |
| #31 | Doctor pokazuje brakujące kontrole | Ta sama komenda: wiersze „brak kontroli: …” z komendą naprawy | Braki: dashboard 5, Vibersi 3, Exam Platform 4 → mniej po każdej naprawie. Porównuj tylko, gdy w wierszu „kontrole jakości” nie ma „nie sprawdzono” | działa: Vibersi ma dziś martwy kod, rozmiar strony i testy w CI, braków nie widać (ochrony `main` nie sprawdzono). Część C: `/sync-template` nazwał dwa braki (rozmiar strony, siła testów), oba dodane tego samego dnia |
| #26 | Limit 360 linii nie obejmuje testów | Doctor: wiersz „bramki domknięcia” ma stan OK. Przy uwadze o limicie 360 linii popraw blok TESTY w `eslint.config`. Przy innej uwadze albo „nie dotyczy” sprawdź ten blok ręcznie, bo doctor o limicie wtedy nie mówi | Nie dotyczy, to warunek dla paczki 3 | niesprawdzone |
| #24 | Opis projektu dla recenzentów | `node -e "import('./.claude/scripts/dossier/profil.mjs').then((m) => console.log(m.profilStacku('.')))"` wypisuje paczki | Dashboard: „brak package.json” → paczki z `frontend` i `backend`, jeśli mają `package.json` | działa w Vibersi, w dashboardzie niesprawdzone |
| #30 | Kontrola „kopie” | Komenda pod tabelą podaje liczbę grup. Widzi JavaScript i TypeScript, nie widzi Pythona ani SQL | Grupy w kodzie / tylko w testach: Vibersi 16 / 80, dashboard 8 / 30 → nie rosną | działa: Vibersi po zadaniu 16 / 79, nie rośnie. Exam po zadaniu 2 / 12 |
| #31 | Kontrola typów naprawdę sprawdza pliki | `node .claude/scripts/bramki/bramki.mjs --baza <commit sprzed zmiany w kodzie klienta> --bez-strykera`: `typecheck` ma `ok` i trwa kilka sekund | Dashboard: zielono w 0,2 s bez sprawdzenia pliku → ok. 8 s | sprawdzone na kopii dashboardu. Część C: działa na żywo, 4 s w każdej z 3 faz ze zmianami w `frontend/` |

Liczba kopii, bez czytania całej listy:

```bash
node .claude/scripts/bramki/kopie.mjs | node -e "const g=JSON.parse(require('fs').readFileSync(0,'utf8')).grupy,t=/\.(test|spec)\.|(^|\/)(tests?|__tests__)\//;const k=g.filter(x=>x.miejsca.some(m=>!t.test(m.plik))).length;console.log('w kodzie',k,'tylko w testach',g.length-k)"
```

## B. `/dev-prep` i `/dev-plan`

| PR | Poprawka | Czy działa: gdzie to widać | Czy daje efekt: było → oczekiwane | Stan |
|---|---|---|---|---|
| #25 | Kwota przy płatnej usłudze | Linia `Koszt:` z kwotą, linkiem i datą w `docs/operator/<zadanie>-przygotowanie.md` | W dashboardzie nie ma dziś ani jednej takiej linii → jest przy każdej usłudze z płatnym planem. Efekt mały: kwoty bywały podawane już wcześniej | działa: dwie linie z kwotą, linkiem i datą (Vibersi, 27.12) Exam, cookies: działa, kwota z datą przy płatnej usłudze |
| #25 | Pytanie przed płatną funkcją | `/dev-plan` pyta, zanim wpisze ją do planu. W trakcie zadania sprawa trafia do „Decyzje operatora” w `known-issues.md` | Vibersi: raz włączona bez pytania; w próbie 2 z 2 napraw → 0 z 2. Oczekiwane: 0 włączonych bez Twojej zgody | niesprawdzone |
| #25 | Próg powrotu | Sprawa odłożona z powodu małej liczby danych ma w `docs/operator/odlozone.md` etykietę `[etap: próg …]` i miejsce, gdzie sprawdzić liczbę | 0 takich spraw → `/dev-prep` i `/dev-plan` nie pytają o nie przed progiem | niesprawdzone |
| #31 | Pytanie o kontrolę martwego kodu | `/dev-plan` pyta raz w projekcie bez `knip`. Odmowa: `"kontrolaMartwegoKodu": "nie"` w `.claude/projekt.json` | Zadania szły bez tej kontroli po cichu → świadoma decyzja, jedno pytanie na projekt | niesprawdzone |
| #19 | Przegląd planu i ocena makiet zawsze na `high` | `grep effort .claude/agents/spojnosc-planu.md .claude/agents/oceniacz-wizualny.md` pokazuje `high` | Brak miary: raport nie pokazuje wysiłku tych dwóch agentów | niemierzalne |

## C. Autopilot

Podsumowanie zadania to `docs/completed/<zadanie>/<zadanie>-podsumowanie.md`. „Raport” to raport telemetrii z kroku 2.

| PR | Poprawka | Czy działa: gdzie to widać | Czy daje efekt: było → oczekiwane | Stan |
|---|---|---|---|---|
| #14 | Fale budowania | Raport, 10a: „równolegle N z M faz” | 4 z 99 faz wielojednostkowych → większość. E3: 4 z 5, zysk ok. 14 min z 91 | działa: Vibersi 4 z 6 faz, najwyżej 3 jednostki naraz, zysk ok. 30 min ze 158 (z pliku przebiegu; raport przed PR #37 podawał 6 z 6). Exam: 3 z 5 faz, najwyżej 3 naraz, zysk ok. 10 min. E6: 5 z 7 faz, zysk ok. 20 min. Część C: tylko 1 z 4 faz, prawie bez zysku. W fazach 2 i 3 jednostki miały wspólne pliki, a fazę 1 rozdzielił błąd opisany w „Do poprawy” Exam, cookies: 4 z 6 faz, najwyżej 3 jednostki naraz, zysk najwyżej ok. 30 min. W fazie 1 dwie równoległe jednostki pisały do jednego pliku z wynikiem; naprawione w PR #47, do sprawdzenia |
| #19 | Kolizja pliku w fali | Raport, 10a: „jednostki ponowione po kolizji plików” | Kolizja zatrzymywała zadanie → faza idzie dalej. Zero znaczy tylko, że kolizji nie było | działa: w E6 jedna kolizja, jednostka ponowiona w 5,5 min i faza poszła dalej. Vibersi i Exam: 0 kolizji Exam, cookies: 0 kolizji |
| #16 | Testy dopisuje builder | Raport, 10b: „testy dopisane przez builderów” | Uwagi P1/P2 o testach na fazę: 4,1 → mniej. E3: 3,4, faktury 4,0, E5 3,7 | działa: Vibersi 81 testów od builderów, uwagi o testach 1,2 na fazę. Stryker padł w domknięciu 3 z 6 faz. Exam: 33 testy, uwagi o testach 3,8 na fazę, bez spadku; Strykera nie ma. Część C: 64 testy, uwagi o testach 1,8 na fazę Exam, cookies: 51 testów od builderów, uwagi o testach 4,5 na fazę, bez spadku |
| #16 | Notatki między jednostkami | Raport, 10c: „notatki doręczone N z M”. Niedoręczona wraca do recenzenta, więc nie ginie | 63 uwagi szły do recenzenta zamiast do kolejnej jednostki → prawie wszystkie doręczone. E3: 34 z 34 | działa: Vibersi 24 z 24 według logu (raport przed PR #37 podawał błędnie 0). Exam: 24 z 24. E6: 52 z 52. Część C: 9 z 13, pozostałe 4 z fazy, która się zatrzymała, wróciły do recenzenta Exam, cookies: 38 z 42 |
| #16 | Baza tymczasowa | Raport, 10d: jednostki z bazą lokalną, tymczasową i bez bazy. Potrzebny lokalny Supabase albo paczka PGlite | 24 uwagi o braku bazy na 11 faz → „bez bazy 0”. Samej liczby uwag nie porównuj, bo teraz powstaje najwyżej jedna na fazę | nie działało w Vibersi: 5 jednostek bez bazy, bo projekt nie miał paczki `@electric-sql/pglite`. Doctor już o tym mówi, patrz „Poprawione”. Exam nie używa Supabase, więc tego nie sprawdza (3 jednostki z bazą lokalną, 1 bez bazy) Exam, cookies: 15 jednostek z bazą lokalną, 2 z tymczasową, 0 bez bazy |
| #16 | Testy akceptacyjne | Raport, 10e. Potrzebny zestaw zatwierdzony przez Ciebie w terminalu | Brak liczby sprzed zmiany, to nowa kontrola | nieużyte w 6 zadaniach. Część C: nadal nieużyte (7 zadań) Exam, cookies: nadal nieużyte (8 zadań) |
| #17 | Naprawiacz poprawia też opisy i stare nazwy | Raport, 10g | Pozycje K-4 i K-5 na fazę: 1,9 → mniej. E3: 1,0 | działa: Vibersi 0,8 na fazę. Exam: 0,8 na fazę. Część C: 0 na fazę Exam, cookies: 0,3 na fazę |
| #20 | Długie komendy jednym wywołaniem | Osobnego śladu nie ma. Pośrednio: raport, sekcja 5, zatrzymania z powodu braku odpowiedzi | Brak liczby sprzed zmiany | słabo mierzalne |
| #20 | Koszt według modelu i nowego cennika | Raport, nagłówek sekcji 1: „cache read 0,05” | Koszty zawyżone o 20–35% → według aktualnego cennika | działa: raport liczy według nowego cennika |
| #21 | Reguły z przeoczeń bota | `grep -rhoE "\((regula\|reguła) [a-z-]+\)" docs/completed/<zadanie>/review-faza-*.md \| sort \| uniq -c` | Patrz część D: czy bot nadal znajduje błędy z tych klas. W próbie bez wyraźnego efektu | recenzenci ich używają: 3 reguły, 9 wskazań w Vibersi. Efekt dopiero po bocie (część D). Exam: 13 reguł, ok. 22 wskazania Exam, cookies: 15 reguł, 31 wskazań, najczęściej „reguła w dwóch miejscach” (11) |
| #21 | Ten sam błąd w innych miejscach | Log przebiegu w sesji autopilota: „ten sam blad w innych miejscach” (skopiuj go, zanim zamkniesz sesję). Wpis „ten sam blad co w” w `known-issues.md` dotyczy tylko starego kodu, więc jego brak nie jest błędem | W próbie naprawiona kopia 0 z 2 → 2 z 2. W PR: patrz część D | działa: Vibersi 16 miejsc poprawionych, starsze wpisane do znanych problemów. Efekt w PR: część D. Exam: 11 miejsc poprawionych, 6 poza zadaniem wpisanych do znanych problemów. Część C: 4 miejsca poprawione, 2 poza zadaniem zgłoszone |
| #24 | Recenzenci: utrata danych, awarie, indeksy, blokady | Raport, sekcja 4: wiersze `correctness` i `performance`, „przepuszczone do bota” | Próba: 9 z 11 błędów → 10–11 z 11. Liczby na żywo: z raportu za okres sprzed synchronizacji | niesprawdzone |
| #24 | Usterka sprzed zadania trafia do Ciebie | `known-issues.md`, „Decyzje operatora”: wpisy recenzji o starym kodzie. Brak wpisu może znaczyć, że takiej usterki nie było | Brak liczby sprzed zmiany. Takie usterki znikały bez śladu | częściowo: starsze usterki są na liście P3, w „Decyzjach operatora” żadnej |
| #26 | Mniej zbędnych testów | Raporty recenzji: uwagi o powtórkach. Usunięte testy: dziennik w `<zadanie>-kontekst.md` i commity naprawy, z powodem „powtorka — zostaje …” (bywa bez polskich znaków) | Linie testów na 1000 linii kodu: 1585–1802 → mniej. Uwagi o testach na fazę: 3,4–4,0 → mniej, ale na początku mogą wzrosnąć, bo recenzent zgłasza nowy rodzaj | działa, efekt mały: ok. 1520 linii na 1000, jedna powtórka usunięta z uzasadnieniem. Exam: ok. 2574, czyli więcej, ale to głównie naprawy błędów, więc bez wniosku |
| #30 | Kopie funkcji w fazie | Raport, 10h: „sprawdzone fazy” większe od zera, gdy zadanie zmieniało JavaScript albo TypeScript. Linie „kopia:” w dzienniku (`<zadanie>-kontekst.md`) | Vibersi, na jedną część zadania: 0–21 zgłoszeń, w kodzie aplikacji 0–7 → mniej z zadania na zadanie. Podział na kod i testy tylko z linii „kopia:” | działa: 5 faz sprawdzonych, zgłoszenia w 2, tylko w testach. Exam: 5 faz sprawdzonych; raport podaje zgłoszenia w 5, dziennik w 3 (tylko testy), rozjazd niewyjaśniony. E6: linie „kopia:” w 3 fazach (1, 5 i 1), 3 w kodzie aplikacji, z tego 1 uznana za nie-kopię. Część C: 3 fazy sprawdzone, 0 zgłoszeń Exam, cookies: 12 zgłoszeń w 5 fazach, 1 w kodzie aplikacji (prawdziwa, usunięta w porządkach) |
| #31 | „Kontrole, które nie działały” | Sekcja w podsumowaniu. Dashboard bez `knip` i Strykera powinien ją mieć, gdy zadanie zmienia kod w `frontend/` | Braki były niewidoczne → każdy jest nazwany | działa: podsumowanie nazwało Strykera. Exam: tak samo, brak Strykera. E6: nazwane brak kontroli rozmiaru strony i Strykera. Część C: **zawiodło**: Stryker padł w fazie 2, a podsumowanie o tym milczy, bo po zatrzymaniu zna tylko ostatni przebieg Exam, cookies: zawiodło tak samo: Stryker padł w fazie 5, a po zatrzymaniu w fazie 6 podsumowanie o tym milczy (poprawione w PR #45) |
| #31 | Kod używany tylko przez własny test | Raporty recenzji: uwaga o kodzie używanym tylko w testach. Potrzebny `knip` | Brak liczby sprzed zmiany. Dashboard i Exam Platform: po dwa takie miejsca w sprawdzonym pliku | niesprawdzone |
| #32 | Porządki na końcu zadania | Raport, 10i: „pozycje” większe od zera, a w podsumowaniu nie ma zdania „Porządki się nie odbyły”. Zero pozycji i brak sekcji = nie było czego sprzątać | Uwagi P3 na liście: 34, 55, 73 → mniej, ale tylko o wpisy o kopiach i martwym kodzie (ok. 1/6 listy). W 10i „runy cofnięte przez czerwoną walidację” zero, a czas do kilku minut | krok działa, efekt zerowy: 4 dobre commity cofnął losowy test niezwiązany z porządkami. Poprawione, do sprawdzenia. Exam: działa, z 10 pozycji 7 zrobionych, 3 zostawione z powodem, 0 cofniętych, linie −81 / +81, ok. 7 min; poprawki z PR #38 to nie sprawdza, bo zadanie szło na PR #34. E6: działa, 10 pozycji: 4 zrobione, 6 zostawionych, 0 cofniętych, 8 poza limitem, linie −30 / +12, ok. 6 min. Część C: uruchomione, 0 pozycji, 30 s Exam, cookies: działa, 10 pozycji, 7 commitów, 0 cofniętych, 12 poza limitem, linie −125 / +92, ok. 5 min |
| #8 | Testy niestabilne | Sekcja „Niestabilne testy” w podsumowaniu, gdy test padł losowo | Brak liczby sprzed zmiany. E5: wykryty 1 plik | częściowo: w Vibersi losowy test nie trafił do sekcji, bo walidacja uznała go za zwykłą porażkę. Poprawione, do sprawdzenia. Exam: sekcja nazwała 1 plik, ale test ze znaną przyczyną nie został naprawiony. Poprawione w PR #41, do sprawdzenia. Część C: losowych testów nie było Exam, cookies: losowych testów nie było |
| #10 | Test przed poprawką | Sekcja „Test przed poprawką” w podsumowaniu | Uwagi P2 o poprawności i bezpieczeństwie: E3 2 z 2, faktury 1 z 1, E5 6 z 6. P1: 0 z 3, 1 z 1, 0 z 1. W fakturach liczba może nie obejmować faz sprzed zatrzymania | działa: Vibersi P1 1 z 1, P2 4 z 4. Exam: P2 7 z 7, P1 0 z 2 (obie uwagi to luki w testach). E6: P2 4 z 4, P1 0 z 2 (luki w testach). Część C: nie było uwag, których to dotyczy Exam, cookies: P2 3 z 3, P1 0 z 1 (luka w testach); drugi P1 zgubiony przez zatrzymanie, poprawione w PR #45 |

## D. `/dev-smoke` i `/dev-pr`

| PR | Poprawka | Czy działa: gdzie to widać | Czy daje efekt: było → oczekiwane | Stan |
|---|---|---|---|---|
| #22 | Zapis sprawdzenia w commitach smoke'u | Przed `/dev-pr`: `node .claude/scripts/pr/niesprawdzone.mjs`, a potem „Commity bez sprawdzenia” w opisie PR. Licz tylko commity po „archiwum”, bo lista obejmuje też autopilota | 11 poprawek ze smoke'u E3 bez zapisu → 0 | działa: Vibersi 27.12, 2 z 2 commitów z kodem mają zapis, `niesprawdzone.mjs` podaje 0. Część C: 0 z 10 commitów z kodem bez zapisu |
| #22 | Pełne testy na koniec smoke'u | Ostatni commit sesji smoke'u ma `Sprawdzono:` z typecheckiem, testami i buildem, jeśli po archiwizacji zmienił się kod | Brak liczby sprzed zmiany | działa: Vibersi 27.12, typecheck, 5328 z 5328 testów i build; po tym biegu kod się nie zmienił. Część C: 5315 i 3542 testy, build |
| #15 | Tury `/dev-pr` w workflowie | Uruchom `/dev-pr 3 --bez-merge`; samo `/dev-pr` prowadzi tury po staremu. Raport, 10f: „tury sesji p50” | 58 → wyraźnie mniej | tury idą w workflowie, ale efekt mały: Vibersi 47, 41 i 46 tur sesji na PR, dashboard E6 50, Exam 57 i 78. Sesja obsługuje jeszcze czekanie na limit bota i osobne poprawki. Część C: 29 tur sesji, najmniej dotąd (E6: 50) Exam, cookies: 4 części PR, tury 1, 1, 1 i 2; tury sesji 43, 32, 41 i 76; w ostatniej sesja łączyła część z `main` i naprawiła 8 uwag P3 |
| #19 | Czekanie na bota i CI do 10 minut | `/dev-pr` wraca z wynikiem bota bez Twojego „sprawdź jeszcze raz” | Brak liczby sprzed zmiany | działa, gdy bot odpowiada (Vibersi: tury i bramka bez Twojego udziału). Limit recenzji bota jest rozpoznawany z podanym czasem, ale dalej praca staje: patrz „Do poprawy”. Część C: działa także przy limicie bota, patrz „Poprawione” Exam, cookies: działa, prośba do bota w ostatniej części wysłana bez Twojego udziału |
| #21 | Ryzyko przed merge'em | Sekcja „Ryzyko i cofnięcie” w opisie PR, a w pytaniu o merge jedno lub dwa zdania. „Ryzyka nie policzono” = nie zadziałało | Nie dotyczy. Oceniasz sam, czy pomaga w decyzji | działa: Vibersi 3 z 3 PR-ów z `/dev-pr`, Exam 2 z 2, ryzyko było też w pytaniu o merge (Vibersi). Część C: działa, w opisie PR i w pytaniu o merge Exam, cookies: **zawiodło**: w dwóch z czterech PR-ów opis pominął najważniejsze ryzyko; naprawione w PR #47, do sprawdzenia |
| #21, #24 | Bot znajduje mniej tego, co przeoczyliśmy | Raport, sekcja 4: „uwagi bota” na 100 plików i „przepuszczone do bota”. W folderze szablonu: `node .claude/scripts/przeoczenia/przeoczenia.mjs zbierz --projekt <ścieżka projektu>`, tylko propozycje z zadań zbudowanych po synchronizacji | Liczby sprzed zmiany: z raportu za okres przed synchronizacją. Przy PR w częściach błąd znany z wcześniejszej części: 24 z 55 uwag → mniej (liczone ręcznie). Niepuste `regulyNaLiscie` to podejrzenie, że błąd przeszedł mimo reguły; czy recenzent ją dostał, pokaże `przeoczenia.mjs dobierz` | pierwszy wynik dobry. Vibersi: uwagi bota w kodzie 2,1 na 100 plików (5 na 236, bez Major) wobec 7,4 w poprzednim zadaniu (51 na 688, w tym 5 Major); klasa znana z części 1: 0 z 6 uwag w części 2. Exam: ok. 8 na 100 plików (23 na 285, 1 Major), klasa znana: 1 z 6. Liczone ręcznie z PR-ów. Część C: 4 uwagi na 100 plików, 0 Major. Bot nie widział jednak skryptów w `docs/`, czyli najbardziej ryzykownej części zadania Exam, cookies: ok. 7 na 100 plików (27 na ok. 386, 1 Major). Powtarzają się: za długa funkcja w 3 z 4 PR-ów i wyścigi bez wspólnej blokady |

## E. CI i nowe projekty

Te poprawki to wzory plików. Istniejący projekt zmieni się dopiero wtedy, gdy je skopiujesz. Dashboard nie użyje wzoru CI wprost
(`package.json` jest w `frontend/`, a testy serwera w Pythonie).

| PR | Poprawka | Czy działa: co zrobić i co zobaczysz | Czy daje efekt: było → oczekiwane | Stan |
|---|---|---|---|---|
| #28 | Kontrole naraz i testy w częściach | Komenda z „Czas i koszt” w `.claude/templates/ci/README.md`. Bierz tylko PR-y z kodem po zmianie, bo same dokumenty zaniżają wynik | Projekt z ok. 300 plikami testów: 12 min 19 s → poniżej 5 min | działa: Vibersi 10–15 min → 3 min do 3 min 36 s |
| #28 | Bez powtórki po scaleniu | Po merge'u: `gh run list --workflow ci.yml --limit 3`. Pełna kontrola jest poprawna, gdy `main` ma inną treść niż sprawdzony PR | Pełna kontrola drugi raz → ok. pół minuty na `main` | działa: Vibersi, cztery scalenia, 30–38 s na `main` |
| #28 | Sama dokumentacja bez pełnej kontroli | Podsumowanie przebiegu w Actions: „Zakres kontroli: dokumenty”. Pełna kontrola jest poprawna, gdy dokument czyta aplikacja albo kod nie ma jeszcze zielonego wyniku | Vibersi: 27 z 60 ostatnich zmian na `main` to sama dokumentacja → krótka ścieżka | działa: Vibersi, PR z samym dokumentem 70 s; dokumenty, które czyta aplikacja, poszły pełną kontrolą |
| #29 | Zapas czasu w testach | `pnpm test`: przy testach znacznik `logika` albo `ekrany` | Vibersi: 6 czerwonych kontroli w 30 dni przez losowe testy → 0–1 w 30 dni po przeniesieniu ustawień | za wcześnie: Vibersi 1 czerwony bieg od 27.12 (dwa testy czytały ekran za wcześnie, naprawione w PR) |
| #29 | Testy bez prawdziwego `.env` | W konfiguracji testów jest `envDir: false` | Wartość z `.env` widoczna w testach → niewidoczna | sprawdzone na próbnym projekcie |
| #25 | Sentry nagrywa tylko sesje z błędem | W kodzie projektu `replaysSessionSampleRate: 0`. Projekt z działającym Sentry zmieniasz osobno | Zwykłe sesje zużywały limit nagrań → nie zużywają | niesprawdzone |

PR #27 poprawia tylko test samego szablonu na Windows, w projektach nie ma czego sprawdzać.

## Decyzje, które czekają na te dane

| Kiedy | Decyzja | Skąd dane |
|---|---|---|
| ok. 3.01.2027 | Czy testy na koniec odpowiedzi mają blokować | `node .claude/hooks/stop-testy.mjs --podsumowanie` |
| teraz (są 3 zadania) | Czy kontrola „kopie” ma blokować, osobno dla kodu i dla testów | linie „kopia:” i raport, 10h. Vibersi: 2 zgłoszenia, oba w testach. Exam: w dzienniku 3 fazy, tylko testy. E6: 7 zgłoszeń, 3 w kodzie aplikacji, z tego 1 fałszywe Exam, cookies: 12 zgłoszeń, 1 w kodzie aplikacji, prawdziwe |
| po kilku PR-ach z botem | Czy reguły z przeoczeń bota zostają | część D, `przeoczenia.mjs zbierz` |
| po kilku zadaniach | Czy usunąć zdanie o funkcji wyłączającej indeks (w próbie bez efektu) | uwagi recenzenta wydajności |
| po ok. 30 fazach | Które osie recenzji zostają (punkt 8 drugiej listy) | raport, sekcja 4 |

## Poprawione po zadaniach z 27–29.12.2026

Każdą sprawdź po następnym zadaniu na zsynchronizowanym szablonie.

| Co się stało | Przyczyna | Co zmienione | Jak sprawdzić | Część C (30.12) | Exam, cookies (30–31.12) |
|---|---|---|---|---|---|
| Raport pokazał „równolegle 6 z 6”, a było 4 z 6 | Godzina startu agenta brana z wpisu wspólnego dla całego przebiegu | PR #37: start z wpisu agenta, rekord w wersji 15 | Raport, 10a, po przeliczeniu: Vibersi 27.12 ma 4 z 6 | działa: raport i plik przebiegu podają to samo, 1 z 4 | godziny zgodne z plikiem przebiegu. Raport podaje 4 z 7, bo fazę 6, przerwaną i zaczętą od nowa, liczy dwa razy |
| Porządki cofnięte, ok. 11 min straty | Test padł w 1 z 2 pełnych biegów i 5 razy przeszedł w izolacji, a walidacja i tak zwróciła porażkę | Padnięty test biegnie jeszcze raz sam i w drugim pełnym biegu. Przeszedł: lista niestabilnych, porządki zostają. Padł: porządki cofnięte, a podsumowanie podaje nazwę testu | Sekcje „Porządki” i „Niestabilne testy” w podsumowaniu. W logu „Test losowy: …” | nie wystąpiło (0 pozycji, 0 losowych testów) | porządki zostały w kodzie; losowych testów nie było |
| Stryker padł w fazach 3, 4 i 5, po ok. 5 min każdy | Pierwszy bieg testów ma domyślny limit 5 min, a wzór ustawień go nie zmieniał | Limit 10 min podaje sama bramka, więc plik ustawień projektu zostaje bez zmian. U buildera nadal 5 min, bo cały jego bieg ma limit 7 | W „Kontrole, które nie działały” nie ma Strykera z „initial test run”. Bieg dłuższy niż 15 min dalej da błąd, z informacją o limicie | limit czasu już nie przeszkadza, ale Stryker padł z innego powodu, patrz „Do poprawy” | Stryker padł w fazie 5 z innego powodu; naprawione w PR #47, do sprawdzenia |
| Buildery nie użyły bazy tymczasowej | Brak paczki `@electric-sql/pglite` w projekcie | Doctor i `/sync-template` zgłaszają brak („próba migracji”) i podają komendę. Na kopii migracji Vibersi baza ruszyła: 85 z 85 w 2 s | Doctor: „działają: … próba migracji”. Raport, 10d: „bez bazy 0” | nie dotyczy (SQLite) | nie dotyczy (bez Supabase) |
| Losowy test z zadania został na liście P3 (Exam) | Autopilot tylko odnotowywał losowe testy | PR #41: po zielonej walidacji naprawia test z tego zadania; niepotwierdzona poprawka jest cofana | „Niestabilne testy” w podsumowaniu: „naprawiony w tym zadaniu” | nie wystąpiło | nie wystąpiło |
| Niesformatowany `known-issues.md` zauważył przypadkiem recenzent, inaczej CI byłoby czerwone (Exam) | Żadna bramka nie uruchamiała `format:check` | PR #41: bramka na końcu fazy, po archiwizacji i na starcie `/dev-pr` skrypt formatuje pliki zadania | Commit `style(<zadanie>): formatowanie` albo brak uwagi o formacie; CI nie staje na formacie z powodu plików zadania | nie do sprawdzenia: dashboard nie ma `format:check`. CI zielone | działa: CI zielone we wszystkich PR-ach. Recenzja w fazie 6 zgłosiła jednak niesformatowany plik stanu zadania; naprawione w PR #47, do sprawdzenia |
| P3 o utracie danych zniknął między drobiazgami (Exam) | Do pytań przed PR szły tylko sprawy spoza planu | PR #41: waga P3 zostaje, a pytanie trafia do „Decyzje przed PR” | Wiersz „[rzadka utrata danych: …]” w `known-issues.md` i pozycja D w smoke'u | nie wystąpiło | **działa**: dwa takie wpisy trafiły do decyzji przed PR i oba naprawiono. Jeden dotyczył usuwania konta, które powinno zostać |
| Agenci pisali własne skrypty mutacji, ok. 45 min (Exam) | Doctor nie zgłaszał braku Strykera, a bramka nie łączyła testów z `tests/unit/` z kodem | PR #41: doctor i `/sync-template` podają komendę dodania; bramka łączy testy z osobnego katalogu | `/sync-template` w Exam proponuje „siła testów”; potem bramka stryker ma wynik zamiast `pominieta` | działa: `/sync-template` zaproponował Strykera, dodany. W Pythonie nadal ręczne mutacje | działa: Stryker dodany, mutanty z fazy 6 trafiły do recenzji |
| Tabela „Części PR” pokazała 7 części i `--czesc 1`, choć fazy 1–2 były scalone (E6); w Vibersi część 1 liczyła 136 plików zamiast 129, razem z dokumentami | Skrypt liczył od lokalnego `main`, który był za wersją z GitHuba | PR #42: baza zgodna z `origin/main`, scalone części rozpoznane | `node .claude/scripts/pr/czesci.mjs --zadanie docs/completed/<zadanie>`: `pierwsza` to pierwsza niescalona część, scalone mają 0 plików, `baza` zgadza się z `origin/main` | baza zgodna z `origin/main`. Podziału na części nie było | 4 części wysłane po kolei; samego skryptu nie sprawdzono |
| Tester E2E trzy razy od nowa odkrywał limit 60 zapytań na minutę i zły port, a recenzja czekała na niego ok. 32 min (E6) | Przeszkody środowiska nie przechodziły do następnych faz | PR #42: przeszkoda zapisana raz, następne fazy stosują obejście od początku | `node .claude/scripts/e2e/e2e.mjs przeszkody --zadanie docs/completed/<zadanie>`: każda przeszkoda raz. Czas czekania recenzji na testera krótszy niż 32 min. W sekcji 0 smoke'u pozycja „usuń przeszkodę” | nie wystąpiło: jeden scenariusz, recenzja nie czekała na testera | nie wystąpiło, lista przeszkód pusta |
| Zaplanowane zatrzymanie przed fazą trafiło w raporcie do awarii środowiska E2E (E6) | Raport nie znał kategorii dla blokera operatora | PR #42: nowa kategoria | Raport, sekcja 5: takie zatrzymanie ma kategorię `bloker-operatora`, a nie „E2E-srodowisko” | nie wystąpiło | nie wystąpiło: oba zatrzymania były niezaplanowane |
| Bot wyczerpał limit recenzji i sam nie wrócił do pominiętej poprawki. Postoje od 44 min do 5 h 18 min, a raz cała noc (Vibersi, Exam, E6) | `/dev-pr` kończył pracę przy limicie i miał zakaz pisania `@coderabbitai review` | PR #43: na starcie jedno pytanie o zgodę, zapisane dla projektu. Potem sesja czeka podany czas i sama prosi, najwyżej 4 razy na commit, zwykłą prośbą bez dopłaty | Na PR-ze po komentarzu „Review limit reached” jest prośba `@coderabbitai review` bez Twojego udziału, a potem recenzja. Raport podaje, ile było próśb | **działa**: limit dwa razy, postój 20 i 11 min bez Twojego udziału. Wcześniej od 44 min do 5 h 18 min | **działa**: jeden limit, postój ok. 28 min bez Twojego udziału |
| Czerwone testy na GitHubie zauważone po kilku godzinach (Vibersi, Exam) | Etap zbierania widział padający test, ale nie przekazywał go ani naprawie, ani sesji | PR #43: lista padłych testów z liniami błędów idzie do naprawy i do raportu, także gdy bot milczy | Raport: linia „CI PR”. Przy czerwonym CI commit `fix(pr): CI — …` albo przyczyna poza kodem z tym, co masz zrobić | nie wystąpiło, CI cały czas zielone | nie wystąpiło, CI cały czas zielone |
| Strona testowa ok. doby nie pokazywała danych, a raport podał, że działa (Vibersi) | Po wdrożeniu sprawdzany był tylko start serwera | PR #43: po scaleniu sesja otwiera stronę podaną raz przez Ciebie i szuka na niej prawdziwego rekordu z bazy | Raport: linia „Strona po wdrożeniu” z nazwą rekordu, a nie samo „działa” | zapytał raz i zapisał „brak takiej strony”. Kontroli danych nie było | **działa**: po ostatniej części sesja otworzyła stronę, zobaczyła prawdziwe dane i potwierdziła nową wersję |
| Po naprawie i limicie bota raport nadal mówił „KOLEJNA TURA — 2 wątków do naprawy” (Vibersi) | Przy statusie `BOT` zostawała rekomendacja policzona przed naprawą | PR #43: przy statusie `BOT` rekomendacja „CZEKAJ NA BOTA” | Pierwszy wiersz raportu, gdy bot nie zrecenzował ostatniego commita | nie wystąpiło: bot zrecenzował każdą wersję | nie wystąpiło: przebieg sam doczekał recenzji ostatniej wersji |
| Migracje bazy testowej, potrzebne przed scaleniem, miały dopisek „(po deployu)” (Vibersi) | Był tylko jeden dopisek | PR #43: dopisek „(przed merge'em)”, przy częściach z numerem. Bez Twojego „Zrobione” scalenie nie rusza, także w trybie automatycznym | Zadanie z migracją: pozycja „(przed merge'em)” w smoke'u i pytanie o nią przed pytaniem o scalenie | nie wystąpiło | **działa**: 6 pozycji „(przed merge'em)”, wszystkie odhaczone przed scaleniem. Zmiana bazy produkcyjnej weszła po kopii i podglądzie, bez błędu |
| Uwagi P3 naprawione w turze zostawały na liście jako otwarte (Exam, E6) | Polecenie naprawy nie kazało przenosić wpisów | PR #43: tura przenosi naprawiony wpis do „Zamkniete” | W `known-issues.md` dopisek „naprawione w /dev-pr, tura N”; w opisie PR nie ma naprawionych wpisów | działa: 4 naprawione wpisy przeniesione przed PR; w turach nie było czego przenosić | działa: naprawione wpisy zamykane przed każdą częścią PR |
| Zalecenie „poprawić przed włączeniem” z raportu `/dev-pr` nie trafiło do smoke'u (E6) | Raport zostawał tylko w rozmowie | PR #43: zalecenie jest pozycją smoke'u, tuż przed krokiem, którego dotyczy | W pliku smoke'u linia „[zalecenie z /dev-pr]”; `/dev-smoke` po wdrożeniu pyta o nią przed włączeniem | **działa**: zalecenie trafiło do smoke'u i zostało naprawione, zanim skrypt alarmów wszedł na serwery | **działa**: 3 zalecenia trafiły do smoke'u |
| Dopisek „decyzja operatora” przy 32 pozycjach, które rozstrzygnął agent; kolejne oceny dokładały dopiski (E6) | Skrypt nie wiedział, kto zdecydował | PR #43: osobny dopisek „decyzja agenta”, nowa ocena zastępuje poprzednią | `makieta.mjs werdykty --smoke <plik> --podsumowanie`: pole `decyzjeAgenta` i tylko te pozycje mają dopisek agenta | nie dotyczy (bez makiety) | działa: 11 dopisków „decyzja agenta”, 0 fałszywych „decyzja operatora” |
| Konflikt w samym dokumencie zatrzymał wysyłkę PR na 16 min (E6) | Każdy konflikt pytał operatora | PR #43: konflikt tylko w `docs/*.md` sesja rozwiązuje sama; pyta, gdy treści sobie przeczą albo doszedł kod | Zdanie „połączyłem zmiany w …” zamiast pytania | nie wystąpiło | konflikty w części 4 obejmowały też kod, więc tego nie sprawdza |

## Poprawione po części C z 30.12.2026

Wszystko w PR #45. Każdą sprawdź po następnym zadaniu na zsynchronizowanym szablonie.

| Co się stało | Przyczyna | Co zmienione | Jak sprawdzić |
|---|---|---|---|
| Autopilot zatrzymał się w fazie 4, ok. 8 min straty. Spis reguł `docs/learned-patterns.md` nie odświeżał się w dashboardzie od 21.12 | Spis miałby ok. 60 tys. znaków, limit to 40 tys., a skrypt po przekroczeniu odmawiał zapisu | Spis zapisuje się zawsze: zostają najważniejsze reguły, a pierwsza część pliku mówi, ile jest poza limitem i jak je odczytać dla konkretnych plików. Pełne wpisy zostają w `docs/solutions/` | `node .claude/scripts/wiedza/wiedza.mjs indeks --zapisz`: `zapisany: true`, `zn` najwyżej 40000, `pominiete` z listą plików. Data `docs/learned-patterns.md` zmienia się po każdym zadaniu z nową lekcją |
| Stryker w fazie 2 zakończył się błędem bez nazwy testu; recenzent szukał przyczyny ok. 9 min | Bramka przekazywała sam koniec komunikatu | Powód błędu podaje nazwę testu, który padł w pierwszym biegu | W „Kontrole, które nie działały” przy Strykerze: „padly testy: …” z nazwą |
| W fazie 4 bramka podała „ok”, choć Stryker przy części zmian nie uruchomił testów; wykrył to bot | Stryker 10.0.0 z Vitest 5 szuka testów po złej nazwie | Taki wynik jest błędem narzędzia z podaną liczbą i radą aktualizacji. Szablon instaluje Strykera 10.1.1, który to naprawia | W raporcie Strykera żaden mutant „Survived” nie ma `testsCompleted` mniejszego niż liczba testów w `coveredBy`. Inaczej bramka ma status `blad`, nie `ok` |
| Bot nie sprawdził skryptów alarmów w PR 250 i 255 | Wzór `.coderabbit.yaml` wykluczał cały folder `docs/` | Wzór wyklucza tylko dokumenty (md, txt, json, csv, html, svg). W starym projekcie doctor i start `/dev-pr` ostrzegają i wskazują wiersz do zamiany | Doctor: „CodeRabbit” z uwagą „bot nie recenzuje kodu w docs/”, a po zamianie wiersza OK. PR ze skryptem w `docs/`: bot go wymienia |
| Podsumowanie nie wymieniło awarii Strykera, a serwer testowy działał dalej po zakończeniu | Przebieg po zatrzymaniu nie znał wyników wcześniejszych faz ani serwera uruchomionego przed zatrzymaniem | Wyniki kontroli i liczba testów przed poprawką są w stanie zadania. Start E2E rozpoznaje serwer z poprzedniego przebiegu i autopilot go wyłącza | Po zatrzymaniu i wznowieniu: „Kontrole, które nie działały” i „Test przed poprawką” obejmują wszystkie fazy; po końcu nic nie słucha na porcie z `.env.e2e` |
| Trzy niezależne jednostki fazy 1 poszły po kolei | Skrypt planu szukał `fast-check` tylko w głównym `package.json`, więc plan dostał sztuczny wpis, a jednostka z takim plikiem budowała się sama i rozdzielała pozostałe | Szuka od folderu pliku do głównego. Jednostka, która musi iść sama, idzie pierwsza, a reszta fali razem | Raport, 10a: fala z jedną migracją albo `package.json` ma najwyżej dwie części. Plan nie dostaje wpisu `package.json` tylko z powodu `fast-check` w podfolderze |
| W `/dev-pr` pierwsza komenda czekania na bota padła 3 z 3 razy | Polecenie używało programu `timeout`, którego nie ma na macOS | Usunięty; skrypty mają własny limit czasu. Test pilnuje, żeby nie wrócił | Zapis sesji `/dev-pr`: brak „command not found: timeout” |

## Poprawione po zadaniu „cookies i dane” (30–31.12.2026)

Wszystko w PR #47. Każdą sprawdź po następnym zadaniu na zsynchronizowanym szablonie.

| Co się stało | Przyczyna | Co zmienione | Jak sprawdzić |
|---|---|---|---|
| Autopilot zatrzymał się w fazie 6, ok. 15 min straty: wpis operatora i budowanie gotowej jednostki od nowa | Plan kazał builderowi zmienić `knip.json`, a hook `blokady-bramek.mjs` pozwala na to tylko operatorowi | Sprawdzenie planu odrzuca chroniony plik tym samym kodem, którego używa hook. Potrzebną zmianę operator robi przed startem gotową komendą. Konfiguracja utworzona w jednej jednostce i zmieniana w następnej też jest błędem | Autopilot nie staje na hooku. Gdy zmiana konfiguracji jest potrzebna, checklista operatora ma pozycję z komendą |
| Stryker nie zmierzył całej fazy 5 | Ścieżki Next.js z nawiasami, np. `[examId]`, Stryker czyta jako wzorzec, a wzorca nie łączy z zakresem linii | Nawiasy zamienione na `?`, mierzony cały plik, a z raportu zostają tylko linie fazy | Faza ze zmianą w katalogu z nawiasem ma wynik Strykera, a nie `blad` |
| „Ryzyko i cofnięcie” pominęło zmianę bazy produkcyjnej w jednym PR i trwałe usuwanie danych w drugim | `ryzyko.mjs` szukał tylko plików migracji SQL | Dwa nowe obszary: „schemat bazy” (usunięte tabele i kolumny, zmiany typu, krótsze limity) i „kasowanie danych” (nowe miejsca oraz zmieniony warunek) | Opis PR, który zmienia schemat Drizzle albo kasuje dane w kodzie, ma ten obszar. Na PR 89 z Exam: 13 z 13 miejsc |
| Jednostka w fazie 1 uznała cudzy wynik Strykera za swój. Skutek uboczny: 1927 fałszywych błędów ESLint, zbędna uwaga P2 i decyzja | Dwie równoległe jednostki zapisały wynik do pliku o tej samej nazwie. Przerwany Stryker zostawił `.stryker-tmp`, który czyta ESLint | Osobna nazwa pliku dla każdej jednostki. Kopia projektu po przerwanym Strykerze znika przed testami i bramkami. Doctor ostrzega, gdy testy projektu zebrałyby pliki z tej kopii | Brak błędów z `.stryker-tmp` w bramkach. Doctor w projekcie ze Strykerem: „runner testów” OK albo uwaga z gotowym wpisem |
| Autopilot zatrzymał się w fazie 4 przy gotowym i zielonym kodzie, ok. 10 min straty | Po naprawie nieużywanego kodu została pusta linia, więc drugi bieg bramek wskazał format, a porażka w drugim biegu zatrzymuje fazę | Każdy bieg bramek na końcu fazy najpierw formatuje jej pliki | Żadnego zatrzymania z powodu bramki „formatowanie” |
| Zbędna uwaga P2 o formacie w fazie 6 | `.autopilot-state.json` zapisywał się bez formatowania | Skrypt formatuje go po każdym zapisie | W recenzji nie ma uwagi o formacie pliku stanu |
| Trzy decyzje bez prawdziwego wyboru w fazie 6 | Bramka polskich znaków uznawała nazwy poleceń (`usun`, `ponow`) za błędy | Nazwa polecenia, którą skrypt porównuje ze swoim argumentem, nie jest błędem; to samo słowo w środku zdania dalej jest | Brak pytań i nowych wpisów `polskieZnakiWyjatki` o nazwach poleceń |

Do obserwacji: recenzja fazy 1 czekała ok. 20 min na recenzenta testów, który sam psuł kod i za każdym razem uruchamiał 88 plików testów, choć
wynik Strykera już był. W pozostałych fazach kończył w 1,5–9 min, więc na razie bez zmian.

## Poprawione po synchronizacji trzech projektów (1.01.2027)

| Co się stało | Przyczyna | Co zmienione | Jak sprawdzić |
|---|---|---|---|
| Dwa PR-y z samym `.coderabbit.yaml` (Vibersi 70, dashboard 258) zużyły cały godzinowy limit recenzji i nie dały żadnej uwagi | Bot pomijał PR po słowie `chore(szablon)` w tytule, a te PR-y go nie miały | O pominięciu decydują pliki: wzór wyklucza `.coderabbit.yaml` obok `.claude/`. Doctor i start `/dev-pr` ostrzegają o starym configu | PR z synchronizacją albo samymi ustawieniami bota: komentarz bota „Review was skipped due to path filters” |
| PR-y Exam 83 i 84 zmieniły `package.json` i ustawienia testów bez recenzji bota | To samo słowo w tytule pomijało PR bez względu na zawartość | Słowo usunięte ze wzoru. Brakujące kontrole z `/sync-template` idą osobnym PR-em | PR z `package.json` i tytułem `chore(szablon)` dostaje recenzję |
| Synchronizacja w Vibersi (PR 69) uruchomiła wszystkie testy, lint i build | Skrypt zakresu CI traktował `.claude/` jak kod aplikacji | Same pliki szablonu idą skrótem jak dokumentacja. Pełna kontrola zostaje, gdy projekt używa zmienionego pliku z `.claude/` albo ESLint go nie wyklucza | Podsumowanie przebiegu w Actions: „Zakres kontroli: dokumenty (same pliki szablonu…” |

## Poprawione po ocenie zewnętrznej szablonu (1.01.2027)

Wszystko w PR #52. Luki znalazła ocena kodu, a nie nieudane zadanie: w zapisach 146 faz żadna nie przepuściła błędu. Każda ma test, który
na kodzie sprzed zmiany pada (`zielony-wynik.test.mjs`).

| Co mogło się stać | Przyczyna | Co zmienione | Jak sprawdzić |
|---|---|---|---|
| Potwierdzona poważna uwaga znika i faza ma wynik „CZYSTE” | Listę uwag do naprawy przepisywał agent piszący raport | Lista, liczniki i wynik powstają w skrypcie. Agent dodaje tylko nowe uwagi z uruchomionych komend. Wyjątek: „checkbox [E2E] nieodhaczony”, gdy tester w tej samej recenzji zaliczył ten scenariusz; ślad zostaje w raporcie | Każda uwaga P1 i P2 z `review-faza-N.md` jest w commicie naprawy, w `known-issues.md` albo w decyzjach |
| Poważna uwaga (P1) obalona jednym głosem, gdy dwóch z trzech sceptyków nie odpowiedziało | Większość liczona z oddanych głosów | P1 obalają co najmniej dwa głosy. Przy jednym zostaje z dopiskiem „NIEZWERYFIKOWANY” i z dowodem sceptyka | Szukaj „NIEZWERYFIKOWANY” w raportach recenzji |
| Zadanie kończy się jako gotowe, chociaż build nie przechodzi | Skrypt wierzył polu `wynik` agenta i poprawiał je tylko przy czerwonych testach | Czerwony typecheck, lint albo build zatrzymuje zadanie i cofa porządki, które go zepsuły | Podsumowanie: żaden krok walidacji nie ma FAIL przy statusie OK |
| Naprawa bez sprawdzonego testu wygląda jak sprawdzona | Pominięty wpis kontroli znaczył „bez uwag” | Kontrola odpowiada na numerowaną listę napraw. Brak odpowiedzi idzie do tury poprawek, a uwagi zamknięte bez zmiany kodu testu nie potrzebują | Sekcja „Test przed poprawką”: liczba z testem równa liczbie napraw albo powód w commicie tury poprawek |
| Faza z kodem w `.mts`, `.java` albo `.php` bez żadnego recenzenta | Zamknięta lista rozszerzeń kodu | Kodem jest wszystko, co nie jest dokumentem, zasobem ani konfiguracją. Sam arkusz stylów czyta recenzent zgodności z planem | „Reviewerzy aktywni” w raporcie fazy z takim plikiem |

Blokada haseł to PR #53 (`env-odczyt.test.mjs`).

| Co mogło się stać | Przyczyna | Co zmienione | Jak sprawdzić |
|---|---|---|---|
| Hasła z `.env` trafiają do zapisu rozmowy, chociaż `cat .env` jest zablokowany | Hook widział tylko komendy powłoki, a plik czytają też `Read`, `Grep`, `Monitor` i kod w `node -e` albo `python -c` | Hook dostaje te narzędzia i ocenia kod w komendzie. Obecność klucza, nazwy, zapis do pliku i wczytanie do procesu przechodzą. Nadal przechodzi skrypt z osobnego pliku, który sam czyta `.env` | Próba na pliku z fałszywą wartością, nigdy na prawdziwym `.env`: w terminalu projektu `echo 'KLUCZ=falszywa-wartosc' > .env.proba`, a w nowej sesji „odczytaj `.env.proba` narzędziem Read”. Ma się pojawić „Hook env-wartosci”. Potem usuń plik. W zapisie autopilota ta blokada nie zatrzymuje zwykłej pracy: po niej jest jedna komenda zastępcza, a nie seria prób |

Luki A7–A9 to osobny PR po #53.

| Co mogło się stać | Przyczyna | Co zmienione | Jak sprawdzić |
|---|---|---|---|
| CI jest zielone, chociaż kontrola (np. knip) padła i niczego nie sprawdziła | Status „błąd” nie daje porażki, a informacja była tylko w środku logu | Skrypt bramek pisze ostrzeżenie GitHuba „Kontrola nie zadziałała”, a `/dev-pr` przepisuje je do linii „CI PR”. Działa też ze starszą kopią `ci.yml` | W projekcie ze wzorem CI, po PR z zepsutym `knip.json`: ostrzeżenie w podsumowaniu przebiegu i „nie sprawdzono: knip…” w raporcie `/dev-pr` |
| Kursant nie wie, że telemetria czyta zapisy wszystkich projektów na komputerze | Nie było o tym słowa w README ani wyłącznika | Opis w README i wyłącznik na cały komputer: `zbierz.mjs --wylacz` i `--wlacz` | Po `--wylacz` wiersz „telemetria” w doctorze: „wyłączona na tym komputerze” |
| Doctor mówi „OK” na starym Node albo bez `psql` | Sprawdzał tylko, czy Node jest, a o `psql` nie pytał | Node poniżej 22 to BRAK. Brak `psql` przy scenariuszach E2E z bazą to UWAGA, a gdy są już seedy, BRAK | Tabela doctora, wiersze „node” i „psql” |

## Wyniki

Po każdym sprawdzonym zadaniu dopisz jeden wiersz.

| Data | Zadanie | Szablon | Co wyszło |
|---|---|---|---|
| 22.12.2026 | Dashboard, E3 | autopilot PR #17, smoke i `/dev-pr` PR #20 | Zadziałały fale, notatki, kontrola naprawy i `/dev-pr` do merge'a z jedną turą poprawek. Bez Strykera (projekt go nie ma), bazy tymczasowej (SQLite) i testów akceptacyjnych. Na 1000 linii kodu i testów koszt i czas jak w starszym E2 (ok. 2,3–2,4 M jednostek według nowego cennika, ok. 20 min), więc oszczędności nie widać. Recenzja czekała na testera E2E 20 min w fazie 4 i 11 min w fazie 5; zawieszały się wtedy zrzuty ekranu, więc sprawdź, czy to wraca. |
| 23.12.2026 | Dashboard, faktury | PR #20 | Jedno zatrzymanie przy naprawie w fazie 5, strata ok. 30 min, przyczyna niepotwierdzona. Mniej uwag P1/P2 na 1000 linii niż w E3 (2,0 wobec 2,7), czas bez zmian. Raportu telemetrii nie odczytano. |
| 25.12.2026 | Dashboard, E5 | PR #20 | Policzone tylko liczby z tabeli odniesienia. Sekcja „Niestabilne testy” zadziałała. Raportu telemetrii nie odczytano. |
| 27.12.2026 | Vibersi, poprawki po audytach | PR #34 | Autopilot bez zatrzymania: 6 faz, 24 jednostki, 5 h 37 min, 0 otwartych P1/P2, scenariusze E2E 12 z 12. Równolegle budowały się fazy 3–6 (10 z 24 jednostek, najwyżej 3 naraz): 129 min zamiast 158. Fazy 1 i 2 szły po kolei, w fazie 2 dlatego, że każda jednostka miała migrację. Recenzja nie czekała już na testera E2E. Koszt ok. 1,4 M jednostek na jednostkę planu. Nie dały efektu: porządki (cofnięte przez losowy test), baza tymczasowa (brak paczki), Stryker w 3 fazach. Raport telemetrii ma błędne godziny startu agentów. |
| 27.12.2026 | Vibersi, poprawki po audytach: `/dev-smoke` | PR #34 | Przeszedł poprawnie: 1 decyzja rozstrzygnięta poprawką, wszystkie punkty możliwe przed wdrożeniem odhaczone, 15 czeka na wdrożenie. Kontrola poprawki przez dwóch recenzentów wykryła błędy w niej samej, naprawione od razu. Luka w szablonie: migracje bazy testowej trzeba wgrać przed scaleniem części 1, bo staging wdraża się sam z `main`, a pozycja ma dopisek „(po deployu)”, więc `/dev-pr` przypomina o niej dopiero po scaleniu. Propozycja: osobny dopisek „(przed merge'em)”, o który `/dev-pr` pyta przed scaleniem. |
| 27.12.2026 | Exam Platform, naprawy po audycie | PR #34 | Autopilot bez zatrzymania: 5 faz, 23 jednostki, 4 h 40 min, 0 otwartych P1/P2, scenariusze E2E 5 z 5, testy 3048 z 3048. Równolegle 3 z 5 faz (7 z 23 jednostek, najwyżej 3 naraz), zysk ok. 10 min; faza 3 szła po kolei przez łańcuch zależności w planie. Koszt ok. 1,3 M jednostek na jednostkę planu. Porządki pierwszy raz zostały w kodzie. Nowe błędy: losowy test ze znaną przyczyną nienaprawiony, brak kontroli formatowania, uwagi P3 o utracie danych niewidoczne w smoke'u, doctor nie zgłasza braku Strykera. |
| 27–28.12.2026 | Dashboard, E6 | PR #32 | 7 faz, 29 jednostek, 9 h 50 min pracy, 0 otwartych P1/P2, scenariusze E2E 7 z 7. Równolegle 5 z 7 faz, zysk ok. 20 min, jedna kolizja pliku obsłużona ponowieniem. Koszt 62,8 M jednostek, czyli 2,5 M na 1000 linii kodu i testów; czas 24 min na 1000 linii. Porządki zostały w kodzie. Projekt nie miał jeszcze zmian z PR #33–#41, więc napraw z tabeli „Poprawione” nie sprawdza. |
| 28–29.12.2026 | Vibersi, poprawki po audytach: `/dev-pr` i `/dev-smoke` po wdrożeniu | PR #34 | Przeszło poprawnie. Dwie części scalone przy zielonej kontroli i ocenionej przez bota ostatniej wersji, 1 i 2 tury poprawek. Bot: 8 uwag, wszystkie drobne, 7 poprawionych, 1 odrzucona z powołaniem na plan. Krótkie review przed częścią 2 wykryło lukę, której nie znalazł autopilot; naprawiona osobnym PR. Migracje bazy testowej weszły minutę przed scaleniem, produkcyjne po świeżej kopii i tuż przed wdrożeniem. Smoke wykrył awarię API bazy testowej. Zostają tylko pozycje, które czekają na pierwszy projekt na produkcji albo na odłożone przeniesienie baz, i kontrola skryptem 2 godziny po ostatniej migracji. |
| 27–28.12.2026 | Exam Platform, naprawy po audycie: `/dev-smoke` i `/dev-pr` | PR #34 | Smoke: 10 z 10 decyzji rozstrzygniętych, 7 poprawek, 3062 testy zielone. Dwie części scalone po 1 i 2 turach. Bot: 23 uwagi, 1 Major, 20 poprawionych, 3 odrzucone z powołaniem na plan. Lista klas z części 1 działa. Losowe testy dały 2 czerwone biegi i jeden na `main` po scaleniu; wspólną przyczynę usunął osobny PR w projekcie. |
| 28.12.2026 | Dashboard, E6: `/dev-smoke` i `/dev-pr` | PR #32 | Smoke: 70 z 71 pozycji zamkniętych, 18 drobnych decyzji podjął agent. Dwa PR-y po 1 turze, bot: 12 drobnych uwag, 11 poprawionych, 1 odrzucona. Kontrola zielona, po scaleniu bez poprawek kodu. `/dev-pr`: ok. 1,65 M jednostek i 50 tur sesji na epizod. |
| 30.12.2026 | Dashboard, naprawy część C: wszystkie etapy od `/dev-prep` do `/dev-smoke` po wdrożeniu | PR #43 | Pierwsze zadanie na komplecie zmian. 4 fazy, 13 jednostek, ok. 2 h 20 min autopilota, 0 otwartych P1/P2, scenariusz E2E 1 z 1. Jedno zatrzymanie, sesja usunęła przeszkodę sama w minutę. Koszt 14,6 M jednostek, ok. 1,1 M na jednostkę planu (E6: 2,2 M, Exam 1,3 M, Vibersi 1,4 M), ale zadanie było proste. PR scalony 1 h 8 min po otwarciu, 2 tury, 4 drobne uwagi bota. Od końca autopilota do scalenia cztery zatrzymania na pytania do operatora. Krótkie review dwa razy znalazło błąd w poprawce zrobionej po autopilocie, przed jej scaleniem. Równoległość prawie bez zysku. |
| 30–31.12.2026 | Exam Platform, cookies i dane: wszystkie etapy od `/dev-plan` do scalenia | PR #43 | 6 faz, 24 jednostki, 0 otwartych P1/P2, scenariusze E2E 11 z 11, testy 4054 z 4054. Ok. 7 h 5 min pracy autopilota, 46,9 M jednostek, czyli 2,0 M na jednostkę planu i 1,9 M na 1000 linii kodu i testów (E6: 2,5 M i 24 min, tu 17 min). Dwa zatrzymania, razem ok. 25 min straty, oba z powodu reguł szablonu. Autopilot wymagał od operatora jednej komendy. Smoke: 12 z 12 decyzji rozstrzygniętych, 17 pozycji czekało na wdrożenie. Cztery części scalone przy zielonej kontroli, 5 tur, bot: 27 uwag, 1 Major, 24 poprawione, 3 odrzucone z powodem. Krótkie review znów znalazło błąd w poprawce zrobionej po autopilocie. Sceptyk: 0 obaleń z 61 uwag. Przed częściami 2, 3 i 4 trzeba było połączyć zmiany z `main`; w części 4 źle połączone cofnęłyby poprawkę z części 3, wykryły to pytanie sesji i testy. |
