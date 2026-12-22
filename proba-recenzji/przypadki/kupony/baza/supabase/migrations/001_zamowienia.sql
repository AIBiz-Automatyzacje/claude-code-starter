create table zamowienia (
  id uuid primary key,
  suma integer not null check (suma >= 0)
);

alter table zamowienia enable row level security;
-- Brak polityk: tabelę czyta i zapisuje tylko serwer sklepu kluczem serwisowym.
