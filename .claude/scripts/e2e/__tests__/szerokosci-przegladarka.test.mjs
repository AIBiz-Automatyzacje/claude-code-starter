// Pomiar ukladu w prawdziwej przegladarce: strona z podlozonymi wadami i strona ze zdrowymi wzorcami, ktore latwo wziac za wady. Kodu
// wykonywanego na stronie (szerokosci-pomiar.mjs) nie sprawdzi zaden test bez przegladarki. Trwa ok. 20 s i potrzebuje narzedzia jazdy,
// wiec biegnie tylko na zadanie, po kazdej zmianie pomiaru:
//
//   TEST_PRZEGLADARKI=1 node --test .claude/scripts/e2e/__tests__/szerokosci-przegladarka.test.mjs

import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'szerokosci.mjs')
const STYL = `*{box-sizing:border-box}body{margin:0;font:16px sans-serif}button,a.b,input{height:40px;margin:0;border:1px solid #999;display:inline-flex;align-items:center}
.rzad{display:flex;margin:24px 0}.pasek{position:fixed;left:0;right:0;height:60px;background:#fff}@media(min-width:768px){.md-ukryj{display:none}}`

const WADY = `<div class="pasek" style="top:0" aria-label="Nagłówek"></div><button>Zasłonięty nagłówkiem</button>
<div class="rzad" style="flex-wrap:wrap;column-gap:16px;margin-top:80px"><button style="width:200px">Zapisz zmiany</button><button style="width:200px">Anuluj zmiany</button></div>
<div class="rzad" id="ciasny"><button>Wstecz</button><button>Dalej</button></div><style>#ciasny{gap:16px}@media(max-width:400px){#ciasny{gap:2px}}</style>
<div class="rzad" style="position:relative;height:40px"><button style="position:absolute;left:0">Przykryty</button><a class="b" href="/x" style="position:absolute;left:0;right:0">Długi link na całą szerokość</a></div>
<div class="rzad" style="position:relative;width:300px;height:60px"><button style="position:absolute;inset:0;width:300px;height:60px;justify-content:center">Ustawienia konta</button><button style="position:absolute;right:90px;top:10px">Wyloguj</button></div>
<div class="rzad" style="overflow-x:auto;gap:8px">${Array.from({ length: 9 }, (_, i) => `<button style="flex:none;width:120px">Kategoria ${i}</button>`).join('')}</div>
<div id="dane"></div><script>fetch('/api/dane').then(() => { document.getElementById('dane').innerHTML = '<div id="winowajca" style="width:600px">Szeroki blok po danych</div>' })</script>`

const ZDROWE = `<div class="rzad" style="position:relative;width:300px;height:120px"><a class="b" href="/karta" style="position:absolute;inset:0;height:120px;width:300px">Tytuł karty</a><button aria-label="Dodaj do ulubionych" style="position:absolute;right:8px;top:8px;width:32px;height:32px"></button></div>
<a class="b" href="#tresc" style="position:absolute;top:-60px">Przejdź do treści</a><a class="b" href="#menu" style="position:absolute;top:-60px">Przejdź do menu</a>
<div class="rzad"><button>Dzień</button><button>Tydzień</button><button>Miesiąc</button></div>
<div style="position:relative;width:200px"><input aria-label="Hasło" style="width:200px"><button aria-label="Pokaż hasło" style="position:absolute;right:4px;top:4px;width:32px;height:32px"></button></div>
<nav id="stopka"><a class="b" href="/r">Regulamin</a><a class="b" href="/p">Prywatność</a></nav><style>#stopka{display:flex;flex-direction:column}@media(min-width:768px){#stopka{flex-direction:row;gap:22px}}</style>
<div style="position:fixed;top:0;right:0;width:300px;height:300px;transform:translateX(100%)"><a class="b" href="/m">Menu schowane</a></div>
<div class="rzad" style="width:300px;overflow:hidden"><button style="flex:none;width:300px">Slajd 1</button><button style="flex:none;width:300px">Slajd 2</button></div><button>Pod karuzelą</button>
<p>Akceptuję <a href="/r">Regulamin</a>, <a href="/p">Politykę prywatności, której nazwa zawija się do następnej linii</a></p>
<div class="rzad" style="position:relative;width:220px;height:40px"><a class="b" href="/t" style="width:220px;padding-right:40px"><span style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Bardzo długa nazwa rozmowy w menu bocznym</span></a><button aria-label="Więcej" style="position:absolute;right:4px;top:4px;width:32px;height:32px"></button></div>
<div class="rzad" style="position:relative;width:220px;height:80px"><a class="b" href="/k2" style="position:absolute;inset:0;height:80px"><span style="position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap">Otwórz kartę</span></a><button role="checkbox" aria-label="Zaznacz kartę" style="position:absolute;left:0;top:0;width:24px;height:24px"></button></div>
<div style="overflow-x:auto;width:100%"><table style="width:700px"><tr><th>Uczestnik</th><th>Wynik</th></tr>${'<tr><td style="height:60px">Jan</td><td>10</td></tr>'.repeat(14)}</table></div>
<dialog id="okno"><button>Zamknij</button></dialog><script>document.getElementById('okno').showModal()</script>
<div style="height:1500px"></div><button>Ostatni przycisk</button><div style="height:80px"></div><div class="pasek" style="bottom:0"><a class="b" href="/k">Konto</a></div>`

