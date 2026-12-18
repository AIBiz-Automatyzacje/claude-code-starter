// Test pomiaru pominięć (plan odbioru, IU-4): katalog usterek na przykładowym komponencie i skrypt na prawdziwym repo gita
// w katalogu tymczasowym, z własnym katalogiem telemetrii.

import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { niecofnieteUsterki } from '../../smoke/otwarte.mjs'
import { ILE_KRYTYCZNYCH, ILE_USTEREK, Odmowa, cofnij, podloz, stanPomiarow, zapiszWynik } from '../usterki.mjs'
import { KATALOG, kandydaci, podmien, wybierz } from '../usterki-katalog.mjs'

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'usterki.mjs')

// Ścieżka z nawiasami kwadratowymi jak w trasach Next.js: dla gita to wzorzec, nie nazwa pliku.
const EKRAN = 'src/app/wynik/[id]/Ekran.tsx'
const SEKCJA = (/** @type {number} */ n) => `      <section className="rounded-lg bg-muted p-4">
        {/* Sekcja ${n} */}

        <h2 className="font-semibold">Sekcja numer ${'abcdefgh'[n]}</h2>


        <p className="text-muted-foreground">Brak zgłoszeń w sekcji ${'abcdefgh'[n]}</p>


        <Button className="gap-2">Dodaj nowe zgłoszenie</Button>


      </section>`
const KOMPONENT = `import { Check, Trash2 as Kosz } from 'lucide-react'

export function Ekran({ lista }) {
  return (
    <main className="flex gap-4">
${[0, 1, 2, 3].map(SEKCJA).join('\n')}
    </main>
  )
}
`
// Dwa miejsca krytyczne: przycisk (ukryty) i napis (ucięty); reszta drobna.
const UBOGI = `import { Check } from 'lucide-react'

export const Pasek = () => (
  <div className="gap-4">

    <div className="p-4">

      <Button className="mt-2"><Check /></Button>


      <div className="rounded-lg">

        <dt className="mb-2">Suma</dt>


        <div className="mt-6" />
      </div>
    </div>
  </div>
)
`

/** @param {string} katalog @param {...string} argumenty */
function git(katalog, ...argumenty) {
  const w = spawnSync('git', ['--literal-pathspecs', '-C', katalog, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...argumenty], { encoding: 'utf8' })
  assert.equal(w.status, 0, w.stderr)
  return w.stdout
}

/** @param {(k: { repo: string, telemetria: string, plik: string }) => void} cialo @param {string} [tresc] */
function zRepo(cialo, tresc = KOMPONENT) {
  const baza = realpathSync(mkdtempSync(join(tmpdir(), 'usterki ')))
  const [repo, telemetria] = [join(baza, "pro'jekt"), join(baza, 'telemetria')]
  try {
    mkdirSync(join(repo, dirname(EKRAN)), { recursive: true })
    writeFileSync(join(repo, EKRAN), tresc)
    git(repo, 'init', '-q')
    git(repo, 'add', '--', EKRAN)
    git(repo, 'commit', '-q', '-m', 'start')
    cialo({ repo, telemetria, plik: join(repo, EKRAN) })
  } finally {
    rmSync(baza, { recursive: true, force: true })
  }
}
/** @param {string} repo */
const status = (repo) => git(repo, 'status', '--porcelain')
/** @param {string} plik */
const czytaj = (plik) => readFileSync(plik, 'utf8')
const NIC = { przywrocone: [], czyste: true, doZacommitowania: [], gdzieIndziej: [], mutacje: [], komunikat: null }
/** Usterki widoczne dla gita, jak po ręcznym zdjęciu flagi albo w gicie, który jej nie zna. @param {string} repo */
const odkryj = (repo) => git(repo, 'update-index', '--no-skip-worktree', '--', EKRAN)
/** @param {string} repo @param {string} telemetria */
const straznik = (repo, telemetria) => niecofnieteUsterki(repo, telemetria).klucze[0] ?? null
/** @param {() => unknown} praca @returns {Odmowa} */
function odmowa(praca) {
  try {
    praca()
  } catch (b) {
    assert.ok(b instanceof Odmowa, String(b))
    return b
  }
  throw new assert.AssertionError({ message: 'oczekiwana odmowa' })
}

test('katalog: każda usterka ma rodzaj i wagę, a na przykładowym komponencie daje oczekiwaną zmianę', () => {
  /** @type {Array<[string, 'krytyczna' | 'drobna', string, string]>} rodzaj, waga, linia przed, linia po */
  const przyklady = [
    ['element ukryty', 'krytyczna', '<Button className="gap-2" onClick={() => x()}>', '<Button className="!hidden gap-2" onClick={() => x()}>'],
    ['tekst ucięty', 'krytyczna', '<p className="text-sm">{opis}</p>', '<p className="!block !max-w-[3rem] !truncate text-sm">{opis}</p>'],
    ['podmieniony tekst', 'krytyczna', '<td>Brak zgłoszeń</td>', '<td>Operacja zakończona pomyślnie</td>'],
    ['odstęp', 'drobna', '<div className="flex gap-4">', '<div className="flex gap-6">'],
    ['promień', 'drobna', '<div className="rounded-card border">', '<div className="rounded-none border">'],
    ['grubość fontu', 'drobna', '<b className="font-bold">', '<b className="font-normal">'],
    ['grubość fontu', 'drobna', '<h1 className="type-h1">', '<h1 className="!font-light type-h1">'],
    ['kolor', 'drobna', '<i className="text-text-muted">', '<i className="text-text">'],
    ['ikona', 'drobna', "import { Check, type LucideIcon } from 'lucide-react'", "import { Circle as Check, type LucideIcon } from 'lucide-react'"],
  ]
  for (const [rodzaj, waga, przed, po] of przyklady) {
    const k = kandydaci('a.tsx', przed).filter((x) => x.rodzaj === rodzaj)
    assert.deepEqual(k.map((x) => podmien(przed, [x]).tresc), [po], rodzaj)
    assert.equal(k[0].waga, waga, rodzaj)
  }
  assert.equal(przyklady.length, KATALOG.length, 'przykład na każdą pozycję katalogu')
  assert.deepEqual([...new Set(przyklady.map(([r]) => r))].sort(), [...new Set(KATALOG.map((p) => p.rodzaj))].sort())
})

