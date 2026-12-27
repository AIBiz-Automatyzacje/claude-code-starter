#!/usr/bin/env bash
#
# sync-template.sh — synchronizuje maszynerię workflow (.claude/) z repo szablonu
# claude-code-starter do bieżącego projektu. "Szablon zawsze wygrywa": pliki wspólne
# są nadpisywane wersją z szablonu, ale nadpisywane/usuwane pliki najpierw lądują
# w backupie (ścieżka odwrotu). Pliki lokalne, których szablon nigdy nie miał
# (np. własne skille projektu), pozostają nietknięte.
#
# Użycie:
#   sync-template.sh              # sprawdź + zaaplikuj zmiany (tryb domyślny)
#   sync-template.sh --dry-run    # tylko pokaż co by się zmieniło, nic nie ruszaj
#   sync-template.sh --force      # aplikuj nawet gdy SHA szablonu == ostatni sync
#
# Zmienne środowiskowe (nadpisania, głównie do testów):
#   TEMPLATE_REPO_URL   domyślnie szablon.repo z .claude/stack/profil.json projektu, bez niego
#                       https://github.com/AIBiz-Automatyzacje/claude-code-starter.git
#   TEMPLATE_BRANCH     domyślnie main
#   TEMPLATE_LOCAL_SRC  lokalna ścieżka do źródła zamiast klonowania (do testów)
#   PROJECT_DIR         katalog projektu docelowego (domyślnie: $CLAUDE_PROJECT_DIR / git toplevel / pwd)

# Caly skrypt w bloku { …; exit; }: bash parsuje blok w calosci przed wykonaniem. Bez niego sync, ktory podmienia ten plik
# (szablon zmienil sync-template.sh), konczyl skrypt z nowej tresci od starego offsetu — blad skladni, pliki podmienione,
# marker wersji i manifest nie (dashboard 02.11). `exit` przed `}` nie pozwala czytac pliku dalej po podmianie.
{
set -euo pipefail

DOMYSLNE_REPO="https://github.com/AIBiz-Automatyzacje/claude-code-starter.git"
BRANCH="${TEMPLATE_BRANCH:-main}"
LOCAL_SRC="${TEMPLATE_LOCAL_SRC:-}"

MANAGED_ROOT=".claude"
# Pliki lokalne (nietrackowane w szablonie) — nigdy nie ruszamy, nawet gdyby
# przypadkiem pojawiły się w źródle.
EXCLUDE_PATHS=(".claude/settings.local.json")

DRY_RUN=0
FORCE=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --force)   FORCE=1 ;;
    *) echo "Nieznany argument: $arg" >&2; exit 2 ;;
  esac
done

# --- Ustal katalog projektu docelowego ---
if [[ -n "${PROJECT_DIR:-}" ]]; then
  :
elif [[ -n "${CLAUDE_PROJECT_DIR:-}" ]]; then
  PROJECT_DIR="$CLAUDE_PROJECT_DIR"
elif PROJECT_DIR="$(git rev-parse --show-toplevel 2>/dev/null)"; then
  :
else
  PROJECT_DIR="$(pwd)"
fi

command -v git >/dev/null 2>&1 || { echo "BŁĄD: brak 'git' w PATH." >&2; exit 3; }

# --- Ustal repo szablonu ---
# Wariant stacku publikuje się do własnego repo (Expo: workspace-template-mobile), więc domyślny adres niesie profil stacku
# projektu: klucz szablon.repo w .claude/stack/profil.json (plan szablonu mobile z rdzenia, IU-3.4). Bez profilu, klucza albo
# node zostaje claude-code-starter; TEMPLATE_REPO_URL wygrywa z oboma. Niepoprawny klucz to błąd, nie cichy powrót do
# claude-code-starter: projekt mobile dostałby wariant web.
repo_z_profilu() {
  local profil="$PROJECT_DIR/$MANAGED_ROOT/stack/profil.json"
  [[ -f "$profil" ]] && command -v node >/dev/null 2>&1 || return 0
  node -e '
    const profil = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))
    const repo = profil.szablon?.repo
    if (repo === undefined) process.exit(0)
    if (typeof repo !== "string" || !/^(https:\/\/|ssh:\/\/|git@|file:\/\/)\S+$/.test(repo)) process.exit(1)
    process.stdout.write(repo)
  ' "$profil"
}
if ! PROFIL_REPO="$(repo_z_profilu)"; then
  echo "BŁĄD: niepoprawny szablon.repo w $MANAGED_ROOT/stack/profil.json (oczekiwany adres git)." >&2
  exit 7
