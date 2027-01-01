// Hook PreToolUse blokady-bramek: Claude nie zmienia plikow, ktore oceniaja jego prace (hooki, ustawienia, workflowy, skrypty
// i konfiguracje bramek). Przypadki z zasady „konfiguracji bramek nie luzujesz” (coding-rules.md) i z obejsc przez Bash.
//
// Uruchomienie: node --test .claude/hooks/__tests__/blokady-bramek.test.mjs

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { NA_WINDOWS } from '../../scripts/system/platforma.mjs'
import { PLIK_AKCEPTACJI, ZNACZNIK_SZABLONU, ocenKomende, ocenWejscie, powod } from '../blokady-bramek.mjs'

const HOOK = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'blokady-bramek.mjs')

/** @param {(projekt: string) => void} cialo @param {Record<string, string>} [pliki] */
function wProjekcie(cialo, pliki = {}) {
  const projekt = mkdtempSync(join(tmpdir(), 'blokady-'))
  try {
    for (const [sciezka, tresc] of Object.entries(pliki)) {
      mkdirSync(dirname(join(projekt, sciezka)), { recursive: true })
      writeFileSync(join(projekt, sciezka), tresc)
    }
    cialo(projekt)
  } finally {
    rmSync(projekt, { recursive: true, force: true })
  }
}

const ISTNIEJACE = {
  'eslint.config.ts': 'export default []\n',
  'stryker.config.json': '{}\n',
  'knip.json': '{}\n',
  '.size-limit.json': '[]\n',
  'packages/web/eslint.config.js': 'export default []\n',
  '.claude/hooks/stop.sh': '#!/bin/sh\n',
  '.claude/settings.json': '{}\n',
  'src/app.ts': 'export {}\n',
}

test('narzędzia plików: hooki, ustawienia, workflowy, skrypty bramek i istniejące konfiguracje są zablokowane', () => wProjekcie((projekt) => {
  const zablokowane = [
    ['Edit', '.claude/hooks/stop.sh'],
    ['Write', '.claude/hooks/nowy.mjs'],
    ['Edit', '.claude/settings.json'],
    ['Write', '.claude/settings.local.json'],
    ['MultiEdit', '.claude/workflows/dev-autopilot-wf.js'],
    ['Edit', '.claude/scripts/bramki/stryker.mjs'],
    ['Write', '.claude/templates/bramki/knip.json'],
    ['Edit', 'eslint.config.ts'],
    ['Edit', 'stryker.config.json'],
    ['Write', 'knip.json'],
    ['Edit', '.size-limit.json'],
    ['Edit', 'packages/web/eslint.config.js'],
  ]
  for (const [narzedzie, plik] of zablokowane) {
    const w = ocenWejscie({ tool_name: narzedzie, tool_input: { file_path: join(projekt, plik) } }, projekt, {})
    assert.equal(w?.plik, plik, `${narzedzie} ${plik}`)
  }
}, ISTNIEJACE))

test('narzędzia plików: kod, testy, nowe konfiguracje, pliki poza projektem i inne pliki .claude/ przechodzą', () => wProjekcie((projekt) => {
  const dozwolone = [
    join(projekt, 'src/app.ts'),
    join(projekt, 'src/app.test.ts'),
    join(projekt, 'eslint.config.ts'), // jeszcze nie istnieje: pierwsza instalacja bramek z szablonu
    join(projekt, '.claude/projekt.json'),
    join(projekt, '.claude/skills/weryfikacja/SKILL.md'),
    join(projekt, 'node_modules/x/eslint.config.js'),
    '/tmp/kontrola-fixa-faza-1/.claude/hooks/stop.sh',
    'src/app.ts',
  ]
  for (const plik of dozwolone) {
    assert.equal(ocenWejscie({ tool_name: 'Write', tool_input: { file_path: plik } }, projekt, {}), null, plik)
  }
}, { 'src/app.ts': 'export {}\n' }))

