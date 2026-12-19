# Naprawa E2E — stack web (agent-browser)

Slot stackowy (rejestr: `stacks/sloty.json`). Rdzeń odsyła tu po narzędzie jazdy w naprawie findingu E2E. Mechanika
wspólna (odznaczanie checkboxów dopiero po PASS, restart serwera `e2e.mjs start`, przeniesienie flow na ręczne
`e2e.mjs manual`, opis ekranu z katalogu makiet) jest w rdzeniu.

## Ponowne odegranie scenariusza

Po naprawie przyczyny re-uruchom scenariusz w przeglądarce (agent-browser: open URL, snapshot, click, screenshot).

## Sprawdzenie poprawki wizualnej

Poprawkę sprawdzasz w aplikacji bez zrzutu: `agent-browser snapshot -i` (elementy i teksty) i
`agent-browser get box <ref>` / `get styles <ref>` (wymiary, kolory).

## Przegląd szerokości po poprawce

Przegląd powtarzasz na trasach z findingu, we własnej sesji przeglądarki:

1. Zaloguj się kontem `E2E_TEST_EMAIL` / `E2E_TEST_PASSWORD` z `.env.e2e`: `agent-browser --session szerokosci-fix open <adres logowania>`,
   dalej `snapshot -i`, wypełnienie pól i wejście. Wartości tych zmiennych nie trafiają do wyjścia. Trasa dla niezalogowanych: pomijasz
   ten krok i parametr `--sesja`.
2. `node .claude/scripts/e2e/szerokosci.mjs --trasy "<trasy z findingu po przecinku>" --url <E2E_URL> --sesja szerokosci-fix`.
3. Poprawka działa, gdy w `trafienia` nie ma już usterki tego rodzaju z tymi elementami i nie ma nowej. Wpis w `nieZmierzono` to brak
   sprawdzenia, nie potwierdzenie.
4. `agent-browser --session szerokosci-fix close`.
