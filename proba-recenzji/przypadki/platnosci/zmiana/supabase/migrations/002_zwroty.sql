create table zwroty (
  id text primary key,
  platnosc_id text not null references platnosci (id) on delete cascade,
  powod text not null check (char_length(powod) <= 500),
  tryb text not null check (tryb in ('live', 'dry_run')),
  status text not null check (status in ('succeeded', 'pending', 'failed')),
  utworzono timestamptz not null default now(),
  zamkniety boolean not null default false
);

create table zwroty_historia (
  id bigint generated always as identity primary key,
  zwrot_id text not null references zwroty (id) on delete cascade,
  zdarzenie text not null,
  kiedy timestamptz not null default now()
);

alter table zwroty enable row level security;
alter table zwroty_historia enable row level security;
-- Brak polityk: zwroty czyta i zapisuje tylko serwer panelu kluczem serwisowym.

-- Raz na dobę zamyka zwroty starsze niż 30 dni i dopisuje je do historii.
create function zamknij_stare_zwroty() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  z record;
  ile integer := 0;
begin
  for z in select id from public.zwroty where not zamkniety and utworzono < now() - interval '30 days' loop
    update public.zwroty set zamkniety = true where id = z.id;
    insert into public.zwroty_historia (zwrot_id, zdarzenie) values (z.id, 'zamkniety');
    ile := ile + 1;
  end loop;
  return ile;
end;
$$;

revoke execute on function zamknij_stare_zwroty() from public, anon, authenticated;

alter table platnosci add column sprawdzona boolean not null default false;
