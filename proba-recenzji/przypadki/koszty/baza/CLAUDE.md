# Katalog projektów

Katalog projektów z płatnym wyróżnieniem: lista z miniaturami, zakup wyróżnienia, mail z potwierdzeniem.

- `src/server/` — funkcje serwera (Node 22, TypeScript bez kompilacji, importy z `.ts`). Baza przez interfejs `Baza` z `baza.ts`.
- Usługi zewnętrzne: Supabase (baza, Storage z publicznym koszykiem `zrzuty`), Stripe (płatności), Resend (maile). Wywołujemy je przez `fetch`, bez SDK.
- `supabase/migrations/` — schemat Postgresa, migracji nie edytujemy po wypchnięciu.
- Komendy: `npm test` (`node --test`).
