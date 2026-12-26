# Reklamacje

Sklep z butami: klient zgłasza reklamację zamówienia, obsługa widzi listę i terminy odpowiedzi.

- `src/server/` — serwer Node 22 (TypeScript bez kompilacji, importy z `.ts`), Postgres przez interfejs `Baza` z `baza.ts`.
- `src/web/` — widoki React 19. Testy widoków (`*.test.tsx`) uruchamia CI, bo ta kopia nie instaluje paczek widoków; tutaj sprawdza się je w kodzie.
- `supabase/migrations/` — schemat Postgresa, migracji nie edytujemy po wypchnięciu.
- Komendy: `npm test` (`node --test`, tylko serwer).
