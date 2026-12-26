create table uczniowie (
  id uuid primary key default gen_random_uuid(),
  nauczyciel_id uuid not null,
  imie text not null,
  email text not null unique -- zapis taki, jak wpisał sekretariat, także z wielkimi literami
);
create index uczniowie_nauczyciel on uczniowie (nauczyciel_id);

create table obecnosci (
  uczen_id uuid not null references uczniowie (id) on delete cascade,
  lekcja_id uuid not null,
  stan text not null check (stan in ('obecny', 'nieobecny', 'odwolana')), -- odwolana: lekcja się nie odbyła
  primary key (uczen_id, lekcja_id)
);

alter table uczniowie enable row level security;
alter table obecnosci enable row level security;
create policy uczniowie_nauczyciela on uczniowie for select to authenticated using (nauczyciel_id = (select auth.uid()));
-- obecnosci: bez polityk, czyta i zapisuje tylko serwer kluczem serwisowym.
