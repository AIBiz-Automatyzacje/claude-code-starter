# Plan techniczny: reklamacje

## Śledzenie wymagań

- R1. Klient zgłasza reklamację własnego zamówienia: kwota zwrotu do wartości zamówienia i powód od 10 do 500 znaków.
- R2. Reklamację przyjmujemy do 14 dni od dostawy, licząc dzień czternasty.
- R3. Do zamówienia można złożyć jedną reklamację.
- R4. Pod numerem reklamacji każdy sprawdzi jej stan. Strona nie pokazuje danych klienta (poprzednia wersja pokazywała adres e-mail, zgłosił to klient).
- R5. Klient dostaje potwierdzenie mailem z numerem reklamacji.
- R6. Obsługa widzi listę reklamacji. Po terminie odpowiedzi etykieta jest czerwona. Wejście z linku `#<numer>` przewija do reklamacji.
- R7. Eksport zamówień do CSV znika, zostaje JSON.

## Granice zakresu

- Bez zmiany stanu reklamacji w panelu, bez zwrotu pieniędzy.
- Tu powstaje sam list z potwierdzeniem. Do przyjęcia reklamacji podłączy go faza 2, razem z kolejką wysyłki.

## Kluczowe decyzje techniczne

- Trasa sprawdza sesję i kształt treści, a reguły reklamacji są w `zglosReklamacje`.
- Kwotę wpisaną przez klienta zamienia na grosze istniejące `naGrosze`.

## Implementation Units

### Faza 1 — Reklamacje

**Wymagania:** [R1, R2, R3, R4, R5, R6, R7]

- IU-1. `src/server/reklamacja.ts`, `src/server/termin.ts`, `supabase/migrations/002_reklamacje.sql` — reguły i zapis reklamacji.
- IU-2. `src/server/trasa-reklamacji.ts` — trasa HTTP.
- IU-3. `src/server/stan-publiczny.ts` — stan reklamacji po numerze.
- IU-4. `src/server/potwierdzenie.ts` — mail z numerem.
- IU-5. `src/web/lista-reklamacji.tsx` — lista dla obsługi.
- IU-6. `src/server/eksport.ts` — usunięcie eksportu CSV.

**Scenariusze testowe:** reklamacja 14 dni po dostawie przyjęta, dzień później odrzucona; kwota wyższa od zamówienia odrzucona; lista przewija się do reklamacji z adresu strony.