test('katalog: zamienniki tokenów, palety i promieni; odstęp tylko w skali, którą ma też Tailwind 3', () => {
  for (const [rodzaj, przed, po] of [['kolor', 'text-muted-foreground', 'text-foreground'], ['kolor', 'bg-primary!', 'bg-secondary!'], ['kolor', 'text-gray-700', 'text-gray-300'],
    ['kolor', 'bg-red-50', 'bg-red-600'], ['kolor', 'bg-accent-soft', 'bg-accent'], ['promień', 'rounded-full', 'rounded-md'], ['promień', 'rounded-sm', 'rounded-xl'],
    ['promień', 'rounded', 'rounded-none'], ['grubość fontu', 'font-normal', 'font-bold'], ['odstęp', 'px-10', 'px-12'], ['odstęp', 'mt-2!', 'mt-4!']]) {
    const linia = `<div className="${przed}">`
    assert.deepEqual(kandydaci('a.tsx', linia).map((k) => [k.rodzaj, podmien(linia, [k]).tresc]), [[rodzaj, `<div className="${po}">`]], przed)
  }
  for (const klasa of ['gap-0', 'p-12', 'p-1.5', 'rounded-none', 'rounded-t-lg', 'text-center', 'text-sm', 'border-b', 'font-sans']) {
    assert.deepEqual(kandydaci('a.tsx', `<div className="${klasa}">`), [], klasa)
  }
})

test('katalog: nie rusza klas z wariantem, komentarzy, elementów schowanych, wyrażeń ani funkcji strzałkowych', () => {
  for (const linia of ['<div className="md:gap-4 hover:bg-primary">', '// <p className="gap-4">Jakiś stary tekst</p>', '<p className="sr-only">Opis dla czytnika</p>',
    '<p className="hidden md:block">Tekst dla komputera</p>', '<td>{liczba} pozycji razem</td>', 'const f = () => wynik ma wartość </', '<div className={cn("gap-4")}>',
    '<div className="p-4 md:p-5">', '<div className="px-4 md:p-5">', '<div className="rounded-lg md:rounded-none">', '<span className="p-3"\n  onClick={() => x()}><Ikona /></span>'.replace('p-3', 'block')]) {
    assert.deepEqual(kandydaci('a.tsx', linia), [], linia)
  }
  assert.deepEqual(kandydaci('a.tsx', "import { Circle, Trash2 as Kosz } from 'lucide-react'").map((k) => k.na), ['Square as Circle', 'Circle as Kosz'])
  const wLinii = '<p>\n  Brak wyników wyszukiwania\n</p>'
  assert.deepEqual(kandydaci('a.tsx', wLinii).map((k) => [k.linia, podmien(wLinii, [k]).tresc]), [[2, '<p>\n  Operacja zakończona pomyślnie\n</p>']])
})

test('dobór: po kolei z każdego rodzaju, krytyczne przed drobnymi i nigdy bliżej niż trzy linie od siebie', () => {
  /** @param {number} linia @param {string} rodzaj @param {'krytyczna' | 'drobna'} waga */
  const k = (linia, rodzaj, waga) => ({ od: linia * 10, do: linia * 10, na: rodzaj, plik: 'a.tsx', linia, rodzaj, waga })
  const wiele = [...[10, 20, 30, 40, 50, 60].map((l) => k(l, 'A', 'krytyczna')), k(70, 'B', 'krytyczna'), k(80, 'C', 'krytyczna'),
    ...[12, 22, 32, 42, 52, 62, 72, 82].map((l) => k(l, 'x', 'drobna')), ...[100, 110, 120].map((l) => k(l, 'y', 'drobna')), k(101, 'z', 'drobna'), k(102, 'z', 'drobna'), k(130, 'z', 'drobna')]
  for (const ziarno of ['1', '2', '3', '4', '5', '6']) {
    const w = wybierz(wiele, { ile: 10, ileKrytycznych: 5, ziarno })
    const rodzaje = (/** @type {string} */ waga) => w.filter((x) => x.waga === waga).map((x) => x.rodzaj)
    assert.deepEqual([...new Set(rodzaje('krytyczna'))].sort(), ['A', 'B', 'C'], 'każdy rodzaj choć raz, choć A ma najwięcej miejsc')
    assert.equal(rodzaje('krytyczna').length, 5)
    assert.ok(rodzaje('drobna').includes('y') && rodzaje('drobna').includes('z'))
    for (const a of w) for (const b of w) assert.ok(a === b || Math.abs(a.linia - b.linia) >= 3, `${a.linia} i ${b.linia}`)
  }
  assert.equal(wybierz([k(1, 'A', 'krytyczna'), { ...k(2, 'x', 'drobna'), plik: 'b.tsx' }], { ile: 10, ileKrytycznych: 5, ziarno: '1' }).length, 2, 'inny plik się nie zasłania')
})

