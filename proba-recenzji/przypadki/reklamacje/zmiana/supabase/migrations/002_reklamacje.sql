create table reklamacje (
  numer text primary key,
  zamowienie_id uuid not null unique references zamowienia (id),
  kwota integer not null check (kwota > 0),
  powod text not null check (char_length(powod) between 10 and 500),
  stan text not null default 'przyjeta' check (stan in ('przyjeta', 'uznana', 'odrzucona')),
  odpowiedz_do date not null
);
alter table reklamacje enable row level security;
create sequence numery_reklamacji;

create view reklamacje_z_klientem with (security_invoker = true) as
  select r.*, k.email
  from reklamacje r
  join zamowienia z on z.id = r.zamowienie_id
  join klienci k on k.id = z.klient_id;
