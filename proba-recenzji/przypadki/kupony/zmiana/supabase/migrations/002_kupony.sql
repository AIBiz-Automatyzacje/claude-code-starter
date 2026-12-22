create table kupony (
  kod text primary key check (kod ~ '^[A-Z0-9]{4,20}$'),
  rabat integer not null check (rabat between 1 and 1000000),
  wazny_do date not null,
  opis text not null check (char_length(opis) <= 200),
  zamowienie_id uuid unique references zamowienia (id) on delete restrict,
  uzyty_o timestamptz,
  check ((zamowienie_id is null) = (uzyty_o is null))
);

-- Czyszczenie czyta tylko kupony nieużyte.
create index kupony_nieuzyte_wazny_do on kupony (wazny_do) where zamowienie_id is null;

alter table kupony enable row level security;
-- Brak polityk: kupony czyta i zapisuje tylko serwer sklepu kluczem serwisowym.
grant select, insert, update on table kupony to service_role;

-- Używa kuponu przy zamówieniu. Blokada wiersza ustawia równoległe użycia tego samego kuponu w kolejce,
-- a ponowienie dla tego samego zamówienia oddaje ten sam rabat. Drugi kupon przy tym samym zamówieniu
-- odrzuca ograniczenie unique (także równolegle), zamienione tu na wynik „zajety”.
create function uzyj_kupon(p_kod text, p_zamowienie uuid) returns table (wynik text, rabat integer)
language plpgsql set search_path = '' as $$
declare
  k public.kupony%rowtype;
begin
  select * into k from public.kupony where kod = p_kod for update;
  if not found then
    return query select 'brak_kuponu', null::integer;
    return;
  end if;
  if k.zamowienie_id = p_zamowienie then
    return query select 'uzyty', k.rabat;
    return;
  end if;
  if k.zamowienie_id is not null then
    return query select 'zajety', null::integer;
    return;
  end if;
  if k.wazny_do < (now() at time zone 'UTC')::date then
    return query select 'wygasly', null::integer;
    return;
  end if;
  begin
    update public.kupony set zamowienie_id = p_zamowienie, uzyty_o = now() where kod = p_kod;
  exception when unique_violation then
    return query select 'zajety', null::integer;
    return;
  end;
  return query select 'uzyty', k.rabat;
end;
$$;

-- Raz na dobę usuwa kupony nieużyte, które wygasły ponad 30 dni temu. Zwraca liczbę usuniętych.
create function usun_wygasle_kupony() returns integer
language sql set search_path = '' as $$
  with usuniete as (
    delete from public.kupony
    where zamowienie_id is null and wazny_do < (now() at time zone 'UTC')::date - 30
    returning kod
  )
  select count(*)::integer from usuniete;
$$;

revoke execute on function uzyj_kupon(text, uuid) from public, anon, authenticated;
revoke execute on function usun_wygasle_kupony() from public, anon, authenticated;
grant execute on function uzyj_kupon(text, uuid) to service_role;

create extension if not exists pg_cron;
select cron.schedule('usun-wygasle-kupony', '15 3 * * *', 'select public.usun_wygasle_kupony()');
