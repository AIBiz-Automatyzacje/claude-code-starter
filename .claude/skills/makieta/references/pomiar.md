# Pomiar pominięć oceny wyglądu

Pomiar mówi, ile znanych usterek przepuszcza rola `oceniacz-wizualny`: skrypt podkłada je w plikach ekranów, rola ocenia te ekrany,
a Ty porównujesz jej wynik z kluczem. Robi go sesja `/dev-smoke`, tylko na polecenie operatora („zmierz pominięcia”), po próbie
kontrolnej i po commicie listy odbioru, bo na ten czas kod projektu jest celowo zepsuty.

Opis stoi poza slotem odbioru, bo slot czyta też rola: gdyby wiedziała o pomiarze, szukałaby usterek inaczej niż zwykle.
`U` = `node .claude/scripts/makieta/usterki.mjs`. Kroki „Logowanie”, „Ocena” i `<katalogStanu>` opisuje slot odbioru
(`.claude/skills/dev-smoke/references/stack.md`, sekcja „Punkty wizualne”).

1. **Wybór.** Najwyżej cztery rodziny ekranu z punktami zgodnymi według roli i pliki komponentów, które te ekrany pokazują w stanach
   z listy odbioru. Aplikacja działa z tego drzewa, a okno sesji jest zalogowane (zamknięte otwórz jak w kroku „Logowanie”).
2. **Podłożenie.** `U podloz --zadanie <zadanie> --pliki <ścieżka,ścieżka>` podaje liczbę usterek krytycznych i drobnych oraz ścieżkę
   klucza. Mniej niż trzy krytyczne nie dadzą wyniku: cofnij (krok 6) i wybierz więcej plików. Do cofnięcia niczego nie commitujesz i tych
   plików nie zmieniasz; git celowo nie pokazuje w nich zmian. Przy zbudowanym serwerze przebuduj aplikację teraz i po cofnięciu.
3. **Potwierdzenie.** Przeczytaj `mutacje` z klucza i każdą sprawdź w oknie sesji ustawionym na rozmiar ocenianego punktu (pole `okno`
   z listy punktów), odczytem skutku ze strony: tekst inny niż w `przed`, element niewidoczny, inna wartość stylu, a przy „tekst ucięty”
   `scrollWidth` większe od `clientWidth`. Sama klasa w kodzie strony skutku nie potwierdza. Numery usterek, których skutku nie widać
   w żadnym z tych okien, podasz w `--niepotwierdzone`. Zostały mniej niż trzy krytyczne: cofnij i zacznij od kroku 1 z innymi
   plikami.
4. **Ocena.** Te same rodziny, ta sama rola i to samo polecenie co w kroku „Ocena”, tylko katalog zrzutów to
   `<katalogStanu>/ocena-2/<numer>`, a odpowiedzi roli zapisujesz obok nich: z `ocena/` wznowiona sesja czyta prawdziwe różnice.
   O pomiarze w poleceniu nie wspominasz. Werdyktów z tego przebiegu nie zapisujesz do listy odbioru.
5. **Porównanie.** Usterka jest wykryta, gdy rola zgłosiła różnicę na tym samym elemencie i tego samego rodzaju. Różnicę spoza klucza
   zanotuj i sprawdź po cofnięciu; prawdziwa dostaje wiersz w tabeli grup i idzie dalej jak każda grupa.
6. **Wynik i cofnięcie.** `U wynik --klucz <klucz> --wykryte <numery> --niepotwierdzone <numery>` (nic nie wykryto: `--wykryte brak`;
   wszystkie potwierdzone: bez drugiej flagi), zaraz potem `U cofnij --klucz <klucz>`. `czyste: true` i puste `komunikat` znaczą, że
   pliki nie mają zmian, a usterek nie ma też na gałęziach. Niepuste `komunikat`: zrób, co mówi, i powtórz polecenie. Kod 1 znaczy, że
   ktoś zmienił plik: cofnij linie z pola `mutacje` ręcznie i uruchom polecenie z `--recznie`. Przerwany pomiar też kończysz
   cofnięciem. W trakcie pomiaru nie uruchamiaj drugiej sesji `/dev-smoke` ani `/dev-pr` w tym repo: jej strażnik cofnąłby usterki.
7. **Dla operatora.** Wynik w postaci „krytyczne 5/5, drobne 3/5”, rodzaje pominiętych usterek i zastrzeżenie: rola czyta pliki
   projektu, więc prawdziwy odsetek pominięć może być wyższy. Przy mniej niż trzech potwierdzonych krytycznych powiedz, że pomiar nie
   rozstrzyga. Zmieniony dokument ustaleń zacommituj jawną ścieżką, jak w sekcji 5 `/dev-smoke`.
