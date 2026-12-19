// Pomiar ukladu strony wykonywany w przegladarce jako tekst (szerokosci.mjs). Zbiera surowe dane: szerokosc okna i dokumentu,
// prostokaty elementow interaktywnych, elementy wystajace za prawa krawedz i przyklejone paski. Ocene robi szerokosci-ocena.mjs.
//
// Prostokat to czesc widoczna: przyciety przodkami z `overflow` innym niz visible, wiec pozycja karuzeli poza kadrem nie
// „nachodzi” na tresc pod spodem. Link w ciagu tekstu (display: inline) nie ma ukladu do sprawdzenia i odpada. `warstwa` to
// najblizszy przodek fixed albo sticky: przyklejony pasek z zalozenia lezy na przewijanej tresci.

/** @typedef {{ rola: string, tekst: string, selektor: string }} OpisElementu */
/** @typedef {OpisElementu & { klucz: string }} ElementStrony klucz: rozpoznaje ten sam element w innej szerokosci (rola, pelny tekst i ktory z kolei) */
/**
 * @typedef {ElementStrony & { x: number, y: number, szer: number, wys: number, sciezka: string, warstwa: number, zakryty: string | null }} ElementInteraktywny
 *   sciezka: polozenie w drzewie strony; zakryty: klucz wiekszego elementu, ktory go zakrywa albo ktorego napis on zaslania
 * @typedef {ElementStrony & { x: number, y: number, szer: number, wys: number }} Pasek element fixed, wspolrzedne okna
 * @typedef {{ adres: string, status: number, okno: number, wysokoscOkna: number, dokument: number, wysokoscDokumentu: number, zablokowane: boolean,
 *   wlasnePrzewijanie: boolean, wystajace: ElementStrony[], interaktywne: ElementInteraktywny[], zawijane: string[], paski: Pasek[] }} Pomiar
 *   zablokowane: `overflow-x: hidden` na stronie, tresc za krawedzia jest niedostepna; wlasnePrzewijanie: strona przewija sie w swoim
 *   kontenerze (panel z `overflow-auto`); zawijane: sciezki elementow, ktore kontener moze przeniesc do nastepnego wiersza
 */

