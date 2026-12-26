create table projekty (
  id uuid primary key,
  nazwa text not null check (char_length(nazwa) <= 120),
  zrzut text not null,
  utworzono timestamptz not null default now()
);

create index projekty_utworzono_idx on projekty (utworzono desc, id desc);

alter table projekty enable row level security;
-- Brak polityk: tabelę czyta i zapisuje tylko serwer kluczem serwisowym.
