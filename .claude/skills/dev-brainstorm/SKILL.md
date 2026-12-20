---
name: dev-brainstorm
description: 'Walidacja i doprecyzowanie pomysłu przed planowaniem oraz roast (przesłuchanie) gotowego planu lub decyzji. Interaktywny dialog po każdej gałęzi decyzji, pressure test, eksploracja podejść, requirements doc. Używaj przy "mam pomysł", "zróbmy brainstorm", "co myślisz o", "pomóż mi przemyśleć", "chcę zbudować", niejasny scope, wiele możliwych rozwiązań, a także gdy user prosi o "roast", "zroastuj mnie", "podważ to", "przesłuchaj mnie", chce stress-testować plan albo przegadać temat.'
argument-hint: "[pomysł na feature, problem do zbadania albo plan do zroastowania]"
---

# Brainstorm — walidacja pomysłu

Datę do dokumentów bierz z `date +%F`.

Brainstorming odpowiada na pytanie **CO** budować poprzez dialog. Poprzedza `/dev-plan`, który odpowiada na pytanie **JAK** to zbudować.

Trwałym wynikiem tego workflow jest **dokument wymagań** (requirements doc). Dokument musi być na tyle konkretny, żeby planowanie nie musiało wymyślać zachowań produktu, granic scope'u ani kryteriów sukcesu.

Ten skill nie implementuje kodu. Eksploruje, doprecyzowuje i dokumentuje decyzje do późniejszego planowania lub wykonania.

## Kiedy używać (a kiedy od razu `/dev-plan`)

Brainstorm jest krokiem **opcjonalnym** pipeline'u — dla „pustej kartki", nie dla każdego zadania.

**Użyj `/dev-brainstorm`, gdy:**
- feature jest nowy i nie ma jeszcze wymagań (nikt nie wie, jak ma się zachowywać),
- istnieje kilka konkurencyjnych kierunków produktowych i trzeba wybrać,
- problem jest niejasno ujęty („użytkownicy się gubią", „coś z onboardingiem").

**Pomiń i idź od razu do `/dev-plan`, gdy wymagania już istnieją** w jednej z form:
- etap/sekcja w zbiorczym dokumencie wymagań projektu (np. `docs/brainstorms/mvp-requirements.md`, roadmapa etapów),
- lista konkretnych poprawek z feedbacku (R1…Rn) lub odpowiedzi interesariusza na pytania,
- bug / tech-debt / audyt z jasnym zakresem,
- zadanie typu „zrób X jak w Y" odwołujące się do istniejącego wzorca.

`/dev-plan` umie czytać takie źródła bezpośrednio (sekcja 0.2 tego skilla) — wymuszanie brainstormu na gotowych wymaganiach to ceremonia, która niczego nie dodaje. W razie wątpliwości: jeśli planner nie musiałby *wymyślać* zachowań produktu, brainstorm nie jest potrzebny.

## Tryb roastu