const UCIETE = `<style>body{overflow-x:hidden}</style><div class="rzad"><button style="flex:none;width:280px">Anuluj</button><button style="flex:none;width:280px">Zapisz i wyślij</button></div>
<div style="position:absolute;right:-200px;width:300px">ozdoba</div>`

test('prawdziwa przegladarka: wady znalezione z winowajca, zdrowe wzorce bez trafien', { skip: !process.env.TEST_PRZEGLADARKI && 'na zadanie: TEST_PRZEGLADARKI=1' }, async () => {
  const strony = /** @type {Record<string, string>} */ ({ '/wady': WADY, '/zdrowe': ZDROWE, '/uciete': UCIETE })
  const serwer = createServer((zadanie, odpowiedz) => {
    if (zadanie.url === '/api/dane') return void setTimeout(() => odpowiedz.end('{}'), 2500)
    const tresc = strony[zadanie.url ?? '']
    odpowiedz.writeHead(tresc ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' })
    return void odpowiedz.end(`<!doctype html><html lang="pl"><head><meta charset="utf-8"><style>${STYL}</style></head><body>${tresc ?? '404'}</body></html>`)
  })
  await new Promise((gotowe) => serwer.listen(0, '127.0.0.1', () => gotowe(null)))
  try {
    const adres = serwer.address()
    const p = spawn(process.execPath, [CLI, '--projekt', tmpdir(), '--trasy', '/wady,/zdrowe,/uciete,/brak', '--url', `http://127.0.0.1:${adres && typeof adres === 'object' ? adres.port : 0}`], { stdio: ['ignore', 'pipe', 'ignore'] })
    let stdout = ''
    p.stdout.on('data', (d) => { stdout += d })
    await new Promise((gotowe) => p.on('close', gotowe))
    const { trafienia, nieZmierzono } = JSON.parse(stdout)
    assert.deepEqual(trafienia.map((/** @type {{ finding: string }} */ t) => t.finding).sort(), [
      'przegląd szerokości: `/uciete` przy 320 px — treść ucięta o 240 px, bo strona blokuje przewijanie w bok (wystaje: „Zapisz i wyślij”); to samo przy 375, 390 px',
      'przegląd szerokości: `/wady` przy 320 px — nachodzenie: „Nagłówek” na „Zasłonięty nagłówkiem”; to samo przy 375, 390, 768, 1024, 1280, 1440 px',
      'przegląd szerokości: `/wady` przy 320 px — nachodzenie: „Ustawienia konta” na „Wyloguj”; to samo przy 375, 390, 768, 1024, 1280, 1440 px',
      'przegląd szerokości: `/wady` przy 320 px — nachodzenie: „Przykryty” na „Długi link na całą szerokość”; to samo przy 375, 390, 768, 1024, 1280, 1440 px',
      'przegląd szerokości: `/wady` przy 320 px — odstęp 0 px między „Zapisz zmiany” i „Anuluj zmiany”; to samo przy 375, 390 px',
      'przegląd szerokości: `/wady` przy 320 px — odstęp 2 px między „Wstecz” i „Dalej”; to samo przy 375, 390 px',
      'przegląd szerokości: `/wady` przy 320 px — przewijanie w bok o 280 px (wystaje: „Szeroki blok po danych”); to samo przy 375, 390 px',
    ].sort())
    assert.deepEqual(nieZmierzono.map((/** @type {{ trasa: string, powod: string }} */ n) => [n.trasa, n.powod]), [['/brak', 'strona odpowiada kodem 404']])
  } finally {
    serwer.closeAllConnections()
    serwer.close()
  }
})