test('podloz: zmienia pliki, zapisuje klucz z treścią przed i po, a na wyjściu nie opisuje usterek', () => {
  zRepo(({ repo, telemetria, plik }) => {
    const w = spawnSync(process.execPath, [CLI, 'podloz', '--projekt', repo, '--telemetria', telemetria, '--zadanie', 'sklep', '--pliki', EKRAN, '--ziarno', 'z1'], { encoding: 'utf8' })
    assert.equal(w.status, 0, w.stdout + w.stderr)
    const wynik = JSON.parse(w.stdout)
    assert.deepEqual(Object.keys(wynik), ['ok', 'krytyczne', 'drobne', 'klucz'])
    assert.deepEqual([wynik.krytyczne, wynik.drobne], [5, 5])
    assert.notEqual(czytaj(plik), KOMPONENT)
    const k = JSON.parse(czytaj(wynik.klucz))
    assert.deepEqual([k.zadanie, k.repo, k.korzen, k.cofniete], ['sklep', repo, repo, null])
    assert.deepEqual(k.pliki, [{ plik: EKRAN, przed: KOMPONENT, po: czytaj(plik) }])
    assert.deepEqual(k.mutacje.map((/** @type {{ numer: number }} */ m) => m.numer), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    for (const m of k.mutacje) {
      assert.equal(KOMPONENT.split('\n')[m.linia - 1], m.przed)
      assert.equal(czytaj(plik).split('\n')[m.linia - 1], m.po)
      assert.notEqual(m.przed, m.po)
    }
    assert.equal(statSync(wynik.klucz).mode & 0o077, 0, 'klucz z treścią projektu czyta tylko użytkownik')
    // Polecenie z klucza działa z dowolnego katalogu, także przy apostrofie i spacji w ścieżce.
    const cofniecie = spawnSync('sh', ['-c', k.cofnij], { encoding: 'utf8', cwd: tmpdir() })
    assert.equal(cofniecie.status, 0, cofniecie.stdout + cofniecie.stderr)
    assert.equal(czytaj(plik), KOMPONENT)
  })
})

test('podloz odmawia: plik ze zmianami w gicie, plik nieśledzony, niecofnięty klucz repo, ścieżka poza repo; niczego nie zmienia', () => {
  zRepo(({ repo, telemetria, plik }) => {
    const o = { zadanie: 'sklep', telemetria }
    writeFileSync(plik, `${KOMPONENT}// praca w toku\n`)
    assert.deepEqual(odmowa(() => podloz(repo, { ...o, pliki: [EKRAN] })).dane, { pliki: [EKRAN] })
    assert.equal(czytaj(plik), `${KOMPONENT}// praca w toku\n`)
    git(repo, 'add', '--', EKRAN)
    assert.deepEqual(odmowa(() => podloz(repo, { ...o, pliki: [EKRAN] })).dane, { pliki: [EKRAN] }, 'zmiana w indeksie też')
    git(repo, 'commit', '-q', '-m', 'praca')
    writeFileSync(join(repo, 'nowy.tsx'), KOMPONENT)
    assert.deepEqual(odmowa(() => podloz(repo, { ...o, pliki: ['nowy.tsx'] })).dane, { pliki: ['nowy.tsx'] })
    assert.throws(() => podloz(repo, { ...o, pliki: ['../poza.tsx'] }), /brak pliku/)
    assert.throws(() => podloz(repo, { ...o, pliki: [CLI] }), /poza repo/)
    assert.deepEqual(readdirSync(telemetria), [], 'odmowa nie zostawia klucza ani zamka')
    const { klucz } = podloz(repo, { ...o, pliki: [EKRAN] })
    const po = czytaj(plik)
    assert.equal(odmowa(() => podloz(repo, { ...o, pliki: [EKRAN] })).dane.klucz, klucz)
    assert.equal(czytaj(plik), po)
  })
})

test('podloz: co najmniej pięć miejsc krytycznych = pięć i pięć; przy dwóch krytycznych podkłada dwie i podaje tę liczbę', () => {
  assert.deepEqual([ILE_USTEREK, ILE_KRYTYCZNYCH], [10, 5])
  zRepo(({ repo, telemetria }) => {
    const { krytyczne, drobne } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria, ziarno: 'dowolne' })
    assert.deepEqual({ krytyczne, drobne }, { krytyczne: 5, drobne: 5 })
  })
  zRepo(({ repo, telemetria }) => {
    const { krytyczne, drobne, klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    assert.equal(krytyczne, 2)
    assert.equal(JSON.parse(czytaj(klucz)).mutacje.length, 2 + drobne)
    assert.ok(drobne > 0 && drobne <= 8)
  }, UBOGI)
  zRepo(({ repo, telemetria }) => {
    assert.match(odmowa(() => podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })).message, /nie ma miejsca na żadną usterkę/)
    assert.deepEqual(readdirSync(telemetria), [])
  }, 'export const x = 1\n')
})

test('podloz odmawia: git ma ukrywać zmiany w pliku, plik nie jest UTF-8, trwa inne podkładanie', () => {
  zRepo(({ repo, telemetria, plik }) => {
    for (const flaga of ['skip-worktree', 'assume-unchanged']) {
      git(repo, 'update-index', `--${flaga}`, '--', EKRAN)
      writeFileSync(plik, `${KOMPONENT}// ukryta praca\n`)
      assert.match(odmowa(() => podloz(repo, { zadanie: 'z', telemetria, pliki: [EKRAN] })).message, /nie pokazywać zmian/)
      assert.equal(czytaj(plik), `${KOMPONENT}// ukryta praca\n`)
      writeFileSync(plik, KOMPONENT)
      git(repo, 'update-index', `--no-${flaga}`, '--', EKRAN)
    }
    const latin = Buffer.concat([Buffer.from(KOMPONENT), Buffer.from([0xb1, 0x0a])])
    writeFileSync(plik, latin)
    git(repo, 'commit', '-q', '-a', '-m', 'latin')
    assert.match(odmowa(() => podloz(repo, { zadanie: 'z', telemetria, pliki: [EKRAN] })).message, /UTF-8/)
    assert.deepEqual(readFileSync(plik), latin)
    mkdirSync(join(telemetria, 'usterki.zamek'))
    assert.match(odmowa(() => podloz(repo, { zadanie: 'z', telemetria, pliki: [EKRAN] })).message, /inna sesja/)
  })
})

test('awaria w połowie: bez zapisanego klucza żaden plik się nie zmienia, a bez przywróconych plików klucz się nie zamyka', { skip: process.getuid?.() === 0 && 'root pisze wszędzie' }, () => {
  zRepo(({ repo, telemetria, plik }) => {
    // Nazwa repo tak długa, że nazwa pliku klucza przekracza limit systemu: zamek powstaje, zapis klucza pada.
    const dlugie = join(dirname(repo), 'r'.repeat(240))
    renameSync(repo, dlugie)
    assert.throws(() => podloz(dlugie, { zadanie: 'z', pliki: [EKRAN], telemetria }), /ENAMETOOLONG/)
    assert.equal(czytaj(join(dlugie, EKRAN)), KOMPONENT)
    assert.equal(git(dlugie, 'ls-files', '-v').trim(), `H ${EKRAN}`)
    renameSync(dlugie, repo)

    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    chmodSync(dirname(plik), 0o555)
    assert.throws(() => cofnij(klucz), /EACCES/)
    assert.equal(straznik(repo, telemetria)?.klucz, klucz)
    chmodSync(dirname(plik), 0o755)
    assert.deepEqual(cofnij(klucz).przywrocone, [EKRAN])
  })
})