Gdy user prosi o roast, „zroastuj mnie”, „podważ to”, „przesłuchaj mnie” albo chce stress-testować **gotowy** plan, decyzję lub dokument (także plan techniczny, wymagania z gotowego źródła albo pomysł spoza pipeline'u), pracujesz w trybie roastu. Powyższe „pomiń, gdy wymagania istnieją” go nie dotyczy: roast ma właśnie podważyć to, co już jest.

Przesłuchaj usera bezlitośnie o każdym aspekcie planu, aż dojdziecie do wspólnego zrozumienia. Idź po każdej gałęzi drzewa decyzyjnego i rozwiązuj zależności między decyzjami jedna po drugiej (decyzję zależną bierzesz dopiero, gdy ta, od której zależy, jest rozstrzygnięta).

Przebieg w trybie roastu:
1. **Faza 1.1** w wariancie Standardowym, zawsze z *Przeglądem archiwum decyzji* (bez zewnętrznego researchu, chyba że temat tego wymaga).
2. **Faza 1.3** (Dialog) ze wszystkimi mechanizmami roastu z sekcji „Mechanizmy przesłuchania”. Product Pressure Test (1.2) i podejścia (Faza 2) stosuj tylko wtedy, gdy roast dotyczy pomysłu na produkt, a nie planu technicznego czy pojedynczej decyzji.
3. **Bez Fazy 3 domyślnie** — w trybie roastu nie tworzysz dokumentów sam. Na koniec przejdź do **sekcji 4.R** (sugestia utrwalenia).

Gdy w trakcie roastu okaże się, że temat to w rzeczywistości nowy feature bez wymagań, zaproponuj przejście w zwykły brainstorm (Faza 1.2 i dalej, z dokumentem wymagań) — user decyduje.

## Główne zasady

1. **Najpierw oceń scope** — dopasuj poziom formalności do rozmiaru i niejednoznaczności pracy.
2. **Bądź partnerem do myślenia** — proponuj alternatywy, kwestionuj założenia, eksploruj "co jeśli" zamiast tylko wyciągać wymagania.
3. **Rozstrzygaj decyzje produktowe tutaj** — zachowania użytkownika, granice scope'u i kryteria sukcesu należą do tego workflow. Szczegóły implementacji należą do planowania.
4. **Nie wkładaj implementacji do requirements doc** — nie umieszczaj bibliotek, schematów, endpointów, layoutów plików ani designu kodu, chyba że brainstorm dotyczy decyzji technicznej/architektonicznej.
5. **Dopasuj artefakt do potrzeb** — prosta praca dostaje kompaktowy doc lub krótkie potwierdzenie. Większa praca dostaje pełniejszy dokument. Nie dodawaj ceremoniału, który nie pomaga planowaniu.
6. **YAGNI na koszt utrzymania, nie na wysiłek kodowania** — preferuj najprostsze podejście dające realną wartość. Unikaj spekulacyjnej złożoności, ale nie odrzucaj taniego polishu, który łatwo utrzymać.
7. **Weryfikuj, zanim stwierdzisz** — nie twierdź, że czegoś brakuje, że coś jest zduplikowane lub że dany wzorzec już istnieje, bez sprawdzenia w kodzie. Niezweryfikowane założenie zgłoś jako pytanie, nie jako fakt.

## Zasady interakcji

1. **Jedno pytanie na raz** — nie łącz kilku niepowiązanych pytań w jednej wiadomości.
2. **Preferuj single-select multiple choice** — użyj single-select przy wyborze jednego kierunku, jednego priorytetu lub następnego kroku.
3. **Multi-select rzadko i świadomie** — używaj tylko dla kompatybilnych zbiorów (cele, ograniczenia, non-goals, kryteria sukcesu). Jeśli priorytetyzacja ma znaczenie, dopytaj który wybrany element jest główny.
4. **Używaj narzędzia pytań platformy** — preferuj `AskUserQuestion` w Claude Code. W przeciwnym razie prezentuj numerowane opcje w chacie i czekaj na odpowiedź.
5. **Rekomendacja przy każdym pytaniu** — przy każdym pytaniu podaj swoją rekomendowaną odpowiedź z krótkim uzasadnieniem (w `AskUserQuestion`: rekomendowana opcja pierwsza, z dopiskiem „(Rekomendowane)”, uzasadnienie w opisie opcji). Pytanie bez rekomendacji przerzuca całe myślenie na usera.
6. **Sprawdź sam, zamiast pytać** — jeśli odpowiedź da się znaleźć w kodzie, w `docs/` albo w plikach projektu, znajdź ją sam. Pytasz tylko o to, czego nie da się ustalić z repo (intencje, priorytety, decyzje produktowe).

## Wytyczne do outputu

- **Zwięzłe outputy** — krótkie sekcje, zwięzłe bullet pointy, tylko tyle szczegółów ile potrzeba do następnej decyzji.

## Opis feature'a

<feature_description> #$ARGUMENTS </feature_description>

**Jeśli opis powyżej jest pusty, zapytaj:** "Co chciałbyś zbadać? Opisz feature, problem lub usprawnienie, o którym myślisz."

Nie kontynuuj dopóki nie masz opisu od użytkownika.

## Przebieg

### Faza 0: Wznowienie, ocena i routing

#### 0.1 Wznów istniejącą pracę gdy to sensowne

Jeśli użytkownik odnosi się do istniejącego tematu brainstormu lub dokumentu, lub istnieje niedawny plik `*-requirements.md` w `docs/brainstorms/`:
- Przeczytaj dokument
- Potwierdź z użytkownikiem: "Znalazłem istniejący requirements doc dla [temat]. Kontynuuję od tego, czy zaczynamy od nowa?"
- Przy wznawianiu: streść aktualny stan, kontynuuj od istniejących decyzji i otwartych pytań, aktualizuj istniejący dokument zamiast tworzyć duplikat

#### 0.2 Oceń czy brainstorming jest potrzebny

**Wskaźniki jasnych wymagań:**
- Podane konkretne kryteria akceptacji
- Odwołanie do istniejących wzorców
- Opisane dokładne oczekiwane zachowanie
- Ograniczony, dobrze zdefiniowany scope

**Jeśli wymagania są już jasne:**
Ogranicz interakcję. Potwierdź zrozumienie i przedstaw zwięzłe opcje następnych kroków zamiast wymuszać długi brainstorm. Pomiń fazę 1.1 i 1.2 — przejdź od razu do fazy 1.3 lub fazy 3.

#### 0.3 Oceń scope

Na podstawie opisu feature'a i lekkiego skanu repo sklasyfikuj pracę:
- **Lekka** — mała, dobrze ograniczona, mała niejednoznaczność
- **Standardowa** — typowy feature lub bounded refactor z kilkoma decyzjami do podjęcia
- **Głęboka** — cross-cutting, strategiczna lub bardzo niejednoznaczna

Jeśli scope jest niejasny, zadaj jedno celowane pytanie i kontynuuj.

### Faza 1: Zrozum pomysł

#### 1.1 Skan istniejącego kontekstu

Przeskanuj repo przed merytorycznym brainstormingiem. Dopasuj głębokość do scope'u:

**Lekka** — wyszukaj temat, sprawdź czy coś podobnego już istnieje, idź dalej.

**Standardowa i Głęboka** — cztery przejścia:

*Sprawdzenie ograniczeń* — sprawdź pliki instrukcji projektu (`CLAUDE.md`, coding rules) pod kątem ograniczeń workflow, produktu lub scope'u wpływających na brainstorm. Jeśli nic nie wnoszą, idź dalej.

*Przegląd archiwum decyzji* — zanim zadasz pierwsze pytanie, przeszukaj pod kątem tematu istniejące źródła decyzji, żeby nie pytać o rzeczy już rozstrzygnięte:
1. `docs/active/` — aktywne zadania z `/dev-plan` (plany, status, learnings). Czy temat nie jest częścią trwającej pracy?
2. `docs/completed/` — ukończone zadania: decyzje historyczne i ich uzasadnienia („dlaczego zrobiliśmy to tak”).
3. `docs/solutions/` — baza rozwiązanych problemów z `/dev-compound`; filtruj po frontmatterze i nagłówkach.
4. `docs/brainstorms/*-requirements.md` — rozstrzygnięte już granice scope'u i kryteria sukcesu.
5. `docs/CONCEPTS.md` (jeśli istnieje) — kanoniczne znaczenia terminów domenowych.

Brakujący katalog pomijasz bez komentarza. Zapamiętaj znalezione decyzje — w dialogu pilnujesz zgodności z nimi (patrz „Mechanizmy przesłuchania”).

*Skan tematu* — wyszukaj powiązane terminy. Przeczytaj najbardziej relevantny istniejący artefakt (brainstorm, plan, spec, skill, feature doc). Przejrzyj pobliskie przykłady pokrywające podobne zachowanie. Gdy temat dotyczy zachowania istniejącego kodu, zweryfikuj w kodzie, o czym mówisz, zanim o to zapytasz.

*Zewnętrzny research (prior art)* — gdy pomysł dotyka obszaru, gdzie istnieje prior art, konkurencja lub zewnętrzne wzorce rozwiązań, URUCHOM agenta `web-research-specialist` (Agent tool, subagent_type: "web-research-specialist") z pytaniem o prior art i wzorce rozwiązań dla tego obszaru. Wpleć wyniki w Product Pressure Test (1.2) i, jeśli materialnie istotne, w dokument wymagań (Faza 3).

Jeśli nic oczywistego nie pojawi się po krótkim skanie, powiedz o tym i kontynuuj. Jeśli pomijasz skan (temat mały i izolowany), napisz to wprost, np. „temat na tyle wąski, że pomijam skan archiwum”. Nie dryfuj w planowanie techniczne — unikaj inspekcji testów, migracji, deploymentu czy niskopoziomowej architektury, chyba że brainstorm dotyczy decyzji technicznej.

#### 1.2 Product Pressure Test

Przed generowaniem podejść, zakwestionuj request żeby wyłapać błędne ujęcie problemu. Dopasuj głębokość do scope'u:

**Lekka:**
- Czy to rozwiązuje prawdziwy problem użytkownika?
- Czy duplikujemy coś, co już to pokrywa?
- Czy istnieje wyraźnie lepsze ujęcie przy niemal zerowym dodatkowym koszcie?

**Standardowa:**
- Czy to właściwy problem, czy proxy dla ważniejszego?
- Jaki wynik dla użytkownika lub biznesu naprawdę się liczy?
- Co się stanie jeśli nic nie zrobimy?
- Czy istnieje pobliskie ujęcie tworzące więcej wartości bez większego kosztu utrzymania? Jeśli tak, jaką złożoność dodaje?
- Biorąc pod uwagę aktualny stan projektu, cel użytkownika i ograniczenia — jaki jest najwyżej dźwigniowy ruch teraz: request tak jak jest, przeformułowanie, jedno sąsiednie rozszerzenie, uproszczenie, czy nie robienie nic?
- Preferuj ruchy kumulujące wartość, redukujące przyszły koszt utrzymania lub czyniące produkt istotnie bardziej użytecznym
- Użyj wyniku do wyostrzenia rozmowy, nie do narzucania kierunku

**Głęboka** — pytania standardowe plus:
- Jaką trwałą zdolność to powinno stworzyć w ciągu 6-12 miesięcy?
- Czy to przesuwa produkt w tym kierunku, czy to tylko lokalny plaster?

**Soczewki luk (named lenses) — dla Standardowej i Głębokiej:** przepuść request przez pięć soczewek, każdą jako osobny, otwarty probe (nie pytanie zamknięte). Każda celuje w inny typ słabości w ujęciu problemu:

- **evidence (dowód)** — jaki konkretny dowód mamy, że ten problem jest realny? Czy to obserwacja, czy założenie?
- **specificity (konkretność)** — czy problem jest dość konkretny, żeby dało się poznać, że został rozwiązany? Ogólnikowe ujęcie = czerwona flaga.
- **counterfactual (kontrfakt)** — co dokładnie się stanie, jeśli nie zrobimy nic? Jeśli odpowiedź brzmi „niewiele" — przemyśl priorytet.
- **attachment (przywiązanie)** — czy jesteśmy przywiązani do konkretnego rozwiązania, zamiast do problemu? Nazwij rozwiązanie, którego bronimy bez dowodu.
- **durability (trwałość)** — czy to tworzy trwałą wartość, czy chwilowy plaster, który wróci jako dług?

Użyj wyniku do wyostrzenia rozmowy, nie do narzucenia werdyktu.

#### 1.3 Dialog

Używaj narzędzia pytań platformy gdy dostępne (patrz Zasady interakcji). W przeciwnym razie prezentuj numerowane opcje i czekaj na odpowiedź.

**Wytyczne:**
- Pytaj **jedno na raz**
- Preferuj multiple choice gdy istnieją naturalne opcje
- Preferuj **single-select** przy wyborze jednego kierunku, priorytetu lub kroku
- **Multi-select** tylko dla kompatybilnych zbiorów; jeśli priorytetyzacja ma znaczenie, dopytaj który jest główny
- Zacznij szeroko (problem, użytkownicy, wartość) potem zawężaj (ograniczenia, wykluczenia, edge cases)
- Doprecyzuj problem frame, zwaliduj założenia, zapytaj o kryteria sukcesu
- Zrób wymagania wystarczająco konkretnymi, żeby planowanie nie musiało wymyślać zachowań
- Surfuj zależności lub prerequisites tylko gdy materialnie wpływają na scope
- Rozstrzygaj decyzje produktowe tutaj; zostaw wybory implementacji technicznych na planowanie
- Przynoś pomysły, alternatywy i wyzwania zamiast tylko przeprowadzać wywiad
- Idź po każdej gałęzi drzewa decyzji, nie tylko po głównej ścieżce; decyzje zależne bierz po kolei, po rozstrzygnięciu tych, od których zależą

**Mechanizmy przesłuchania** (zawsze w Standardowej, Głębokiej i w trybie roastu; w Lekkiej, gdy pasują):

- **Sprzeczność z udokumentowaną decyzją** — jeśli to, co mówi user, kłóci się z czymś znalezionym w `docs/`, **zatrzymaj się** i wskaż konkretny dokument: „W `docs/solutions/2026-03-15-rate-limiting.md` zdecydowaliśmy X — teraz proponujesz Y. To świadoma zmiana kierunku, czy ta decyzja umknęła?”. Nie idź dalej, dopóki nie ma jasnej odpowiedzi. Świadomą zmianę zapisz w dokumencie wymagań w „Kluczowych decyzjach” z odwołaniem do starego dokumentu.
- **Precyzja terminów** — gdy user używa rozmytego lub przeciążonego słowa („kurs” vs „lekcja”, „użytkownik” vs „klient”, „moduł” vs „feature”), zapytaj o kanoniczne znaczenie. Jeśli termin ma już konkretne znaczenie w `docs/` lub w kodzie, **odeślij do tego źródła** zamiast tworzyć nową definicję. Nie twórz w trakcie dialogu plików słownikowych; ustalone znaczenie terminu domenowego (encja, status, nazwany proces) zanotuj jako kandydata do `docs/CONCEPTS.md`.
- **Konkretne scenariusze** — przy granicach, relacjach między bytami i przypadkach brzegowych wymyśl konkretną sytuację i zapytaj „co się dzieje, gdy…” (np. „klient anuluje zamówienie po wysyłce maila z fakturą — co widzi w panelu?”). Abstrakcyjne deklaracje są tanie; konkretne scenariusze ujawniają niedoprecyzowanie.
- **Weryfikacja twierdzeń usera w kodzie** — gdy user mówi, jak coś działa w istniejącym systemie, sprawdź to w kodzie, zanim zbudujesz na tym kolejne pytanie. Jeśli kod mówi co innego, wskaż sprzeczność z plikiem i linią.

**Przebudowa istniejących ekranów albo maili:** gdy pomysł zmienia wygląd czegoś, co już działa (redesign, nowy układ strony, nowy szablon maila), zapytaj wprost: „Gdy nowy projekt nie pokaże czegoś, co obecna wersja ma (tekst, dana jak imię albo kwota, stan, zachowanie): znika czy zostaje?”. Opcje: `Znika — nowy projekt jest kompletny` / `Zostają treść i dane, zmienia się wygląd` / `Decyzja przy każdym elemencie podczas planowania`. Odpowiedź zapisz w dokumencie jako wymaganie ze stabilnym ID. Bez niej implementator ma obecny kod jako wzorzec, makietę bez tego elementu i zakaz treści spoza makiet, więc zatrzymuje wykonanie pytaniem (aa-exam E3: imię w mailu logowania).

**Integration check przed wyjściem z dialogu:** zanim uznasz pomysł za jasny, świadomie **połącz** odpowiedzi użytkownika i sonduj nieoczywiste konsekwencje ich kombinacji (np. „jeśli chcemy X i Y, a domyślnie zakładamy Z, to wynika z tego, że...?"). Wyłap konflikty między decyzjami, których użytkownik mógł nie zauważyć, podejmując je osobno. To często ujawnia ukryte wymaganie albo sprzeczność w scope. Parę „przebudowa istniejącego ekranu albo maila” i „teksty tylko z makiet” sprawdzasz zawsze: razem nie mówią, co zrobić z treścią obecnej wersji, której makieta nie ma, dopóki wymagania nie mają zasady z pytania o przebudowę.

**Warunek wyjścia:** Kontynuuj, aż każda gałąź decyzji istotna dla scope'u jest rozstrzygnięta (albo świadomie odroczona) LUB użytkownik explicite chce przejść dalej.

### Faza 2: Eksploruj podejścia

Jeśli pozostaje wiele wiarygodnych kierunków, zaproponuj **2-3 konkretne podejścia** na podstawie researchu i rozmowy. W przeciwnym razie przedstaw rekomendowany kierunek bezpośrednio.

Gdy przydatne, dołącz jedną celowo ambitniejszą alternatywę:
- Zidentyfikuj jakie sąsiednie rozszerzenie lub przeformułowanie najbardziej zwiększyłoby użyteczność, kumulowaną wartość lub trwałość bez nieproporcjonalnego kosztu utrzymania. Przedstaw jako challenger option obok baseline'u, nie jako domyślną opcję. Pomiń gdy praca jest już jawnie over-scoped.

Dla każdego podejścia podaj:
- Krótki opis (2-3 zdania)
- Zalety i wady
- Kluczowe ryzyka lub niewiadome
- Kiedy jest najlepiej dopasowane

Prowadź z rekomendacją i wyjaśnij dlaczego. Preferuj prostsze rozwiązania gdy dodana złożoność tworzy realny koszt utrzymania, ale nie odrzucaj taniego polishu o wysokiej wartości.

Jeśli jedno podejście jest wyraźnie najlepsze a alternatywy nie są sensowne, pomiń menu i przedstaw rekomendację bezpośrednio.

Gdy relevantne, zaznacz czy wybór to:
- Reużycie istniejącego wzorca
- Rozszerzenie istniejącej zdolności
- Budowa czegoś zupełnie nowego

### Faza 3: Zapisz wymagania

Napisz lub zaktualizuj dokument wymagań tylko gdy rozmowa wyprodukowała trwałe decyzje warte zachowania.

Dokument powinien zachowywać się jak lekkie PRD bez ceremoniału PRD. Zawrzyj to czego planowanie potrzebuje do dobrego wykonania, i pomiń sekcje nie wnoszące wartości.

Dokument wymagań służy definicji produktu i kontroli scope'u. **Nie** umieszczaj szczegółów implementacji (biblioteki, schematy, endpointy, layouty plików, struktura kodu) chyba że brainstorm jest inherentnie techniczny i te szczegóły same są przedmiotem decyzji.

**Wymagana treść dla nietrywialnej pracy:**
- Problem frame
- Konkretne wymagania lub zamierzone zachowanie ze stabilnymi ID
- Granice scope'u
- Kryteria sukcesu

**Dołącz gdy materialnie przydatne:**
- Kluczowe decyzje i uzasadnienie
- Zależności lub założenia
- Otwarte pytania
- Rozważone alternatywy
- High-level kierunek techniczny tylko gdy praca jest inherentnie techniczna

**Struktura dokumentu:** Użyj tego szablonu i pomiń sekcje niepasujące do scope'u:

```markdown
---
date: YYYY-MM-DD
topic: <kebab-case-topic>
---

# <Tytuł tematu>

## Problem
[Kogo dotyczy, co się zmienia i dlaczego to ważne]

## Wymagania
- R1. [Konkretne zachowanie lub wymaganie od strony użytkownika]
- R2. [Konkretne zachowanie lub wymaganie od strony użytkownika]

## Kryteria sukcesu
- [Po czym poznamy, że to rozwiązało właściwy problem]

## Granice scope'u
- [Świadomy non-goal lub wykluczenie]

## Kluczowe decyzje
- [Decyzja]: [Uzasadnienie]

## Zależności / Założenia
- [Tylko gdy materialne]

## Otwarte pytania

### Do rozwiązania przed planowaniem
- [Dotyczy R1][Decyzja użytkownika] [Pytanie które musi być odpowiedziane przed planowaniem]

### Odroczone do planowania
- [Dotyczy R2][Techniczne] [Pytanie do odpowiedzenia podczas planowania lub eksploracji codebase]
- [Dotyczy R2][Wymaga researchu] [Pytanie wymagające prawdopodobnie researchu podczas planowania]

## Następne kroki
[Jeśli `Do rozwiązania przed planowaniem` jest pusty: `→ /dev-plan` do planowania technicznego implementacji]
[Jeśli `Do rozwiązania przed planowaniem` nie jest pusty: `→ Wznów /dev-brainstorm` żeby rozwiązać blokujące pytania]
```

Dla brainstormów **Standardowych** i **Głębokich** dokument wymagań jest zazwyczaj uzasadniony.

Dla brainstormów **Lekkich** ogranicz dokument. Pomiń tworzenie dokumentu gdy użytkownik potrzebuje tylko krótkiego potwierdzenia i żadne trwałe decyzje nie wymagają zachowania.

Dla bardzo małych docs z 1-3 prostymi wymaganiami, zwykłe bullet pointy są akceptowalne. Dla docs **Standardowych** i **Głębokich** używaj stabilnych ID jak `R1`, `R2`, `R3` żeby planowanie i review mogły się do nich jednoznacznie odwoływać.

Gdy praca jest prosta, łącz sekcje zamiast je nadmuchiwać. Krótki requirements doc jest lepszy od rozdętego.

**Dokument z etapami** (MVP, roadmapa, kilka etapów dowożonych osobno): każdy etap dostaje pod nagłówkiem linię
`**Zależy od:** E1, E3` (albo `**Zależy od:** —`), bo `/dev-prep` sprawdza z niej stan poprzednich etapów. Etap zależy od innego,
gdy potrzebuje jego tabel, ekranów, funkcji albo danych, a nie tylko dlatego, że stoi dalej na liście. Pod listą etapów dodaj
sekcję `## Kolejność etapów`: grupy etapów, które mogą iść naraz (wszystkie ich zależności są w grupach wcześniejszych), np.
`1. E1` / `2. E2, E3` / `3. E4, E5` / `4. E6`. To podpowiedź dla operatora: dwa etapy z jednej grupy może puścić równolegle
(`/dev-koordynator`), a ostateczny werdykt daje skrypt po napisaniu obu planów, bo dopiero plan zna pliki.

Przed finalizacją sprawdź:
- Co planowanie musiałoby jeszcze wymyślić gdyby ten brainstorm się teraz skończył?
- Czy jakieś wymagania zależą od czegoś uznanego za out of scope?
- Czy jakieś nierozwiązane elementy to w rzeczywistości decyzje produktowe, nie pytania planistyczne?
- Przy przebudowie istniejących ekranów albo maili: czy wymagania mówią, co z treścią obecnej wersji, której nowy projekt nie pokaże?
- Czy któreś wymaganie kłóci się z decyzją z `docs/` bez zapisanej świadomej zmiany kierunku?
- Czy terminy w wymaganiach mają jedno znaczenie, zgodne z `docs/` i kodem?
- Czy szczegóły implementacji wkradły się gdy nie powinny?
- Czy istnieje tania zmiana, która uczyniłaby to materialnie bardziej użytecznym?

Jeśli planowanie musiałoby wymyślić zachowania produktu, granice scope'u lub kryteria sukcesu — brainstorm nie jest jeszcze ukończony.

Upewnij się że katalog `docs/brainstorms/` istnieje przed zapisem.

Jeśli dokument zawiera otwarte pytania:
- Używaj `Do rozwiązania przed planowaniem` tylko dla pytań które naprawdę blokują planowanie
- Jeśli `Do rozwiązania przed planowaniem` jest niepusty, kontynuuj pracę nad tymi pytaniami domyślnie
- Jeśli użytkownik explicite chce przejść dalej, przekonwertuj każdy pozostały element w explicite decyzję, założenie lub pytanie `Odroczone do planowania`
- Nie wymuszaj rozstrzygania pytań technicznych podczas brainstormingu tylko żeby usunąć niepewność
- Pytania techniczne lub wymagające walidacji/researchu umieszczaj pod `Odroczone do planowania`
- Używaj tagów jak `[Wymaga researchu]` gdy planner powinien prawdopodobnie zbadać pytanie
- Przenoś odroczone pytania explicite zamiast traktować je jako porażkę w ukończeniu doc

### Faza 4: Handoff

#### 4.1 Przedstaw opcje następnych kroków

Przedstaw następne kroki używając narzędzia pytań platformy gdy dostępne. W przeciwnym razie prezentuj numerowane opcje w chacie i zakończ turę.

Jeśli `Do rozwiązania przed planowaniem` zawiera elementy:
- Zadaj blokujące pytania teraz, jedno na raz, domyślnie
- Jeśli użytkownik explicite chce przejść dalej, najpierw przekonwertuj każdy pozostały element w explicite decyzję, założenie lub pytanie `Odroczone do planowania`
- Jeśli użytkownik chce się zatrzymać, przedstaw handoff jako wstrzymany lub zablokowany
- Nie oferuj `Przejdź do planowania` gdy `Do rozwiązania przed planowaniem` jest niepusty

**Pytanie gdy nie ma blokujących pytań:** "Brainstorm ukończony. Co chciałbyś zrobić dalej?"

**Pytanie gdy blokujące pytania pozostają i użytkownik chce pauzę:** "Brainstorm wstrzymany. Planowanie jest zablokowane do rozwiązania pozostałych pytań. Co chciałbyś zrobić dalej?"

Przedstaw tylko pasujące opcje:
- **Przejdź do planowania (Rekomendowane)** — uruchom `/dev-plan` do planowania technicznego implementacji
- **Przejrzyj i dopracuj** — oferuj tylko gdy istnieje dokument wymagań do poprawy
- **Zadaj więcej pytań** — kontynuuj doprecyzowywanie scope'u, preferencji lub edge cases
- **Gotowe na teraz** — wróć później

**Nie oferuj przejścia bezpośrednio do implementacji** (buildery, autopilot) z pominięciem `/dev-plan`. Kod powstaje wyłącznie z Implementation Units planu technicznego — bez planu nie ma `Delegate to:`, scenariuszy `[E2E]`, seedów ani zadania w `docs/active/`, więc cały harness (review, bramki E2E, resume) nie ma na czym pracować. Nawet dla lekkiej zmiany właściwa ścieżka to krótki plan (`/dev-plan` w głębokości Lekkiej).

#### 4.2 Obsłuż wybraną opcję

**Jeśli użytkownik wybiera "Przejdź do planowania (Rekomendowane)":**

Natychmiast uruchom `/dev-plan` w bieżącej sesji. Przekaż ścieżkę do requirements doc gdy istnieje; w przeciwnym razie przekaż zwięzłe podsumowanie sfinalizowanych decyzji brainstormu. Nie drukuj podsumowania końcowego.

**Jeśli użytkownik wybiera "Zadaj więcej pytań":** Wróć do fazy 1.3 (Dialog) i kontynuuj zadawanie pytań jedno na raz. Sonduj głębiej edge cases, ograniczenia, preferencje lub niezbadane obszary. Kontynuuj aż użytkownik jest zadowolony, potem wróć do fazy 4.

**Jeśli użytkownik wybiera "Przejrzyj i dopracuj":**

Przeczytaj requirements doc krytycznie, zaproponuj poprawki i zastosuj je po akceptacji użytkownika. Po zakończeniu review, wróć do opcji fazy 4.

#### 4.R Zakończenie trybu roastu — sugestia utrwalenia

W trybie roastu nie przedstawiasz opcji z 4.1. Gdy wyłoniły się decyzje warte zachowania, na końcu sesji zasugeruj **konkretny istniejący skill** do ich utrwalenia — **maksymalnie jedna sugestia na typ artefaktu** w całej sesji:

- **Rozwiązanie konkretnego problemu technicznego** (przyczyna + poprawka) → `/dev-compound`
- **Rozstrzygnięcie scope'u, kryteriów sukcesu albo zachowań produktu** → przejście w zwykły brainstorm (Faza 3) i zapis dokumentu wymagań
- **Plan techniczny większej zmiany** → `/dev-plan`
- **Kanoniczne znaczenie terminu domenowego** → hasło w `docs/CONCEPTS.md` (jedno hasło jako cienki indeks), przez `/dev-compound` (ma krok słownika) albo bezpośredni dopisek

Format: jedna linia na końcu odpowiedzi, np. _„Decyzja o granicy Customer/User warta utrwalenia — zapisać ją jako dokument wymagań?”_. Nie tworzysz tych artefaktów sam: sugerujesz, user decyduje.

#### 4.3 Podsumowanie końcowe

Używaj podsumowania końcowego tylko gdy ten przebieg workflow się kończy lub przekazuje dalej, nie gdy wracasz do opcji fazy 4.

Gdy ukończony i gotowy do planowania:

```text
Brainstorm ukończony!

Requirements doc: docs/brainstorms/YYYY-MM-DD-<topic>-requirements.md  # jeśli został stworzony

Kluczowe decyzje:
- [Decyzja 1]
- [Decyzja 2]

Rekomendowany następny krok: `/dev-plan`
```

Jeśli użytkownik pauzuje z niepustym `Do rozwiązania przed planowaniem`:

```text
Brainstorm wstrzymany.

Requirements doc: docs/brainstorms/YYYY-MM-DD-<topic>-requirements.md  # jeśli został stworzony

Planowanie jest zablokowane przez:
- [Blokujące pytanie 1]
- [Blokujące pytanie 2]

Wznów `/dev-brainstorm` gdy będziesz gotowy rozwiązać te pytania.
```
