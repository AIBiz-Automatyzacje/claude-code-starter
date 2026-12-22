# Plan techniczny: kupony

## Śledzenie wymagań

- R1. Administrator tworzy kupon: kod, rabat w groszach, ostatni dzień ważności (kalendarz UTC, najpóźniej 2099-12-31), opis do 200 znaków.
- R2. Kupon można użyć raz, przy jednym zamówieniu, do końca ostatniego dnia ważności. Zamówienie przyjmuje najwyżej jeden kupon; drugi dostaje odmowę `zajety`, tak samo jak kupon użyty gdzie indziej. Ponowienie dla tego samego zamówienia daje ten sam wynik.
- R3. Kupony nieużyte znikają 30 dni po wygaśnięciu.

## Granice zakresu

- Bez rabatów procentowych, bez kuponów wielokrotnego użytku, bez widoku w panelu.
- Obniżenie sumy zamówienia robi istniejący moduł zamówień na podstawie zwróconego rabatu.

## Kluczowe decyzje techniczne

- O użyciu kuponu decyduje jedna funkcja bazy z blokadą wiersza kuponu; serwer tłumaczy jej wynik na odpowiedź.
- Znak = punkt kodowy Unicode, tak samo na serwerze i w bazie (`char_length`).
- Funkcje bazy nie mają testów automatycznych: sprawdza je ręcznie autor migracji na lokalnym Postgresie, zanim ją wypchnie.
- Czyszczenie uruchamia harmonogram bazy raz na dobę.

## Implementation Units

### Faza 1 — Kupony

**Wymagania:** [R1, R2, R3]

- IU-1. `src/server/kupon.ts` — `utworzKupon`.
- IU-2. `src/server/uzycie.ts`, `supabase/migrations/002_kupony.sql` — `uzyjKupon` i funkcja `uzyj_kupon`.
- IU-3. `supabase/migrations/002_kupony.sql` — funkcja `usun_wygasle_kupony`.

**Scenariusze testowe:** data spoza kalendarza i przeszła odrzucone; opis równy limitowi z emoji przechodzi; każdy wynik użycia ma kod odpowiedzi.
