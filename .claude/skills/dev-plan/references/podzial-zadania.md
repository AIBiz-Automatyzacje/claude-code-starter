# Podział na dwa zadania (dev-plan 0.6, 3.3)

Czytasz ten plik, gdy operator wybrał `Podziel na dwa zadania` albo gdy planujesz drugie zadanie ze szkicu `drugie-zadanie.md`.

## Cięcie

- Tniesz na granicy fazy, po której aplikacja działa: typecheck i testy przechodzą, a żaden ekran nie czeka na drugie zadanie.
- Pierwsze zadanie ma wartość samo: da się je wdrożyć i sprawdzić w smoke'u bez drugiego.
- Pierwsze zadanie mieści się w 6 fazach i 24 IU. Drugie ponad progiem zapisujesz w całości; dzieli je dopiero jego własna sesja planowania.
- Fundament, z którego korzystają obie części (migracja, stała, wspólny komponent), stoi w pierwszym zadaniu.
- Wymaganie w całości należy do jednego zadania. Gdy cięcie przez nie przechodzi, w obu miejscach zapisujesz, która jego część gdzie trafia.

W pytaniu o podział pokazujesz obie części prostym językiem: co użytkownik aplikacji dostanie po pierwszym zadaniu, a co dopiero po drugim.

## Zapis drugiego zadania

Zapisujesz od razu po decyzji operatora (po podziale w 0.6: gdy znasz slug z 0.7), a po zapisie planu (5.2) poprawiasz, jeśli granica się przesunęła. Szkic tylko w rozmowie przepada razem z sesją.

1. `docs/plans/<feature-slug>-badania/drugie-zadanie.md` (`<feature-slug>` pierwszego zadania) narzędziem Write:

```markdown
---
origin: <dokument źródłowy>
feature_slug: <slug drugiego zadania>
pierwsze_zadanie: <slug pierwszego zadania>
operator_prep: <ścieżka checklisty operatora | null>
mapa_kodu: <ścieżka mapy kodu pierwszego zadania | null>
---

# Drugie zadanie: <nazwa>

## Szkic faz

1. <nazwa> (R12, R14) — <co powstaje>

## Potrzebuje z pierwszego zadania

- <tabela, funkcja, ekran, stała> — <IU-K pierwszego planu>

## Decyzje już podjęte

- <decyzja z tej rozmowy, której nie ma w wymaganiach ani w checkliście>
```

2. Jedna linia w `docs/operator/odlozone.md` (brak pliku → utwórz z nagłówkiem `# Sprawy odłożone`), bo czytają go `/dev-prep` i bramka gotowości: `- [ ] [etap: po <pierwsze zadanie>] drugie zadanie: <nazwa> — /dev-plan \`docs/plans/<feature-slug>-badania/drugie-zadanie.md\` (podział <YYYY-MM-DD>)`.
3. „Granice zakresu” pierwszego planu: wymagania i ekrany drugiego zadania z ich ID i ścieżką szkicu. Przegląd spójności czyta wymagania w całości i bez tego zgłosi je jako brakujące.
4. Pozycja checklisty potrzebna tylko drugiemu zadaniu nie dostaje markera `[blokuje: faza N]` pierwszego planu.

## Planowanie drugiego zadania

Nowa sesja, wejście `/dev-plan docs/plans/<pierwsze zadanie>-badania/drugie-zadanie.md`:

1. Pierwsze zadanie jest skończone, gdy istnieje `docs/completed/<pierwsze_zadanie>/` na gałęzi głównej. Gdy nie jest, mówisz to operatorowi i pytasz, czy planować mimo to: plan oparty na kodzie, którego jeszcze nie ma, będzie do poprawy.
2. Dokument źródłowy = `origin`, zakres = wymagania ze „Szkicu faz”, slug = `feature_slug`, checklista = `operator_prep`. Decyzji z „Decyzji już podjętych” nie pytasz ponownie.
3. Mapa kodu: do polecenia `repo-research-analyst` (1.1) dopisujesz „Poprzednia mapa: <mapa_kodu>.” Agent przepisuje sekcje, których pliki się nie zmieniły, a bada tylko zmienione i brakujące.
4. Po zapisie planu (5.2) zamykasz linię w `docs/operator/odlozone.md` wzorem „wchodzi” z 0.3.