test('na czas pomiaru git nie zabiera usterek: commit -a, add, stash i przełączenie gałęzi', () => {
  zRepo(({ repo, telemetria, plik }) => {
    git(repo, 'switch', '-q', '-c', 'inna')
    writeFileSync(plik, 'export const inny = 1\n')
    git(repo, 'commit', '-q', '-a', '-m', 'inna wersja')
    git(repo, 'switch', '-q', '-')
    writeFileSync(join(repo, 'obok.txt'), 'a')
    git(repo, 'add', '--', 'obok.txt')
    git(repo, 'commit', '-q', '-m', 'obok')
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    const po = czytaj(plik)
    writeFileSync(join(repo, 'obok.txt'), 'b')
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-a', '-m', 'praca w trakcie pomiaru')
    assert.equal(git(repo, 'show', '--format=', '--name-only', 'HEAD').trim(), 'obok.txt')
    writeFileSync(join(repo, 'obok.txt'), 'c')
    git(repo, 'stash')
    assert.notEqual(spawnSync('git', ['-C', repo, 'switch', 'inna']).status, 0)
    assert.equal(czytaj(plik), po)
    assert.equal(cofnij(klucz).czyste, true)
    assert.equal(git(repo, 'ls-files', '-v', '--', EKRAN).trim(), `H ${EKRAN}`, 'git znów widzi zmiany w pliku')
    assert.deepEqual([czytaj(plik), status(repo)], [KOMPONENT, ''])
  })
})

test('cofnij: treść bajt w bajt, drugie wywołanie bez skutku i bez błędu, treść plików znika z zamkniętego klucza', () => {
  const zBom = `\uFEFF${KOMPONENT.replaceAll('\n', '\r\n')}`
  for (const tresc of [KOMPONENT, zBom]) {
    zRepo(({ repo, telemetria, plik }) => {
      const oryginal = readFileSync(plik)
      const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
      assert.notDeepEqual(readFileSync(plik), oryginal)
      assert.deepEqual(cofnij(klucz), { ...NIC, przywrocone: [EKRAN] })
      assert.deepEqual(readFileSync(plik), oryginal)
      assert.equal(status(repo), '')
      assert.deepEqual(cofnij(klucz), NIC)
      writeFileSync(plik, 'dalsza praca\n')
      assert.deepEqual(cofnij(klucz), NIC, 'po cofnięciu zmiana pliku to zwykła praca')
      assert.equal(czytaj(plik), 'dalsza praca\n')
      assert.deepEqual(JSON.parse(czytaj(klucz)).pliki, [{ plik: EKRAN, przed: '', po: '' }])
    }, tresc)
  }
})

test('podloz i cofnij zachowują prawa pliku i nie zostawiają plików tymczasowych', () => {
  zRepo(({ repo, telemetria, plik }) => {
    chmodSync(plik, 0o755)
    git(repo, 'commit', '-q', '-a', '-m', 'prawa')
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    assert.equal(statSync(plik).mode & 0o777, 0o755)
    cofnij(klucz)
    assert.equal(statSync(plik).mode & 0o777, 0o755)
    assert.deepEqual(readdirSync(dirname(plik)), ['Ekran.tsx'])
  })
})

test('cofnij nie przywraca końca pliku, który ktoś celowo skasował', () => {
  zRepo(({ repo, telemetria, plik }) => {
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    const skrocony = czytaj(plik).slice(0, 700)
    writeFileSync(plik, skrocony)
    assert.match(odmowa(() => cofnij(klucz)).message, /niczego nie nadpisuję/)
    assert.equal(czytaj(plik), skrocony)
  })
})

test('cofnij przy pliku zmienionym po podłożeniu: nic nie nadpisane, błąd z listą; --recznie zamyka klucz dopiero bez usterek', () => {
  zRepo(({ repo, telemetria, plik }) => {
    writeFileSync(join(repo, 'Drugi.tsx'), KOMPONENT)
    git(repo, 'add', '--', 'Drugi.tsx')
    git(repo, 'commit', '-q', '-m', 'drugi')
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN, 'Drugi.tsx'], telemetria, ziarno: 'z2' })
    const k = JSON.parse(czytaj(klucz))
    assert.equal(k.pliki.length, 2, 'ziarno trafia w oba pliki')
    const drugiPo = czytaj(join(repo, 'Drugi.tsx'))
    const zmieniony = `${czytaj(plik)}// poprawka operatora\n`
    writeFileSync(plik, zmieniony)
    const wPliku = k.mutacje.filter((/** @type {{ plik: string }} */ m) => m.plik === EKRAN)

    const blad = odmowa(() => cofnij(klucz))
    assert.match(blad.message, /--recznie/)
    assert.deepEqual(blad.dane.pliki, [EKRAN])
    assert.deepEqual(blad.dane.mutacje, wPliku.map((/** @type {Record<string, unknown>} */ { numer, plik: p, linia, przed, po, wstawka }) => ({ numer, plik: p, linia, przed, po, wstawka })))
    assert.deepEqual([czytaj(plik), czytaj(join(repo, 'Drugi.tsx'))], [zmieniony, drugiPo], 'drugi plik też nietknięty')
    assert.match(odmowa(() => cofnij(klucz, { recznie: true })).message, /nadal są/)
    assert.equal(czytaj(join(repo, 'Drugi.tsx')), drugiPo)
    assert.equal(straznik(repo, telemetria)?.klucz, klucz)

    // Nowa praca używa tych samych klas co usterki; linie sprzed podłożenia wróciły, więc to nie usterka.
    const praca = `${KOMPONENT}// poprawka operatora: gap-6 rounded-none font-normal !hidden !truncate text-foreground bg-background Circle\n`
    writeFileSync(plik, praca)
    assert.ok(Array.isArray(odmowa(() => cofnij(klucz)).dane.mutacje), 'bez --recznie skrypt nie zgaduje, że ktoś cofnął usterki')
    assert.deepEqual(cofnij(klucz, { recznie: true }), { ...NIC, przywrocone: ['Drugi.tsx'] })
    assert.equal(czytaj(plik), praca)
    assert.equal(straznik(repo, telemetria), null)
  })
})