fi
REPO_URL="${TEMPLATE_REPO_URL:-${PROFIL_REPO:-$DOMYSLNE_REPO}}"

VERSION_FILE="$PROJECT_DIR/$MANAGED_ROOT/.template-version"
MANIFEST_FILE="$PROJECT_DIR/$MANAGED_ROOT/.template-manifest"
# Odciski plików (hash gita) z chwili syncu — telemetria porównuje z nimi skrypt, który się faktycznie wykonał
# (`run.szablon.zgodny`, .claude/scripts/telemetria/szablon.mjs). Osobny plik, żeby nie zmieniać formatu manifestu,
# na którym stoi wykrywanie usuniętych plików (REMOVE).
HASHES_FILE="$PROJECT_DIR/$MANAGED_ROOT/.template-hashes"
# Wywolywana po zapisie manifestu. Jeden proces gita dla wszystkich plików (stdin-paths), wiersz: <hash>\t<ścieżka względna>.
zapisz_hashe() {
  local hashe
  hashe="$(printf '%s\n' "${MANAGED[@]/#/$PROJECT_DIR/}" | git hash-object --stdin-paths)"
  paste <(printf '%s\n' "$hashe") <(printf '%s\n' "${MANAGED[@]}") > "$HASHES_FILE"
}

# Pierwsza instalacja (brak .template-version przed syncem): doctor projektu (PLAN-POPRAWY P2) — brak narzędzia ma
# wyjść teraz, nie w pierwszym runie. Wynik doctora nie zmienia kodu wyjścia syncu: sync się udał, braki to zadanie
# dla usera (tabela z komendami instalacji). Szablon sprzed P2 nie ma doctora — wtedy krok się nie odbywa.
doctor_pierwszej_instalacji() {
  local doctor="$PROJECT_DIR/$MANAGED_ROOT/scripts/doctor/doctor.sh" kod=0
  [[ -z "$LOCAL_SHA" && -f "$doctor" ]] || return 0
  echo "--- DOCTOR (pierwsza instalacja) ---"
  bash "$doctor" "$PROJECT_DIR" || kod=$?
  echo "DOCTOR_KOD: $kod"
}

# Runner testów projektu (P22 A1) — przy każdym syncu, nie tylko pierwszym: vitest/jest bez wykluczenia .claude/**
# zbiera pliki testów spod .claude/ (testy sprzed wykluczenia __tests__/ z synca, ich kopie w .backups/, własne testy projektu)
# i autopilot zatrzymuje się na `npm test` na starcie. Linia tylko przy problemie, z gotową poprawką.
runner_testow() {
  local skrypt="$PROJECT_DIR/$MANAGED_ROOT/scripts/doctor/runner-testow.mjs" wynik element stan szczegol poprawka
  [[ -f "$skrypt" ]] && command -v node >/dev/null 2>&1 || return 0
  wynik="$(node "$skrypt" "$PROJECT_DIR" 2>/dev/null)" || return 0
  IFS=$'\t' read -r element stan szczegol poprawka <<< "$wynik"
  [[ "$stan" == BRAK ]] || return 0
  echo "RUNNER TESTÓW: $szczegol — poprawka: $poprawka"
}

# Higiena projektu (02.11) — przy każdym syncu: sync przenosi tylko maszynerię .claude/, a stara baza wiedzy, przerośnięty
# CLAUDE.md, pozostałości starego zestawu czy bajt NUL w wiedzy przechodziły niezauważone. Linia tylko przy problemie, z naprawą.
# Pierwsza instalacja pokazuje te same wiersze w tabeli doctora.
higiena_projektu() {
  local skrypt="$PROJECT_DIR/$MANAGED_ROOT/scripts/doctor/higiena.mjs" wynik element stan szczegol naprawa
  [[ -n "$LOCAL_SHA" && -f "$skrypt" ]] && command -v node >/dev/null 2>&1 || return 0
  wynik="$(node "$skrypt" "$PROJECT_DIR" 2>/dev/null)" || return 0
  while IFS=$'\t' read -r element stan szczegol naprawa; do
    [[ "$stan" == UWAGA ]] && echo "HIGIENA: $element — $szczegol — naprawa: $naprawa"
  done <<< "$wynik"
  return 0
}

# Brakujące kontrole jakości — przy każdym syncu, także pierwszym i bez zmian w szablonie: sync przenosi tylko .claude/, a narzędzia
# kontroli są w plikach projektu, więc AA Exam po syncu nadal ich nie miał i nikt o tym nie powiedział. Skrypt niczego nie dodaje:
# linie są wejściem do pytania. Ostatnia linia wskazuje instrukcję, bo sesja, która pobrała nową wersję, ma w pamięci stary SKILL.md.
brakujace_kontrole() {
  local skrypt="$PROJECT_DIR/$MANAGED_ROOT/scripts/doctor/brakujace-kontrole.mjs" wynik nazwa szczegol naprawa klucz
  [[ -f "$skrypt" ]] && command -v node >/dev/null 2>&1 || return 0
  if ! wynik="$(node "$skrypt" "$PROJECT_DIR" --propozycje 2>/dev/null)"; then
    echo "KONTROLE: nie sprawdzono, których brakuje — uruchom: node .claude/scripts/doctor/brakujace-kontrole.mjs . --propozycje"
    return 0
  fi
  [[ -n "$wynik" ]] || return 0
  while IFS=$'\t' read -r nazwa szczegol naprawa klucz; do
    echo "KONTROLA: $nazwa — $szczegol — naprawa: $naprawa — odmowa: \"$klucz\": \"nie\""
  done <<< "$wynik"
  echo "PYTANIE O KONTROLE: po raporcie przeczytaj $MANAGED_ROOT/skills/sync-template/references/dodanie-kontroli.md i zapytaj operatora, czy dodać kontrole z linii KONTROLA."
}

# --- Przygotuj źródło (klon albo lokalna ścieżka) ---
TMP_CLONE=""
LISTA_PLIKOW=""
# `return 0` na końcu jest istotne: funkcja biegnie z trapu EXIT, więc jej kod wyjścia
# NADPISUJE kod wyjścia skryptu. Bez tego przy TEMPLATE_LOCAL_SRC (pusty TMP_CLONE)
# nieudany test `[[ -n "" ]]` zamieniał udany sync w exit 1.
cleanup() {
  [[ -n "$TMP_CLONE" && -d "$TMP_CLONE" ]] && rm -rf "$TMP_CLONE"
  [[ -n "$LISTA_PLIKOW" ]] && rm -f "$LISTA_PLIKOW"
  return 0
}
trap cleanup EXIT

if [[ -n "$LOCAL_SRC" ]]; then
  SRC="$LOCAL_SRC"
  [[ -d "$SRC/$MANAGED_ROOT" ]] || { echo "BŁĄD: $SRC nie zawiera $MANAGED_ROOT." >&2; exit 4; }
  UPSTREAM_SHA="$(git -C "$SRC" rev-parse HEAD 2>/dev/null || echo "local-src")"
else
  TMP_CLONE="$(mktemp -d "${TMPDIR:-/tmp}/sync-template.XXXXXX")"
  # Klonujemy do podkatalogu (git wymaga pustego celu); log błędu trzymamy obok,
  # żeby nie "zabrudzić" katalogu docelowego przed klonem.
  clone_dir="$TMP_CLONE/repo"
  clone_err="$TMP_CLONE/clone.err"
  if ! git clone --quiet --depth 1 --branch "$BRANCH" "$REPO_URL" "$clone_dir" 2>"$clone_err"; then
    echo "BŁĄD: nie udało się sklonować szablonu z $REPO_URL (branch $BRANCH)." >&2
    echo "--- git clone stderr ---" >&2
    cat "$clone_err" >&2 2>/dev/null || true
    echo "Sprawdź dostęp do repo (prywatne? wymaga logowania: 'gh auth login' lub git credentials) i połączenie sieciowe." >&2
    exit 5
  fi
  SRC="$clone_dir"
  UPSTREAM_SHA="$(git -C "$SRC" rev-parse HEAD)"
fi

LOCAL_SHA=""
[[ -f "$VERSION_FILE" ]] && LOCAL_SHA="$(tr -d ' \n' < "$VERSION_FILE" 2>/dev/null || true)"

# Weryfikacja partii 26–45, punkt 55 (27): pierwszy sync po wyłączeniu testów maszynerii idzie jeszcze starym skryptem z projektu,
# kopiuje testy, wpisuje je do manifestu i zapisuje nowy SHA — następny sync kończył się UP_TO_DATE i testy zostawały do kolejnego
# commitu szablonu. Manifest ze ścieżką __tests__/ wymusza pełną ścieżkę: testy trafiają do REMOVE.
STARE_TESTY=0
[[ -f "$MANIFEST_FILE" ]] && grep -q '/__tests__/' "$MANIFEST_FILE" && STARE_TESTY=1

# --- Szybkie wyjście, gdy nic się nie zmieniło ---
if [[ "$FORCE" -eq 0 && "$STARE_TESTY" -eq 0 && -n "$LOCAL_SHA" && "$LOCAL_SHA" == "$UPSTREAM_SHA" ]]; then
  echo "STATUS: UP_TO_DATE"
  echo "SHA: $UPSTREAM_SHA"
  echo "Szablon jest aktualny — brak zmian w workflow do zaciągnięcia."
  runner_testow
  higiena_projektu
  brakujace_kontrole
  exit 0
fi

# --- Zbuduj listę plików zarządzanych przez szablon ($MANAGED_ROOT/**, trackowane, bez wykluczeń i bez testów) ---
is_excluded() {
  local p="$1"
  for ex in "${EXCLUDE_PATHS[@]}"; do [[ "$p" == "$ex" ]] && return 0; done
  return 1
}

# Testy maszynerii (__tests__/) to testy repo szablonu: importują ajv, yaml i stacks/, których projekt nie ma, a w projekcie
# nic ich nie uruchamia (aa-exam po syncu: 11 z 1390 czerwonych wyglądało jak uszkodzony sync). Filtr stoi tutaj, a nie
# w EXCLUDE_PATHS: plik spoza MANAGED, który jest w manifeście poprzedniego syncu, trafia do REMOVE (backup, usunięcie),
# więc testy zsynchronizowane wcześniej znikają, zamiast zostać jako pliki spoza szablonu.
is_test_path() { [[ "$1" == */__tests__/* ]]; }

# Lista przez plik, nie przez `< <(git …)`: kodu wyjścia procesu z podstawienia nikt nie sprawdza, więc git przerwany w połowie
# dawał urwaną listę, a pliki spoza niej trafiały do REMOVE. Bajtów NUL (-z) zmienna basha nie przechowa.
LISTA_PLIKOW="$(mktemp "${TMPDIR:-/tmp}/sync-template-lista.XXXXXX")"
if ! git -C "$SRC" ls-files -z "$MANAGED_ROOT" > "$LISTA_PLIKOW"; then
  echo "BŁĄD: git nie wypisał całej listy plików szablonu — NIE aplikuję zmian, projekt pozostaje nietknięty. Ponów sync; gdy błąd wraca, uszkodzone jest źródło szablonu." >&2
  exit 6
fi

declare -a MANAGED=()
while IFS= read -r -d '' rel; do
  is_excluded "$rel" && continue
  is_test_path "$rel" && continue
  MANAGED+=("$rel")
done < "$LISTA_PLIKOW"

if [[ "${#MANAGED[@]}" -eq 0 ]]; then
  echo "BŁĄD: źródło nie ma żadnych trackowanych plików w $MANAGED_ROOT (nieoczekiwane)." >&2
  exit 6
fi

# --- Klasyfikuj: ADD (nowy), UPDATE (różny), SAME (identyczny) ---
declare -a ADD=() UPDATE=() SAME=()
for rel in "${MANAGED[@]}"; do
  local_path="$PROJECT_DIR/$rel"
  src_path="$SRC/$rel"
  if [[ ! -e "$local_path" ]]; then
    ADD+=("$rel")
  elif cmp -s "$src_path" "$local_path"; then
    SAME+=("$rel")
  else
    UPDATE+=("$rel")
  fi
done

# --- REMOVE: pliki z poprzedniego manifestu, których szablon już nie ma i które
#     nadal istnieją lokalnie (usunięte upstream — nie lokalne dodatki projektu). ---
# Bash 3.2 (macOS) nie ma associative arrays — członkostwo sprawdzamy dopasowaniem całego wiersza w newline-delimited liście
# plików zarządzanych, w samym bashu. Bez potoku: przy `printf | grep -q` i pipefail grep kończył po trafieniu, printf dostawał
# „Broken pipe”, a plik obecny w szablonie trafiał do REMOVE i znikał z projektu (2026-12-19). Cudzysłowy w `case` wyłączają
# znaki wzorca w ścieżce.
MANAGED_NL=$'\n'"$(printf '%s\n' "${MANAGED[@]}")"$'\n'
in_managed() { case "$MANAGED_NL" in *$'\n'"$1"$'\n'*) return 0 ;; esac; return 1; }

# WYCOFANE to wszystkie takie ścieżki, także już nieobecne: po przerwanym syncu zostają po nich puste katalogi. `-f`, nie `-e`: gdy
# szablon zamienił plik na katalog, a sync przerwano po jego utworzeniu, katalog nie jest plikiem do usunięcia.
declare -a REMOVE=() WYCOFANE=()
if [[ -f "$MANIFEST_FILE" ]]; then
  while IFS= read -r rel; do
    [[ -z "$rel" ]] && continue
    is_excluded "$rel" && continue
    if ! in_managed "$rel"; then
      WYCOFANE+=("$rel")
      if [[ -f "$PROJECT_DIR/$rel" ]]; then REMOVE+=("$rel"); fi
    fi
  done < "$MANIFEST_FILE"
fi

# --- Raport nagłówkowy ---
echo "STATUS: CHANGES"
echo "SHA_FROM: ${LOCAL_SHA:-<brak / pierwszy sync>}"
echo "SHA_TO: $UPSTREAM_SHA"
echo "COUNTS: nowe=${#ADD[@]} zmienione=${#UPDATE[@]} usuniete=${#REMOVE[@]} bez_zmian=${#SAME[@]}"

# Uwaga: pod bash 3.2 (macOS) + `set -u` rozwinięcie PUSTEJ tablicy "${arr[@]}"
# rzuca "unbound variable", dlatego wszędzie używamy idiomu "${arr[@]+"${arr[@]}"}".
print_list() { local label="$1"; shift; [[ "$#" -eq 0 ]] && return; printf '%s:\n' "$label"; printf '  %s\n' "$@"; }
print_list "NOWE" "${ADD[@]+"${ADD[@]}"}"
print_list "ZMIENIONE" "${UPDATE[@]+"${UPDATE[@]}"}"
print_list "USUNIETE" "${REMOVE[@]+"${REMOVE[@]}"}"

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "DRY_RUN: nic nie zapisano."
  exit 0
fi

if [[ "${#ADD[@]}" -eq 0 && "${#UPDATE[@]}" -eq 0 && "${#REMOVE[@]}" -eq 0 ]]; then
  # Treść identyczna, różnił się tylko SHA — zaktualizuj marker i wyjdź.
  printf '%s\n' "${MANAGED[@]}" > "$MANIFEST_FILE"
  zapisz_hashe
  printf '%s\n' "$UPSTREAM_SHA" > "$VERSION_FILE"
  echo "APPLIED: brak różnic w plikach — zaktualizowano tylko marker wersji."
  runner_testow
  higiena_projektu
  doctor_pierwszej_instalacji
  brakujace_kontrole
  exit 0
fi

# --- Bramka składni workflowów (audyt 2026-09-06, N1) ---
# Powód: commit 5775b79 wniósł do szablonu nieescapowany backtick wewnątrz template
# literala w dev-docs-execute-wf.js. Plik przestał być poprawnym ESM, więc runtime
# NIE rejestrował workflowu — a autopilot padał dopiero przy wejściu w fazę 1 na
# "no workflow with that name", po całym bootstrapie. Sync roznosił ten defekt do
# każdego projektu, a dwa z nich diagnozowały go niezależnie.
# Sprawdzamy ŹRÓDŁO przed apply: zepsuty workflow ma tu nie wejść do projektu.
# `node --check` się nie nadaje (workflowy mają `return` na górnym poziomie), więc
# parsujemy tak jak runtime: opakowane w funkcję async, bez wykonania.
if command -v node >/dev/null 2>&1; then
  WF_ZLE=""
  for rel in "${ADD[@]+"${ADD[@]}"}" "${UPDATE[@]+"${UPDATE[@]}"}"; do
    case "$rel" in
      "$MANAGED_ROOT"/workflows/*.js) ;;
      *) continue ;;
    esac
    if ! node -e '
      const fs = require("fs"), vm = require("vm");
      const src = fs.readFileSync(process.argv[1], "utf8").replace(/^export\s+const\s/m, "const ");
      new vm.Script("(async () => {\n" + src + "\n})()", { filename: process.argv[1] });
    ' "$SRC/$rel" 2>/dev/null; then
      WF_ZLE="$WF_ZLE  $rel"$'\n'
    fi
  done
  if [[ -n "$WF_ZLE" ]]; then
    echo "BŁĄD: workflow(y) w szablonie nie parsują się — NIE aplikuję zmian."
    printf '%s' "$WF_ZLE"
    echo "Runtime nie zarejestrowałby tych workflowów, a błąd wyszedłby dopiero przy ich wywołaniu."
    echo "Najczęstsza przyczyna: nieescapowany backtick albo \${...} w treści promptu wewnątrz template literala."
    echo "Napraw w repo szablonu i ponów sync. Projekt pozostaje nietknięty."
    exit 1
  fi
fi

# --- Backup nadpisywanych/usuwanych plików (ścieżka odwrotu) ---
BACKUP_DIR="$PROJECT_DIR/$MANAGED_ROOT/.backups/$(date +%Y%m%d-%H%M%S)"
backup_file() {
  local rel="$1" dest="$BACKUP_DIR/$1"
  mkdir -p "$(dirname "$dest")"
  cp -p "$PROJECT_DIR/$rel" "$dest"
}
for rel in "${UPDATE[@]+"${UPDATE[@]}"}"; do backup_file "$rel"; done
for rel in "${REMOVE[@]+"${REMOVE[@]}"}"; do backup_file "$rel"; done

# --- Sprzątnij katalogi opróżnione przez REMOVE (audyt 2026-09-06, N8) ---
# Usunięcie skilla ze szablonu kasowało jego SKILL.md, ale zostawiało pusty
# katalog .claude/skills/<nazwa>/ — widmo mylące przy `ls`. Wspinamy się od
# katalogu pliku w górę, aż do $MANAGED_ROOT; `rmdir` odmawia na niepustym
# katalogu, więc nigdy nie usunie niczego, co zawiera lokalne pliki projektu.
prune_empty_dirs() {
  local d="$(dirname "$PROJECT_DIR/$1")" stop="$PROJECT_DIR/$MANAGED_ROOT"
  while [[ "$d" != "$stop" && "$d" == "$stop"/* ]] && rmdir "$d" 2>/dev/null; do
    d="$(dirname "$d")"
  done
}
# Usuwanie przed kopiowaniem: plik z nową pisownią nazwy powstaje wtedy od nowa, pod nazwą z szablonu. Kopie są już w backupie,
# a przerwanie w tym miejscu nadrabia następny sync (marker wersji jest zapisywany na końcu).
for rel in "${REMOVE[@]+"${REMOVE[@]}"}"; do rm -f "$PROJECT_DIR/$rel"; done
for rel in "${WYCOFANE[@]+"${WYCOFANE[@]}"}"; do prune_empty_dirs "$rel"; done

# --- Aplikuj ---
copy_in() {
  local rel="$1" dest="$PROJECT_DIR/$1"
  mkdir -p "$(dirname "$dest")"
  cp -p "$SRC/$rel" "$dest"
}
for rel in "${ADD[@]+"${ADD[@]}"}";       do copy_in "$rel"; done
for rel in "${UPDATE[@]+"${UPDATE[@]}"}"; do copy_in "$rel"; done
# Ścieżka z REMOVE bywa tym samym plikiem co ścieżka z szablonu: szablon zmienił tylko wielkość liter w nazwie, a dysk jej nie
# rozróżnia (macOS, Windows), albo w projekcie jest dowiązanie. Usunięcie zabrało wtedy plik z grupy SAME — wraca z szablonu.
for rel in "${SAME[@]+"${SAME[@]}"}"; do [[ -e "$PROJECT_DIR/$rel" ]] || copy_in "$rel"; done

# --- Zaktualizuj manifest, odciski i marker wersji ---
# Marker zawsze ostatni: przy przerwaniu wcześniej następny sync powtarza pracę, zamiast skończyć na UP_TO_DATE z brakami.
printf '%s\n' "${MANAGED[@]}" > "$MANIFEST_FILE"
zapisz_hashe
printf '%s\n' "$UPSTREAM_SHA" > "$VERSION_FILE"

echo "APPLIED: zaaplikowano zmiany."
if [[ "${#UPDATE[@]}" -gt 0 || "${#REMOVE[@]}" -gt 0 ]]; then
  echo "BACKUP: $BACKUP_DIR"
fi
# N2: instrukcje i skille są buforowane w sesji — autopilot w sesji sprzed syncu działałby na starej maszynerii.
echo "NOWA SESJA: .claude/ się zmieniło — otwórz nową sesję Claude Code przed /dev-autopilot-wf (bieżąca sesja ma w pamięci starą maszynerię)."
runner_testow
higiena_projektu
doctor_pierwszej_instalacji
brakujace_kontrole
exit
}
