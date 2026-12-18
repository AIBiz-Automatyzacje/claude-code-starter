# Krótszy odbiór po autopilocie, etap 1 — wersja dla operatora

Plan techniczny (dla Claude'a): `docs/plans/2026-12-18-001-feat-krotszy-odbior-etap-1-plan.md`.
Skąd się wziął: `docs/reviews/2026-12-18-skrocenie-odbioru-po-autopilocie.md` (dane, debata trzech modeli, Twoja decyzja).

## Po co to robimy

W AA Exam lista odbioru miała 135 punktów, z czego 117 to porównywanie ekranu z makietą. To była Twoja praca, bo szablon
zabraniał agentowi oceniać wygląd. Po tym etapie agent ocenia ekrany sam, a Ty dostajesz kilka decyzji i krótką próbę kontrolną.

## Co się zmieni dla Ciebie

**Odbiór (`/dev-smoke`).** Logujesz się raz w oknie przeglądarki, które otworzy sesja. Agent sam przechodzi wszystkie ekrany
z makietami, we wszystkich stanach i szerokościach. Różnice grupuje według przyczyny: w AA Exam 63 różnice miały 6 przyczyn.
Oczywiste usterki naprawia sam. O resztę pyta Cię raz na grupę: popraw, zostaw jak jest albo odłóż. Jedna odpowiedź zamyka
wszystkie ekrany tej grupy.

**Próba kontrolna.** Na końcu odbioru dostajesz do 18 losowych ekranów, które agent uznał za zgodne. Narzędzie makiet pokaże
tylko je, nie całą listę. Jeśli znajdziesz w próbie błąd, to znak, że agent coś przeoczył, i wtedy dostajesz do obejrzenia
resztę stanów tego ekranu. Próbę można odłożyć, ale nie da się jej zgubić: wraca przy następnym odbiorze.

**Autopilot.** W każdej fazie dochodzą dwie automatyczne kontrole: nachodzenie elementów i przewijanie w bok przy siedmiu
szerokościach okna oraz teksty bez polskich znaków. Usterka jest naprawiana w tej samej fazie. Uwagi, które agenci budujący
zapisują „do podjęcia”, przestają ginąć: recenzent rozlicza każdą, a nierozliczone trafiają do Ciebie jako decyzja.

**Pomiar.** Raport telemetrii pokaże, ile razy i na jak długo odbiór i PR czekały na Ciebie oraz ile kosztowała ocena wyglądu.
Na Twoje polecenie („zmierz pominięcia”) sesja sprawdzi też, ile celowo podłożonych usterek agent wykrywa.

## Kolejność prac

1. Ocena wyglądu w odbiorze. Po tej fazie możesz przejść pierwszy odbiór nowym sposobem.
2. Pomiar: czas Twoich zatrzymań, koszt oceny, podłożone usterki.
3. Kontrole szerokości i polskich znaków w fazach autopilota.
4. Uwagi agentów budujących w autopilocie.

Fazy 1–2 i 3–4 są od siebie niezależne. Zmiana samego autopilota jest na końcu, bo jest najbardziej ryzykowna.

## Co przyjąłem sam (do przejrzenia)

Recenzenci planu zgłosili 63 uwagi w trzech turach i 12 luk w przepływach. Wszystkie rozstrzygnąłem według ich rekomendacji.
Poniżej te, które zmieniają coś dla Ciebie. Jeśli coś Ci nie pasuje, napisz „zmień punkt N na …”.

1. Narzędzie makiet dostaje tryb „tylko punkty do obejrzenia”. To jedyna zmiana w samym narzędziu.
2. Logujesz się raz na konto, w oknie otwartym przez sesję. Agent nie czyta haseł z plików; logowanie bez Ciebie to etap 3.
3. Ekrany, których agent nie umiał sprawdzić (np. stan ładowania), dają jedno pytanie na powód: „Obejrzę sam” albo „Odłóż”.
   Agent nigdy nie uzna za zgodny ekranu, którego nie sprawdził.
4. Kliknięcie „Odstępstwo OK” w próbie liczy się jako przeoczenie agenta, tak samo jak zgłoszony błąd.
5. Podkładanie usterek do pomiaru dzieje się tylko na Twoje polecenie, w plikach projektu, i jest cofane automatycznie.
   Gdyby sesja padła w trakcie, następne `/dev-smoke` albo `/dev-pr` zacznie od cofnięcia usterek.
6. Warunek przejścia do etapu 2 nie porównuje czasu z dawnymi odbiorami, bo tamtych nie da się policzyć tą samą miarą.
   Warunek to: wszystkie poważne podłożone usterki wykryte i zero przeoczeń w próbach z trzech odbiorów. Czas oceniasz sam z raportu.
7. Gdy agent budujący zgłosi „nie sprawdziłem, bo nie było środowiska”, trafia to na listę odbioru jako pozycja, którą sesja
   odbioru wykonuje sama. Nie dostajesz o to pytania.
8. Autopilot śledzi „uwagi do podjęcia” i „następne kroki”. Zwykłe odchylenia od planu (ok. 200 na zadanie) recenzent czyta
   raz, w fazie, w której powstały, bez śledzenia każdego z osobna.
9. Tekst celowo zapisany bez polskich znaków i celowy układ (np. przyciski bez odstępu) nie zatrzymują przebiegu. Trafiają
   do „Decyzji przed PR”, a Twoje „Zostaw” zapisuje wyjątek na przyszłość.
10. Gdy przegląd szerokości się nie odbył albo nie zmierzył jakiejś trasy, dostajesz o tym pozycję na liście odbioru.
    Brak pomiaru nie wygląda jak brak usterek.
11. Zrzuty z oceny zostają poza repozytorium. Do repozytorium trafiają tylko zrzuty ekranów z różnicą.
12. Poprawki wyglądu zrobione w odbiorze przechodzą krótkie review dwóch recenzentów jeszcze w odbiorze, przed próbą.

## Czego ten etap nie robi

- Ocena wyglądu w każdej fazie autopilota (Twoja decyzja z 2026-12-18) to etap 2, po wyniku próby.
- Logowanie bez Ciebie, lokalne sprawdzanie części PR i kontrole produkcji to etap 3.
- Wersja mobilna szablonu (Expo): wygląd nadal oceniasz Ty.

## Dwa zastrzeżenia

- Ostatnie 10 poprawek planu nie przeszło już kolejnej tury recenzji. Procedura ogranicza je do trzech, bo każda następna
  znajduje coraz drobniejsze warianty tych samych spraw (33 uwagi, potem 20, potem 10).
- Automatyczny kontroler planu zgłasza sześć błędów tego samego rodzaju: pliki autopilota są dłuższe niż 360 linii. To jego
  ograniczenie, bo te pliki z założenia są jednym długim plikiem. Dlatego nie przygotowałem zadania dla autopilota. Ten plan
  i tak powinien być wykonany w sesji, krok po kroku, bo zmienia pliki, z których autopilot korzysta w trakcie pracy.

## Co po wdrożeniu faz 1 i 2

1. `/sync-template` w projekcie z makietami.
2. Pierwszy odbiór nowym sposobem; na końcu napisz sesji „zmierz pominięcia”.
3. Po trzech odbiorach raport telemetrii i decyzja o etapie 2.