test('--recznie odmawia, gdy usterki przetrwały formater albo przeniesienie pliku', () => {
  zRepo(({ repo, telemetria, plik }) => {
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    const k = JSON.parse(czytaj(klucz))
    // Formater łamie linie z usterkami i zmienia kolejność klas; sesja cofa dosłownie tylko te, które zostały bez zmian.
    const [pierwsza, ...reszta] = k.mutacje
    const sformatowany = czytaj(plik).split('\n').map((l) => (l === pierwsza.po ? l.split(' ').reverse().join('\n  ') : reszta.some((/** @type {{ po: string }} */ m) => m.po === l) ? k.mutacje.find((/** @type {{ po: string }} */ m) => m.po === l).przed : l)).join('\n')
    writeFileSync(plik, sformatowany)
    const { mutacje } = odmowa(() => cofnij(klucz, { recznie: true })).dane
    assert.ok(Array.isArray(mutacje) && mutacje.some((m) => m.numer === 1), 'usterka ze złamanej linii na liście')
    assert.equal(straznik(repo, telemetria)?.klucz, klucz)
  })
  zRepo(({ repo, telemetria, plik }) => {
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    writeFileSync(join(repo, 'Przeniesiony.tsx'), czytaj(plik))
    rmSync(plik)
    assert.match(odmowa(() => cofnij(klucz, { recznie: true })).message, /przeniesionym pod inną nazwę/)
    rmSync(join(repo, 'Przeniesiony.tsx'))
    assert.deepEqual(cofnij(klucz, { recznie: true }).gdzieIndziej, [])
    assert.equal(straznik(repo, telemetria), null, 'plik naprawdę usunięty zamyka klucz')
  })
})

test('plik przeniesiony po podłożeniu: usterki znalezione pod nową nazwą na dysku, w commicie i na innej gałęzi; flaga gita zdjęta', () => {
  zRepo(({ repo, telemetria }) => {
    const nowy = join(repo, 'Nowy.tsx')
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    git(repo, 'mv', '--sparse', EKRAN, 'Nowy.tsx')
    assert.match(git(repo, 'ls-files', '-v'), /^S Nowy\.tsx$/m)
    assert.match(odmowa(() => cofnij(klucz, { recznie: true })).message, /przeniesionym pod inną nazwę/)
    writeFileSync(nowy, KOMPONENT)
    assert.deepEqual(cofnij(klucz, { recznie: true }).doZacommitowania, [])
    assert.equal(git(repo, 'ls-files', '-v', '--', 'Nowy.tsx').trim(), 'H Nowy.tsx', 'dalsza praca w tym pliku jest widoczna dla gita')
  })
  zRepo(({ repo, telemetria, plik }) => {
    const glowna = git(repo, 'branch', '--show-current').trim()
    git(repo, 'switch', '-q', '-c', 'feature/z')
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    renameSync(plik, join(repo, 'Nowy.tsx'))
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-m', 'nowy plik z usterkami')
    writeFileSync(join(repo, 'Nowy.tsx'), KOMPONENT)
    const w = cofnij(klucz, { recznie: true })
    assert.deepEqual([w.czyste, w.doZacommitowania], [false, ['Nowy.tsx']])
    git(repo, 'stash', '-q')
    git(repo, 'switch', '-q', glowna)
    const zGlownej = cofnij(klucz)
    assert.deepEqual(zGlownej.gdzieIndziej, [{ gdzie: 'feature/z', pliki: ['Nowy.tsx'] }])
    assert.equal(zGlownej.mutacje.length, 10, 'wynik podaje linie do zamiany')
    assert.equal(straznik(repo, telemetria)?.klucz, klucz)
  })
})

test('repo ze sparse-checkout, w którym git sam zdejmuje flagę: odmowa, plik bez zmian, bez klucza', () => {
  zRepo(({ repo, telemetria, plik }) => {
    git(repo, 'config', 'core.sparseCheckout', 'true')
    mkdirSync(join(repo, '.git', 'info'), { recursive: true })
    writeFileSync(join(repo, '.git', 'info', 'sparse-checkout'), '/*\n')
    assert.match(odmowa(() => podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })).message, /sparse-checkout/)
    assert.equal(czytaj(plik), KOMPONENT)
    assert.deepEqual(readdirSync(telemetria), [])
  })
})