/** Kod biegnie na stronie: bez importow i bez zmiennych modulu. @returns {Promise<unknown>} */
async function pomiarNaStronie() {
  const LIMIT_WYSTAJACYCH = 5
  const LIMIT_ZAKRYTYCH = 50
  const DLUGOSC_TEKSTU = 60
  const CZEKANIE_NA_RUCH_MS = 1000
  const CZEKANIE_NA_OBRAZY_MS = 3000
  const INTERAKTYWNE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="menuitem"], [role="option"], [role="combobox"], [role="slider"]'
  const korzen = document.documentElement
  const czekaj = (/** @type {number} */ ms) => new Promise((gotowe) => setTimeout(gotowe, ms))
  // Font i animacja wejscia zmieniaja uklad po zakonczeniu ruchu sieci; animacja bez konca (spinner) nie zatrzymuje pomiaru.
  const ruch = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished)
  await Promise.race([Promise.allSettled([document.fonts.ready, ...ruch]), czekaj(CZEKANIE_NA_RUCH_MS)])

  // Obraz wstawiony przez aplikacje zmienia uklad dopiero po wczytaniu; piksel sledzacy (1 px) i obraz leniwy nie wstrzymuja pomiaru.
  const obrazy = [...document.images].filter((o) => !o.complete && o.loading !== 'lazy' && o.width !== 1)
  await Promise.race([Promise.all(obrazy.map((o) => new Promise((gotowe) => { for (const z of ['load', 'error']) o.addEventListener(z, gotowe, { once: true }) }))), czekaj(CZEKANIE_NA_OBRAZY_MS)])

  const okno = korzen.clientWidth
  /** @type {Map<Element, CSSStyleDeclaration>} */
  const style = new Map()
  /** @param {Element} e */
  const styl = (e) => {
    const s = style.get(e) ?? getComputedStyle(e)
    style.set(e, s)
    return s
  }
  const czysty = (/** @type {string | null | undefined} */ t) => (t ?? '').replace(/\s+/g, ' ').trim()
  /** @param {Element} e @param {string | null | undefined} tresc */
  const nazwa = (e, tresc) => czysty(e.getAttribute('aria-label')) || czysty(e.getAttribute('alt')) || czysty(tresc) || czysty(e.getAttribute('placeholder')) || czysty(e.getAttribute('title'))
    || czysty(e.getAttribute('name')) || czysty(e.querySelector('img[alt]')?.getAttribute('alt')) || czysty(e.getAttribute('src')?.split(/[?#]/)[0].split('/').pop())
  const rola = (/** @type {Element} */ e) => e.getAttribute('role') || e.localName
  /** @param {Element} e */
  const selektor = (e) => {
    const test = e.getAttribute('data-testid')
    const klasy = [...e.classList].slice(0, 4).map((k) => `.${CSS.escape(k)}`).join('')
    return `${e.localName}${e.id ? `#${CSS.escape(e.id)}` : test ? `[data-testid="${test}"]` : klasy}`
  }
  const widocznyTekst = (/** @type {Element} */ e) => (e instanceof HTMLElement ? e.innerText : e.textContent)
  /**
   * Kontener z dlugim tekstem dostaje selektor, bo jego tresc to dane, a po tekscie rozpoznaje sie wyjatek. Dwa rozne bloki maja czesto te
   * same klasy, wiec odroznia je pierwszy naglowek, etykieta albo przycisk.
   * @param {Element} e @returns {ElementStrony}
   */
  const opiszKontener = (e) => {
    const t = nazwa(e, widocznyTekst(e))
    const samaNazwa = selektor(e) === e.localName && e.localName !== 'table'
    const pierwszy = e.querySelector('h1, h2, h3, h4, h5, h6, th, legend, label, button, a[href]')
    const znak = pierwszy ? nazwa(pierwszy, widocznyTekst(pierwszy)).slice(0, DLUGOSC_TEKSTU).trim() : ''
    const tekst = t && (t.length <= DLUGOSC_TEKSTU || samaNazwa) ? t.slice(0, DLUGOSC_TEKSTU).trim() : `${selektor(e)}${znak ? ` (${znak})` : ''}`
    return { rola: rola(e), tekst, selektor: selektor(e), klucz: `${selektor(e)} ${tekst}` }
  }
  /** @param {Element} e @returns {string} numery kolejnych dzieci od body */
  const sciezka = (e) => {
    const numery = []
    for (let p = e; p.parentElement && p !== document.body; p = p.parentElement) numery.unshift([...p.parentElement.children].indexOf(p))
    return numery.join('.')
  }
  const przewijaWBok = (/** @type {Element} */ e) => styl(e).overflowX !== 'visible'

  // Klucz liczony takze dla niewidocznych: element schowany w jednej szerokosci nie przesuwa numerow pozostalych.
  /** @type {Map<string, number>} */
  const ileRazy = new Map()
  /** @type {Map<Element, string>} */
  const klucze = new Map()
  for (const e of document.querySelectorAll(INTERAKTYWNE)) {
    const k = `${rola(e)} ${nazwa(e, e.textContent)}`
    ileRazy.set(k, (ileRazy.get(k) ?? 0) + 1)
    klucze.set(e, `${k} #${ileRazy.get(k)}`)
  }
  const wylaczony = (/** @type {Element} */ e) => e.matches(':disabled, [aria-disabled="true"]')
  /** @param {Element} e */
  const widoczny = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })
    && (styl(e).pointerEvents !== 'none' || wylaczony(e)) && !e.closest('[aria-hidden="true"], [inert]')
  /** @type {Element[]} */
  const warstwy = []
  /** @type {Set<string>} */
  const zawijane = new Set()
  /** @param {Element} e @returns {ElementInteraktywny | null} */
  const zmierz = (e) => {
    const r = e.getBoundingClientRect()
    let [lewo, gora, prawo, dol] = [r.left, r.top, r.right, r.bottom]
    let warstwa = -1
    for (let p = /** @type {Element | null} */ (e); p && p !== document.body && p !== korzen; p = p.parentElement) {
      if (p !== e && (przewijaWBok(p) || styl(p).overflowY !== 'visible')) {
        const k = p.getBoundingClientRect()
        lewo = Math.max(lewo, k.left); gora = Math.max(gora, k.top); prawo = Math.min(prawo, k.right); dol = Math.min(dol, k.bottom)
      }
      if (/fixed|sticky/.test(styl(p).position)) {
        if (!warstwy.includes(p)) warstwy.push(p)
        warstwa = warstwy.indexOf(p)
        break
      }
    }
    // Link „Przejdź do treści” czeka nad gorna krawedzia strony na klawisz Tab.
    if (prawo - lewo <= 1 || dol - gora <= 1 || prawo + scrollX <= 0 || dol + scrollY <= 0) return null
    for (let d = e, p = e.parentElement; p && p !== korzen; d = p, p = p.parentElement) {
      const flex = /flex/.test(styl(p).display)
      if (flex ? styl(p).flexWrap !== 'nowrap' : !/grid/.test(styl(p).display) && /^inline/.test(styl(d).display)) zawijane.add(sciezka(d))
    }
    return {
      rola: rola(e), tekst: nazwa(e, widocznyTekst(e)).slice(0, DLUGOSC_TEKSTU).trim() || selektor(e), selektor: selektor(e), klucz: klucze.get(e) ?? '',
      x: lewo + scrollX, y: gora + scrollY, szer: prawo - lewo, wys: dol - gora, sciezka: sciezka(e), warstwa, zakryty: null,
    }
  }
  /** @type {{ e: Element, m: ElementInteraktywny }[]} */
  const zmierzone = []
  for (const e of document.querySelectorAll(INTERAKTYWNE)) {
    const m = widoczny(e) && styl(e).display !== 'inline' ? zmierz(e) : null
    if (m) zmierzone.push({ e, m })
  }

  // Element lezacy w calosci w drugim jest w porzadku, gdy jest na wierzchu i nie zaslania napisu (ikona w polu hasla, przycisk na rogu
  // karty), a usterka, gdy drugi go zakrywa albo gdy lezy na napisie drugiego.
  // Napis liczy sie tam, gdzie go widac: ucieta nazwa w menu i tekst tylko dla czytnika ekranu siegaja pod sasiedni przycisk, choc ekran ich
  // tam nie pokazuje.
  /** @param {Element} e @param {DOMRect} r */
  const naNapisie = (e, r) => {
    const teksty = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
    for (let n = teksty.nextNode(); n; n = teksty.nextNode()) {
      if (!czysty(n.nodeValue) || !n.parentElement?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      let [lewo, gora, prawo, dol] = [r.left, r.top, r.right, r.bottom]
      for (let p = /** @type {Element | null} */ (n.parentElement); p && e.contains(p); p = p.parentElement) {
        if (!przewijaWBok(p) && styl(p).overflowY === 'visible') continue
        const k = p.getBoundingClientRect()
        lewo = Math.max(lewo, k.left); gora = Math.max(gora, k.top); prawo = Math.min(prawo, k.right); dol = Math.min(dol, k.bottom)
      }
      const zakres = document.createRange()
      zakres.selectNodeContents(n)
      if ([...zakres.getClientRects()].some((t) => Math.min(t.right, prawo) - Math.max(t.left, lewo) > 1 && Math.min(t.bottom, dol) - Math.max(t.top, gora) > 1)) return true
    }
    return false
  }
  const [x0, y0] = [scrollX, scrollY]
  let sprawdzone = 0
  for (const maly of zmierzone) {
    const duzy = styl(maly.e).pointerEvents === 'none' ? undefined : zmierzone.find((d) => d !== maly && d.m.warstwa === maly.m.warstwa && !d.e.contains(maly.e) && !maly.e.contains(d.e)
      && d.m.x <= maly.m.x + 1 && d.m.y <= maly.m.y + 1 && d.m.x + d.m.szer >= maly.m.x + maly.m.szer - 1 && d.m.y + d.m.wys >= maly.m.y + maly.m.wys - 1)
    if (!duzy || sprawdzone++ >= LIMIT_ZAKRYTYCH) continue
    maly.e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    const r = maly.e.getBoundingClientRect()
    const trafiony = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    if ((trafiony && duzy.e.contains(trafiony)) || naNapisie(duzy.e, r)) maly.m.zakryty = duzy.m.klucz
  }
  scrollTo({ left: x0, top: y0, behavior: 'instant' })

  // Winowajca przewijania: element, ktory pierwszy wychodzi poza okno. Pozycja paska przewijanego w bok albo schowanego menu fixed
  // tez lezy za krawedzia, ale strony nie poszerza.
  /** @param {Element} kontener @param {number} krawedz @returns {ElementStrony[]} */
  const winowajcy = (kontener, krawedz) => {
    /** @param {Element} e */
    const odciety = (e) => {
      for (let p = /** @type {Element | null} */ (e); p && p !== kontener; p = p.parentElement) {
        if (styl(p).position === 'fixed' || (p !== e && przewijaWBok(p))) return true
      }
      return false
    }
    /** Dlugi wyraz wychodzi poza element, ktory sam miesci sie w oknie. @param {Element} e */
    const prawa = (e) => Math.max(e.getBoundingClientRect().right, ...[...e.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && czysty(n.nodeValue)).map((n) => {
      const zakres = document.createRange()
      zakres.selectNodeContents(n)
      return zakres.getBoundingClientRect().right
    }))
    const poza = new Set([...kontener.querySelectorAll('*')].filter((e) => e.checkVisibility() && prawa(e) > krawedz + 1 && !odciety(e)))
    return [...poza].filter((e) => !e.parentElement || !poza.has(e.parentElement)).map((e) => {
      // W dol do dziecka, ktore samo jest szersze od okna i rozpycha rodzica; tabela zostaje tabela, bo jej komorki to dane.
      let winny = e
      for (let d = /** @type {Element | undefined} */ (e); d; d = winny.localName === 'table' ? undefined : [...winny.children].find((c) => poza.has(c) && c.getBoundingClientRect().width >= krawedz)) winny = d
      return winny
    }).slice(0, LIMIT_WYSTAJACYCH).map(opiszKontener)
  }
  // `overflow-x: hidden` na html albo body przechodzi na okno: strona sie nie przewija, a element za krawedzia jest niedostepny.
  const naOknie = styl(korzen).overflowX === 'visible' && document.body ? styl(document.body).overflowX : styl(korzen).overflowX
  const zablokowane = /hidden|clip/.test(naOknie)
  const wlasnaPozycja = (/** @type {Element} */ e) => {
    for (let p = /** @type {Element | null} */ (e); p && p !== document.body; p = p.parentElement) {
      if (/absolute|fixed/.test(styl(p).position) || styl(p).transform !== 'none' || styl(p).translate !== 'none' || (p !== e && przewijaWBok(p))) return true
    }
    return false
  }
  // Panel strony, nie tabela z `overflow-x-auto`: tej przegladarka sama zmienia `overflow-y` na auto, wiec o zamiarze mowi dopiero
  // wartosc przy widocznej osi poziomej.
  const przewijaWPionie = (/** @type {Element} */ e) => {
    if (!(e instanceof HTMLElement)) return false
    const [bylo, waga] = [e.style.getPropertyValue('overflow-x'), e.style.getPropertyPriority('overflow-x')]
    e.style.setProperty('overflow-x', 'visible', 'important')
    const pion = getComputedStyle(e).overflowY
    if (bylo) e.style.setProperty('overflow-x', bylo, waga)
    else e.style.removeProperty('overflow-x')
    return /auto|scroll/.test(pion)
  }
  const panel = [...document.querySelectorAll('body *')].find((e) => /auto|scroll/.test(styl(e).overflowY) && e.clientHeight >= innerHeight * 0.6 && e.clientWidth >= okno / 2
    && (e.matches('main, [role="main"]') || e.querySelector('main, [role="main"], h1')) && przewijaWPionie(e))
  let [oknoPomiaru, dokument] = [okno, korzen.scrollWidth]
  /** @type {ElementStrony[]} */
  let wystajace = []
  if (zablokowane) {
    const uciete = zmierzone.filter(({ e, m }) => m.x + m.szer > okno + 1 && !wlasnaPozycja(e))
    dokument = Math.max(okno, ...uciete.map(({ m }) => m.x + m.szer))
    wystajace = uciete.slice(0, LIMIT_WYSTAJACYCH).map(({ m }) => ({ rola: m.rola, tekst: m.tekst, selektor: m.selektor, klucz: m.klucz }))
  } else if (dokument > okno + 1) wystajace = winowajcy(document.body, okno - scrollX)
  else if (panel && panel.scrollWidth > panel.clientWidth + 1 && /auto|scroll/.test(styl(panel).overflowX)) {
    [oknoPomiaru, dokument] = [panel.clientWidth, panel.scrollWidth]
    wystajace = winowajcy(panel, panel.getBoundingClientRect().left + panel.clientLeft + panel.clientWidth)
  }

  const paski = [...document.querySelectorAll('body *')].filter((e) => {
    const r = e.getBoundingClientRect()
    return styl(e).position === 'fixed' && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && styl(e).pointerEvents !== 'none'
      && r.width > 1 && r.height > 1 && r.height < innerHeight / 2 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < okno
      // Okno, komunikat i zgoda na ciasteczka znikaja po kliknieciu.
      && !/cookie|ciastecz/i.test(e.textContent ?? '') && !e.closest('dialog, [role="dialog"], [role="alertdialog"], [role="status"], [role="alert"]')
  }).map((e) => {
    const r = e.getBoundingClientRect()
    return { ...opiszKontener(e), x: r.left, y: r.top, szer: r.width, wys: r.height }
  })
  const nawigacja = performance.getEntriesByType('navigation')[0]
  return {
    adres: location.href, status: nawigacja && 'responseStatus' in nawigacja ? nawigacja.responseStatus : 0, okno: oknoPomiaru, wysokoscOkna: innerHeight, dokument, wysokoscDokumentu: korzen.scrollHeight,
    zablokowane, wlasnePrzewijanie: !!panel, wystajace, interaktywne: zmierzone.map(({ m }) => m), zawijane: [...zawijane], paski,
  }
}

/** Ile razy przegladarka skonczyla kazdy adres (takze bledem albo przerwaniem), czy jej lista wpisow jest pelna i od kiedy zyje ten dokument. @returns {unknown} */
function zakonczoneNaStronie() {
  const POJEMNOSC_LISTY = 250
  const wpisy = performance.getEntriesByType('resource')
  /** @type {Record<string, number>} */
  const ile = {}
  for (const { name } of wpisy) ile[name] = (ile[name] ?? 0) + 1
  return { ile, pelna: wpisy.length >= POJEMNOSC_LISTY, poczatek: performance.timeOrigin }
}

export const KOD_POMIARU = `(${pomiarNaStronie.toString()})()`
export const KOD_ZAKONCZONYCH = `(${zakonczoneNaStronie.toString()})()`
