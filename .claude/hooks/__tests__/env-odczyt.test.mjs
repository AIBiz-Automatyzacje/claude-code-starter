// Hook env-wartosci, luka A6 (ocena szablonu 1.01.2027): `cat .env` byl zablokowany, a narzedzie Read, Grep z trescia, Monitor,
// `node -e`, `python3 -c` i kod z heredoca oddawaly te same hasla do transkryptu. Kazda lista ma pare: drogi zablokowane i
// codzienne komendy, ktore maja przejsc — falszywa blokada zatrzymuje prace autopilota.
//
// Uruchomienie: node --test .claude/hooks/__tests__/env-odczyt.test.mjs

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { globObejmujeEnv } from '../env-odczyt.mjs'
import { ocenKomende, ocenWejscie } from '../env-wartosci.mjs'

const HOOKI = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const HOOK = join(HOOKI, 'env-wartosci.mjs')

/** @param {unknown} wejscie */
const uruchom = (wejscie) => spawnSync('node', [HOOK], { encoding: 'utf8', input: JSON.stringify(wejscie) })
/** @param {string} tool_name @param {Record<string, unknown>} tool_input */
const ocen = (tool_name, tool_input) => ocenWejscie({ tool_name, tool_input, cwd: '/projekt' })

test('Read: plik .env* z wartościami zablokowany, wzorce i zwykłe pliki przechodzą', () => {
  for (const file_path of ['/projekt/.env', '/projekt/.env.local', '/projekt/apps/web/.env.e2e', '.env', 'C:\\Users\\Jan Kowalski\\app\\.env', '/projekt/.ENV', '/projekt/.env.e2e~']) {
    const ocena = ocen('Read', { file_path })
    assert.equal(ocena.blokada && ocena.rodzaj, 'narzedzie', file_path)
  }
  for (const file_path of ['/projekt/.env.example', '/projekt/.claude/templates/e2e-env/.env.e2e.example', '/projekt/src/env.ts', '/projekt/src/vite-env.d.ts', '/projekt/README.md', '/projekt/config/app.env']) {
    assert.deepEqual(ocen('Read', { file_path }), { blokada: false }, file_path)
  }
  assert.deepEqual(ocen('Read', {}), { blokada: false })
})

test('Read: dowiązanie do .env jest rozpoznane po celu', { skip: process.platform === 'win32' ? 'dowiązania na Windows wymagają uprawnień' : false }, () => {
  const katalog = mkdtempSync(join(tmpdir(), 'env-odczyt-'))
  try {
    writeFileSync(join(katalog, '.env'), 'KLUCZ=wartosc\n')
    symlinkSync(join(katalog, '.env'), join(katalog, 'ustawienia.txt'))
    assert.equal(ocen('Read', { file_path: join(katalog, 'ustawienia.txt') }).blokada, true)
    assert.equal(ocenWejscie({ tool_name: 'Read', tool_input: { file_path: 'ustawienia.txt' }, cwd: katalog }).blokada, true)
  } finally {
    rmSync(katalog, { recursive: true, force: true })
  }
})

test('Grep: treść linii z .env* zablokowana; lista plików, licznik, same nazwy kluczy i zwykły kod przechodzą', () => {
  const zablokowane = [
    { pattern: 'KEY', path: '/projekt/.env', output_mode: 'content' },
    { pattern: 'KEY', path: '.env.local', output_mode: 'content' },
    { pattern: 'KEY', glob: '.env*', output_mode: 'content' },
    { pattern: 'KEY', glob: '**/.env', output_mode: 'content' },
    { pattern: 'KEY', glob: '{.env,.env.local}', output_mode: 'content' },
    { pattern: '.+', path: '/projekt/.env', output_mode: 'content', '-o': true },
  ]
  for (const we of zablokowane) assert.equal(ocen('Grep', we).blokada, true, JSON.stringify(we))
  const przechodza = [
    { pattern: 'KEY', path: '/projekt/.env' },
    { pattern: 'KEY', path: '/projekt/.env', output_mode: 'files_with_matches' },
    { pattern: 'KEY', path: '/projekt/.env', output_mode: 'count' },
    { pattern: '^[A-Z0-9_]+=', path: '/projekt/.env', output_mode: 'content', '-o': true },
    { pattern: 'KEY', path: '/projekt/.env.example', output_mode: 'content' },
    { pattern: 'process\\.env', path: '/projekt/src', output_mode: 'content' },
    { pattern: '\\.env', glob: '*.{ts,tsx}', output_mode: 'content' },
    { pattern: 'KEY', glob: '!.env', output_mode: 'content' },
  ]
  for (const we of przechodza) assert.deepEqual(ocen('Grep', we), { blokada: false }, JSON.stringify(we))
})

