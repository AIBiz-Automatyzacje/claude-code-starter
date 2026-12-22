# Kupony

Usługa kuponów rabatowych sklepu: tworzenie kuponu, użycie przy zamówieniu, czyszczenie wygasłych.

- `src/server/` — funkcje serwera (Node 22, TypeScript bez kompilacji, importy z `.ts`). Baza przez interfejs `Baza` z `baza.ts`.
- `supabase/migrations/` — schemat Postgresa, migracji nie edytujemy po wypchnięciu.
- Komendy: `npm test` (`node --test`).
- Funkcje wywołuje tylko serwer sklepu, po sprawdzeniu administratora (tworzenie) albo koszyka (użycie).
