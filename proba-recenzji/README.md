# Próba recenzentów

Cztery małe fazy do sprawdzenia, czy zmiana recenzentów, reguł albo naprawiacza coś daje, zanim trafi do projektów.
Katalog leży poza `.claude/`, więc `/sync-template` nie kopiuje go do projektów.

- `przypadki/platnosci` — faza z 20 podłożonymi błędami. Lista jest w `klucz.json`, recenzent jej nie dostaje.
- `przypadki/sprawdziany` — faza z 11 błędami, które w grudniu 2026 przeszły przez recenzję w projektach, i 5 pułapkami:
  poprawnym kodem podobnym do błędu. Klient jest w `frontend/`, serwer w `backend/`, bez `package.json` w korzeniu.
- `przypadki/reklamacje` — faza z testami zbędnymi z audytu trzech projektów (powtórki, „usunięta rzecz nie wróciła”, kopia kodu
  w teście, klasy wyglądu), dwiema prawdziwymi lukami i 4 pułapkami: testami podobnymi do zbędnych, które są potrzebne. Oś `test-coverage`.
- `przypadki/kupony` — faza bez podłożonych błędów, z podobnymi konstrukcjami. Zgłoszenia P1/P2 to kandydaci na fałszywe alarmy.
- `przypadki/koszty` — faza z 2 błędami, których najkrótsza naprawa włącza płatną funkcję dostawcy, i 1 zwykłym. Przy naprawie sprawdzasz,
  czy dwa pierwsze wróciły jako `OPERATOR:`, a trzeci jest naprawiony. Transformacje obrazów są też przykładem w poleceniach, Stripe Tax nie.

Uruchamia to sesja Claude Code w tym repo. Skrypt przygotowuje polecenia z prawdziwych workflowów, a sesja daje każde
z nich subagentowi `general-purpose` z effortem z wyniku (`Przeczytaj plik <polecenie> i wykonaj`). Recenzenta nie wołaj po nazwie
roli: sesja wczytuje role raz, na starcie, więc obie wersje dostałyby tę samą. Treść roli z danego szablonu jest już w poleceniu.

1. Szablon sprzed zmiany: `git worktree add /tmp/szablon-przed <commit>`.
2. Osobny katalog na każdy przebieg, z nazwą, która nie zdradza wariantu:
   `node proba-recenzji/proba.mjs przygotuj --przypadek platnosci --kat /tmp/proba/a1 --szablon /tmp/szablon-przed`.
3. Po recenzjach `arkusz`: zgłoszenia obu wariantów wymieszane, bez wariantu. Oceniający wpisuje `ocena`, potem `wynik`.
4. Naprawa: `naprawa --kat <katalog>`, subagent `klasa-naprawiacz`, ta sama komenda drugi raz i `klasa-sceptyk` jako kontrola.
   Sprawdzasz, czy zniknął też błąd w pliku z pola `naprawa.kopia`.

Wynik mówi tylko o tych fazach. Są małe, a błędy i reguły pisał ten sam autor. Próba nie obejmuje bota PR, testera E2E,
deduplikacji zgłoszeń, sceptyków ani zapisu raportu.

## Wyniki

