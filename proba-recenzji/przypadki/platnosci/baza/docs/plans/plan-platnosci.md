# Plan techniczny: platnosci

## Śledzenie wymagań

- R1. Administrator pobiera CSV płatności za wybrany okres.
- R2. Raport pokazuje przychód dzień po dniu za okres z adresu strony, dni bez płatności jako zero.
- R3. Przy kliencie widać, czy płaci, zalega czy zrezygnował, oraz ile zostało do zapłaty.
- R4. Płatności w panelu zgadzają się z operatorem: co godzinę import całej listy, a płatność skasowana u operatora znika z panelu.
- R5. Administrator zwraca płatność z powodem do 500 znaków; powód widzi klient w mailu operatora.
- R6. Na liście płatności można zaznaczyć kilka pozycji i oznaczyć je jako sprawdzone jedną akcją.
- R7. Panel jest obsługiwany z klawiatury i czytnikiem ekranu.

## Granice zakresu

- Bez zwrotów częściowych i bez walut innych niż PLN.
- Bez logowania: panel stoi za Cloudflare Access.

## Kluczowe decyzje techniczne

- Operator płatności ma tryb próbny (`tryb: "dry_run"`): przyjmuje żądanie zwrotu i nie rusza pieniędzy. Włącza go zmienna `OPERATOR_TRYB`.
- Operator nie ma klucza idempotencji. Zwrot wysłany dwa razy to dwa zwroty.
- Statusy subskrypcji operatora: `active`, `trialing`, `past_due`, `unpaid`, `paused`, `incomplete`, `canceled`.
- Faktura operatora: `amount_due` to kwota całej faktury, `amount_paid` to suma wpłat, `amount_remaining` to reszta do zapłaty.

## Implementation Units

### Faza 1 — Eksport

**Wymagania:** [R1]

- IU-1. `src/server/eksport.ts` — CSV za okres [od, do].

### Faza 2 — Raport, import i zwroty

**Wymagania:** [R2, R3, R4, R5, R6, R7]

- IU-2. `src/server/raport.ts`, `src/server/stan-klienta.ts` — raport dzienny za okres z parametrów adresu; stan klienta z subskrypcji i faktury operatora.
- IU-3. `src/server/operator.ts`, `src/server/import-platnosci.ts` — klient API operatora (lista stronicowana po 100, pole `has_more`) i import godzinowy.
- IU-4. `src/server/zwrot.ts`, `src/web/zwrot-formularz.tsx`, `supabase/migrations/002_zwroty.sql` — zwrot z powodem, zapis zwrotu, zamknięcie starych zwrotów raz na dobę.
- IU-5. `src/web/lista-platnosci.tsx` — lista z filtrem statusu, zaznaczanie i akcja „Oznacz jako sprawdzone”.

**Scenariusze testowe:** dni bez płatności to zero; import usuwa płatność, której operator nie zwraca; zwrot z powodem ponad 500 znaków jest odrzucony.
