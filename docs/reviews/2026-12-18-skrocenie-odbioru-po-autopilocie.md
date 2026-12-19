# Skrócenie odbioru po autopilocie — dane i propozycje (2026-12-18)

Notatka z analizy na prośbę operatora: odbiór (smoke) po autopilocie zajmuje za dużo ręcznej pracy.
To materiał wejściowy do planu zmian w szablonie, nie plan.

## Dane

### Wszystkie listy odbioru (39 list, 10 projektów, `docs/operator/*-smoke.md`)

- Razem 1204 punkty, z tego 244 wizualne (linia z `visual-diff/<ekran>-figma.png`) = 20%.
- Punkty wizualne ma 14 list; w zadaniach z makietami to 20–87% listy (vibersi etap 3: 21/40, etap 4: 24/42,
  aa-exam E3: 117/135).
- Listy bez makiet też są długie (gramywpadla 90, oferty-online 57, Nawykometr 52), ale od 2026-11-11 (`/dev-smoke`,
  commit 16f4d84) przechodzi je agent, a człowiek wchodzi tylko przy wyjątkach.
- Jedyna duża grupa, którą szablon nadal oddaje człowiekowi w całości: punkty wizualne.

### aa-exam, zadanie e3-design-strona-glowna

- Lista: 135 punktów, 117 wizualnych (makieta × 2 szerokości × stany: dane, ładowanie, błąd, pusto, motyw ciemny).
- Autopilot zostawił 40 zrzutów aplikacji na 117 makiet (część zrzutów przerwana limitem 30 s, stany inne niż podstawowy
  nie były fotografowane).
- Archiwum 2026-11-10, lista nadal otwarta 2026-12-18 (38 dni).
- 2026-12-18 operator kazał agentowi porównać wszystko samemu. Wynik
  (`aa-exam/docs/operator/2026-11-10-e3-design-strona-glowna-makiety-ustalenia.md`):
  - 117 punktów: 54 zgodne, 48 różni się jedną wspólną przyczyną (przełącznik motywu z napisem zamiast ikony), 15 ma inne różnice;
  - 63 różnice = 6 grup przyczyn (G1–G6): 4 grupy do poprawki, 2 świadome odstępstwa;
  - przy okazji 5 błędów poza wyglądem (N1–N5), w tym błąd obecny na produkcji (lista uczestników pokazuje 0 podejść);
  - 8 równoległych przebiegów w jednej sesji; koszt w tokenach niezmierzony.
- Wcześniejszy ręczny smoke (2026-11-27) znalazł: nachodzenie elementów na tablecie (szerokość spoza makiet) i brak polskich
  znaków w adminie. Brak polskich znaków wrócił 2026-12-18 w innych plikach (N2).

### Przyczyna w szablonie

1. `.claude/agents/feature-tester-e2e.md`, sekcja „Makiety”: tester robi zrzut, ale każda para dostaje finding OPERATOR
   („ocenę zgodności z makietą robi człowiek”).
2. `.claude/skills/dev-smoke/SKILL.md`, sekcja 4: „ocena punktów wizualnych” jest wyjątkiem dla człowieka;
   `references/stack.md` każe czekać na decyzje operatora w `/makieta`.
3. Buildery UI (`feature-builder-ui-figma.md`) nie oglądają własnego ekranu: brak zrzutu i porównania z makietą po zbudowaniu.
4. Stany ekranu (ładowanie, błąd, pusto, motyw ciemny) nie mają w autopilocie przepisu na wywołanie.

### Narzędzie przeglądarki (agent-browser 0.31.1, sprawdzone `--help`)

Jest: `network route <url> --abort|--body`, `offline`, `media dark|light`, `viewport`, `device`, `styles`,
`diff screenshot --baseline`. Brak gotowego opóźnienia odpowiedzi (stan ładowania trzeba wywołać inaczej, np. `eval`).

## Weryfikacja pierwszej odpowiedzi (Opus, ta sama sesja)

| Teza | Werdykt |
|---|---|
| Wygląd jest oddany człowiekowi regułami szablonu | potwierdzona (3 miejsca + builder bez zrzutu) |
| „Agent rozstrzygnął 59 punktów, ok. 5 wymagało decyzji” | błędna: 117 porównanych, 63 z różnicami, 6 grup, większość do poprawki |
| „Bez utraty jakości” | za mocna: wiemy, co agent znalazł, nie wiemy, co pominął (brak próby kontrolnej) |
| „Problem to porównania z makietami” | prawda dla zadań z makietami; w skali wszystkich list to 20% punktów |
| „Nie wiadomo, czy narzędzie umie blokować zapytania” | sprawdzone: umie |
| Galeria 117 par dla człowieka | słabsza niż tabela grup różnic; narzędzie `/makieta` już pokazuje pary |
| Skrypt kontroli kolorów i fontów | nadal sensowny, niższy priorytet (złapałby część G3) |