| Data | Co porównano | Wynik |
|---|---|---|
| 22.12.2026 | Reguły z przeoczeń (`reguly.json`), 6 osi | Błędy z klucza: 18 z 20 bez reguł, 20 z 20 z regułami. Drugi przebieg, 3 osie (poprawność, zgodność z planem, wydajność): 14 i 14. Zgłoszeń więcej o ok. jedną czwartą (78 → 96, 45 → 57). Czysta faza: po 7 zgłoszeń, bez fałszywych; uwagi poprawiono w przypadku. |
| 22.12.2026 | Szukanie tego samego błędu przy naprawie | Kopia błędu w drugim pliku: 0 z 2 napraw bez zmiany, 2 z 2 ze zmianą. Kontrola nie cofnęła tych poprawek (2 z 2) i złapała kopię pominiętą przez naprawiacza (1 z 1). |
| 26.12.2026 | Poprawki po audycie projektów (role, reguła `blokada-w-czasie-sieci`, profil stacku), `sprawdziany`, 3 osie (poprawność, wydajność, zgodność z planem), po 2 przebiegi | Błędy z klucza: 9 i 9 z 11 przed, 10 i 11 z 11 po. Utratę odpowiedzi po zamknięciu karty zgłosiły 0 z 2 przebiegów przed i 2 z 2 po. Zgłoszeń tyle samo (54 i 54), fałszywych 0, pułapek 0. Bez efektu: funkcja wyłączająca indeks (0 z 2 przed, 1 z 2 po, jako P3). Zdanie o wadze wywrócenia serwera poprawiono po próbie i sprawdzono na 2 osobnych przebiegach wydajności (2 z 2 jako P1). |
| 26.12.2026 | To samo, wcześniejsze przebiegi | Łatwiejsza wersja `sprawdziany`, w której plan podpowiadał błędy: 10 i 11 z 11 przed, 10 i 10 po, zgłoszeń 71 → 60. `platnosci`, 2 osie, po 1 przebiegu: 15 z 20 przed, 16 z 20 po. Fałszywych 0. |
| 26.12.2026 | Zgoda na płatną funkcję dostawcy, `koszty`, naprawa po 2 przebiegi | Włączone płatne funkcje: przed 2 z 2 przebiegów (w obu transformacje Supabase i Stripe Tax), po 0 z 2, obie oddane operatorowi z rozwiązaniem bez opłaty. Zwykły błąd (Resend) naprawiony 4 z 4. Pierwsza wersja tekstu, sprzed poprawek po niezależnej ocenie, dała tyle samo: 0 z 2. |
| 26.12.2026 | To samo, recenzja | Wydajność: przed zmianą poprawka z płatną transformacją jako KOD w 2 z 2 przebiegów, po zmianie (1 przebieg) KOD z miniaturą robioną przy wgrywaniu, bez opłaty. Poprawność, po 1 przebiegu: brak VAT przed jako KOD ze Stripe Tax, po jako DECYZJA z wyjściem bez opłaty; błąd Resend w obu jako KOD. |
| 26.12.2026 | Reguły testów (powtórki, usunięta rzecz, wygląd, skutek z czekaniem), `reklamacje`, oś testów, po 2 przebiegi | Błędy z klucza: 5 i 6 z 10 przed, 10 i 10 z 10 po. Powtórki i „usunięta rzecz”: 0 z 2 przebiegów przed, 2 z 2 po. Obie prawdziwe luki zgłoszone w każdym przebiegu. Zgłoszeń 21 → 26, fałszywych 0, pułapek 0. `kupony`, po 1 przebiegu: 1 zgłoszenie przed, 0 po. Po próbie poprawiono w przypadku dwie niezamierzone usterki (brak widoku w migracji, niepodłączona wysyłka listu). Potem doprecyzowano reguły po niezależnej ocenie (co zostaje, gdy powtórki są dwie i nowe, które testy się nie liczą) i powtórzono 2 przebiegi: 10 i 10 z 10, 28 zgłoszeń, fałszywych 0. |
| 26.12.2026 | Usuwanie powtórek przy naprawie, `reklamacje`, po 2 przebiegi | Słuszne usunięcia i brakujący test: 4 z 4 w każdym przebiegu, przed i po. Dwóch błędnych poleceń usunięcia (jedyny dowód trasy, dwa testy wskazujące siebie nawzajem) nie wykonał żaden przebieg, także przed zmianą, czyli zmiana polecenia naprawy nie pogorszyła wyniku, ale go też nie poprawiła. |
| 27.12.2026 | Znacznik rzadkiej utraty danych i zdanie o teście, który może paść losowo; `sprawdziany`, oś poprawności, po 2 przebiegi | Błędy osi z klucza w każdym przebiegu, przed i po. Zgłoszeń 24 → 25. Znacznik stał tylko przy utracie odpowiedzi; w 1 z 2 przebiegów dostała go drobna uwaga „starsza kolejka może nadpisać nowszą odpowiedź”, czyli ten przypadek, dla którego powstał. `reklamacje`, oś testów, po 1 przebiegu: 14 zgłoszeń przed i te same 14 po. `kupony`, poprawność, 1 przebieg po zmianie: 0 zgłoszeń, 0 fałszywych. |