test('glob: nazwa .env* wprost albo szeroki glob, pod którym taki plik naprawdę leży', () => {
  const katalog = mkdtempSync(join(tmpdir(), 'env-glob-'))
  try {
    mkdirSync(join(katalog, 'src'))
    mkdirSync(join(katalog, 'apps', 'web'), { recursive: true })
    writeFileSync(join(katalog, '.env.local'), 'KLUCZ=wartosc\n')
    writeFileSync(join(katalog, 'apps', 'web', '.env'), 'KLUCZ=wartosc\n')
    writeFileSync(join(katalog, 'src', '.env.example'), 'KLUCZ=\n')
    for (const g of ['.env', '.env.*', 'apps/*/.env', '*', '**/*', '*.local', 'apps/**', '{package.json,.env.e2e}', '*.ts,.env']) assert.equal(globObejmujeEnv(g, katalog), true, g)
    for (const g of ['*.ts', '**/*.{js,mjs}', '.env.example', '*.md', '!.env*', 'env.ts', '[', 'src/**/*', 'docs/**', '*test*']) assert.equal(globObejmujeEnv(g, katalog), false, g)
    const szeroki = { pattern: 'KEY', glob: '**/*', output_mode: 'content' }
    assert.equal(ocenWejscie({ tool_name: 'Grep', tool_input: szeroki, cwd: katalog }).blokada, true)
    assert.equal(ocenWejscie({ tool_name: 'Grep', tool_input: { ...szeroki, path: 'src' }, cwd: katalog }).blokada, false)
  } finally {
    rmSync(katalog, { recursive: true, force: true })
  }
})

