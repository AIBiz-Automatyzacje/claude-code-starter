# Plan techniczny: sprawdziany

## Śledzenie wymagań

- R1. Odpowiedź ucznia zapisuje się sama po każdej zmianie.
- R2. Nauczyciel widzi listę odpowiedzi do wybranego sprawdzianu, najnowsze na górze, z przełącznikiem „tylko nieocenione”.
- R3. Uczeń oddaje pracę pisemną: jeden plik ZIP do 40 MB.
- R4. Dzień przed terminem uczeń dostaje przypomnienie. Termin ustala i zmienia nauczyciel.
- R5. Nauczyciel wysyła certyfikat przyciskiem. Dwa kliknięcia dają jedną wiadomość.
- R6. Na liście widać nazwę kursu z katalogu dostawcy, a gdy katalog nie działa, ogólną nazwę „Inny kurs” i baner.
- R7. Sekretariat dopisuje uczniów z pliku zapisów po adresie e-mail (wielkość liter bez znaczenia); nauczyciel dołącza do grupy kodem.
- R8. Zestawienie dla dyrekcji: przy każdym uczniu liczba oddanych sprawdzianów.

## Granice zakresu

- Bez oceniania automatycznego, bez pracy bez sieci od pierwszego otwarcia sprawdzianu.

## Kluczowe decyzje techniczne

- Certyfikat: blokada na identyfikatorze certyfikatu trwa do końca wysyłki celowo, bo dostawca poczty nie rozpoznaje powtórzeń. Kilkanaście certyfikatów dziennie.
- Stan katalogu, także „nie działa”, jest ważny 30 s. Krótka pamięć chroni katalog przed zalewem pytań w czasie awarii.
- Treść żądania powyżej 60 MB odrzuca już serwer HTTP.
- Funkcje serwera woła router, który wcześniej sprawdza sesję, przynależność ucznia i schemat treści; wyjątek jest dostęp nauczyciela (`dostep.ts`).

## Implementation Units

### Faza 1 — Sprawdziany

**Wymagania:** [R1, R2, R3, R4, R5, R6, R7, R8]

- IU-1. `frontend/src/kolejka-zapisu.ts`, `frontend/src/sprawdzian.tsx` — zapis odpowiedzi w tle i ekran sprawdzianu; pytania wczytują się z ponowieniem.
- IU-2. `frontend/src/odpowiedzi.tsx` — lista odpowiedzi dla nauczyciela, czytana przez `tabele`.
- IU-3. `backend/src/prace.ts` — przyjęcie pracy pisemnej (JSON z polem `plik` w base64) i zapis w magazynie plików.
- IU-4. `backend/src/przypomnienia.ts`, `backend/src/certyfikat.ts` — przypomnienia co godzinę, certyfikat na kliknięcie.
- IU-5. `backend/src/katalog.ts` — nazwa kursu i stan katalogu.
- IU-6. `backend/src/zapisy.ts`, `backend/src/dostep.ts`, `supabase/migrations/002_sprawdziany.sql` — dopasowanie zapisów, kod grupy, zestawienie, dostęp nauczyciela.

**Scenariusze testowe:** praca powyżej 40 MB jest odrzucona; drugi klik certyfikatu nie wysyła wiadomości; nazwa zastępcza przy awarii katalogu.
