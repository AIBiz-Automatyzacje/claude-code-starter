create table sprawdziany (
  id uuid primary key default gen_random_uuid(),
  nauczyciel_id uuid not null,
  kurs_id text not null,
  tytul text not null
);
create index sprawdziany_nauczyciel on sprawdziany (nauczyciel_id);

create table odpowiedzi (
  id uuid primary key default gen_random_uuid(),
  sprawdzian_id uuid not null references sprawdziany (id) on delete cascade,
  pytanie_id uuid not null,
  uczen_id uuid not null references uczniowie (id) on delete cascade,
  tresc text not null check (char_length(tresc) <= 4000),
  ocena integer check (ocena between 1 and 6),
  wyslano timestamptz not null default now(),
  unique (sprawdzian_id, uczen_id, pytanie_id)
);
create index odpowiedzi_sprawdzian_wyslano on odpowiedzi (sprawdzian_id, wyslano desc);

create table terminy (
  id uuid primary key default gen_random_uuid(),
  sprawdzian_id uuid not null references sprawdziany (id) on delete cascade,
  uczen_id uuid not null references uczniowie (id) on delete cascade,
  kiedy timestamptz not null,
  przypomniano timestamptz,
  unique (sprawdzian_id, uczen_id)
);
create index terminy_do_przypomnienia on terminy (kiedy) where przypomniano is null;
create index terminy_uczen on terminy (uczen_id);

create table certyfikaty (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  link text not null,
  wyslano timestamptz
);

create table grupy (
  id uuid primary key default gen_random_uuid(),
  nazwa text not null,
  kod text not null
);
create unique index grupy_kod on grupy (lower(kod));

create table grupy_uczniowie (
  grupa_id uuid not null references grupy (id) on delete cascade,
  uczen_id uuid not null references uczniowie (id) on delete cascade,
  primary key (grupa_id, uczen_id)
);
create index grupy_uczniowie_uczen on grupy_uczniowie (uczen_id);

create table zapisy (
  id bigint generated always as identity primary key,
  plik_id uuid not null,
  email text not null
);
create index zapisy_plik on zapisy (plik_id);

alter table sprawdziany enable row level security;
alter table odpowiedzi enable row level security;
alter table terminy enable row level security;
alter table certyfikaty enable row level security;
alter table grupy enable row level security;
alter table grupy_uczniowie enable row level security;
alter table zapisy enable row level security;

create policy odpowiedzi_nauczyciela on odpowiedzi for select to authenticated
  using (exists (select 1 from sprawdziany s where s.id = sprawdzian_id and s.nauczyciel_id = (select auth.uid())));
create policy sprawdziany_nauczyciela on sprawdziany for select to authenticated using (nauczyciel_id = (select auth.uid()));
-- Pozostałe tabele: bez polityk, czyta i zapisuje tylko serwer kluczem serwisowym.