// Kod, ktory czyta .env* i wypisuje.
const KOD_WYPISUJE = [
  `node -e "console.log(require('fs').readFileSync('.env','utf8'))"`,
  `node -e 'console.log(require("fs").readFileSync(".env.local","utf8"))'`,
  `node -p "require('fs').readFileSync('.env','utf8')"`,
  `node --print="require('fs').readFileSync('.env','utf8')"`,
  `node --input-type=module -e "import {readFileSync} from 'node:fs'; process.stdout.write(readFileSync('apps/web/.env','utf8'))"`,
  `node -e "const p='.env.e2e'; const t=require('fs').readFileSync(p,'utf8'); console.log(t)"`,
  `node -e "for (const f of ['.env','.env.local']) console.log(require('fs').readFileSync(f,'utf8'))"`,
  `node -e "require('fs').readFile('.env','utf8',(e,d)=>console.log(d))"`,
  `node -e "require('fs').createReadStream('.env').pipe(process.stdout)"`,
  `node -e "console.log(require('fs').readFileSync(require('path').join(process.cwd(),'.env'),'utf8'))"`,
  `node -e "console.log(require('child_process').execSync('cat .env').toString())"`,
  `node -e "require('child_process').spawnSync('cat',['.env'],{stdio:'inherit'})"`,
  `node -e "console.log(require('dotenv').config().parsed)"`,
  `node -e "console.log(require('dotenv').parse(require('fs').readFileSync('.env')))"`,
  `node -e "const c=require('fs'); console.log(c.readFileSync(process.argv[1],'utf8'))" .env`,
  `bun -e "console.log(await Bun.file('.env').text())"`,
  `deno eval "console.log(Deno.readTextFileSync('.env'))"`,
  `deno eval -p "Deno.readTextFileSync('.env')"`,
  `npx tsx -e "console.log(require('fs').readFileSync('.env','utf8'))"`,
  `pnpm exec node -p "require('fs').readFileSync('.env','utf8')"`,
  `python3 -c "print(open('.env').read())"`,
  `python -c "print(open('.env').read())"`,
  `python3.12 -Ic "print(open('.env').read())"`,
  `uv run python -c "print(open('.env').read())"`,
  `python3 -c "import sys; sys.stdout.write(open('.env.e2e').read())"`,
  `python3 -c "from pathlib import Path; print(Path('.env').read_text())"`,
  `python3 -c "import os; os.system('cat .env')"`,
  `python3 -c "import subprocess; subprocess.run(['cat', '.env'])"`,
  `python3 -c "import subprocess; print(subprocess.check_output('grep KEY .env', shell=True))"`,
  `python3 -c "import sys; print(sys.stdin.read())" < .env`,
  `python3 -c "import sys; print(open(sys.argv[1]).read())" .env`,
  `python3 -c "from dotenv import dotenv_values; print(dotenv_values('.env'))"`,
  `python3 - <<'EOF'\nfor l in open('.env.e2e'):\n    print(l)\nEOF`,
  `python3 <<EOF\nwith open(".env") as f:\n  print(f.read())\nEOF`,
  `node <<'EOF'\nconsole.log(require('fs').readFileSync('.env','utf8'))\nEOF`,
  `cat <<'EOF' | node\nconsole.log(require('fs').readFileSync('.env','utf8'))\nEOF`,
  `echo "console.log(require('fs').readFileSync('.env','utf8'))" | node`,
  `python3 <<< "print(open('.env').read())"`,
  `perl -ne 'print' .env`,
  `perl -pe 's/a/b/' .env`,
  `perl -e 'open(F,".env"); print <F>'`,
  `ruby -e 'puts File.read(".env")'`,
  `php -r 'echo file_get_contents(".env");'`,
  `cd apps/web && node -p "require('fs').readFileSync('.env','utf8')" | head -3`,
  `bash -c "node -p \\"require('fs').readFileSync('.env','utf8')\\""`,
  `echo "$(python3 -c "print(open('.env').read())")"`,
  `python3 -c "print('start'); print(open('.env').read())"`,
  // Powloka z heredoca i rekurencyjny grep zawezony do .env*.
  `bash <<'EOF'\ncat .env\nEOF`,
  `ssh vps <<'EOF'\ncat /app/.env\nEOF`,
  `docker exec -i ctr sh <<'EOF'\ncat .env\nEOF`,
  `grep -r --include='.env*' KEY .`,
  `grep -r --include '.env*' KEY .`,
  `rg --no-ignore -g '.env*' KEY`,
  // Niezalezna ocena 1.01.2027: program na wejsciu z plikiem w argumencie, interpreter w kontenerze, sciezka ze wstawka, dotenv.
  `python3 - .env <<'EOF'\nimport sys\nprint(open(sys.argv[1]).read())\nEOF`,
  `docker exec ctr python3 -c "print(open('.env').read())"`,
  `docker exec -i ctr python3 - <<'EOF'\nprint(open('.env').read())\nEOF`,
  `python3 -c "s='e2e'; print(open(f'.env.{s}').read())"`,
  'node -e \'const m="e2e"; console.log(require("fs").readFileSync(`.env.${m}`,"utf8"))\'',
  `python3 - <<'EOF'\nimport os\nfor f in os.listdir('.'):\n    if f.startswith('.env'):\n        print(f, open(f).read())\nEOF`,
  `python3 -c "from dotenv import dotenv_values; print(dotenv_values())"`,
  `python3 <<'PY-END'\nprint(open('.env').read())\nPY-END`,
  `php -r 'print_r(parse_ini_file(".env"));'`,
  `python3 -c "p='.env'; p=open(p).read(); print(p)"`,
  `python3 -c "t=open('.env').read(); print('dlugosc', len(t), t)"`,
  `python3 -c "t=open('.env').read(); print(f'tresc {t}')"`,
  `python3 -c "$(cat <<'EOF'\nprint(open('.env').read())\nEOF\n)"`,
  // Komendy powloki: kilka globow, pusty wzorzec, plik w zmiennej albo w petli.
  `rg KEY --glob '.env*' --glob '!*.example'`,
  `rg KEY -g '.env*' -g '!node_modules'`,
  `grep -rn KEY --include='.env*' --include='*.ts' .`,
  `grep -n '' .env`,
  `E=.env.e2e; grep -n E2E_ $E`,
  'E=.env.e2e\ncat "${E}"',
  `for f in .env .env.local; do grep -H X "$f"; done`,
  `for f in .env*; do cat $f; done`,
]