## Propozycje (kolejność = stosunek zysku do kosztu)

1. **Agent ocenia punkty wizualne w `/dev-smoke`, wynik to grupy różnic.** Zdjąć wyjątek dla człowieka; agent robi zrzuty
   wszystkich stanów, porównuje, grupuje różnice po przyczynie w kodzie i pyta operatora o grupy (jak „Decyzje przed PR”).
   Format już zadziałał 2026-12-18 (117 punktów → 6 decyzji). Zmiana mała: dwa pliki skilla + opis procedury.
2. **Porównanie z makietą w autopilocie, w fazie, która buduje ekran.** Różnica staje się findingiem i idzie do fixa w tym
   samym runie; do odbioru trafiają tylko sprawy do decyzji. Wymaga: przepisu na stany, naprawy przerywanych zrzutów,
   pomiaru kosztu (review to już 66% tokenów runu).
3. **Kontrole skryptem, których makieta nie obejmuje:** przegląd szerokości 320–1440 (przewijanie w bok, nachodzenie,
   ucięty tekst), teksty interfejsu bez polskich znaków.
4. **Zatwierdzony zrzut jako wzorzec.** Po akceptacji ekranu zrzut zostaje w repo; kolejne zadania porównują aplikację
   z własnym wzorcem (`diff screenshot --baseline`), więc do przeglądu idą tylko ekrany, które się zmieniły.
   Wymaga stałych danych testowych; ryzyko fałszywych alarmów do sprawdzenia na jednym projekcie.
5. **Próba kontrolna.** Przez pierwsze 2–3 zadania operator ogląda w `/makieta` losowe 10 ekranów uznanych za zgodne;
   wynik decyduje, czy próba zostaje.

Zostaje dla człowieka: decyzje o grupach różnic, fizyczny telefon, prawdziwa skrzynka pocztowa, produkcja i deploy.
Do sprawdzenia: czy symulator iOS (Safari) pokryje część pozycji „[fizyczne urządzenie]”.

## Wynik debaty trzech modeli (2026-12-18, skill drugi-model, 3 rundy)

Uczestnicy: Claude Opus 5.5 (A), Gemini 4 Carbon (B), GPT-6.3 Astra (C); runda 1 i 2 na namyśle high, runda 3 na medium.
Prowadzący (sesja główna) nie zajmował stanowiska. Zapisy rozmów: `~/.local/share/drugi-model/rozmowy/`
(`261218-1204-opus-dc5c`, `261218-1204-carbon-97b4`, `261218-1204-astra-1321`).

### Uzgodnione przez całą trójkę

1. Pomiar: każde zatrzymanie operatora w `/dev-smoke` i `/dev-pr` zapisane z przyczyną i czasem; baza to istniejąca
   telemetria (`raport.mjs` liczy dziś koszt i liczbę wiadomości operatora, bez czasu i przyczyn). Liczone też usterki po merge'u.
2. Skrypty bez oceny obrazu od razu w fazach autopilota: szerokości 320–1440 px (przewijanie w bok, nachodzenie, próg
   odstępu), teksty bez polskich znaków. Znalezisko idzie do naprawy w tej samej fazie.
3. Domknięcie uwag agentów budujących (`odchylenia`, `nastepneKroki`): autopilot naprawia to, co mieści się w planie, resztę
   oddaje jako decyzję operatora. (A i C: częściej niż raz, przed każdą oceną wizualną albo po każdej fazie.)
4. Ocena wizualna przez agenta trafia do autopilota, z naprawą, review i ponownym E2E zmienionych funkcji.
   Najpierw jedna próba procedury w `/dev-smoke` (koszt i odsetek pominięć są nieznane).
5. Zasady oceny: najpierw dowód stanu (tekst albo element na stronie); brak stanu albo zrzutu = „niesprawdzone”, nigdy
   „zgodne”; wszystkie wymagane stany i szerokości; grupowane są dopiero wyniki; każde odstępstwo w tabeli grup.
6. Naprawa: autopilot sam naprawia tylko różnice jednoznaczne, gdy źródła (makieta, SPEC, katalog komponentów, wcześniejsze
   decyzje) są zgodne; sprzeczność albo brak źródła = decyzja operatora; każda samodzielna naprawa trafia do tabeli grup.