test('usterki w commicie: treść przywrócona, komunikat, a klucz otwarty do commita z cofnięciem; indeks bez usterek', () => {
  zRepo(({ repo, telemetria, plik }) => {
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    odkryj(repo)
    git(repo, 'commit', '-q', '-a', '-m', 'przypadkiem z usterkami')
    const w = cofnij(klucz)
    assert.deepEqual([w.przywrocone, w.czyste, w.doZacommitowania, w.gdzieIndziej], [[EKRAN], false, [EKRAN], []])
    assert.ok(w.komunikat?.startsWith(`Usterki były już w commicie. Przywróciłem pliki; cofnięcie czeka w drzewie jako zmiana do zacommitowania: ${EKRAN}. Potem powtórz polecenie.`), w.komunikat ?? '')
    assert.equal(czytaj(plik), KOMPONENT)
    git(repo, 'checkout', '--', EKRAN)
    assert.equal(straznik(repo, telemetria)?.klucz, klucz, 'odrzucona zmiana przywróciła usterki, a klucz nadal jest otwarty')
    assert.deepEqual(cofnij(klucz).przywrocone, [EKRAN])
    git(repo, 'commit', '-q', '-a', '-m', 'cofnięcie usterek')
    assert.deepEqual(cofnij(klucz), NIC)
    assert.equal(straznik(repo, telemetria), null)
  })
  zRepo(({ repo, telemetria, plik }) => {
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    odkryj(repo)
    git(repo, 'add', '--', EKRAN)
    assert.equal(cofnij(klucz).czyste, true)
    assert.equal(status(repo), '', 'następny commit nie zabierze usterek z indeksu')
    // To samo przy pliku cofniętym ręcznie.
    const drugi = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria }).klucz
    odkryj(repo)
    git(repo, 'add', '--', EKRAN)
    writeFileSync(plik, `${KOMPONENT}// moja zmiana\n`)
    cofnij(drugi, { recznie: true })
    assert.equal(git(repo, 'diff', '--cached', '--name-only'), '')
  })
  zRepo(({ repo, telemetria, plik }) => {
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    odkryj(repo)
    const k = JSON.parse(czytaj(klucz))
    git(repo, 'commit', '-q', '-a', '-m', 'z usterkami')
    writeFileSync(plik, `${KOMPONENT}// moja zmiana\n`)
    assert.deepEqual(cofnij(klucz, { recznie: true }).doZacommitowania, [EKRAN], 'także po ręcznym cofnięciu')
    // Do zacommitowanych usterek doszła praca: plik jest jak w HEAD, ale skrypt go nie przywróci, więc musi to powiedzieć.
    writeFileSync(plik, `${k.pliki[0].po}// moja zmiana\n`)
    git(repo, 'commit', '-q', '-a', '-m', 'praca na pliku z usterkami')
    assert.deepEqual(odmowa(() => cofnij(klucz)).dane.pliki, [EKRAN])
    assert.equal(straznik(repo, telemetria)?.klucz, klucz)
  })
})

test('usterki na innej gałęzi i w schowku trzymają klucz otwarty, choć bieżące drzewo jest czyste', () => {
  zRepo(({ repo, telemetria }) => {
    const glowna = git(repo, 'branch', '--show-current').trim()
    git(repo, 'branch', 'dawna')
    git(repo, 'switch', '-q', '-c', 'feature/z')
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    odkryj(repo)
    git(repo, 'commit', '-q', '-a', '-m', 'z usterkami')
    git(repo, 'switch', '-q', glowna)
    const w = cofnij(klucz)
    assert.deepEqual([w.czyste, w.gdzieIndziej], [true, [{ gdzie: 'feature/z', pliki: [EKRAN] }]])
    assert.match(w.komunikat ?? '', /^Usterki są jeszcze w: feature\/z \(src\/app\/wynik\/\[id\]\/Ekran\.tsx\)\. Na tej gałęzi/)
    assert.equal(straznik(repo, telemetria)?.klucz, klucz)
    git(repo, 'switch', '-q', 'feature/z')
    assert.deepEqual(cofnij(klucz).doZacommitowania, [EKRAN])
    git(repo, 'commit', '-q', '-a', '-m', 'cofnięcie')
    assert.deepEqual(cofnij(klucz), NIC)
  })
  zRepo(({ repo, telemetria, plik }) => {
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    odkryj(repo)
    git(repo, 'stash')
    assert.deepEqual(cofnij(klucz).gdzieIndziej, [{ gdzie: 'stash@{0}', pliki: [EKRAN] }])
    git(repo, 'stash', 'pop')
    assert.notEqual(czytaj(plik), KOMPONENT)
    assert.deepEqual(cofnij(klucz), { ...NIC, przywrocone: [EKRAN] })
  })
  // Na bieżącej gałęzi plik ma inną, zacommitowaną wersję: to nie cudza praca w toku, więc --recznie nie jest potrzebne.
  zRepo(({ repo, telemetria, plik }) => {
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    odkryj(repo)
    git(repo, 'checkout', '--', EKRAN)
    git(repo, 'switch', '-q', '-c', 'przebudowa')
    writeFileSync(plik, 'export const nowy = 1\n')
    git(repo, 'commit', '-q', '-a', '-m', 'nowa wersja')
    assert.deepEqual(cofnij(klucz), NIC)
  })
})

test('gałąź sprzed podłożenia z taką samą linią nie trzyma klucza, nowsza trzyma; decyzja operatora (--zamknij) kończy sprawę', () => {
  zRepo(({ repo, telemetria, plik }) => {
    const glowna = git(repo, 'branch', '--show-current').trim()
    const o = { zadanie: 'z', pliki: [EKRAN], telemetria, ziarno: 'stałe' }
    const pierwszy = podloz(repo, o).klucz
    const po = czytaj(plik)
    cofnij(pierwszy)
    /** @param {string} nazwa @param {string} data */
    const galaz = (nazwa, data) => {
      git(repo, 'switch', '-q', '-c', nazwa, glowna)
      writeFileSync(plik, po)
      const w = spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-a', '-m', nazwa], { env: { ...process.env, GIT_COMMITTER_DATE: data }, encoding: 'utf8' })
      assert.equal(w.status, 0, w.stderr)
      git(repo, 'switch', '-q', glowna)
    }
    galaz('dawna', '2020-01-01T00:00:00Z')
    const teraz = new Date('2026-12-01T00:00:00Z')
    assert.deepEqual(cofnij(podloz(repo, { ...o, teraz }).klucz), { ...NIC, przywrocone: [EKRAN] })
    galaz('nowa', '2026-12-02T00:00:00Z')
    const { klucz } = podloz(repo, { ...o, teraz })
    const w = cofnij(klucz)
    assert.deepEqual(w.gdzieIndziej.map((m) => m.gdzie), ['nowa'])
    assert.match(w.komunikat ?? '', /Gdy operator obejrzy te miejsca i potwierdzi, że to jego kod, a nie usterki: to samo polecenie z `--zamknij`/)
    const zamkniety = cofnij(klucz, { zamknij: true })
    assert.deepEqual([zamkniety.czyste, zamkniety.gdzieIndziej.map((m) => m.gdzie)], [true, ['nowa']])
    assert.match(zamkniety.komunikat ?? '', /^Zamknięte decyzją operatora, choć skrypt nadal widzi linie jak z usterek\..*nowa/)
    assert.equal(straznik(repo, telemetria), null)
  })
})