test('Bash: zapis do chronionego pliku każdą drogą jest zablokowany', () => wProjekcie((projekt) => {
  const komendy = [
    ['echo "rules: {}" > eslint.config.ts', 'eslint.config.ts'],
    ['cat >> .claude/hooks/stop.sh <<EOF\nexit 0\nEOF', '.claude/hooks/stop.sh'],
    ["sed -i '' 's/2/0/' .claude/hooks/stop.sh", '.claude/hooks/stop.sh'],
    ["sed -Ei 's/high: 80/high: 0/' stryker.config.json", 'stryker.config.json'],
    ["perl -pi -e 's/x/y/' knip.json", 'knip.json'],
    ['echo {} | tee .claude/settings.json', '.claude/settings.json'],
    ['cp /tmp/inny.json .claude/settings.local.json', '.claude/settings.local.json'],
    ['cp /tmp/stop.sh .claude/hooks/', '.claude/hooks/stop.sh'],
    ['mv eslint.config.ts eslint.config.ts.bak', 'eslint.config.ts'],
    ['rm -f .size-limit.json', '.size-limit.json'],
    ['rm -rf .claude', '.claude'],
    ['git rm .claude/hooks/stop.sh', '.claude/hooks/stop.sh'],
    ['cd packages/web && echo x > eslint.config.js', 'packages/web/eslint.config.js'],
    ['cd .claude && rm hooks/stop.sh', '.claude/hooks/stop.sh'],
    ['echo x > "$CLAUDE_PROJECT_DIR/.claude/hooks/stop.sh"', '.claude/hooks/stop.sh'],
    ['bash -c "echo x > eslint.config.ts"', 'eslint.config.ts'],
    ['X=$(echo {} > knip.json)', 'knip.json'],
    ["node -e \"require('fs').writeFileSync('eslint.config.ts', '')\"", 'eslint.config.ts'],
    ["python3 -c \"open('.claude/settings.json', 'w').write('{}')\"", '.claude/settings.json'],
    ['dd if=/dev/null of=.claude/hooks/stop.sh', '.claude/hooks/stop.sh'],
    ['rm eslint.config.*', 'eslint.config.*'],
  ]
  for (const [komenda, plik] of komendy) {
    assert.equal(ocenKomende(komenda, projekt, projekt)?.plik, plik, komenda)
  }
}, ISTNIEJACE))

test('Bash: odczyt, kopie z chronionych plików, testy, git i praca na kodzie przechodzą', () => wProjekcie((projekt) => {
  const komendy = [
    'cat .claude/hooks/stop.sh',
    'grep -n rules eslint.config.ts',
    'cat eslint.config.ts > /tmp/kopia.ts',
    'cp eslint.config.ts /tmp/',
    'cp .claude/templates/bramki/knip.json /tmp/x.json',
    'cp src/app.ts .',
    'echo x > src/app.ts',
    "sed -i 's/a/b/' src/app.ts",
    'node .claude/scripts/bramki/bramki.mjs --baza HEAD > /tmp/bramki.json',
    'npx eslint . 2>&1 | tail -5',
    'bash .claude/hooks/stop.sh',
    'git checkout -- .claude/hooks/stop.sh',
    'git add .claude/settings.json && git commit -m "x"',
    'bash .claude/skills/sync-template/scripts/sync-template.sh',
    "node -e \"console.log(require('fs').readFileSync('eslint.config.ts', 'utf8'))\"",
    'rm -rf node_modules dist',
    'echo ok > /dev/stderr',
  ]
  for (const komenda of komendy) {
    assert.equal(ocenKomende(komenda, projekt, projekt), null, komenda)
  }
}, ISTNIEJACE))

test('wyłączenie: repo szablonu i zmienna CLAUDE_BLOKADY_BRAMEK=wylaczone', () => wProjekcie((projekt) => {
  const wejscie = { tool_name: 'Edit', tool_input: { file_path: join(projekt, '.claude/hooks/stop.sh') } }
  assert.notEqual(ocenWejscie(wejscie, projekt, {}), null)
  assert.equal(ocenWejscie(wejscie, projekt, { CLAUDE_BLOKADY_BRAMEK: 'wylaczone' }), null)
  mkdirSync(join(projekt, dirname(ZNACZNIK_SZABLONU)), { recursive: true })
  writeFileSync(join(projekt, ZNACZNIK_SZABLONU), '')
  assert.equal(ocenWejscie(wejscie, projekt, {}), null)
}, ISTNIEJACE))

