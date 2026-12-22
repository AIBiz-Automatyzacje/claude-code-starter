# Próba recenzentów

Dwie małe fazy do sprawdzenia, czy zmiana recenzentów, reguł albo naprawiacza coś daje, zanim trafi do projektów.
Katalog leży poza `.claude/`, więc `/sync-template` nie kopiuje go do projektów.

- `przypadki/platnosci` — faza z 20 podłożonymi błędami. Lista jest w `klucz.json`, recenzent jej nie dostaje.
- `przypadki/kupony` — faza bez podłożonych błędów, z podobnymi konstrukcjami. Zgłoszenia P1/P2 to kandydaci na fałszywe alarmy.

Uruchamia to sesja Claude Code w tym repo. Skrypt przygotowuje polecenia z prawdziwych workflowów, a sesja daje każde
z nich subagentowi podanemu w wyniku (`Przeczytaj plik <polecenie> i wykonaj`).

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