7. `/dev-smoke`: znika wyjątek „ocena punktów wizualnych”; sesja przejmuje „niesprawdzone”, ponowne sprawdzenie i decyzje;
   operator dostaje grupy według przyczyny.
8. Poza wyglądem model przejmuje: środowisko i dane testowe (po izolacji baz), logowanie kontem testowym bez czytania haseł
   (`auth login`, `--state`), przejścia funkcji, lokalne sprawdzenie dokładnej wersji każdej części PR, kontrole produkcji
   bez zapisu, HTML maila lokalnie.
9. Człowiekowi zostają: decyzje produktowe, zgoda na merge i zmiany na produkcji, zewnętrzne konsole, prawdziwa płatność,
   fizyczny telefon, prywatna skrzynka i klienty poczty.
10. Wzorce zrzutów: odłożone.

### Rozbieżności

- **Jak często ocena wizualna w autopilocie:** A — raz na część PR (po ostatniej fazie części); B — raz po ostatniej fazie
  zadania; C — w każdej fazie budującej ekrany, razem z wcześniejszymi ekranami dotkniętymi zmianą wspólnego komponentu.
  Punkt sporu: poprawki po ostatniej fazie jadą z ostatnią częścią PR, więc wcześniejsze części mogłyby wejść z usterką.
- **Kontrola jakości:** A — podłożone usterki w próbie i po każdej istotnej zmianie procedury albo modelu; B — podłożone
  usterki i test wsteczny tylko przy zmianach szablonu, plus ślepa próba 18 ekranów w 3 zadaniach; C — dodatkowo dwa losowe
  scenariusze funkcjonalne na zadanie i warunek rozszerzenia: wszystkie podłożone krytyczne usterki wykryte.

### Kto zmienił zdanie

Po rundzie 1 cała trójka chciała oceny wizualnej najpierw w odbiorze, a w autopilocie „później, po pomiarze”. Po rundzie 2:
A i C przeszły na autopilota jako miejsce docelowe, B częściowo. Przeważyły dwa argumenty: poprawki w odbiorze omijają
kontrolę diffu i ponowne E2E (`dev-smoke/SKILL.md`, sekcja 2), a dziennik zadania E3 znał problem przełącznika motywu
(IU-9, linia 171 kontekstu), którego nikt nie domknął. B wycofał twierdzenie, że błąd 768–1100 px wszedł na produkcję
(żadna część E3 nie ma jeszcze PR), i przeszedł z „naprawa dopiero po zgodzie operatora” na naprawę jednoznacznych różnic.

### Decyzja operatora (2026-12-18)

Ocena wizualna w autopilocie: **w każdej fazie, która buduje ekrany** (wariant C), razem z wcześniejszymi ekranami dotkniętymi
zmianą wspólnego komponentu. Najpierw jedna próba procedury w `/dev-smoke` z pomiarem kosztu i odsetka pominięć (punkt 4
uzgodnień); wynik próby jest warunkiem wpięcia oceny w fazy.

Proponowany podział pracy (do potwierdzenia w planie):
- Etap 1: skrypty szerokości i polskich znaków w fazach; domknięcie `odchylenia` i `nastepneKroki`; ocena wizualna przez agenta
  w `/dev-smoke` z dowodem stanu i tabelą grup (próba, z podłożonymi usterkami); pomiar zatrzymań operatora.
- Etap 2 (po wyniku próby): ocena wizualna w testerze każdej fazy budującej ekrany, z naprawą w pętli fazy.
- Etap 3: czynności poza wyglądem (logowanie bez czytania haseł, izolacja baz, lokalne sprawdzenie części PR, kontrole
  produkcji bez zapisu).

### Plan etapu 1 (2026-12-18)

- Plan techniczny: `docs/plans/2026-12-18-001-feat-krotszy-odbior-etap-1-plan.md` (10 jednostek w 4 fazach; przegląd spójności
  zamknięty po trzech turach).
- Wersja dla operatora: `docs/plans/2026-12-18-krotszy-odbior-ETAP1-DLA-OPERATORA.md`.
- Odejścia planu od zapisów tej notatki: próba kontrolna do 18 punktów (nie 10); śledzone są `doPodjecia` i `nastepneKroki`,
  a odchylenia recenzent czyta raz z dziennika fazy; niewykonane sprawdzenie staje się pozycją listy odbioru, nie decyzją;
  podłożone usterki powstają w drzewie roboczym projektu, nie na kopii.
