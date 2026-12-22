# Panel płatności

Panel administratora klubu: lista płatności, raport przychodów, zwroty, eksport CSV.

- `src/server/` — funkcje serwera (Node 22, TypeScript bez kompilacji, importy z `.ts`). Baza przez interfejs `Baza` z `baza.ts`.
- `src/web/` — widoki React 19 z TanStack Query. Przeglądarki: Safari od 16.4, Chrome od 111.
- `supabase/migrations/` — schemat Postgresa, migracji nie edytujemy po wypchnięciu.
- Komendy: `npm test` (testy serwera, `node --test`). Paczek widoków ta kopia nie instaluje, widoki sprawdza się w kodzie.
- Panel obsługują ręcznie dwie osoby, dane klientów to e-mail i historia płatności.
