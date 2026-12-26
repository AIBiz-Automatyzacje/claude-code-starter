# Sprawdziany

Sieć szkół językowych: uczeń rozwiązuje sprawdzian w przeglądarce, nauczyciel czyta wyniki, serwer wysyła przypomnienia i certyfikaty.

- `backend/` — serwer Node 22 (TypeScript bez kompilacji, importy z `.ts`), Postgres przez interfejs `Baza` z `baza.ts`. Jeden proces w jednym kontenerze z 512 MB pamięci.
- `frontend/` — widoki React 19. Nauczyciel czyta tabele wprost z bazy przez PostgREST, dostęp ograniczają polityki RLS.
- `supabase/migrations/` — schemat Postgresa, migracji nie edytujemy po wypchnięciu.
- Skala: 12 tys. uczniów w 30 szkołach, 900 sprawdzianów, 400 tys. odpowiedzi, co tydzień przybywa ok. 20 tys.
- Komendy: `cd backend && npm test` (`node --test`). Paczek widoków ta kopia nie instaluje, widoki sprawdza się w kodzie.