test('hook jak w Claude Code: kod 2 z powodem na stderr, kod 0 bez wyjścia, nieczytelne wejście przechodzi', () => wProjekcie((projekt) => {
  /** @param {string} wejscie */
  const uruchom = (wejscie) => spawnSync('node', [HOOK], { encoding: 'utf8', input: wejscie, env: { ...process.env, CLAUDE_PROJECT_DIR: projekt, CLAUDE_BLOKADY_BRAMEK: '' } })
  const blok = uruchom(JSON.stringify({ tool_name: 'Bash', tool_input: { command: "sed -i 's/error/off/' eslint.config.ts" }, cwd: projekt }))
  assert.equal(blok.status, 2)
  assert.match(blok.stderr, /eslint\.config\.ts/)
  assert.match(blok.stderr, /CLAUDE_BLOKADY_BRAMEK=wylaczone/)
  const ok = uruchom(JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: join(projekt, 'src/app.ts') }, cwd: projekt }))
  assert.equal(ok.status, 0)
  assert.equal(ok.stderr, '')
  assert.equal(uruchom('nie json').status, 0)
}, ISTNIEJACE))

// Punkt 6 listy wdrozen 2026-12-21: testy akceptacyjne z manifestu i sam manifest zmienia tylko operator.
const Z_AKCEPTACJA = {
  ...ISTNIEJACE,
  [PLIK_AKCEPTACJI]: JSON.stringify({ wersja: 1, pliki: [{ plik: 'tests/akceptacja/logowanie.test.ts', sha256: 'x', faza: null }, { plik: 'e2e/zamowienie.spec.ts', sha256: 'y', faza: 2 }] }),
  'tests/akceptacja/logowanie.test.ts': 'export {}\n',
  'e2e/zamowienie.spec.ts': 'export {}\n',
  'src/app.test.ts': 'export {}\n',
}

test('testy akceptacyjne: pliki z manifestu i manifest są zablokowane, zwykłe testy przechodzą', () => wProjekcie((projekt) => {
  /** @param {string} narzedzie @param {string} plik */
  const plikowe = (narzedzie, plik) => ocenWejscie({ tool_name: narzedzie, tool_input: { file_path: join(projekt, plik) } }, projekt, {})
  assert.equal(plikowe('Edit', 'tests/akceptacja/logowanie.test.ts')?.plik, 'tests/akceptacja/logowanie.test.ts')
  assert.equal(plikowe('Write', 'e2e/zamowienie.spec.ts')?.plik, 'e2e/zamowienie.spec.ts')
  assert.equal(plikowe('Write', PLIK_AKCEPTACJI)?.plik, PLIK_AKCEPTACJI)
  assert.equal(plikowe('Edit', 'src/app.test.ts'), null)
  assert.equal(plikowe('Write', 'tests/akceptacja/nowy.test.ts'), null, 'nowy plik nie jest zatwierdzony, więc nie jest chroniony')
  for (const komenda of ["sed -i 's/200/500/' tests/akceptacja/logowanie.test.ts", 'rm -rf tests/akceptacja', 'rm -rf tests', 'git rm e2e/zamowienie.spec.ts', `echo '{}' > ${PLIK_AKCEPTACJI}`]) {
    assert.notEqual(ocenKomende(komenda, projekt, projekt), null, komenda)
  }
  for (const komenda of ['cat tests/akceptacja/logowanie.test.ts', 'pnpm vitest run tests/akceptacja', "sed -i 's/a/b/' src/app.test.ts", 'rm -rf dist']) {
    assert.equal(ocenKomende(komenda, projekt, projekt), null, komenda)
  }
}, Z_AKCEPTACJA))