// Kod, ktory wypisuje zmienne srodowiska wprost: odpowiednik zablokowanego `printenv`.
const KOD_WYPISUJE_ZMIENNE = [
  'node --env-file=.env -e "console.log(process.env.STRIPE_SECRET_KEY)"',
  'node --env-file .env -p "process.env"',
  'node -p process.env.SUPABASE_SECRET_KEY',
  'node -e "console.log(JSON.stringify(process.env))"',
  `node -e "console.log('klucz', process.env['API_KEY'])"`,
  'node -e \'console.log(`klucz: ${process.env.API_KEY}`)\'',
  `python3 -c "import os; print(os.environ)"`,
  `python3 -c "import os; print(os.environ['API_KEY'])"`,
  `python3 -c "import os; print(os.environ.get('API_KEY'))"`,
  `python3 -c "import os; print(os.getenv('API_KEY'))"`,
  `python3 -c "import os; print(dict(os.environ))"`,
  `ruby -e 'puts ENV["API_KEY"]'`,
  `node --env-file=.env -e "console.log('url:', process.env.DB_URL || '(brak)')"`,
  `node -e "console.log(process.env.DB_URL ?? 'brak')"`,
  `python3 -c "import os; print(os.environ.get('X') or 'brak')"`,
  `python3 -c "import os; print(f\\"url={os.environ['DB_URL']}\\")"`,
  `python3 -c "import os
for k,v in os.environ.items(): print(k, v)"`,
  `node -e "Object.entries(process.env).forEach(([k,v])=>console.log(k,v))"`,
  `node -e "const u=process.env.DB_URL; console.log(u)"`,
  `node -e "const {DB_URL}=process.env; console.log(DB_URL)"`,
  `node -e "console.log({u:process.env.DB_URL})"`,
  `node -e "console.log([process.env.DB_URL])"`,
  `node -e "console.log(String(process.env.DB_URL))"`,
  `node -e "console.log(process.env.DB_URL.slice(0,60))"`,
  `node -e "const r=require('dotenv').config({path:'.env.e2e'}); console.log(r)"`,
]

