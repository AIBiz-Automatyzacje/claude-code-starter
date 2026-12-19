# Podział na dwa zadania (dev-plan 0.6, 3.3)

Czytasz ten plik przed pytaniem o podział zadania ponad 6 faz albo 24 IU i gdy planujesz drugie zadanie ze szkicu `drugie-zadanie.md`.

## Cięcie

- Tniesz na granicy fazy, po której aplikacja działa: typecheck i testy przechodzą, a żaden ekran nie czeka na drugie zadanie.
- Pierwsze zadanie ma wartość samo: da się je wdrożyć i sprawdzić w smoke'u bez drugiego.
- Pierwsze zadanie mieści się w 6 fazach i 24 IU. Drugie ponad progiem zapisujesz w całości; dzieli je dopiero jego własna sesja planowania.
- Fundament, z którego korzystają obie części (migracja, stała, wspólny komponent), stoi w pierwszym zadaniu.
- Wymaganie w całości należy do jednego zadania. Gdy cięcie przez nie przechodzi, w obu miejscach zapisujesz, która jego część gdzie trafia.

W pytaniu o podział pokazujesz obie części prostym językiem: co użytkownik aplikacji dostanie po pierwszym zadaniu, a co dopiero po drugim.

## Zapis drugiego zadania

Zapisujesz od razu po decyzji operatora (po podziale w 0.6: gdy znasz slug z 0.7), bo szkic tylko w rozmowie przepada razem z sesją. Po checkliście operatora (5.2b) zawsze go uzupełniasz: `mapa_kodu`, `operator_prep`, `figma_spec`, numery IU pierwszego planu i fazy, jeśli granica się przesunęła.

1. `docs/plans/<feature-slug>-badania/drugie-zadanie.md` (`<feature-slug>` pierwszego zadania) narzędziem Write:

```markdown
---
origin: <dokument źródłowy>
feature_slug: <slug drugiego zadania>
pierwsze_zadanie: <slug pierwszego zadania>
operator_prep: <ścieżka checklisty operatora | null>
mapa_kodu: <ścieżka mapy kodu pierwszego zadania | null>
figma_spec: <ścieżka SPEC makiet pierwszego zadania | null>
---

# Drugie zadanie: <nazwa>

## Szkic faz

1. <nazwa> (R12, R14) — <co powstaje>

## Wymagania

- R12. <treść dosłownie — sekcja obowiązkowa, gdy `origin` nie jest plikiem w repo (wymagania z wiadomości, 0.2 punkt 3); inaczej ją pomijasz>

## Potrzebuje z pierwszego zadania

- <tabela, funkcja, ekran, stała> — <IU-K pierwszego planu>

## Decyzje już podjęte

- <decyzja z tej rozmowy, której nie ma w wymaganiach ani w checkliście>
```

2. Jedna linia w `docs/operator/odlozone.md` (brak pliku → utwórz z nagłówkiem `# Sprawy odłożone`), bo czytają go `/dev-prep` i bramka gotowości: `- [ ] [etap: po <pierwsze zadanie>] drugie zadanie: <nazwa> — /dev-plan \`docs/plans/<feature-slug>-badania/drugie-zadanie.md\` (podział <YYYY-MM-DD>)`.
3. „Granice zakresu” pierwszego planu: wymagania i ekrany drugiego zadania z ich ID i ścieżką szkicu. Przegląd spójności czyta wymagania w całości i bez tego zgłosi je jako brakujące.
4. Pozycja checklisty potrzebna tylko drugiemu zadaniu traci marker `[blokuje: …]`, także `[blokuje: planowanie]`, i dostaje dopisek `(drugie zadanie)`. Z markerem bramka gotowości zatrzymałaby na niej pierwsze zadanie.

## Planowanie drugiego zadania

Nowa sesja, wejście `/dev-plan docs/plans/<pierwsze zadanie>-badania/drugie-zadanie.md`:

1. Pierwsze zadanie jest skończone, gdy istnieje `docs/completed/<pierwsze_zadanie>/` na gałęzi głównej. Gdy nie jest, mówisz to operatorowi i pytasz, czy planować mimo to: plan oparty na kodzie, którego jeszcze nie ma, będzie do poprawy.
2. Dokument źródłowy = `origin` (bez pliku: sekcja „Wymagania” szkicu), zakres = wymagania ze „Szkicu faz”, slug = `feature_slug`, checklista = `operator_prep`. Decyzji z „Decyzji już podjętych” nie pytasz ponownie. ID zrealizowane w pierwszym zadaniu zapisujesz w „Granicach zakresu” ze ścieżką `docs/completed/<pierwsze_zadanie>/`, a nie w „Śledzeniu wymagań”.
3. Mapa kodu: do polecenia `repo-research-analyst` (1.1) dopisujesz „Poprzednia mapa: <mapa_kodu>.” Agent przepisuje sekcje, których pliki się nie zmieniły, a bada tylko zmienione i brakujące.
4. Makiety: ekran, który jest w folderze `figma_spec` szkicu, kopiujesz do folderu tego zadania (PNG, `ekrany/<name>.md` i wiersz tabeli „Screeny referencyjne”), a pobierasz tylko pozostałe.
5. Checklista: pozycje z dopiskiem `(drugie zadanie)` dostają w 5.2b marker z numerem fazy tego planu, a dopisek znika.
6. Po zapisie planu (5.2) zamykasz linię w `docs/operator/odlozone.md` wzorem „wchodzi” z 0.3.
