// Test zapisu odciskow plikow przez sync-template.sh (It. 1, krok 9; przeglad D5 §8 pkt 3, decyzja O8).
// Po co: telemetria porownuje hash skryptu, ktory sie wykonal (plik harnessu), z hashem pliku z ostatniego sync
// (`run.szablon.zgodny`). Hash repo projektu tego nie mowi — 33/55 runow autopilota puscilo skrypt spoza historii szablonu.

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const SKRYPT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'sync-template.sh')

/** @param {string} repo @param {string[]} argumenty */
const git = (repo, argumenty) => execFileSync('git', ['-C', repo, ...argumenty], { encoding: 'utf8' }).trim()

function zrodloSzablonu() {
  const zrodlo = mkdtempSync(join(tmpdir(), 'sync-zrodlo-'))
  git(zrodlo, ['init', '-q'])
  git(zrodlo, ['config', 'user.email', 't@t'])
  git(zrodlo, ['config', 'user.name', 't'])
  mkdirSync(join(zrodlo, '.claude', 'workflows'), { recursive: true })
  writeFileSync(join(zrodlo, '.claude', 'workflows', 'dev-x-wf.js'), "export const meta = { name: 'dev-x-wf' }\nlog('zażółć')\n")
  writeFileSync(join(zrodlo, '.claude', 'settings.json'), '{}\n')
  git(zrodlo, ['add', '.'])
  git(zrodlo, ['commit', '-q', '-m', 'szablon'])
  return zrodlo
}

/** @param {string} zrodlo @param {string} projekt @param {string[]} [argumenty] */
function sync(zrodlo, projekt, argumenty = []) {
  const w = spawnSync('bash', [SKRYPT, ...argumenty], { encoding: 'utf8', env: { ...process.env, TEMPLATE_LOCAL_SRC: zrodlo, PROJECT_DIR: projekt } })
  assert.equal(w.status, 0, w.stdout + w.stderr)
  return w.stdout
}

