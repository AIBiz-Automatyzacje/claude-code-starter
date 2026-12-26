create table klienci (
  id uuid primary key,
  email text not null unique
);
alter table klienci enable row level security;

create table zamowienia (
  id uuid primary key default gen_random_uuid(),
  numer text not null unique,
  klient_id uuid not null references klienci (id),
  suma integer not null check (suma > 0),
  dostarczono date
);
alter table zamowienia enable row level security;
