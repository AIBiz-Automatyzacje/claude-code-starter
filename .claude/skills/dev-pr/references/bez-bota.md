# `/dev-pr` — tryb bez bota

Czytasz ten plik, gdy projekt nie ma bota recenzji: `node .claude/scripts/pr/tryb-recenzji.mjs` zwraca `recenzjaPr: "bez-bota"`,
komenda operatora niesie `--bez-bota` albo operator odpowiedział „Projekt bez bota recenzji” na pytanie o config. Numery kroków
i etapy workflowu są z `SKILL.md`.

CodeRabbit jest opcjonalny: zmienia tylko to, kto recenzuje PR jako pierwszy. Projekt bez niego domyka PR tym trybem.

- **Włącza go operator, nigdy Ty.** Trzy źródła: zapis w pliku projektu (`node .claude/scripts/pr/tryb-recenzji.mjs` zwraca
  `recenzjaPr: "bez-bota"` — sprawdzasz to przed krokiem 1 w każdym wywołaniu), `--bez-bota` w komendzie `/dev-pr` wpisanej przez
  operatora (jedno wywołanie, bez zapisu) albo odpowiedź „Projekt bez bota recenzji” na pytanie o config (krok 1). Brak
  `.coderabbit.yaml` ani brak check-runu bota po pushu nie dowodzą, że bota nie ma: bot bywa wstrzymany, pomija PR albo wyczerpał
  limit planu, a w takim projekcie bramka recenzji czubka ma zostać. Pole `blad` w wyniku skryptu pokazujesz operatorowi i idziesz
  trybem z botem.
- **Zapis wyboru.** Po odpowiedzi „Projekt bez bota recenzji”: `node .claude/scripts/pr/tryb-recenzji.mjs --ustaw bez-bota`
  (plik `.claude/projekt.json`; szablon go nie dostarcza, więc `/sync-template` go nie nadpisze), commit tego pliku jawną ścieżką
  na `feature/<zadanie>` i znów krok 1. Z pliku czytają też `/dev-plan` i archiwizacja: próg 150 plików to limit recenzji bota
  i w projekcie bez bota jest tylko uwagą.
- **Stałe odpowiedzi operatora** (krok 1): o prośby do bota nie pytasz, o stronę po wdrożeniu tak.
- **Każdy etap workflowu** dostaje `bezBota: true`. Start nie sprawdza wtedy configu bota ani progu 150 plików jego recenzji
  (ostrzeżenie o bazie PR zostaje).
- **Krok 1** idzie jak zwykle: czyste drzewo, zmiany po archiwizacji, P3 z realnym scenariuszem, zgoda na wysłanie, krótkie
  review. Krótkie review jest tu jedynym review zmian po archiwizacji; każda faza przeszła własne review w autopilocie.
- **Kroki 2–5 pomijasz**: nie czekasz na bota i nie wołasz etapów `zbierz`, `napraw` ani `decyzja`. Tur nie ma.
- **CI przed bramką**: etapu `tury` tu nie ma, więc o CI dbasz sam. Uruchom `node .claude/scripts/pr/ci-pr.mjs --czekaj-min 9` (limit czasu komendy
  600 s); `w-toku` → jeszcze raz, najwyżej 4 razy. `czerwone` → `Workflow({scriptPath: ".claude/workflows/dev-pr-wf.js", args: {etap: "napraw-ci", zadanie, ci, bezBota: true}})`
  z `ci` = wynik skryptu bez zmian, potem skrypt od nowa; najwyżej 2 naprawy na sesję. `ciNieruszone` to przyczyny poza kodem: podajesz je operatorowi.
  Wynik wpisujesz do linii „CI PR” raportu, tak jak w trybie z botem.
- **Krok 6, merge**: etap `merge` z `bezBota: true` w każdym wywołaniu, razem z wcześniejszymi potwierdzeniami (`przedMergemZrobione`, `zgodaBezCi`). Warunki: `mergeable = MERGEABLE`, `mergeStateStatus = CLEAN`, zero otwartych
  wątków (recenzja człowieka na GitHubie też je tworzy), CI zielone i PR ma choć jeden check CI. `niespelnione` z warunkiem
  „CI istnieje albo zgoda operatora (tryb bez bota)” → `AskUserQuestion` w każdym trybie, także autonomicznym: „PR nie ma CI ani
  recenzji bota, więc przed merge'em nie sprawdziło go nic poza naszym pipeline'em. Mergować?” z opcjami „Merguj” (ten sam
  etap z `zgodaBezCi: true` i `auto: true`) i „Jeszcze nie” (raport). Sam tej zgody nie przekazujesz. Otwarte wątki recenzji
  człowieka → raport z ich listą; operator rozstrzyga je sam.
- **Compound PR pomijasz**: opisuje klasy błędów, które bot znalazł po naszym review, a tych nie ma (workflow zwraca
  `POMINIETY`). Kroki z `references/po-mergu.md` robisz sam, zaraz po merge'u: strona po wdrożeniu i zalecenia. Krok „Uzgodnienie CLAUDE.md” idzie jak zwykle.
- **Raport końcowy**: „Tury: nie dotyczy (bez bota)”, „Wątki: nie dotyczy”, „📚 Baza wiedzy: pominięta (tryb bez bota)”; sekcje
  propozycji piszesz jednym słowem „brak”. Polecenie dla kolejnej części i dla nowej sesji niesie `--bez-bota` tylko wtedy,
  gdy tryb przyszedł z flagi, a nie z pliku projektu.