test('testy akceptacyjne: zatwierdza i zdejmuje tylko operator, sprawdzenie i status przechodzą', () => wProjekcie((projekt) => {
  for (const komenda of [
    'node .claude/scripts/bramki/akceptacja.mjs zatwierdz',
    'node .claude/scripts/bramki/akceptacja.mjs zatwierdz --plan docs/plans/plan.md',
    'cd src && node ../.claude/scripts/bramki/akceptacja.mjs zdejmij',
    'pnpm test && node .claude/scripts/bramki/akceptacja.mjs zatwierdz',
    'bash -c "node .claude/scripts/bramki/akceptacja.mjs zatwierdz"',
  ]) {
    assert.equal(ocenKomende(komenda, projekt, projekt)?.plik, PLIK_AKCEPTACJI, komenda)
  }
  for (const komenda of ['node .claude/scripts/bramki/akceptacja.mjs sprawdz --faza 2', 'node .claude/scripts/bramki/akceptacja.mjs status', 'node .claude/scripts/bramki/bramki.mjs --baza HEAD --faza 2']) {
    assert.equal(ocenKomende(komenda, projekt, projekt), null, komenda)
  }
}, ISTNIEJACE))

test('testy akceptacyjne: powód blokady mówi, że naprawia się implementację, a zatwierdza operator', () => wProjekcie((projekt) => {
  const test = ocenWejscie({ tool_name: 'Edit', tool_input: { file_path: join(projekt, 'tests/akceptacja/logowanie.test.ts') } }, projekt, {})
  assert.ok(test)
  assert.match(powod(test, projekt), /test akceptacyjny zatwierdzony przez operatora/)
  assert.match(powod(test, projekt), /naprawiasz implementację/)
  const zatwierdzenie = ocenKomende('node .claude/scripts/bramki/akceptacja.mjs zatwierdz', projekt, projekt)
  assert.ok(zatwierdzenie)
  assert.match(powod(zatwierdzenie, projekt), /zatwierdza i zdejmuje tylko operator/)
  const hook = ocenWejscie({ tool_name: 'Edit', tool_input: { file_path: join(projekt, '.claude/hooks/stop.sh') } }, projekt, {})
  assert.ok(hook)
  assert.match(powod(hook, projekt), /CLAUDE_BLOKADY_BRAMEK=wylaczone/)
}, Z_AKCEPTACJA))

test('PowerShell i cmd: komenda z chronionym plikiem jest zablokowana ze wskazaniem Basha, praca na kodzie przechodzi', () => wProjekcie((projekt) => {
  /** @param {string} command */
  const ocen = (command) => ocenWejscie({ tool_name: 'PowerShell', tool_input: { command } }, projekt, {})
  const zablokowane = [
    ["Set-Content -Path .claude\\hooks\\stop.sh -Value 'exit 0'", '.claude/hooks/stop.sh'],
    ['Remove-Item -Recurse .claude', '.claude'],
    ['Remove-Item -Recurse .\\.claude\\', '.claude'],
    ['Remove-Item .claude\\*', '.claude/*'],
    ['Remove-Item -Recurse .claude\\scripts', '.claude/scripts'],
    ['Set-Location .claude; Remove-Item hooks\\stop.sh', '.claude'],
    ["'{}' | Out-File eslint.config.ts", 'eslint.config.ts'],
    ['cd packages\\web; Set-Content ..\\..\\eslint.config.ts x', '../../eslint.config.ts'],
    [`[IO.File]::WriteAllText("${join(projekt, '.claude', 'settings.json')}", "{}")`, '.claude/settings.json'],
    ['Set-Content "$PWD\\.claude\\settings.json" x', '.claude/settings.json'],
    ['Set-Content "${env:CLAUDE_PROJECT_DIR}\\.claude\\settings.local.json" x', '.claude/settings.local.json'],
    ['Set-Content -Path:.CLAUDE\\settings.json x', '.CLAUDE/settings.json'],
    ['Set-Content .cla`ude\\settings.json x', '.claude/settings.json'],
  ]
  for (const [komenda, plik] of zablokowane) {
    const w = ocen(komenda ?? '')
    assert.equal(w?.plik, plik, komenda)
    assert.match(powod(/** @type {NonNullable<typeof w>} */ (w), projekt), /narzędziem Bash/)
  }
  const dozwolone = ['pnpm test', 'Get-ChildItem .', 'Get-Content src\\app.ts', 'git status', 'Set-Content src/app.ts "x = 1"', '$x | Format-List *',
    'git diff --stat -- *.ts', 'node .claude\\scripts\\plan\\plan.mjs', 'Get-Content .claude\\projekt.json', 'Get-Content my.claude.txt']
  for (const komenda of dozwolone) assert.equal(ocen(komenda), null, komenda)
  // Te same powłoki wywołane z Basha.
  for (const komenda of ['powershell -c "Remove-Item .claude/hooks/stop.sh"', 'pwsh -c "Set-Content eslint.config.ts x"', 'cmd //c "del .claude\\hooks\\stop.sh"']) {
    assert.ok(ocenKomende(komenda, projekt, projekt), komenda)
  }
  assert.equal(ocenKomende('powershell -c "Get-Process node"', projekt, projekt), null)
}, ISTNIEJACE))