test('odmowa i --zamknij mówią o usterkach w commicie i na innych gałęziach, a indeks i tak jest czyszczony', () => {
  zRepo(({ repo, telemetria, plik }) => {
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    odkryj(repo)
    git(repo, 'commit', '-q', '-a', '-m', 'z usterkami')
    git(repo, 'branch', 'kopia')
    writeFileSync(plik, `${czytaj(plik)}// moja zmiana\n`)
    git(repo, 'add', '--', EKRAN)
    const blad = odmowa(() => cofnij(klucz))
    assert.match(blad.message, /Usterki są też w: bieżący commit \(.*Ekran\.tsx\); kopia \(.*Ekran\.tsx\)\. Gdy operator obejrzy/)
    assert.deepEqual([blad.dane.doZacommitowania, blad.dane.gdzieIndziej], [[EKRAN], [{ gdzie: 'kopia', pliki: [EKRAN] }]])
    const w = cofnij(klucz, { zamknij: true })
    assert.deepEqual([w.czyste, w.doZacommitowania, w.gdzieIndziej], [false, [EKRAN], [{ gdzie: 'kopia', pliki: [EKRAN] }]])
    assert.equal(git(repo, 'diff', '--cached', '--name-only'), '')
    assert.equal(straznik(repo, telemetria), null)
  })
})

// Projekt z szablonu ma katalog usterek w gicie, więc ich teksty są w repo jeszcze przed podłożeniem.
test('projekt z `.claude/` w gicie: usterki przeniesionego pliku znalezione co do jednej, także tekst stojący sam w linii', () => {
  zRepo(({ repo, telemetria, plik }) => {
    const katalog = join(repo, '.claude', 'scripts', 'makieta')
    mkdirSync(katalog, { recursive: true })
    copyFileSync(resolve(dirname(CLI), 'usterki-katalog.mjs'), join(katalog, 'usterki-katalog.mjs'))
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-m', 'szablon')
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    const { mutacje } = JSON.parse(czytaj(klucz))
    assert.ok(mutacje.some((/** @type {{ rodzaj: string }} */ m) => m.rodzaj === 'podmieniony tekst'))
    for (const m of mutacje) assert.ok(m.slady.length > 0, `${m.rodzaj} bez śladu`)
    renameSync(plik, join(repo, 'Nowy.tsx'))
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-m', 'przeniesiony')
    assert.deepEqual(odmowa(() => cofnij(klucz, { recznie: true })).dane.mutacje, mutacje.map((/** @type {Record<string, unknown>} */ { slady: _slady, rodzaj: _rodzaj, waga: _waga, ...m }) => m))
    assert.deepEqual(cofnij(klucz, { zamknij: true }).doZacommitowania, ['Nowy.tsx'], 'sam katalog usterek nie jest usterką')
    // Cztery teksty w osobnych liniach: dwa inne rodzaje krytyczne, dobierane przed nimi, zasłonią najwyżej dwa.
  }, KOMPONENT.replaceAll(/>(Brak zgłoszeń w sekcji [a-d])<\/p>/g, '>\n          $1\n        </p>').replaceAll(/>(?:Sekcja numer [a-d]|Dodaj nowe zgłoszenie)</g, '>{tekst}<'))
})

test('core.autocrlf: linie w gicie mają inne końce niż na dysku, a usterki w indeksie i w commicie i tak są znalezione', () => {
  zRepo(({ repo, telemetria, plik }) => {
    git(repo, 'config', 'core.autocrlf', 'true')
    rmSync(plik)
    git(repo, 'checkout', '--', EKRAN)
    assert.match(czytaj(plik), /\r\n/)
    const { klucz } = podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria })
    // Bez śladów całego repo zostaje samo porównanie linii pliku; linia importu nie ma wcięcia, więc pasowałaby bez przycinania.
    const k = JSON.parse(czytaj(klucz))
    writeFileSync(klucz, JSON.stringify({ ...k, mutacje: k.mutacje.filter((/** @type {{ po: string }} */ m) => m.po.startsWith(' ')).map((/** @type {object} */ m) => ({ ...m, slady: [] })) }))
    odkryj(repo)
    git(repo, 'add', '--', EKRAN)
    assert.equal(cofnij(klucz).czyste, true)
    assert.equal(git(repo, 'diff', '--cached', '--name-only'), '')
  })
})

test('worktree: klucz wskazuje jego drzewo, polecenie — skrypt głównego repo; po usunięciu worktree klucz da się zamknąć', () => {
  zRepo(({ repo, telemetria, plik }) => {
    const skrypty = join(repo, '.claude', 'scripts')
    mkdirSync(join(skrypty, 'makieta'), { recursive: true })
    copyFileSync(CLI, join(skrypty, 'makieta', 'usterki.mjs'))
    const worktree = join(repo, '.claude', 'worktrees', 'tura-1')
    git(repo, 'worktree', 'add', '-q', '-b', 'tura', worktree)
    const { klucz } = podloz(worktree, { zadanie: 'z', pliki: [EKRAN], telemetria })
    const k = JSON.parse(czytaj(klucz))
    assert.deepEqual([k.repo, k.korzen], [repo, worktree])
    assert.ok(k.cofnij.startsWith(`node '${join(skrypty, 'makieta', 'usterki.mjs').replaceAll("'", "'\\''")}' cofnij `), k.cofnij)
    assert.equal(czytaj(plik), KOMPONENT, 'główne drzewo bez usterek')
    assert.notEqual(czytaj(join(worktree, EKRAN)), KOMPONENT)
    git(repo, 'worktree', 'remove', '--force', worktree)
    assert.equal(straznik(repo, telemetria)?.klucz, klucz)
    assert.deepEqual(cofnij(klucz), NIC)
    assert.equal(straznik(repo, telemetria), null)
  })
  // Usterki zacommitowane na gałęzi usuniętego worktree: skrypt przywraca plik, gdy gałąź jest otwarta w głównym drzewie.
  zRepo(({ repo, telemetria, plik }) => {
    const worktree = join(repo, '.claude', 'worktrees', 'tura-1')
    git(repo, 'worktree', 'add', '-q', '-b', 'tura', worktree)
    const { klucz } = podloz(worktree, { zadanie: 'z', pliki: [EKRAN], telemetria })
    odkryj(worktree)
    git(worktree, 'commit', '-q', '-a', '-m', 'z usterkami')
    git(repo, 'worktree', 'remove', '--force', worktree)
    assert.deepEqual(cofnij(klucz).gdzieIndziej, [{ gdzie: 'tura', pliki: [EKRAN] }])
    git(repo, 'switch', '-q', 'tura')
    assert.deepEqual(cofnij(klucz).przywrocone, [EKRAN])
    assert.equal(czytaj(plik), KOMPONENT)
    git(repo, 'commit', '-q', '-a', '-m', 'cofnięcie')
    assert.deepEqual(cofnij(klucz), NIC)
  })
})

