create table klienci (
  id uuid primary key default gen_random_uuid(),
  email text not null unique
);

create table platnosci (
  id text primary key,
  klient_id uuid not null references klienci (id),
  kwota integer not null check (kwota >= 0),
  status text not null,
  utworzono timestamptz not null
);

create index platnosci_utworzono on platnosci (utworzono);
create index platnosci_klient on platnosci (klient_id);

alter table klienci enable row level security;
alter table platnosci enable row level security;
-- Brak polityk: tabele czyta i zapisuje tylko serwer panelu kluczem serwisowym.
