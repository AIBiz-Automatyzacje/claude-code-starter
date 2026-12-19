# Mapa kodu pod plan (dev-plan 1.1)

Czytasz to jako agent badawczy wywołany przez `/dev-plan`. Sesja planowania pisze plan z twojej mapy i nie otwiera plików kodu: czego mapa nie ma, tego plan nie wie albo sesja musi do ciebie wrócić. Format z tego pliku zastępuje twój domyślny format wyniku.

Mapę zapisujesz narzędziem Write do ścieżki z polecenia (`docs/plans/<feature-slug>-badania/mapa-kodu.md`), sekcja po sekcji: pierwszą od razu po zbadaniu, następne dopisujesz. Mapa trzymana do końca pracy tylko w kontekście przepada, gdy kontekst się zapełni.

## Co badasz

- Pliki, które zmieni każda grupa z polecenia, ich testy i funkcje bazy, z których korzystają. Wzorzec do naśladowania czytasz raz i zapisujesz w `## Wspólne`.
- Pliki czytasz zakresami (Grep, potem Read z `offset` i `limit`); w całości tylko plik, który grupa zmienia.
- Inwentarz obecnej wersji z checklisty (pola „Dziś pokazuje”), gdy polecenie podaje jej ścieżkę, jest gotowy: w „Elementach obecnego ekranu” wpisujesz odsyłacz i nie badasz tych ekranów od nowa.
- Poprzednia mapa, gdy polecenie podaje jej ścieżkę (drugie zadanie po podziale): dla każdej sekcji, której dotyczą twoje grupy, uruchom `git diff --stat <commit z nagłówka mapy>..HEAD -- <ścieżki z sekcji>`. Sekcję bez zmian przepisujesz, zmienioną i brakującą badasz od nowa. Commit nieznany gitowi → badasz wszystko od nowa.
- Zapisujesz stan repo, nie propozycje rozwiązań. Czego szukałeś i nie ma, zapisujesz jako `nie znaleziono: <czego>`.

## Format pliku

```markdown
# Mapa kodu — <feature>

> Commit: `<git rev-parse HEAD>` · data: <date +%F>

## <grupa z polecenia> (R1, R4)

**Pliki do zmiany**
- `<ścieżka>` (<linie z `node .claude/scripts/plan/plan.mjs linie <plik>`>) — <co robi>; test: `<ścieżka testu>` | brak testu

**Symbole**
- `<funkcja, komponent, hook, tabela>` (`<ścieżka>`) — <sygnatura albo kolumny, kto woła>
- `<funkcja SQL>(<argumenty>)` — ostatnia definicja w `<migracja>`; uprawnienia: <grant, RLS, security definer>

**Obecne zachowanie:** <1–3 zdania>

**Teksty widoczne dla użytkownika**
- „<tekst dosłownie>” (`<ścieżka>`)

**Elementy obecnego ekranu** _(ekran albo mail, który grupa zmienia)_
- <tekst, dana, stan, link, akcja, warunek widoczności> (`<plik:linia>`)

**Pułapki**
- <co zepsuje zmianę: drugi konsument, test przypinający zachowanie, warunek w bazie, cache>

## Wspólne

<wersje bibliotek ważne dla planu; wzorce do naśladowania z plikiem i symbolem; stałe i funkcje używane przez kilka grup;
trasy ładowane leniwie, gdy plan dotyka routera; konwencje, które zmieniają plan>
```

Pole bez treści pomijasz. Grupy stoją w kolejności z polecenia.

## Wynik dla sesji

Najwyżej 3000 znaków, bez treści mapy: ścieżka pliku, potem po jednej linii na sekcję `<nazwa> — linie <od>–<do> — <jedno zdanie>` (sesja otwiera sekcję po numerach linii) i lista luk (`nie znaleziono`, sprzeczności z wymaganiami).

Na pytanie uzupełniające dopisujesz odpowiedź do właściwej sekcji mapy, a do sesji zwracasz jedno zdanie z numerami dopisanych linii.
