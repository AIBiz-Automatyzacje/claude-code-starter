# Plan techniczny: katalog projektów

## Śledzenie wymagań

- R1. Katalog pokazuje 24 projekty na stronie, każdy z miniaturą szerokości 320 px. Strona ma się szybko wczytywać na telefonie.
- R2. Właściciel kupuje wyróżnienie projektu na 30 dni za 49 EUR netto. Kupują firmy i osoby z całej Unii; do ceny dochodzi VAT właściwy dla kupującego.
- R3. Po zakupie kupujący dostaje mail z potwierdzeniem. Gdy wysyłka się nie uda, zadanie wysyłki kończy się błędem, a kolejka ponawia je sama.

## Granice zakresu

- Bez edycji zrzutów i bez panelu sprzedaży.

## Kluczowe decyzje techniczne

- Stripe i Resend przez `fetch`, bez nowych paczek.
- Wyróżnienie włącza webhook płatności, który powstanie w fazie 2.

## Implementation Units

### Faza 1 — Katalog i wyróżnienie

**Wymagania:** [R1, R2, R3]

- IU-1. `src/server/katalog.ts` — `stronaKatalogu`.
- IU-2. `src/server/wyroznienie.ts` — `sesjaPlatnosci`.
- IU-3. `src/server/mail-potwierdzenia.ts` — `wyslijPotwierdzenie`.

**Scenariusze testowe:** adres miniatury z koszyka zrzutów; sesja płatności z ceną i identyfikatorem projektu; mail na adres kupującego.