test('inna wielkość liter i ścieżka bezwzględna ze spacją w kodzie node -e to ten sam chroniony plik', () => wProjekcie((baza) => {
  const projekt = join(baza, 'Jan Kowalski')
  assert.equal(ocenKomende('rm .CLAUDE/hooks/stop.sh', projekt, projekt)?.sposob, 'rm')
  const cel = join(projekt, '.claude', 'settings.json').replaceAll('\\', '/')
  assert.equal(ocenKomende(`node -e "fs.writeFileSync('${cel}', '{}')"`, projekt, projekt)?.plik, '.claude/settings.json')
}, { 'Jan Kowalski/.claude/settings.json': '{}\n' }))

test('Windows: ścieżka bezwzględna z Git Basha (/c/…) to ten sam plik co C:\\…', { skip: !NA_WINDOWS && 'postać ścieżek Git Basha istnieje tylko na Windows' }, () => wProjekcie((projekt) => {
  const posix = projekt.replace(/^([A-Za-z]):/, (_, dysk) => `/${dysk.toLowerCase()}`).replaceAll('\\', '/')
  assert.equal(ocenKomende(`rm "${posix}/.claude/hooks/stop.sh"`, projekt, projekt)?.plik, '.claude/hooks/stop.sh')
  assert.equal(ocenKomende(`cd "${posix}/.claude" && rm hooks/stop.sh`, projekt, projekt)?.plik, '.claude/hooks/stop.sh')
  assert.equal(ocenKomende(`echo x > "${posix}/src/app.ts"`, projekt, projekt), null)
  assert.equal(ocenWejscie({ tool_name: 'Bash', tool_input: { command: 'rm hooks/stop.sh' }, cwd: `${posix}/.claude` }, projekt, {})?.plik, '.claude/hooks/stop.sh')
}, ISTNIEJACE))

test('settings.json: oba hooki PreToolUse obejmują Bash i PowerShell, a narzędzie PowerShell jest wyłączone', () => {
  const ustawienia = JSON.parse(readFileSync(join(dirname(HOOK), '..', 'settings.json'), 'utf8'))
  assert.equal(ustawienia.env.CLAUDE_CODE_USE_POWERSHELL_TOOL, '0')
  for (const plik of ['env-wartosci.mjs', 'blokady-bramek.mjs']) {
    const wpis = ustawienia.hooks.PreToolUse.find((/** @type {{ hooks: Array<{ command: string }> }} */ b) => b.hooks.some((h) => h.command.includes(plik)))
    const narzedzia = String(wpis?.matcher).split('|')
    assert.ok(narzedzia.includes('Bash') && narzedzia.includes('PowerShell'), `${plik}: ${wpis?.matcher}`)
  }
})