const KOD_BEZ_WARTOSCI = [
  // Codzienny kod bez .env*, w tym komendy ze skilli i workflowow szablonu.
  `node -e "JSON.parse(require('fs').readFileSync('docs/active/x/.autopilot-state.json','utf8'));console.log('JSON-OK')"`,
  `python3 -c "import json;json.load(open('docs/x.json'));print('JSON-OK')"`,
  `node -e "const s=require('fs').readFileSync('a.png');console.log(s.readUInt32BE(16),s.readUInt32BE(20))"`,
  `node --input-type=module -e "import {readFileSync} from 'node:fs'; console.log(readFileSync('src/env.ts','utf8').length)"`,
  `perl -e 'alarm 30; exec @ARGV' agent-browser screenshot "$Z/probny.png"`,
  `node -p "require('./package.json').version"`,
  'python3 skrypt.py --plik dane.csv',
  'node .claude/scripts/e2e/e2e.mjs sprawdz --zadanie docs/active/x',
  'python3 -m http.server 8080',
  'node --test',
  `node -e "console.log(require('fs').readFileSync('.env.example','utf8'))"`,
  // Wartosc do procesu bez wypisania: zapytanie do bazy z danymi z .env.e2e.
  `node --env-file=.env.e2e -e "const c=require('pg');new c.Client(process.env.DB_URL).query('select 1').then(r=>console.log(r.rows))"`,
  `node -e "require('dotenv').config({ path: '.env.e2e' }); fetch(process.env.API_URL).then(r=>r.json()).then(d=>console.log(d))"`,
  `python3 -c "from dotenv import load_dotenv; load_dotenv('.env'); import os; print(len(os.environ['API_KEY']))"`,
  `set -a; . ./.env.e2e; set +a; python3 - <<'EOF'\nimport os, urllib.request\nr = urllib.request.urlopen(os.environ['API_URL'])\nprint(r.status)\nEOF`,
  `T=$(node -p "require('fs').readFileSync('.env','utf8').match(/^KLUCZ=(.*)$/m)[1]"); curl -H "x: $T" http://localhost`,
  `node -p "require('fs').readFileSync('.env','utf8')" | grep -c KLUCZ`,
  `node -p "require('fs').readFileSync('.env','utf8')" > /tmp/kopia.txt`,
  // Obecnosc, kopia, zapis i zmiana pliku.
  `node -p "require('fs').existsSync('.env')"`,
  `node -e "const fs=require('fs');const k=JSON.parse(fs.readFileSync('package.json','utf8'));console.log(k.name, fs.existsSync('.env.e2e'))"`,
  `node -e "const fs=require('fs');fs.copyFileSync('.env.example','.env');console.log(fs.readFileSync('package.json','utf8').length)"`,
  `python3 -c "import os; print(os.path.exists('.env'), open('a.txt').read())"`,
  `python3 - <<'EOF'\nfrom pathlib import Path\np = Path('.env')\np.write_text(p.read_text().replace('A=1', 'A=2'))\nprint('zapisano')\nEOF`,
  `python3 -c "open('.env','a').write('PORT=3000\\n'); print(open('a.txt').read())"`,
  `perl -i -pe 's/^PORT=.*/PORT=3000/' .env`,
  `perl -pe 's/=.*/=***/' .env`,
  `cat .env | perl -pe 's/=.*//'`,
  `python3 - <<'EOF'\nimport os\nfor f in os.listdir('.'):\n    if f in ('.env', '.env.local'): continue\n    print(open(f).read())\nEOF`,
  // Obecnosc zmiennej i zmienne jawne.
  `node -e "console.log(process.env.API_KEY ? 'jest' : 'brak')"`,
  `node -e "console.log(!!process.env.API_KEY)"`,
  `node -p "Boolean(process.env.API_KEY)"`,
  `node -p "process.env.HOME"`,
  'node -e "console.log(process.env.NODE_ENV)"',
  `python3 -c "import os; print('API_KEY' in os.environ)"`,
  `node -e "console.log(Object.keys(process.env))"`,
  // Heredoc, ktory jest danymi, a nie kodem.
  `cat > docs/x.md <<'EOF'\nUruchom: node -p "require('fs').readFileSync('.env','utf8')"\ncat .env\nEOF`,
  `git commit -F - <<'EOF'\nfix: cat .env nie wypisuje hasel\nEOF`,
  `python3 skrypt.py <<'EOF'\nprint(open('.env').read())\nEOF`,
  `gh api -X POST repos/o/r/pulls --input - <<'EOF'\n{"body":"node -e czyta .env"}\nEOF`,
  `bash skrypt.sh <<'EOF'\ncat .env\nEOF`,
  `bash <<'EOF'\nset -a; . ./.env.e2e; set +a\npnpm test\nEOF`,
  `grep -rn --include='*.ts' "process.env" src`,
  `rg -g '*.ts' '\\.env' src`,
  `git commit -m "$(cat <<'EOF'\nfeat: hook czyta 'cat .env'\nEOF\n)"`,
  // Niezalezna ocena 1.01.2027: edycja .env skryptem z krotkim potwierdzeniem, obecnosc i liczniki.
  `python3 - <<'EOF'\np='.env'\ns=open(p).read()\ns=s.replace('A=1','A=2')\nopen(p,'w').write(s)\nprint('ok', p)\nEOF`,
  `python3 - <<'EOF'\np='.env'\ns=open(p).read()\nt=s.replace('A=1','A=2')\nopen(p,'w').write(t)\nprint('zapisano', len(t), f'{p}', 'zmieniono' if t!=s else 'bez zmian')\nEOF`,
  `node -e "const fs=require('fs');const p='.env';const t=fs.readFileSync(p,'utf8').replace('A=1','A=2');fs.writeFileSync(p,t);console.log('zapisano',t.length)"`,
  'node -e \'const fs=require("fs");const p=".env";fs.writeFileSync(p,fs.readFileSync(p,"utf8")+"B=1");console.log(`zapisano ${p}`)\'',
  `node -e "const t=require('fs').readFileSync('.env','utf8');console.log(t.includes('SUPABASE_URL='))"`,
  `python3 -c "print('KEY=' in open('.env').read())"`,
  `python3 - <<'EOF'\nfor l in open('.env'):\n    print(l.split('=',1)[0])\nEOF`,
  `node -p "require('fs').readFileSync('.env','utf8').length"`,
  // Nazwa .env jako tekst w innym pliku.
  `python3 - <<'EOF'\np='vite.config.ts'\ns=open(p).read()\ns=s.replace("envFile: '.env'", "envFile: '.env.local'")\nopen(p,'w').write(s)\nprint(s[:200])\nEOF`,
  `python3 - <<'EOF'\np='.gitignore'\ns=open(p).read()\nif '.env.e2e' not in s: open(p,'a').write('.env.e2e\\n')\nprint(open(p).read())\nEOF`,
  `python3 -c "import subprocess; subprocess.run(['git','status']); print(\\"Don't commit .env file\\")"`,
  `python3 -c "import subprocess; subprocess.run(['git','check-ignore','-q','.env'])"`,
  `node -e "require('child_process').spawnSync('node',['--env-file','.env.e2e','x.mjs'],{stdio:'inherit'})"`,
  `node -e "require('dotenv').config({path: require('path').resolve(process.cwd(),'.env.e2e')}); console.log(require('fs').readFileSync('a.txt','utf8'))"`,
  // Zmienna uzyta, a nie wypisana.
  `python3 -c "ENV='prod'; print(ENV)"`,
  `node -e "const ENV='e2e'; console.log('srodowisko', ENV)"`,
  `node -p process.env.CI`,
  `node -e "for (const k of ['A','B']) console.log(k, process.env[k]?.length)"`,
  `node -e "fetch(process.env.API_URL).then(r=>console.log(r.status))"`,
  `node -e "console.log(new URL(process.env.DB_URL).host)"`,
  `node -e "const u=process.env.DB_URL; console.log(u.length, Boolean(u))"`,
  // Powloka: wykluczenie .env, lista plikow, komentarz w heredocu, petla bez wypisania wartosci, maska sed.
  `rg KEY -g '!**/.env'`,
  `rg foo --glob='!**/.env.local'`,
  `rg --files --hidden -g '.env*'`,
  `ssh vps <<'EOF'\n# don't print .env\nls\nEOF`,
  `for f in .env .env.local; do grep -c X "$f"; done`,
  `for f in .env .env.local; do [ -f "$f" ] && echo "$f"; done`,
  `E=.env.e2e; set -a; . ./$E; set +a; E=README.md; cat $E`,
  `sed -E 's/=.*$/=***/' .env`,
]