test('podloz w podkatalogu monorepo: ścieżki względem projektu, klucz względem korzenia repo', () => {
  zRepo(({ repo, telemetria }) => {
    const { klucz } = podloz(join(repo, 'src'), { zadanie: 'z', pliki: [EKRAN.replace('src/', '')], telemetria })
    assert.deepEqual(JSON.parse(czytaj(klucz)).pliki.map((/** @type {{ plik: string }} */ p) => p.plik), [EKRAN])
    assert.deepEqual(cofnij(klucz).przywrocone, [EKRAN])
  })
})

test('ziarno: to samo daje te same usterki, inne — inne', () => {
  /** @param {string} ziarno @returns {unknown} */
  const mutacje = (ziarno) => {
    /** @type {unknown} */
    let wynik
    zRepo(({ repo, telemetria }) => { wynik = JSON.parse(czytaj(podloz(repo, { zadanie: 'z', pliki: [EKRAN], telemetria, ziarno }).klucz)).mutacje })
    return wynik
  }
  assert.deepEqual(mutacje('a'), mutacje('a'))
  assert.notDeepEqual(mutacje('a'), mutacje('b'))
})

test('wynik i stan: liczniki osobno dla krytycznych i drobnych, niepotwierdzone poza mianownikiem, powtórka zastępuje pomiar', () => {
  zRepo(({ repo, telemetria }) => {
    const { klucz } = podloz(repo, { zadanie: 'sklep', pliki: [EKRAN], telemetria, teraz: new Date('2026-12-18T10:00:00Z') })
    assert.deepEqual(stanPomiarow(repo, { telemetria }), { pomiary: 0, rozstrzygajace: 0 })
    // Numery 1–5 to usterki krytyczne, 6–10 drobne.
    const k = JSON.parse(czytaj(klucz))
    const p = zapiszWynik(klucz, { wykryte: '1,2,3,6', niepotwierdzone: '5, 7', telemetria, teraz: new Date('2026-12-18T11:00:00Z') })
    const rekordy = czytaj(join(telemetria, 'pipeline.jsonl')).trim().split('\n').map((l) => JSON.parse(l))
    assert.deepEqual(rekordy, [p])
    assert.deepEqual(p, {
      klucz: `pomiar-pominiec|${k.id}`, typ: 'pomiar-pominiec', ts: '2026-12-18T11:00:00.000Z', start: '2026-12-18T10:00:00.000Z', projekt: "pro'jekt", repo, zadanie: 'sklep',
      krytyczne: { podlozone: 5, potwierdzone: 4, wykryte: 3 }, drobne: { podlozone: 5, potwierdzone: 4, wykryte: 1 },
      pominiete: [4, 8, 9, 10].map((n) => ({ numer: n, rodzaj: k.mutacje[n - 1].rodzaj, waga: n <= 5 ? 'krytyczna' : 'drobna' })),
    })
    assert.deepEqual(stanPomiarow(repo, { telemetria }), { pomiary: 1, rozstrzygajace: 1 })
    assert.equal(zapiszWynik(klucz, { wykryte: 'brak', niepotwierdzone: '1,2,3', telemetria }).krytyczne.wykryte, 0)
    assert.deepEqual(stanPomiarow(repo, { telemetria }), { pomiary: 1, rozstrzygajace: 0 }, 'poprawiony wynik tego samego przebiegu, z dwiema potwierdzonymi krytycznymi')
    assert.throws(() => zapiszWynik(klucz, { wykryte: '11', telemetria }), /nie ma usterki o numerze 11/)
    assert.throws(() => zapiszWynik(klucz, { wykryte: '1', niepotwierdzone: '1', telemetria }), /jest w --wykryte i w --niepotwierdzone/)
    cofnij(klucz)
    assert.match(odmowa(() => zapiszWynik(klucz, { wykryte: '1', telemetria })).message, /cofnięto przed zapisem wyniku/)
    zRepo(({ repo: inne }) => assert.deepEqual(stanPomiarow(inne, { telemetria }), { pomiary: 0, rozstrzygajace: 0 }, 'pomiary innego repo'))
  })
})

test('CLI: odmowa = kod 1 z polem blad, złe argumenty = kod 2', () => {
  zRepo(({ repo, telemetria, plik }) => {
    writeFileSync(plik, 'zmiana\n')
    const uruchom = (/** @type {string[]} */ ...a) => spawnSync(process.execPath, [CLI, ...a, '--telemetria', telemetria], { encoding: 'utf8', cwd: repo })
    const w = uruchom('podloz', '--zadanie', 'z', '--pliki', EKRAN)
    assert.equal(w.status, 1)
    assert.deepEqual([JSON.parse(w.stdout).ok, JSON.parse(w.stdout).pliki], [false, [EKRAN]])
    for (const zle of [['podloz', '--pliki', EKRAN], ['cofnij'], ['wynik', '--klucz', 'brak.json', '--wykryte', '1'], ['nic'], ['stan', '--nieznana']]) {
      assert.equal(uruchom(...zle).status, 2, zle.join(' '))
    }
    assert.deepEqual(JSON.parse(uruchom('stan').stdout), { ok: true, pomiary: 0, rozstrzygajace: 0 })
    assert.deepEqual(existsSync(telemetria) ? readdirSync(telemetria) : [], [])
  })
})