test('sync zapisuje .claude/.template-hashes: hash gita kazdego pliku zarzadzanego', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    sync(zrodlo, projekt)
    const hashe = readFileSync(join(projekt, '.claude', '.template-hashes'), 'utf8').trim().split('\n').map((l) => l.split('\t'))
    assert.deepEqual(hashe.map(([, sciezka]) => sciezka).sort(), ['.claude/settings.json', '.claude/workflows/dev-x-wf.js'])
    for (const [hash, sciezka] of hashe) {
      assert.equal(hash, git(zrodlo, ['hash-object', sciezka]), `${sciezka}: hash rozny od git hash-object`)
    }
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

test('drugi sync bez zmian w szablonie nie przepisuje pliku odciskow', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    sync(zrodlo, projekt)
    const plik = join(projekt, '.claude', '.template-hashes')
    const przed = statSync(plik).mtimeMs
    assert.match(sync(zrodlo, projekt), /UP_TO_DATE/)
    assert.equal(statSync(plik).mtimeMs, przed)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

test('sync bez roznic w plikach (--force) tez zapisuje odciski', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    sync(zrodlo, projekt)
    rmSync(join(projekt, '.claude', '.template-hashes'))
    assert.match(sync(zrodlo, projekt, ['--force']), /brak różnic/)
    assert.ok(readFileSync(join(projekt, '.claude', '.template-hashes'), 'utf8').includes('.claude/workflows/dev-x-wf.js'))
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// P1 (PLAN-POPRAWY): szablon usuwa skille — sync ma je zdjac z projektu razem z katalogiem,
// zostawiajac kopie w .backups/ i nie ruszajac skilli dodanych lokalnie przez projekt.
test('skill usuniety w szablonie znika z projektu, lokalny skill projektu zostaje', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    mkdirSync(join(zrodlo, '.claude', 'skills', 'stary', 'resources'), { recursive: true })
    writeFileSync(join(zrodlo, '.claude', 'skills', 'stary', 'SKILL.md'), '---\nname: stary\n---\n')
    writeFileSync(join(zrodlo, '.claude', 'skills', 'stary', 'resources', 'opis.md'), 'opis\n')
    git(zrodlo, ['add', '.'])
    git(zrodlo, ['commit', '-q', '-m', 'skill stary'])
    sync(zrodlo, projekt)
    mkdirSync(join(projekt, '.claude', 'skills', 'wlasny'), { recursive: true })
    writeFileSync(join(projekt, '.claude', 'skills', 'wlasny', 'SKILL.md'), '---\nname: wlasny\n---\n')

    git(zrodlo, ['rm', '-rq', '.claude/skills/stary'])
    git(zrodlo, ['commit', '-q', '-m', 'usun skill stary'])
    const wyjscie = sync(zrodlo, projekt)

    assert.match(wyjscie, /USUNIETE:\n {2}\.claude\/skills\/stary\/SKILL\.md\n {2}\.claude\/skills\/stary\/resources\/opis\.md/)
    assert.throws(() => statSync(join(projekt, '.claude', 'skills', 'stary')), { code: 'ENOENT' })
    assert.equal(readFileSync(join(projekt, '.claude', 'skills', 'wlasny', 'SKILL.md'), 'utf8'), '---\nname: wlasny\n---\n')
    assert.ok(!readFileSync(join(projekt, '.claude', '.template-hashes'), 'utf8').includes('skills/stary'))
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// aa-exam po syncu: 11 z 1390 testow maszynerii padalo przez srodowisko (ajv w innej wersji, brak stacks/) i wygladalo jak
// uszkodzony sync. Testy maszynerii sa testami repo szablonu: sync ich nie przenosi, nie wpisuje do manifestu ani odciskow.
/** @param {string} zrodlo */
function skillZTestami(zrodlo) {
  mkdirSync(join(zrodlo, '.claude', 'skills', 'x', '__tests__', 'fixtures'), { recursive: true })
  writeFileSync(join(zrodlo, '.claude', 'skills', 'x', 'SKILL.md'), '---\nname: x\n---\n')
  writeFileSync(join(zrodlo, '.claude', 'skills', 'x', '__tests__', 'x.test.mjs'), "import 'ajv'\n")
  writeFileSync(join(zrodlo, '.claude', 'skills', 'x', '__tests__', 'fixtures', 'f.json'), '{}\n')
  git(zrodlo, ['add', '.'])
  git(zrodlo, ['commit', '-q', '-m', 'skill x z testami'])
}

test('testy maszynerii (__tests__/) nie trafiaja do projektu, manifestu ani odciskow', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    skillZTestami(zrodlo)
    const wyjscie = sync(zrodlo, projekt)
    assert.doesNotMatch(wyjscie, /__tests__/)
    assert.match(wyjscie, /COUNTS: nowe=3 /)
    assert.equal(readFileSync(join(projekt, '.claude', 'skills', 'x', 'SKILL.md'), 'utf8'), '---\nname: x\n---\n')
    assert.throws(() => statSync(join(projekt, '.claude', 'skills', 'x', '__tests__')), { code: 'ENOENT' })
    assert.equal(readFileSync(join(projekt, '.claude', '.template-manifest'), 'utf8'), '.claude/settings.json\n.claude/skills/x/SKILL.md\n.claude/workflows/dev-x-wf.js\n')
    assert.doesNotMatch(readFileSync(join(projekt, '.claude', '.template-hashes'), 'utf8'), /__tests__/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// Projekt zsynchronizowany starsza wersja skryptu ma testy na dysku i w manifescie. Nastepny sync zdejmuje je ta sama droga
// co pliki wycofane z szablonu (USUNIETE, kopia w .backups/, pusty katalog znika); wlasny test projektu zostaje.
test('testy maszynerii z wczesniejszego syncu znikaja z projektu z kopia w backupie, wlasny test projektu zostaje', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    skillZTestami(zrodlo)
    sync(zrodlo, projekt)
    const stare = ['.claude/skills/x/__tests__/fixtures/f.json', '.claude/skills/x/__tests__/x.test.mjs']
    for (const rel of stare) {
      mkdirSync(dirname(join(projekt, rel)), { recursive: true })
      writeFileSync(join(projekt, rel), readFileSync(join(zrodlo, rel)))
    }
    const manifest = join(projekt, '.claude', '.template-manifest')
    writeFileSync(manifest, `${readFileSync(manifest, 'utf8')}${stare.join('\n')}\n`)
    const wlasny = join(projekt, '.claude', 'skills', 'wlasny', '__tests__', 'w.test.mjs')
    mkdirSync(dirname(wlasny), { recursive: true })
    writeFileSync(wlasny, '// test projektu\n')

    writeFileSync(join(zrodlo, '.claude', 'settings.json'), '{"a":1}\n')
    git(zrodlo, ['commit', '-qam', 'zmiana'])
    const wyjscie = sync(zrodlo, projekt)

    assert.match(wyjscie, /COUNTS: nowe=0 zmienione=1 usuniete=2 /)
    assert.match(wyjscie, /USUNIETE:\n {2}\.claude\/skills\/x\/__tests__\/fixtures\/f\.json\n {2}\.claude\/skills\/x\/__tests__\/x\.test\.mjs/)
    assert.throws(() => statSync(join(projekt, '.claude', 'skills', 'x', '__tests__')), { code: 'ENOENT' })
    const backup = /BACKUP: (.+)/.exec(wyjscie)?.[1] ?? ''
    assert.equal(readFileSync(join(backup, '.claude', 'skills', 'x', '__tests__', 'x.test.mjs'), 'utf8'), "import 'ajv'\n")
    assert.equal(readFileSync(wlasny, 'utf8'), '// test projektu\n')
    assert.doesNotMatch(readFileSync(manifest, 'utf8'), /__tests__/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// Weryfikacja partii 26–45, punkt 55 (27): pierwszy sync starym skryptem kopiowal testy i zapisywal nowy SHA, a nastepny konczyl sie
// UP_TO_DATE — testy zostawaly do kolejnego commitu szablonu. Manifest z __tests__/ wymusza pelna sciezke bez zmiany w szablonie.
test('sync przy aktualnym SHA, ale z testami w manifescie: zdejmuje je zamiast UP_TO_DATE; wlasny test projektu zostaje', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    skillZTestami(zrodlo)
    sync(zrodlo, projekt)
    // Stan po pierwszym syncu starym skryptem: testy na dysku i w manifescie, VERSION = SHA szablonu.
    const stare = ['.claude/skills/x/__tests__/fixtures/f.json', '.claude/skills/x/__tests__/x.test.mjs']
    for (const rel of stare) {
      mkdirSync(dirname(join(projekt, rel)), { recursive: true })
      writeFileSync(join(projekt, rel), readFileSync(join(zrodlo, rel)))
    }
    const manifest = join(projekt, '.claude', '.template-manifest')
    writeFileSync(manifest, `${readFileSync(manifest, 'utf8')}${stare.join('\n')}\n`)
    const wlasny = join(projekt, '.claude', 'skills', 'wlasny', '__tests__', 'w.test.mjs')
    mkdirSync(dirname(wlasny), { recursive: true })
    writeFileSync(wlasny, '// test projektu\n')

    const wyjscie = sync(zrodlo, projekt)
    assert.doesNotMatch(wyjscie, /UP_TO_DATE/)
    assert.match(wyjscie, /COUNTS: nowe=0 zmienione=0 usuniete=2 /)
    assert.throws(() => statSync(join(projekt, '.claude', 'skills', 'x', '__tests__')), { code: 'ENOENT' })
    assert.equal(readFileSync(wlasny, 'utf8'), '// test projektu\n')
    assert.doesNotMatch(readFileSync(manifest, 'utf8'), /__tests__/)
    // Kolejny sync: manifest czysty, szablon bez zmian — znow szybkie wyjscie.
    assert.match(sync(zrodlo, projekt), /STATUS: UP_TO_DATE/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
  const skill = readFileSync(resolve(dirname(SKRYPT), '..', 'SKILL.md'), 'utf8').replace(/\n\s*/g, ' ')
  assert.match(skill, /Po pierwszym syncu na tę wersję uruchom sync drugi raz: pierwszy idzie jeszcze starym skryptem z projektu i testy kopiuje/)
})

// P2 (PLAN-POPRAWY): N2 — instrukcje i skille sa buforowane w sesji, wiec po zmianie .claude/ autopilot w starej sesji
// dzialalby na starej maszynerii. Komunikat ma wyjsc po kazdym syncu, ktory cos zmienil, i tylko wtedy.
test('sync, ktory zmienil .claude/, konczy sie komunikatem o nowej sesji; UP_TO_DATE — bez komunikatu', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    assert.match(sync(zrodlo, projekt), /NOWA SESJA: \.claude\/ się zmieniło — otwórz nową sesję Claude Code przed \/dev-autopilot-wf/)
    assert.doesNotMatch(sync(zrodlo, projekt), /NOWA SESJA/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// Windows 2026-12-15: Git for Windows (core.autocrlf=true) klonowal szablon z CRLF i bash nie uruchamial doctora ani hookow.
test('klon z core.autocrlf=true: .claude/.gitattributes trzyma LF w skryptach i trafia do projektu', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    execFileSync('cp', [resolve(dirname(SKRYPT), '..', '..', '..', '.gitattributes'), join(zrodlo, '.claude', '.gitattributes')])
    mkdirSync(join(zrodlo, '.claude', 'hooks'), { recursive: true })
    writeFileSync(join(zrodlo, '.claude', 'hooks', 'h.sh'), '#!/bin/bash\necho ok\n')
    git(zrodlo, ['add', '.'])
    git(zrodlo, ['commit', '-q', '-m', 'lf'])
    const galaz = execFileSync('git', ['-C', zrodlo, 'branch', '--show-current'], { encoding: 'utf8' }).trim()
    const env = { ...process.env, PROJECT_DIR: projekt, TEMPLATE_REPO_URL: `file://${zrodlo}`, TEMPLATE_BRANCH: galaz,
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.autocrlf', GIT_CONFIG_VALUE_0: 'true' }
    execFileSync('bash', [SKRYPT], { env, encoding: 'utf8' })
    assert.equal(readFileSync(join(projekt, '.claude', 'hooks', 'h.sh'), 'utf8'), '#!/bin/bash\necho ok\n')
    assert.ok(existsSync(join(projekt, '.claude', '.gitattributes')))
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// P2: pierwsza instalacja (brak .template-version) uruchamia doctor z projektu — brak narzedzia wychodzi przed pierwszym
// runem. Wynik doctora nie zmienia kodu wyjscia syncu (sync sie udal); kolejne synci doctora nie wolaja.
test('pierwsza instalacja uruchamia doctor projektu, kolejny sync — nie', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    mkdirSync(join(zrodlo, '.claude', 'scripts', 'doctor'), { recursive: true })
    writeFileSync(join(zrodlo, '.claude', 'scripts', 'doctor', 'doctor.sh'), 'echo "DOCTOR-ATRAPA $1"\nexit 1\n')
    git(zrodlo, ['add', '.'])
    git(zrodlo, ['commit', '-q', '-m', 'doctor'])

    const pierwszy = sync(zrodlo, projekt)
    assert.ok(pierwszy.includes(`DOCTOR-ATRAPA ${projekt}`), pierwszy)
    assert.match(pierwszy, /DOCTOR_KOD: 1/)

    writeFileSync(join(zrodlo, '.claude', 'settings.json'), '{"a":1}\n')
    git(zrodlo, ['commit', '-qam', 'zmiana'])
    assert.doesNotMatch(sync(zrodlo, projekt), /DOCTOR/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

test('pierwszy sync projektu, ktory ma juz identyczne .claude/ (skopiowane recznie), tez uruchamia doctor', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    mkdirSync(join(zrodlo, '.claude', 'scripts', 'doctor'), { recursive: true })
    writeFileSync(join(zrodlo, '.claude', 'scripts', 'doctor', 'doctor.sh'), 'echo "DOCTOR-ATRAPA $1"\n')
    git(zrodlo, ['add', '.'])
    git(zrodlo, ['commit', '-q', '-m', 'doctor'])
    execFileSync('cp', ['-R', join(zrodlo, '.claude'), join(projekt, '.claude')])

    const wyjscie = sync(zrodlo, projekt)
    assert.match(wyjscie, /brak różnic/)
    assert.match(wyjscie, /DOCTOR-ATRAPA/)
    assert.doesNotMatch(wyjscie, /NOWA SESJA/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// 02.11: claude-cron i dashboard mialy aktualny szablon, a stara baze wiedzy w .claude/rules/ — sync o tym milczal.
test('sync: stara baza wiedzy w projekcie → linia HIGIENA z naprawa przy kazdym syncu (takze UP_TO_DATE); pierwsza instalacja — bez linii', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    const skrypty = resolve(dirname(SKRYPT), '..', '..', '..', 'scripts')
    mkdirSync(join(zrodlo, '.claude', 'scripts', 'doctor'), { recursive: true })
    execFileSync('cp', [join(skrypty, 'doctor', 'higiena.mjs'), join(zrodlo, '.claude', 'scripts', 'doctor')])
    // higiena importuje wspolny detektor bajtow z wiedza/walidacja.mjs (a ten slownik klas) — szablon niesie caly katalog.
    execFileSync('cp', ['-R', join(skrypty, 'wiedza'), join(zrodlo, '.claude', 'scripts', 'wiedza')])
    // a kontrakt .coderabbit.yaml z pr/kontrakt-bota.mjs.
    execFileSync('cp', ['-R', join(skrypty, 'pr'), join(zrodlo, '.claude', 'scripts', 'pr')])
    // Rozmiar PR bierze baze z dossier/zmiany.mjs (a ten git z bramki/diff.mjs).
    for (const k of ['dossier', 'bramki']) execFileSync('cp', ['-R', join(skrypty, k), join(zrodlo, '.claude', 'scripts', k)])
    // i sciezki z system/platforma.mjs.
    execFileSync('cp', ['-R', join(skrypty, 'system'), join(zrodlo, '.claude', 'scripts', 'system')])
    // a plik ustawien projektu (tryb recenzji) ze stack/ustawienia-projektu.mjs.
    execFileSync('cp', ['-R', join(skrypty, 'stack'), join(zrodlo, '.claude', 'scripts', 'stack')])
    git(zrodlo, ['add', '.'])
    git(zrodlo, ['commit', '-q', '-m', 'higiena'])
    mkdirSync(join(projekt, '.claude', 'rules'), { recursive: true })
    writeFileSync(join(projekt, '.claude', 'rules', 'learned-patterns.md'), '# Learned Patterns\n')
    assert.doesNotMatch(sync(zrodlo, projekt), /HIGIENA:/, 'pierwsza instalacja: te same wiersze daje tabela doctora')
    assert.match(sync(zrodlo, projekt), /STATUS: UP_TO_DATE[\s\S]*HIGIENA: wiedza projektu — stara baza wiedzy .* — naprawa: \/dev-compound-refresh --konwersja/)
    rmSync(join(projekt, '.claude', 'rules', 'learned-patterns.md'))
    assert.doesNotMatch(sync(zrodlo, projekt), /HIGIENA: wiedza projektu/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// AA Exam 2026-12-27: szablon aktualny, a kontroli martwego kodu i rozmiaru strony brak — sync o tym nie powiedzial.
test('sync: brakujaca kontrola → linia KONTROLA i wskazanie instrukcji przy kazdym syncu; po odmowie i w --dry-run — bez linii', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  const claude = resolve(dirname(SKRYPT), '..', '..', '..')
  try {
    // Dwa pliki, nie caly katalog: w repo szablonu bywa w nim zainstalowane node_modules.
    mkdirSync(join(zrodlo, '.claude', 'templates', 'bramki'), { recursive: true })
    execFileSync('cp', ['-R', join(claude, 'scripts'), join(zrodlo, '.claude', 'scripts')])
    for (const plik of ['package.json', 'knip.json']) execFileSync('cp', [join(claude, 'templates', 'bramki', plik), join(zrodlo, '.claude', 'templates', 'bramki')])
    git(zrodlo, ['add', '.'])
    git(zrodlo, ['commit', '-q', '-m', 'kontrole'])
    writeFileSync(join(projekt, 'package.json'), '{"dependencies":{"fastify":"5.0.0"}}')

    assert.doesNotMatch(sync(zrodlo, projekt, ['--dry-run']), /KONTROL/)
    const pierwszy = sync(zrodlo, projekt)
    assert.match(pierwszy, /DOCTOR_KOD: \d+\nKONTROLA: martwy kod — .* — naprawa: npm install -D -E knip@\S+ && cp .* — odmowa: "kontrolaMartwegoKodu": "nie"\nPYTANIE O KONTROLE: /)
    const instrukcja = /przeczytaj \.claude\/(\S+\.md)/.exec(pierwszy)?.[1] ?? 'brak'
    assert.ok(existsSync(join(claude, instrukcja)), `sync wskazuje nieistniejacy plik: ${instrukcja}`)
    assert.match(sync(zrodlo, projekt), /STATUS: UP_TO_DATE[\s\S]*KONTROLA: martwy kod/)
    assert.ok(!existsSync(join(projekt, 'knip.json')), 'sync tylko pyta, niczego nie dodaje')

    writeFileSync(join(projekt, '.claude', 'projekt.json'), '{"kontrolaMartwegoKodu":"nie"}')
    assert.doesNotMatch(sync(zrodlo, projekt), /KONTROL/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// P22 A1: kazdy sync (nie tylko pierwszy) podpowiada wykluczenie .claude/** w configu runnera testow, gdy go brak —
// linia z gotowa poprawka; projekt z configiem z include tests/ — bez linii. Sync nie wozi testow maszynerii, wiec linia
// wychodzi dopiero przy pliku testu pod .claude/ (tu wlasny test projektu).
test('sync: vitest bez configu i test pod .claude/ → linia RUNNER TESTÓW z poprawka; bez testu albo z configiem — bez linii', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    mkdirSync(join(zrodlo, '.claude', 'scripts', 'doctor'), { recursive: true })
    execFileSync('cp', [resolve(dirname(SKRYPT), '..', '..', '..', 'scripts', 'doctor', 'runner-testow.mjs'), join(zrodlo, '.claude', 'scripts', 'doctor')])
    execFileSync('cp', ['-R', resolve(dirname(SKRYPT), '..', '..', '..', 'scripts', 'system'), join(zrodlo, '.claude', 'scripts', 'system')])
    git(zrodlo, ['add', '.'])
    git(zrodlo, ['commit', '-q', '-m', 'runner'])
    writeFileSync(join(projekt, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' }, devDependencies: { vitest: '3' } }))
    assert.doesNotMatch(sync(zrodlo, projekt), /RUNNER TESTÓW/)
    mkdirSync(join(projekt, '.claude', 'skills', 'wlasny', '__tests__'), { recursive: true })
    writeFileSync(join(projekt, '.claude', 'skills', 'wlasny', '__tests__', 'a.test.mjs'), '')
    assert.match(sync(zrodlo, projekt, ['--force']), /RUNNER TESTÓW: vitest bez configu .* — poprawka: vitest\.config\.ts: .*'\.claude\/\*\*'/)
    // Szablon bez zmian (UP_TO_DATE) — linia nadal wychodzi, dopoki config jej nie usunie.
    assert.match(sync(zrodlo, projekt), /STATUS: UP_TO_DATE[\s\S]*RUNNER TESTÓW: vitest bez configu/)
    writeFileSync(join(projekt, 'vitest.config.ts'), 'export default defineConfig({ test: { include: ["tests/**/*.test.ts"] } })\n')
    assert.doesNotMatch(sync(zrodlo, projekt, ['--force']), /RUNNER TESTÓW/)
    // Projekt bez vitest i jest — bez linii.
    writeFileSync(join(projekt, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }))
    rmSync(join(projekt, 'vitest.config.ts'))
    assert.doesNotMatch(sync(zrodlo, projekt, ['--force']), /RUNNER TESTÓW/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// Dashboard 02.11: sync podmienil wlasny sync-template.sh w trakcie dzialania. Bash czyta skrypt kawalkami, wiec dokonczyl go z
// nowej tresci od starego offsetu — blad skladni w linii 311, pliki podmienione, marker wersji i manifest nie. Skrypt projektu
// musi byc w calosci sparsowany przed wykonaniem.
test('sync podmieniajacy wlasny skrypt w projekcie konczy sie poprawnie: marker wersji, manifest, APPLIED', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  const wzgledna = join('.claude', 'skills', 'sync-template', 'scripts', 'sync-template.sh')
  try {
    const tresc = readFileSync(SKRYPT, 'utf8')
    mkdirSync(dirname(join(zrodlo, wzgledna)), { recursive: true })
    // Nowa wersja w szablonie: krotki dopisek na poczatku przesuwa offsety calej reszty pliku.
    writeFileSync(join(zrodlo, wzgledna), tresc.replace('#!/usr/bin/env bash\n', '#!/usr/bin/env bash\n# v2\n'))
    git(zrodlo, ['add', '.'])
    git(zrodlo, ['commit', '-q', '-m', 'nowa wersja skryptu'])
    mkdirSync(dirname(join(projekt, wzgledna)), { recursive: true })
    writeFileSync(join(projekt, wzgledna), tresc)
    const w = spawnSync('bash', [join(projekt, wzgledna)], { encoding: 'utf8', env: { ...process.env, TEMPLATE_LOCAL_SRC: zrodlo, PROJECT_DIR: projekt } })
    assert.equal(w.status, 0, w.stdout + w.stderr)
    assert.doesNotMatch(w.stderr, /syntax error|błąd składni/i)
    assert.match(w.stdout, /APPLIED: zaaplikowano zmiany\./)
    assert.equal(readFileSync(join(projekt, '.claude', '.template-version'), 'utf8').trim(), git(zrodlo, ['rev-parse', 'HEAD']))
    assert.match(readFileSync(join(projekt, wzgledna), 'utf8'), /^#!\/usr\/bin\/env bash\n# v2\n/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// 2026-12-19: pod obciazeniem sync uznawal plik, ktory JEST w szablonie, za usuniety i kasowal go w projekcie. Sprawdzenie
// `printf | grep -q` przy pipefail: grep konczy po trafieniu, printf dostaje EPIPE i caly potok zwraca blad. Przy malej liscie
// to wyscig; lista wieksza niz bufor potoku (64 KB) razem z buforem odczytu grepa blokuje printf, wiec blad wychodzi zawsze.
test('lista plikow szablonu wieksza niz bufor potoku: plik z szablonu nie trafia do USUNIETE', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    // Dluga lista tylko w indeksie gita (skrypt bierze ja z `git ls-files`), stad --dry-run: bez tysiecy plikow na dysku.
    const pierwszy = '.claude/a-pierwszy.md'
    for (const korzen of [zrodlo, projekt]) {
      mkdirSync(join(korzen, '.claude'), { recursive: true })
      writeFileSync(join(korzen, pierwszy), 'x\n')
    }
    git(zrodlo, ['add', '.'])
    const blob = git(zrodlo, ['hash-object', pierwszy])
    const wpisy = Array.from({ length: 2000 }, (_, i) => `100644 ${blob}\t.claude/docs/${'d'.repeat(120)}-${i}.md\n`)
    execFileSync('git', ['-C', zrodlo, 'update-index', '--index-info'], { input: wpisy.join('') })
    const lista = git(zrodlo, ['ls-files', '.claude'])
    assert.ok(lista.length > 250_000, `lista ma tylko ${lista.length} znakow — test nie odtworzy bledu`)
    writeFileSync(join(projekt, '.claude', '.template-manifest'), `${pierwszy}\n`)

    const wyjscie = sync(zrodlo, projekt, ['--dry-run'])
    assert.match(wyjscie, /COUNTS: nowe=2002 zmienione=0 usuniete=0 bez_zmian=1\n/)
    assert.doesNotMatch(wyjscie, /USUNIETE/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

test('wycofany plik, ktorego sciezka jest fragmentem innej albo ma znaki wzorca, nadal trafia do USUNIETE', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    mkdirSync(join(zrodlo, '.claude', 'docs', '.claude', 'docs'), { recursive: true })
    const zostaja = ['.claude/docs/plik.md.txt', '.claude/docs/.claude/docs/koniec.md', '.claude/docs/ab.md']
    const wycofane = ['.claude/docs/[a]b.md', '.claude/docs/koniec.md', '.claude/docs/plik.md']
    for (const rel of [...zostaja, ...wycofane]) writeFileSync(join(zrodlo, rel), 'x\n')
    git(zrodlo, ['add', '.'])
    git(zrodlo, ['commit', '-q', '-m', 'docs'])
    sync(zrodlo, projekt)
    for (const rel of wycofane) rmSync(join(zrodlo, rel))
    git(zrodlo, ['commit', '-qam', 'wycofane'])

    assert.match(sync(zrodlo, projekt), /COUNTS: nowe=0 zmienione=0 usuniete=3 /)
    for (const rel of wycofane) assert.ok(!existsSync(join(projekt, rel)), `zostal ${rel}`)
    for (const rel of zostaja) assert.ok(existsSync(join(projekt, rel)), `sync skasowal ${rel}`)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// Przeglad poprawki 2026-12-19: trzy inne drogi do utraty pliku albo do jej przeoczenia.

/**
 * Sync z podstawiona funkcja `git` (BASH_ENV, bez zmiany PATH — dziala tez w Git Bash); nie wymaga kodu 0.
 * @param {string} zrodlo @param {string} projekt @param {string} cialo @param {string[]} [argumenty]
 */
function syncZAtrapaGita(zrodlo, projekt, cialo, argumenty = []) {
  const naUkosniki = (/** @type {string} */ sciezka) => sciezka.replaceAll('\\', '/')
  const atrapa = join(projekt, 'atrapa-gita.sh')
  const tymczasowe = join(projekt, 'tmp')
  mkdirSync(tymczasowe, { recursive: true })
  writeFileSync(atrapa, `git() {\n${cialo}\ncommand git "$@"\n}\n`)
  const env = { ...process.env, TEMPLATE_LOCAL_SRC: zrodlo, PROJECT_DIR: projekt, BASH_ENV: naUkosniki(atrapa), TMPDIR: naUkosniki(tymczasowe) }
  const w = spawnSync('bash', [SKRYPT, ...argumenty], { encoding: 'utf8', env })
  assert.deepEqual(readdirSync(tymczasowe), [], 'sync zostawil pliki tymczasowe')
  return w
}

test('git ls-files przerwany w polowie listy: blad i nietkniety projekt, zamiast usuniecia plikow spoza urwanej listy', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    sync(zrodlo, projekt)
    const marker = readFileSync(join(projekt, '.claude', '.template-version'), 'utf8')
    writeFileSync(join(zrodlo, '.claude', 'settings.json'), '{"a":1}\n')
    git(zrodlo, ['commit', '-qam', 'zmiana'])

    const w = syncZAtrapaGita(zrodlo, projekt, `[[ " $* " == *" ls-files "* ]] && { printf '.claude/settings.json\\0'; return 137; }`)
    assert.equal(w.status, 6, w.stdout + w.stderr)
    assert.match(w.stderr, /BŁĄD: git nie wypisał całej listy plików szablonu/)
    assert.doesNotMatch(w.stdout, /USUNIETE|APPLIED/)
    assert.ok(existsSync(join(projekt, '.claude', 'workflows', 'dev-x-wf.js')), 'sync skasowal plik obecny w szablonie')
    assert.equal(readFileSync(join(projekt, '.claude', 'settings.json'), 'utf8'), '{}\n')
    assert.equal(readFileSync(join(projekt, '.claude', '.template-version'), 'utf8'), marker)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// Na dysku nierozrozniajacym wielkosci liter (macOS, Windows) stara i nowa nazwa to ten sam plik: rm starej kasowal nowa.
// Na Linuksie to dwa pliki — stary znika, nowy przychodzi; asercje obowiazuja w obu wypadkach.
test('szablon zmienia tylko wielkosc liter w nazwie pliku albo katalogu: plik zostaje w projekcie', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    mkdirSync(join(zrodlo, '.claude', 'docs', 'Katalog'), { recursive: true })
    for (const rel of ['Opis.md', 'Zmieniony.md', 'Katalog/w.md']) writeFileSync(join(zrodlo, '.claude', 'docs', rel), 'v1\n')
    git(zrodlo, ['add', '.'])
    git(zrodlo, ['commit', '-q', '-m', 'docs'])
    sync(zrodlo, projekt)
    git(zrodlo, ['mv', '.claude/docs/Opis.md', '.claude/docs/opis.md'])
    git(zrodlo, ['mv', '.claude/docs/Zmieniony.md', '.claude/docs/zmieniony.md'])
    // Katalog przez nazwe posrednia: bezposredni `git mv` katalogu na sama siebie odmawia na dysku bez rozrozniania liter.
    git(zrodlo, ['mv', '.claude/docs/Katalog', '.claude/docs/tmp'])
    git(zrodlo, ['mv', '.claude/docs/tmp', '.claude/docs/katalog'])
    writeFileSync(join(zrodlo, '.claude', 'docs', 'zmieniony.md'), 'v2\n')
    git(zrodlo, ['commit', '-qam', 'male litery'])

    assert.match(sync(zrodlo, projekt), /APPLIED/)
    assert.equal(readFileSync(join(projekt, '.claude', 'docs', 'opis.md'), 'utf8'), 'v1\n')
    assert.equal(readFileSync(join(projekt, '.claude', 'docs', 'zmieniony.md'), 'utf8'), 'v2\n')
    assert.equal(readFileSync(join(projekt, '.claude', 'docs', 'katalog', 'w.md'), 'utf8'), 'v1\n')
    // Nazwa na dysku tez z szablonu: pod stara pisownia higiena zglaszala plik jako pozostalosc do usuniecia.
    assert.deepEqual(readdirSync(join(projekt, '.claude', 'docs')).sort(), ['katalog', 'opis.md', 'zmieniony.md'])
    assert.match(sync(zrodlo, projekt), /STATUS: UP_TO_DATE/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// Katalog wycofanego skilla jest w projekcie dowiazaniem do katalogu nowego: usuniecie starej sciezki zabiera plik z szablonu.
// Dziala takze na dysku rozrozniajacym wielkosc liter, wiec pilnuje poprawki na Linuksie.
test('wycofana sciezka prowadzi przez dowiazanie do pliku z szablonu: plik z szablonu zostaje', { skip: process.platform === 'win32' }, () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    for (const nazwa of ['nowy', 'stary']) {
      mkdirSync(join(zrodlo, '.claude', 'skills', nazwa), { recursive: true })
      writeFileSync(join(zrodlo, '.claude', 'skills', nazwa, 'SKILL.md'), 'x\n')
    }
    git(zrodlo, ['add', '.'])
    git(zrodlo, ['commit', '-q', '-m', 'skille'])
    sync(zrodlo, projekt)
    rmSync(join(projekt, '.claude', 'skills', 'stary'), { recursive: true })
    symlinkSync('nowy', join(projekt, '.claude', 'skills', 'stary'))
    git(zrodlo, ['rm', '-rq', '.claude/skills/stary'])
    git(zrodlo, ['commit', '-q', '-m', 'wycofany'])

    assert.match(sync(zrodlo, projekt), /APPLIED/)
    assert.equal(readFileSync(join(projekt, '.claude', 'skills', 'nowy', 'SKILL.md'), 'utf8'), 'x\n')
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

test('szablon zamienia plik na katalog: sync dochodzi do konca, takze po przerwaniu po utworzeniu katalogu', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    mkdirSync(join(zrodlo, '.claude', 'docs'), { recursive: true })
    writeFileSync(join(zrodlo, '.claude', 'docs', 'opis'), 'plik\n')
    git(zrodlo, ['add', '.'])
    git(zrodlo, ['commit', '-q', '-m', 'plik'])
    sync(zrodlo, projekt)
    const manifest = join(projekt, '.claude', '.template-manifest')
    const staryManifest = readFileSync(manifest, 'utf8')
    rmSync(join(zrodlo, '.claude', 'docs', 'opis'))
    mkdirSync(join(zrodlo, '.claude', 'docs', 'opis'))
    writeFileSync(join(zrodlo, '.claude', 'docs', 'opis', 'a.md'), 'w katalogu\n')
    git(zrodlo, ['add', '-A'])
    git(zrodlo, ['commit', '-q', '-m', 'katalog'])

    // Przerwanie po skopiowaniu plikow, a przed zapisem manifestu: katalog juz jest, manifest i marker stare.
    assert.notEqual(syncZAtrapaGita(zrodlo, projekt, '[[ "$1" == hash-object ]] && return 128').status, 0)
    writeFileSync(manifest, staryManifest)
    assert.match(sync(zrodlo, projekt), /APPLIED/)
    assert.equal(readFileSync(join(projekt, '.claude', 'docs', 'opis', 'a.md'), 'utf8'), 'w katalogu\n')
    assert.match(sync(zrodlo, projekt), /STATUS: UP_TO_DATE/)
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

test('sync przerwany przed koncem nie zapisuje markera wersji: nastepny powtarza prace zamiast UP_TO_DATE', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    sync(zrodlo, projekt)
    for (const zmianaPliku of [true, false]) {
      const marker = readFileSync(join(projekt, '.claude', '.template-version'), 'utf8')
      if (zmianaPliku) writeFileSync(join(zrodlo, '.claude', 'settings.json'), '{"a":1}\n')
      git(zrodlo, ['commit', '-q', '-a', '--allow-empty', '-m', 'zmiana'])

      const w = syncZAtrapaGita(zrodlo, projekt, '[[ "$1" == hash-object ]] && return 128')
      assert.notEqual(w.status, 0, w.stdout + w.stderr)
      assert.doesNotMatch(w.stdout, /APPLIED/)
      assert.equal(readFileSync(join(projekt, '.claude', '.template-version'), 'utf8'), marker, `marker zapisany mimo przerwania (zmiana pliku: ${zmianaPliku})`)

      assert.match(sync(zrodlo, projekt), /APPLIED/)
      assert.equal(readFileSync(join(projekt, '.claude', '.template-version'), 'utf8').trim(), git(zrodlo, ['rev-parse', 'HEAD']))
      assert.match(sync(zrodlo, projekt), /STATUS: UP_TO_DATE/)
    }
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

// --- Repo szablonu z profilu stacku (plan szablonu mobile z rdzenia, IU-3.4) ---
// Wariant Expo publikuje się do osobnego repo; domyślny adres niesie klucz szablon.repo w .claude/stack/profil.json projektu.
// Klon idzie przez file://, żeby test nie potrzebował sieci; GIT_ALLOW_PROTOCOL=file blokuje https bez łączenia się.

/** @param {string} projekt @param {unknown} repo */
function profilProjektu(projekt, repo) {
  mkdirSync(join(projekt, '.claude', 'stack'), { recursive: true })
  writeFileSync(join(projekt, '.claude', 'stack', 'profil.json'), `${JSON.stringify({ opis: 'p', szablon: repo === undefined ? undefined : { repo } })}\n`)
}

/** @param {string} projekt @param {Record<string, string>} env */
function syncBezZrodlaLokalnego(projekt, env) {
  const reszta = { ...process.env }
  delete reszta.TEMPLATE_LOCAL_SRC
  delete reszta.TEMPLATE_REPO_URL
  return spawnSync('bash', [SKRYPT], { encoding: 'utf8', env: { ...reszta, PROJECT_DIR: projekt, GIT_ALLOW_PROTOCOL: 'file', ...env } })
}

/** @param {string} zrodlo */
const galaz = (zrodlo) => git(zrodlo, ['rev-parse', '--abbrev-ref', 'HEAD'])

test('profil z szablon.repo: sync klonuje to repo i zapisuje jego SHA', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    profilProjektu(projekt, `file://${zrodlo}`)
    const w = syncBezZrodlaLokalnego(projekt, { TEMPLATE_BRANCH: galaz(zrodlo) })
    assert.equal(w.status, 0, w.stdout + w.stderr)
    assert.match(w.stdout, /APPLIED: zaaplikowano zmiany\./)
    assert.equal(readFileSync(join(projekt, '.claude', '.template-version'), 'utf8').trim(), git(zrodlo, ['rev-parse', 'HEAD']))
    // Fixture bez .gitattributes: na Windows z core.autocrlf=true klon ma CRLF (LF pilnuje test klonu z .claude/.gitattributes).
    assert.equal(readFileSync(join(projekt, '.claude', 'workflows', 'dev-x-wf.js'), 'utf8').replace(/\r\n/g, '\n'), "export const meta = { name: 'dev-x-wf' }\nlog('zażółć')\n")
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

test('TEMPLATE_REPO_URL wygrywa z szablon.repo z profilu', () => {
  const zrodlo = zrodloSzablonu()
  const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
  try {
    profilProjektu(projekt, `file://${zrodlo}-nie-istnieje`)
    const w = syncBezZrodlaLokalnego(projekt, { TEMPLATE_BRANCH: galaz(zrodlo), TEMPLATE_REPO_URL: `file://${zrodlo}` })
    assert.equal(w.status, 0, w.stdout + w.stderr)
    assert.equal(readFileSync(join(projekt, '.claude', '.template-version'), 'utf8').trim(), git(zrodlo, ['rev-parse', 'HEAD']))
  } finally {
    rmSync(zrodlo, { recursive: true, force: true })
    rmSync(projekt, { recursive: true, force: true })
  }
})

test('profil bez szablon.repo i bez profilu: domyślnie claude-code-starter', () => {
  for (const zProfilem of [true, false]) {
    const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
    try {
      if (zProfilem) profilProjektu(projekt, undefined)
      const w = syncBezZrodlaLokalnego(projekt, {})
      assert.equal(w.status, 5, w.stdout + w.stderr)
      assert.match(w.stderr, /nie udało się sklonować szablonu z https:\/\/github\.com\/AIBiz-Automatyzacje\/claude-code-starter\.git /)
    } finally {
      rmSync(projekt, { recursive: true, force: true })
    }
  }
})

test('niepoprawny szablon.repo: błąd z kodem 7, bez cichego powrotu do claude-code-starter i bez zmian w projekcie', () => {
  for (const zly of ['nie-adres', 'https://x y', 42, '']) {
    const projekt = mkdtempSync(join(tmpdir(), 'sync-projekt-'))
    try {
      profilProjektu(projekt, zly)
      const w = syncBezZrodlaLokalnego(projekt, {})
      assert.equal(w.status, 7, `${JSON.stringify(zly)}: ${w.stdout}${w.stderr}`)
      assert.match(w.stderr, /BŁĄD: niepoprawny szablon\.repo w \.claude\/stack\/profil\.json/)
      assert.doesNotMatch(w.stderr, /claude-code-starter/)
      assert.throws(() => statSync(join(projekt, '.claude', '.template-version')))
    } finally {
      rmSync(projekt, { recursive: true, force: true })
    }
  }
})