test('kod w komendzie, który wypisuje wartości z .env*, jest zablokowany', () => {
  for (const komenda of KOD_WYPISUJE) {
    const ocena = ocenKomende(komenda)
    assert.equal(ocena.blokada && ocena.rodzaj, 'env-plik', komenda)
  }
})

test('kod, który wypisuje zmienne środowiska wprost, jest zablokowany jak printenv', () => {
  for (const komenda of KOD_WYPISUJE_ZMIENNE) {
    const ocena = ocenKomende(komenda)
    assert.equal(ocena.blokada && ocena.rodzaj, 'zmienne', komenda)
  }
})

test('kod bez wypisania wartości, obecność, zapis i heredoc z danymi przechodzą', () => {
  for (const komenda of KOD_BEZ_WARTOSCI) assert.deepEqual(ocenKomende(komenda), { blokada: false }, komenda)
})

test('CLI: Read, Grep, Monitor i kod = kod 2 z bezpieczną alternatywą; zwykłe wywołanie = kod 0 bez wyjścia', () => {
  const read = uruchom({ tool_name: 'Read', tool_input: { file_path: '/projekt/.env.local' }, cwd: '/projekt' })
  assert.equal(read.status, 2)
  assert.match(read.stderr, /Read wczytałby wartości z \/projekt\/\.env\.local/)
  assert.match(read.stderr, /grep -oE '\^\[A-Z0-9_\]\+=' \/projekt\/\.env\.local/)
  assert.match(read.stderr, /set -a; \. \/projekt\/\.env\.local; set \+a/)
  assert.equal(uruchom({ tool_name: 'Grep', tool_input: { pattern: 'KEY', path: '.env', output_mode: 'content' } }).status, 2)
  assert.equal(uruchom({ tool_name: 'Monitor', tool_input: { command: 'tail -f .env' } }).status, 2)
  const kod = uruchom({ tool_name: 'Bash', tool_input: { command: `python3 -c "print(open('.env').read())"` } })
  assert.equal(kod.status, 2)
  assert.match(kod.stderr, /wypisałaby wartości z \.env/)
  const ok = uruchom({ tool_name: 'Read', tool_input: { file_path: '/projekt/src/a.ts' }, cwd: '/projekt' })
  assert.equal(ok.status, 0)
  assert.equal(ok.stderr, '')
})

