# CI projektu i ochrona gałęzi

`ci.yml` to GitHub Actions dla projektu z szablonu. Na każdym PR-ze i po każdym pushu na `main` uruchamia skrypty
`typecheck`, `lint`, `test` i `build` z `package.json` (brak skryptu = krok pominięty). Na PR-ze dodatkowo biegną bramki
domknięcia (`.claude/scripts/bramki/bramki.mjs`) na zmianach od punktu rozejścia z gałęzią docelową, czyli to samo, co
autopilot sprawdza po każdej fazie. CI sprawdza kod niezależnie od tego, co zrobił agent, więc łapie też zmiany zrobione
poza autopilotem.

## Instalacja (raz na projekt)

W korzeniu projektu:

```bash
mkdir -p .github/workflows
cp .claude/templates/ci/ci.yml .github/workflows/ci.yml
git add .github/workflows/ci.yml && git commit -m "CI z szablonu" && git push
```

Hook `blokady-bramek` nie pozwala Claude'owi zapisać `.github/workflows/`, więc kopiujesz sam albo uruchamiasz sesję
z `CLAUDE_BLOKADY_BRAMEK=wylaczone`. Projekt z własnym CI: porównaj kroki i dopisz brakujące zamiast nadpisywać plik.

Po pushu otwórz zakładkę **Actions** i sprawdź, że przebieg `ci` jest zielony. Czerwony na czystym `main` znaczy, że
projekt już ma czerwony test albo lint: najpierw to napraw, inaczej ochrona gałęzi zablokuje każdy PR.

## Ochrona gałęzi: tylko zielone CI

Ustawienie wymaga zielonego CI przed merge'em PR-a i niczego więcej: bez wymaganej akceptacji i bez CODEOWNERS, bo
`/dev-pr` scala PR z Twojego konta.

1. W repozytorium na GitHubie: **Settings** → w sekcji „Code, planning, and automation” **Branches**.
2. **Add classic branch protection rule**, w polu „Branch name pattern” wpisz `main`.
3. Zaznacz **Require status checks to pass before merging**, w wyszukiwarce wpisz `sprawdzenie` i wybierz ten check.
   Check pojawia się na liście dopiero po pierwszym przebiegu `ci`, dlatego najpierw instalacja i push.
4. **Require branches to be up to date before merging** zostaw odznaczone: przy jednym zadaniu naraz to tylko dodatkowe
   przebiegi CI.
5. **Require a pull request before merging** i **Do not allow bypassing the above settings** zostaw odznaczone.
   `/dev-pr` po merge'u wypycha na `main` commit compoundu i `CLAUDE.md`; jako administrator możesz to robić tylko wtedy,
   gdy reguła Cię nie obejmuje.
6. **Create**.

Jak to działa w praktyce: `/dev-pr` scala przez `gh pr merge` bez `--admin`, więc przy czerwonym albo trwającym CI merge
się nie uda i raport poda powód. Ty w przeglądarce zobaczysz przy czerwonym CI przycisk scalenia mimo wymagań (jesteś
administratorem). Używaj go tylko świadomie.

## Czas i koszt

Typowy przebieg to 2–6 minut. Najdłużej trwa Stryker w bramkach, bo mutuje zmienione linie z testami; na dużym PR-ze
całego zadania może to być kilkanaście minut (limit joba: 30 minut). Repo prywatne zużywa minuty Actions z planu
GitHuba.