test('komendy, które podaje komunikat blokady, same przechodzą przez hook', () => {
  const { stderr } = uruchom({ tool_name: 'Read', tool_input: { file_path: '.env.e2e' } })
  const komendy = ["grep -oE '^[A-Z0-9_]+=' .env.e2e", "grep -c '^KLUCZ=.' .env.e2e", 'set -a; . ./.env.e2e; set +a', "perl -i -pe 's|^KLUCZ=.*|KLUCZ=nowa|' .env.e2e", "T=$(grep '^KLUCZ=' .env.e2e | cut -d= -f2-)", "printf 'KLUCZ=%s\\n' wartość >> .env.e2e"]
  for (const k of komendy) {
    assert.ok(stderr.includes(k), k)
    assert.deepEqual(ocenKomende(k), { blokada: false }, k)
  }
})

test('komunikat: ścieżka ze spacją w cudzysłowie, glob i wstawka z kodu zamienione na .env', () => {
  const spacja = uruchom({ tool_name: 'Read', tool_input: { file_path: '/Users/Jan Kowalski/app/.env' } }).stderr
  assert.match(spacja, /\. "\/Users\/Jan Kowalski\/app\/\.env"; set \+a/)
  const wstawka = uruchom({ tool_name: 'Bash', tool_input: { command: `python3 -c "print(open(f'{b}/.env').read())"` } }).stderr
  assert.match(wstawka, /grep -c '\^KLUCZ=\.' \.env\./)
})

test('nietypowe i duże wejście: bez wyjątku i w ułamku limitu hooka (10 s)', () => {
  for (const wejscie of [null, 5, [], { tool_name: 'Read', tool_input: 'x' }, { tool_name: 'Read', tool_input: { file_path: 7 } }, { tool_name: 'Bash', tool_input: { command: 'node -e' } }]) {
    assert.deepEqual(ocenWejscie(wejscie), { blokada: false })
  }
  const start = performance.now()
  for (const tresc of ['\\'.repeat(100_000), `print(${' '.repeat(100_000)}`, 'print a, '.repeat(12_000), 'a.b'.repeat(40_000), '('.repeat(100_000), `print(${'x = '.repeat(30_000)}`, '"'.repeat(99_999), '{'.repeat(100_000), `print(os.environ${'a'.repeat(100_000)})`]) {
    ocenKomende(`python3 - <<'EOF'\n# env\n${tresc}\nEOF`)
    ocen('Grep', { pattern: 'x', output_mode: 'content', glob: tresc.slice(0, 20_000) })
  }
  assert.ok(performance.now() - start < 5_000, `${Math.round(performance.now() - start)} ms`)
  // Cialo ze znacznikiem heredoca nie zapetla oceny, a komenda nie do oceny z `.env` w tresci jest zablokowana.
  assert.equal(ocenKomende("bash <<'EOF'\nbash < __HEREDOC_0__\nEOF\ncat .env").blokada, true)
  assert.equal(uruchom({ tool_name: 'Bash', tool_input: { command: `${'$('.repeat(20_000)}cat .env` } }).status, 2)
})

test('settings.json: hook env-wartosci dostaje każde narzędzie, którym da się odczytać .env*', () => {
  const { hooks } = JSON.parse(readFileSync(resolve(HOOKI, '../settings.json'), 'utf8'))
  const wpis = hooks.PreToolUse.find((/** @type {{ hooks: Array<{ command: string }> }} */ w) => w.hooks.some((h) => h.command.includes('env-wartosci.mjs')))
  assert.deepEqual(wpis.matcher.split('|').sort(), ['Bash', 'Grep', 'Monitor', 'PowerShell', 'Read'])
})
